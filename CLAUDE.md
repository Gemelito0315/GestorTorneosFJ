# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Web app to manage three-cushion billiards (tres bandas) tournaments of any format. Monorepo, no workspace tooling: `backend/` and `frontend/` are independent npm projects with their own `node_modules` and lockfiles. A single `.env` at the repo root feeds Docker Compose, Prisma and NestJS (`.env.example` is the committed template).

The project owner supervises in Spanish: explain steps and write docs/README/commit messages in Spanish, but keep code identifiers (models, fields, classes) in English. Enum *values* follow the domain in Spanish (`BORRADOR`, `EN_CURSO`, `PENDIENTE`, …).

Roles:
- `SUPER_ADMIN` creates tournaments (and their format) and creates admins.
- `ADMIN` registers players and enters match results.
- `PLAYER` accounts are created by an admin with a temporary password (`mustChangePassword = true`) and can view their own performance.
- Anonymous visitors can browse tournaments, search players by name/city, and view stats and history.

## Commands

Infrastructure (repo root):
```bash
docker compose up -d        # PostgreSQL 16 (:5432) + pgAdmin (:5050), pgAdmin waits for postgres healthcheck
docker compose down -v      # also deletes volumes billar_pgdata / billar_pgadmin
```

Backend (`cd backend`):
```bash
npm run start:dev           # http://localhost:3000/api, GET /api/health checks the DB, Swagger at /api/docs
npm run build               # nest build -> dist/
npm test                    # Vitest unit tests (*.spec.ts)
npx vitest run src/app.controller.spec.ts   # single file; add -t "name" for a single test
npm run test:e2e            # needs docker compose up + db:seed; logs in with SUPER_ADMIN_* from .env (counts toward the 5/min login limit)
npm run lint                # oxlint --type-aware (not ESLint)
npm run db:migrate -- --name <name>   # prisma migrate dev
npm run prisma:generate     # MUST run after migrate: Prisma 7 no longer auto-generates
npm run db:seed             # idempotent SUPER_ADMIN seed (never overwrites an existing password)
npm run db:deploy           # prisma migrate deploy
npm run db:studio
```

Frontend (`cd frontend`):
```bash
npm start                   # ng serve, http://localhost:4200
npm run build               # SSR build (outputMode: server)
npm run serve:ssr:frontend  # runs dist/frontend/server/server.mjs on :4000
npm test                    # ng test (@angular/build:unit-test)
npx ng test --include src/app/app.spec.ts   # single spec
```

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
- **Throttling:** login and change-password are limited to 5/min/IP via `@Throttle`. The throttler store is in memory.
- **Errors:** `AllExceptionsFilter` (an `APP_FILTER`) returns `{ statusCode, error, code, message, details?, path, timestamp }`.
  - Throw Nest HTTP exceptions with `{ code: ErrorCode.X, message: '<Spanish>' }`, using codes from `src/common/errors/error-codes.ts`.
  - Prisma errors P2002/P2025/P2003 are mapped to 409/404/409.
  - Validation messages in DTOs are written in Spanish.
- **DTOs** use `class-validator` plus explicit `@ApiProperty` decorators. The Swagger CLI plugin is not enabled.

### Pending decisions already agreed with the owner

- **Players module:** `ADMIN`s must be able to reset passwords of `PLAYER` users. Reuse `UsersService.issueTemporaryPassword()`. Admin management (`/api/admins`) stays SUPER_ADMIN-only and only touches role `ADMIN`.
- **Tournaments module:** validate `Tournament.config` (Json) with a DTO before saving, so an invalid format is never persisted.

## Data model (`backend/prisma/schema.prisma`)

Tables are mapped to snake_case plurals (`@@map`), but **columns stay camelCase**, so raw SQL needs quotes: `SELECT "mustChangePassword" FROM users`.

- `User` ↔ `Player` is an optional 1:1, with the FK `User.playerId` on the user side. Players can exist without login accounts.
- `Tournament` → `TournamentPlayer` (enrollment; holds per-tournament `seed` and `targetPoints` handicap) → `GroupPlayer` (group membership).
- `Tournament` → `Phase` (ordered by `order`, typed `GRUPOS | TODOS_CONTRA_TODOS | ELIMINACION`) → `Group` → `Match`.
- `Match` references `Player` three times (A, B, winner), all nullable so knockout brackets can exist before players are known. A null `winnerId` on a finished match means a draw.
- Knockout progression: `Match.nextMatchId` + `nextMatchSlot` (`A|B`) say where the winner advances, with a unique constraint on that pair.
- Averages (caroms ÷ innings) are computed, never stored.
- Delete rules:
  - Deleting a tournament cascades to its whole structure.
  - Players with enrollments or matches are protected (`Restrict`) so their history is never lost.
  - Deleting a player cascades to its user.
  - Deleting a creator user only nulls `Tournament.createdById`.
- Business invariants (A ≠ B, winner ∈ {A, B}, non-negative scores) are **not** DB constraints and must be enforced in services.

## Frontend

Angular 22 with SSR (`@angular/ssr`, Express server in `src/server.ts`, server routes in `src/app/app.routes.server.ts`), SCSS, standalone components (no NgModules).

## Environment notes

- Node ≥ 24.15 / 26 is required (Angular 22 CLI rejects older versions).
- The pgAdmin server entry in `docker/pgadmin/servers.json` hardcodes db/user `billar`. Update it if `POSTGRES_DB`/`POSTGRES_USER` change.
- pgAdmin rejects reserved email domains such as `.local` for `PGADMIN_EMAIL`.
- Line endings are normalized to LF via `.gitattributes`.
