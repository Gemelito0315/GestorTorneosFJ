import type { Rules, TournamentConfig } from './config.types.js';

export interface TournamentTemplate {
  id: string;
  name: string;
  description: string;
  config: TournamentConfig;
}

/** Reglas por defecto de las plantillas (tres bandas). */
export const DEFAULT_RULES: Rules = {
  distance: 30,
  inningsLimit: 50,
  allowDraws: true,
  points: { win: 2, draw: 1, loss: 0 },
  // Sin CAROM_DIFFERENCE (decidido por el dueño: no se usa en ningún torneo; sigue disponible en el editor)
  tiebreakers: ['POINTS', 'HEAD_TO_HEAD', 'GENERAL_AVERAGE', 'HIGH_RUN'],
  handicap: false,
};

const rules = (): Rules => structuredClone(DEFAULT_RULES);

/** Puntos de partida que el SUPER_ADMIN puede ajustar en el asistente. */
export const TOURNAMENT_TEMPLATES: TournamentTemplate[] = [
  {
    id: 'eliminacion-directa',
    name: 'Eliminación directa',
    description:
      'Cuadro de eliminación con todos los inscritos. Si no son potencia de 2, los mejores sembrados pasan directo (bye).',
    config: {
      version: 1,
      rules: { ...rules(), allowDraws: false },
      phases: [
        { type: 'ELIMINACION', name: 'Cuadro principal', pairing: 'SEEDED', thirdPlaceMatch: false },
      ],
    },
  },
  {
    id: 'grupos-eliminacion',
    name: 'Grupos + eliminación',
    description:
      '4 grupos (todos contra todos dentro del grupo); clasifican 2 por grupo a cuartos de final con cruce 1A-2B.',
    config: {
      version: 1,
      rules: rules(),
      phases: [
        {
          type: 'GRUPOS',
          name: 'Fase de grupos',
          groups: { mode: 'GROUP_COUNT', value: 4 },
          legs: 1,
          qualifiersPerGroup: 2,
          bestRanked: null,
        },
        {
          type: 'ELIMINACION',
          name: 'Fase final',
          entrants: 8,
          pairing: 'GROUP_CROSS',
          thirdPlaceMatch: false,
          overrides: { distance: 35 },
        },
      ],
    },
  },
  {
    id: 'liga',
    name: 'Liga todos contra todos',
    description: 'Todos juegan contra todos una vez; gana quien termine primero en la tabla.',
    config: {
      version: 1,
      rules: rules(),
      phases: [{ type: 'TODOS_CONTRA_TODOS', name: 'Liga', legs: 1, qualifiers: 0 }],
    },
  },
  {
    id: 'liga-final-four',
    name: 'Liga + Final Four',
    description:
      'Liga todos contra todos; los 4 primeros juegan semifinales (1º vs 4º, 2º vs 3º), final y tercer puesto.',
    config: {
      version: 1,
      rules: rules(),
      phases: [
        { type: 'TODOS_CONTRA_TODOS', name: 'Liga', legs: 1, qualifiers: 4 },
        {
          type: 'ELIMINACION',
          name: 'Final Four',
          entrants: 4,
          pairing: 'RANKED',
          thirdPlaceMatch: true,
        },
      ],
    },
  },
];
