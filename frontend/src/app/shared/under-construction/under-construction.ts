import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { inject } from '@angular/core';
import { Icon } from '../icon/icon';

/**
 * Página "en construcción". El título puede venir por input o por `data.title` de la ruta:
 * { path: 'torneos', component: UnderConstruction, data: { title: 'Torneos' } }
 */
@Component({
  selector: 'app-under-construction',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="uc card">
      <span class="uc__icon"><app-icon name="tools" [size]="32" /></span>
      <h1 class="uc__title">{{ title() ?? routeTitle }}</h1>
      <p class="text-muted">
        Esta sección está en construcción. Muy pronto podrás usarla desde aquí.
      </p>
      <span class="balls" aria-hidden="true"><i></i><i></i><i></i></span>
    </section>
  `,
  styles: `
    .uc {
      max-width: 560px;
      margin: var(--space-6) auto;
      text-align: center;
    }
    .uc__icon {
      display: inline-grid;
      place-items: center;
      width: 64px;
      height: 64px;
      margin-bottom: var(--space-3);
      border-radius: 50%;
      background: var(--color-warning-bg);
      color: var(--color-warning);
    }
    .uc__title {
      font-size: var(--fs-2xl);
    }
  `,
})
export class UnderConstruction {
  readonly title = input<string>();
  protected readonly routeTitle =
    (inject(ActivatedRoute).snapshot.data['title'] as string | undefined) ?? 'En construcción';
}
