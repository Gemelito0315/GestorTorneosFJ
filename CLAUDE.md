# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Web app to manage three-cushion billiards (tres bandas) tournaments of any format. Monorepo, no workspace tooling: `backend/` and `frontend/` are independent npm projects with their own `node_modules` and lockfiles. A single `.env` at the repo root feeds Docker Compose, Prisma and NestJS (`.env.example` is the committed template).

**Team rules (also in `CONTRIBUTING.md`):**
- Never commit `frontend/src/environments/environment.development.ts` with your own ports or IPs. It must point to `http://localhost:3000/api`, the port in `.env.example`. If you need another port, change your own `.env`.
- The production build (`npm run build` in `backend/` **and** in `frontend/`) must pass before every commit, with no style-budget errors. `ng test` does not check budgets, only the build does.
- **The owner works alone, directly on `main`: no branches and no Pull Requests.** Commit on `main` when a part is finished and verified, but **never push until the owner says so** ("listo, sube"). Do not start the next part of the plan until the owner asks for it.

**Todas las respuestas y explicaciones al usuario deben ser en español.**

The project owner supervises in Spanish: explain steps and write docs/README/commit messages in Spanish, but keep code identifiers (models, fields, classes) in English. Enum *values* follow the domain in Spanish (`BORRADOR`, `EN_CURSO`, `PENDIENTE`, …).

Roles:
- `SUPER_ADMIN` creates tournaments (and their format) and creates admins.
- `ADMIN` registers players and enters match results.
- `PLAYER` accounts are created by an admin with a temporary password (`mustChangePassword = true`) and can view their own performance.
- Anonymous visitors can browse tournaments, search players by name/city, and view stats and history.

**General rule (decided by the owner): players NEVER enroll themselves in a tournament.** Only an ADMIN or SUPER_ADMIN enrolls, because the player has to pay first. No endpoint or screen may let a `PLAYER` enroll: the enrollment endpoints (`POST/PATCH/DELETE /tournaments/:id/players…`) carry `@Roles(Role.ADMIN)`, and `PLAYER` routes (`/me`) are read-only. `enrollment-roles.spec.ts` enforces both.

## Commands

Repo root (`package.json` only holds `concurrently` and orchestration scripts):
```bash
npm run dev                 # backend start:dev + frontend ng serve together (Ctrl+C stops both)
npm run install:all         # npm install in root, backend and frontend
npm run db:up               # docker compose up -d: PostgreSQL 16 (:5432) + pgAdmin (:5050)
docker compose down -v      # also deletes volumes billar_pgdata / billar_pgadmin
```
When you start a dev server for verification, stop it completely when you are done (`TaskStop` on the background task). Killing only the child node process lets `nest --watch` respawn it and leaves port 3000 busy (EADDRINUSE for the owner).

Backend (`cd backend`):
```bash
npm run start:dev           # http://localhost:3000/api, GET /api/health checks the DB, Swagger at /api/docs
npm run build               # nest build -> dist/
npm test                    # Vitest unit tests (*.spec.ts)
npx vitest run src/auth/auth.service.spec.ts   # single file; add -t "name" for a single test
npm run test:e2e            # needs docker compose up + db:seed; logs in with SUPER_ADMIN_* from .env. Runs with NODE_ENV=test, which disables the throttler, so the whole suite can run (twice in a row too)
npm run lint                # oxlint --type-aware (not ESLint)
npm run db:migrate -- --name <name>   # prisma migrate dev
npm run prisma:generate     # MUST run after migrate: Prisma 7 no longer auto-generates
npm run db:seed             # idempotent SUPER_ADMIN seed (never overwrites an existing password)
npm run db:seed:demo        # 6 demo players (3 with accounts, temp passwords printed once); refuses NODE_ENV=production
npm run db:seed:tournaments # 16 demo players + 2 demo tournaments (groups+KO EN_CURSO, 6-player KO PROGRAMADO); idempotent
npm run db:seed:results     # Copa Demo: all group results + quarters, semifinal P5 EN_JUEGO (same operations as the API); idempotent
npm run db:seed:demo-grande  # DEV ONLY: deletes its previous tournaments, creates (or REUSES, never deletes) 125 players with categories + 3 tournaments (A: 113 players / 3 shifts / adjustment round half played; B: handicap by category; C: PROGRAMADO, shifts to draw, first shift's check-in half done) and verifies them (~900 asserts, exit 1 on failure)
npm run db:verify:demo-grande  # only the verification part
npm run db:backfill-placements  # runs syncTournament on every tournament with a fixture to fill TournamentPlayer.placement; idempotent, safe in production
npm run db:deploy           # prisma migrate deploy
npm run db:studio
```

Frontend (`cd frontend`):
```bash
npm start                   # ng serve, http://localhost:4200
npm run build               # SSR build (outputMode: server)
npm run serve:ssr:frontend  # runs dist/frontend/server/server.mjs on :4000
npx ng test --watch=false   # Vitest + jsdom via @angular/build:unit-test
npx ng test --watch=false --include src/app/core/guards/auth.guards.spec.ts   # single spec
```
`ng test` loads `frontend/vitest-base.config.mts` (`runnerConfig` in `angular.json`): `testTimeout`/`hookTimeout` are 15 s because the first test of each file pays a cold start (first render in jsdom) that reaches 3–5 s when the whole suite runs in parallel, right at Vitest's default 5 s limit.

## Backend architecture

- **ESM only** (`"type": "module"`, `module: nodenext`): relative imports must end in `.js`, there is no `__dirname` (use `import.meta.dirname`), and tests use Vitest (`vi.fn()`, not `jest.fn()`). NestJS is v12; check https://docs.nestjs.com/llms.txt rather than relying on older Nest knowledge.
- **Prisma 7.10.1, pinned exactly.** The npm `latest` tag of `prisma` points to an 8.0 RC, so never upgrade with a bare `npm i prisma@latest`. Prisma 7 differs from earlier versions:
  - The DB URL lives in `prisma.config.ts`, not in the `datasource` block.
  - The client uses the `@prisma/adapter-pg` driver adapter.
  - `.env` is not auto-loaded. Both `prisma.config.ts` and `prisma/seed.ts` call dotenv with `['.env', '../.env']`, and `ConfigModule` in `app.module.ts` uses the same paths.
  - Seeding never runs automatically.
- **Generated client:** the `prisma-client` generator (ESM, `.js` extensions) writes to `src/generated/prisma/`. That folder is gitignored and recreated by the `postinstall` script. Import from `../generated/prisma/client.js`, never from `@prisma/client`.
- **Using the DB:** `PrismaModule` is `@Global`, so inject `PrismaService` (which extends `PrismaClient`) directly in any service.
- **App setup:** `src/app.setup.ts` `configureApp()` holds the global prefix `/api`, CORS, `ValidationPipe` (whitelist + forbidNonWhitelisted + transform), `trust proxy` and Swagger (`/api/docs`). It is shared by `main.ts` and the e2e tests, so app-level setup goes there, not in `main.ts`.
- **Config:** env vars are validated at startup in `src/config/env.validation.ts`. Inject config as `ConfigService<Env, true>` and read with `{ infer: true }`.

### Auth model (read before adding endpoints)

- **Everything is private by default.** Three `APP_GUARD`s in `app.module.ts` run in order: `ThrottlerGuard` → `JwtAuthGuard` → `RolesGuard`. Mark open routes with `@Public()` (e.g. the upcoming public GETs for tournaments/players/stats).
- **Roles:** `@Roles(Role.ADMIN)` also admits `SUPER_ADMIN` (the hierarchy lives in `roleSatisfies()` in `roles.guard.ts`). `PLAYER` inherits nothing. Without `@Roles`, any authenticated user passes.
- **Per-request checks:** `JwtAuthGuard` re-reads the user from the DB on every request. It rejects:
  - inactive users;
  - tokens whose `iat` (seconds) is older than `passwordChangedAt`;
  - users with `mustChangePassword` on any route not marked `@AllowPendingPasswordChange()`.

  Use `@CurrentUser()` to get the `AuthUser`.
- **Password changes:** any operation that changes a password must set `passwordChangedAt = new Date()`, which revokes old JWTs. Use `UsersService.issueTemporaryPassword()` for admin-issued temporary passwords. Never select `passwordHash` outside auth code; use the `*_SELECT` constants.
- **Throttling:** login and change-password are limited to 5/min/IP via `@Throttle`. The throttler store is in memory. Options come from `config/throttler.config.ts` `throttlerOptions()`: always on in development and production; **off only with `NODE_ENV=test`** (set by `vitest.config.e2e.ts`) unless `THROTTLE_IN_TEST=true`, which `test/throttle.e2e-spec.ts` uses to check the real 429. `THROTTLE_IN_TEST` does nothing outside tests.
- **Errors:** `AllExceptionsFilter` (an `APP_FILTER`) returns `{ statusCode, error, code, message, details?, path, timestamp }`.
  - Throw Nest HTTP exceptions with `{ code: ErrorCode.X, message: '<Spanish>' }`, using codes from `src/common/errors/error-codes.ts`.
  - Prisma errors P2002/P2025/P2003 are mapped to 409/404/409.
  - Validation messages in DTOs are written in Spanish.
- **DTOs** use `class-validator` plus explicit `@ApiProperty` decorators. The Swagger CLI plugin is not enabled.

- **Route params:** use `@IdParam()` (`common/pipes/id-param.ts`) instead of `ParseIntPipe`, so errors come back in Spanish.

### Players & files

- **Accent-insensitive search:** the backend maintains `Player.nameNormalized`/`cityNormalized`.
  - Whenever `name`/`city` are written (including scripts and seeds), set the normalized columns with `normalizeText()` from `common/utils/text.ts`.
  - Search is an AND of `contains` per word (`buildPlayerWhere`).
  - Cities are canonicalized to the existing spelling (`PlayersService.canonicalCity`).
- **Public vs admin data:** public endpoints must use `PUBLIC_PLAYER_SELECT` (id, name, city, photoKey) and never include `user`/email. Admin endpoints use `ADMIN_PLAYER_SELECT`. A unit test and an e2e test enforce this.
- **Files:** inject the abstract `StorageService` (`storage/`). DB columns store the **key** (`photoKey`), never a URL; build URLs with `storage.publicUrl(key)`. `LocalDiskStorage` writes to `UPLOADS_DIR`, served by `useStaticAssets` at `/uploads/` in `app.setup.ts`.
  - Upload pattern:
    1. `@ImageUpload()` from `storage/image-upload.decorator.ts` (multer `memoryStorage`, field `photo`, 5 MB, one file). Use `requireImage(file)` when the image is mandatory (400 `INVALID_IMAGE`).
    2. `ImageService.processAvatar()` / `processSheet()` / `processCover()`. All three share one path:
       - real-format check via sharp (JPEG/PNG/WEBP), 5 MB and 40 Mpx;
       - EXIF orientation applied and metadata stripped;
       - resized inside the profile size, never enlarged: avatar 800×800, match sheet 1920×1920, cover 1400×800;
       - converted to WEBP.
    3. `storage.save()`, then the DB write.
    4. Delete the new file if the DB write fails; delete the old file only after the DB write succeeds. The same applies when deleting the owner row, e.g. `TournamentsService.remove()` deletes the cover file **after** the tournament row.
- **Images and who sees them:**
  - **Tournament cover** (`Tournament.coverPhotoKey`): public, shown in the list and the detail. Upload and delete only through `POST`/`DELETE /admin/tournaments/:id/cover`, **SUPER_ADMIN only** (it is tournament data). There is a single endpoint.
  - **Match sheet photo** (`Match.sheetPhotoKey`): **private, decided by the owner**. Only the panel views carry it: `toTournamentDetail(storage, t, { includePrivate: true })` in `findAdmin` and the admin match detail. The public detail never includes `sheetPhotoUrl`.
    - Upload and delete through `POST`/`DELETE /admin/matches/:id/sheet-photo` (ADMIN+), only while results can be entered (policy `enterResults` = EN_CURSO).
    - Every change writes a `MatchResultLog` with action `FOTO`.
    - The file itself is served from `/uploads/` like every upload; the key is a random UUID that is only revealed in the panel.
- **Paginated responses** are `{ items, total, page, limit, totalPages }` (`Page<T>`), with `limit` ≤ 50.
- **Players with history** (enrollments or matches) cannot be deleted: the API returns 409 `PLAYER_HAS_HISTORY`, and the UI suggests deactivating the account instead.

### Tournaments (`src/tournaments/`)

- **`engine/` is pure TypeScript** (no Nest, no Prisma), so it is unit-testable and the seeds can reuse it:
  - `config.types.ts`: format types and `resolveRules`.
  - `config-validator.ts`: coherence checks + summary; `ALLOWED_NEXT_PHASE`.
  - `groups.ts`: layout, seed order, snake distribution.
  - `round-robin.ts`: circle method.
  - `bracket.ts`: seeded brackets with byes, `groupCrossLines`.
  - `build-fixture.ts`: config + entrants → `FixturePlan` with symbolic refs.
  - `tournament-policy.ts`: which action is allowed in which status, plus state transitions.
  - `templates.ts`.
- **Persistence:** `fixture-writer.ts` turns a plan into rows inside a transaction (Phase, Group, GroupPlayer, Match, MatchSlot). `TournamentsService` and `prisma/seed-tournaments.ts` both use it.
- **Validation layers:** `TournamentConfigDto` checks the **shape** (it uses a class-transformer discriminator on `phases[].type`). `validateTournamentConfig(config, playerCount?)` checks **coherence** and returns `{ valid, errors, warnings, summary }`. It runs on create/update without `playerCount`, and with it when generating the fixture.
  - **Tournaments can be created without enrollments** (decided by the owner). `validate-config` (format editor in the wizard and the manage page) uses `validateConfigForEditing(config, playerCount)`: only errors found without a player count block; errors that appear only with `playerCount` become warnings with `deferred: true` (shown in a yellow box "No impide guardar…"). Generating the fixture and drawing a shift still block.
- **Venues** (`Tournament.venues`, Json `[{ id, name, city?, address?, tableCount, tables? }]`):
  - `VenueDto` validates at most 20 venues, tables 1–99 and an `id` length limit. The service rejects repeated names (case-insensitive) or repeated ids, because matches store the venue **name** (`Match.venueName`).
  - `Tournament.venue` (free text) is kept as a summary; if it is empty, it gets the venue names.
  - When scheduling, the venue must be one of the tournament's venues and the table cannot exceed that venue's `tableCount`.
  - **"Table busy"** compares venue + table: table 1 of one venue is not table 1 of another. A match without a venue counts as the tournament's venue when there is only one.
- **Policy is the single source of truth:** every mutating service method calls `assertPolicy(action, status, playedMatches)`, and status changes go through `checkTransition`. `findAdmin` returns `allowedActions` so the UI shows only the buttons that are valid. Never hard-code status checks elsewhere.
- **Fixture model:**
  - A knockout is **one** phase with rounds (`Match.round`/`roundName`). With byes, round 1 is named **"Ronda de ajuste"** (`ADJUSTMENT_ROUND_NAME`, `bracketRoundNames()`); stored tournaments keep their old names until the fixture is regenerated.
  - Every match has two `MatchSlot`s describing where each side comes from; `Match.playerAId/B` holds the resolved player.
  - There are no bye matches: an entrant with a bye goes straight into the next round's slot.
  - Leagues are stored as a single group.
  - Changing the config or enrollments in BORRADOR deletes the fixture (`fixtureDiscarded: true` in the response).
- **Adjustment round / `entrants: 'AUTO'`** (part 3 of the plan):
  - `KnockoutPhase.entrants = 'AUTO'` (`AUTO_ENTRANTS`) = "los que clasifiquen"; only after `GRUPOS` with `RANKED` pairing (the validator rejects anything else). The summary uses the incoming qualifiers.
  - `adjustmentRound(Q)` in `bracket.ts`: bracket B = next power of 2, direct = B − Q, adjustment players = 2Q − B. It is just `buildSeededBracket` with byes.
  - `countQualifiers(eligiblePerGroup, q, bestRanked)` = Σ min(q, eligible) + best-ranked of the groups that have that position. `buildFixture` uses the group sizes; **"Generar cuadro"** (`TournamentsService.generateBracket`, `POST /admin/tournaments/:id/knockout`, ADMIN+) uses non-withdrawn members (`autoBracketInfo()` in `tournament-views.ts`, shared by `findAdmin` and the service). It rebuilds only the knockout with `buildKnockoutPlan()` + `replacePhaseMatches()` + `syncTournament()`, inside `lockTournament()`.
  - Policy action `generateBracket` (BORRADOR/PROGRAMADO/EN_CURSO) uses `REQUIRES_NO_PLAYED_MATCHES` with **knockout** matches only (EN_JUEGO or manually finished; automatic W.O. don't count). `findAdmin` returns `autoBracket` (`qualifiers`, `entrants`, `upToDate`, `adjustment`, `playedMatches`).
  - **Observation column:** `observationFor()` in `standings.ts` → "Directo a <ronda>", "Ronda de ajuste", "Clasificado a <ronda>" (no byes) or "Eliminado"; null until the group phase is complete. It uses the stored bracket `entrants`, and the detail adds `observation` to group and overall rows when the next phase is a RANKED bracket.
    - An unresolved tie only blanks what it decides. A cross-group tie (`q.ties`, not `manual`) still gets its label when every position it can take gives the same one; the other non-qualified players are "Eliminado". A "por definir" place that no cross-group tie explains (a tie inside a group) blanks only that group, which is why `opts.groupId` is passed.
    - Ties between groups that only change the "Clasificado nº k" order appear **after** "Generar cuadro" (before it, the order does not matter). Resolve them then.
  - `nacional-bandas.spec.ts` reproduces the PDF (201 → 41 groups → 123 → 5 direct + 59 adjustment matches) with one draw and with 4 shifts (50/50/50/51, Grupo 1…41).
  - **Format summary with real sizes:** `validateTournamentConfig(config, playerCount, { autoKnockoutEntrants })` uses the stored bracket `entrants` of an AUTO knockout; `formatSummary(config, playerCount, phases)` passes them (detail and tournament list), so "Entran los que clasifiquen (N)" always equals the bracket.
  - Engine tests: `appendPhasePlan()` in `state-testing.ts` replaces a phase's matches like `replacePhaseMatches()`.
- **Shifts / turnos** (part 4 of the plan; `TournamentShift`, `engine/shifts.ts`, `shifts.service.ts`, endpoints under `/admin/tournaments/:id/shifts`):
  - A tournament "has shifts" when it has at least one `TournamentShift` (`startsAt`, `tables` Json `[{ venueId, tables }]`, `groupsDrawnAt`). Only with `shiftFormatProblem(config) === null`: first phase GRUPOS by `PLAYERS_PER_GROUP`, optionally followed by an AUTO + RANKED knockout. Without shifts everything works exactly as before.
  - CRUD is **SUPER_ADMIN** (policy `manageShifts`). Validation: tables must exist in the tournament venues (`venue.tables` or 1…`tableCount`). The first shift takes every enrollment without a shift; in BORRADOR it also discards a fixture drawn without shifts (otherwise 409). A shift with enrollments (withdrawn ones included) cannot be deleted (409 `SHIFT_HAS_PLAYERS`).
  - Enrollments: `TournamentPlayer.shiftId` (required when the tournament has shifts, 400 `SHIFT_REQUIRED`). Policy `enrollInShift` (BORRADOR/PROGRAMADO/EN_CURSO) replaces `enroll`, and `allowedActions.enroll` mirrors it. Changes only touch **undrawn** shifts (409 `SHIFT_DRAWN`), run under `lockTournament()` and never discard the fixture.
  - "Generar fixture" with shifts writes `buildPhaseShells(config)` (phases with no groups/matches). `deleteFixture`/`writeFixture` reset `groupsDrawnAt`.
  - **Draw** (`POST …/shifts/:shiftId/draw`, ADMIN+, policy `drawShift`, `{ keepGroupCount? }`):
    - `buildShiftGroups()` uses the shift's non-withdrawn enrollments that are not `AUSENTE` (PENDIENTE "sin confirmar" ones enter too), groups keyed by their global number.
    - `assignTables()` gives one table per group, round-robin over the shift tables. Extra groups share a table and play after the earlier one; the response carries `tableWarning` (`tableWarning()` text).
    - Matches get `scheduledAt = startsAt` plus the group's venue/table. P-numbers of the group phase are renumbered by shift time → round → group number (`renumberMatches`, raw SQL).
    - Rejected when the shift has started (409 `SHIFT_STARTED`).
  - **Global numbering:** `Group.number` + name `Grupo N`, via `planGroupNumbers()` (chronological by `startsAt`, then id). A started shift (any EN_JUEGO or manually finished match) can never change numbers. Draw and time edits return 409 `GROUP_NUMBERS_LOCKED`, naming the shift, when they would; otherwise `applyNumbers()` renames in two steps (temporary names first, because of the unique `[phaseId, name]`). Changing the time also moves the shift's pending matches that still had the old time.
  - Groups are ordered by `GROUP_ORDER` (number, then name) everywhere, never by name alone ("Grupo 10" < "Grupo 2").
  - `generateBracket` needs every shift with active enrollments drawn and nobody without a shift (409 `SHIFTS_PENDING`).
  - **Moving / swapping group players with shifts** (`rearrangeGroups`, policy `drawShift`):
    - only between groups of the **same shift** (400 `INVALID_GROUPS` otherwise);
    - only while that shift has not started (409 `SHIFT_STARTED`);
    - only the changed groups' matches are rebuilt, with the shift time and the group table, then `renumberGroupPhaseMatches()` + sync.

    `allowedActions.moveGroupPlayers` = `drawShift` when there are shifts. Each `ShiftView` has `started`, and the manage page only offers groups of unstarted shifts. `startedShifts()` and `renumberGroupPhaseMatches()` live in `fixture-writer.ts`, shared with `ShiftsService`.
  - Views: the detail (public and panel) has `shifts` (`shiftViews()`: playerCount, groupRange, tableCount, tableWarning), and each group has `shiftId`, `number` and `table` (`{ venueName, tableNumber, turn, after }`). The panel adds `shiftStatus` (`count`, `pendingShifts`, `unassigned`).
  - Frontend: `ShiftsEditor` (manage page → Fixture tab), `ShiftDrawPanel` (enrollments page), the shift column/filter/select on the enrollments page, and `PhaseView [shifts]` (one section per shift titled with `formatShiftTitle()`, rounds prefixed with the shift, shift filter). `GroupCard` shows "Mesa N · Sede" and "Después del Grupo X".
- **Categories and handicap** (block B; `engine/categories.ts`, mirrored in `frontend/src/app/shared/player-category/player-category.ts`), decided by the owner:
  - `PlayerCategory` enum, lowest to highest: `ESPECIAL, TERCERA, SEGUNDA, SEGUNDA_ASCENSO, PRIMERA, ELITE`. `Player.category` is **public** (in `PUBLIC_PLAYER_SELECT`), editable by ADMIN in the player form, and filters `/players?category=`, `/admin/players` and `/stats/ranking?category=` (the player's current category).
  - `Tournament.categoryDistances` (Json, null without handicap): default `DEFAULT_CATEGORY_DISTANCES` 18/20/22/24/26/28. Read it with `readCategoryDistances()`. The detail returns `categoryDistances`.
  - `TournamentPlayer.category` = category used to enroll; `targetPoints = table[category]`. With handicap, enrolling requires a category (`dto.category` ?? the player's; 400 `CATEGORY_REQUIRED`); if the player had none, it is saved on the player too. Without handicap a category is rejected (400 `HANDICAP_DISABLED`). `targetPoints` is no longer accepted by the enrollment DTOs.
  - `PUT /tournaments/:id/category-distances` (SUPER_ADMIN, policy `editCategoryDistances`): recomputes every enrollment with a category. Blocked once **any** match of the tournament is EN_JUEGO/FINALIZADA (409 `MATCHES_PLAYED`, own message in `PLAYED_MESSAGE`).
  - `PATCH /tournaments/:id/players/:enrollmentId/category` (ADMIN+, policy `changeCategory`): blocked (409 `CATEGORY_LOCKED`) if that player has an EN_JUEGO/FINALIZADA match in the tournament. Enrollments carry `hasPlayed`. Neither endpoint touches groups or the fixture.
  - Turning handicap on in the format (BORRADOR) sets the default table and gives each enrollment its player's category; turning it off clears table, categories and `targetPoints` (`toggleHandicap`). Old handicap enrollments without category keep their stored `targetPoints`.
  - Frontend: `CategoryBadge`, `CategoryDistancesEditor` (wizard step 3 and `CategoryDistancesCard` in manage → Formato), category select per enrollment and per candidate on the enrollments page.
- **Check-in** (block C1; `check-in.service.ts`, `engine/check-in.spec.ts`, `test/check-in.e2e-spec.ts`), decided by the owner:
  - `TournamentPlayer.checkInStatus` `PENDIENTE | PRESENTE | AUSENTE` (+ `checkedInAt`, `checkedInById`); `TournamentShift.checkInClosedAt`. Policy `checkIn` = PROGRAMADO/EN_CURSO, ADMIN+. Works with and without shifts.
  - Endpoints under `/admin/tournaments/:id`: `PUT check-in/:enrollmentId { status }`, `GET check-in/:enrollmentId/preview?status=`, `GET check-in/close-preview?shiftId=`, `POST check-in/close { shiftId? }` (marks the shift's PENDIENTE as AUSENTE; `shiftId` required with shifts, rejected without), `POST shifts/:shiftId/check-in/reopen` (absents stay absent). Previews diff `computeTournamentState` before/after (`walkovers`, `restored`). Mutations return the panel detail + `changedMatches`.
  - Cannot mark AUSENTE someone with a manually played/EN_JUEGO match (409 `CHECK_IN_LOCKED`, use "Retirar"); withdrawn players don't check in (409 `ALREADY_WITHDRAWN`). Closing skips pending players who already played.
  - Engine: `StateEnrollment.absent` → `out()` = withdrawn or absent. A pending group/knockout match against an absent becomes an automatic **`WO`** with note "X no se presentó" (a withdrawal wins over absence → `RETIRO`); going back to PRESENTE clears it through the normal sync. `StandingMember/StandingRow.absent`: always ineligible (bottom, never qualifies), W.O. count for their PJ/PP. Placement kind `NO_SE_PRESENTO` ("No se presentó") for every absent enrollment once the tournament has phases, even without a group. Views: `absent` on match sides and standings rows, observation "No se presentó", `ShiftView.checkIn {present, absent, pending}` + `checkInClosedAt`; `outPlayerIds()` (withdrawn ∪ absent) feeds `autoBracketInfo`; `shiftStatus` ignores absents.
  - **"Played" means manually played** (`MANUALLY_PLAYED` in `tournament-views.ts`: EN_JUEGO or FINALIZADA with `isAutomatic = false`) for `matchCounts.playedMatches` (policy: back to BORRADOR, delete, regenerate, distances table) and `playersWhoPlayed` (category lock, `hasPlayed`). Automatic results never block those actions.
  - Audit: `EnrollmentLog` (`enrollment_logs`: action `EnrollmentLogAction`, before/after Json, note, `playerName` copy, nullable for shift-level actions). The block-C migration `check_in_y_pagos` also created what C2/C3 use: `GroupPlayer.movedAt/movedToShiftId`, `Tournament.entryFee`, payment columns on `TournamentPlayer` (private).
  - Frontend: `CheckInPage` (`/admin/torneos/:id/check-in?turno=`, mobile-first; preview modal when a drawn shift's matches change), `ShiftDrawPanel [shiftId]` (single shift, shows check-in counts), "No se presentó" tags in `GroupCard`/`OverallStandingsCard`/`MatchCard`.
- **Chaining phases (future, e.g. groups → second group round → knockout):** the engine passes entrants between phases as `SlotSource` refs, so the design already allows it. Steps:
  1. Add `'GRUPOS'` to `ALLOWED_NEXT_PHASE.GRUPOS`.
  2. Make `buildRoundRobinPhase` accept qualifier refs instead of players. Distribute them with `groupCrossLines`/snake over ref ranks.
  3. Add a `GroupSlot` table (or let `GroupPlayer.tournamentPlayerId` be null and add source columns like `MatchSlot`), so a group's members can be "por definir" until the previous phase ends. Second-round group matches are then created with slots that point to `GroupSlot`s, or created when the first phase closes.
  4. Extend `checkGroups` in the validator to use `incoming` from the previous phase (it already flows `qualifiers` → `incoming`).

  Brackets and slot resolution do not change.

### Matches & results (`src/matches/` + `tournaments/engine/`)

- **Handicap rule (defined by the owner; do not change it without asking):**
  - Each player's distance is their own `TournamentPlayer.targetPoints` when the phase has `rules.handicap`, otherwise the phase `distance`. With handicap, `targetPoints` is **always** `categoryDistances[category]` (block B, see "Categories" below); it is never typed by hand.
  - **Advantage** of each player = (the higher distance of the two in that match) − (their own distance). Example: A plays to 20 and B to 15 → B starts with +5, A with 0.
  - **Score** = real caroms + advantage.
  - The first to reach **their own** distance wins. If the innings limit is reached and nobody got there, the higher score wins (A 16, B 12 → A = 16, B = 12 + 5 = 17 → B wins). Equal scores = draw, or a mandatory tiebreak if the phase does not allow draws.
  - **White ball and equalizing inning (contrasalida)**: every result records who broke with the white ball (`Match.breakSide`). If the white reaches its distance in its inning n: with `equalizingInning` the yellow plays its inning n too (reaching = draw, 1 point in groups or a tiebreak where draws are not allowed); without it the yellow ends with n − 1 innings. If the yellow reaches first, both have n innings. If nobody reaches, both played the limit. The advantage also counts in the equalizing inning, never in stats.
  - `equalizingInning` lives in the phase rules (`RulesOverride`). Phases stored before it existed have no value: always read it with `hasEqualizingInning(rules, phase.type)` (default: yes in GRUPOS/TODOS_CONTRA_TODOS, no in ELIMINACION). `matchContext()` takes it as its 4th argument.
  - Innings are **per player** (`inningsA/B`) and so is the inning of the high run (`highRunInningA/B`, required when the high run is > 0, between 1 and that player's innings). Averages and the minimum high run (`ceil(caroms / own innings)`) use each player's own innings.
  - The advantage **never** counts for stats: average, high run, caroms for/against and carom difference use real caroms only.
  - The UI shows the score with the advantage apart, e.g. "12 (+5) = 17", and the result form shows each player's advantage.
- **Pure engine:**
  - `match-result.ts`: `evaluateResult()` validates a result and computes the winner. Errors are per field. The frontend keeps a copy for live validation; keep both in sync.
  - `standings.ts`: standings, tiebreakers, qualifiers and best-ranked.
  - `tournament-state.ts`:
    - `computeTournamentState()` derives, from the full tournament, the players of every `MatchSlot`, the automatic results (withdrawals, vacant places), the standings and the unresolved ties.
    - `planSync()` diffs that against what is stored.
- **Sync:** `tournament-sync.ts` `syncTournament()` recomputes **everything** after every change and applies the diff.
  - Run it inside a transaction, after `lockTournament()` (`SELECT … FOR UPDATE`).
  - It never changes the players of an EN_JUEGO or manually finished match. That is a conflict, and the operation is rolled back with 409 `RESULT_LOCKED`.
  - **Correcting a result** is therefore allowed if it doesn't change anything already played; otherwise the admin annuls backwards (final → semis → …) and then corrects.
- **Operations:** `match-operations.ts` holds plain functions with no Nest, so the seeds use the same validations. Each one:
  1. locks and checks the policy;
  2. writes the change and a `MatchResultLog` (audit: user, action, before/after);
  3. syncs.

  They throw `MatchOpError`, which `MatchesService` maps to HTTP.
- **Policy:** `scheduleMatches` is allowed in PROGRAMADO and EN_CURSO; `enterResults` (results, W.O., annul, live, manual tie order) and `retirePlayers` only in EN_CURSO. The tournament status never changes automatically.
- **Outcomes** (`Match.outcome`):
  - `NORMAL`.
  - `WO`: manual; winner set; numbers null.
  - `RETIRO`: always automatic (`isAutomatic = true`), recomputed by the sync and not editable.

  W.O. and withdrawals count for played/won/lost and points, but not for caroms, innings, average or high run. Tiebreak shots (`tiebreakA/B`) never count for stats.
- **Withdrawal** (`TournamentPlayer.withdrawnAt`):
  - Matches already played are kept.
  - Pending group/league matches are won by the opponent.
  - **Withdrawal of a player who already finished the group phase** (decided by the owner): if it happens **before the first match of the next phase starts** (`startedAt ?? playedAt` of its first manually played or EN_JUEGO match, compared with `withdrawnAt`), the player leaves the table and positions shift. The next player of the group takes the place, and best-ranked qualifiers are recalculated. If the next phase had already started, the player keeps the position and the knockout opponent advances by `RETIRO`. Comparing timestamps keeps the bracket stable once the knockout has begun.
  - A player who withdrew during the phase also goes to the bottom and never qualifies. A position that falls on an ineligible player is a vacant place: the knockout opponent wins by W.O.
  - In a knockout, the opponent advances as soon as they are known.
- **Standings:**
  - Computed on the fly and embedded in the tournament detail (`groups[].standings`, with `qualification` and `qualificationConfirmed`).
  - `POINTS` is always the first criterion. `HEAD_TO_HEAD` with 3+ players is a mini-table.
  - **Across groups (qualifiers, best-ranked, "Clasificado nº k" seeding)**, decided by the owner:
    - **always first by position in the group**: all 1st places, then all 2nd places…, then the best-ranked (e.g. best thirds);
    - within each position, by the **format's tiebreakers** (`crossGroupCriteria()` = the configured order without `HEAD_TO_HEAD`);
    - with **total points even when groups differ in size**, never points per match played. This is how real tournaments do it, e.g. the Nacional de Bandas;
    - **a qualifier who never played** (no match with numbers: `withoutPlaying()` = `playedWithStats === 0`, i.e. only W.O./withdrawal wins) is the **last of the qualifiers**, whatever their group position or points. Several of them: by group position, then the criteria. In a best-ranked cut they also go behind those who played. `computePhaseQualification` ranks each level in two partitions and appends these at the end; `PhaseQualification.order` holds the provisional order (players even where the ranking says "por definir").
  - Only ties **at that position** matter. A tie that splits the best-ranked cut, or that decides the "Clasificado nº k" order, leaves those places "por definir" and is reported. A tie between positions that do not qualify (3rd and 4th without best thirds) blocks nothing.
  - **Overall table** (`phases[].overallStandings`, `computeOverallStandings()`): every player of a group phase in one table.
    - Order (decided by the owner): **first every qualifier in qualification order** (`q.order`, the same as the seeding #1, #2…), **then the eliminated** by group position and then the format's criteria (without `HEAD_TO_HEAD`, total points), then the withdrawn. The qualified band is therefore continuous. Exact unresolved ties inside the same block share a position.
    - `seed` (#k) is only filled when a RANKED bracket takes qualifiers from that phase.
  - **The knockout fed by a group phase is blocked by the engine.** A "Clasificado nº k" / "1º Grupo A" slot has no player until its source is decided: the phase is finished and no relevant tie is pending. So `assertPlayersKnown` returns 409 `MATCH_NOT_READY`, and no separate "phase complete" check exists. The panel only shows an informational progress notice.
- **Unresolved ties:** no seed/name fallback.
  - A tie that survives every criterion is reported in `unresolvedTies`, and the slots that depend on it stay "por definir".
  - An ADMIN fixes the order manually through `POST /admin/tournaments/:id/tiebreaks`, with a note. The note is stored in `StandingTiebreak`, which is never deleted and is applied when the tied set matches exactly.
  - Seed order is only a provisional visual reference.
- **Concurrency:** result writes accept `expectedUpdatedAt`. A stale value returns 409 `STALE_MATCH`.
- **Queries inside interactive transactions must be sequential.** In pg@9, `pg`'s `DeprecationWarning: Calling client.query() when the client is already executing a query` becomes an error. It fires when two queries run at once on the transaction's single connection, which happens in two cases:
  - `Promise.all` with `tx`;
  - **a single Prisma query whose `include` has sibling relations**, because Prisma 7 resolves siblings concurrently. A single chained relation is fine.

  So inside a `tx`, do not `Promise.all`, and load nested data with flat queries one after another, like `loadStateRow()` in `tournament-sync.ts`. Outside transactions, large includes and `Promise.all` are fine, because each query gets its own pool connection.
- `pg` arrives through `@prisma/adapter-pg` (pinned at 7.10.1), which asks for `pg ^8.16.3`, so pg@9 never installs by itself. To check after upgrading Prisma, run the e2e with `NODE_OPTIONS=--trace-deprecation` and grep for `DeprecationWarning`.
- **Frontend:**
  - `features/matches/result-rules.ts` is a copy of the backend validator.
  - `match-format.ts` formats dates in `America/Bogota`, so SSR and browser match.
  - Panel pages:
    - `admin/dashboard` (`/admin`, "Mesa de control"):
      - KPIs and quick links;
      - table monitor grouped by venue, with the same rule as the backend;
      - calling a match to a free table asks for **confirmation** (modal) before `EN_JUEGO`;
      - the "listas para llamar" queue;
      - it reads the panel detail (`/admin/tournaments/:id`).
    - `admin/matches/matches-page` (`/admin/torneos/:id/partidas`): filters as query params `fase/grupo/estado/mesa`, schedule (with venue when the tournament has venues), live, manual tie order. `AutoBracketCard` shows `autoBracket` (qualifiers today, adjustment round) and the "Generar cuadro" button (confirmation modal) when `allowedActions.generateBracket` and the bracket is not up to date.
    - `admin/matches/result-page` (`/admin/partidas/:id?volver=`): mobile result form. It asks who broke with the white ball, then each player's caroms, innings, high run and its inning (one `#sidePanel` template for both sides); it fills the yellow's innings from the white's (`expectedYellowInnings`) and shows the phase's equalizing-inning rule. The sheet photo lives in `SheetPhotoField` and is uploaded after the result is saved; a photo error is shown, never swallowed.
  - The public tournament detail reloads every 60 s in the browser while EN_CURSO.

### Player stats (`src/stats/`)

- **Public endpoints:** `GET /players/:id/stats`, `GET /players/:id/matches?tournamentId=&opponentId=&page=&limit=`, `GET /players/:id/head-to-head/:opponentId` and `GET /stats/ranking?type=PROMEDIO|PARTICULAR|SERIE&tournamentId=&city=`.
- **One definition of what counts:** `playerMatchRows()` in `player-match-rows.ts` is a SQL subquery with one row per player and match. Every stats query (profile, history, head-to-head, ranking) builds on it, so the numbers match everywhere. It mirrors `computeStats()` in `standings.ts`:
  - only `FINALIZADA` matches with both players, in public tournaments (not BORRADOR);
  - result G/E/P like the standings: a draw is `NORMAL` without a winner, and anything else without a win is a loss;
  - `withStats` (caroms, innings, average, high run) is only `NORMAL` with numbers and **own innings > 0** (a yellow that never got to play, with 0 innings, has no numbers). W.O. and withdrawals count for played/won/lost only;
  - `innings` and `highRunInning` in the subquery are that player's own (`inningsA/B`, `highRunInningA/B`);
  - `caromsA/B` are real caroms, so the handicap advantage never enters, and `tiebreakA/B` are never summed.

  If you change what counts, change `playerMatchRows()` and `computeStats()` together. The e2e test `test/stats.e2e-spec.ts` checks that per-phase stats equal the standings rows.
- **Everything is aggregated in PostgreSQL** (`GROUP BY`, `DISTINCT ON`, `RANK()`), never by loading all matches into memory. `stats-math.ts` only sums a few already-aggregated rows (one per phase played) and rounds the average exactly like the standings (3 decimals).
- **Best single-match average** order: exact ratio, then more caroms, then most recent (`BEST_MATCH_ORDER` in SQL = `compareBestMatch()` in TS). **High run (decided by the owner):** run, then the **first time** it was made (`playedAt` ascending, then match id), everywhere: `HIGH_RUN_ORDER` in SQL = `compareHighRun()` in TS = `computeStats()` in the standings.
- **High-run inning and best single-match average** (`highRunInning`, `bestMatchAverage`) are part of the standings rows (`StandingStats`) and of `StatLine`. `highRunInning` is the inning of that first high run (null when the run is 0 or the result predates the field). In SQL they come from `AGGREGATE_COLUMNS` (`array_agg(... ORDER BY HIGH_RUN_ORDER)[1]`); `sumTotals()` combines phases with the internal `highRunAt`/`highRunMatchId`, which `toStatLine()` strips from the API. `StandingMatch` needs `playedAt`/`matchId` to choose the first time.
- **Ranking:**
  - one row per player with their best mark;
  - `PROMEDIO` requires a minimum of matches **with numbers**: `RANKING_MIN_MATCHES` (default 5), or `RANKING_MIN_MATCHES_TOURNAMENT` (default 3) when filtered by tournament. Both are validated in `env.validation.ts`;
  - exact ties share the position (`RANK()`).
- **Final placement is precalculated** (decided by the owner): `TournamentPlayer.placement` (Json `Placement`) + `placementRank`.
  - Why: it depends on the whole tournament logic (withdrawals, vacant places, manual tiebreaks, third place), so computing it per profile visit would load every tournament the player played.
  - `engine/placement.ts` `computePlacements(input, state)` is pure and unit-tested.
  - `syncTournament()` writes only the rows that change, after every result change. `deleteFixture`/`writeFixture` clear it.
  - Kinds: `CAMPEON | SUBCAMPEON | TERCERO | CUARTO | ELIMINADO | POSICION | RETIRADO | EN_COMPETENCIA`.
  - Knockout: losing a round of N players gives rank N/2 + 1. A league or single group as the last phase: 1º–3º are podium, the rest `POSICION`. Several groups as the last phase: position inside the group, no global rank.
- **Engine test helpers:** `engine/state-testing.ts` (`planToState`, `play`, `playPhase`, `sync`…), shared by `results.spec.ts` and `placement.spec.ts`.
- **Indexes:** the per-player queries use `matches_playerAId_idx`/`matches_playerBId_idx` (BitmapOr). No extra index was needed.

### Big demo data (`src/dev/seed-demo-grande.ts`)

- Demo players are **reused, never deleted**: they may be enrolled in tournaments the owner created by hand (e.g. "TORNEO VARONES"). `createPlayers()` updates the category of existing ones and creates the missing ones; only the seed's own tournaments are deleted.

- It runs the real Nest services in-process (`NestFactory.createApplicationContext`), so every result goes through the same validation, sync and audit as the API. Results are generated per scenario and checked with `evaluateResult` before saving.
- It lives in `src/` and is compiled with `tsc -p tsconfig.seed.json` into `dist-seed/` (gitignored). Two reasons:
  - tsx emits no decorator metadata, and importing `dist/` from a tsx script loads a second `@nestjs/core`, so DI fails;
  - `nest build` deletes `dist/` and can leave a running `start:dev` without its app: `nest --watch` stays alive but stops serving. The owner then has to restart `npm run dev`.
- The verification step recomputes group tables by hand from the matches and compares them with:
  - the standings;
  - the player profile stats;
  - the real caroms under handicap;
  - group numbers per shift, tables per shift, qualifiers, direct places, adjustment matches and observations.

## Data model (`backend/prisma/schema.prisma`)

Tables are mapped to snake_case plurals (`@@map`), but **columns stay camelCase**, so raw SQL needs quotes: `SELECT "mustChangePassword" FROM users`.

- `User` ↔ `Player` is an optional 1:1, with the FK `User.playerId` on the user side. Players can exist without login accounts. `Player.photoKey` holds a storage key, not a URL.
- When `prisma migrate dev` proposes DROP+ADD for a rename, use `--create-only` and hand-edit the SQL (`RENAME COLUMN`, backfill, then `SET NOT NULL`). Then check that `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` is empty.
- `Tournament` → `TournamentPlayer` (enrollment; holds per-tournament `seed` and `targetPoints` handicap, plus the precalculated `placement`/`placementRank`) → `GroupPlayer` (group membership).
- `Tournament` → `Phase` (ordered by `order`, typed `GRUPOS | TODOS_CONTRA_TODOS | ELIMINACION`) → `Group` → `Match`.
- `Match` references `Player` three times (A, B, winner), all nullable so knockout brackets can exist before players are known. A null `winnerId` on a finished `NORMAL` match means a draw. Results also carry `breakSide` (who broke with the white ball; null on results entered before it existed), per-player `inningsA/B` and `highRunInningA/B`, `outcome`, `isAutomatic`, `tiebreakA/B`, `startedAt`, and an audit trail in `MatchResultLog`. Manual tie orders live in `StandingTiebreak`. (The old shared `innings` column was copied to both sides and dropped in migration `resultados_por_jugador`.)
- Media and venues: `Tournament.coverPhotoKey` (public cover), `Tournament.venues` (Json), `Match.venueName`, `Match.sheetPhotoKey` (private sheet photo). `MatchLogAction` includes `FOTO`.
- Match origins: `MatchSlot` (one per side, unique `[matchId, side]`) with `sourceType` PLAYER | GROUP_POSITION | STANDING | QUALIFIER | MATCH_WINNER | MATCH_LOSER and a display `label`. To find where a match's winner goes, query the slots with `sourceMatchId = match.id`. (This replaced the old `nextMatchId`/`nextMatchSlot`.)
- `TournamentStatus`: BORRADOR (private) → PROGRAMADO (published, "Próximos") → EN_CURSO → FINALIZADO. `Phase.settings` stores the resolved rules plus qualification/bracket metadata.
- Averages (caroms ÷ innings) are computed, never stored.
- Delete rules:
  - Deleting a tournament cascades to its whole structure.
  - Players with enrollments or matches are protected (`Restrict`) so their history is never lost.
  - Deleting a player cascades to its user.
  - Deleting a creator user only nulls `Tournament.createdById`.
- Business invariants (A ≠ B, winner ∈ {A, B}, non-negative scores) are **not** DB constraints and must be enforced in services.

## Frontend architecture

Angular 22, zoneless (no zone.js), standalone components with signals and `OnPush`, file naming without `.component` suffix (`login.ts`, `login.html`). Every new module is built backend + frontend together.

- **Layout:**
  - `core/` holds the singletons: `api/` (shared API types and `toFriendlyError()`), `auth/`, `interceptors/`, `guards/`, `layout/` (`PublicLayout`, `PanelLayout`) and `ui/` (`ToastService`).
  - `shared/` holds reusable components: `Icon`, `Alert`, `Modal` (native `<dialog>`), `CopyButton`, `UnderConstruction`, `Brand`.
  - `features/{public,auth,admin,super-admin,player}` holds the pages, all lazy-loaded with `loadComponent` in `app.routes.ts`.
- **API URL:** `environment.apiUrl`. Development uses `environment.development.ts` via `fileReplacements`. Production uses `environment.ts` = `/api`.
- **SSR rules:**
  - Render modes live in `app.routes.server.ts`. Public pages use `RenderMode.Server`; login, change-password and all panels use `RenderMode.Client`.
  - Never touch `localStorage`/`window`/`document` directly. Go through `SessionStorage` (it checks `isPlatformBrowser`) or `inject(DOCUMENT)`.
  - Public pages must render identically on server and browser. Session-dependent UI in public layouts uses `ngSkipHydration` (see `AuthMenu`).
- **Auth flow:**
  - `AuthService` keeps the session in signals and restores it synchronously from storage, because guards need it.
  - `init()`, run via `provideAppInitializer`, refreshes `/auth/me`. It must not run in the constructor, because interceptors inject `AuthService` (circular DI).
  - `authInterceptor` adds the Bearer only for URLs starting with `apiUrl`.
  - `errorInterceptor`: a 401 (except on `/auth/login`) triggers logout and a redirect to `/login?returnUrl=…&motivo=expired`. A 403 `PASSWORD_CHANGE_REQUIRED` redirects to `/cambiar-contrasena`.
  - Guards: `authGuard` (also enforces the forced password change), `roleGuard(...roles)` (same hierarchy as the backend via `roleSatisfies`), `guestGuard`.
- **Stale chunks after a deploy** (`core/ui/chunk-reload.ts`, wired with `withNavigationErrorHandler` in `app.config.ts`): when a lazy route's chunk fails to load ("Failed to fetch dynamically imported module"), `ChunkReload` reloads the page **once** to the target route, remembered in `sessionStorage` (`billar.chunk-reload`) and cleared on the next successful `NavigationEnd`. A second failure, or a blocked `sessionStorage`, shows the persistent toast "Hay una nueva versión, recarga la página." with a "Recargar" button instead. Other navigation errors are rethrown. It does nothing on the server. Toasts accept `{ durationMs: null, action }`.
- **Panel menu:** sections per role live in `core/layout/panel-layout/panel-menu.ts`. Add new module entries there.
- **Errors in UI:** wrap calls in try/catch and show `toFriendlyError(err)` (maps backend `code` → Spanish text, falls back to the backend `message`). Add new codes to `FRIENDLY_MESSAGES` in `core/api/api-error.ts`.
- **Forms:** use Reactive Forms (`FormBuilder.nonNullable`).
- **Reading data:** use `httpResource` (stable in Angular 22). It reacts to signals and, during SSR, the response is reused in the browser through the transfer cache.
  - Always check `hasValue()` before `value()`, because `value()` throws when the resource is in error state.
  - To keep the previous result visible while new filters load, wrap it in `linkedSignal` (see `admin-players-page.ts`).
  - For mutations, use the `PlayersApi`-style services (`firstValueFrom`) and then call `resource.reload()`.
- **Public SSR pages** (`features/public/players`):
  - Filters live in query params read as `input()`s (`?q=&ciudad=&pagina=`), and the form also works as a plain GET without JavaScript.
  - Pagination renders real links via `<app-pagination queryParam="pagina">`.
  - Set the title, description and Open Graph tags with `SeoService.set()`.
  - For a missing entity, set `inject(RESPONSE_INIT, { optional: true }).status = 404` so the server returns a real 404.
- **Tournament media and venues UI** (`features/tournaments/ui/`): `CoverPicker` (cover, validated with `validateImageFile()`) and `VenuesEditor` (venues; warns about repeated names). Both the wizard and the manage page use them. Do not copy their markup or styles again.
- **Standings columns (as in the tournament sheets):** `GroupCard` and `OverallStandingsCard` show # · Jugador · PJ PG PE PP · Serie · Ent. serie · Car. · Ent. · Prom. part. · Prom. gral · Pts. Carom-against (CC) is **not** in the tables, only in the profile. There is **no "Dif." column** (decided by the owner: carom difference is not used in any tournament; `CAROM_DIFFERENCE` stays selectable as a tiebreaker but is not in the templates' defaults). On phones only #, Jugador, Serie, Prom. gral and Pts remain.
  - **Observación** (`ObservationTag`, `ui/observation-tag.ts`): last column in `GroupCard` from 620 px of card and in `OverallStandingsCard` from md; narrower, it goes under the name (with the "Retirado"/"Mejor Nº" tags in `.group__tags`) or next to the group on phones.
  - `GroupCard` decides its columns by **its own width** (`container-type: inline-size` + `@container`), not the viewport, because at ≥1280 px two groups share a row: `.md` from 480 px of card, `.wide` (PG/PE/PP) from 620 px.
- **Overall table UI:** `OverallStandingsCard`, shown by `PhaseView` through the "Por grupos / Tabla general" switch. On phones (< 768 px) only #, Jugador, Prom. gral and Pts remain, with `table-layout: fixed` and fixed widths for the number columns, so the name is truncated and the table never scrolls; the group (and the observation) go under the name.
- **Shared building blocks:** `PlayerAvatar` (photo, or initials on a deterministic color), `ImageCropper` (own drag/zoom/keyboard square cropper; `crop()` returns a JPEG `Blob`), `CredentialModal` (one-time temporary password with copy), `Pagination`. Validate images on the client with `validateImageFile()` before uploading.
- **Tournaments UI:** `features/tournaments/` holds shared pieces for public and panel pages:
  - `tournaments-api.ts`: mutations. Reads use `httpResource` on `TOURNAMENTS_URL` / `ADMIN_TOURNAMENTS_URL`.
  - `tournament-labels.ts`: Spanish labels, `defaultPhase`, `formatDate` (timezone-safe).
  - `ui/`: `MatchCard`, `GroupCard`, `Bracket` (columns ≥1024px; round tabs below that, so phones get no horizontal scroll), `PhaseView`.
- **Panel pages read `allowedActions`** from `GET /admin/tournaments/:id` to show or disable buttons and to display transition reasons. Do not re-implement the status rules in the UI.
- **Format editor:** `super-admin/tournaments/format-editor/` is signal-based, not FormArray.
  - `format-ops.ts` holds pure, immutable operations. Use the `PhasePatch` type for partial phase updates, because the phase union's `type` makes `Partial<A & B & C>` collapse to `never`.
  - The editor validates through `POST /tournaments/validate-config` with a 400 ms debounce and ignores stale responses.
  - Inputs: `playerCount` = real enrollments; `defaultTestPlayers` = example size for the wizard.
  - Knockout after groups: the "Entran los que clasifiquen (automático)" checkbox sets `entrants: 'AUTO'` and `pairing: 'RANKED'` (`setAutoEntrants`).
- **Component tests with `httpResource`:** call `fixture.detectChanges(); TestBed.tick();`, then flush **every** pending request, and only then `await fixture.whenStable()`. Awaiting stability with requests still pending hangs until timeout (see `players-search.spec.ts`).
- **Stats UI** (`features/stats/`):
  - `stats-api.ts`: types, URLs and labels.
  - `ui/`: `StatTiles`, `AverageChart` (own SVG, single series, tooltip, hidden table), `MatchHistoryList`, `TournamentResults`.
  - `PlayerStatsPanel` combines them. With `mode="url"` the history filter and page live in `?torneo=&pagina=` (public profile, SSR). With `mode="local"` they are signals (`/mi-perfil`).
  - Public pages: `/jugadores/:id/comparar?con=&q=` (`HeadToHeadPage`) and `/ranking?tipo=&torneo=&ciudad=&pagina=`.
- **Hydration gotchas found while building stats:**
  - Never put markup inside `<noscript>`: the browser keeps it as text and hydration fails (NG0500). For forms that must work without JS, use a real submit button and handle `(submit)`.
  - A `<table>` ignores `.visually-hidden`'s 1px width and causes horizontal scroll. Wrap it in a `<div class="visually-hidden">`.
- **Design system:** style "Tres Bolas" + glassmorphism. All tokens are in `src/styles/_tokens.scss`; the glass mixin/classes are in `src/styles/_glass.scss`. Components can `@use 'tokens'` / `@use 'glass'` thanks to `stylePreprocessorOptions.includePaths`.
  - Use `.glass`/`.card` for navbar, sidebar, cards, modals and the login form.
  - Use `.solid`/`.table-wrap`/`.stat` for tables, long lists and numbers.
  - The light yellow/teal are decorative only. For text use `--color-yellow-ink` / `--color-teal-strong` (WCAG AA).
  - Mobile-first with `@include tokens.up(md)`.
  - Global component classes live in `_components.scss`. Prefer them over per-component CSS:
    - `.btn`, `.form-control`, `.badge` (`--success/--danger/--warning/--neutral/--info`), `.table`;
    - `.back` (the "Volver" link);
    - `.num-stepper` / `.num-stepper-field` (the −/+ number control). The wizard already uses `.stepper` for its steps, so do not reuse that name;
    - `.savebar` (sticky glass action bar);
    - `.live-dot`, `.text-danger`;
    - `.ball` / `.ball--yellow` / `.ball-chip` (white and yellow ball markers), `.choice` + `.choice__text` (a radio inside a card-like label; `.is-checked` when selected), `.stat-bubble` (small label + number).
  - **Style budget:** a component stylesheet warns at 6 kB and **fails the production build at 8 kB**. When a page grows, extract subcomponents or move reusable patterns to `_components.scss`.
  - **No literal colors** in components: use the tokens (`--color-teal-soft`, `--color-danger-bg`, `--color-surface-alt`…). A token that does not exist, like `--color-primary`, silently falls back to whatever value is written next to it.
- **Modals:** project buttons with `<div modal-actions>…</div>`.

## Plan in progress

**[docs/plan-torneos-grandes.md](docs/plan-torneos-grandes.md)** is the plan currently being implemented (approved by the owner): shifts (turnos) with check-in, global group numbering, variable qualification with an automatic adjustment round, white/yellow ball with optional equalizing inning (contrasalida), per-player innings and high-run inning, all with handicap. It is split into parts (partes 1–4, then blocks A–E added after the owner tested everything; block C "inscripciones flexibles" replaces the old part 5 "check-in"), each one committed directly on `main`. Read it before touching results, standings, fixtures or enrollments. For each part: show the owner a short summary and wait for their OK before coding; when done, run tests, lint, both production builds and a browser check at 390 and 1280 px, commit without pushing, and explain what changed and how to test it. Only after "listo, sube": push and mark the part as complete in that file.

## Future improvements (agreed with the owner)

- Roadmap proposed by the team: a full-screen touch scoreboard for the table with a 40-second shot clock, live caroms over WebSockets/SSE, and OBS overlays for streaming. See "Próximos pasos" in the README.

- Let the SUPER_ADMIN change the ranking minimum of matches (`RANKING_MIN_MATCHES` / `RANKING_MIN_MATCHES_TOURNAMENT`) from the panel instead of env vars. This needs a settings table and cache invalidation.

## Pending before production (agreed with the owner)

- Migrate the session from `localStorage` + Bearer to an **httpOnly cookie with CSRF protection**. This involves:
  - the backend setting and clearing the cookie (plus a logout endpoint), with `JwtAuthGuard` reading the cookie;
  - CORS `credentials: true`;
  - a CSRF check;
  - removing `SessionStorage` from the frontend.

  Also listed in the README.
- Production SSR needs the real domain in `security.allowedHosts` (`frontend/angular.json`) and `TRUST_PROXY` on the backend if it runs behind a proxy.
- Uploaded photos (`backend/uploads/`, gitignored) must live on a **persistent volume with backups**, or move to **S3/Cloudinary** through a new `StorageService` implementation. Otherwise they are lost on redeploy.

## Environment notes

- Node ≥ 24.15 / 26 is required (Angular 22 CLI rejects older versions).
- The pgAdmin server entry in `docker/pgadmin/servers.json` hardcodes db/user `billar`. Update it if `POSTGRES_DB`/`POSTGRES_USER` change.
- pgAdmin rejects reserved email domains such as `.local` for `PGADMIN_EMAIL`.
- Line endings are normalized to LF via `.gitattributes`.
- The shell is Windows PowerShell 5.1. Its `Get-Content`/`Set-Content` default to ANSI, so they corrupt UTF-8 Spanish text (á → Ã¡). Edit files with the Edit/Write tools, never with PowerShell text replacement.
- The login limit (5/min/IP) still applies to local automated **browser** runs against the dev server (log in once per run and reuse the token); the e2e suite is exempt (NODE_ENV=test).
- **Authorized by the owner (development only):** for browser and API checks you may log in with the `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` account from `.env` against the local development database. Never change that account's password or data, never use it outside local development, and never create extra privileged accounts directly in the DB.
