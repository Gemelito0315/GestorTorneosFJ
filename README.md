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

## Inicio rápido (todo desde la raíz)

```bash
npm run install:all        # instala raíz + backend + frontend
npm run db:up              # levanta PostgreSQL y pgAdmin (Docker)
npm --prefix backend run db:deploy   # migraciones (solo la primera vez o tras cambios)
npm --prefix backend run db:seed     # crea el SUPER_ADMIN (solo la primera vez)
npm --prefix backend run db:seed:demo   # opcional: 6 jugadores de prueba (muestra sus contraseñas temporales)
npm run dev                # backend (:3000) + frontend (:4200) juntos, con logs en colores
```

Abre **<http://localhost:4200>**. `Ctrl + C` detiene ambos servidores.

| Script de la raíz      | Qué hace                                             |
|------------------------|------------------------------------------------------|
| `npm run dev`          | Backend y frontend en modo desarrollo a la vez       |
| `npm run install:all`  | `npm install` en raíz, backend y frontend            |
| `npm run db:up` / `db:down` | Levanta / detiene Docker (los datos se conservan) |
| `npm run build`        | Compila backend y frontend                           |
| `npm test`             | Tests unitarios de backend y frontend                |

> Si al arrancar ves `EADDRINUSE` (puerto ocupado), hay otro servidor corriendo en ese puerto. En PowerShell: `Get-NetTCPConnection -LocalPort 3000 -State Listen | % { Get-Process -Id $_.OwningProcess }`.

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
| `JWT_SECRET` / `JWT_EXPIRES_IN` | Firma y duración de los tokens de sesión |
| `CORS_ORIGIN`       | Dominios del frontend que pueden llamar a la API |
| `UPLOADS_DIR`       | Carpeta donde se guardan las fotos (relativa a `backend/`, por defecto `uploads`) |
| `PUBLIC_UPLOADS_URL`| URL pública de esas fotos (por defecto `http://localhost:3000/uploads`) |
| `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` | Usuario inicial que crea `db:seed` |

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

### Jugadores

| Endpoint | Acceso | Qué hace |
|---|---|---|
| `GET /api/players?search=&city=&page=&limit=` | Público | Búsqueda paginada (sin distinguir mayúsculas ni tildes) |
| `GET /api/players/cities` | Público | Ciudades con jugadores (para el filtro) |
| `GET /api/players/:id` | Público | Perfil público: id, nombre, ciudad y foto (**nunca** email ni cuenta) |
| `GET /api/admin/players` | ADMIN+ | Listado del panel, con email y estado de la cuenta |
| `POST /api/players` (multipart) | ADMIN+ | Registrar (nombre, ciudad, foto y email opcionales; con email crea su cuenta) |
| `PATCH /api/players/:id` (multipart) | ADMIN+ | Editar nombre, ciudad y foto (`removePhoto=true` la quita) |
| `DELETE /api/players/:id` | ADMIN+ | Eliminar (no se puede si tiene inscripciones o partidas) |
| `POST /api/players/:id/account` | ADMIN+ | Crear la cuenta de un jugador que no la tenía |
| `POST /api/players/:id/reset-password` | ADMIN+ | Nueva contraseña temporal |
| `PATCH /api/players/:id/account/activate` · `/deactivate` | ADMIN+ | Activar / desactivar su cuenta |
| `GET /api/me/player` | PLAYER | Su propia ficha |

- **Búsqueda**: el backend guarda versiones normalizadas del nombre y la ciudad (`nameNormalized`, `cityNormalized`); "jose perez" encuentra "José Antonio Pérez".
- **Ciudades sin duplicados**: si existe "Bogotá" y alguien escribe "bogota", se guarda "Bogotá".
- **Fotos**: se valida el tipo **real** (JPG, PNG o WEBP; no se confía en la extensión), máx. 5 MB; se endereza, se le quitan los metadatos (EXIF/GPS), se reduce a máx. 800×800 y se convierte a WEBP. Se guardan en `backend/uploads/` (fuera de git) y se sirven en `/uploads/...`. Todo pasa por la interfaz `StorageService` (`backend/src/storage/`): para usar S3 o Cloudinary se escribe otra implementación y se cambia en `StorageModule`.
- **Jugadores de prueba**: `npm --prefix backend run db:seed:demo` crea 6 jugadores (3 con cuenta) y muestra sus contraseñas temporales una sola vez. No duplica si se ejecuta de nuevo. No usar en producción.

## 5. Frontend (Angular + SSR)

```bash
cd frontend
npm install
npm start                  # servidor de desarrollo: http://localhost:4200
npm test -- --watch=false  # tests unitarios (Vitest)

# Compilar y ejecutar con SSR (producción)
npm run build
npm run serve:ssr:frontend # http://localhost:4000
```

- **URL de la API**: `src/environments/environment.development.ts` (`http://localhost:3000/api`) y `environment.ts` para producción (`/api`, mismo dominio detrás de un proxy).
- **Estructura**: `core/` (sesión, interceptores, guards, layouts), `shared/` (componentes reutilizables), `features/` (`public`, `auth`, `admin`, `super-admin`, `player`).
- **SSR**: las páginas públicas se renderizan en el servidor (SEO y carga rápida); login, cambio de contraseña y paneles se renderizan solo en el navegador (`src/app/app.routes.server.ts`).
- **Sesión**: el token se guarda en `localStorage` (solo en el navegador). Ante un 401 se cierra la sesión y se vuelve al login; con contraseña temporal solo se puede ir a "Cambiar contraseña".

| Ruta | Acceso |
|---|---|
| `/`, `/jugadores`, `/jugadores/:id` | Público (SSR; la búsqueda queda en la URL: `/jugadores?q=jose&ciudad=Bogotá&categoria=PRIMERA&pagina=2`) |
| `/torneos`, `/torneos/:id` | Público (SSR): filtro `?estado=en-curso\|proximos\|finalizados`; pestaña de fase `?fase=2`; cuadro por columnas en computador y por rondas en celular |
| `/super-admin/torneos`, `/super-admin/torneos/nuevo`, `/super-admin/torneos/:id` | SUPER_ADMIN: listado, asistente de 4 pasos y gestión (estado, datos, formato, fixture y ajuste de grupos) |
| `/admin/torneos`, `/admin/torneos/:id/inscripciones` | ADMIN y SUPER_ADMIN: inscripciones con siembra y, con hándicap, categoría (la distancia sale sola) |
| `/login` | Sin sesión |
| `/cambiar-contrasena` | Con sesión |
| `/admin/**` | ADMIN y SUPER_ADMIN |
| `/super-admin/**` | Solo SUPER_ADMIN |
| `/mi-perfil` | Solo PLAYER |

### Diseño ("Tres Bolas" + glassmorfismo)

Todo el diseño se ajusta desde **dos archivos**:

- `frontend/src/styles/_tokens.scss` → colores (bola roja, amarilla, paño verde azulado, tinta), tipografías (**Manrope** títulos, **Inter** texto), espaciados, radios, sombras, breakpoints y las variables del vidrio (`--glass-*`) y de las manchas de fondo (`--blob-*`).
- `frontend/src/styles/_glass.scss` → la clase/mixin `.glass` (y `.glass--strong`, `.solid`).

Reglas del efecto vidrio:
- Vidrio en navbar, menú lateral, tarjetas, modales y login. Tablas, listados largos y estadísticas usan superficie **sólida** (`.solid`, `.table-wrap`, `.stat`) para leerse perfectamente.
- Blur de 8 px en celular y 16 px en escritorio (rendimiento).
- Fallbacks: fondo casi sólido si el navegador no soporta `backdrop-filter`, con `prefers-reduced-transparency` o en modo de alto contraste; sin animaciones con `prefers-reduced-motion`.
- Para **quitar el efecto** en toda la app: añade la clase `no-glass` al `<html>` o pon `--glass-blur: 0px` y opacidades a 1 en `_tokens.scss`.
- Contraste WCAG AA: el amarillo y el verde azulado claros son solo decorativos; para texto se usan sus variantes oscuras (`--color-yellow-ink`, `--color-teal-strong`).

### Torneos

**Formato configurable** (`Tournament.config`): reglas generales (distancia, límite de entradas, empate, puntos, desempates, hándicap) y una lista de fases, cada una con sus parámetros y reglas propias opcionales. Hoy se admite: `[GRUPOS o TODOS_CONTRA_TODOS]` seguida opcionalmente de `ELIMINACION`, o una `ELIMINACION` sola. Plantillas: `GET /api/tournaments/templates`. Validación con resumen: `POST /api/tournaments/validate-config`.

Ejemplo "4 grupos de 4, clasifican 2, cuartos, semifinal y final":

```json
{
  "version": 1,
  "rules": { "distance": 30, "inningsLimit": 50, "allowDraws": true,
             "points": { "win": 2, "draw": 1, "loss": 0 },
             "tiebreakers": ["POINTS", "HEAD_TO_HEAD", "GENERAL_AVERAGE", "HIGH_RUN"],
             "handicap": false },
  "phases": [
    { "type": "GRUPOS", "name": "Fase de grupos", "groups": { "mode": "GROUP_COUNT", "value": 4 },
      "legs": 1, "qualifiersPerGroup": 2, "bestRanked": null },
    { "type": "ELIMINACION", "name": "Fase final", "entrants": 8, "pairing": "GROUP_CROSS",
      "thirdPlaceMatch": false, "overrides": { "distance": 35 } }
  ]
}
```

**Qué se puede hacer en cada estado**

| Acción | BORRADOR | PROGRAMADO | EN_CURSO | FINALIZADO |
|---|---|---|---|---|
| Visible al público | ❌ | ✅ (Próximos) | ✅ | ✅ |
| Editar datos generales | ✅ | ✅ | ✅ | ❌ |
| Editar formato | ✅ (descarta el fixture) | ❌ | ❌ | ❌ |
| Inscribir / retirar / siembra (ADMIN+) | ✅ (descarta el fixture) | ❌ | ❌ | ❌ |
| Hándicap: cambiar la categoría de un inscrito que no ha jugado (ADMIN+) | ✅ | ✅ | ✅ | ❌ |
| Hándicap: tabla de distancias (SUPER_ADMIN), hasta la primera partida jugada | ✅ | ✅ | ✅ | ❌ |
| Con turnos: inscribir / cambiar de turno (ADMIN+), solo en turnos sin sortear | ✅ | ✅ | ✅ | ❌ |
| Horarios de grupos: crear / editar / eliminar turnos (SUPER_ADMIN) | ✅ | ✅ | ✅ | ❌ |
| Sortear grupos de un turno (ADMIN+), mientras ninguna partida del turno empezó | ✅ | ✅ | ✅ | ❌ |
| Generar / regenerar fixture, mover jugadores entre grupos | ✅ | ✅ sin partidas jugadas | ❌ | ❌ |
| Generar cuadro (eliminación con "los que clasifiquen", ADMIN+) | ✅ | ✅ | ✅ sin partidas de eliminación jugadas | ❌ |
| Eliminar torneo | ✅ | ✅ | ❌ | ❌ |

Cambios de estado (SUPER_ADMIN): BORRADOR → PROGRAMADO (requiere fixture) · PROGRAMADO → BORRADOR o EN_CURSO · EN_CURSO → PROGRAMADO (sin partidas jugadas) o FINALIZADO (**todas las partidas finalizadas**; si no, error indicando cuántas faltan) · FINALIZADO → EN_CURSO (reabrir para corregir).

**Fixture**: grupos repartidos en serpiente por siembra (o al azar sin siembra), todos contra todos por el método del círculo, cuadro con byes para los mejores sembrados y partidas de fases siguientes "por definir" (`1º Grupo A`, `Ganador P3`…), guardadas en la tabla `match_slots`.

**Ronda de ajuste**: cuando los que entran a un cuadro no son potencia de 2, los mejores sembrados pasan directo (bye) y la primera ronda se llama **"Ronda de ajuste"**. Con Q clasificados: cuadro B = potencia de 2 ≥ Q, directos = B − Q, juegan el ajuste 2Q − B (123 → 5 directos a la ronda de 64 y 118 juegan 59 partidas, siembras 6‑123 … 64‑65). Los torneos guardados antes conservan los nombres de sus rondas hasta que se regenera el fixture.

**Turnos (horarios de grupos)**: para torneos grandes, el SUPER_ADMIN crea turnos (día, hora y mesas de cada sede) en Gestión → Fixture → "Horarios de grupos". Requiere que la primera fase sea de grupos por "jugadores por grupo" y, si sigue una eliminación, que sea con "los que clasifiquen". El primer turno recibe a los que ya estaban inscritos; después cada inscripción lleva su turno. "Generar fixture" crea solo las fases, y en Inscripciones el ADMIN **sortea los grupos de cada turno** con sus inscritos:
- los grupos se numeran globalmente (Grupo 1, 2, 3…) en orden cronológico de los turnos;
- cada grupo recibe una mesa del turno; si hay más grupos que mesas, se reparten de forma equilibrada (dos grupos en la misma mesa, uno después del otro) y el panel lo avisa ("10 grupos y 8 mesas: 2 grupos comparten mesa…");
- las partidas toman la hora del turno y la mesa del grupo.

Un turno se puede volver a sortear mientras ninguna de sus partidas haya empezado. Sortear o cambiar la hora de un turno nunca cambia los números de grupo de un turno que ya empezó: si lo haría, se rechaza (`GROUP_NUMBERS_LOCKED`). Al volver a sortear se puede "mantener la cantidad de grupos", y así no se renumera nada. "Generar cuadro" se habilita cuando todos los turnos con inscritos están sorteados. Las vistas (pública y panel) muestran los grupos en una sección por turno ("Jueves 20 de noviembre · 2:00 p. m.") con la mesa de cada grupo.

**Entran los que clasifiquen** (`"entrants": "AUTO"`, solo en una eliminación por ranking después de grupos): el cuadro se arma con Σ por grupo de min(clasificados por grupo, jugadores elegibles del grupo), más los "mejores N.º". Si hay retiros en los grupos, **Generar cuadro** (`POST /api/admin/tournaments/:id/knockout`, ADMIN+, en Partidas y resultados) rehace solo la eliminación con el número real; se puede mientras no haya partidas de eliminación en juego o jugadas, y se pierde la programación de esas partidas. Después, un lugar sin jugador queda vacante y su rival gana por W.O. Las tablas muestran la columna **Observación**: "Directo a ronda de 64", "Ronda de ajuste" o "Eliminado" cuando termina la fase de grupos.

**Torneos de demostración**: `npm --prefix backend run db:seed:tournaments` (crea 16 jugadores de prueba y dos torneos; no duplica).

### Partidas y resultados

Panel → **Partidas y resultados** (ADMIN y SUPER_ADMIN): elige el torneo y verás sus partidas con filtros por fase, grupo, estado y mesa.

- **Programar** (torneo PROGRAMADO o EN CURSO): fecha/hora (hora de Colombia) y mesa.
- **En juego** (solo EN CURSO): se destaca en la página pública. No se permiten dos partidas en la misma mesa ni un jugador en dos partidas a la vez.
- **Cargar resultado** (solo EN CURSO): quién salió con la **bola blanca** (lo define el arrime y lo anota el juez), y de cada jugador carambolas, **entradas**, mayor serie y **la entrada en que la hizo**. Se valida en vivo y **el ganador se calcula solo**:
  - Gana el primero que llega a su distancia.
  - **Contrasalida** (se configura por fase; por defecto sí en grupos y liga, no en eliminación): si la blanca llega, la amarilla tiene una última entrada para igualar; si iguala es empate. Sin contrasalida la amarilla termina con una entrada menos, por eso las entradas se guardan por jugador y los promedios son exactos. El formulario sugiere las entradas de la amarilla.
  - Si se llega al límite de entradas, gana el de mayor puntaje.
  - En eliminación no hay empate: si terminan igualados se cargan **tiros de desempate**, que no cuentan para los promedios.
- **Hándicap por categoría**: cada jugador tiene su categoría en la ficha (de menor a mayor: Especial, Tercera, Segunda, Segunda Ascenso, Primera, Élite; pública, con filtro en `/jugadores` y en el ranking). En un torneo con hándicap la distancia de cada inscrito **sale siempre de su categoría y de la tabla del torneo** (por defecto 18, 20, 22, 24, 26, 28; el SUPER_ADMIN la ajusta en Gestión → Formato **hasta que se juega la primera partida**). Al inscribir, el ADMIN confirma la categoría (si la ficha no tenía, se le guarda); la categoría de un inscrito se puede cambiar mientras ese jugador no haya jugado.
- **Ventaja**: ventaja de cada jugador = (distancia más alta de los dos) − (su distancia). Puntaje = carambolas + ventaja; se muestra así: `12 (+5) = 17`. La ventaja nunca cuenta para las estadísticas.
- **W.O.**: gana el rival y no cuenta para carambolas, entradas ni promedios (sí para puntos).
- **Check-in del día** (Inscripciones → *Check-in*, torneo PROGRAMADO o EN CURSO; pantalla pensada para el celular): por turno, buscar al jugador y marcarlo **Presente** o **Ausente** (la ✕ lo deja otra vez "sin confirmar"), con el contador "10/14 presentes".
  - **Marcar el resto como ausentes y cerrar**: muestra antes a quiénes y qué partidas cambian. Se puede reabrir (los ausentes siguen ausentes).
  - El **sorteo** deja fuera a los ausentes; los "sin confirmar" sí entran (el sorteo lo avisa).
  - **Ausente después del sorteo**: sus rivales ganan por **W.O. automático** ("No se presentó"), con vista previa. Cuenta para PJ/PP del ausente, que va al final de la tabla, no clasifica y queda con la posición **"No se presentó"**. Si al final llega, se marca Presente y las partidas que no se jugaron vuelven a quedar pendientes.
  - Quien ya jugó una partida no se puede marcar ausente: para eso está *Retirar del torneo*. Cada cambio queda en la auditoría de inscripciones.
  - Un W.O. automático no es una partida "jugada": no bloquea volver a borrador, la tabla de distancias ni la categoría del rival.
- **Retiro con el torneo en curso** (Inscripciones → *Retirar del torneo*, con vista previa de lo que cambia):
  - Sus partidas pendientes de grupos las gana el rival.
  - Si ya había clasificado y la eliminación **no empezó**, el siguiente de su grupo ocupa su lugar y se recalculan los mejores terceros.
  - Si la eliminación ya empezó, su rival avanza.
- **Corregir / anular**: se permite si no cambia partidas ya jugadas. Si las cambia, el sistema avisa cuáles son y hay que anular hacia atrás (final → semifinal → …).
- **Auditoría**: cada carga, corrección, W.O. o anulación queda en el historial de la partida, con el usuario y la fecha.
- **Tablas de posiciones**: se calculan al vuelo con los criterios de desempate del formato, en orden. Si un empate sobrevive a todos los criterios, el panel lo avisa y un ADMIN fija el orden (sorteo o partida extra) con una nota. Mientras tanto, los lugares que dependen de ese orden quedan "por definir".
- Al terminar un grupo o una partida, los lugares "por definir" (`1º Grupo A`, `Ganador P3`, mejores terceros…) se completan solos.

**Datos de prueba grandes** (solo desarrollo): `npm --prefix backend run db:seed:demo-grande` borra los torneos de una corrida anterior y crea:
- 125 jugadores de prueba con categoría (12 con cuenta PLAYER; las contraseñas temporales se muestran en la consola). Si ya existen, **se reutilizan** (pueden estar en torneos creados a mano) y solo se les pone la categoría;
- **"Abierto de Prueba – Turnos"**: 113 jugadores en 3 turnos y todos los grupos jugados (con empates, un W.O. y un retiro). Cuadro generado y ronda de ajuste a medio jugar, con una partida en juego;
- **"Copa Hándicap"**: 16 jugadores de las 6 categorías, con la tabla de distancias por categoría (18–28) y partidas que decide la ventaja;
- **"Torneo de Prueba – Sorteo"**: programado, con 3 turnos sin sortear y el check-in del primer turno a medias (10 presentes, 2 ausentes y 2 sin confirmar), para probar el cierre del check-in y el sorteo.

Al final verifica unas 900 condiciones: tablas, estadísticas, hándicap, numeración de grupos y ronda de ajuste. `db:verify:demo-grande` solo verifica. Tarda ~1 minuto y no toca el `dist/` del servidor de desarrollo.

**Resultados de demostración**: `npm --prefix backend run db:seed:results` carga en la Copa Demo:

- los 24 partidos de grupos (con un empate y un W.O.);
- los 4 cuartos (uno con desempate);
- la semifinal P5 **en juego** en la mesa 1.

Requiere haber corrido antes `db:seed:tournaments`.

### Sedes, portada, planillas y mesa de control

- **Sedes**: un torneo puede jugarse en varios clubes, cada uno con su cantidad de mesas. Se configuran en el asistente o en la gestión del torneo. Al programar una partida se elige la sede y la mesa. "Mesa ocupada" compara sede y mesa.
- **Portada**: imagen pública del torneo (banner). Solo el SUPER_ADMIN la sube o la quita. Se convierte a WEBP de hasta 1400×800.
- **Foto de la planilla**: al cargar un resultado, el ADMIN puede adjuntar la foto de la planilla firmada o del marcador. Es **privada**: solo se ve en el panel y queda en el historial de la partida.
- **Mesa de control** (`/admin`): indicadores, mesas por sede, partidas en juego y partidas listas para llamar a una mesa (pide confirmación antes de ponerlas en juego).
- **Tabla general** de la fase de grupos: en el detalle público, el selector "Por grupos / Tabla general" muestra a todos los jugadores en una sola tabla.
- **Clasificación entre grupos**: primero la posición en el grupo (todos los 1º, luego los 2º…), después los criterios de desempate del formato, con **puntos totales** aunque los grupos tengan distinto tamaño. Un empate que decide quién clasifica queda "por definir" hasta que un ADMIN fija el orden.

### Estadísticas y ranking

Todo es público (con SSR para buscadores) y pensado primero para celular.

- **Perfil del jugador** (`/jugadores/:id`) y **Mi perfil** del PLAYER:
  - PJ, PG, PE, PP, % de victorias, carambolas, entradas, **promedio general** (carambolas ÷ entradas) y títulos.
  - **Mejor promedio particular** (el mejor promedio en una sola partida) y **mayor serie**, con el rival y el torneo.
  - Gráfico de la evolución del promedio por torneo.
  - Torneos jugados con su **posición final** (campeón, subcampeón, semifinal, eliminado en grupos, retirado…) y sus números en cada torneo.
  - Historial de partidas paginado, filtrable por torneo (`?torneo=&pagina=`).
- **Cara a cara** (`/jugadores/:id/comparar?con=:otro`, botón "Comparar con…" en el perfil): victorias de cada uno y sus estadísticas solo en esos enfrentamientos.
- **Ranking** (`/ranking?tipo=promedio|particular|serie&torneo=&ciudad=`): mejores promedios generales, mejores promedios en una partida y mayores series (una fila por jugador con su mejor marca).
  - El ranking de promedio general exige un mínimo de partidas **con números**: `RANKING_MIN_MATCHES` (por defecto 5) y `RANKING_MIN_MATCHES_TOURNAMENT` (por defecto 3, al filtrar por torneo) en el `.env`.
- **Qué cuenta**: lo mismo que en las tablas de posiciones. Los W.O. y los retiros cuentan para PJ/PG/PP, pero **no** para carambolas, entradas, promedio ni serie. La ventaja del hándicap y los tiros de desempate nunca cuentan.
- La posición final de cada jugador en cada torneo se guarda y se recalcula sola después de cada resultado. Si actualizas una base que ya tenía torneos, ejecuta una vez `npm --prefix backend run db:backfill-placements`.

## Despliegue (producción)

- Define `NODE_ENV=production`. Swagger queda **desactivado** salvo que pongas `SWAGGER_ENABLED=true`.
- Usa un `JWT_SECRET` propio de ese entorno (largo y aleatorio) y contraseñas distintas a las de desarrollo.
- Ajusta `CORS_ORIGIN` al dominio real del frontend (admite varios separados por coma).
- Aplica las migraciones con `npm run db:deploy` (nunca `migrate dev` en producción). Si la base ya tenía torneos al llegar la migración de posiciones finales, ejecuta una vez `npm run db:backfill-placements`.
- **Proxy / balanceador ("trust proxy")**: si el backend está detrás de un proxy inverso o balanceador (Nginx, Traefik, un load balancer del proveedor cloud, Cloudflare…), todas las peticiones llegan con la IP del proxy. Sin configurarlo, el límite de intentos de login por IP bloquearía a **todos** los usuarios a la vez. Configura la variable `TRUST_PROXY` para que Express lea la IP real de la cabecera `X-Forwarded-For`:
  - `TRUST_PROXY=1` → hay exactamente **un** proxy delante (lo más habitual).
  - `TRUST_PROXY=2` → dos saltos (p. ej. Cloudflare + Nginx).
  - También acepta los valores de Express como `loopback` o una lista de IPs/subredes de confianza.
  - **No** pongas `TRUST_PROXY=true` si la API es accesible directamente desde internet: cualquiera podría falsificar `X-Forwarded-For` y saltarse el límite.
- El límite de intentos se guarda en memoria: si se ejecutan varias instancias del backend, cada una cuenta por separado (para compartirlo haría falta un almacenamiento como Redis).
- **SSR del frontend**: Angular valida el dominio de las peticiones. Agrega tu dominio en `security.allowedHosts` de `frontend/angular.json` (o la variable `NG_ALLOWED_HOSTS`) y ajusta `apiUrl` en `frontend/src/environments/environment.ts` si la API no está en el mismo dominio bajo `/api`.

## Pendientes antes de producción

- [ ] **Migrar la sesión a cookie `httpOnly` con protección CSRF.** Hoy el JWT se guarda en `localStorage` y se envía como `Authorization: Bearer`; un ataque XSS podría leerlo. Con cookie `httpOnly` + `Secure` + `SameSite` el JavaScript no puede acceder al token. Implica: que el backend emita/borre la cookie (login, cambio de contraseña, nuevo endpoint de logout), que `JwtAuthGuard` lea el token de la cookie (manteniendo Bearer para Swagger si se desea), CORS con `credentials: true`, protección CSRF (token doble o cabecera personalizada verificada en el backend) y quitar `localStorage` del frontend (`core/auth/session-storage.ts`).
- [ ] **Fotos subidas (`backend/uploads/`)**: en producción deben guardarse en un **volumen persistente con copia de seguridad**, o migrar a **S3/Cloudinary** (implementando otro `StorageService`), para no perderlas en un redespliegue. Ajustar `UPLOADS_DIR` y `PUBLIC_UPLOADS_URL`.
- [ ] Revisar `TRUST_PROXY`, `CORS_ORIGIN`, `allowedHosts` y secretos propios del entorno (ver "Despliegue").

## Próximos pasos

Hoja de ruta propuesta por el equipo:

- **Marcador táctil de mesa** en pantalla completa, con reloj de tiro (shot clock) de 40 segundos.
- **Carambolas en vivo** con WebSockets o SSE, para seguir la partida en tiempo real.
- **Overlays para OBS Studio**, para transmitir partidas en streaming.

Pendiente acordado:

- Que el SUPER_ADMIN pueda cambiar desde el panel el mínimo de partidas del ranking (hoy son variables de entorno).
