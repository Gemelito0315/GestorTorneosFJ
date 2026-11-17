import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { FriendlyError, toFriendlyError } from '../../../core/api/api-error';
import { AuthService } from '../../../core/auth/auth.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';

/** Solo se aceptan rutas internas como destino tras el login (evita redirecciones abiertas). */
function safeReturnUrl(url: string | undefined): string | null {
  return url && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/login')
    ? url
    : null;
}

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, Alert, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Query params (?returnUrl=…&motivo=expired) gracias a withComponentInputBinding() */
  readonly returnUrl = input<string>();
  readonly motivo = input<string>();

  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  protected readonly loading = signal(false);
  protected readonly error = signal<FriendlyError | null>(null);
  protected readonly showPassword = signal(false);
  protected readonly sessionExpired = computed(() => this.motivo() === 'expired');

  protected async submit() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    try {
      const { email, password } = this.form.getRawValue();
      const user = await this.auth.login(email.trim(), password);
      const target = user.mustChangePassword
        ? '/cambiar-contrasena'
        : (safeReturnUrl(this.returnUrl()) ?? this.auth.homeUrl());
      await this.router.navigateByUrl(target);
    } catch (err) {
      this.error.set(toFriendlyError(err));
      this.form.controls.password.reset();
    } finally {
      this.loading.set(false);
    }
  }

  protected invalid(control: 'email' | 'password') {
    const c = this.form.controls[control];
    return c.invalid && c.touched;
  }
}
