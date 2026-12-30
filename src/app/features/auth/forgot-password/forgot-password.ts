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
import { RouterLink } from '@angular/router';
import { finalize, TimeoutError } from 'rxjs';

import { AuthService } from '../../../core/auth/services/auth.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { AuthLayout } from '../components/auth-layout/auth-layout';

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [AuthLayout, ReactiveFormsModule, RouterLink],
  templateUrl: './forgot-password.html',
  styleUrl: './forgot-password.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ForgotPassword {

  private readonly formBuilder = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly notificationService = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('emailInput');

  protected readonly isSubmitting = signal(false);
  protected readonly requestedEmail = signal<string | null>(null);

  protected readonly recoveryForm = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(256)]]
  });

  protected get emailControl() {
    return this.recoveryForm.controls.email;
  }


  protected requestAgain(): void {
    this.requestedEmail.set(null);
  }

  protected submit(): void {
    if (this.isSubmitting() || this.requestedEmail()) return;

    this.emailControl.setValue(this.emailControl.value.trim());

    if (this.recoveryForm.invalid) {
      this.recoveryForm.markAllAsTouched();
      this.notificationService.warning(
        'Please enter a valid email address.',
        { title: 'Password recovery' }
      );
      this.emailInput()?.nativeElement.focus();
      return;
    }

    const email = this.emailControl.value;
    this.isSubmitting.set(true);

    this.authService.requestPasswordReset({ email }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.isSubmitting.set(false))
    ).subscribe({
      next: () => {
        // The API returns the same result for every eligible or
        // ineligible account. Never infer account existence.
        this.requestedEmail.set(email);
        this.notificationService.success(
          'If your account is eligible, password reset instructions will be sent to your email address.',
          { title: 'Password reset requested' }
        );
      },
      error: (error: unknown) => {
        const message = this.getErrorMessage(error);
        this.notificationService.error(message, { title: 'Unable to request reset' });
      }
    });
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof TimeoutError) {
      return 'The request is taking longer than expected. Please wait a moment and try again.';
    }

    if (error instanceof HttpErrorResponse) {
      switch (error.status) {
        case 0:
          return 'Unable to connect to iPOS. Check your connection and try again.';
        case 400:
          return 'Please check the email address and try again.';
        case 429:
          return 'Too many requests. Please wait a few minutes and try again.';
        default:
          if (error.status >= 500) {
            return 'The recovery service is temporarily unavailable. Please try again shortly.';
          }
      }
    }

    return 'Your request could not be completed. Please try again.';
  }
}