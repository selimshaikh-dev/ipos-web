import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize, TimeoutError } from 'rxjs';

import { AuthService } from '../../../core/auth/services/auth.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { AuthLayout } from '../components/auth-layout/auth-layout';

const passwordRules = [
  { label: 'At least 8 characters', test: (value: string) => value.length >= 8 },
  { label: 'An uppercase and a lowercase letter', test: (value: string) => /[A-Z]/.test(value) && /[a-z]/.test(value) },
  { label: 'At least one number', test: (value: string) => /[0-9]/.test(value) },
  { label: 'At least one special character', test: (value: string) => /[^a-zA-Z0-9]/.test(value) }
];

function passwordPolicy(control: AbstractControl): ValidationErrors | null {
  return passwordRules.every(rule => rule.test(control.value))
    ? null
    : { passwordPolicy: true };
}

function passwordsMatch(control: AbstractControl): ValidationErrors | null {
  return control.get('newPassword')?.value === control.get('confirmPassword')?.value
    ? null
    : { passwordMismatch: true };
}

@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [AuthLayout, ReactiveFormsModule, RouterLink],
  templateUrl: './reset-password.html',
  styleUrl: './reset-password.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ResetPassword implements OnInit {

  private readonly document = inject(DOCUMENT);
  private readonly formBuilder = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly notificationService = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly passwordInput = viewChild<ElementRef<HTMLInputElement>>('passwordInput');
  private readonly confirmationInput = viewChild<ElementRef<HTMLInputElement>>('confirmationInput');

  // Keep recovery secrets only in this component's memory.
  private userId = '';
  private token = '';

  protected readonly isSubmitting = signal(false);
  protected readonly state = signal<'invalid' | 'ready' | 'completed'>('invalid');
  protected readonly showPassword = signal(false);
  protected readonly showConfirmation = signal(false);

  protected readonly resetForm = this.formBuilder.nonNullable.group({
    newPassword: ['', [Validators.required, Validators.maxLength(256), passwordPolicy]],
    confirmPassword: ['', [Validators.required, Validators.maxLength(256)]]
  }, { validators: passwordsMatch });

  protected get passwordControl() {
    return this.resetForm.controls.newPassword;
  }

  protected get confirmationControl() {
    return this.resetForm.controls.confirmPassword;
  }

  protected get passwordRequirements() {
    return passwordRules.map(rule => ({
      label: rule.label,
      met: rule.test(this.passwordControl.value)
    }));
  }

  ngOnInit(): void {
    const view = this.document.defaultView;

    if (!view) return;

    // Parse the original URI fragment exactly once: the token may
    // contain percent-encoded characters such as '+' and '='.
    const rawFragment = view.location.hash.substring(1);

    if (view.location.hash || view.location.search) {
      try {
        view.history.replaceState(
          view.history.state,
          '',
          view.location.pathname
        );
      } catch {
        this.notificationService.error(
          'The recovery link could not be opened securely. Please request a new link.',
          { title: 'Password reset' }
        );
        return;
      }
    }

    // A router can normalize an encoded '+' to a literal '+'.
    // Preserve it as a token character, not a form-encoded space.
    if (rawFragment.length > 32_000) return;
    const parameters = new URLSearchParams(rawFragment.replace(/\+/g, '%2B'));
    const userId = parameters.get('userId') ?? '';
    const token = parameters.get('token') ?? '';

    const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (parameters.getAll('userId').length !== 1 ||
        parameters.getAll('token').length !== 1 ||
        !guid.test(userId) ||
        userId === '00000000-0000-0000-0000-000000000000' ||
        token.length === 0 ||
        token.length > 4096 ||
        /\s/.test(token)) {
      return;
    }

    this.userId = userId;
    this.token = token;
    this.state.set('ready');

    this.destroyRef.onDestroy(() => {
      this.token = '';
      this.userId = '';
      this.resetForm.reset(undefined, { emitEvent: false });
    });
  }

  protected togglePasswordVisibility(): void {
    this.showPassword.update(visible => !visible);
  }

  protected toggleConfirmationVisibility(): void {
    this.showConfirmation.update(visible => !visible);
  }


  protected submit(): void {
    if (this.isSubmitting() || this.state() !== 'ready') return;


    if (this.resetForm.invalid) {
      this.resetForm.markAllAsTouched();
      this.notificationService.warning(
        'Please meet the password requirements and confirm your new password.',
        { title: 'Password reset' }
      );
      if (this.passwordControl.invalid) {
        this.passwordInput()?.nativeElement.focus();
      } else {
        this.confirmationInput()?.nativeElement.focus();
      }
      return;
    }

    this.showPassword.set(false);
    this.showConfirmation.set(false);
    this.isSubmitting.set(true);

    this.authService.resetPassword({
      userId: this.userId,
      token: this.token,
      newPassword: this.passwordControl.value
    }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.isSubmitting.set(false))
    ).subscribe({
      next: () => {
        const targetUserId = this.userId.toLowerCase();
        // An unrelated signed-in user's session must not be cleared.
        if (this.authService.getCurrentUser()?.userId.toLowerCase() === targetUserId) {
          this.authService.clearLocalSession();
        }

        this.token = '';
        this.userId = '';
        this.resetForm.reset();
        this.state.set('completed');

        this.notificationService.success(
          'Your password has been updated. Sign in with your new password.',
          { title: 'Password reset successful' }
        );
      },
      error: (error: unknown) => this.handleError(error)
    });
  }

  private handleError(error: unknown): void {
    if (error instanceof HttpErrorResponse && error.status === 400 &&
        error.error?.code === 'invalid_reset_token') {
      this.token = '';
      this.userId = '';
      this.resetForm.reset();
      this.state.set('invalid');
      this.notificationService.error(
        'This password reset link is invalid or has expired. Please request a new link.',
        { title: 'Password reset' }
      );
      return;
    }

    let message = 'Your password could not be updated. Please try again.';

    if (error instanceof TimeoutError) {
      message = 'The server response was delayed. If the reset was completed, you can sign in with your new password; otherwise try again.';
    } else if (error instanceof HttpErrorResponse) {
      switch (error.status) {
        case 0:
          message = 'Unable to connect to iPOS. Check your connection and try again.';
          break;
        case 400:
          message = 'Please check the password requirements and try again.';
          break;
        case 429:
          message = 'Too many attempts. Please wait a few minutes and try again.';
          break;
        default:
          if (error.status >= 500) {
            message = 'The recovery service is temporarily unavailable. Please try again shortly.';
          }
      }
    }

    this.notificationService.error(message, { title: 'Unable to reset password' });
  }
}