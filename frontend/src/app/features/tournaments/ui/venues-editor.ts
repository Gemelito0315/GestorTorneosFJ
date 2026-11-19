import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import type { TournamentVenue } from '../../../core/api/api.types';
import { Icon } from '../../../shared/icon/icon';

/**
 * Sedes del torneo (clubes con su cantidad de mesas). Lo usan el asistente y la gestión del torneo.
 * El backend exige nombres únicos (las partidas guardan el nombre de la sede): aquí se avisa antes.
 */
@Component({
  selector: 'app-venues-editor',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="venues">
      <div class="venues__head">
        <h3>Sedes <span class="text-muted">(opcional)</span></h3>
        @if (!disabled()) {
          <button type="button" class="btn btn--ghost btn--sm" (click)="add()"><app-icon name="plus" [size]="16" /> Agregar sede</button>
        }
      </div>
      <p class="form-hint text-muted">Si el torneo se juega en más de un club, agrega cada sede con su cantidad de mesas.</p>

      @if (venues().length) {
        <div class="venues__list">
          @for (v of venues(); track v.id; let i = $index) {
            <div class="venue solid" role="group" [attr.aria-label]="'Sede ' + (i + 1)">
              <div class="venue__title">
                <app-icon name="building" [size]="16" /> Sede {{ i + 1 }}
                @if (!disabled()) {
                  <button type="button" class="btn btn--ghost btn--icon btn--sm" (click)="remove(i)" [attr.aria-label]="'Quitar la sede ' + (i + 1)">
                    <app-icon name="trash" [size]="16" />
                  </button>
                }
              </div>
              <label class="form-field">
                <span class="form-label">Nombre del club</span>
                <input class="form-control" maxlength="120" placeholder="Ej.: Club El Diamante" [value]="v.name" [disabled]="disabled()" (input)="set(i, 'name', text($event))" />
                @if (duplicated().has(i)) { <span class="form-error">Ya hay otra sede con este nombre.</span> }
              </label>
              <label class="form-field">
                <span class="form-label">Ciudad <span class="text-muted">(opc.)</span></span>
                <input class="form-control" maxlength="120" [value]="v.city ?? ''" [disabled]="disabled()" (input)="set(i, 'city', text($event) || null)" />
              </label>
              <label class="form-field">
                <span class="form-label">Dirección <span class="text-muted">(opc.)</span></span>
                <input class="form-control" maxlength="200" [value]="v.address ?? ''" [disabled]="disabled()" (input)="set(i, 'address', text($event) || null)" />
              </label>
              <label class="form-field">
                <span class="form-label">Mesas</span>
                <input class="form-control numeric" type="number" min="1" max="99" [value]="v.tableCount" [disabled]="disabled()" (input)="set(i, 'tableCount', tables($event))" />
              </label>
            </div>
          }
        </div>
        <p class="venues__summary text-muted numeric">
          {{ venues().length }} {{ venues().length === 1 ? 'sede' : 'sedes' }} · {{ totalTables() }} mesas en total
        </p>
      }
    </section>
  `,
  styles: `
    @use 'tokens';
    .venues { margin-top: var(--space-4); padding-top: var(--space-3); border-top: 1px solid var(--color-border); }
    .venues__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-2); }
    .venues__head h3 { margin: 0; font-size: var(--fs-lg); }
    .venues__list {
      display: grid;
      gap: var(--space-3);
      margin-top: var(--space-2);
      @include tokens.up(md) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .venue {
      display: grid;
      gap: var(--space-1) var(--space-2);
      min-width: 0;
      padding: var(--space-3);
      border-radius: var(--radius-lg);
      @include tokens.up(md) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .venue__title { grid-column: 1 / -1; display: flex; align-items: center; gap: var(--space-2); font-weight: var(--fw-semibold); }
    .venue__title button { margin-left: auto; color: var(--color-danger); }
    .venues__summary { margin: var(--space-2) 0 0; font-size: var(--fs-sm); }
  `,
})
export class VenuesEditor {
  readonly venues = model<TournamentVenue[]>([]);
  readonly disabled = input(false);

  protected readonly totalTables = computed(() => this.venues().reduce((sum, v) => sum + (v.tableCount || 0), 0));
  /** Índices de sedes con un nombre repetido (sin importar mayúsculas). */
  protected readonly duplicated = computed(() => {
    const names = this.venues().map((v) => v.name.trim().toLocaleLowerCase('es'));
    return new Set(names.flatMap((n, i) => (n && names.indexOf(n) !== i ? [i, names.indexOf(n)] : [])));
  });

  protected add() {
    const id = `sede-${Date.now().toString(36)}-${this.venues().length + 1}`;
    this.venues.update((list) => [...list, { id, name: '', tableCount: 4 }]);
  }

  protected remove(index: number) {
    this.venues.update((list) => list.filter((_, i) => i !== index));
  }

  protected set<K extends keyof TournamentVenue>(index: number, field: K, value: TournamentVenue[K]) {
    this.venues.update((list) => list.map((v, i) => (i === index ? { ...v, [field]: value } : v)));
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected tables(event: Event): number {
    const n = Number.parseInt((event.target as HTMLInputElement).value, 10);
    return Number.isInteger(n) ? Math.min(99, Math.max(1, n)) : 1;
  }
}

/** Sedes con nombre (las vacías no se envían). */
export const namedVenues = (venues: TournamentVenue[]) => venues.filter((v) => v.name.trim()).map((v) => ({ ...v, name: v.name.trim() }));
