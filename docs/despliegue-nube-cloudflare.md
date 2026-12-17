# Despliegue 24/7 en la nube (Cloudflare Workers + R2 + PostgreSQL externo)

Esta guía resume la arquitectura preparada para ejecutar el proyecto **Tres Bandas — Gestor de Torneos** 24/7 en la nube sin depender de tu PC encendido:

- **Frontend + Proxy de borde (`/api/*`, `/uploads/*`)**: **Cloudflare Workers + Static Assets** (`gestordetorneosfj` -> `https://gestordetorneosfj.<subdominio>.workers.dev`).
- **Almacenamiento de imágenes** (avatares, afiches de torneos y fotos de planilla): **Cloudflare R2** (`STORAGE_PROVIDER=r2` en [r2.storage.ts](../backend/src/storage/r2.storage.ts)).
- **Base de datos PostgreSQL 16**: proveedor administrado como **Neon** o **Supabase**.
- **Backend NestJS + Prisma + Sharp**: contenedor Docker ([backend/Dockerfile](../backend/Dockerfile)) desplegable en **Render**, **Railway**, **Fly.io** o un VPS.

---

## 1. Base de datos PostgreSQL (Neon o Supabase)

1. Crea una base de datos PostgreSQL en **Neon** o **Supabase** y copia la URL de conexión (`DATABASE_URL`, con `sslmode=require`).
2. Ejecuta las migraciones de Prisma y la semilla inicial del Super Admin desde `backend/`:

```powershell
$env:DATABASE_URL="postgresql://usuario:password@host/db?sslmode=require"
$env:SUPER_ADMIN_EMAIL="tu-admin@dominio.com"
$env:SUPER_ADMIN_PASSWORD="TuPasswordSegura123"
cd backend
npx prisma migrate deploy
npm run db:seed
```

---

## 2. Almacenamiento de imágenes en Cloudflare R2

> En tu cuenta de Cloudflare (`julidevweb.workers.dev`), primero habilita **R2 Object Storage** desde el panel web (Cloudflare Dashboard -> R2).

1. Crea un bucket (por ejemplo `torneos-billar-media`).
2. En **Settings -> Public Access** del bucket, habilita el subdominio público `r2.dev` (o un dominio propio) y copia la URL base (`R2_PUBLIC_URL`, sin `/` al final).
3. En **R2 -> Manage R2 API Tokens**, crea un token con permiso **Object Read & Write** sobre ese bucket y guarda:
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET`
   - `R2_PUBLIC_URL`
4. Configura la política CORS del bucket para permitir lecturas `GET`/`HEAD` desde el dominio del Worker (`https://gestordetorneosfj.<subdominio>.workers.dev`).

---

## 3. Backend NestJS en contenedor (`backend/Dockerfile`)

El archivo [backend/Dockerfile](../backend/Dockerfile) compila NestJS, genera el cliente de Prisma y al arrancar ejecuta `npx prisma migrate deploy` seguido de `node dist/main`.

Variables mínimas requeridas en el proveedor de contenedores (Render / Railway / Fly.io):

```env
NODE_ENV=production
PORT=3000
TRUST_PROXY=1
DATABASE_URL=postgresql://usuario:password@host/db?sslmode=require
JWT_SECRET=genera-un-secreto-largo-y-unico-de-64-caracteres
CORS_ORIGIN=https://gestordetorneosfj.julidevweb.workers.dev
STORAGE_PROVIDER=r2
R2_ACCOUNT_ID=tu-account-id
R2_BUCKET=torneos-billar-media
R2_ACCESS_KEY_ID=tu-r2-access-key
R2_SECRET_ACCESS_KEY=tu-r2-secret-key
R2_PUBLIC_URL=https://pub-xxxxxxxx.r2.dev
SWAGGER_ENABLED=false
```

---

## 4. Frontend en Cloudflare Workers (`gestordetorneosfj`)

La configuración está en [frontend/cloudflare.config.ts](../frontend/cloudflare.config.ts), [frontend/worker/index.mjs](../frontend/worker/index.mjs) y [frontend/scripts/prepare-cloudflare.mjs](../frontend/scripts/prepare-cloudflare.mjs).

1. Inicia sesión en Cloudflare CLI una sola vez desde `frontend/`:

```powershell
cd frontend
npx cf auth login
```

2. Verifica la sesión y valida el paquete sin subir cambios (`--dry-run`):

```powershell
npx cf auth whoami
npm run cf:deploy:dry
```

3. Publica el Worker en producción apuntando `BACKEND_ORIGIN` a la URL HTTPS de tu backend (si aún no tienes backend desplegado, puedes omitir `BACKEND_ORIGIN` para publicar la vista estática; `/api/*` responderá HTTP `503` claro hasta definirlo):

```powershell
$env:BACKEND_ORIGIN="https://tu-backend.onrender.com"
npm run cf:deploy
```

> Nota: Si cambias `BACKEND_ORIGIN` más adelante, vuelve a ejecutar `npm run cf:deploy` con la nueva variable o actualiza `BACKEND_ORIGIN` en **Cloudflare Dashboard -> Workers & Pages -> gestordetorneosfj -> Settings -> Variables and Secrets**.
