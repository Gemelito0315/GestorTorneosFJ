import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Columna OBSERVACIÓN de las tablas (como en las planillas): qué le toca al jugador en la
 * eliminación siguiente. El texto viene del backend ("Directo a ronda de 64", "Ronda de ajuste",
 * "Eliminado", "Clasificado a octavos de final", "No se presentó"); aquí solo se elige el color.
 */
@Component({
  selector: 'app-observation-tag',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge obs" [class]="tone()">{{ text() }}</span>`,
  styles: `.obs { font-size: 11px; white-space: nowrap; }`,
})
export class ObservationTag {
  readonly text = input.required<string>();

  protected readonly tone = computed(() => {
    const t = this.text();
    if (t === 'Eliminado') return 'badge--neutral';
    if (t === 'No se presentó') return 'badge--danger';
    if (t === 'Ronda de ajuste') return 'badge--warning';
    return 'badge--success'; // directo o clasificado
  });
}
