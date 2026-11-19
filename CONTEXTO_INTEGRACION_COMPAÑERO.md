# CONTEXTO DE INTEGRACIÓN Y GUÍA TÉCNICA DEL PROYECTO
**Documento para el Agente de IA / Desarrollador Integrador**
*Rama: `main` · Commit base: `703f2c9` · Fecha de actualización: Noviembre 2026*

---

## 1. Resumen Ejecutivo de Cambios Integrados

Este repositorio contiene la plataforma integral de torneos para **Billar Tres Bandas (TorneoApp / Proyecto Billar)**, compuesta por un backend en **NestJS + Prisma (PostgreSQL)** y un frontend en **Angular 22 (Zoneless, Signal-based, Standalone)**.

En las iteraciones más recientes se diseñaron, refinaron e integraron los siguientes módulos centrales:

1. **Tabla General de Clasificación Unificada (Ranking Global de Fase de Grupos):**
   - Se superó la limitación de visualizar posiciones únicamente por grupos aislados. Ahora el motor calcula y expone una **Tabla General Unificada** que ordena a todos los participantes del torneo del puesto #1 al #N.
   - Aplica estrictamente la jerarquía oficial federativa de desempate en billar a 3 bandas:
     $$\text{Puntos (Pts)} \longrightarrow \text{Promedio General } \left(\frac{\text{CF}}{\text{Ent}}\right) \longrightarrow \text{Serie Mayor (MS)} \longrightarrow \text{Diferencia de Carambolas } (\text{CF} - \text{CC})$$
   - El ordenamiento de clasificados elimina sesgos artificiales de grupos (ej.: un 2º de grupo con 2 pts y 1.450 de promedio supera legítimamente en siembra a un 1º de grupo con 2 pts y 0.560 de promedio si tienen los mismos puntos).

2. **Automatización de Cruces y Cuadros de Fase Final por Siembra (Seeding Tradicional):**
   - Asignación matemática de cruces en fases de eliminación directa (`RANKED`): el Sembrado #1 se enfrenta contra el Último clasificado (#N, ej. #8, #16 o #32), el #2 contra el Penúltimo, colocándolos en mitades opuestas del cuadro para que solo puedan medirse en la gran final.
   - **Bloqueo preventivo de integridad:** Mientras la fase de grupos no haya culminado todas sus partidas al 100%, las partidas de eliminación permanecen bloqueadas como *“pendientes por definir”* (`Clasificado #1 vs Clasificado #N`), impidiendo registrar resultados o jugar partidas antes de que las posiciones estén selladas.
   - Indicador visual explícito `#rank` en cada tarjeta de partida para corroborar visualmente la siembra.

3. **Carga y Registro de Planillas con Foto de Partida:**
   - Carga de planillas físicas / actas arbitrales adjuntas directamente a cada partida mediante foto (`/api/admin/matches/:id/sheet-photo`), procesadas y redimensionadas a WebP (máx. 1920×1920) preservando nitidez y eliminando metadatos EXIF sensibles.
   - Nueva interfaz móvil y de escritorio en la carga de resultados (`ResultPage` / `matches-page`) con cálculo en vivo de promedio por jugador, validación de distancias, entradas, serie mayor y desempates.

4. **Sedes Múltiples y Portada Oficial del Torneo:**
   - Soporte para que los torneos tengan foto de portada / afiche publicitario optimizado en WebP hasta 1400×800 px (`/api/admin/tournaments/:id/cover`).
   - Soporte para torneos distribuidos en múltiples sedes / clubes con conteo dinámico de mesas disponibles por sede.

5. **Panel de Control y Dashboard Administrativo:**
   - Vistas renovadas para super-administradores y administradores de torneo: monitoreo de avance, filtros rápidos por fase, estado, grupo y mesa, y resolución asistida de empates manuales cuando se requiere sorteo o partida extra.

---

## 2. Arquitectura y Archivos Tocados / Creados

### 2.1. Backend (`backend/`)

El backend sigue arquitectura modular NestJS con controladores delgados, servicios de aplicación y un **motor de torneos puro en memoria** (`engine/`), completamente desacoplado de la base de datos para garantizar pruebas unitarias rápidas y deterministicas.

```
backend/
├── prisma/
│   ├── schema.prisma                      <- Campos para foto de planilla y portada de torneo
│   └── migrations/
│       ├── 20261118004247_match_sheet_photo/
│       └── 20261118010926_tournament_venues_and_cover/
└── src/
    ├── common/errors/error-codes.ts       <- Códigos de error estándar (INVALID_IMAGE, etc.)
    ├── storage/
    │   └── image.service.ts              <- Sharp: procesamiento de avatars, planillas y portadas
    ├── matches/
    │   ├── dto/match.dto.ts               <- DTOs para registro de resultados, W.O. y programación
    │   ├── match-operations.ts            <- Mapeo de resultados y sincronización con el motor
    │   ├── matches.controller.ts          <- Rutas de carga de resultados, estados y fotos de acta
    │   └── matches.service.ts             <- Transacciones Prisma y persistencia de resultados
    └── tournaments/
        ├── admin-tournaments.controller.ts<- Endpoints privados de administración y upload de portada
        ├── tournaments.controller.ts      <- Endpoints públicos y operaciones de fixture
        ├── tournaments.service.ts         <- Orquestación de torneos y permisos
        ├── tournament-views.ts            <- Serialización Prisma -> DTO con `overallStandings`
        └── engine/
            ├── standings.ts               <- CÁLCULO PURO: computeOverallStandings, rankItems, desempates
            └── results.spec.ts            <- Batería exhaustiva de 45 tests del motor
```

#### Piezas Clave del Backend:
- `backend/src/tournaments/engine/standings.ts`:
  - `computeOverallStandings(input)`: Recorre los grupos del torneo, recopila todos los `StandingRow`, ejecuta `rankItems` con criterios `['POINTS', 'GENERAL_AVERAGE', 'HIGH_RUN', 'CAROM_DIFFERENCE']`, asigna la posición global (1 a $N$), cruza con `input.qualification` para marcar clasificados confirmados o provisionales, e inyecta la siembra (`seed`).
  - `computePhaseQualification(input)`: Determina quiénes avanzan según las reglas de la fase (cupos directos por grupo + mejores terceros por promedio si aplica).
- `backend/src/tournaments/tournament-views.ts`:
  - `toTournamentDetail(...)`: Función que transforma las entidades de base de datos en la respuesta API consumida por el cliente. Ahora genera la clave `overallStandings` en fases de grupos.
- `backend/src/storage/image.service.ts`:
  - Valida tipo MIME real en buffer con `sharp`, orienta automáticamente según EXIF, remueve metadatos privados y convierte a formato WebP optimizado con límites de resolución (`COVER_MAX_WIDTH = 1400`, `SHEET_MAX_SIZE = 1920`).

---

### 2.2. Frontend (`frontend/`)

El frontend está construido sobre **Angular 22** usando **Componentes Standalone**, **Signals** (`signal`, `computed`, `linkedSignal`) y el nuevo primitivo `httpResource` para reactividad zoneless.

```
frontend/src/app/
├── core/
│   ├── api/api.types.ts                  <- Tipado unificado: OverallStandingRow, TournamentPhase, etc.
│   └── interceptors/auth.interceptor.ts  <- Adjunta Authorization Bearer a llamadas a la API
└── features/
    ├── admin/
    │   ├── dashboard/                     <- Dashboard administrativo del torneo
    │   └── matches/
    │       ├── matches-page.ts/.html      <- Lista de partidas con filtro, alerta de fase bloqueada
    │       └── result-page.ts/.html       <- Formulario de carga de resultado en vivo con foto de planilla
    ├── tournaments/
    │   ├── tournaments-api.ts             <- Métodos HTTP de torneos (incluye uploadCover, deleteCover)
    │   └── ui/
    │       ├── phase-view.ts              <- Pestaña de fase con switch [Por grupos] / [Tabla general]
    │       ├── overall-standings-card.ts  <- Tabla general completa con métricas detalladas
    │       ├── match-card.ts              <- Tarjeta de partida con badges #seed de siembra
    │       └── bracket.ts                 <- Vista de cuadro eliminatorio responsivo (desktop/móvil)
    └── super-admin/tournaments/
        ├── tournament-wizard.ts/.html     <- Asistente de creación de torneo (portada, sedes)
        └── tournament-manage.ts/.html     <- Edición de torneo, carga de portada y ciclo de vida
```

#### Piezas Clave del Frontend:
- `frontend/src/app/core/api/api.types.ts`:
  - Define `OverallStandingRow` (extiende `StandingRow` agregando `groupId`, `groupName`, `groupPosition`, `seed`, `qualification`, `qualificationConfirmed`).
  - `TournamentPhase` incluye `overallStandings?: OverallStandingRow[]`.
- `frontend/src/app/features/tournaments/ui/overall-standings-card.ts`:
  - Renderiza la tabla completa con columnas: `#`, `Jugador`, `Grupo`, `Pts`, `PJ`, `PG`, `PE`, `PP`, `CF`, `CC`, `Ent`, `Prom`, `MS`.
  - Resalta con línea verde sólida a los clasificados confirmados (`q-ok`) y con borde punteado a los provisionales (`q-maybe`).
- `frontend/src/app/features/tournaments/ui/phase-view.ts`:
  - Alternador segmentado: permite al usuario alternar entre la vista de tarjetas de grupo y la tabla general de posiciones global.
- `frontend/src/app/features/admin/matches/matches-page.ts`:
  - Computa `groupPhaseProgress` e `isElimBlocked(m)`: bloquea partidas de eliminación directa provenientes de clasificados (`sourceType === 'QUALIFIER'`) hasta que todas las partidas de la fase previa de grupos estén finalizadas.

---

## 3. Contratos de Datos, Endpoints y Reglas de Negocio

### 3.1. Reglas de Negocio Oficiales (Billar 3 Bandas)

1. **Puntajes y Partidas:**
   - Victoria: 2 puntos (o configurable).
   - Empate (si está habilitado): 1 punto c/u (con entrada de contrasalida / igualación).
   - Derrota: 0 puntos.
2. **Promedio General:**
   $$\text{Promedio} = \frac{\sum \text{Carambolas}}{\sum \text{Entradas}} \quad (\text{redondeado a 3 decimales})$$
   *Nota técnica:* Las partidas ganadas por W.O. suman puntos de tabla pero **no** suman carambolas ni entradas para el promedio ni mayor serie.
3. **Jerarquía Global de Clasificación:**
   $$\text{POINTS} \longrightarrow \text{GENERAL\_AVERAGE} \longrightarrow \text{HIGH\_RUN} \longrightarrow \text{CAROM\_DIFFERENCE}$$
   Si dos jugadores empatan en todos los criterios y la posición define clasificación o siembra, se marca `tieUnresolved = true` requiriendo intervención del administrador mediante `/api/admin/tournaments/:id/tiebreaks` (sorteo o partida extra).
4. **Siembra Clásica de Eliminación Directa:**
   Para un cuadro de $K$ clasificados (ej. $K = 8$ o $K = 32$):
   - Partida 1: Siembra 1 vs Siembra $K$
   - Partida 2: Siembra $\frac{K}{2}$ vs Siembra $\left(\frac{K}{2} + 1\right)$
   - ...
   - El sembrado 1 y el sembrado 2 quedan en ramas opuestas del árbol.

---

### 3.2. Endpoints Principales y Flujo de Datos

| Método | Endpoint | Rol Mínimo | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/tournaments` | Público | Lista de torneos públicos (activos, programados, finalizados). |
| `GET` | `/api/tournaments/:id` | Público | Detalle completo de fases, grupos, `overallStandings`, partidas y rondas. |
| `GET` | `/api/admin/tournaments/:id` | `ADMIN` / `SUPER_ADMIN` | Detalle operativo: permisos (`allowedActions`), estados y conteo de partidas. |
| `POST` | `/api/admin/tournaments/:id/cover` | `ADMIN` | Subida multipart de foto de portada / afiche (`photo`). |
| `DELETE` | `/api/admin/tournaments/:id/cover` | `ADMIN` | Eliminación de foto de portada. |
| `POST` | `/api/tournaments/:id/fixture` | `ADMIN` | Generación automática o regeneración de grupos y partidas. |
| `PUT` | `/api/admin/matches/:id/result` | `ADMIN` | Carga o corrección de resultado (`caromsA`, `caromsB`, `innings`, `highRunA`, `highRunB`). |
| `POST` | `/api/admin/matches/:id/sheet-photo`| `ADMIN` | Adjunta foto física de la planilla arbitral a la partida. |
| `PATCH`| `/api/admin/matches/:id/status` | `ADMIN` | Cambia estado de partida (`PENDIENTE` $\leftrightarrow$ `EN_JUEGO`). |
| `POST` | `/api/admin/tournaments/:id/tiebreaks`| `ADMIN`| Fija orden manual para resolver empates estrictos. |

---

## 4. Estado Actual, Pendientes y Puntos de Cuidado

### 4.1. Estado de Calidad y Pruebas
- **Backend:** 182 / 182 tests unitarios pasando al 100% (`npm --prefix backend test`).
- **Frontend:** 96 / 96 tests unitarios pasando al 100% (`npm --prefix frontend test`).
- **Builds:** Compilación limpia en TypeScript estricto tanto en frontend como en backend.

### 4.2. Puntos de Cuidado Críticos (¡NO ROMPER!)

1. **Imports ESM en Backend:**
   - El backend compila como NodeNext (ESM). **Todos los imports relativos en TypeScript deben llevar extensión explícita `.js`** (ej.: `import { foo } from './bar.js';`). Omitir la extensión romperá el build del backend en tiempo de ejecución.
2. **Motor de Torneos Funcional y Puro (`engine/`):**
   - La carpeta `backend/src/tournaments/engine/` **no debe importar Prisma ni NestJS**. Debe permanecer como código TypeScript puro sin efectos secundarios. Todos los estados se recalculan al vuelo a partir de los resultados de las partidas.
3. **Relación `TournamentPlayer` en Vistas:**
   - En las consultas que incluyen grupos y jugadores, `gp.tournamentPlayer` contiene `player: { id, name, city, photoKey }`. La propiedad directa es `gp.tournamentPlayer.player.id` (evitar usar `gp.tournamentPlayer.playerId` inexistente en el selector).
4. **Angular Zoneless con Signals:**
   - En el frontend no se utiliza `Zone.js` ni `ChangeDetectorRef.markForCheck()`. Se emplean `signal`, `computed`, `linkedSignal` y `httpResource`. Al mutar estado reactivo se deben actualizar las señales correspondientes o invocar `.reload()` en el `httpResource`.

---

## 5. Instrucción Inicial para el Agente del Compañero

> **¡Bienvenido a TorneoApp!**
> 
> Si eres el agente de IA o desarrollador que toma el relevo en este repositorio, sigue estos pasos para comenzar sin contratiempos:

### Paso 1: Verificación del Entorno
Ejecuta las baterías de pruebas existentes para comprobar que el entorno local esté saludable:
```bash
# Probar motor y servicios del backend (deben pasar 182 tests)
npm --prefix backend test

# Probar componentes y servicios del frontend (deben pasar 96 tests)
npm --prefix frontend test -- --watch=false
```

### Paso 2: Archivos que debes revisar primero
1. **Lógica de torneos y desempates:** [backend/src/tournaments/engine/standings.ts](file:///c:/Users/ASUS/OneDrive/Desktop/TorneoApp/proyectoBillar/backend/src/tournaments/engine/standings.ts)
2. **Serializador público de datos:** [backend/src/tournaments/tournament-views.ts](file:///c:/Users/ASUS/OneDrive/Desktop/TorneoApp/proyectoBillar/backend/src/tournaments/tournament-views.ts)
3. **Tipos e interfaces del cliente:** [frontend/src/app/core/api/api.types.ts](file:///c:/Users/ASUS/OneDrive/Desktop/TorneoApp/proyectoBillar/frontend/src/app/core/api/api.types.ts)
4. **Visualización de fases y tabla general:** [frontend/src/app/features/tournaments/ui/phase-view.ts](file:///c:/Users/ASUS/OneDrive/Desktop/TorneoApp/proyectoBillar/frontend/src/app/features/tournaments/ui/phase-view.ts) y [overall-standings-card.ts](file:///c:/Users/ASUS/OneDrive/Desktop/TorneoApp/proyectoBillar/frontend/src/app/features/tournaments/ui/overall-standings-card.ts)

### Paso 3: Próximas Funcionalidades Sugeridas en el Roadmap
Si vas a continuar implementando nuevas características, revisa el archivo [informe-mejoras-y-roadmap.md](file:///c:/Users/ASUS/.gemini/antigravity/brain/29f12aa3-c0d5-4b1b-87d5-f07bc52f4b06/informe-mejoras-y-roadmap.md). Las tareas prioritarias son:
- **Marcador táctil de mesa en pantalla completa con Shot Clock de 40 segundos.**
- **WebSockets / SSE para transmisión de carambolas en vivo.**
- **Overlays para OBS Studio orientados a transmisiones en streaming.**

