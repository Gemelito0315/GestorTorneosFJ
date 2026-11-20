import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { toFriendlyError } from '../../../core/api/api-error';
import type { AdminTournamentDetail, TournamentConfig, TournamentShift, TournamentVenue } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { formatShiftTitle, fromLocalInput, toLocalInput } from '../../matches/match-format';
import { TournamentsApi } from '../../tournaments/tournaments-api';

interface ShiftForm {
  id: number | null;
  /** Valor de <input type="datetime-local"> en la hora del club. */
  startsAt: string;
  /** Sede → mesas elegidas. */
  tables: Record<string, number[]>;
}

/** Mesas de una sede: las numeradas o, si no, 1…tableCount. */
export function venueTables(v: TournamentVenue): number[] {
  return v.tables?.length ? [...v.tables].sort((a, b) => a - b) : Array.from({ length: v.tableCount }, (_, i) => i + 1);
}

/**
 * Los turnos sortean la primera fase, de grupos por "jugadores por grupo"; si sigue una eliminación,
 * con "los que clasifiquen". Copia del aviso del backend (shiftFormatProblem) para no ofrecer
 * turnos que el backend va a rechazar.
 */
export function shiftFormatProblem(config: TournamentConfig): string | null {
  const [first, next, ...rest] = config.phases;
  if (first?.type !== 'GRUPOS') return 'Los turnos son para torneos que empiezan con una fase de grupos.';
  if (first.groups.mode !== 'PLAYERS_PER_GROUP') return 'Con turnos, los grupos se arman por "jugadores por grupo" (cámbialo en Formato).';
  if (next && (next.type !== 'ELIMINACION' || next.entrants !== 'AUTO' || next.pairing !== 'RANKED')) {
    return 'Con turnos, la fase siguiente debe ser una eliminación con "Entran los que clasifiquen" (cámbialo en Formato).';
  }
  return rest.length ? 'Con turnos, el formato puede tener como mucho una fase de grupos y una eliminación.' : null;
}

/**
 * "Horarios de grupos" (SUPER_ADMIN): turnos de la fase de grupos con su día, hora y mesas.
 * Los grupos de cada turno se sortean en Inscripciones (ADMIN).
 */
@Component({
  selector: 'app-shifts-editor',
  imports: [Alert, Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card block">
      <h2>Horarios de grupos</h2>
      <p class="text-muted">
        Turnos de la fase de grupos: día, hora y mesas. Los grupos se sortean dentro de cada turno (en Inscripciones) y se
        numeran en orden: Grupo 1, Grupo 2…
      </p>
      @if (problem(); as p) {
        <app-alert kind="info">{{ p }}</app-alert>
      }
      @if (!problem() || shifts().length) {
        @if (!venues().length && canManage()) {
          <app-alert kind="warning">El torneo no tiene sedes: los turnos irán sin mesas. Agrégalas en Datos.</app-alert>
        }
        <ul class="shifts">
          @for (s of shifts(); track s.id) {
            <li class="shift solid">
              <div class="shift__main">
                <strong>{{ title(s.startsAt) }}</strong>
                <span class="text-muted">{{ summary(s) }}</span>
                @if (s.tableWarning) {
                  <span class="badge badge--warning shift__warn"><app-icon name="alert" [size]="14" /> {{ s.tableWarning }}</span>
                }
              </div>
              @if (canManage()) {
                <div class="shift__actions">
                  <button type="button" class="btn btn--ghost btn--sm" [disabled]="busy()" (click)="openEdit(s)"
                          [attr.aria-label]="'Editar el turno del ' + title(s.startsAt)">
                    <app-icon name="edit" [size]="16" /> Editar
                  </button>
                  <button type="button" class="btn btn--ghost btn--sm danger-text" [disabled]="busy()" (click)="deleting.set(s)"
                          [attr.aria-label]="'Eliminar el turno del ' + title(s.startsAt)">
                    <app-icon name="trash" [size]="16" /> Eliminar
                  </button>
                </div>
              }
            </li>
          } @empty {
            <li class="text-muted">Sin turnos: los grupos se sortean una sola vez con todos los inscritos.</li>
          }
        </ul>
        @if (canManage() && !problem()) {
          <button type="button" class="btn btn--secondary" [disabled]="busy()" (click)="openCreate()">
            <app-icon name="plus" [size]="16" /> Agregar turno
          </button>
          @if (!shifts().length && tournament().enrollments.length) {
            <p class="form-hint">Los {{ tournament().enrollments.length }} inscritos actuales quedan en el primer turno; después puedes moverlos.</p>
          }
        }
      }
    </section>

    <app-modal [open]="!!form()" (closed)="form.set(null)" [title]="form()?.id ? 'Editar turno' : 'Nuevo turno'">
      @if (form(); as f) {
        <label class="form-field">
          <span class="form-label">Día y hora</span>
          <input class="form-control" type="datetime-local" required [value]="f.startsAt" (input)="setStart($any($event.target).value)" />
        </label>
        @for (v of venues(); track v.id) {
          <fieldset class="tables">
            <legend class="form-label">
              Mesas de {{ v.name }} <span class="text-muted">({{ (f.tables[v.id] ?? []).length }})</span>
              <button type="button" class="btn btn--ghost btn--sm" (click)="toggleAll(v)">
                {{ (f.tables[v.id] ?? []).length === venueTables(v).length ? 'Ninguna' : 'Todas' }}
              </button>
            </legend>
            <div class="chips">
              @for (n of venueTables(v); track n) {
                <label class="chip" [class.is-on]="(f.tables[v.id] ?? []).includes(n)">
                  <input type="checkbox" [checked]="(f.tables[v.id] ?? []).includes(n)" (change)="toggle(v.id, n)" />
                  {{ n }}
                </label>
              }
            </div>
          </fieldset>
        }
        @if (error(); as e) { <app-alert kind="error">{{ e }}</app-alert> }
      }
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="form.set(null)">Cancelar</button>
        <button type="button" class="btn btn--primary" [disabled]="busy() || !form()?.startsAt" (click)="save()">Guardar</button>
      </div>
    </app-modal>

    <app-modal [open]="!!deleting()" (closed)="deleting.set(null)" title="¿Eliminar el turno?">
      @if (deleting(); as s) {
        <p>Se eliminará el turno del {{ title(s.startsAt) }}.</p>
        @if (s.playerCount) {
          <app-alert kind="warning">Tiene {{ s.playerCount }} inscritos: primero muévelos a otro turno en Inscripciones.</app-alert>
        }
      }
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="deleting.set(null)">Cancelar</button>
        <button type="button" class="btn btn--danger" [disabled]="busy()" (click)="remove()">Eliminar</button>
      </div>
    </app-modal>
  `,
  styles: `
    .shifts { display: grid; gap: var(--space-2); margin: var(--space-3) 0; padding: 0; list-style: none; }
    .shift { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-2); padding: var(--space-3); border-radius: var(--radius-md); }
    .shift__main { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: var(--fs-sm); }
    .shift__warn { align-self: flex-start; white-space: normal; text-align: left; margin-top: var(--space-1); }
    .shift__actions { display: flex; gap: var(--space-1); }
    .danger-text { color: var(--color-red-strong); }
    .tables { border: 0; padding: 0; margin: var(--space-3) 0 0; }
    .tables legend { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-2); }
    .chips { display: flex; flex-wrap: wrap; gap: var(--space-1); }
    .chip { display: inline-flex; align-items: center; justify-content: center; min-width: 44px; min-height: 40px; padding: 0 var(--space-2);
      border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer; font-weight: var(--fw-semibold); font-variant-numeric: tabular-nums;
      input { position: absolute; opacity: 0; width: 1px; height: 1px; }
      &:focus-within { outline: 2px solid var(--color-teal-strong); outline-offset: 2px; } }
    .chip.is-on { background: var(--color-teal-soft); border-color: var(--color-teal-strong); color: var(--color-teal-strong); }
  `,
})
export class ShiftsEditor {
  private readonly api = inject(TournamentsApi);
  private readonly toast = inject(ToastService);

  readonly tournament = input.required<AdminTournamentDetail>();
  /** El torneo cambió (el padre recarga). */
  readonly changed = output<void>();

  protected readonly shifts = computed(() => this.tournament().shifts ?? []);
  protected readonly venues = computed(() => (this.tournament().venues ?? []).filter((v) => v.name));
  protected readonly canManage = computed(() => this.tournament().allowedActions.manageShifts);
  protected readonly problem = computed(() => shiftFormatProblem(this.tournament().config));
  protected readonly title = formatShiftTitle;
  protected readonly venueTables = venueTables;

  protected readonly form = signal<ShiftForm | null>(null);
  protected readonly deleting = signal<TournamentShift | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected summary(s: TournamentShift): string {
    const tables = s.tableCount ? `${s.tableCount} ${s.tableCount === 1 ? 'mesa' : 'mesas'}` : 'sin mesas';
    const players = `${s.playerCount} ${s.playerCount === 1 ? 'inscrito' : 'inscritos'}`;
    const groups = s.groupRange
      ? s.groupRange.first === s.groupRange.last ? `Grupo ${s.groupRange.first}` : `Grupos ${s.groupRange.first}–${s.groupRange.last}`
      : 'sin sortear';
    return `${tables} · ${players} · ${groups}`;
  }

  protected openCreate() {
    const last = this.shifts().at(-1);
    // Por defecto: todas las mesas de todas las sedes
    const tables = Object.fromEntries(this.venues().map((v) => [v.id, venueTables(v)]));
    this.error.set(null);
    this.form.set({ id: null, startsAt: last ? toLocalInput(last.startsAt) : `${this.tournament().startDate}T14:00`, tables });
  }

  protected openEdit(s: TournamentShift) {
    this.error.set(null);
    this.form.set({ id: s.id, startsAt: toLocalInput(s.startsAt), tables: Object.fromEntries(s.tables.map((t) => [t.venueId, [...t.tables]])) });
  }

  protected setStart(value: string) {
    this.form.update((f) => (f ? { ...f, startsAt: value } : f));
  }

  protected toggle(venueId: string, table: number) {
    this.form.update((f) => {
      if (!f) return f;
      const current = f.tables[venueId] ?? [];
      const next = current.includes(table) ? current.filter((n) => n !== table) : [...current, table].sort((a, b) => a - b);
      return { ...f, tables: { ...f.tables, [venueId]: next } };
    });
  }

  protected toggleAll(v: TournamentVenue) {
    this.form.update((f) => {
      if (!f) return f;
      const all = venueTables(v);
      return { ...f, tables: { ...f.tables, [v.id]: (f.tables[v.id] ?? []).length === all.length ? [] : all } };
    });
  }

  protected async save() {
    const f = this.form()!;
    const startsAt = fromLocalInput(f.startsAt);
    if (!startsAt) return;
    const tables = Object.entries(f.tables)
      .filter(([venueId, list]) => list.length && this.venues().some((v) => v.id === venueId))
      .map(([venueId, list]) => ({ venueId, tables: list }));
    this.busy.set(true);
    this.error.set(null);
    try {
      const t = this.tournament();
      const result = f.id ? await this.api.updateShift(t.id, f.id, { startsAt, tables }) : await this.api.createShift(t.id, { startsAt, tables });
      this.toast.success(f.id ? 'Turno actualizado.' : 'Turno creado.');
      if (result.fixtureDiscarded) this.toast.info('El fixture sin turnos se descartó: genéralo de nuevo para crear las fases.');
      this.form.set(null);
      this.changed.emit();
    } catch (err) {
      // GROUP_NUMBERS_LOCKED y compañía: el backend explica qué turno lo impide
      this.error.set(toFriendlyError(err).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove() {
    const s = this.deleting()!;
    this.busy.set(true);
    try {
      await this.api.deleteShift(this.tournament().id, s.id);
      this.toast.success('Turno eliminado.');
      this.deleting.set(null);
      this.changed.emit();
    } catch (err) {
      this.toast.error(toFriendlyError(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
