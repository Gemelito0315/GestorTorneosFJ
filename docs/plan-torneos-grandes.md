# Plan: torneos grandes (turnos, check-in, ronda de ajuste, blanca y contrasalida)

> **Plan en curso.** Aprobado por el dueño del proyecto el 2026-11-19. Caso de referencia: Nacional de Bandas 2026
> (201 jugadores, 41 grupos, 123 clasificados, 5 directos a ronda de 64 y 118 en ronda de ajuste).
> Se trabaja **directo en `main`**, sin ramas ni Pull Requests. Cada parte se marca aquí como completa cuando el
> dueño la aprueba y se sube (push).

## Estado de las partes

| # | Parte | Estado |
|---|---|---|
| 1 | Resultados: blanca, contrasalida y entradas por jugador | ✅ Completa (en `main`) |
| 2 | Tablas: serie y su entrada | ✅ Completa (en `main`) |
| 3 | Ronda de ajuste | ✅ Completa (en `main`) |
| 4 | Turnos | ✅ Completa (en `main`) |
| A | Arreglos rápidos (§11) | ✅ Completa (en `main`) |
| B | Categorías y hándicap (§12) | ✅ Completa (en `main`) |
| C | Inscripciones flexibles: check-in, llegadas tarde y pagos (§13, reemplaza la antigua parte 5) | En curso: C1 hecha (commit sin push), faltan C2 y C3 |
| D | Navegación de gestión (§14) | Pendiente (primero propuesta) |
| E | Diseño: inicio y celular (§15) | Pendiente (primero propuesta) |
| 6 | Datos de prueba del Nacional (opcional) | Pendiente |

Orden: 1 → 2 → 3 → 4 → A → (B, C, D, E en el orden que pida el dueño). Flujo de cada parte:

1. Resumen corto de lo que se va a hacer y OK del dueño antes de programar.
2. Tests, lint, `npm run build` en backend **y** frontend, revisión en el navegador a 390 y 1280 px, y su parte del
   CLAUDE.md/README actualizada.
3. Commit en `main` **sin push**, con la explicación de qué cambió y cómo probarlo.
4. Cuando el dueño dice "listo, sube": push y la parte se marca como completa aquí. No se empieza la siguiente parte
   hasta que el dueño lo pida.

---

## 1. Requisitos (resumen)

1. **Huecos y check-in:** los inscritos confirman asistencia antes de su turno. Si alguien no llega, sus rivales del
   grupo ganan por W.O. (2 puntos). Los W.O. cuentan para PJ/PG/puntos, nunca para carambolas, entradas, promedios ni
   series. Además se puede **compactar** (volver a sortear el turno sin los ausentes) antes de que empiece el turno.
2. **Turnos:** día, hora y mesas. Cada inscripción tiene un turno. Los grupos se sortean **dentro** de cada turno; los
   huecos de un turno no se rellenan con jugadores de otro.
3. **Clasificación variable:** se mantienen los clasificados por grupo (p. ej. 3); el total Q depende de cuántos
   jugaron. Orden global: posición en el grupo → criterios del formato con puntos TOTALES.
4. **Ronda de ajuste automática** (ver §4): "Directo a ronda de 64" / "Ronda de ajuste" / "Eliminado".
5. **Bola blanca, arrime y contrasalida:** el admin registra quién salió con la blanca (en todas las fases).
   Contrasalida configurable por fase (grupos sí, eliminación no). Entradas **por jugador**.
6. **Mayor serie y su entrada** por jugador (la entrada no puede pasar de las entradas de ese jugador).
7. **Hándicap:** todo funciona con hándicap. La ventaja suma solo para decidir quién gana (incluida la contrasalida);
   nunca en tablas ni estadísticas.
8. Se mantienen las demás reglas del CLAUDE.md (empates manuales, exclusiones de W.O./desempates, corrección de
   resultados).

## 2. Decisiones aprobadas

1. **Sorteo:** se puede sortear en cualquier momento. Un ausente marcado **después** del sorteo genera W.O.
   automáticos; **compactar** = volver a sortear el turno sin ausentes, solo mientras no haya empezado ninguna partida
   del turno. Por defecto se sortea al cerrar el check-in.
2. **Cuadro después del ajuste: fijo** (el 1 juega contra el ganador de 64-65; es el cuadro con byes actual).
3. **W.O. del ausente:** cuentan como en cualquier W.O. (PJ/PP del torneo); su posición final se marca
   "No se presentó".
4. **Nombres de grupos (cambiado por el dueño):** numeración **global** — Grupo 1, Grupo 2, Grupo 3… — sin prefijo
   de turno, en orden cronológico de los turnos. Ver §5.
5. **Turno con muy pocos presentes:** se pueden mover inscripciones a otro turno **antes** de sortearlo; rellenar
   huecos después del sorteo sigue prohibido.
6. **ENT. SERIE** cuando la mayor serie se repitió en varias partidas: la primera vez que la hizo.
7. **Entrada de la mayor serie obligatoria** en los resultados nuevos (si la serie es mayor que 0).
8. **Inscripciones con el torneo PROGRAMADO o EN_CURSO** para turnos todavía no sorteados.
9. **T (ronda objetivo) no es configurable:** para un Q dado el cuadro queda fijado (§4).
10. **Turnos — permisos:** los turnos (fecha, hora y mesas) los crea, edita y elimina **solo el SUPER_ADMIN**, en un
    apartado **"Horarios de grupos"** dentro de la gestión del torneo. El ADMIN solo asigna el turno al inscribir y
    hace el check-in (y sortea los grupos del turno).
11. **SERIE / ENT. SERIE del PDF:** no importa que el PDF las tenga invertidas; se guarda la mayor serie y su entrada
    por jugador.

## 3. Modelo de datos y migraciones

### Migración A — `resultados_por_jugador` (parte 1)

```sql
CREATE TYPE "MatchSide" AS ENUM ('A', 'B');
ALTER TABLE "matches"
  ADD COLUMN "inningsA" INTEGER, ADD COLUMN "inningsB" INTEGER,
  ADD COLUMN "highRunInningA" INTEGER, ADD COLUMN "highRunInningB" INTEGER,
  ADD COLUMN "breakSide" "MatchSide";               -- quién salió con la blanca
UPDATE "matches" SET "inningsA" = "innings", "inningsB" = "innings" WHERE "innings" IS NOT NULL;
ALTER TABLE "matches" DROP COLUMN "innings";
```

- Antes se cargaban las mismas entradas para los dos jugadores: copiar `innings` a los dos lados conserva exactamente
  los promedios actuales.
- `breakSide = NULL` = resultado cargado antes de este cambio (se valida con la regla anterior: entradas iguales).
  Al corregir uno, el formulario pide la blanca.
- `Rules.equalizingInning: boolean` (contrasalida) va en el JSON de reglas, sin SQL. Si una fase vieja no lo tiene se
  lee como `true` en grupos/liga y `false` en eliminación.
- `computeStats()` y `playerMatchRows()` cambian juntos (el `LATERAL` usa las entradas de cada lado).

### Migración B — `turnos_y_check_in` (partes 4 y 5; todo nullable o con valor por defecto)

```sql
CREATE TYPE "CheckInStatus" AS ENUM ('PENDIENTE', 'PRESENTE', 'AUSENTE');
CREATE TABLE "tournament_shifts" (
  "id" SERIAL PRIMARY KEY,
  "tournamentId" INTEGER NOT NULL REFERENCES "tournaments"("id") ON DELETE CASCADE,
  "startsAt" TIMESTAMP(3) NOT NULL,          -- día y hora (el título se arma con la fecha)
  "tables" JSONB NOT NULL,                   -- [{ venueId, tables: [1,2,3] }] (mesas de las sedes del torneo)
  "checkInClosedAt" TIMESTAMP(3), "groupsDrawnAt" TIMESTAMP(3),
  "createdAt" …, "updatedAt" …);
ALTER TABLE "tournament_players"
  ADD COLUMN "shiftId" INTEGER REFERENCES "tournament_shifts"("id") ON DELETE RESTRICT,
  ADD COLUMN "checkInStatus" "CheckInStatus" NOT NULL DEFAULT 'PENDIENTE',
  ADD COLUMN "checkedInAt" TIMESTAMP(3), ADD COLUMN "checkedInById" INTEGER;
UPDATE "tournament_players" tp SET "checkInStatus" = 'PRESENTE'
  FROM "tournaments" t WHERE t.id = tp."tournamentId" AND t."fixtureGeneratedAt" IS NOT NULL;
ALTER TABLE "groups"
  ADD COLUMN "shiftId" INTEGER REFERENCES "tournament_shifts"("id") ON DELETE CASCADE,
  ADD COLUMN "number" INTEGER,               -- numeración global (Grupo N)
  ADD COLUMN "venueName" TEXT, ADD COLUMN "tableNumber" INTEGER;  -- mesa del grupo
```

- Torneos sin turnos: siguen igual que hoy (un turno implícito; fixture completo de una vez, grupos con letra).
- `KnockoutPhase.entrants` acepta `'AUTO'` = "los que clasifiquen" (parte 3).

## 4. Ronda de ajuste = el cuadro con byes que ya existe

B = la potencia de 2 ≥ Q. Directos (byes) = B − Q; juegan el ajuste 2Q − B. Las dos fórmulas del pedido son la misma
(Q > T → B = 2T; Q < T → B = T). `buildSeededBracket` ya da los byes a las mejores siembras y cruza mejor contra peor
(verificado ejecutando el código):

| Q | Cuadro | Directos | Ajuste | Ronda siguiente |
|---|---|---|---|---|
| 123 | 128 | 1–5 | 118 (6‑123 … 64‑65) | Ronda de 64 |
| 60 | 64 | 1–4 | 56 (5‑60 … 32‑33) | Ronda de 32 |

Cambios (parte 3): la primera ronda se llama **"Ronda de ajuste"** cuando hay byes; `entrants: 'AUTO'`; botón
**"Generar cuadro"** cuando todos los turnos tienen grupos (regenerable mientras no se haya jugado ninguna partida de
eliminación; si después alguien se retira, su lugar queda vacante y el rival gana por W.O., como ya funciona); columna
OBSERVACIÓN en las tablas. Q = Σ por grupo de `min(clasificados por grupo, elegibles del grupo)`.

## 5. Numeración global de grupos (parte 4)

- `Group.number` se guarda; el nombre es `Grupo N`. Orden: turnos por `startsAt` (y `id` si coinciden), y dentro del
  turno el orden del sorteo. Numeración consecutiva desde 1.
- **Turno empezado** = tiene alguna partida EN_JUEGO o finalizada a mano (la misma noción que `phaseStart`). Sus
  grupos quedan **fijos**: su número no puede cambiar.
- Función pura `planGroupNumbers(shifts)` en `engine/` (con tests): recibe cada turno con su cantidad de grupos y si
  empezó, y devuelve el primer número de cada turno.
- **Cada operación que puede renumerar** (sortear o volver a sortear un turno, cambiar la fecha/hora de un turno,
  eliminar un turno) recalcula la numeración dentro de la transacción, después de `lockTournament()`:
  - si algún grupo de un turno empezado cambiaría de número → **409 `GROUP_NUMBERS_LOCKED`** con un mensaje que nombra
    el turno afectado, y no se cambia nada;
  - si no, se aplica la renumeración a los turnos no empezados (en dos pasos: primero números temporales negativos,
    luego los definitivos, para no chocar con el índice único `[phaseId, name]`).
- En la práctica nunca bloquea: un turno solo se vuelve a sortear antes de empezar, y los turnos posteriores todavía
  no han empezado. El caso raro (un turno posterior ya empezó) se bloquea; el sorteo ofrece **"mantener la cantidad de
  grupos"**, que no renumera nada.
- **Vistas:** en la página pública, en el detalle del torneo y en el panel, los grupos se muestran en **secciones por
  turno**, con un título como **"Jueves 20 de noviembre · 2:00 p. m."** (zona `America/Bogota`, igual que
  `match-format.ts`) y debajo sus grupos.

## 6. Flujo del admin

1. **Horarios de grupos (solo SUPER_ADMIN):** crea, edita y elimina turnos (día, hora y mesas de cada sede) en la
   gestión del torneo.
2. **Inscripción con turno (ADMIN):** turno obligatorio si el torneo tiene turnos; se puede cambiar mientras ese turno
   no tenga grupos sorteados.
3. **Iniciar:** se crean las fases vacías; el cuadro todavía no existe.
4. **Check-in del turno (ADMIN, pantalla para celular):** buscador, Presente / Ausente, contador "38/50",
   "Marcar el resto como ausentes", "Cerrar check-in".
5. **Sortear grupos del turno (ADMIN):** `groupLayout` + `snakeDistribute` solo con los presentes y dentro del turno;
   numeración global (§5); cada grupo recibe una mesa; las partidas toman la hora del turno.
6. **Ausencias:** AUSENTE después del sorteo → W.O. automático para cada rival (`outcome WO`, `isAutomatic`, nota
   "No se presentó"; reusa el mecanismo de retiro: va al final, no clasifica, su lugar queda vacante). Compactar =
   volver a sortear antes de que empiece el turno.
7. **Jugar y cargar resultados:** blanca, entradas y mayor serie con su entrada, por jugador.
8. **Clasificación global:** `computePhaseQualification` (ya existe).
9. **Generar cuadro** (§4).
10. **Ronda de ajuste y eliminación**, con la OBSERVACIÓN en las tablas: "Directo a ronda de 64", "Ronda de ajuste",
    "Eliminado", "No se presentó".

## 7. Reglas de `evaluateResult()` (parte 1)

"Llegar" = llegar a **la distancia propia** (con hándicap el puntaje es carambolas + ventaja; sin hándicap la ventaja
es 0). W = la blanca (`breakSide`), Y = la amarilla.

- **W llega en su entrada n:**
  - con contrasalida: `entradas(Y) = n`. Si Y también llega → empate (1 punto en grupos; desempate si la fase no
    admite empate). Si no llega → gana W;
  - sin contrasalida: `entradas(Y) = n − 1`, y Y no puede haber llegado.
- **Y llega en su entrada n:** `entradas(W) = n`, W no llegó, gana Y.
- **Nadie llega:** las dos entradas son iguales al límite; decide el puntaje (con la ventaja), como hoy. Puntajes
  iguales → empate o desempate obligatorio.
- **Mayor serie:** entre `ceil(carambolas / entradas propias)` y las carambolas; su entrada entre 1 y las entradas de
  ese jugador (obligatoria si la serie es mayor que 0; vacía si es 0).
- Estadísticas y tablas: solo carambolas reales y entradas propias, nunca la ventaja.
- `frontend/src/app/features/matches/result-rules.ts` se actualiza junto con el validador. El formulario sugiere las
  entradas de la amarilla según la blanca y si la fase tiene contrasalida.

### Tests de contrasalida + hándicap (A juega a 20, B a 15 → B empieza con +5)

1. B sale con la blanca y llega a 15 en la entrada 10; A, en contrasalida, llega a 20 en la entrada 10 → empate,
   1 punto cada uno; la tabla muestra 20 y 15 carambolas y promedios 2,000 y 1,500 (sin la ventaja).
2. Igual, pero A llega a 18 en contrasalida → gana B.
3. Eliminación (sin contrasalida): B llega a 15 en la entrada 10; A tiene 18 en 9 entradas → gana B; promedio de A =
   18/9 = 2,000. Cargar 10 entradas para A → error.
4. Nadie llega en 20 entradas: A 16, B 12 (+5 = 17) → gana B; la contrasalida no cambia nada.
5. Sin hándicap: la amarilla llega primero (entradas iguales); cargar a la amarilla una entrada menos sin contrasalida
   cuando la blanca no llegó → error.
6. Entrada de la mayor serie mayor que las entradas propias → error.

## 8. Las partes

| # | Parte | Contenido |
|---|---|---|
| 1 | Resultados: blanca, contrasalida y entradas por jugador | Migración A, `equalizingInning` (editor de formato), nuevo `evaluateResult`, DTO, stats SQL y TS, formulario + `result-rules.ts`, tests de contrasalida y hándicap, seeds |
| 2 | Tablas: serie y su entrada | Columnas como en el PDF: Serie, Ent. serie, Car., Ent., Prom. particular, Prom. general, Pts, Puesto; perfil y ranking |
| 3 | Ronda de ajuste | `entrants: 'AUTO'`, `adjustmentRound()`, nombre de la ronda, "Generar cuadro", observación, **test del PDF** |
| 4 | Turnos | Migración B (turnos), "Horarios de grupos" (SUPER_ADMIN), turno en la inscripción, sorteo por turno, numeración global (§5), mesa por grupo, secciones por turno en las vistas |
| A | Arreglos rápidos | Ver §11 |
| B | Categorías y hándicap | Ver §12 |
| C | Inscripciones flexibles (reemplaza la parte 5 "Check-in") | Ver §13 |
| D | Navegación de gestión | Ver §14 |
| E | Diseño: inicio y celular | Ver §15 |
| 6 | Datos de prueba del Nacional (opcional) | Datos de prueba con 201 jugadores en 4 turnos, para probar escala y vistas en celular |

## 9. Test del caso del PDF (parte 3)

Lo marcado `NUEVO` no existe todavía. El núcleo (41 grupos = 37 de 5 + 4 de 4; 123 clasificados ordenados por nivel
sin empates con la semilla 2; directos = siembras 1–5; 59 partidas cuyas siembras suman siempre 129) se ejecutó contra
el motor actual (un solo sorteo, `entrants: 123` fijo) y pasa. Con 4 turnos la composición de los grupos cambia: puede
hacer falta otra semilla para que siga sin empates.

```ts
// backend/src/tournaments/engine/nacional-bandas.spec.ts
/**
 * Caso real: Nacional de Bandas 2026 (PDF "Resultados fase de grupos").
 * 201 jugadores en 4 turnos (50, 50, 50, 51) → 41 grupos (37 de 5 y 4 de 4) → 3 por grupo = 123
 * → ronda de ajuste: 5 directos a ronda de 64 y 118 juegan 59 partidas.
 */
import { describe, expect, it } from 'vitest';
import { adjustmentRound } from './bracket.js'; // NUEVO
import { buildKnockoutPlan, buildPhaseShells, buildShiftGroups } from './build-fixture.js'; // NUEVO
import type { TournamentConfig } from './config.types.js';
import { type Rng, seededRng } from './random.js';
import { appendPhasePlan, entrants, planToState, sync, tick } from './state-testing.js'; // appendPhasePlan: NUEVO
import { observationFor } from './standings.js'; // NUEVO
import type { StateMatch } from './tournament-state.js';

const config: TournamentConfig = {
  version: 1,
  rules: {
    distance: 20, inningsLimit: 20, allowDraws: true, points: { win: 2, draw: 1, loss: 0 },
    tiebreakers: ['POINTS', 'GENERAL_AVERAGE', 'HIGH_RUN'], handicap: false, equalizingInning: true,
  },
  phases: [
    { type: 'GRUPOS', name: 'Fase de grupos', groups: { mode: 'PLAYERS_PER_GROUP', value: 5 }, legs: 1, qualifiersPerGroup: 3, bestRanked: null },
    { type: 'ELIMINACION', name: 'Eliminación', entrants: 'AUTO', pairing: 'RANKED', thirdPlaceMatch: false, overrides: { equalizingInning: false } },
  ],
};

/** Resultado válido y variado (semilla fija = sin empates). Gana el de menor id; A sale con la blanca. */
function playGroupMatch(m: StateMatch, rng: Rng) {
  const int = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
  const reached = rng() < 0.5;
  const winnerCaroms = reached ? 20 : int(4, 19);
  const innings = reached ? int(8, 20) : 20; // con contrasalida la amarilla completa la entrada: iguales
  const loserCaroms = int(0, winnerCaroms - 1);
  const aWins = m.playerAId! < m.playerBId!;
  const [ca, cb] = aWins ? [winnerCaroms, loserCaroms] : [loserCaroms, winnerCaroms];
  const hr = (c: number) => Math.max(Math.ceil(c / innings), int(0, Math.min(c, 9)));
  const [hrA, hrB] = [hr(ca), hr(cb)];
  const at = tick();
  Object.assign(m, {
    status: 'FINALIZADA', outcome: 'NORMAL', isAutomatic: false, startedAt: at, playedAt: at,
    winnerId: aWins ? m.playerAId : m.playerBId, breakSide: 'A',
    caromsA: ca, caromsB: cb, inningsA: innings, inningsB: innings,
    highRunA: hrA, highRunB: hrB,
    highRunInningA: hrA > 0 ? 1 + (m.id % innings) : null,
    highRunInningB: hrB > 0 ? 1 + ((m.id + 3) % innings) : null,
  });
}

describe('Nacional de Bandas 2026: 41 grupos → 123 clasificados → ronda de ajuste', () => {
  it('la ronda de ajuste es el cuadro con byes de siempre', () => {
    expect(adjustmentRound(123)).toEqual({ bracketSize: 128, direct: 5, adjustmentPlayers: 118, adjustmentMatches: 59, nextRound: 64 });
    expect(adjustmentRound(60)).toEqual({ bracketSize: 64, direct: 4, adjustmentPlayers: 56, adjustmentMatches: 28, nextRound: 32 });
    expect(adjustmentRound(122)).toMatchObject({ direct: 6, adjustmentPlayers: 116 });
    expect(adjustmentRound(64)).toMatchObject({ direct: 64, adjustmentPlayers: 0 }); // sin ajuste
  });

  it('reproduce el reparto del PDF', () => {
    const players = entrants(201).map((e) => ({ ...e, seed: null }));
    const turnos = [players.slice(0, 50), players.slice(50, 100), players.slice(100, 150), players.slice(150)];

    // Grupos sorteados DENTRO de cada turno, con numeración global en orden cronológico
    const plan = buildPhaseShells(config);
    let firstNumber = 1;
    turnos.forEach((members, i) => {
      const { groups, matches } = buildShiftGroups(config, 0, { shiftKey: `T${i + 1}`, firstNumber, entrants: members }, seededRng(i + 1));
      firstNumber += groups.length;
      plan.phases[0].groups.push(...groups);
      plan.phases[0].matches.push(...matches);
    });
    const sizes = plan.phases[0].groups.map((g) => g.members.length);
    expect(sizes).toHaveLength(41);
    expect(sizes.filter((s) => s === 5)).toHaveLength(37);
    expect(sizes.filter((s) => s === 4)).toHaveLength(4);
    expect(plan.phases[0].groups.map((g) => g.name)).toEqual(Array.from({ length: 41 }, (_, i) => `Grupo ${i + 1}`));

    const state = planToState(plan);
    const rng = seededRng(2);
    for (const m of state.matches) playGroupMatch(m, rng);
    const { computed } = sync(state);
    expect(computed.unresolvedTies).toEqual([]);

    // 123 clasificados: todos los 1º, luego los 2º, luego los 3º
    const q = computed.qualification.get(1)!;
    const seeds = q.ranking.map((r) => r.playerId!);
    expect(seeds).toHaveLength(123);
    expect(new Set(seeds).size).toBe(123);
    expect(q.ranking.map((r) => r.level)).toEqual([...Array(41).fill(1), ...Array(41).fill(2), ...Array(41).fill(3)]);

    // El cuadro se genera con los que clasificaron
    appendPhasePlan(state, buildKnockoutPlan(config, 1, seeds.length));
    sync(state);
    const ko = state.matches.filter((m) => m.phaseId === 2);
    const ajuste = ko.filter((m) => m.round === 1);
    const r64 = ko.filter((m) => m.round === 2);
    expect(ajuste).toHaveLength(59);
    expect(ajuste.every((m) => m.roundName === 'Ronda de ajuste')).toBe(true);
    expect(r64[0].roundName).toBe('Ronda de 64');

    // Directos = los 5 mejores del orden global; ajuste = mejor contra peor (6‑123 … 64‑65)
    const seedOf = (id: number | null) => seeds.indexOf(id!) + 1;
    const direct = r64.flatMap((m) => [m.playerAId, m.playerBId]).filter((x) => x !== null).map(seedOf);
    expect(direct.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    const pairs = ajuste.map((m) => [seedOf(m.playerAId), seedOf(m.playerBId)].sort((a, b) => a - b));
    expect(pairs.every(([a, b]) => a + b === 129)).toBe(true);
    expect(pairs.flat()).toHaveLength(118);

    // Columna OBSERVACIÓN como en el PDF
    const adj = adjustmentRound(123);
    const labels = players.map((p) => observationFor(p.playerId, q, adj, { groupPhaseComplete: true }));
    expect(labels.filter((l) => l === 'Directo a ronda de 64')).toHaveLength(5);
    expect(labels.filter((l) => l === 'Ronda de ajuste')).toHaveLength(118);
    expect(labels.filter((l) => l === 'Eliminado')).toHaveLength(78);
  });
});
```

## 10. Notas del PDF (referencia)

- Las columnas SERIE y ENT. SERIE parecen invertidas en el PDF; para el sistema no importa (decisión 11).
- WILLIAM CASTELLANOS figura con 90 entradas en 4 partidas con límite de 20 (máximo 80): imposible; validando partida
  por partida no se puede cargar.
- Puntajes impares (7, 5, 3, 1): hay empates de 1 punto, es decir, contrasalidas igualadas.
- PROMEDIO INDIVIDUAL = mejor promedio de una sola partida (se agrega a las tablas en la parte 2).
- 201 jugadores, 5 por grupo → `groupLayout` da exactamente 37 grupos de 5 y 4 de 4.

---

## Regla general: inscripciones

**Los jugadores NUNCA se inscriben solos a un torneo.** Solo un ADMIN o SUPER_ADMIN inscribe, porque el jugador
primero tiene que pagar. No puede existir ningún endpoint ni pantalla que permita a un PLAYER inscribirse.

## 11. Bloque A – Arreglos rápidos

1. **Sin columna "Dif."** en ninguna tabla (no se usa en ningún torneo). `CAROM_DIFFERENCE` sale de los desempates
   por defecto de las plantillas (sigue existiendo como criterio que se puede elegir).
2. **Tabla general ordenada por clasificación:** primero todos los clasificados en su orden de clasificación
   (#1, #2, #3…), después los eliminados (por posición en el grupo y luego por los criterios del formato), y al final
   los retirados. La franja verde de clasificados queda continua, sin huecos.
3. **Clasificado sin haber jugado:** si un clasificado no tiene ninguna partida con carambolas y entradas (todas sus
   victorias son por W.O. o retiro), queda como el **último de los clasificados**, sin importar su posición en el
   grupo ni sus puntos. Si hay varios, entre ellos se ordenan por posición en el grupo y luego por los criterios. En
   el corte de los mejores N-ésimos también va detrás de los que sí jugaron.
4. **Crear torneos sin inscritos:** el asistente no exige inscritos ni una cantidad de jugadores. Las validaciones
   que dependen del número de jugadores son advertencias al crear y solo bloquean al generar el fixture o sortear.

Tests para cada punto.

## 12. Bloque B – Categorías y hándicap

- Categorías de jugador, de menor a mayor: **Especial, Tercera, Segunda, Segunda Ascenso, Primera, Élite**. El
  jugador tiene su categoría en su ficha (editable por ADMIN).
- Distancias por defecto: Especial 18, Tercera 20, Segunda 22, Segunda Ascenso 24, Primera 26, Élite 28 (+2 por
  categoría). En un torneo con hándicap, el SUPER_ADMIN puede ajustar la tabla de distancias de ese torneo.
- Al inscribir a un jugador en un torneo con hándicap, el ADMIN indica (o confirma) su categoría y la distancia se
  asigna sola según la categoría. Se guarda la categoría con la que se inscribió.
- Los horarios NO dependen de la categoría: todos juegan contra todos sin importar su categoría.
- La regla del hándicap del CLAUDE.md se mantiene (ventaja inicial; nunca cuenta en tablas ni estadísticas).

## 13. Bloque C – Inscripciones flexibles (reemplaza la parte 5)

- **Check-in por horario** y W.O. automático a los rivales de quien no se presenta (lo ya planeado en §6: Presente /
  Ausente, contador, "marcar el resto como ausentes", cerrar check-in, compactar, posición "No se presentó").
- **Llegada tarde:** un jugador que llega sin estar previsto puede ser inscrito por el ADMIN en un horario ya
  sorteado y:
  - (a) **reemplazar a un AUSENTE** en su grupo, jugando sus partidas (se anulan los W.O. automáticos de ese ausente
    que aún no se jugaron), o
  - (b) **volver a sortear** el horario si ninguna partida empezó.
- **Grupo casi vacío por ausencias** (un solo jugador o casi): poder pasar a ese jugador a un grupo de otro horario
  (más tarde o de otro día), o meter llegadas tarde en su grupo, para que nadie pase sin jugar.
- **Mover un jugador a otro horario después del sorteo**, mientras no haya jugado ninguna partida normal.
- Todo con **confirmación** (mostrando qué partidas cambian) y con **auditoría**.
- **Control de pagos de inscripción:**
  - cada torneo tiene un **valor de inscripción** (lo define el SUPER_ADMIN; puede ser 0);
  - cada inscripción registra: estado de pago (**Pagado / Pendiente**), monto pagado, método (efectivo,
    transferencia, Nequi, Daviplata, otro), fecha y quién lo registró. Por defecto queda "Pagado" con el valor del
    torneo (normalmente se inscribe después de pagar); "Pendiente" sirve para reservar cupo;
  - en inscripciones: filtro por estado de pago y un resumen **"Recaudado: $X · Pendientes: N ($Y)"**;
  - al hacer check-in, avisar si el jugador tiene el pago pendiente;
  - los pagos son **privados**: solo ADMIN y SUPER_ADMIN los ven, nunca en lo público ni en el perfil del jugador;
  - montos en pesos colombianos con formato **$50.000**.

### Decisiones del bloque C (aprobadas por el dueño el 2026-11-20)

1. **Check-in también sin turnos:** Presente / Ausente con W.O. automático y reemplazo de ausentes; sin sorteo ni
   cambio de turno.
2. **Sortear antes de cerrar el check-in:** entran los presentes y los "sin confirmar" (con aviso "hay N sin
   confirmar"); los ausentes nunca. Si después un "sin confirmar" no llega, se marca ausente y queda el W.O.
3. **Ausente que llega después del sorteo:** se puede volver a marcar Presente (con confirmación) y recupera sus
   partidas que todavía no se jugaron (los W.O. automáticos vuelven a quedar pendientes).
4. **Agregar como extra a un grupo:** solo hasta el tamaño de grupo del formato; si el grupo está lleno, hay que
   reemplazar a un ausente.
5. **Mover a otro horario con rivales PRESENTES en el grupo de origen (cambiada por el dueño):** sus partidas
   pendientes contra ellos **no se borran**: pasan a **W.O. automático a favor de esos rivales** (para que no queden en
   desventaja de puntos frente a otros grupos, porque la clasificación compara puntos totales).
   - Esos W.O. **no** cuentan como derrotas ni partidas jugadas en el historial ni en las estadísticas del jugador
     movido (él no faltó, lo movieron).
   - En la tabla de su grupo de origen aparece como **"Movido a [horario]"** y no clasifica desde ese grupo.
   - La vista previa lo dice claro: "Estas N partidas pasan a W.O. a favor de los rivales".
6. **Pagos:** método por defecto Efectivo; un abono deja la inscripción "Pendiente" mostrando "Debe $X"; las
   devoluciones quedan fuera de este bloque; el pago pendiente en el check-in solo avisa, no bloquea.
7. **Vista pública:** el ausente aparece con "No se presentó"; si lo reemplazaron, sale del grupo.

**Partes:** C1 check-in y W.O. por ausencia (con la migración completa del bloque, pagos y movimientos incluidos) →
C2 llegadas tarde y movimientos → C3 pagos. Un commit por parte.

## 14. Bloque D – Navegación de gestión

La gestión del torneo desde el super admin es tediosa (hay que saltar entre panel, inscripciones, partidas,
gestión…). Proponer un rediseño: **una vista por torneo con todo en un solo lugar** (resumen, horarios,
inscripciones, check-in, grupos, partidas, cuadro, estado), cómoda también en celular. **Primero propuesta, luego
código.**

## 15. Bloque E – Diseño

Rediseñar la **página de inicio** y la **experiencia en celular** para que se vea mucho más moderna y profesional. La
página de inicio usa datos **reales** (torneos en curso y próximos, números reales), no "datos de ejemplo".
**Primero propuesta visual, luego código.**
