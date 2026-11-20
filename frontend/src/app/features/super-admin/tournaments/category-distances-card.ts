import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { toFriendlyError } from '../../../core/api/api-error';
import type { AdminTournamentDetail, CategoryDistances } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { DEFAULT_CATEGORY_DISTANCES, PLAYER_CATEGORIES } from '../../../shared/player-category/player-category';
import { TournamentsApi } from '../../tournaments/tournaments-api';
import { CategoryDistancesEditor, validDistances } from '../../tournaments/ui/category-distances-editor';

/**
 * Hándicap (SUPER_ADMIN, gestión → Formato): tabla de distancias por categoría del torneo.
 * Se puede cambiar hasta que se juegue la primera partida; al guardar, cada inscrito con categoría
 * toma su nueva distancia.
 */
@Component({
  selector: 'app-category-distances-card',
  imports: [Alert, CategoryDistancesEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card block">
      <h2>Distancias por categoría</h2>
      <p class="text-muted intro">Cada jugador juega a la distancia de su categoría; la ventaja de cada partida es la diferencia.</p>
      @if (locked()) {
        <app-alert kind="info">{{ lockReason() }}</app-alert>
      }
      <app-category-distances-editor [value]="draft()" (valueChange)="draft.set($event)" [disabled]="locked() || busy()" />
      @if (!locked()) {
        <div class="actions">
          <button type="button" class="btn btn--ghost" [disabled]="!dirty() || busy()" (click)="reset()">Deshacer cambios</button>
          <button type="button" class="btn btn--primary" [disabled]="!dirty() || !valid() || busy()" (click)="save()">
            {{ busy() ? 'Guardando…' : 'Guardar distancias' }}
          </button>
        </div>
      }
    </section>
  `,
  styles: `
    h2 { margin: 0 0 var(--space-1); }
    .intro { margin: 0 0 var(--space-3); }
    app-alert { display: block; margin-bottom: var(--space-3); }
    .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--space-2); margin-top: var(--space-3); }
  `,
})
export class CategoryDistancesCard {
  private readonly api = inject(TournamentsApi);
  private readonly toast = inject(ToastService);

  readonly tournament = input.required<AdminTournamentDetail>();
  readonly changed = output<void>();

  private readonly saved = computed(() => this.tournament().categoryDistances ?? DEFAULT_CATEGORY_DISTANCES);
  protected readonly draft = linkedSignal<CategoryDistances>(() => ({ ...this.saved() }));
  protected readonly dirty = computed(() => PLAYER_CATEGORIES.some((c) => this.draft()[c] !== this.saved()[c]));
  protected readonly valid = computed(() => validDistances(this.draft()));
  protected readonly locked = computed(() => !this.tournament().allowedActions.editCategoryDistances);
  protected readonly lockReason = computed(() =>
    this.tournament().status === 'FINALIZADO'
      ? 'El torneo está finalizado: la tabla es de solo lectura.'
      : 'La tabla quedó bloqueada porque ya se jugó la primera partida del torneo: así todos los de una misma categoría juegan a la misma distancia.',
  );
  protected readonly busy = signal(false);

  protected reset() {
    this.draft.set({ ...this.saved() });
  }

  protected async save() {
    this.busy.set(true);
    try {
      await this.api.setCategoryDistances(this.tournament().id, this.draft());
      const withCategory = this.tournament().enrollments.filter((e) => e.category).length;
      this.toast.success(
        withCategory ? `Distancias guardadas: se actualizaron ${withCategory} inscritos.` : 'Distancias guardadas.',
      );
      this.changed.emit();
    } catch (err) {
      const friendly = toFriendlyError(err);
      this.toast.error([friendly.message, ...friendly.details].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
