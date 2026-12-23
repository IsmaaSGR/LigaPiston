-- ========================================================
-- Base de Datos: liga_futbol (Liga Fútbol Sala)
-- ========================================================

SET NAMES utf8mb4;
CREATE DATABASE IF NOT EXISTS liga_futbol CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE liga_futbol;

-- Desactivar temporalmente foreign keys para recreación limpia
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS eventos;
DROP TABLE IF EXISTS alineaciones;
DROP TABLE IF EXISTS partidos;
DROP TABLE IF EXISTS jornadas;
DROP TABLE IF EXISTS clasificacion;
DROP TABLE IF EXISTS equipo_jugadores;
DROP TABLE IF EXISTS equipos;
DROP TABLE IF EXISTS votos_tierlist_sustitutos;
DROP TABLE IF EXISTS votos_tierlist_sustitutos_borrador;
DROP TABLE IF EXISTS envios_tierlist_sustitutos;
DROP TABLE IF EXISTS votos_tierlist_borrador;
DROP TABLE IF EXISTS envios_tierlist;
DROP TABLE IF EXISTS votos_tierlist;
DROP TABLE IF EXISTS tierlist_estado;
DROP TABLE IF EXISTS participante;
DROP TABLE IF EXISTS sustitutos;
DROP TABLE IF EXISTS jugadores;

SET FOREIGN_KEY_CHECKS = 1;

-- 1. Jugadores y Sustitutos
CREATE TABLE jugadores (
    id_jugador    INT AUTO_INCREMENT PRIMARY KEY,
    nombre        VARCHAR(50) NOT NULL UNIQUE,
    foto_url      VARCHAR(255) NULL,
    foto_blob     LONGBLOB NULL,       -- Foto almacenada en la base de datos (opción B: almacenamiento en BBDD)
    foto_mime     VARCHAR(50) NULL,    -- MIME type de la foto almacenada
    rol           ENUM('CAMPO','PORTERO') NOT NULL DEFAULT 'CAMPO', -- Solo los porteros pueden ir a la tier PORTERO
    tier          ENUM('1','2','3','4','5','6') NULL,
    posicion_tier TINYINT NULL,
    goles         INT NOT NULL DEFAULT 0,
    asistencias   INT NOT NULL DEFAULT 0,
    amarillas     INT NOT NULL DEFAULT 0,
    rojas         INT NOT NULL DEFAULT 0,
    mvp           INT NOT NULL DEFAULT 0,
    clave_votacion  VARCHAR(20) NULL,     -- Clave de un solo uso para votar la tierlist
    voto_completado TINYINT(1) NOT NULL DEFAULT 0,
    voto_completado_sustitutos TINYINT(1) NOT NULL DEFAULT 0, -- Voto de la tierlist de sustitutos (mismos votantes)
    UNIQUE KEY uq_tier_posicion (tier, posicion_tier),
    UNIQUE KEY uq_jug_clave (clave_votacion),
    CONSTRAINT ck_jug_pos CHECK (posicion_tier IS NULL OR posicion_tier BETWEEN 1 AND 4)
) ENGINE=InnoDB;

CREATE TABLE sustitutos (
    id_sustituto INT AUTO_INCREMENT PRIMARY KEY,
    nombre       VARCHAR(50) NOT NULL UNIQUE,
    foto_url     VARCHAR(255) NULL,
    foto_blob    LONGBLOB NULL,       -- Foto almacenada en la base de datos (opción B: almacenamiento en BBDD)
    foto_mime    VARCHAR(50) NULL,    -- MIME type de la foto almacenada
    rol          ENUM('CAMPO','PORTERO') NOT NULL DEFAULT 'CAMPO', -- Solo los porteros pueden ir a la tier PORTERO
    tier         ENUM('1','2','3','4','5','6') NULL,
    posicion_tier TINYINT NULL,
    goles        INT NOT NULL DEFAULT 0,
    asistencias  INT NOT NULL DEFAULT 0,
    amarillas    INT NOT NULL DEFAULT 0,
    rojas        INT NOT NULL DEFAULT 0,
    mvp          INT NOT NULL DEFAULT 0,
    arbitro      TINYINT(1) NOT NULL DEFAULT 0, -- Si es 1, puede ser asignado como árbitro
    UNIQUE KEY uq_sus_tier_posicion (tier, posicion_tier),
    CONSTRAINT ck_sus_pos CHECK (posicion_tier IS NULL OR posicion_tier BETWEEN 1 AND 4)
) ENGINE=InnoDB;

-- Participantes: personas que pueden ser designadas árbitro sin ser jugadores.
CREATE TABLE participante (
    id_participante INT AUTO_INCREMENT PRIMARY KEY,
    nombre          VARCHAR(80) NOT NULL UNIQUE,
    arbitro         TINYINT(1) NOT NULL DEFAULT 1, -- Si es 1, aparece como candidato a árbitro
    creado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Estado de las tierlists. Una sola fila. Al cerrar, la web pública muestra
-- la tierlist definitiva sin pedir clave. Al resetear la temporada vuelve a abrirse.
CREATE TABLE tierlist_estado (
    id                    TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    jugadores_abierta     TINYINT(1) NOT NULL DEFAULT 1,
    sustitutos_abierta    TINYINT(1) NOT NULL DEFAULT 1,
    jugadores_cerrada_en  DATETIME NULL,
    sustitutos_cerrada_en DATETIME NULL,
    actualizado_en        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT IGNORE INTO tierlist_estado (id) VALUES (1);

CREATE TABLE votos_tierlist (
    id_votante INT NOT NULL,
    id_votado  INT NOT NULL,
    tier       ENUM('1','2','3','4','5','6') NOT NULL,
    posicion   TINYINT NOT NULL,
    PRIMARY KEY (id_votante, id_votado),
    UNIQUE KEY uq_slot (id_votante, tier, posicion),
    CONSTRAINT fk_voto_votante FOREIGN KEY (id_votante) REFERENCES jugadores(id_jugador) ON DELETE CASCADE,
    CONSTRAINT fk_voto_votado  FOREIGN KEY (id_votado)  REFERENCES jugadores(id_jugador) ON DELETE CASCADE,
    CONSTRAINT ck_voto_pos     CHECK (posicion BETWEEN 1 AND 4)
) ENGINE=InnoDB;

-- Tablas de moderación para evitar trolleos antes de pasar a votos_tierlist
CREATE TABLE envios_tierlist (
    id_envio    INT AUTO_INCREMENT PRIMARY KEY,
    id_votante  INT NOT NULL,
    fecha_envio DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    estado      ENUM('PENDIENTE','APROBADO','RECHAZADO') NOT NULL DEFAULT 'PENDIENTE',
    CONSTRAINT fk_envio_votante FOREIGN KEY (id_votante) REFERENCES jugadores(id_jugador) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE votos_tierlist_borrador (
    id_envio   INT NOT NULL,
    id_votado  INT NOT NULL,
    tier       ENUM('1','2','3','4','5','6') NOT NULL,
    posicion   TINYINT NOT NULL,
    PRIMARY KEY (id_envio, id_votado),
    CONSTRAINT fk_vtb_envio FOREIGN KEY (id_envio) REFERENCES envios_tierlist(id_envio) ON DELETE CASCADE,
    CONSTRAINT fk_vtb_votado FOREIGN KEY (id_votado) REFERENCES jugadores(id_jugador) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Tierlist de SUSTITUTOS: la votan los JUGADORES (mismas claves que la tierlist normal)
CREATE TABLE envios_tierlist_sustitutos (
    id_envio    INT AUTO_INCREMENT PRIMARY KEY,
    id_votante  INT NOT NULL,
    fecha_envio DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    estado      ENUM('PENDIENTE','APROBADO','RECHAZADO') NOT NULL DEFAULT 'PENDIENTE',
    CONSTRAINT fk_ets_votante FOREIGN KEY (id_votante) REFERENCES jugadores(id_jugador) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE votos_tierlist_sustitutos_borrador (
    id_envio   INT NOT NULL,
    id_votado  INT NOT NULL,
    tier       ENUM('1','2','3','4','5','6') NOT NULL,
    posicion   TINYINT NOT NULL,
    PRIMARY KEY (id_envio, id_votado),
    CONSTRAINT fk_vtsb_envio  FOREIGN KEY (id_envio)  REFERENCES envios_tierlist_sustitutos(id_envio) ON DELETE CASCADE,
    CONSTRAINT fk_vtsb_votado FOREIGN KEY (id_votado) REFERENCES sustitutos(id_sustituto) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE votos_tierlist_sustitutos (
    id_votante INT NOT NULL,
    id_votado  INT NOT NULL,
    tier       ENUM('1','2','3','4','5','6') NOT NULL,
    posicion   TINYINT NOT NULL,
    PRIMARY KEY (id_votante, id_votado),
    UNIQUE KEY uq_slot_sus (id_votante, tier, posicion),
    CONSTRAINT fk_vts_votante FOREIGN KEY (id_votante) REFERENCES jugadores(id_jugador) ON DELETE CASCADE,
    CONSTRAINT fk_vts_votado  FOREIGN KEY (id_votado)  REFERENCES sustitutos(id_sustituto) ON DELETE CASCADE,
    CONSTRAINT ck_vts_pos     CHECK (posicion BETWEEN 1 AND 4)
) ENGINE=InnoDB;

-- 2. Equipos
CREATE TABLE equipos (
    id_equipo INT AUTO_INCREMENT PRIMARY KEY,
    nombre    VARCHAR(50) NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE equipo_jugadores (
    id_jugador INT PRIMARY KEY,
    id_equipo  INT NOT NULL,
    CONSTRAINT fk_ej_jugador FOREIGN KEY (id_jugador) REFERENCES jugadores(id_jugador) ON DELETE CASCADE,
    CONSTRAINT fk_ej_equipo  FOREIGN KEY (id_equipo)  REFERENCES equipos(id_equipo) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 3. Clasificación
CREATE TABLE clasificacion (
    id_equipo INT PRIMARY KEY,
    pj        INT NOT NULL DEFAULT 0,
    pg        INT NOT NULL DEFAULT 0,
    pe        INT NOT NULL DEFAULT 0,
    pp        INT NOT NULL DEFAULT 0,
    gf        INT NOT NULL DEFAULT 0,
    gc        INT NOT NULL DEFAULT 0,
    dg        INT NOT NULL DEFAULT 0,
    puntos    INT NOT NULL DEFAULT 0,
    CONSTRAINT fk_clas_equipo FOREIGN KEY (id_equipo) REFERENCES equipos(id_equipo) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 4. Jornadas, Partidos y Alineaciones
CREATE TABLE jornadas (
    id_jornada     INT AUTO_INCREMENT PRIMARY KEY,
    numero_jornada INT NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE partidos (
    id_partido      INT AUTO_INCREMENT PRIMARY KEY,
    id_jornada      INT NOT NULL,
    id_local        INT NOT NULL,
    id_visitante    INT NOT NULL,
    id_arbitro      INT NULL,             -- Jugador, sustituto o participante asignado como árbitro
    tipo_arbitro    ENUM('JUGADOR','SUSTITUTO','PARTICIPANTE') NOT NULL DEFAULT 'JUGADOR',
    fecha           DATETIME NULL,
    goles_local     INT NOT NULL DEFAULT 0,
    goles_visitante INT NOT NULL DEFAULT 0,
    clave_acceso    VARCHAR(20) NULL,     -- Clave única/PIN para el árbitro
    minuto_actual   TINYINT UNSIGNED NOT NULL DEFAULT 0, -- Minuto de juego preservado
    estado          ENUM('PENDIENTE','EN_CURSO','PAUSADO','FINALIZADO','CANCELADO') NOT NULL DEFAULT 'PENDIENTE',
    CONSTRAINT fk_p_jornada   FOREIGN KEY (id_jornada)   REFERENCES jornadas(id_jornada) ON DELETE CASCADE,
    CONSTRAINT fk_p_local     FOREIGN KEY (id_local)     REFERENCES equipos(id_equipo),
    CONSTRAINT fk_p_visitante FOREIGN KEY (id_visitante) REFERENCES equipos(id_equipo),
    -- id_arbitro apunta a jugadores o a sustitutos según tipo_arbitro (sin FK única posible)
    KEY idx_p_arbitro (id_arbitro),
    CONSTRAINT ck_p_equipos   CHECK (id_local <> id_visitante)
) ENGINE=InnoDB;

CREATE TABLE alineaciones (
    id_alineacion INT AUTO_INCREMENT PRIMARY KEY,
    id_partido    INT NOT NULL,
    id_equipo     INT NOT NULL,
    id_jugador    INT NULL,
    id_sustituto  INT NULL,
    UNIQUE KEY uq_part_jug (id_partido, id_jugador),
    UNIQUE KEY uq_part_sus (id_partido, id_sustituto),
    CONSTRAINT fk_a_partido FOREIGN KEY (id_partido)   REFERENCES partidos(id_partido) ON DELETE CASCADE,
    CONSTRAINT fk_a_equipo  FOREIGN KEY (id_equipo)    REFERENCES equipos(id_equipo),
    CONSTRAINT fk_a_jug     FOREIGN KEY (id_jugador)   REFERENCES jugadores(id_jugador) ON DELETE CASCADE,
    CONSTRAINT fk_a_sus     FOREIGN KEY (id_sustituto) REFERENCES sustitutos(id_sustituto) ON DELETE CASCADE,
    CONSTRAINT ck_a_uno     CHECK ((id_jugador IS NULL) <> (id_sustituto IS NULL))
) ENGINE=InnoDB;

CREATE TABLE eventos (
    id_evento     INT AUTO_INCREMENT PRIMARY KEY,
    id_partido    INT NOT NULL,
    id_alineacion INT NULL,
    id_equipo     INT NULL,
    tipo          ENUM('GOL','ASISTENCIA','AMARILLA','ROJA','PENALTI','PENALTI_NO_GOL') NOT NULL,
    minuto        TINYINT UNSIGNED NOT NULL,
    CONSTRAINT fk_e_partido FOREIGN KEY (id_partido)    REFERENCES partidos(id_partido) ON DELETE CASCADE,
    CONSTRAINT fk_e_alin    FOREIGN KEY (id_alineacion) REFERENCES alineaciones(id_alineacion) ON DELETE CASCADE,
    CONSTRAINT fk_e_equipo  FOREIGN KEY (id_equipo)     REFERENCES equipos(id_equipo),
    CONSTRAINT ck_e_destino CHECK (id_alineacion IS NOT NULL OR id_equipo IS NOT NULL)
) ENGINE=InnoDB;

-- Cambios durante el partido (jugador que sale / sustituto que entra)
CREATE TABLE sustituciones (
    id_sustitucion     INT AUTO_INCREMENT PRIMARY KEY,
    id_partido         INT NOT NULL,
    id_equipo          INT NOT NULL,
    id_jugador_sale    INT NOT NULL,
    id_sustituto_entra INT NOT NULL,
    minuto             TINYINT UNSIGNED NOT NULL DEFAULT 0,
    creado_en          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_sub_partido FOREIGN KEY (id_partido)         REFERENCES partidos(id_partido) ON DELETE CASCADE,
    CONSTRAINT fk_sub_equipo  FOREIGN KEY (id_equipo)          REFERENCES equipos(id_equipo) ON DELETE CASCADE,
    CONSTRAINT fk_sub_sale    FOREIGN KEY (id_jugador_sale)    REFERENCES jugadores(id_jugador) ON DELETE CASCADE,
    CONSTRAINT fk_sub_entra   FOREIGN KEY (id_sustituto_entra) REFERENCES sustitutos(id_sustituto) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ========================================================
-- Fin del esquema (Base de datos limpia, sin datos ficticios)
-- ========================================================
