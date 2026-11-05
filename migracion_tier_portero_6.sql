-- ========================================================
-- Migración: el tier de PORTERO pasa a ser el tier numérico 6
-- (para que Java pueda leerlo como int, igual que el resto)
-- Ejecutar UNA sola vez sobre una base de datos existente.
--   mysql -u root -p2003 < migracion_tier_portero_6.sql
-- ========================================================

USE liga_futbol;

-- 1. Ampliar temporalmente el enum para poder convertir los valores existentes
ALTER TABLE jugadores
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6','PORTERO') NULL;

ALTER TABLE sustitutos
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6','PORTERO') NULL;

ALTER TABLE votos_tierlist
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6','PORTERO') NOT NULL;

ALTER TABLE votos_tierlist_borrador
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6','PORTERO') NOT NULL;

ALTER TABLE votos_tierlist_sustitutos
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6','PORTERO') NOT NULL;

ALTER TABLE votos_tierlist_sustitutos_borrador
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6','PORTERO') NOT NULL;

-- 2. PORTERO pasa a ser el tier numérico 6
UPDATE jugadores SET tier='6' WHERE tier='PORTERO';
UPDATE sustitutos SET tier='6' WHERE tier='PORTERO';
UPDATE votos_tierlist SET tier='6' WHERE tier='PORTERO';
UPDATE votos_tierlist_borrador SET tier='6' WHERE tier='PORTERO';
UPDATE votos_tierlist_sustitutos SET tier='6' WHERE tier='PORTERO';
UPDATE votos_tierlist_sustitutos_borrador SET tier='6' WHERE tier='PORTERO';

-- 3. Dejar solo valores numéricos (1-5 campo, 6 porteros)
ALTER TABLE jugadores
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6') NULL;

ALTER TABLE sustitutos
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6') NULL;

ALTER TABLE votos_tierlist
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6') NOT NULL;

ALTER TABLE votos_tierlist_borrador
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6') NOT NULL;

ALTER TABLE votos_tierlist_sustitutos
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6') NOT NULL;

ALTER TABLE votos_tierlist_sustitutos_borrador
  MODIFY COLUMN tier ENUM('1','2','3','4','5','6') NOT NULL;
