-- ========================================================
-- Migración: Tierlist de Sustitutos + flag de árbitro
-- Ejecutar UNA sola vez sobre una base de datos existente.
--   mysql -u root -p2003 < migracion_sustitutos.sql
-- ========================================================

USE liga_futbol;

-- 1. Columnas nuevas en sustitutos (votación + posición en el tier + flag árbitro)
ALTER TABLE sustitutos
  ADD COLUMN posicion_tier TINYINT NULL AFTER tier,
  ADD COLUMN clave_votacion VARCHAR(20) NULL AFTER mvp,
  ADD COLUMN voto_completado TINYINT(1) NOT NULL DEFAULT 0 AFTER clave_votacion,
  ADD COLUMN arbitro TINYINT(1) NOT NULL DEFAULT 0 AFTER voto_completado,
  ADD UNIQUE KEY uq_sus_tier_posicion (tier, posicion_tier),
  ADD UNIQUE KEY uq_sus_clave (clave_votacion),
  ADD CONSTRAINT ck_sus_pos CHECK (posicion_tier IS NULL OR posicion_tier BETWEEN 1 AND 4);

-- 2. El árbitro de un partido puede ser un jugador o un sustituto
--    (se elimina la FK a jugadores porque ahora id_arbitro apunta a una de las dos tablas)
ALTER TABLE partidos
  ADD COLUMN tipo_arbitro ENUM('JUGADOR','SUSTITUTO') NOT NULL DEFAULT 'JUGADOR' AFTER id_arbitro;

ALTER TABLE partidos
  DROP FOREIGN KEY fk_p_arbitro;

-- 3. Tierlist de sustitutos: espejo de las tablas de jugadores
CREATE TABLE envios_tierlist_sustitutos (
    id_envio    INT AUTO_INCREMENT PRIMARY KEY,
    id_votante  INT NOT NULL,
    fecha_envio DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    estado      ENUM('PENDIENTE','APROBADO','RECHAZADO') NOT NULL DEFAULT 'PENDIENTE',
    CONSTRAINT fk_ets_votante FOREIGN KEY (id_votante) REFERENCES sustitutos(id_sustituto) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE votos_tierlist_sustitutos_borrador (
    id_envio   INT NOT NULL,
    id_votado  INT NOT NULL,
    tier       ENUM('1','2','3','4','5','PORTERO') NOT NULL,
    posicion   TINYINT NOT NULL,
    PRIMARY KEY (id_envio, id_votado),
    CONSTRAINT fk_vtsb_envio  FOREIGN KEY (id_envio)  REFERENCES envios_tierlist_sustitutos(id_envio) ON DELETE CASCADE,
    CONSTRAINT fk_vtsb_votado FOREIGN KEY (id_votado) REFERENCES sustitutos(id_sustituto) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE votos_tierlist_sustitutos (
    id_votante INT NOT NULL,
    id_votado  INT NOT NULL,
    tier       ENUM('1','2','3','4','5','PORTERO') NOT NULL,
    posicion   TINYINT NOT NULL,
    PRIMARY KEY (id_votante, id_votado),
    UNIQUE KEY uq_slot_sus (id_votante, tier, posicion),
    CONSTRAINT fk_vts_votante FOREIGN KEY (id_votante) REFERENCES sustitutos(id_sustituto) ON DELETE CASCADE,
    CONSTRAINT fk_vts_votado  FOREIGN KEY (id_votado)  REFERENCES sustitutos(id_sustituto) ON DELETE CASCADE,
    CONSTRAINT ck_vts_pos     CHECK (posicion BETWEEN 1 AND 4)
) ENGINE=InnoDB;
