import { Injectable, signal } from '@angular/core';

export type ToastKind = 'success' | 'error' | 'info';

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

/** Notificaciones breves ("Admin desactivado", "Contraseña actualizada"…). */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private nextId = 1;
  readonly toasts = signal<Toast[]>([]);

  success(message: string) {
    this.show('success', message);
  }
  error(message: string) {
    this.show('error', message);
  }
  info(message: string) {
    this.show('info', message);
  }

  dismiss(id: number) {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  private show(kind: ToastKind, message: string, durationMs = 4500) {
    const id = this.nextId++;
    this.toasts.update((list) => [...list, { id, kind, message }]);
    if (typeof window !== 'undefined') {
      setTimeout(() => this.dismiss(id), durationMs);
    }
  }
}
