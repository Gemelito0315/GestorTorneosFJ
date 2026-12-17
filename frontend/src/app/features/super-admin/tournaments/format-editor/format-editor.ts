import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
} from '@angular/core';
import { toFriendlyError } from '../../../../core/api/api-error';
import type {
  ConfigValidation,
  GroupsPhaseConfig,
  KnockoutPhaseConfig,
  LeaguePhaseConfig,
  Pairing,
  PhaseType,
  Rules,
  RulesOverride,
  SetTiebreakMode,
  Tiebreaker,
  TournamentConfig,
} from '../../../../core/api/api.types';
import { Alert } from '../../../../shared/alert/alert';
import { Icon } from '../../../../shared/icon/icon';
import {
  ALL_TIEBREAKERS,
  PAIRING_LABELS,
  PHASE_TYPE_LABELS,
  SET_FORMAT_OPTIONS,
  SET_TIEBREAK_LABELS,
  SET_TIEBREAK_MODES,
  TIEBREAKER_LABELS,
} from '../../../tournaments/tournament-labels';
import { TournamentsApi } from '../../../tournaments/tournaments-api';
import * as ops from './format-ops';

/**
 * Editor del formato del torneo: reglas generales + fases (agregar, quitar, reordenar,
 * parámetros por tipo y reglas propias por fase). Valida en el backend mientras se edita
 * y muestra errores, advertencias y el resumen ("4 grupos de 4 · 24 partidas…").
 */
@Component({
  selector: 'app-format-editor',
  imports: [Alert, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './format-editor.html',
  styleUrl: './format-editor.scss',
})
export class FormatEditor {
  private readonly api = inject(TournamentsApi);

  readonly config = model.required<TournamentConfig>();
  readonly readonly = input(false);
  /** Inscritos reales (si ya se conocen) para validar tamaños de grupos y cupos. */
  readonly playerCount = input<number | null>(null);
  /** Cantidad de ejemplo cuando aún no hay inscritos (asistente de creación). */
  readonly defaultTestPlayers = input<number | null>(null);
  readonly validationChange = output<ConfigValidation | null>();

  /** "Probar con N jugadores": por defecto, los inscritos (o la cantidad de ejemplo). */
  protected readonly testPlayers = linkedSignal(() => this.playerCount() ?? this.defaultTestPlayers());
  protected readonly validation = signal<ConfigValidation | null>(null);
  protected readonly validating = signal(false);
  protected readonly validationError = signal<string | null>(null);

  protected readonly phaseTypes = Object.keys(PHASE_TYPE_LABELS) as PhaseType[];
  protected readonly phaseTypeLabels = PHASE_TYPE_LABELS;
  protected readonly pairingLabels = PAIRING_LABELS;
  protected readonly tiebreakerLabels = TIEBREAKER_LABELS;
  protected readonly allTiebreakers = ALL_TIEBREAKERS;
  protected readonly setFormatOptions = SET_FORMAT_OPTIONS;
  protected readonly setTiebreakLabels = SET_TIEBREAK_LABELS;
  protected readonly setTiebreakModes = SET_TIEBREAK_MODES;
  protected readonly num = ops.readNumber;

  private timer: ReturnType<typeof setTimeout> | undefined;
  private requestId = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
    // Valida (con pausa) cada vez que cambia el formato o la cantidad de prueba
    effect(() => {
      const config = this.config();
      const players = this.testPlayers();
      clearTimeout(this.timer);
      this.validating.set(true);
      this.timer = setTimeout(() => void this.validate(config, players), 400);
    });
  }

  private async validate(config: TournamentConfig, players: number | null) {
    const id = ++this.requestId;
    try {
      const result = await this.api.validateConfig(config, players);
      if (id !== this.requestId) return; // llegó una respuesta vieja
      this.validation.set(result);
      this.validationError.set(null);
      this.validationChange.emit(result);
    } catch (err) {
      if (id !== this.requestId) return;
      const friendly = toFriendlyError(err);
      this.validation.set(null);
      this.validationError.set([friendly.message, ...friendly.details].join(' '));
      this.validationChange.emit(null);
    } finally {
      if (id === this.requestId) this.validating.set(false);
    }
  }

  // ── Reglas generales ──
  protected setRule<K extends keyof Rules>(key: K, value: Rules[K]) {
    this.config.update((c) => ops.updateRules(c, { [key]: value } as Partial<Rules>));
  }
  protected setPoints(key: keyof Rules['points'], value: number | null) {
    this.config.update((c) => ops.updateRules(c, { points: { ...c.rules.points, [key]: value ?? 0 } }));
  }
  protected applySetsPoints() {
    this.config.update((c) => ops.updateRules(c, { points: { win: 3, draw: 2, loss: 1 } }));
  }
  protected setBestOfSets(event: Event) {
    const bestOfSets = Number((event.target as HTMLSelectElement).value) || 1;
    this.config.update((c) =>
      ops.updateRules(c, {
        bestOfSets,
        setTiebreakMode: bestOfSets > 1 ? (c.rules.setTiebreakMode ?? 'CHOICE') : undefined,
      }),
    );
  }
  protected setSetTiebreakMode(event: Event) {
    const mode = (event.target as HTMLSelectElement).value as SetTiebreakMode;
    this.config.update((c) => ops.updateRules(c, { setTiebreakMode: mode }));
  }
  protected phaseBestOfSets(index: number, event: Event) {
    const raw = (event.target as HTMLSelectElement).value;
    this.setOverride(index, 'bestOfSets', raw === '' ? undefined : Number(raw));
  }
  protected phaseSetTiebreakMode(index: number, event: Event) {
    const raw = (event.target as HTMLSelectElement).value;
    this.setOverride(index, 'setTiebreakMode', raw === '' ? undefined : (raw as SetTiebreakMode));
  }
  protected moveTiebreaker(index: number, dir: -1 | 1) {
    this.config.update((c) => ops.moveTiebreaker(c, index, dir));
  }
  protected toggleTiebreaker(t: Tiebreaker) {
    this.config.update((c) => ops.toggleTiebreaker(c, t));
  }

  // ── Fases ──
  protected patchPhase(index: number, patch: ops.PhasePatch) {
    this.config.update((c) => ops.updatePhase(c, index, patch));
  }
  /** Valor de un <select> de vueltas (1 = ida, 2 = ida y vuelta). */
  protected legs(event: Event): 1 | 2 {
    return (event.target as HTMLSelectElement).value === '2' ? 2 : 1;
  }
  protected changeType(index: number, event: Event) {
    this.config.update((c) => ops.changePhaseType(c, index, (event.target as HTMLSelectElement).value as PhaseType));
  }
  protected addPhase() {
    this.config.update(ops.addPhase);
  }
  protected removePhase(index: number) {
    this.config.update((c) => ops.removePhase(c, index));
  }
  protected movePhase(index: number, dir: -1 | 1) {
    this.config.update((c) => ops.movePhase(c, index, dir));
  }
  protected setOverride<K extends keyof RulesOverride>(index: number, key: K, value: RulesOverride[K] | undefined) {
    this.config.update((c) => ops.setOverride(c, index, key, value));
  }
  protected setGroupsMode(index: number, event: Event, phase: GroupsPhaseConfig) {
    const mode = (event.target as HTMLSelectElement).value as GroupsPhaseConfig['groups']['mode'];
    this.patchPhase(index, { groups: { ...phase.groups, mode } });
  }
  protected setBestRanked(index: number, phase: GroupsPhaseConfig, enabled: boolean, count?: number | null) {
    this.patchPhase(index, {
      bestRanked: enabled ? { position: phase.qualifiersPerGroup + 1, count: count ?? phase.bestRanked?.count ?? 1 } : null,
    });
  }
  protected setQualifiersPerGroup(index: number, phase: GroupsPhaseConfig, value: number | null) {
    const q = value ?? 0;
    this.patchPhase(index, {
      qualifiersPerGroup: q,
      bestRanked: phase.bestRanked ? { ...phase.bestRanked, position: q + 1 } : null,
    });
  }
  protected pairing(event: Event): Pairing {
    return (event.target as HTMLSelectElement).value as Pairing;
  }
  /** "Entran los que clasifiquen": el cruce es siempre por ranking; al quitarlo se sugieren los clasificados. */
  protected setAutoEntrants(index: number, enabled: boolean) {
    this.patchPhase(index, enabled ? { entrants: 'AUTO', pairing: 'RANKED' } : { entrants: this.suggestedEntrants(index) });
  }
  /** Rellena los cupos de la eliminación con los clasificados de la fase anterior (según la validación). */
  protected suggestedEntrants(index: number): number | null {
    return this.validation()?.summary.phases[index - 1]?.qualifiers ?? null;
  }

  /** Problemas que dependen de la cantidad de jugadores (advertencias al crear o editar). */
  protected deferredWarnings(v: ConfigValidation) {
    return v.warnings.filter((w) => w.deferred);
  }

  protected issuesFor(index: number): string[] {
    const prefix = `phases[${index}]`;
    return (this.validation()?.errors ?? []).filter((e) => e.path.startsWith(prefix)).map((e) => e.message);
  }

  protected asGroups(p: unknown) {
    return p as GroupsPhaseConfig;
  }
  protected asLeague(p: unknown) {
    return p as LeaguePhaseConfig;
  }
  protected asKnockout(p: unknown) {
    return p as KnockoutPhaseConfig;
  }
}
