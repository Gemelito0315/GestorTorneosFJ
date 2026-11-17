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
npm run start:dev          # API: http://localhost:3000/api  ·  salud: /api/health
npm test                   # tests unitarios (Vitest)
npm run test:e2e           # tests e2e (necesitan Docker levantado y el seed ejecutado)
```

Documentación interactiva (Swagger): **<http://localhost:3000/api/docs>**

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

### Autenticación y roles

| Rol           | Puede…                                                                 |
|---------------|------------------------------------------------------------------------|
| `SUPER_ADMIN` | Todo lo de un ADMIN + crear torneos y gestionar admins                 |
| `ADMIN`       | Registrar jugadores y cargar resultados                                |
| `PLAYER`      | Ver su rendimiento                                                     |
| Visitante     | Ver torneos, jugadores y estadísticas (rutas públicas)                 |

- Todas las rutas requieren `Authorization: Bearer <token>` salvo las marcadas como públicas.
- `POST /api/auth/login` → devuelve `accessToken` (dura `JWT_EXPIRES_IN`, por defecto 8 h). Máximo **5 intentos por minuto por IP**.
- Los usuarios creados por un admin reciben una **contraseña temporal** y deben cambiarla (`POST /api/auth/change-password`) antes de usar cualquier otra ruta.
- Cambiar o resetear una contraseña, o desactivar un usuario, invalida al instante sus tokens anteriores.
- Los errores siempre tienen el formato `{ statusCode, error, code, message, details?, path, timestamp }`; `code` es estable (p. ej. `INVALID_CREDENTIALS`, `PASSWORD_CHANGE_REQUIRED`) para que el frontend reaccione.

## 5. Frontend (Angular + SSR)

```bash
cd frontend
npm install
npm start                  # servidor de desarrollo: http://localhost:4200

# Compilar y ejecutar con SSR (producción)
npm run build
npm run serve:ssr:frontend # http://localhost:4000
```

## Despliegue (producción)

- Define `NODE_ENV=production`. Swagger queda **desactivado** salvo que pongas `SWAGGER_ENABLED=true`.
- Usa un `JWT_SECRET` propio de ese entorno (largo y aleatorio) y contraseñas distintas a las de desarrollo.
- Ajusta `CORS_ORIGIN` al dominio real del frontend (admite varios separados por coma).
- Aplica las migraciones con `npm run db:deploy` (nunca `migrate dev` en producción).
- **Proxy / balanceador ("trust proxy")**: si el backend está detrás de un proxy inverso o balanceador (Nginx, Traefik, un load balancer del proveedor cloud, Cloudflare…), todas las peticiones llegan con la IP del proxy. Sin configurarlo, el límite de intentos de login por IP bloquearía a **todos** los usuarios a la vez. Configura la variable `TRUST_PROXY` para que Express lea la IP real de la cabecera `X-Forwarded-For`:
  - `TRUST_PROXY=1` → hay exactamente **un** proxy delante (lo más habitual).
  - `TRUST_PROXY=2` → dos saltos (p. ej. Cloudflare + Nginx).
  - También acepta los valores de Express como `loopback` o una lista de IPs/subredes de confianza.
  - **No** pongas `TRUST_PROXY=true` si la API es accesible directamente desde internet: cualquiera podría falsificar `X-Forwarded-For` y saltarse el límite.
- El límite de intentos se guarda en memoria: si se ejecutan varias instancias del backend, cada una cuenta por separado (para compartirlo haría falta un almacenamiento como Redis).

## Próximos pasos

- Módulo de jugadores (los ADMIN también podrán resetear la contraseña de usuarios PLAYER).
- Módulo de torneos (con validación del `config` del formato mediante DTO).
- Partidas, resultados y estadísticas.
