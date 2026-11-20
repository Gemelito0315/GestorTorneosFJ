/**
 * Tests del motor de torneos (sin base de datos).
 */
import { buildBracketFromLines, buildSeededBracket, groupCrossLines, knockoutMatchCount, seedOrder } from './bracket.js';
import { type EnrolledEntrant, buildFixture } from './build-fixture.js';
import type { TournamentConfig } from './config.types.js';
import { groupLayout, groupLetter, orderBySeed, snakeDistribute } from './groups.js';
import { seededRng } from './random.js';
import { roundRobin, roundRobinMatchCount } from './round-robin.js';
import { TOURNAMENT_TEMPLATES } from './templates.js';

const entrants = (n: number, seeded = n): EnrolledEntrant[] =>
  Array.from({ length: n }, (_, i) => ({
    tournamentPlayerId: 100 + i,
    playerId: i + 1,
    name: `Jugador ${i + 1}`,
    seed: i < seeded ? i + 1 : null,
  }));

const pairKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

// ─────────────────────────── Grupos ───────────────────────────

describe('groupLayout', () => {
  it('reparte en tamaños que difieren como máximo en 1', () => {
    expect(groupLayout(16, { mode: 'GROUP_COUNT', value: 4 }).sizes).toEqual([4, 4, 4, 4]);
    expect(groupLayout(18, { mode: 'PLAYERS_PER_GROUP', value: 4 }).sizes).toEqual([4, 4, 4, 3, 3]);
    expect(groupLayout(10, { mode: 'GROUP_COUNT', value: 3 }).sizes).toEqual([4, 3, 3]);
  });

  it('nombra los grupos A, B… Z, AA', () => {
    expect([0, 1, 25, 26].map(groupLetter)).toEqual(['A', 'B', 'Z', 'AA']);
  });
});

describe('reparto con siembra (serpiente)', () => {
  it('los cabezas de serie 1-4 quedan en grupos distintos y la serpiente se invierte', () => {
    const ordered = orderBySeed(entrants(16), seededRng(1));
    const groups = snakeDistribute(ordered, [4, 4, 4, 4]).map((g) => g.map((e) => e.seed));
    expect(groups).toEqual([
      [1, 8, 9, 16],
      [2, 7, 10, 15],
      [3, 6, 11, 14],
      [4, 5, 12, 13],
    ]);
  });

  it('respeta tamaños desiguales', () => {
    const ordered = orderBySeed(entrants(10), seededRng(1));
    const groups = snakeDistribute(ordered, [4, 3, 3]);
    expect(groups.map((g) => g.length)).toEqual([4, 3, 3]);
    expect(groups.flat()).toHaveLength(10);
    expect(groups.map((g) => g[0].seed)).toEqual([1, 2, 3]);
  });

  it('sin siembra el orden es al azar (pero reproducible con la misma semilla)', () => {
    const a = orderBySeed(entrants(12, 0), seededRng(7)).map((e) => e.playerId);
    const b = orderBySeed(entrants(12, 0), seededRng(7)).map((e) => e.playerId);
    const c = orderBySeed(entrants(12, 0), seededRng(8)).map((e) => e.playerId);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect([...a].sort((x, y) => x - y)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  });

  it('sembrados primero (en orden) y luego los no sembrados', () => {
    const ordered = orderBySeed(entrants(8, 3), seededRng(3));
    expect(ordered.slice(0, 3).map((e) => e.seed)).toEqual([1, 2, 3]);
    expect(ordered.slice(3).every((e) => e.seed === null)).toBe(true);
  });
});

// ─────────────────────────── Round robin ───────────────────────────

describe('roundRobin', () => {
  for (const n of [2, 3, 4, 5, 6, 7, 8, 9]) {
    for (const legs of [1, 2] as const) {
      it(`${n} jugadores, ${legs === 1 ? 'ida' : 'ida y vuelta'}: cada pareja juega exactamente ${legs} vez/veces`, () => {
        const rounds = roundRobin(n, legs);
        const count = new Map<string, number>();
        for (const round of rounds) {
          const playing = round.pairings.flatMap((p) => [p.a, p.b]);
          // Nadie juega dos veces en la misma jornada
          expect(new Set(playing).size).toBe(playing.length);
          for (const p of round.pairings) {
            expect(p.a).not.toBe(p.b);
            count.set(pairKey(p.a, p.b), (count.get(pairKey(p.a, p.b)) ?? 0) + 1);
          }
        }
        expect(count.size).toBe((n * (n - 1)) / 2);
        expect([...count.values()].every((c) => c === legs)).toBe(true);
        expect(rounds.flatMap((r) => r.pairings)).toHaveLength(roundRobinMatchCount(n, legs));
      });
    }
  }

  it('con número impar, cada jugador descansa exactamente una jornada por vuelta', () => {
    const rounds = roundRobin(5);
    expect(rounds).toHaveLength(5);
    expect(rounds.map((r) => r.resting ?? -1).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
  });

  it('en la vuelta se invierten A y B', () => {
    const rounds = roundRobin(4, 2);
    const firstLeg = rounds.filter((r) => r.leg === 1).flatMap((r) => r.pairings.map((p) => `${p.a}>${p.b}`));
    const secondLeg = rounds.filter((r) => r.leg === 2).flatMap((r) => r.pairings.map((p) => `${p.b}>${p.a}`));
    expect(secondLeg.sort()).toEqual(firstLeg.sort());
  });
});

// ─────────────────────────── Cuadros ───────────────────────────

describe('cuadros de eliminación', () => {
  it('orden de siembra estándar', () => {
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
  });

  const cases: { n: number; size: number; byes: number; firstRound: number; rounds: string[] }[] = [
    { n: 2, size: 2, byes: 0, firstRound: 1, rounds: ['Final'] },
    // Con byes, la primera ronda es la "Ronda de ajuste" (la juegan solo los que no pasan directo)
    { n: 3, size: 4, byes: 1, firstRound: 1, rounds: ['Ronda de ajuste', 'Final'] },
    { n: 5, size: 8, byes: 3, firstRound: 1, rounds: ['Ronda de ajuste', 'Semifinal', 'Final'] },
    { n: 6, size: 8, byes: 2, firstRound: 2, rounds: ['Ronda de ajuste', 'Semifinal', 'Final'] },
    { n: 12, size: 16, byes: 4, firstRound: 4, rounds: ['Ronda de ajuste', 'Cuartos de final', 'Semifinal', 'Final'] },
    { n: 16, size: 16, byes: 0, firstRound: 8, rounds: ['Octavos de final', 'Cuartos de final', 'Semifinal', 'Final'] },
  ];

  for (const c of cases) {
    it(`${c.n} jugadores → cuadro de ${c.size}, ${c.byes} bye(s), ${c.n - 1} partidas`, () => {
      const ranked = Array.from({ length: c.n }, (_, i) => i + 1); // 1 = mejor sembrado
      const bracket = buildSeededBracket(ranked);
      expect(bracket.size).toBe(c.size);
      expect(bracket.byes).toBe(c.byes);
      expect(bracket.matches).toHaveLength(knockoutMatchCount(c.n, false));
      expect(bracket.matches.filter((m) => m.round === 1)).toHaveLength(c.firstRound);
      expect([...new Set(bracket.matches.map((m) => m.roundName))]).toEqual(c.rounds);

      // Los byes son para los mejores sembrados: ninguno de los `byes` primeros juega la 1ª ronda
      const firstRoundSeeds = bracket.matches
        .filter((m) => m.round === 1)
        .flatMap((m) => [m.a, m.b])
        .map((f) => (f.kind === 'ENTRANT' ? f.entrant : null));
      for (let seed = 1; seed <= c.byes; seed++) expect(firstRoundSeeds).not.toContain(seed);

      // Cada jugador aparece exactamente una vez como entrada directa
      const direct = bracket.matches.flatMap((m) => [m.a, m.b]).filter((f) => f.kind === 'ENTRANT');
      expect(direct.map((f) => (f as { entrant: number }).entrant).sort((a, b) => a - b)).toEqual(ranked);

      // Una sola final, alimentada por dos partidas o entradas
      expect(bracket.matches.filter((m) => m.roundName === 'Final')).toHaveLength(1);
    });
  }

  it('6 jugadores: el 1º y el 2º pasan directo a semifinales', () => {
    const bracket = buildSeededBracket([1, 2, 3, 4, 5, 6]);
    const semis = bracket.matches.filter((m) => m.roundName === 'Semifinal');
    const directInSemis = semis.flatMap((m) => [m.a, m.b]).filter((f) => f.kind === 'ENTRANT');
    const byNumber = (a: number, b: number) => a - b;
    expect(directInSemis.map((f) => (f as { entrant: number }).entrant).sort(byNumber)).toEqual([1, 2]);
    // Ronda de ajuste (en lugar de cuartos): 4 vs 5 y 3 vs 6
    const quarters = bracket.matches.filter((m) => m.roundName === 'Ronda de ajuste');
    const pairs = quarters.map((m) =>
      [m.a, m.b].map((f) => (f as { entrant: number }).entrant).sort(byNumber).join('-'),
    );
    expect(pairs.sort((a, b) => a.localeCompare(b))).toEqual(['3-6', '4-5']);
  });

  it('el 1º y el 2º sembrado solo se pueden cruzar en la final', () => {
    const bracket = buildSeededBracket(Array.from({ length: 16 }, (_, i) => i + 1));
    const r1 = bracket.matches.filter((m) => m.round === 1);
    const topHalf = r1.slice(0, 4).flatMap((m) => [m.a, m.b]).map((f) => (f as { entrant: number }).entrant);
    expect(topHalf).toContain(1);
    expect(topHalf).not.toContain(2);
  });

  it('partido por el tercer puesto con los perdedores de las semifinales', () => {
    const bracket = buildSeededBracket([1, 2, 3, 4, 5, 6, 7, 8], { thirdPlaceMatch: true });
    const third = bracket.matches.find((m) => m.isThirdPlace)!;
    const semis = bracket.matches.filter((m) => m.roundName === 'Semifinal').map((m) => m.key);
    expect(third.roundName).toBe('Tercer puesto');
    expect([third.a, third.b]).toEqual(semis.map((key) => ({ kind: 'LOSER', matchKey: key })));
    expect(bracket.matches).toHaveLength(knockoutMatchCount(8, true));
  });

  it('rechaza tamaños que no son potencia de 2', () => {
    expect(() => buildBracketFromLines([1, 2, 3])).toThrow();
  });
});

describe('cruce clásico de grupos (1A-2B)', () => {
  for (const groups of [2, 4, 8]) {
    it(`${groups} grupos: cruza 1º con 2º de otro grupo y separa a los del mismo grupo`, () => {
      const lines = groupCrossLines(groups);
      expect(lines).toHaveLength(groups * 2);
      const half = lines.length / 2;
      for (let g = 0; g < groups; g++) {
        const first = lines.findIndex((l) => l.group === g && l.position === 1);
        const second = lines.findIndex((l) => l.group === g && l.position === 2);
        expect(first).toBeGreaterThanOrEqual(0);
        expect(second).toBeGreaterThanOrEqual(0);
        // En mitades opuestas del cuadro → solo pueden cruzarse en la final
        expect(first < half).not.toBe(second < half);
      }
      // En primera ronda siempre es un 1º contra un 2º de otro grupo
      for (let i = 0; i < lines.length; i += 2) {
        expect(lines[i].position).toBe(1);
        expect(lines[i + 1].position).toBe(2);
        expect(lines[i].group).not.toBe(lines[i + 1].group);
      }
    });
  }

  it('4 grupos: 1A-2B, 1C-2D, 1B-2A, 1D-2C', () => {
    const text = groupCrossLines(4).map((l) => `${l.position}${groupLetter(l.group)}`);
    expect(text).toEqual(['1A', '2B', '1C', '2D', '1B', '2A', '1D', '2C']);
  });
});

// ─────────────────────────── Fixture completo ───────────────────────────

const groupsKnockout: TournamentConfig = TOURNAMENT_TEMPLATES.find((t) => t.id === 'grupos-eliminacion')!.config;

describe('buildFixture', () => {
  it('ejemplo: 4 grupos de 4, clasifican 2, cuartos, semifinal y final', () => {
    const plan = buildFixture(groupsKnockout, entrants(16), seededRng(1));
    const [groups, knockout] = plan.phases;

    expect(groups.groups.map((g) => g.name)).toEqual(['Grupo A', 'Grupo B', 'Grupo C', 'Grupo D']);
    expect(groups.matches).toHaveLength(24); // 4 grupos × 6 partidas
    expect(new Set(groups.matches.map((m) => m.order)).size).toBe(24);
    expect(groups.matches.every((m) => m.a.source.type === 'PLAYER' && m.b.source.type === 'PLAYER')).toBe(true);

    expect(knockout.matches).toHaveLength(7);
    const labels = knockout.matches.map((m) => `${m.roundName}: ${m.a.label} vs ${m.b.label}`);
    expect(labels).toEqual([
      'Cuartos de final: 1º Grupo A vs 2º Grupo B',
      'Cuartos de final: 1º Grupo C vs 2º Grupo D',
      'Cuartos de final: 1º Grupo B vs 2º Grupo A',
      'Cuartos de final: 1º Grupo D vs 2º Grupo C',
      'Semifinal: Ganador P1 vs Ganador P2',
      'Semifinal: Ganador P3 vs Ganador P4',
      'Final: Ganador P5 vs Ganador P6',
    ]);
    expect(knockout.settings.rules.distance).toBe(35); // sobrescrito en la fase
    expect(knockout.settings.rules.allowDraws).toBe(false); // nunca empate en eliminación
    expect(groups.settings.rules.distance).toBe(30);
  });

  it('eliminación directa con 6 sembrados: byes para 1º y 2º', () => {
    const config = TOURNAMENT_TEMPLATES.find((t) => t.id === 'eliminacion-directa')!.config;
    const plan = buildFixture(config, entrants(6), seededRng(1));
    const [ko] = plan.phases;
    expect(ko.settings.bracket).toMatchObject({ size: 8, byes: 2, entrants: 6 });
    expect(ko.matches.map((m) => `${m.roundName}: ${m.a.label} vs ${m.b.label}`)).toEqual([
      'Ronda de ajuste: Jugador 4 vs Jugador 5',
      'Ronda de ajuste: Jugador 3 vs Jugador 6',
      'Semifinal: Jugador 1 vs Ganador P1',
      'Semifinal: Jugador 2 vs Ganador P2',
      'Final: Ganador P3 vs Ganador P4',
    ]);
  });

  it('liga + final four: semifinales por posición de la liga y tercer puesto antes de la final', () => {
    const config = TOURNAMENT_TEMPLATES.find((t) => t.id === 'liga-final-four')!.config;
    const plan = buildFixture(config, entrants(6), seededRng(1));
    expect(plan.phases[0].matches).toHaveLength(15);
    expect(plan.phases[1].matches.map((m) => `${m.roundName}: ${m.a.label} vs ${m.b.label}`)).toEqual([
      'Semifinal: 1º Liga vs 4º Liga',
      'Semifinal: 2º Liga vs 3º Liga',
      'Tercer puesto: Perdedor P1 vs Perdedor P2',
      'Final: Ganador P1 vs Ganador P2',
    ]);
  });

  it('grupos con mejores terceros y cruce RANKED: "Clasificado nº k"', () => {
    const config: TournamentConfig = {
      ...groupsKnockout,
      phases: [
        { type: 'GRUPOS', name: 'Grupos', groups: { mode: 'GROUP_COUNT', value: 3 }, legs: 1, qualifiersPerGroup: 2, bestRanked: { position: 3, count: 2 } },
        { type: 'ELIMINACION', name: 'Final', entrants: 8, pairing: 'RANKED', thirdPlaceMatch: false },
      ],
    };
    const plan = buildFixture(config, entrants(12), seededRng(1));
    const firstRound = plan.phases[1].matches.filter((m) => m.round === 1);
    expect(firstRound.map((m) => `${m.a.label} vs ${m.b.label}`)).toEqual([
      'Clasificado nº1 vs Clasificado nº8',
      'Clasificado nº4 vs Clasificado nº5',
      'Clasificado nº2 vs Clasificado nº7',
      'Clasificado nº3 vs Clasificado nº6',
    ]);
  });

  it('cada inscrito aparece en exactamente un grupo', () => {
    const plan = buildFixture(groupsKnockout, entrants(16, 4), seededRng(9));
    const ids = plan.phases[0].groups.flatMap((g) => g.members.map((m) => m.playerId));
    expect(ids.sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });

  it('con un formato incoherente para los inscritos lanza FixtureConfigError', () => {
    expect(() => buildFixture(groupsKnockout, entrants(10))).toThrow(/grupos de 2|al menos 3/);
  });
});
