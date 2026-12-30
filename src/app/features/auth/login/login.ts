import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize, TimeoutError } from 'rxjs';

import { AuthService } from '../../../core/auth/services/auth.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { AuthLayout } from '../components/auth-layout/auth-layout';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, AuthLayout],
  templateUrl: './login.html',
  styleUrl: './login.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class Login {

  private readonly formBuilder = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly notificationService = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly isSubmitting = signal(false);
  protected readonly showPassword = signal(false);

  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('emailInput');
  private readonly passwordInput = viewChild<ElementRef<HTMLInputElement>>('passwordInput');

  protected readonly loginForm = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    // The server verifies existing passwords. New-password
    // creation requirements do not belong on the sign-in form.
    password: ['', [Validators.required]]
  });

  protected get emailControl() {
    return this.loginForm.controls.email;
  }

  protected get passwordControl() {
    return this.loginForm.controls.password;
  }

  protected togglePasswordVisibility(): void {
    this.showPassword.update(visible => !visible);
  }


  protected submit(): void {
    if (this.isSubmitting()) return;

    this.emailControl.setValue(this.emailControl.value.trim());

    if (this.loginForm.invalid || !this.passwordControl.value.trim()) {
      this.loginForm.markAllAsTouched();

      if (!this.passwordControl.value.trim()) {
        this.passwordControl.setErrors({ required: true });
      }

      this.notificationService.warning(
        'Please enter a valid email address and password.',
        { title: 'Sign in' }
      );

      if (this.emailControl.invalid) {
        this.emailInput()?.nativeElement.focus();
      } else {
        this.passwordInput()?.nativeElement.focus();
      }

      return;
    }

    this.showPassword.set(false);
    this.isSubmitting.set(true);

    this.authService.login({
      email: this.emailControl.value,
      password: this.passwordControl.value
    }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.isSubmitting.set(false))
    ).subscribe({
      next: () => {
        this.passwordControl.reset('');
        // Preserve the existing workspace routing policy.
        void this.router.navigateByUrl('/dashboard').catch(() => {
          if (!this.destroyRef.destroyed) {
            this.displayError('Signed in, but the workspace could not be opened. Please reload the page.');
          }
        });
      },
      error: (error: unknown) => {
        this.showPassword.set(false);

        if (error instanceof HttpErrorResponse && error.status === 401) {
          this.passwordControl.reset('');
        }

        this.displayError(this.getLoginErrorMessage(error));
      }
    });
  }

  private displayError(message: string): void {
    this.notificationService.error(message, { title: 'Unable to sign in' });
  }

  private getLoginErrorMessage(error: unknown): string {
    if (error instanceof TimeoutError) {
      return 'The server is taking longer than expected to respond. Check your connection and try again.';
    }

    if (!(error instanceof HttpErrorResponse)) {
      return 'Sign in could not be completed. Please try again.';
    }

    switch (error.status) {
      case 0:
        return 'Unable to connect to iPOS. Check your network connection and try again.';
      case 400:
        return 'Please check the information you entered and try again.';
      case 401:
        return 'The email address or password you entered is incorrect. Please check your credentials and try again.';
      case 403:
        return 'You do not have permission to sign in. Please contact your administrator.';
      case 429:
        return 'Too many sign-in attempts. Please wait and try again later.';
      default:
        return error.status >= 500
          ? 'The server is temporarily unavailable. Please try again shortly.'
          : 'Sign in could not be completed. Please try again.';
    }
  }
}