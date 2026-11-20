import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { FriendlyError, toFriendlyError } from '../../../core/api/api-error';
import type { AdminPlayer, City, Page, PlayerCategory } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { CredentialModal, TemporaryCredential } from '../../../shared/credential-modal/credential-modal';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { Pagination } from '../../../shared/pagination/pagination';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { CATEGORY_LABELS, CategoryBadge, PLAYER_CATEGORIES, isPlayerCategory } from '../../../shared/player-category/player-category';
import { PLAYERS_URL, PlayersApi, filtersToParams } from '../../players/players-api';
import { PlayerForm, PlayerFormResult } from './player-form';

type AccountFilter = 'all' | 'with' | 'without';
type PendingKind = 'reset' | 'activate' | 'deactivate' | 'delete';

const PAGE_SIZE = 10;

@Component({
  selector: 'app-admin-players-page',
  imports: [ReactiveFormsModule, RouterLink, Alert, CredentialModal, Icon, Modal, Pagination, PlayerAvatar, PlayerForm, CategoryBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-players-page.html',
  styleUrl: './admin-players-page.scss',
})
export class AdminPlayersPage {
  private readonly api = inject(PlayersApi);
  private readonly toast = inject(ToastService);

  // ── Filtros ──
  protected readonly searchInput = signal('');
  private readonly search = signal(''); // con debounce
  protected readonly city = signal('');
  protected readonly category = signal<PlayerCategory | ''>('');
  protected readonly categories = PLAYER_CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly accountFilter = signal<AccountFilter>('all');
  protected readonly page = signal(1);
  protected readonly accountFilters: { id: AccountFilter; label: string }[] = [
    { id: 'all', label: 'Todos' },
    { id: 'with', label: 'Con cuenta' },
    { id: 'without', label: 'Sin cuenta' },
  ];
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  // ── Datos (se recargan solos al cambiar los filtros) ──
  protected readonly players = httpResource<Page<AdminPlayer>>(() => ({
    url: `${environment.apiUrl}/admin/players`,
    params: filtersToParams({
      search: this.search(),
      city: this.city(),
      category: this.category(),
      hasAccount: this.accountFilter() === 'all' ? undefined : this.accountFilter() === 'with',
      page: this.page(),
      limit: PAGE_SIZE,
    }),
  }));
  /** Último resultado cargado: se mantiene visible mientras llega el siguiente (sin parpadeos). */
  protected readonly result = linkedSignal<Page<AdminPlayer> | undefined, Page<AdminPlayer> | undefined>({
    source: () => (this.players.hasValue() ? this.players.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly citiesResource = httpResource<City[]>(() => `${PLAYERS_URL}/cities`);
  protected readonly cities = computed(() =>
    this.citiesResource.hasValue() ? this.citiesResource.value() : [],
  );
  protected readonly cityNames = computed(() => this.cities().map((c) => c.name));
  protected readonly loadError = computed<FriendlyError | null>(() => {
    const error = this.players.error();
    return error ? toFriendlyError(error) : null;
  });
  protected readonly hasFilters = computed(
    () => !!this.search() || !!this.city() || !!this.category() || this.accountFilter() !== 'all',
  );

  // ── Formulario crear/editar ──
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<AdminPlayer | null>(null);

  // ── Crear cuenta ──
  protected readonly accountFor = signal<AdminPlayer | null>(null);
  protected readonly accountError = signal<FriendlyError | null>(null);
  protected readonly creatingAccount = signal(false);
  protected readonly accountForm = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
  });

  // ── Confirmaciones y contraseña temporal ──
  protected readonly pending = signal<{ kind: PendingKind; player: AdminPlayer } | null>(null);
  protected readonly busy = signal(false);
  protected readonly credential = signal<TemporaryCredential | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
  }

  // ── Filtros ──
  protected onSearchInput(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    this.searchInput.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.search.set(value.trim());
      this.page.set(1);
    }, 300);
  }

  protected onCityChange(event: Event) {
    this.city.set((event.target as HTMLSelectElement).value);
    this.page.set(1);
  }

  protected onCategoryChange(event: Event) {
    const value = (event.target as HTMLSelectElement).value;
    this.category.set(isPlayerCategory(value) ? value : '');
    this.page.set(1);
  }

  protected setAccountFilter(filter: AccountFilter) {
    this.accountFilter.set(filter);
    this.page.set(1);
  }

  protected clearFilters() {
    clearTimeout(this.searchTimer);
    this.searchInput.set('');
    this.search.set('');
    this.city.set('');
    this.category.set('');
    this.accountFilter.set('all');
    this.page.set(1);
  }

  // ── Crear / editar ──
  protected openCreate() {
    this.editing.set(null);
    this.formOpen.set(true);
  }

  protected openEdit(player: AdminPlayer) {
    this.editing.set(player);
    this.formOpen.set(true);
  }

  protected onSaved(event: PlayerFormResult) {
    this.formOpen.set(false);
    this.refresh();
    if (event.mode === 'edit') {
      this.toast.success(`Se guardaron los cambios de ${event.player.name}.`);
      return;
    }
    const { player, temporaryPassword } = event.result;
    if (temporaryPassword && player.account) {
      this.credential.set({
        title: `${player.name} registrado con cuenta`,
        recipient: `${player.name} (${player.account.email})`,
        password: temporaryPassword,
      });
    } else {
      this.toast.success(`${player.name} fue registrado.`);
    }
  }

  // ── Crear cuenta ──
  protected openAccount(player: AdminPlayer) {
    this.accountForm.reset();
    this.accountError.set(null);
    this.accountFor.set(player);
  }

  protected async createAccount() {
    const player = this.accountFor();
    if (!player) return;
    if (this.accountForm.invalid) {
      this.accountForm.markAllAsTouched();
      return;
    }
    this.creatingAccount.set(true);
    this.accountError.set(null);
    try {
      const { temporaryPassword } = await this.api.createAccount(player.id, this.accountForm.getRawValue().email.trim());
      this.accountFor.set(null);
      this.refresh();
      this.credential.set({
        title: 'Cuenta creada',
        recipient: `${player.name} (${this.accountForm.getRawValue().email.trim()})`,
        password: temporaryPassword!,
      });
    } catch (err) {
      this.accountError.set(toFriendlyError(err));
    } finally {
      this.creatingAccount.set(false);
    }
  }

  // ── Acciones con confirmación ──
  protected ask(kind: PendingKind, player: AdminPlayer) {
    this.pending.set({ kind, player });
  }

  protected async confirm() {
    const action = this.pending();
    if (!action) return;
    const { kind, player } = action;
    this.busy.set(true);
    try {
      switch (kind) {
        case 'reset': {
          const password = await this.api.resetPassword(player.id);
          this.credential.set({
            title: 'Contraseña reseteada',
            recipient: `${player.name} (${player.account?.email})`,
            password,
          });
          break;
        }
        case 'activate':
        case 'deactivate':
          await this.api.setAccountActive(player.id, kind === 'activate');
          this.toast.success(
            kind === 'activate'
              ? `La cuenta de ${player.name} fue activada.`
              : `La cuenta de ${player.name} fue desactivada y perdió el acceso.`,
          );
          break;
        case 'delete':
          await this.api.remove(player.id);
          this.toast.success(`${player.name} fue eliminado.`);
          // Si era el único de la última página, volver a la anterior
          if (this.result()?.items.length === 1 && this.page() > 1) this.page.update((p) => p - 1);
          break;
      }
      this.refresh();
    } catch (err) {
      this.toast.error(toFriendlyError(err).message);
    } finally {
      this.pending.set(null);
      this.busy.set(false);
    }
  }

  protected readonly confirmTitle = computed(() => {
    switch (this.pending()?.kind) {
      case 'reset': return '¿Resetear contraseña?';
      case 'activate': return '¿Activar cuenta?';
      case 'deactivate': return '¿Desactivar cuenta?';
      case 'delete': return '¿Eliminar jugador?';
      default: return '';
    }
  });

  private refresh() {
    this.players.reload();
    this.citiesResource.reload();
  }

  protected invalidAccountEmail() {
    const c = this.accountForm.controls.email;
    return c.invalid && c.touched;
  }
}
