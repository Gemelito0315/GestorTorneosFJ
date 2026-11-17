# Proyecto Billar – Gestión de torneos de tres bandas

Monorepo con:

| Carpeta / archivo     | Tecnología                         | Puerto local |
|-----------------------|------------------------------------|--------------|
| `backend/`            | NestJS + TypeScript                | 3000         |
| `frontend/`           | Angular con SSR (`@angular/ssr`)   | 4200 (dev) / 4000 (SSR compilado) |
| `docker-compose.yml`  | PostgreSQL 16                      | 5432         |
| `docker-compose.yml`  | pgAdmin 4                          | 5050         |

## Requisitos

- **Node.js LTS** (26.x o superior; Angular 22 exige como mínimo 22.22.3 / 24.15 / 26.0)
- **npm** (viene con Node)
- **Git**
- **Docker Desktop** (encendido)

Compruébalo con:

```bash
node -v
npm -v
git --version
docker --version
docker info
```

## 1. Configurar variables de entorno

```bash
cp .env.example .env      # en PowerShell: Copy-Item .env.example .env
```

Edita `.env` y cambia las contraseñas. **`.env` nunca se sube a git**; `.env.example` sí (sin secretos).

| Variable            | Uso                                           |
|---------------------|-----------------------------------------------|
| `POSTGRES_DB`       | Nombre de la base de datos                    |
| `POSTGRES_USER`     | Usuario de PostgreSQL                         |
| `POSTGRES_PASSWORD` | Contraseña de PostgreSQL                      |
| `POSTGRES_PORT`     | Puerto de tu PC donde se expone Postgres      |
| `PGADMIN_EMAIL`     | Correo para entrar a pgAdmin                  |
| `PGADMIN_PASSWORD`  | Contraseña para entrar a pgAdmin              |
| `PGADMIN_PORT`      | Puerto de tu PC donde se expone pgAdmin       |
| `DATABASE_URL`      | Cadena de conexión que usará el backend (Prisma) |

> Si cambias `POSTGRES_DB` o `POSTGRES_USER`, actualiza también `docker/pgadmin/servers.json`.

## 2. Levantar la base de datos

```bash
docker compose up -d       # crea y arranca los contenedores
docker compose ps          # ver estado (postgres debe estar "healthy")
docker compose logs -f     # ver logs
docker compose down        # detener (los datos se conservan)
docker compose down -v     # detener Y BORRAR los datos (volúmenes)
```

Los datos se guardan en los volúmenes de Docker `billar_pgdata` y `billar_pgadmin`, así que sobreviven a reinicios.

## 3. Entrar a pgAdmin

1. Abre <http://localhost:5050>
2. Inicia sesión con `PGADMIN_EMAIL` y `PGADMIN_PASSWORD` de tu `.env`.
3. En el panel izquierdo ya aparece **Servers → Billar (local)**. Al abrirlo te pedirá la contraseña: usa `POSTGRES_PASSWORD` (puedes marcar "Save password").

> Dentro de Docker, pgAdmin se conecta a Postgres con el host `postgres` (nombre del servicio), no `localhost`.

## 4. Backend (NestJS + Prisma)

```bash
cd backend
npm install                # también genera el cliente de Prisma (postinstall)
npm run db:deploy          # aplica las migraciones a la base de datos
npm run db:seed            # crea el SUPER_ADMIN (SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD del .env)
npm run start:dev          # http://localhost:3000  ·  salud: http://localhost:3000/health
```

Comandos de Prisma útiles (desde `backend/`):

| Comando                      | Qué hace                                                        |
|------------------------------|-----------------------------------------------------------------|
| `npm run db:migrate -- --name x` | Crea y aplica una migración nueva tras cambiar `prisma/schema.prisma` |
| `npm run prisma:generate`    | Regenera el cliente (Prisma 7 no lo hace solo tras migrar)      |
| `npm run db:seed`            | Ejecuta `prisma/seed.ts` (idempotente)                          |
| `npm run db:studio`          | Abre Prisma Studio para ver/editar datos en el navegador        |

- Esquema: `backend/prisma/schema.prisma` · Migraciones: `backend/prisma/migrations/`
- Configuración: `backend/prisma.config.ts` (lee `DATABASE_URL` del `.env` de la raíz)
- El cliente generado (`backend/src/generated/`) no se sube a git.

## 5. Frontend (Angular + SSR)

```bash
cd frontend
npm install
npm start                  # servidor de desarrollo: http://localhost:4200

# Compilar y ejecutar con SSR (producción)
npm run build
npm run serve:ssr:frontend # http://localhost:4000
```

## Próximos pasos

- Conectar el backend a PostgreSQL con **Prisma**.
- Modelar torneos, jugadores, partidas y resultados de tres bandas.
