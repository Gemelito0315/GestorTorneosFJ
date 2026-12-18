import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { Page, TournamentSummary } from '../../../core/api/api.types';
import { SeoService } from '../../../core/seo/seo.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon, type IconName } from '../../../shared/icon/icon';
import { STATUS_BADGE, STATUS_LABELS, formatDateRange } from '../../tournaments/tournament-labels';
import { TOURNAMENTS_URL } from '../../tournaments/tournaments-api';

interface SummaryCard {
  label: string;
  value: number | null;
  estado?: string;
  accent?: boolean;
}

interface ShortcutCard {
  icon: IconName;
  title: string;
  text: string;
  route: string;
}

/** Inicio público conectado en tiempo real a los torneos publicados de la API. */
@Component({
  selector: 'app-home',
  imports: [RouterLink, Icon, Alert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  private readonly seo = inject(SeoService);

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly dateRange = formatDateRange;

  protected readonly enCurso = httpResource<Page<TournamentSummary>>(() => ({
    url: TOURNAMENTS_URL,
    params: { status: 'EN_CURSO', limit: 4 },
  }));
  protected readonly proximos = httpResource<Page<TournamentSummary>>(() => ({
    url: TOURNAMENTS_URL,
    params: { status: 'PROGRAMADO', limit: 4 },
  }));
  protected readonly finalizados = httpResource<Page<TournamentSummary>>(() => ({
    url: TOURNAMENTS_URL,
    params: { status: 'FINALIZADO', limit: 4 },
  }));

  protected readonly isLoading = computed(
    () => this.enCurso.isLoading() || this.proximos.isLoading() || this.finalizados.isLoading(),
  );

  protected readonly ready = computed(
    () => this.enCurso.hasValue() && this.proximos.hasValue() && this.finalizados.hasValue(),
  );

  protected readonly error = computed(() => {
    const err = this.enCurso.error() ?? this.proximos.error() ?? this.finalizados.error();
    return err ? toFriendlyError(err) : null;
  });

  protected readonly stats = computed<SummaryCard[]>(() => {
    const active = this.enCurso.hasValue() ? this.enCurso.value().total : null;
    const upcoming = this.proximos.hasValue() ? this.proximos.value().total : null;
    const finished = this.finalizados.hasValue() ? this.finalizados.value().total : null;
    const total =
      active !== null && upcoming !== null && finished !== null ? active + upcoming + finished : null;

    return [
      { label: 'En curso', value: active, estado: 'en-curso', accent: (active ?? 0) > 0 },
      { label: 'Próximos', value: upcoming, estado: 'proximos' },
      { label: 'Finalizados', value: finished, estado: 'finalizados' },
      { label: 'Torneos publicados', value: total },
    ];
  });

  protected readonly activeCount = computed(() =>
    this.enCurso.hasValue() ? this.enCurso.value().total : 0,
  );

  /** Prioriza torneos en curso, luego próximos y por último recién finalizados (máx. 6). */
  protected readonly featuredTournaments = computed<TournamentSummary[]>(() => {
    const list = [
      ...(this.enCurso.hasValue() ? this.enCurso.value().items : []),
      ...(this.proximos.hasValue() ? this.proximos.value().items : []),
      ...(this.finalizados.hasValue() ? this.finalizados.value().items : []),
    ];
    return list.slice(0, 6);
  });

  protected readonly shortcuts: ShortcutCard[] = [
    {
      icon: 'trophy',
      title: 'Torneos y llaves',
      text: 'Consulta horarios, mesas asignadas, posiciones de grupos y cuadros eliminatorios en curso.',
      route: '/torneos',
    },
    {
      icon: 'users',
      title: 'Panel de jugadores',
      text: 'Busca a cada jugador por nombre o ciudad para revisar su ficha, historial y estadísticas en su panel.',
      route: '/jugadores',
    },
    {
      icon: 'bar-chart',
      title: 'Ranking general',
      text: 'Explora la tabla general calculada con los resultados oficiales de los torneos publicados.',
      route: '/ranking',
    },
  ];

  constructor() {
    this.seo.set({
      title: 'Inicio',
      description:
        'Seguimiento en tiempo real de torneos de billar a tres bandas: programación, resultados y llaves.',
    });
  }

  protected retry() {
    this.enCurso.reload();
    this.proximos.reload();
    this.finalizados.reload();
  }
}
