/**
 * Posición final / fase alcanzada de cada inscrito. Puro (sin Nest ni Prisma).
 *
 * Se calcula a partir del MISMO estado que las tablas y el cuadro (computeTournamentState), así que
 * respeta retiros, lugares vacantes, desempates manuales y tercer puesto. syncTournament() lo guarda
 * en TournamentPlayer.placement después de cada cambio (ver CLAUDE.md: por qué está precalculado).
 *
 * Reglas:
 *  - La fase que cuenta es la ÚLTIMA en la que aparece el jugador (grupo o partida del cuadro).
 *  - Eliminación: campeón / subcampeón / tercero / cuarto, o "eliminado en <ronda>". Quien pierde
 *    una ronda de N jugadores queda en el puesto N/2 + 1 (semifinal sin tercer puesto → 3, cuartos → 5).
 *  - Grupos / liga que NO es la última fase: "eliminado" en cuanto la fase terminó y no clasificó.
 *  - Liga (o grupo único) como última fase: su posición (1º = campeón). Varios grupos como última
 *    fase: "<n>º Grupo X" (sin puesto global).
 *  - Mientras no está decidido: EN_COMPETENCIA con la fase/ronda en la que sigue.
 *  - Retirado: kind RETIRADO (conserva el puesto si lo tiene, p. ej. perdió la semifinal por retiro).
 *  - No se presentó (check-in AUSENTE): kind NO_SE_PRESENTO, esté o no en un grupo (si se marcó
 *    ausente antes del sorteo no tiene grupo). Un retiro manda sobre la ausencia.
 */
import { type StateInput, type StateMatch, type StatePhase, type TournamentState, isManuallyFinished } from './tournament-state.js';

export type PlacementKind =
  | 'CAMPEON'
  | 'SUBCAMPEON'
  | 'TERCERO'
  | 'CUARTO'
  | 'ELIMINADO'
  | 'POSICION'
  | 'RETIRADO'
  | 'NO_SE_PRESENTO'
  | 'EN_COMPETENCIA';

export interface Placement {
  kind: PlacementKind;
  /** Texto listo para mostrar: "Campeón", "Semifinal", "Fase de grupos · 3º Grupo B"… */
  label: string;
  /** 1 = campeón… null = sin puesto global (eliminado en grupos, en competencia). */
  rank: number | null;
  /** true = ya no cambia (salvo correcciones). */
  decided: boolean;
  phaseName: string;
  roundName: string | null;
  groupName: string | null;
  /** Posición en su grupo / liga (si la última fase fue de grupos o liga). */
  position: number | null;
  withdrawn: boolean;
}

interface KoMatch {
  m: StateMatch;
  a: number | null;
  b: number | null;
  finished: boolean;
  winnerId: number | null;
  isThirdPlace: boolean;
}

const PODIUM: Record<number, { kind: PlacementKind; label: string }> = {
  1: { kind: 'CAMPEON', label: 'Campeón' },
  2: { kind: 'SUBCAMPEON', label: 'Subcampeón' },
  3: { kind: 'TERCERO', label: 'Tercer puesto' },
  4: { kind: 'CUARTO', label: 'Cuarto puesto' },
};

/** Posición de cada jugador inscrito (los que no tienen fixture no aparecen). */
export function computePlacements(input: StateInput, state: TournamentState): Map<number, Placement> {
  const result = new Map<number, Placement>();
  const phases = [...input.phases].sort((a, b) => a.order - b.order);
  const withdrawn = new Set(input.enrollments.filter((e) => e.withdrawn).map((e) => e.playerId));
  const absent = new Set(input.enrollments.filter((e) => e.absent && !e.withdrawn).map((e) => e.playerId));

  // Partidas del cuadro con los jugadores y resultados efectivos (automáticos incluidos)
  const ko = new Map<number, KoMatch[]>();
  for (const phase of phases.filter((p) => p.type === 'ELIMINACION')) {
    ko.set(
      phase.id,
      input.matches
        .filter((m) => m.phaseId === phase.id)
        .map((m) => {
          const d = state.matches.get(m.id);
          const a = d?.playerAId ?? m.playerAId;
          const b = d?.playerBId ?? m.playerBId;
          let finished = false;
          let winnerId: number | null = null;
          if (isManuallyFinished(m)) {
            finished = true;
            winnerId = m.winnerId;
          } else if (d?.auto) {
            finished = true;
            winnerId = d.auto.winnerSide === 'A' ? a : d.auto.winnerSide === 'B' ? b : null;
          }
          return { m, a, b, finished, winnerId, isThirdPlace: m.slots.some((s) => s.sourceType === 'MATCH_LOSER') };
        }),
    );
  }

  for (const { playerId } of input.enrollments) {
    const last = [...phases].reverse().find((p) => appearsIn(p, playerId));
    if (absent.has(playerId) && phases.length) {
      result.set(playerId, noShow(last ?? phases[0], playerId));
      continue;
    }
    if (!last) continue;
    const isWithdrawn = withdrawn.has(playerId);
    const placement =
      last.type === 'ELIMINACION'
        ? knockoutPlacement(last, ko.get(last.id) ?? [], playerId)
        : tablePlacement(last, playerId, phases);
    if (isWithdrawn) {
      placement.withdrawn = true;
      if (placement.kind === 'ELIMINADO' || (placement.kind === 'POSICION' && !placement.decided)) {
        placement.kind = 'RETIRADO';
        placement.label = `Retirado · ${placement.roundName ?? placement.phaseName}`;
      } else if (placement.kind === 'EN_COMPETENCIA') {
        placement.kind = 'RETIRADO';
        placement.label = `Retirado · ${placement.roundName ?? placement.phaseName}`;
        placement.decided = true;
      }
    }
    result.set(playerId, placement);
  }
  return result;

  function appearsIn(phase: StatePhase, playerId: number): boolean {
    if (phase.type !== 'ELIMINACION') return phase.groups.some((g) => g.playerIds.includes(playerId));
    return (ko.get(phase.id) ?? []).some((x) => x.a === playerId || x.b === playerId);
  }

  function base(phase: StatePhase): Placement {
    return {
      kind: 'EN_COMPETENCIA',
      label: `En competencia · ${phaseName(phase)}`,
      rank: null,
      decided: false,
      phaseName: phaseName(phase),
      roundName: null,
      groupName: null,
      position: null,
      withdrawn: false,
    };
  }

  function noShow(phase: StatePhase, playerId: number): Placement {
    const p = base(phase);
    const group = phase.groups.find((g) => g.playerIds.includes(playerId));
    p.kind = 'NO_SE_PRESENTO';
    p.label = 'No se presentó';
    p.decided = true;
    p.groupName = group && phase.groups.length > 1 ? group.name : null;
    return p;
  }

  function knockoutPlacement(phase: StatePhase, matches: KoMatch[], playerId: number): Placement {
    const p = base(phase);
    const main = matches.filter((x) => !x.isThirdPlace);
    const maxRound = Math.max(...main.map((x) => x.m.round ?? 0));
    const mine = main.filter((x) => x.a === playerId || x.b === playerId).sort((x, y) => (y.m.round ?? 0) - (x.m.round ?? 0));
    const third = matches.find((x) => x.isThirdPlace && (x.a === playerId || x.b === playerId));
    const lastMatch = mine[0];
    if (!lastMatch) return p;
    const roundName = roundNameOf(lastMatch.m);
    p.roundName = roundName;

    if (!lastMatch.finished) {
      p.label = `En competencia · ${roundName ?? p.phaseName}`;
      return p;
    }
    const round = lastMatch.m.round ?? maxRound;
    const won = lastMatch.winnerId === playerId;
    if (won) {
      if (round === maxRound) return decided(p, 1);
      return p; // ganó y espera la ronda siguiente (todavía sin partida asignada)
    }
    if (round === maxRound) return decided(p, 2);

    if (third) {
      p.roundName = roundNameOf(third.m);
      if (!third.finished) {
        p.label = `En competencia · ${p.roundName}`;
        return p;
      }
      return decided(p, third.winnerId === playerId ? 3 : 4);
    }

    const playersInRound = 2 ** (maxRound - round + 1);
    p.kind = 'ELIMINADO';
    p.decided = true;
    p.rank = playersInRound / 2 + 1;
    p.label = roundName ?? p.phaseName;
    return p;
  }

  function decided(p: Placement, rank: number): Placement {
    p.kind = PODIUM[rank].kind;
    p.label = PODIUM[rank].label;
    p.rank = rank;
    p.decided = true;
    return p;
  }

  function tablePlacement(phase: StatePhase, playerId: number, ordered: StatePhase[]): Placement {
    const p = base(phase);
    const group = phase.groups.find((g) => g.playerIds.includes(playerId))!;
    const standings = state.groups.get(group.id);
    const row = standings?.rows.find((r) => r.playerId === playerId);
    const single = phase.groups.length === 1;
    p.groupName = single ? null : group.name;
    p.position = row?.position ?? null;
    if (!standings || !row) return p;
    const where = `${row.position}º${single ? '' : ` ${group.name}`}`;

    const isLast = ordered.at(-1)?.id === phase.id;
    if (isLast) {
      if (!standings.complete || row.tieUnresolved) return p;
      if (!row.eligible) {
        p.kind = 'ELIMINADO';
        p.decided = true;
        p.label = `${p.phaseName} · ${where}`;
        return p;
      }
      if (single && row.position <= 3) return decided(p, row.position); // en una liga el 4º es solo "4º"
      p.kind = 'POSICION';
      p.decided = true;
      p.rank = single ? row.position : null;
      p.label = single ? where : `${p.phaseName} · ${where}`;
      return p;
    }

    // No pasó a la fase siguiente: eliminado cuando la fase terminó y ya no puede clasificar
    let out: boolean;
    if (phase.type === 'GRUPOS') {
      const q = state.qualification.get(phase.id);
      out = !!q && q.complete && !q.qualified.has(playerId) && !q.ranking.some((r) => r.playerId === null);
    } else {
      const qualifiers = phase.settings.qualification?.qualifiers ?? 0;
      out = standings.complete && !row.tieUnresolved && (!row.eligible || row.position > qualifiers);
    }
    if (!out) return p;
    p.kind = 'ELIMINADO';
    p.decided = true;
    p.label = `${p.phaseName} · ${where}`;
    return p;
  }
}

function phaseName(phase: StatePhase): string {
  return phase.name ?? (phase.type === 'ELIMINACION' ? 'Eliminación' : phase.type === 'GRUPOS' ? 'Fase de grupos' : 'Liga');
}

function roundNameOf(m: StateMatch): string | null {
  return m.roundName ?? null;
}

/** Igualdad para no reescribir filas que no cambiaron. */
export function samePlacement(a: unknown, b: Placement | null): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
