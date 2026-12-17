import { NgTemplateOutlet } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { apiErrorCode, toFriendlyError } from '../../../core/api/api-error';
import type { AdminMatchDetail } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { ADMIN_MATCHES_URL, MatchesApi } from '../../matches/matches-api';
import { LOG_ACTION_LABELS, OUTCOME_LABELS, formatAverage, formatDateTime } from '../../matches/match-format';
import { type ResultField, type ResultInput, type SetMatchInput, type Side, evaluateResult, expectedYellowInnings, otherSide } from '../../matches/result-rules';
import { SetsResultPanel } from './sets-result-panel';
import { SheetPhotoField } from './sheet-photo-field';

type NumberField =
  | 'caromsA' | 'caromsB' | 'inningsA' | 'inningsB' | 'highRunA' | 'highRunB'
  | 'highRunInningA' | 'highRunInningB' | 'tiebreakA' | 'tiebreakB';

/** Campos que pueden quedar vacíos sin ser un error por sí mismos (el validador dice cuándo hacen falta). */
const OPTIONAL_FIELDS: readonly ResultField[] = ['tiebreakA', 'tiebreakB', 'highRunInningA', 'highRunInningB'];

/**
 * Carga / corrección del resultado de una partida (ADMIN+). Pensada para el celular en la mesa:
 * quién salió con la blanca (arrime), números grandes con botones −/+, entradas y mayor serie (con su
 * entrada) de cada jugador, validación en vivo con las mismas reglas que el backend (result-rules.ts),
 * ganador y promedio al instante, foto de la planilla (privada), W.O. y anulación.
 */
@Component({
  selector: 'app-result-page',
  imports: [NgTemplateOutlet, ReactiveFormsModule, RouterLink, Alert, Icon, Modal, PlayerAvatar, SheetPhotoField, SetsResultPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './result-page.html',
  styleUrl: './result-page.scss',
})
export class ResultPage {
  private readonly api = inject(MatchesApi);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder).nonNullable;

  readonly id = input.required<string>();
  /** URL del listado desde el que se llegó (para volver con los mismos filtros). */
  readonly volver = input<string>();

  protected readonly resource = httpResource<AdminMatchDetail>(() => `${ADMIN_MATCHES_URL}/${this.id()}`);
  protected readonly d = computed(() => (this.resource.hasValue() ? this.resource.value() : undefined));
  protected readonly loadError = computed(() => (this.resource.error() ? toFriendlyError(this.resource.error()) : null));

  protected readonly form = this.fb.group({
    breakSide: this.fb.control<Side | null>(null),
    caromsA: this.fb.control<number | null>(null),
    caromsB: this.fb.control<number | null>(null),
    inningsA: this.fb.control<number | null>(null),
    inningsB: this.fb.control<number | null>(null),
    highRunA: this.fb.control<number | null>(null),
    highRunB: this.fb.control<number | null>(null),
    highRunInningA: this.fb.control<number | null>(null),
    highRunInningB: this.fb.control<number | null>(null),
    tiebreakA: this.fb.control<number | null>(null),
    tiebreakB: this.fb.control<number | null>(null),
  });
  protected readonly values = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  protected readonly sides: readonly Side[] = ['A', 'B'];

  protected readonly submitted = signal(false);
  protected readonly busy = signal(false);
  protected readonly woOpen = signal(false);
  protected readonly annulOpen = signal(false);
  protected readonly woSide = signal<Side>('A');
  protected readonly note = signal('');

  // Foto de la planilla (privada): elegida / quitada en <app-sheet-photo-field>, se envía al guardar
  protected readonly photoFile = signal<File | null>(null);
  protected readonly photoRemoved = signal(false);

  protected readonly outcomeLabels = OUTCOME_LABELS;
  protected readonly logLabels = LOG_ACTION_LABELS;
  protected readonly when = formatDateTime;

  protected readonly backUrl = computed(() => {
    const v = this.volver();
    if (v?.startsWith('/admin/')) return v;
    const t = this.d()?.tournament.id;
    return t ? `/admin/torneos/${t}/partidas` : '/admin/partidas';
  });
  protected readonly match = computed(() => this.d()?.match);
  protected readonly ready = computed(() => !!this.match()?.a.player && !!this.match()?.b.player);
  protected readonly isAutomatic = computed(() => !!this.match()?.result.isAutomatic && this.match()?.status === 'FINALIZADA');
  protected readonly canEdit = computed(() => !!this.d()?.allowedActions.enterResults && this.ready() && !this.isAutomatic());
  protected readonly isCorrection = computed(() => this.match()?.status === 'FINALIZADA');
  protected readonly isSetsMatch = computed(() => (this.d()?.rules.bestOfSets ?? 1) > 1);
  protected readonly hasSavedSets = computed(() => (this.match()?.result.sets?.length ?? 0) > 0);

  /** Reglas efectivas (con la distancia de cada jugador si hay hándicap). */
  protected readonly ctx = computed(() => {
    const r = this.d()?.rules;
    return r
      ? { targetA: r.targetA, targetB: r.targetB, inningsLimit: r.inningsLimit, allowDraws: r.allowDraws, equalizingInning: r.equalizingInning }
      : null;
  });

  /** La amarilla: el que NO salió con la blanca (null mientras no se elija). */
  protected readonly yellow = computed(() => {
    const white = this.values().breakSide;
    return white ? otherSide(white) : null;
  });

  /** Entradas que le corresponden a la amarilla según lo que hizo la blanca (con o sin contrasalida). */
  protected readonly suggestedYellowInnings = computed(() => {
    const v = this.values();
    const r = this.d()?.rules;
    const white = v.breakSide;
    if (!r || !white) return null;
    const innings = white === 'A' ? v.inningsA : v.inningsB;
    if (innings == null) return null;
    const reached = (white === 'A' ? v.caromsA : v.caromsB) === (white === 'A' ? r.targetA : r.targetB);
    return expectedYellowInnings(innings, reached, r.equalizingInning);
  });

  /** Evaluación en vivo: null mientras falten los datos básicos. */
  protected readonly evaluation = computed(() => {
    const v = this.values();
    const ctx = this.ctx();
    const basics = [v.breakSide, v.caromsA, v.caromsB, v.inningsA, v.inningsB, v.highRunA, v.highRunB];
    if (!ctx || basics.some((x) => x === null || x === undefined)) return null;
    return evaluateResult(this.input(), ctx);
  });

  protected readonly showTiebreak = computed(() => {
    const v = this.values();
    return !!this.evaluation()?.needsTiebreak || v.tiebreakA != null || v.tiebreakB != null;
  });

  /** Promedio en vivo de cada jugador (carambolas reales ÷ entradas; la ventaja no cuenta): "0,750". */
  protected readonly avgA = computed(() => formatAverage(this.values().caromsA ?? null, this.values().inningsA ?? null));
  protected readonly avgB = computed(() => formatAverage(this.values().caromsB ?? null, this.values().inningsB ?? null));

  /** Texto del resultado en vivo: "Gana José Pérez (llegó a su distancia)". */
  protected readonly summary = computed(() => {
    const e = this.evaluation();
    const m = this.match();
    if (!e || !m) return null;
    if (!e.valid) return e.needsTiebreak ? 'Terminaron igualados: carga los tiros de desempate.' : null;
    if (!e.winnerSide) return 'Empate';
    const name = (e.winnerSide === 'A' ? m.a : m.b).label;
    const why: Record<NonNullable<typeof e.decidedBy>, string> = {
      DISTANCIA: 'llegó a su distancia',
      LIMITE_ENTRADAS: 'mayor puntaje al límite de entradas',
      DESEMPATE: 'por desempate',
      EMPATE: '',
      SETS: 'por sets',
      EXTRA_SET: 'en set extra',
    };
    const reason = why[e.decidedBy!];
    return `Gana ${name}${reason ? ` (${reason})` : ''}`;
  });

  constructor() {
    // Al cargar (o recargar) la partida: precarga el resultado si ya tenía uno
    effect(() => {
      const m = this.match();
      if (!m) return;
      untracked(() => {
        const r = m.result;
        const played = m.status === 'FINALIZADA' && r.outcome === 'NORMAL';
        this.form.reset({
          // Un resultado cargado antes de registrar la blanca no la tiene: se pide al corregir
          breakSide: played ? r.breakSide : null,
          caromsA: played ? r.caromsA : null,
          caromsB: played ? r.caromsB : null,
          inningsA: played ? r.inningsA : null,
          inningsB: played ? r.inningsB : null,
          highRunA: played ? r.highRunA : null,
          highRunB: played ? r.highRunB : null,
          highRunInningA: played ? r.highRunInningA : null,
          highRunInningB: played ? r.highRunInningB : null,
          tiebreakA: played ? r.tiebreakA : null,
          tiebreakB: played ? r.tiebreakB : null,
        });
        this.photoFile.set(null);
        this.photoRemoved.set(false);
        this.submitted.set(false);
      });
    });

    // Al cargar las entradas de la blanca, completa las de la amarilla si todavía están vacías
    effect(() => {
      const suggested = this.suggestedYellowInnings();
      const yellow = this.yellow();
      if (suggested === null || !yellow || !this.canEdit()) return;
      untracked(() => {
        const control = this.form.controls[yellow === 'A' ? 'inningsA' : 'inningsB'];
        if (control.value === null) control.setValue(suggested);
      });
    });
  }

  /** Errores de un campo: se muestran si tiene valor o si ya se intentó guardar. */
  protected errorsFor(field: ResultField): string[] {
    const e = this.evaluation();
    const v = this.values() as Record<string, number | null | undefined>;
    const messages = e?.errors.filter((x) => x.field === field).map((x) => x.message) ?? [];
    if (field !== 'result' && v[field] == null) {
      if (OPTIONAL_FIELDS.includes(field)) return this.submitted() ? messages : [];
      return this.submitted() ? [field === 'breakSide' ? 'Elige quién salió con la blanca.' : 'Obligatorio.'] : [];
    }
    return messages;
  }

  protected ctrl(field: NumberField) {
    return this.form.controls[field];
  }

  protected step(field: NumberField, delta: number) {
    const control = this.form.controls[field];
    const next = Math.max(0, (control.value ?? 0) + delta);
    control.setValue(next);
    control.markAsDirty();
  }

  protected setBreakSide(side: Side) {
    this.form.controls.breakSide.setValue(side);
    this.form.controls.breakSide.markAsDirty();
  }

  /** Usa las entradas sugeridas para la amarilla. */
  protected useSuggestedInnings() {
    const yellow = this.yellow();
    const suggested = this.suggestedYellowInnings();
    if (yellow && suggested !== null) this.form.controls[yellow === 'A' ? 'inningsA' : 'inningsB'].setValue(suggested);
  }

  /** El jugador llegó a su distancia: completa las carambolas de un toque. */
  protected fillTarget(side: Side) {
    const r = this.d()?.rules;
    if (r) this.form.controls[side === 'A' ? 'caromsA' : 'caromsB'].setValue(side === 'A' ? r.targetA : r.targetB);
  }

  protected async save() {
    this.submitted.set(true);
    const e = this.evaluation();
    if (!e?.valid) {
      this.toast.error(
        this.values().breakSide
          ? (e?.errors[0]?.message ?? 'Completa carambolas, entradas y mayor serie de los dos jugadores.')
          : 'Elige quién salió con la bola blanca.',
      );
      return;
    }

    this.busy.set(true);
    try {
      const id = this.match()!.id;
      await this.api.saveResult(id, this.input(), this.match()!.updatedAt);
      await this.savePhoto(id);
      this.toast.success(this.isCorrection() ? 'Resultado corregido.' : 'Resultado guardado.');
      await this.router.navigateByUrl(this.backUrl());
    } catch (err) {
      const friendly = toFriendlyError(err);
      this.toast.error(friendly.message);
      if (apiErrorCode(err) === 'STALE_MATCH') this.resource.reload();
    } finally {
      this.busy.set(false);
    }
  }

  protected async saveSets(payload: SetMatchInput) {
    this.busy.set(true);
    try {
      const id = this.match()!.id;
      await this.api.saveSetsResult(id, { ...payload, expectedUpdatedAt: this.match()!.updatedAt });
      await this.savePhoto(id);
      if (payload.allowPartial) {
        this.toast.success('Progreso de sets guardado (en juego).');
        this.resource.reload();
      } else {
        this.toast.success(this.isCorrection() ? 'Resultado corregido.' : 'Resultado guardado.');
        await this.router.navigateByUrl(this.backUrl());
      }
    } catch (err) {
      const friendly = toFriendlyError(err);
      this.toast.error(friendly.message);
      if (apiErrorCode(err) === 'STALE_MATCH') this.resource.reload();
    } finally {
      this.busy.set(false);
    }
  }

  protected async walkover() {
    await this.run(
      () => this.api.walkover(this.match()!.id, this.woSide(), this.note().trim() || undefined, this.match()!.updatedAt),
      'W.O. registrado.',
      true,
    );
    this.woOpen.set(false);
  }

  protected async annul() {
    await this.run(() => this.api.annul(this.match()!.id, this.note().trim() || undefined), 'Resultado anulado: la partida volvió a pendiente.');
    this.annulOpen.set(false);
  }

  protected async toggleLive() {
    const live = this.match()?.status === 'EN_JUEGO';
    await this.run(() => this.api.setStatus(this.match()!.id, live ? 'PENDIENTE' : 'EN_JUEGO'), live ? 'La partida volvió a pendiente.' : 'Partida en juego.');
  }

  protected openModal(kind: 'wo' | 'annul') {
    this.note.set('');
    this.woSide.set('A');
    (kind === 'wo' ? this.woOpen : this.annulOpen).set(true);
  }

  /** Sube o quita la foto de la planilla. El resultado ya quedó guardado: un error aquí solo se avisa. */
  private async savePhoto(matchId: number) {
    const file = this.photoFile();
    try {
      if (file) await this.api.uploadSheetPhoto(matchId, file);
      else if (this.photoRemoved()) await this.api.deleteSheetPhoto(matchId);
    } catch (err) {
      const what = file ? 'subir' : 'quitar';
      this.toast.error(`El resultado se guardó, pero no se pudo ${what} la foto de la planilla: ${toFriendlyError(err).message}`);
    }
  }

  private input(): ResultInput {
    const v = this.form.getRawValue();
    return {
      breakSide: v.breakSide!,
      caromsA: v.caromsA!,
      caromsB: v.caromsB!,
      inningsA: v.inningsA!,
      inningsB: v.inningsB!,
      highRunA: v.highRunA!,
      highRunB: v.highRunB!,
      highRunInningA: v.highRunInningA,
      highRunInningB: v.highRunInningB,
      tiebreakA: v.tiebreakA,
      tiebreakB: v.tiebreakB,
    };
  }

  private async run(action: () => Promise<unknown>, success: string, goBack = false) {
    this.busy.set(true);
    try {
      await action();
      this.toast.success(success);
      if (goBack) await this.router.navigateByUrl(this.backUrl());
      else this.resource.reload();
    } catch (err) {
      const friendly = toFriendlyError(err);
      this.toast.error(friendly.message);
      if (apiErrorCode(err) === 'STALE_MATCH') this.resource.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
