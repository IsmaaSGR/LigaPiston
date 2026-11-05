-- ========================================================
-- Migración: la tierlist de sustitutos la votan los JUGADORES
-- (los mismos votantes y las mismas claves que la tierlist normal)
-- Ejecutar UNA sola vez sobre una base de datos existente.
--   mysql -u root -p2003 < migracion_sustitutos_votantes.sql
-- ========================================================

USE liga_futbol;

-- 1. Estado de voto independiente para la tierlist de sustitutos.
--    Así un jugador puede votar la normal y la de sustitutos con la misma clave.
ALTER TABLE jugadores
  ADD COLUMN voto_completado_sustitutos TINYINT(1) NOT NULL DEFAULT 0 AFTER voto_completado;

-- 2. El votante de la tierlist de sustitutos pasa a ser un jugador.
ALTER TABLE envios_tierlist_sustitutos
  DROP FOREIGN KEY fk_ets_votante;

ALTER TABLE envios_tierlist_sustitutos
  ADD CONSTRAINT fk_ets_votante FOREIGN KEY (id_votante)
      REFERENCES jugadores(id_jugador) ON DELETE CASCADE;

ALTER TABLE votos_tierlist_sustitutos
  DROP FOREIGN KEY fk_vts_votante;

ALTER TABLE votos_tierlist_sustitutos
  ADD CONSTRAINT fk_vts_votante FOREIGN KEY (id_votante)
      REFERENCES jugadores(id_jugador) ON DELETE CASCADE;

-- 3. Los sustitutos ya no votan: sus columnas de clave dejan de usarse.
ALTER TABLE sustitutos
  DROP COLUMN clave_votacion,
  DROP COLUMN voto_completado;
