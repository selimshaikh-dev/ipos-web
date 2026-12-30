import {
  HttpErrorResponse,
  HttpInterceptorFn
} from '@angular/common/http';

import { inject } from '@angular/core';
import { Router } from '@angular/router';

import {
  catchError,
  of,
  switchMap,
  throwError
} from 'rxjs';

import { environment } from '../../../../environments/environment';

import { AuthService } from '../services/auth.service';
import { TokenService } from '../services/token.service';

export const authInterceptor: HttpInterceptorFn = (
  request,
  next
) => {
  const tokenService = inject(TokenService);
  const authService = inject(AuthService);
  const router = inject(Router);

  const apiBaseUrl =
    environment.apiBaseUrl.replace(/\/+$/, '');

  const isApiRequest =
    request.url === apiBaseUrl ||
    request.url.startsWith(`${apiBaseUrl}/`) ||
    request.url.startsWith(`${apiBaseUrl}?`);

  const requestPath =
    request.url.split('?')[0].replace(/\/+$/, '');

  const isLoginRequest =
    isApiRequest &&
    requestPath === `${apiBaseUrl}/auth/login`;

  const isRefreshRequest =
    isApiRequest &&
    requestPath === `${apiBaseUrl}/auth/refresh`;

  const isLogoutRequest =
    isApiRequest &&
    requestPath === `${apiBaseUrl}/auth/logout`;

  const isNewInvitationRequest =
    isApiRequest &&
    requestPath === `${apiBaseUrl}/auth/invitations/accept`;

  const isExistingInvitationRequest =
    isApiRequest &&
    requestPath === `${apiBaseUrl}/auth/invitations/accept-existing`;

  const isPasswordRecoveryRequest =
    isApiRequest &&
    (requestPath === `${apiBaseUrl}/auth/forgot-password` ||
     requestPath === `${apiBaseUrl}/auth/reset-password`);

  const isAnonymousAuthRequest =
    isLoginRequest ||
    isRefreshRequest ||
    isLogoutRequest ||
    isNewInvitationRequest ||
    isPasswordRecoveryRequest;

  if (!isApiRequest || isAnonymousAuthRequest) {
    return next(request);
  }

  const generation = authService.getSessionGeneration();
  const userId = authService.getCurrentUser()?.userId ?? null;
  const originalToken = tokenService.getAccessToken();

  const sameSession = () =>
    generation === authService.getSessionGeneration() &&
    (userId === null
      ? isExistingInvitationRequest || authService.getCurrentUser() === null
      : authService.getCurrentUser()?.userId === userId);

  const changedSessionError = () => new HttpErrorResponse({
    status: 401,
    statusText: 'Session changed',
    error: { code: 'session_changed' }
  });

  const send = () => {
    if (!sameSession()) return throwError(changedSessionError);

    const token = tokenService.getAccessToken();
    return next(token ? request.clone({
      setHeaders: { Authorization: `Bearer ${token}` }
    }) : request);
  };

  const refreshSession = () => {
    if (!sameSession()) return throwError(changedSessionError);

    // Another request may already have completed the shared refresh.
    if (authService.isAuthenticated() &&
        tokenService.getAccessToken() !== originalToken) {
      return of(undefined);
    }

    return authService.refresh().pipe(
      switchMap(() => {
        if (!sameSession() || !authService.isAuthenticated()) {
          return throwError(changedSessionError);
        }
        return of(undefined);
      }),
      catchError((error: unknown) => {
        if (!authService.getCurrentUser() && !isExistingInvitationRequest &&
            generation !== authService.getSessionGeneration()) {
          void router.navigateByUrl('/login', { replaceUrl: true });
        }

        // A failed refresh happened before dispatching (or retrying) this
        // business request. Do not mistake it for an uncertain write outcome.
        if (!(error instanceof HttpErrorResponse) ||
            error.status === 0 || error.status >= 500) {
          return throwError(() => new HttpErrorResponse({
            status: 503,
            statusText: 'Session refresh unavailable',
            error: { code: 'session_refresh_unavailable' }
          }));
        }
        return throwError(() => error);
      })
    );
  };

  // An expired access token is not a reason to silently block a form.
  // Refresh first, then dispatch the original request exactly once.
  if (authService.hasSessionIdentity() && tokenService.isAccessTokenExpired()) {
    return refreshSession().pipe(switchMap(() => send()));
  }

  return send().pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status !== 401 || !sameSession() ||
          (!authService.hasSessionIdentity() && !isExistingInvitationRequest)) {
        return throwError(() => error);
      }

      return refreshSession().pipe(
        switchMap(() => {
          // Do not automatically replay a submitted business mutation.
          // Existing invitation acceptance retains its original 401 retry.
          if (['GET', 'HEAD', 'OPTIONS'].includes(request.method) ||
              isExistingInvitationRequest) {
            return send();
          }

          return throwError(() => new HttpErrorResponse({
            status: 401,
            statusText: 'Session refreshed',
            error: { code: 'session_refreshed_retry' }
          }));
        })
      );
    })
  );
};