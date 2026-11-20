# Cómo contribuir

Guía corta para quienes trabajan en este repositorio, sean personas o agentes de IA. La guía técnica completa está en [CLAUDE.md](CLAUDE.md): léela antes de cambiar el motor de torneos, los permisos o los resultados.

## Flujo de trabajo

El proyecto lo trabaja una sola persona, **directo en la rama `main`**: no se crean ramas ni Pull Requests.

1. Trabaja en `main`. Haz commits pequeños y separados por tema, con el mensaje en español (`feat(backend): ...`, `fix(frontend): ...`).
2. Antes de cada commit, pasa la lista de verificación de abajo.
3. Haz el commit en `main`, pero **no hagas push** hasta que el dueño del proyecto lo revise y lo apruebe.
4. Con la aprobación, haz `git push origin main`.

## Antes de cada commit (obligatorio)

- [ ] **El build de producción pasa**, en los dos proyectos:
  ```bash
  npm --prefix backend run build
  npm --prefix frontend run build
  ```
  Los tests no revisan el presupuesto de estilos; solo el build lo hace. Una hoja de estilos de componente que pasa de 8 kB rompe el build de producción.
- [ ] Pasan los tests y el lint:
  ```bash
  npm --prefix backend test
  npm --prefix backend run lint
  npm --prefix backend run test:e2e      # necesita docker compose up + db:seed
  cd frontend && npx ng test --watch=false
  ```
- [ ] Lo nuevo tiene tests: motor puro con tests unitarios y endpoints con un e2e que incluya los permisos.
- [ ] Si cambiaste el esquema de Prisma, incluiste la migración y corriste `npm run prisma:generate`.
- [ ] Revisaste las pantallas cambiadas en el navegador, a ancho de celular (390 px) y de escritorio.

## Configuración local: no la subas

- **No subas `frontend/src/environments/environment.development.ts` con puertos o IPs propios.** Debe apuntar a `http://localhost:3000/api`, el puerto de `.env.example`. Si en tu computador usas otro puerto, cámbialo en tu `.env` (que nunca se sube) y no toques ese archivo en tus commits.
- Tampoco subas `.env`, la carpeta `backend/uploads/` ni enlaces a archivos de tu computador (`file:///C:/Users/...`).

## Decisiones que no se cambian sin consultar

Están documentadas en [CLAUDE.md](CLAUDE.md). Las principales:

- la regla del hándicap (ventaja inicial);
- qué cuenta para promedios y estadísticas;
- cómo se clasifica y se siembra entre grupos: primero la posición en el grupo, luego los criterios del formato, con puntos totales;
- los empates sin resolver nunca se deciden por siembra ni por nombre;
- quién ve cada dato: la foto de la planilla es privada y la portada la gestiona el SUPER_ADMIN.

Si un cambio las toca, consúltalo antes con el dueño del proyecto.
