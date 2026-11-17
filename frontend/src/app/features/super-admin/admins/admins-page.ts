import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { FriendlyError, toFriendlyError } from '../../../core/api/api-error';
import type { AdminUser } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { CopyButton } from '../../../shared/copy-button/copy-button';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { AdminsService } from './admins.service';

type Filter = 'all' | 'active' | 'inactive';
type PendingAction = { kind: 'activate' | 'deactivate' | 'reset'; admin: AdminUser };
/** Contraseña temporal que se muestra UNA sola vez. */
type Credential = { title: string; email: string; password: string };

@Component({
  selector: 'app-admins-page',
  imports: [ReactiveFormsModule, DatePipe, Alert, CopyButton, Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admins-page.html',
  styleUrl: './admins-page.scss',
})
export class AdminsPage {
  private readonly api = inject(AdminsService);
  private readonly toast = inject(ToastService);

  protected readonly admins = signal<AdminUser[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<FriendlyError | null>(null);

  protected readonly filter = signal<Filter>('all');
  protected readonly filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Todos' },
    { id: 'active', label: 'Activos' },
    { id: 'inactive', label: 'Inactivos' },
  ];
  protected readonly counts = computed(() => {
    const list = this.admins();
    const active = list.filter((a) => a.isActive).length;
    return { all: list.length, active, inactive: list.length - active };
  });
  protected readonly visibleAdmins = computed(() => {
    const filter = this.filter();
    return this.admins().filter((a) =>
      filter === 'all' ? true : filter === 'active' ? a.isActive : !a.isActive,
    );
  });

  // Crear
  protected readonly showCreate = signal(false);
  protected readonly creating = signal(false);
  protected readonly createError = signal<FriendlyError | null>(null);
  protected readonly createForm = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
  });

  // Acciones con confirmación y contraseña temporal
  protected readonly pending = signal<PendingAction | null>(null);
  protected readonly busy = signal(false);
  protected readonly credential = signal<Credential | null>(null);

  constructor() {
    void this.load();
  }

  protected async load() {
    this.loading.set(true);
    this.loadError.set(null);
    try {
      this.admins.set(await this.api.list());
    } catch (err) {
      this.loadError.set(toFriendlyError(err));
    } finally {
      this.loading.set(false);
    }
  }

  protected openCreate() {
    this.createForm.reset();
    this.createError.set(null);
    this.showCreate.set(true);
  }

  protected async create() {
    if (this.createForm.invalid) {
      this.createForm.markAllAsTouched();
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { temporaryPassword, ...admin } = await this.api.create(
        this.createForm.getRawValue().email.trim(),
      );
      this.admins.update((list) => [admin, ...list]);
      this.showCreate.set(false);
      this.credential.set({
        title: 'Administrador creado',
        email: admin.email,
        password: temporaryPassword,
      });
    } catch (err) {
      this.createError.set(toFriendlyError(err));
    } finally {
      this.creating.set(false);
    }
  }

  protected ask(kind: PendingAction['kind'], admin: AdminUser) {
    this.pending.set({ kind, admin });
  }

  protected async confirm() {
    const action = this.pending();
    if (!action) return;
    this.busy.set(true);
    try {
      const { kind, admin } = action;
      if (kind === 'reset') {
        const password = await this.api.resetPassword(admin.id);
        this.replace({ ...admin, mustChangePassword: true });
        this.pending.set(null);
        this.credential.set({ title: 'Contraseña reseteada', email: admin.email, password });
      } else {
        const updated =
          kind === 'activate'
            ? await this.api.activate(admin.id)
            : await this.api.deactivate(admin.id);
        this.replace(updated);
        this.pending.set(null);
        this.toast.success(
          kind === 'activate'
            ? `${admin.email} fue activado.`
            : `${admin.email} fue desactivado y perdió el acceso.`,
        );
      }
    } catch (err) {
      this.pending.set(null);
      this.toast.error(toFriendlyError(err).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected closeCredential() {
    this.credential.set(null); // la contraseña se descarta: no se vuelve a mostrar
  }

  protected invalidEmail() {
    const c = this.createForm.controls.email;
    return c.invalid && c.touched;
  }

  private replace(updated: AdminUser) {
    this.admins.update((list) => list.map((a) => (a.id === updated.id ? updated : a)));
  }
}
