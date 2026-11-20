import { Injectable, signal } from '@angular/core';

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
}

export interface ToastOptions {
  /** null = se queda hasta que el usuario lo cierre. */
  durationMs?: number | null;
  /** Botón dentro del aviso (p. ej. "Recargar"). */
  action?: ToastAction;
}

/** Notificaciones breves ("Admin desactivado", "Contraseña actualizada"…). */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private nextId = 1;
  readonly toasts = signal<Toast[]>([]);

  success(message: string, options?: ToastOptions) {
    this.show('success', message, options);
  }
  error(message: string, options?: ToastOptions) {
    this.show('error', message, options);
  }
  info(message: string, options?: ToastOptions) {
    this.show('info', message, options);
  }

  dismiss(id: number) {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  private show(kind: ToastKind, message: string, { durationMs = 4500, action }: ToastOptions = {}) {
    const id = this.nextId++;
    this.toasts.update((list) => [...list, { id, kind, message, ...(action ? { action } : {}) }]);
    if (typeof window !== 'undefined' && durationMs !== null) {
      setTimeout(() => this.dismiss(id), durationMs);
    }
  }
}
