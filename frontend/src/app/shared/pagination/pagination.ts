import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../icon/icon';

/**
 * Paginación. Dos modos:
 *  - `queryParam="pagina"` → enlaces reales (?pagina=2): SEO, compartir enlace, botón atrás.
 *  - sin queryParam → botones que emiten (pageChange).
 */
@Component({
  selector: 'app-pagination',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (totalPages() > 1) {
      <nav class="pagination" aria-label="Paginación">
        @if (queryParam(); as qp) {
          <a
            class="btn btn--secondary btn--sm"
            [class.is-disabled]="page() <= 1"
            [attr.aria-disabled]="page() <= 1"
            [routerLink]="[]"
            [queryParams]="paramsFor(page() - 1)"
            queryParamsHandling="merge"
            rel="prev"
          ><app-icon name="chevron-left" [size]="16" /> Anterior</a>
          <span class="pagination__info numeric" aria-live="polite">Página {{ page() }} de {{ totalPages() }}</span>
          <a
            class="btn btn--secondary btn--sm"
            [class.is-disabled]="page() >= totalPages()"
            [attr.aria-disabled]="page() >= totalPages()"
            [routerLink]="[]"
            [queryParams]="paramsFor(page() + 1)"
            queryParamsHandling="merge"
            rel="next"
          >Siguiente <app-icon name="chevron-right" [size]="16" /></a>
        } @else {
          <button type="button" class="btn btn--secondary btn--sm" [disabled]="page() <= 1" (click)="pageChange.emit(page() - 1)">
            <app-icon name="chevron-left" [size]="16" /> Anterior
          </button>
          <span class="pagination__info numeric" aria-live="polite">Página {{ page() }} de {{ totalPages() }}</span>
          <button type="button" class="btn btn--secondary btn--sm" [disabled]="page() >= totalPages()" (click)="pageChange.emit(page() + 1)">
            Siguiente <app-icon name="chevron-right" [size]="16" />
          </button>
        }
      </nav>
    }
    @if (total() !== null) {
      <p class="pagination__total text-muted numeric">{{ totalLabel() }}</p>
    }
  `,
  styles: `
    .pagination {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-3);
      margin-top: var(--space-5);
    }
    .pagination__info {
      font-size: var(--fs-sm);
      color: var(--color-ink-soft);
    }
    .pagination__total {
      margin: var(--space-2) 0 0;
      text-align: center;
      font-size: var(--fs-xs);
    }
    .is-disabled {
      opacity: 0.45;
      pointer-events: none;
    }
  `,
})
export class Pagination {
  readonly page = input.required<number>();
  readonly totalPages = input.required<number>();
  readonly total = input<number | null>(null);
  readonly itemLabel = input<[string, string]>(['resultado', 'resultados']);
  readonly queryParam = input<string | null>(null);
  readonly pageChange = output<number>();

  protected readonly totalLabel = computed(() => {
    const total = this.total() ?? 0;
    const [one, many] = this.itemLabel();
    return `${total} ${total === 1 ? one : many}`;
  });

  protected paramsFor(page: number) {
    // La página 1 no se pone en la URL (enlace más limpio)
    return { [this.queryParam()!]: page <= 1 ? null : page };
  }
}
