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
import { type ResultField, type ResultInput, type Side, evaluateResult } from '../../matches/result-rules';

type NumberField = 'caromsA' | 'caromsB' | 'innings' | 'highRunA' | 'highRunB' | 'tiebreakA' | 'tiebreakB';

/**
 * Carga / corrección del resultado de una partida (ADMIN+).
 * Diseño profesional de consola de mesa con validación en vivo, promedio dinámico,
 * soporte de subida de foto de la planilla / marcador, W.O. y anulación.
 */
@Component({
  selector: 'app-result-page',
  imports: [NgTemplateOutlet, ReactiveFormsModule, RouterLink, Alert, Icon, Modal, PlayerAvatar],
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
    caromsA: this.fb.control<number | null>(null),
    caromsB: this.fb.control<number | null>(null),
    innings: this.fb.control<number | null>(null),
    highRunA: this.fb.control<number | null>(null),
    highRunB: this.fb.control<number | null>(null),
    tiebreakA: this.fb.control<number | null>(null),
    tiebreakB: this.fb.control<number | null>(null),
  });
  private readonly values = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  protected readonly submitted = signal(false);
  protected readonly busy = signal(false);
  protected readonly woOpen = signal(false);
  protected readonly annulOpen = signal(false);
  protected readonly woSide = signal<Side>('A');
  protected readonly note = signal('');

  // Foto de planilla / acta
  protected readonly selectedPhotoFile = signal<File | null>(null);
  protected readonly photoPreviewUrl = signal<string | null>(null);
  protected readonly photoModalOpen = signal(false);
  protected readonly photoDeleted = signal(false);

  protected readonly currentPhotoUrl = computed(() => {
    if (this.photoPreviewUrl()) return this.photoPreviewUrl();
    if (this.photoDeleted()) return null;
    return this.match()?.result?.sheetPhotoUrl ?? null;
  });

  protected readonly outcomeLabels = OUTCOME_LABELS;
  protected readonly logLabels = LOG_ACTION_LABELS;
  protected readonly when = formatDateTime;
  protected readonly avg = formatAverage;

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

  /** Reglas efectivas (con la distancia de cada jugador si hay hándicap). */
  protected readonly ctx = computed(() => {
    const r = this.d()?.rules;
    return r ? { targetA: r.targetA, targetB: r.targetB, inningsLimit: r.inningsLimit, allowDraws: r.allowDraws } : null;
  });

  /** Evaluación en vivo: null mientras falten los datos básicos. */
  protected readonly evaluation = computed(() => {
    const v = this.values();
    const ctx = this.ctx();
    const basics = [v.caromsA, v.caromsB, v.innings, v.highRunA, v.highRunB];
    if (!ctx || basics.some((x) => x === null || x === undefined)) return null;
    return evaluateResult(this.input(), ctx);
  });

  protected readonly showTiebreak = computed(() => {
    const v = this.values();
    return !!this.evaluation()?.needsTiebreak || v.tiebreakA != null || v.tiebreakB != null;
  });

  /** Promedio calculado en vivo para jugador A */
  protected readonly avgA = computed(() => {
    const c = this.values().caromsA;
    const inn = this.values().innings;
    if (c == null || !inn || inn <= 0) return null;
    return (c / inn).toFixed(3);
  });

  /** Promedio calculado en vivo para jugador B */
  protected readonly avgB = computed(() => {
    const c = this.values().caromsB;
    const inn = this.values().innings;
    if (c == null || !inn || inn <= 0) return null;
    return (c / inn).toFixed(3);
  });

  /** Texto del resultado en vivo: "Gana José Pérez (llegó a su distancia)". */
  protected readonly summary = computed(() => {
    const e = this.evaluation();
    const m = this.match();
    if (!e || !m) return null;
    if (!e.valid) return e.needsTiebreak ? 'Terminaron igualados: carga los tiros de desempate.' : null;
    if (!e.winnerSide) return 'Empate';
    const name = (e.winnerSide === 'A' ? m.a : m.b).label;
    const why = { DISTANCIA: 'llegó a su distancia', LIMITE_ENTRADAS: 'mayor puntaje al límite de entradas', DESEMPATE: 'por desempate', EMPATE: '' }[e.decidedBy!];
    return `Gana ${name}${why ? ` (${why})` : ''}`;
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
          caromsA: played ? r.caromsA : null,
          caromsB: played ? r.caromsB : null,
          innings: played ? r.innings : null,
          highRunA: played ? r.highRunA : null,
          highRunB: played ? r.highRunB : null,
          tiebreakA: played ? r.tiebreakA : null,
          tiebreakB: played ? r.tiebreakB : null,
        });
        this.selectedPhotoFile.set(null);
        if (this.photoPreviewUrl()) {
          URL.revokeObjectURL(this.photoPreviewUrl()!);
          this.photoPreviewUrl.set(null);
        }
        this.photoDeleted.set(false);
        this.submitted.set(false);
      });
    });
  }

  /** Errores de un campo: se muestran si tiene valor o si ya se intentó guardar. */
  protected errorsFor(field: ResultField): string[] {
    const e = this.evaluation();
    const v = this.values() as Record<string, number | null | undefined>;
    if (field !== 'result' && v[field] == null) {
      return this.submitted() && !field.startsWith('tiebreak') ? ['Obligatorio.'] : [];
    }
    return e?.errors.filter((x) => x.field === field).map((x) => x.message) ?? [];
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

  /** El jugador llegó a su distancia: completa las carambolas de un toque. */
  protected fillTarget(side: Side) {
    const r = this.d()?.rules;
    if (r) this.form.controls[side === 'A' ? 'caromsA' : 'caromsB'].setValue(side === 'A' ? r.targetA : r.targetB);
  }

  protected onPhotoSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    if (!file.type.match(/^image\/(jpeg|png|webp)$/i)) {
      this.toast.error('Formato no válido. Usa una foto JPG, PNG o WEBP.');
      input.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      this.toast.error('La foto supera el tamaño máximo de 5 MB.');
      input.value = '';
      return;
    }

    this.selectedPhotoFile.set(file);
    if (this.photoPreviewUrl()) {
      URL.revokeObjectURL(this.photoPreviewUrl()!);
    }
    this.photoPreviewUrl.set(URL.createObjectURL(file));
    this.photoDeleted.set(false);
  }

  protected removePhoto() {
    this.selectedPhotoFile.set(null);
    if (this.photoPreviewUrl()) {
      URL.revokeObjectURL(this.photoPreviewUrl()!);
      this.photoPreviewUrl.set(null);
    }
    this.photoDeleted.set(true);
  }

  protected async save() {
    this.submitted.set(true);
    const e = this.evaluation();
    if (!e?.valid) {
      this.toast.error(e?.errors[0]?.message ?? 'Completa carambolas, entradas y mayor serie de los dos jugadores.');
      return;
    }

    this.busy.set(true);
    try {
      await this.api.saveResult(this.match()!.id, this.input(), this.match()!.updatedAt);

      if (this.selectedPhotoFile()) {
        try {
          await this.api.uploadSheetPhoto(this.match()!.id, this.selectedPhotoFile()!);
        } catch {
          this.toast.error('El resultado se guardó, pero no se pudo subir la foto de la planilla.');
        }
      } else if (this.photoDeleted() && this.match()?.result?.sheetPhotoUrl) {
        try {
          await this.api.deleteSheetPhoto(this.match()!.id);
        } catch { }
      }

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

  private input(): ResultInput {
    const v = this.form.getRawValue();
    return {
      caromsA: v.caromsA!,
      caromsB: v.caromsB!,
      innings: v.innings!,
      highRunA: v.highRunA!,
      highRunB: v.highRunB!,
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
