import type { PhaseConfig, TournamentConfig } from './config.types.js';
import { validateConfigForEditing, validateTournamentConfig } from './config-validator.js';
import { DEFAULT_RULES, TOURNAMENT_TEMPLATES } from './templates.js';
import { checkAction, checkTransition } from './tournament-policy.js';

const config = (...phases: PhaseConfig[]): TournamentConfig => ({ version: 1, rules: structuredClone(DEFAULT_RULES), phases });
const groups = (value: number, qualifiersPerGroup = 2, extra: Partial<PhaseConfig> = {}): PhaseConfig =>
  ({ type: 'GRUPOS', name: 'Grupos', groups: { mode: 'GROUP_COUNT', value }, legs: 1, qualifiersPerGroup, bestRanked: null, ...extra }) as PhaseConfig;
const knockout = (entrants: number | null, pairing: 'SEEDED' | 'GROUP_CROSS' | 'RANKED', extra: Partial<PhaseConfig> = {}): PhaseConfig =>
  ({ type: 'ELIMINACION', name: 'Final', entrants, pairing, thirdPlaceMatch: false, ...extra }) as PhaseConfig;

const errorsOf = (c: TournamentConfig, players: number | null = null) =>
  validateTournamentConfig(c, players).errors.map((e) => `${e.path}: ${e.message}`);

describe('validateTournamentConfig', () => {
  it('todas las plantillas son válidas (16 jugadores)', () => {
    for (const t of TOURNAMENT_TEMPLATES) expect(errorsOf(t.config, 16)).toEqual([]);
  });

  it('resumen del ejemplo 4×4 → cuartos', () => {
    const result = validateTournamentConfig(config(groups(4), knockout(8, 'GROUP_CROSS')), 16);
    expect(result.valid).toBe(true);
    expect(result.summary.phases.map((p) => p.description)).toEqual([
      '4 grupos de 4 · solo ida · clasifican 2 por grupo',
      'Eliminación de 8: Cuartos de final → Semifinal → Final',
    ]);
    expect(result.summary.totalMatches).toBe(24 + 7);
  });

  it('los clasificados de los grupos deben cuadrar con los cupos de la eliminación', () => {
    expect(errorsOf(config(groups(4), knockout(16, 'RANKED')))).toEqual([
      'phases[1].entrants: La fase anterior clasifica 8 jugadores pero la eliminación espera 16. Deben coincidir.',
    ]);
  });

  it('cuenta los "mejores terceros" en los cupos', () => {
    const c = config(groups(3, 2, { bestRanked: { position: 3, count: 2 } } as Partial<PhaseConfig>), knockout(8, 'RANKED'));
    expect(errorsOf(c, 12)).toEqual([]);
  });

  it('cruce 1A-2B con número impar de grupos → error sugiriendo RANKED', () => {
    const errors = errorsOf(config(groups(3), knockout(6, 'GROUP_CROSS')));
    expect(errors.join()).toContain('necesita 2, 4, 8 o 16 grupos');
  });

  it('cruce 1A-2B con mejores terceros → error', () => {
    const c = config(groups(4, 2, { bestRanked: { position: 3, count: 2 } } as Partial<PhaseConfig>), knockout(10, 'GROUP_CROSS'));
    expect(errorsOf(c).join()).toContain('exactamente 2 clasificados por grupo');
  });

  it('una eliminación no puede permitir empate', () => {
    const c = config(knockout(null, 'SEEDED', { overrides: { allowDraws: true } } as Partial<PhaseConfig>));
    expect(errorsOf(c)).toEqual(['phases[0].overrides.allowDraws: En una eliminación no puede haber empate.']);
  });

  it('secuencias de fases no permitidas', () => {
    expect(errorsOf(config(knockout(null, 'SEEDED'), groups(2))).join()).toContain('Después de una eliminación no puede ir');
    expect(errorsOf(config(groups(2), groups(2, 0))).join()).toContain('Después de una fase de grupos no puede ir');
  });

  it('la eliminación inicial se arma por siembra', () => {
    expect(errorsOf(config(knockout(null, 'RANKED'))).join()).toContain('se arma por siembra');
  });

  it('fase de grupos final con clasificados → error', () => {
    expect(errorsOf(config(groups(2, 2))).join()).toContain('Es la última fase');
  });

  it('grupos demasiado pequeños para los inscritos', () => {
    expect(errorsOf(config(groups(4), knockout(8, 'GROUP_CROSS')), 10).join()).toContain('Cada grupo necesita al menos 3');
  });

  it('no pueden clasificar todos los del grupo', () => {
    expect(errorsOf(config(groups(4, 3), knockout(12, 'RANKED')), 12).join()).toContain('En un grupo de 3 no pueden clasificar 3');
  });

  it('jugadores por grupo: la cantidad de grupos depende de los inscritos', () => {
    const c = config(
      { type: 'GRUPOS', name: 'Grupos', groups: { mode: 'PLAYERS_PER_GROUP', value: 4 }, legs: 2, qualifiersPerGroup: 2, bestRanked: null },
      knockout(8, 'GROUP_CROSS'),
    );
    expect(validateTournamentConfig(c).warnings.map((w) => w.message).join()).toContain('se comprobará al generar');
    expect(errorsOf(c, 16)).toEqual([]);
    // 20 jugadores → 5 grupos → 10 clasificados (y 5 grupos no sirven para el cruce 1A-2B)
    expect(errorsOf(c, 20).join()).toContain('clasifica 10 jugadores pero la eliminación espera 8');
  });

  it('tercer puesto con menos de 4 jugadores → error', () => {
    expect(errorsOf(config(knockout(null, 'SEEDED', { thirdPlaceMatch: true } as Partial<PhaseConfig>)), 3).join()).toContain(
      'tercer puesto necesita al menos 4',
    );
  });

  it('desempates repetidos → error', () => {
    const c = config(knockout(null, 'SEEDED'));
    c.rules.tiebreakers = ['POINTS', 'POINTS'];
    expect(errorsOf(c).join()).toContain('no se pueden repetir');
  });

  it('las plantillas no traen la diferencia de carambolas como desempate por defecto', () => {
    expect(DEFAULT_RULES.tiebreakers).not.toContain('CAROM_DIFFERENCE');
    for (const t of TOURNAMENT_TEMPLATES) expect(t.config.rules.tiebreakers).not.toContain('CAROM_DIFFERENCE');
  });
});

describe('validateConfigForEditing (crear y editar sin exigir inscritos)', () => {
  it('lo que depende de la cantidad de jugadores es advertencia, no error', () => {
    // 4 grupos con 10 jugadores → grupos de 2: con validateTournamentConfig es error
    const c = config(groups(4), knockout(8, 'GROUP_CROSS'));
    expect(errorsOf(c, 10)).not.toEqual([]);
    const v = validateConfigForEditing(c, 10);
    expect(v.valid).toBe(true);
    expect(v.errors).toEqual([]);
    expect(v.warnings.filter((w) => w.deferred).map((w) => w.message).join()).toContain('Cada grupo necesita al menos 3');
    expect(v.summary.playerCount).toBe(10);
  });

  it('con 0 inscritos o sin cantidad también es válido', () => {
    const c = config(groups(4), knockout(8, 'GROUP_CROSS'));
    expect(validateConfigForEditing(c, null).valid).toBe(true);
    expect(validateConfigForEditing(c, 0).valid).toBe(true);
    expect(validateConfigForEditing(config(knockout(null, 'SEEDED', { thirdPlaceMatch: true } as Partial<PhaseConfig>)), 3).valid).toBe(true);
  });

  it('lo que está mal en el formato en sí sigue bloqueando (con o sin jugadores)', () => {
    const c = config(groups(4), knockout(16, 'RANKED'));
    for (const players of [null, 16, 2]) {
      const v = validateConfigForEditing(c, players);
      expect(v.valid).toBe(false);
      expect(v.errors.map((e) => e.message).join()).toContain('Deben coincidir');
      expect(v.errors.every((e) => !e.deferred)).toBe(true);
    }
  });

  it('más de 256 jugadores: advertencia al editar (bloquea al generar)', () => {
    const v = validateConfigForEditing(config(knockout(null, 'SEEDED')), 300);
    expect(v.valid).toBe(true);
    expect(v.warnings.some((w) => w.deferred && w.path === 'players')).toBe(true);
  });
});

describe('permisos por estado', () => {
  it('el formato solo se edita en BORRADOR', () => {
    expect(checkAction('editConfig', 'BORRADOR')).toBeNull();
    for (const s of ['PROGRAMADO', 'EN_CURSO', 'FINALIZADO'] as const) {
      expect(checkAction('editConfig', s)?.code).toBe('INVALID_STATE');
    }
  });

  it('inscripciones solo en BORRADOR', () => {
    expect(checkAction('enroll', 'BORRADOR')).toBeNull();
    expect(checkAction('enroll', 'PROGRAMADO')?.message).toContain('cambiar las inscripciones');
  });

  it('regenerar fixture y mover jugadores: BORRADOR/PROGRAMADO y sin partidas jugadas', () => {
    expect(checkAction('generateFixture', 'PROGRAMADO')).toBeNull();
    expect(checkAction('moveGroupPlayers', 'PROGRAMADO', { playedMatches: 1 })?.code).toBe('MATCHES_PLAYED');
    expect(checkAction('generateFixture', 'EN_CURSO')?.code).toBe('INVALID_STATE');
  });

  it('generar cuadro: hasta EN_CURSO y sin partidas de eliminación jugadas', () => {
    for (const s of ['BORRADOR', 'PROGRAMADO', 'EN_CURSO'] as const) expect(checkAction('generateBracket', s)).toBeNull();
    expect(checkAction('generateBracket', 'FINALIZADO')?.code).toBe('INVALID_STATE');
    const played = checkAction('generateBracket', 'EN_CURSO', { playedMatches: 1 });
    expect(played?.code).toBe('MATCHES_PLAYED');
    expect(played?.message).toContain('partida(s) de eliminación');
  });

  it('FINALIZADO es de solo lectura (salvo eliminar el torneo)', () => {
    for (const a of ['editInfo', 'editConfig', 'enroll', 'generateFixture', 'moveGroupPlayers'] as const) {
      expect(checkAction(a, 'FINALIZADO')).not.toBeNull();
    }
    for (const s of ['BORRADOR', 'PROGRAMADO', 'EN_CURSO', 'FINALIZADO'] as const) {
      expect(checkAction('delete', s, { playedMatches: 10 })).toBeNull();
    }
  });
});

describe('cambios de estado', () => {
  const ok = { hasFixture: true, playedMatches: 0, pendingMatches: 0 };

  it('publicar exige fixture', () => {
    expect(checkTransition('BORRADOR', 'PROGRAMADO', { ...ok, hasFixture: false })?.code).toBe('FIXTURE_REQUIRED');
    expect(checkTransition('BORRADOR', 'PROGRAMADO', ok)).toBeNull();
  });

  it('no se salta estados', () => {
    expect(checkTransition('BORRADOR', 'EN_CURSO', ok)?.code).toBe('INVALID_STATE');
    expect(checkTransition('BORRADOR', 'FINALIZADO', ok)?.code).toBe('INVALID_STATE');
  });

  it('finalizar exige todas las partidas terminadas e indica cuántas faltan', () => {
    const v = checkTransition('EN_CURSO', 'FINALIZADO', { ...ok, pendingMatches: 5 });
    expect(v?.code).toBe('PENDING_MATCHES');
    expect(v?.message).toBe('No se puede finalizar: faltan 5 partidas por terminar.');
    expect(checkTransition('EN_CURSO', 'FINALIZADO', { ...ok, pendingMatches: 1 })?.message).toContain('falta');
    expect(checkTransition('EN_CURSO', 'FINALIZADO', ok)).toBeNull();
  });

  it('no se vuelve atrás si ya se jugaron partidas', () => {
    expect(checkTransition('EN_CURSO', 'PROGRAMADO', { ...ok, playedMatches: 2 })?.code).toBe('MATCHES_PLAYED');
    expect(checkTransition('EN_CURSO', 'PROGRAMADO', ok)).toBeNull();
  });

  it('se puede reabrir un torneo finalizado', () => {
    expect(checkTransition('FINALIZADO', 'EN_CURSO', ok)).toBeNull();
  });
});
