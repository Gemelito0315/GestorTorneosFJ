import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import type { AdminMatchDetail, SetTiebreakAction } from '../../../core/api/api.types';
import { Icon } from '../../../shared/icon/icon';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { formatAverage } from '../../matches/match-format';
import {
  type SetInput,
  type SetMatchInput,
  type Side,
  evaluateSetMatch,
  expectedYellowInnings,
  otherSide,
  setMatchContext,
} from '../../matches/result-rules';

interface SetDraft {
  setNumber: number;
  breakSide: Side | null;
  caromsA: number | null;
  caromsB: number | null;
  inningsA: number | null;
  inningsB: number | null;
  highRunA: number | null;
  highRunB: number | null;
  highRunInningA: number | null;
  highRunInningB: number | null;
  tiebreakA: number | null;
  tiebreakB: number | null;
}

const emptySet = (setNumber: number, suggestedBreak: Side | null = null): SetDraft => ({
  setNumber,
  breakSide: suggestedBreak,
  caromsA: null,
  caromsB: null,
  inningsA: null,
  inningsB: null,
  highRunA: null,
  highRunB: null,
  highRunInningA: null,
  highRunInningB: null,
  tiebreakA: null,
  tiebreakB: null,
});

/**
 * Panel para cargar o corregir partidas por sets (ej. 2 de 3, 3 de 5).
 * Permite guardar progreso set a set mientras está EN_JUEGO y finalizar cuando alguien gana la serie
 * o se resuelve un empate (set extra, tiros de salida/"penaltis" o dejar empate en tabla).
 */
@Component({
  selector: 'app-sets-result-panel',
  imports: [Icon, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let d = detail();
    @let m = d.match;
    @let ev = liveEval();
    @let fullEv = finalEval();

    <!-- Marcador global en sets -->
    <section class="sets-scoreboard card">
      <div class="sets-board__side" [class.is-leading]="(ev?.setsA ?? 0) > (ev?.setsB ?? 0)">
        <app-player-avatar [name]="m.a.label" [photoUrl]="m.a.player?.photoUrl ?? null" [size]="42" [decorative]="true" />
        <div class="sets-board__meta">
          <strong>{{ m.a.label }}</strong>
          <span class="text-muted numeric">
            Meta {{ d.rules.targetA }} car./set · Prom. {{ avg(ev?.caromsA ?? null, ev?.inningsA ?? null) }}
            @if (d.rules.advantageA) { · +{{ d.rules.advantageA }} }
          </span>
        </div>
        <span class="sets-board__score numeric">{{ ev?.setsA ?? 0 }}</span>
      </div>

      <div class="sets-board__mid">
        <span class="badge badge--neutral">Mejor de {{ bestOf() }}</span>
        <span class="text-muted numeric">Gana {{ setsToWin() }}</span>
      </div>

      <div class="sets-board__side sets-board__side--right" [class.is-leading]="(ev?.setsB ?? 0) > (ev?.setsA ?? 0)">
        <span class="sets-board__score numeric">{{ ev?.setsB ?? 0 }}</span>
        <div class="sets-board__meta sets-board__meta--right">
          <strong>{{ m.b.label }}</strong>
          <span class="text-muted numeric">
            Meta {{ d.rules.targetB }} car./set · Prom. {{ avg(ev?.caromsB ?? null, ev?.inningsB ?? null) }}
            @if (d.rules.advantageB) { · +{{ d.rules.advantageB }} }
          </span>
        </div>
        <app-player-avatar [name]="m.b.label" [photoUrl]="m.b.player?.photoUrl ?? null" [size]="42" [decorative]="true" />
      </div>
    </section>

    <!-- Tarjetas de cada Set -->
    <div class="sets-list">
      @for (s of sets(); track s.setNumber; let idx = $index; let last = $last) {
        @let setEv = ev?.sets?.[idx]?.evaluation;
        @let isExtra = s.setNumber > bestOf();
        <article class="set-card card">
          <header class="set-card__head">
            <div class="set-card__title">
              <strong>{{ isExtra ? 'Set extra (desempate)' : 'Set ' + s.setNumber }}</strong>
              @if (s.setNumber > 1 && !isExtra) {
                <span class="text-muted set-hint">(blanca sugerida alternando; puedes ajustarla)</span>
              }
            </div>
            <div class="set-card__actions">
              @if (setEv?.valid) {
                @if (setEv?.winnerSide === 'A') {
                  <span class="badge badge--success">Gana {{ m.a.label }}</span>
                } @else if (setEv?.winnerSide === 'B') {
                  <span class="badge badge--success">Gana {{ m.b.label }}</span>
                } @else {
                  <span class="badge badge--warning">Set empatado</span>
                }
              }
              @if (canEdit() && last && sets().length > 1) {
                <button type="button" class="btn btn--ghost btn--sm text-danger" [disabled]="busy()" (click)="removeLastSet()">
                  Quitar
                </button>
              }
            </div>
          </header>

          <!-- Blanca del set -->
          <div class="set-break">
            <span class="form-label">Bola blanca en Set {{ s.setNumber }}:</span>
            <div class="set-break__opts">
              <label class="choice" [class.is-checked]="s.breakSide === 'A'">
                <input type="radio" [name]="'break-' + s.setNumber" [checked]="s.breakSide === 'A'" [disabled]="!canEdit() || busy()" (change)="setBreak(idx, 'A')" />
                <span class="choice__text">{{ m.a.label }}</span>
              </label>
              <label class="choice" [class.is-checked]="s.breakSide === 'B'">
                <input type="radio" [name]="'break-' + s.setNumber" [checked]="s.breakSide === 'B'" [disabled]="!canEdit() || busy()" (change)="setBreak(idx, 'B')" />
                <span class="choice__text">{{ m.b.label }}</span>
              </label>
            </div>
          </div>

          <!-- Lados A y B -->
          <div class="set-sides">
            @for (side of sides; track side) {
              @let label = side === 'A' ? m.a.label : m.b.label;
              @let target = side === 'A' ? d.rules.targetA : d.rules.targetB;
              @let caroms = side === 'A' ? s.caromsA : s.caromsB;
              @let innings = side === 'A' ? s.inningsA : s.inningsB;
              @let hr = side === 'A' ? s.highRunA : s.highRunB;
              @let hri = side === 'A' ? s.highRunInningA : s.highRunInningB;
              @let ball = s.breakSide ? (s.breakSide === side ? 'Blanca' : 'Amarilla') : null;
              @let suggestedYellow = suggestedInnings(s, side);

              <div class="set-side solid" [class.is-winner]="setEv?.valid && setEv?.winnerSide === side">
                <div class="set-side__head">
                  <strong>{{ label }}</strong>
                  @if (ball) {
                    <span class="ball-chip"><span class="ball" [class.ball--yellow]="ball === 'Amarilla'" aria-hidden="true"></span>{{ ball }}</span>
                  }
                </div>

                <div class="set-side__grid">
                  <label class="form-field">
                    <span class="form-label">Carambolas</span>
                    <div class="inline-target">
                      <input class="form-control numeric" type="number" min="0" inputmode="numeric" [disabled]="!canEdit() || busy()"
                             [value]="caroms ?? ''" (input)="patchNum(idx, side === 'A' ? 'caromsA' : 'caromsB', $event)" />
                      @if (canEdit()) {
                        <button type="button" class="btn btn--secondary btn--sm" [disabled]="busy()" (click)="fillTarget(idx, side)">
                          {{ target }}
                        </button>
                      }
                    </div>
                  </label>

                  <label class="form-field">
                    <span class="form-label">Entradas</span>
                    <div class="inline-target">
                      <input class="form-control numeric" type="number" min="0" inputmode="numeric" [disabled]="!canEdit() || busy()"
                             [value]="innings ?? ''" (input)="patchNum(idx, side === 'A' ? 'inningsA' : 'inningsB', $event)" />
                      @if (canEdit() && suggestedYellow !== null && innings !== suggestedYellow) {
                        <button type="button" class="btn btn--ghost btn--sm" [disabled]="busy()" (click)="setInnings(idx, side, suggestedYellow)">
                          {{ suggestedYellow }}
                        </button>
                      }
                    </div>
                  </label>

                  <label class="form-field">
                    <span class="form-label">Mayor serie</span>
                    <input class="form-control numeric" type="number" min="0" inputmode="numeric" [disabled]="!canEdit() || busy()"
                           [value]="hr ?? ''" (input)="patchNum(idx, side === 'A' ? 'highRunA' : 'highRunB', $event)" />
                  </label>

                  <label class="form-field">
                    <span class="form-label">En entrada</span>
                    <input class="form-control numeric" type="number" min="1" inputmode="numeric" [disabled]="!canEdit() || busy()"
                           [value]="hri ?? ''" (input)="patchNum(idx, side === 'A' ? 'highRunInningA' : 'highRunInningB', $event)" />
                  </label>
                </div>
              </div>
            }
          </div>

          @for (err of setErrors(idx); track $index) {
            <p class="form-error" role="alert">{{ err }}</p>
          }
        </article>
      }
    </div>

    @if (canAddAnotherSet()) {
      <div class="sets-add-row">
        <button type="button" class="btn btn--secondary" [disabled]="busy()" (click)="addNextSet()">
          <app-icon name="plus" [size]="16" />
          {{ sets().length >= bestOf() ? 'Agregar set extra (desempate)' : 'Agregar Set ' + (sets().length + 1) }}
        </button>
      </div>
    }

    <!-- Resolución de empate global de la serie -->
    @if (showTieResolution()) {
      <section class="tiebreak-box card">
        <div class="tiebreak-box__head">
          <app-icon name="alert" [size]="18" />
          <div>
            <h3>Serie empatada ({{ ev?.setsA ?? 0 }} - {{ ev?.setsB ?? 0 }})</h3>
            <p class="text-muted">Elige cómo definir el desempate:</p>
          </div>
        </div>

        @if (tiebreakMode() === 'CHOICE') {
          <div class="tie-options">
            <label class="choice" [class.is-checked]="tieAction() === 'EXTRA_SET'">
              <input type="radio" name="setTieAction" [checked]="tieAction() === 'EXTRA_SET'" [disabled]="!canEdit() || busy()" (change)="selectTieAction('EXTRA_SET')" />
              <span class="choice__text">Jugar un set más</span>
            </label>
            <label class="choice" [class.is-checked]="tieAction() === 'PENALTIES'">
              <input type="radio" name="setTieAction" [checked]="tieAction() === 'PENALTIES'" [disabled]="!canEdit() || busy()" (change)="selectTieAction('PENALTIES')" />
              <span class="choice__text">Tiros de salida ("Penaltis")</span>
            </label>
            @if (d.rules.allowDraws) {
              <label class="choice" [class.is-checked]="tieAction() === 'DRAW'">
                <input type="radio" name="setTieAction" [checked]="tieAction() === 'DRAW'" [disabled]="!canEdit() || busy()" (change)="selectTieAction('DRAW')" />
                <span class="choice__text">Dejar empate (suma puntos en tabla)</span>
              </label>
            }
          </div>
        }

        @if (effectiveTieAction() === 'PENALTIES') {
          <div class="penalties-grid">
            <label class="form-field">
              <span class="form-label">Tiros {{ m.a.label }}</span>
              <input class="form-control numeric" type="number" min="0" inputmode="numeric" [disabled]="!canEdit() || busy()"
                     [value]="tiebreakA() ?? ''" (input)="setPenalty('A', $event)" />
            </label>
            <label class="form-field">
              <span class="form-label">Tiros {{ m.b.label }}</span>
              <input class="form-control numeric" type="number" min="0" inputmode="numeric" [disabled]="!canEdit() || busy()"
                     [value]="tiebreakB() ?? ''" (input)="setPenalty('B', $event)" />
            </label>
          </div>
        }
      </section>
    }

    @for (err of matchErrors(); track $index) {
      <p class="form-error text-center" role="alert">{{ err }}</p>
    }

    <!-- Barra flotante de acciones -->
    <div class="savebar glass--strong" aria-live="polite">
      <div class="savebar__info">
        <span class="savebar__indicator" [class.is-ok]="fullEv?.valid && fullEv?.complete"></span>
        <p class="savebar__summary" [class.is-ok]="fullEv?.valid && fullEv?.complete">{{ summaryText() }}</p>
      </div>
      @if (canEdit()) {
        <div class="savebar__btns">
          @if (!fullEv?.complete && m.status !== 'FINALIZADA') {
            <button type="button" class="btn btn--secondary" [disabled]="busy() || !ev?.valid" (click)="emitSave(true)">
              Guardar progreso (En juego)
            </button>
          }
          <button type="button" class="btn btn--primary" [disabled]="busy() || !(fullEv?.valid && fullEv?.complete)" (click)="emitSave(false)">
            <app-icon name="check" [size]="18" />
            {{ m.status === 'FINALIZADA' ? 'Guardar corrección' : 'Finalizar partida' }}
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .sets-scoreboard { display: grid; gap: var(--space-3); padding: var(--space-3); margin-bottom: var(--space-4); }
    @media (min-width: 720px) { .sets-scoreboard { grid-template-columns: 1fr auto 1fr; align-items: center; } }
    .sets-board__side { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
    .sets-board__side--right { justify-content: flex-end; }
    .sets-board__meta { flex: 1; min-width: 0; display: flex; flex-direction: column; strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } span { font-size: var(--fs-xs); } }
    .sets-board__meta--right { text-align: right; }
    .sets-board__score { font-size: var(--fs-2xl); font-weight: var(--fw-bold); min-width: 1.5ch; text-align: center; }
    .is-leading .sets-board__score { color: var(--color-teal-strong); }
    .sets-board__mid { display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: var(--fs-xs); }

    .sets-list { display: flex; flex-direction: column; gap: var(--space-3); margin-bottom: var(--space-3); }
    .set-card { padding: var(--space-3); }
    .set-card__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-2); margin-bottom: var(--space-2); }
    .set-card__title { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2); }
    .set-hint { font-size: var(--fs-xs); }
    .set-card__actions { display: flex; align-items: center; gap: var(--space-2); }

    .set-break { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); }
    .set-break__opts { display: flex; flex-wrap: wrap; gap: var(--space-2); }

    .set-sides { display: grid; gap: var(--space-3); }
    @media (min-width: 720px) { .set-sides { grid-template-columns: 1fr 1fr; } }
    .set-side { padding: var(--space-3); border-radius: var(--radius-md); }
    .set-side.is-winner { box-shadow: inset 0 0 0 2px var(--color-teal-strong); }
    .set-side__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); margin-bottom: var(--space-2); }
    .set-side__grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
    .inline-target { display: flex; gap: 4px; input { min-width: 0; } }

    .sets-add-row { display: flex; justify-content: center; margin-bottom: var(--space-4); }
    .tiebreak-box { padding: var(--space-3); margin-bottom: var(--space-4); }
    .tiebreak-box__head { display: flex; align-items: flex-start; gap: var(--space-2); margin-bottom: var(--space-2); h3 { margin: 0; font-size: var(--fs-md); } p { margin: 2px 0 0; font-size: var(--fs-xs); } }
    .tie-options { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-bottom: var(--space-3); }
    .penalties-grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3); }
    .savebar__btns { display: flex; flex-wrap: wrap; gap: var(--space-2); }
  `,
})
export class SetsResultPanel {
  readonly detail = input.required<AdminMatchDetail>();
  readonly canEdit = input.required<boolean>();
  readonly busy = input.required<boolean>();

  readonly savePartial = output<SetMatchInput>();
  readonly saveFinal = output<SetMatchInput>();

  protected readonly sides: readonly Side[] = ['A', 'B'];
  protected readonly avg = formatAverage;

  protected readonly sets = signal<SetDraft[]>([emptySet(1)]);
  protected readonly tieAction = signal<SetTiebreakAction | null>(null);
  protected readonly tiebreakA = signal<number | null>(null);
  protected readonly tiebreakB = signal<number | null>(null);
  protected readonly submitted = signal(false);

  protected readonly bestOf = computed(() => this.detail().rules.bestOfSets ?? 1);
  protected readonly setsToWin = computed(() => this.detail().rules.setsToWin ?? Math.floor(this.bestOf() / 2) + 1);
  protected readonly tiebreakMode = computed(() => this.detail().rules.setTiebreakMode ?? 'CHOICE');

  protected readonly ctx = computed(() => {
    const r = this.detail().rules;
    return setMatchContext(
      {
        distance: r.distance,
        handicap: r.handicap,
        inningsLimit: r.inningsLimit,
        allowDraws: r.allowDraws,
        bestOfSets: r.bestOfSets ?? 1,
        setTiebreakMode: r.setTiebreakMode ?? 'CHOICE',
      },
      r.targetA,
      r.targetB,
      r.equalizingInning,
    );
  });

  protected readonly effectiveTieAction = computed<SetTiebreakAction | null>(() => {
    const mode = this.tiebreakMode();
    return mode === 'CHOICE' ? this.tieAction() : mode;
  });

  private readonly inputPayload = computed<SetMatchInput>(() => ({
    sets: this.sets().map((s) => ({
      setNumber: s.setNumber,
      breakSide: s.breakSide ?? ('' as Side),
      caromsA: s.caromsA ?? -1,
      caromsB: s.caromsB ?? -1,
      inningsA: s.inningsA ?? -1,
      inningsB: s.inningsB ?? -1,
      highRunA: s.highRunA ?? -1,
      highRunB: s.highRunB ?? -1,
      highRunInningA: s.highRunInningA,
      highRunInningB: s.highRunInningB,
      tiebreakA: s.tiebreakA,
      tiebreakB: s.tiebreakB,
    })),
    setTiebreakAction: this.effectiveTieAction(),
    tiebreakA: this.tiebreakA(),
    tiebreakB: this.tiebreakB(),
  }));

  private readonly allSetsFilled = computed(() =>
    this.sets().every(
      (s) =>
        s.breakSide !== null &&
        s.caromsA !== null &&
        s.caromsB !== null &&
        s.inningsA !== null &&
        s.inningsB !== null &&
        s.highRunA !== null &&
        s.highRunB !== null,
    ),
  );

  protected readonly liveEval = computed(() => {
    if (!this.allSetsFilled()) return null;
    return evaluateSetMatch({ ...this.inputPayload(), allowPartial: true }, this.ctx());
  });

  protected readonly finalEval = computed(() => {
    if (!this.allSetsFilled()) return null;
    return evaluateSetMatch({ ...this.inputPayload(), allowPartial: false }, this.ctx());
  });

  protected readonly canAddAnotherSet = computed(() => {
    if (!this.canEdit()) return false;
    const ev = this.liveEval();
    if (!ev || !ev.valid || ev.complete) return false;
    if (this.sets().length < this.bestOf()) return true;
    // Set extra solo cuando empatan en sets y se eligió EXTRA_SET
    return ev.setsA === ev.setsB && this.effectiveTieAction() === 'EXTRA_SET';
  });

  protected readonly showTieResolution = computed(() => {
    const ev = this.liveEval();
    return (
      !!ev?.needsTieResolution ||
      (this.sets().length >= this.bestOf() && !!ev && ev.setsA === ev.setsB) ||
      this.tieAction() !== null
    );
  });

  protected readonly summaryText = computed(() => {
    const full = this.finalEval();
    const live = this.liveEval();
    const m = this.detail().match;
    if (full?.valid && full.complete) {
      if (!full.winnerSide) return `Empate (${full.setsA}-${full.setsB})`;
      const name = full.winnerSide === 'A' ? m.a.label : m.b.label;
      return `Gana ${name} (${full.setsA}-${full.setsB} en sets)`;
    }
    if (live?.valid) {
      return `Parcial válido: ${live.setsA}-${live.setsB} en sets (puedes guardar progreso o seguir cargando sets)`;
    }
    return 'Completa los sets de la partida.';
  });

  constructor() {
    effect(() => {
      const m = this.detail().match;
      const savedSets = m.result.sets ?? [];
      untracked(() => {
        if (savedSets.length > 0) {
          this.sets.set(
            savedSets.map((s) => ({
              setNumber: s.setNumber,
              breakSide: s.breakSide,
              caromsA: s.caromsA,
              caromsB: s.caromsB,
              inningsA: s.inningsA,
              inningsB: s.inningsB,
              highRunA: s.highRunA,
              highRunB: s.highRunB,
              highRunInningA: s.highRunInningA,
              highRunInningB: s.highRunInningB,
              tiebreakA: s.tiebreakA,
              tiebreakB: s.tiebreakB,
            })),
          );
          this.tieAction.set(m.result.setTiebreakAction ?? null);
          this.tiebreakA.set(m.result.tiebreakA);
          this.tiebreakB.set(m.result.tiebreakB);
        } else {
          this.sets.set([emptySet(1)]);
          this.tieAction.set(null);
          this.tiebreakA.set(null);
          this.tiebreakB.set(null);
        }
        this.submitted.set(false);
      });
    });
  }

  protected setBreak(index: number, side: Side) {
    this.sets.update((list) => list.map((s, i) => (i === index ? { ...s, breakSide: side } : s)));
  }

  protected patchNum(index: number, field: keyof Omit<SetDraft, 'setNumber' | 'breakSide'>, event: Event) {
    const raw = (event.target as HTMLInputElement).value.trim();
    const val = raw === '' ? null : Math.trunc(Number(raw));
    const safe = val !== null && Number.isFinite(val) && val >= 0 ? val : null;
    this.sets.update((list) => {
      const updated = list.map((s, i) => (i === index ? { ...s, [field]: safe } : s));
      return this.maybeAutofillYellowInnings(updated, index);
    });
  }

  protected fillTarget(index: number, side: Side) {
    const r = this.detail().rules;
    const target = side === 'A' ? r.targetA : r.targetB;
    this.sets.update((list) => {
      const updated = list.map((s, i) => (i === index ? { ...s, [side === 'A' ? 'caromsA' : 'caromsB']: target } : s));
      return this.maybeAutofillYellowInnings(updated, index);
    });
  }

  protected setInnings(index: number, side: Side, value: number) {
    this.sets.update((list) =>
      list.map((s, i) => (i === index ? { ...s, [side === 'A' ? 'inningsA' : 'inningsB']: value } : s)),
    );
  }

  protected suggestedInnings(s: SetDraft, side: Side): number | null {
    if (!s.breakSide || s.breakSide === side) return null;
    const r = this.detail().rules;
    const whiteInnings = s.breakSide === 'A' ? s.inningsA : s.inningsB;
    if (whiteInnings === null) return null;
    const whiteCaroms = s.breakSide === 'A' ? s.caromsA : s.caromsB;
    const whiteTarget = s.breakSide === 'A' ? r.targetA : r.targetB;
    return expectedYellowInnings(whiteInnings, whiteCaroms === whiteTarget, r.equalizingInning);
  }

  protected addNextSet() {
    this.sets.update((list) => {
      const prev = list.at(-1);
      const nextNum = list.length + 1;
      const suggested = prev?.breakSide && nextNum <= this.bestOf() ? otherSide(prev.breakSide) : null;
      return [...list, emptySet(nextNum, suggested)];
    });
  }

  protected removeLastSet() {
    this.sets.update((list) => (list.length > 1 ? list.slice(0, -1) : list));
  }

  protected selectTieAction(action: SetTiebreakAction) {
    this.tieAction.set(action);
    if (action !== 'PENALTIES') {
      this.tiebreakA.set(null);
      this.tiebreakB.set(null);
    }
    if (action === 'EXTRA_SET' && this.sets().length === this.bestOf()) {
      this.addNextSet();
    }
  }

  protected setPenalty(side: Side, event: Event) {
    const raw = (event.target as HTMLInputElement).value.trim();
    const val = raw === '' ? null : Math.trunc(Number(raw));
    const safe = val !== null && Number.isFinite(val) && val >= 0 ? val : null;
    if (side === 'A') this.tiebreakA.set(safe);
    else this.tiebreakB.set(safe);
  }

  protected setErrors(index: number): string[] {
    const prefix = `sets[${index}].`;
    const ev = this.liveEval();
    if (!ev) return [];
    return ev.errors.filter((e) => e.field.startsWith(prefix) || e.field === `sets[${index}]`).map((e) => e.message);
  }

  protected matchErrors(): string[] {
    const ev = this.submitted() ? this.finalEval() : this.liveEval();
    if (!ev) return [];
    return ev.errors.filter((e) => !e.field.startsWith('sets[')).map((e) => e.message);
  }

  protected emitSave(allowPartial: boolean) {
    this.submitted.set(true);
    const payload: SetMatchInput = { ...this.inputPayload(), allowPartial };
    if (allowPartial) this.savePartial.emit(payload);
    else this.saveFinal.emit(payload);
  }

  private maybeAutofillYellowInnings(list: SetDraft[], index: number): SetDraft[] {
    const s = list[index];
    if (!s.breakSide) return list;
    const yellow = otherSide(s.breakSide);
    const yellowField = yellow === 'A' ? 'inningsA' : 'inningsB';
    if (s[yellowField] !== null) return list;
    const suggested = this.suggestedInnings(s, yellow);
    if (suggested === null) return list;
    return list.map((item, i) => (i === index ? { ...item, [yellowField]: suggested } : item));
  }
}
