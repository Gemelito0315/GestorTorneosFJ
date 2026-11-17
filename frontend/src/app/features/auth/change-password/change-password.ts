import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { FriendlyError, toFriendlyError } from '../../../core/api/api-error';
import { AuthService } from '../../../core/auth/auth.service';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';

// Mismas reglas que el backend (backend/src/common/utils/password.ts)
const MIN_LENGTH = 10;
const MAX_BYTES = 72;

export const PASSWORD_RULES = [
  { id: 'length', label: `Al menos ${MIN_LENGTH} caracteres`, test: (v: string) => v.length >= MIN_LENGTH },
  { id: 'upper', label: 'Una letra mayúscula', test: (v: string) => /[A-Z]/.test(v) },
  { id: 'lower', label: 'Una letra minúscula', test: (v: string) => /[a-z]/.test(v) },
  { id: 'digit', label: 'Un número', test: (v: string) => /\d/.test(v) },
] as const;

function strongPassword(control: AbstractControl<string>): ValidationErrors | null {
  const value = control.value ?? '';
  if (!value) return null;
  if (new TextEncoder().encode(value).length > MAX_BYTES) return { tooLong: true };
  return PASSWORD_RULES.every((rule) => rule.test(value)) ? null : { weak: true };
}

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const { newPassword, confirmPassword } = group.value as Record<string, string>;
  return confirmPassword && newPassword !== confirmPassword ? { mismatch: true } : null;
}

@Component({
  selector: 'app-change-password',
  imports: [ReactiveFormsModule, Alert, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './change-password.html',
  styleUrls: ['../login/login.scss', './change-password.scss'],
})
export class ChangePassword {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly rules = PASSWORD_RULES;
  protected readonly form = inject(FormBuilder).nonNullable.group(
    {
      currentPassword: ['', Validators.required],
      newPassword: ['', [Validators.required, strongPassword]],
      confirmPassword: ['', Validators.required],
    },
    { validators: passwordsMatch },
  );

  /** ¿Es el cambio obligatorio (contraseña temporal)? */
  protected readonly forced = computed(() => this.auth.mustChangePassword());
  protected readonly loading = signal(false);
  protected readonly error = signal<FriendlyError | null>(null);
  protected readonly showPasswords = signal(false);

  private readonly newPassword = toSignal(this.form.controls.newPassword.valueChanges, {
    initialValue: '',
  });
  protected readonly ruleStatus = computed(() => {
    const value = this.newPassword();
    return this.rules.map((rule) => ({ ...rule, ok: rule.test(value) }));
  });

  protected async submit() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    try {
      const { currentPassword, newPassword } = this.form.getRawValue();
      await this.auth.changePassword(currentPassword, newPassword);
      this.toast.success('Contraseña actualizada correctamente.');
      await this.router.navigateByUrl(this.auth.homeUrl());
    } catch (err) {
      this.error.set(toFriendlyError(err));
    } finally {
      this.loading.set(false);
    }
  }

  protected invalid(control: 'currentPassword' | 'newPassword' | 'confirmPassword') {
    const c = this.form.controls[control];
    return c.invalid && c.touched;
  }

  protected cancel() {
    void this.router.navigateByUrl(this.auth.homeUrl());
  }
}
