-- Jugadores: búsqueda sin tildes/mayúsculas y foto guardada como clave del StorageService.
-- SQL ajustado a mano para no perder datos (Prisma proponía DROP + ADD).

-- 1) photoUrl → photoKey (renombrar conserva los valores existentes)
ALTER TABLE "players" RENAME COLUMN "photoUrl" TO "photoKey";

-- 2) Columnas normalizadas: se rellenan para filas existentes y luego pasan a NOT NULL.
--    (El backend las mantiene al crear/editar; aquí solo se cubren filas previas.)
ALTER TABLE "players"
  ADD COLUMN "nameNormalized" TEXT,
  ADD COLUMN "cityNormalized" TEXT;

UPDATE "players" SET
  "nameNormalized" = lower(translate("name", 'ÁÀÄÂÃáàäâãÉÈËÊéèëêÍÌÏÎíìïîÓÒÖÔÕóòöôõÚÙÜÛúùüûÑñÇç', 'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc')),
  "cityNormalized" = lower(translate("city", 'ÁÀÄÂÃáàäâãÉÈËÊéèëêÍÌÏÎíìïîÓÒÖÔÕóòöôõÚÙÜÛúùüûÑñÇç', 'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc'));

ALTER TABLE "players"
  ALTER COLUMN "nameNormalized" SET NOT NULL,
  ALTER COLUMN "cityNormalized" SET NOT NULL;

-- 3) Índices: se buscan/filtran las columnas normalizadas
DROP INDEX "players_city_idx";
DROP INDEX "players_name_idx";
CREATE INDEX "players_nameNormalized_idx" ON "players"("nameNormalized");
CREATE INDEX "players_cityNormalized_idx" ON "players"("cityNormalized");
