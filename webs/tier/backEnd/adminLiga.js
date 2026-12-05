const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('./db');
const tierlistCore = require('./tierlistCore');

const SCHEMA_PATH = path.resolve(__dirname, '../../../schema.sql');
const ESTADOS_PARTIDO = ['PENDIENTE', 'EN_CURSO', 'PAUSADO', 'FINALIZADO', 'CANCELADO'];

async function ensureCanceladoState(connection = pool) {
  const [columnas] = await connection.query("SHOW COLUMNS FROM partidos LIKE 'estado'");
  if (columnas.length === 0) return;
  const tipo = String(columnas[0].Type || '');
  if (tipo.toUpperCase().includes("'CANCELADO'")) return;
  await connection.query(
    "ALTER TABLE partidos MODIFY COLUMN estado ENUM('PENDIENTE','EN_CURSO','PAUSADO','FINALIZADO','CANCELADO') NOT NULL DEFAULT 'PENDIENTE'"
  );
}

// Añade el tipo PARTICIPANTE a partidos.tipo_arbitro en BBDD antiguas.
async function ensureTipoArbitroParticipante(connection = pool) {
  const [columnas] = await connection.query("SHOW COLUMNS FROM partidos LIKE 'tipo_arbitro'");
  if (columnas.length === 0) return;
  const tipo = String(columnas[0].Type || '');
  if (tipo.toUpperCase().includes("'PARTICIPANTE'")) return;
  await connection.query(
    "ALTER TABLE partidos MODIFY COLUMN tipo_arbitro ENUM('JUGADOR','SUSTITUTO','PARTICIPANTE') NOT NULL DEFAULT 'JUGADOR'"
  );
}

// Crea la tabla participante si la BBDD activa es anterior a esta funcionalidad.
async function ensureParticipanteTable(connection = pool) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS participante (
      id_participante INT AUTO_INCREMENT PRIMARY KEY,
      nombre          VARCHAR(80) NOT NULL UNIQUE,
      arbitro         TINYINT(1) NOT NULL DEFAULT 1,
      creado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

// Registro de cambios (jugador que sale / sustituto que entra) durante un partido.
async function ensureSustitucionesTable(connection = pool) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS sustituciones (
      id_sustitucion  INT AUTO_INCREMENT PRIMARY KEY,
      id_partido      INT NOT NULL,
      id_equipo       INT NOT NULL,
      id_jugador_sale INT NOT NULL,
      id_sustituto_entra INT NOT NULL,
      minuto          TINYINT UNSIGNED NOT NULL DEFAULT 0,
      creado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_sub_partido FOREIGN KEY (id_partido) REFERENCES partidos(id_partido) ON DELETE CASCADE,
      CONSTRAINT fk_sub_equipo  FOREIGN KEY (id_equipo)  REFERENCES equipos(id_equipo) ON DELETE CASCADE,
      CONSTRAINT fk_sub_sale    FOREIGN KEY (id_jugador_sale) REFERENCES jugadores(id_jugador) ON DELETE CASCADE,
      CONSTRAINT fk_sub_entra   FOREIGN KEY (id_sustituto_entra) REFERENCES sustitutos(id_sustituto) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

// Añade la columna rol (CAMPO/PORTERO) a jugadores y sustitutos en BBDD antiguas.
async function ensureRolColumn(connection, tabla) {
  const [columnas] = await connection.query(`SHOW COLUMNS FROM \`${tabla}\` LIKE 'rol'`);
  if (columnas.length > 0) return;
  await connection.query(
    `ALTER TABLE \`${tabla}\` ADD COLUMN rol ENUM('CAMPO','PORTERO') NOT NULL DEFAULT 'CAMPO' AFTER foto_url`
  );
}

async function ensureRoles(connection = pool) {
  await ensureRolColumn(connection, 'jugadores');
  await ensureRolColumn(connection, 'sustitutos');
}

async function ensureSchemaUpgrades(connection = pool) {
  await ensureParticipanteTable(connection);
  await ensureSustitucionesTable(connection);
  await ensureCanceladoState(connection);
  await ensureTipoArbitroParticipante(connection);
  await ensureRoles(connection);
  await tierlistCore.ensureTierlistEstado(connection);
}

function readSchemaSql() {
  return fs.readFileSync(SCHEMA_PATH, 'utf8');
}

function splitSqlStatements(sql) {
  // Remove comments and split on semicolons, keeping it simple for our schema file.
  const lines = sql.split(/\r?\n/);
  const cleaned = [];
  for (let line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('--')) continue;
    cleaned.push(line);
  }
  const joined = cleaned.join('\n');
  return joined
    .split(';')
    .map(s => s.trim())
    .filter(s => s.length > 0);
}

async function ensureDatabaseExists(dbName) {
  if (!/^[a-zA-Z0-9_]+$/.test(dbName)) throw new Error('Nombre de base de datos inválido.');
  const conn = await pool.getPool().getConnection();
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } finally {
    conn.release();
  }
}

async function applySchemaToDatabase(dbName) {
  if (!/^[a-zA-Z0-9_]+$/.test(dbName)) throw new Error('Nombre de base de datos inválido.');
  await ensureDatabaseExists(dbName);
  const schema = readSchemaSql();
  // Remove CREATE DATABASE/USE lines; we'll execute against target db.
  const filtered = schema
    .replace(/CREATE DATABASE[\s\S]*?;/gi, '')
    .replace(/USE\s+[^;]+;/gi, '');
  const statements = splitSqlStatements(filtered);

  // Use a dedicated connection with multipleStatements for safety on schema chunks.
  const mysql = require('mysql2/promise');
  const base = pool.baseConfig();
  const conn = await mysql.createConnection({ ...base, database: dbName, multipleStatements: true });
  try {
    for (const stmt of statements) {
      await conn.query(stmt);
    }
  } finally {
    await conn.end();
  }
}

const RESET_KEEP_TABLES = new Set(['jugadores', 'sustitutos']);

function schemaCreateStatements() {
  const schema = readSchemaSql()
    .replace(/CREATE DATABASE[\s\S]*?;/gi, '')
    .replace(/USE\s+[^;]+;/gi, '');
  return splitSqlStatements(schema)
    .filter(stmt => /^CREATE\s+TABLE/i.test(stmt));
}

function createTableName(stmt) {
  const match = stmt.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([a-zA-Z0-9_]+)`?/i);
  return match ? match[1].toLowerCase() : null;
}

// Reset de temporada: conserva SOLO el roster (jugadores y sustitutos) con
// nombre/foto, y vacía todo lo demás: equipos, calendario, partidos, eventos,
// alineaciones, clasificación, votos y claves. Las estadísticas/tiers de los
// jugadores vuelven a cero porque pertenecen a la temporada.
async function resetSeasonDatabase(dbName) {
  if (!/^[a-zA-Z0-9_]+$/.test(dbName)) throw new Error('Nombre de base de datos inválido.');
  await ensureDatabaseExists(dbName);

  const mysql = require('mysql2/promise');
  const base = pool.baseConfig();
  const conn = await mysql.createConnection({ ...base, database: dbName, multipleStatements: true });
  try {
    const [tableRows] = await conn.query('SHOW TABLES');
    const tables = tableRows.map(row => String(Object.values(row)[0]));
    const existing = new Set(tables.map(t => t.toLowerCase()));

    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of tables) {
      if (!RESET_KEEP_TABLES.has(table.toLowerCase())) {
        await conn.query(`DROP TABLE IF EXISTS \`${table}\``);
      }
    }

    // Vuelve a crear todas las tablas que no se conservan (y las que falten).
    for (const stmt of schemaCreateStatements()) {
      const table = createTableName(stmt);
      if (!table) continue;
      if (RESET_KEEP_TABLES.has(table) && existing.has(table)) continue;
      await conn.query(stmt);
    }

    // Limpia los datos de temporada del roster conservado.
    if (existing.has('jugadores')) {
      await conn.query(`
        UPDATE jugadores
        SET tier = NULL,
            posicion_tier = NULL,
            goles = 0,
            asistencias = 0,
            amarillas = 0,
            rojas = 0,
            mvp = 0,
            clave_votacion = NULL,
            voto_completado = 0,
            voto_completado_sustitutos = 0
      `);
    }
    if (existing.has('sustitutos')) {
      await conn.query(`
        UPDATE sustitutos
        SET tier = NULL,
            posicion_tier = NULL,
            goles = 0,
            asistencias = 0,
            amarillas = 0,
            rojas = 0,
            mvp = 0
      `);
    }

    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    await conn.end();
  }
}

function roundRobinRounds(teamIds) {
  // For 4 teams returns 3 jornadas: each jornada has 2 matches, all pairings once.
  const [t1, t2, t3, t4] = teamIds;
  return [
    [[t1, t2], [t3, t4]],
    [[t1, t3], [t2, t4]],
    [[t1, t4], [t2, t3]],
  ];
}

function buildSchedule(teamIds, totalJornadas) {
  if (teamIds.length !== 4) throw new Error('Se requieren exactamente 4 equipos.');
  if (![12, 15, 18].includes(Number(totalJornadas))) throw new Error('Las jornadas deben ser 12, 15 o 18.');
  const baseRounds = roundRobinRounds(teamIds);
  const jornadas = [];
  for (let j = 1; j <= Number(totalJornadas); j++) {
    const cycleIndex = Math.floor((j - 1) / 3); // 0-based cycle
    const roundIndex = (j - 1) % 3;
    const swapHomeAway = cycleIndex % 2 === 1; // alternate home/away each cycle
    const pairs = baseRounds[roundIndex].map(([a, b]) => swapHomeAway ? [b, a] : [a, b]);
    jornadas.push({ numero_jornada: j, partidos: pairs.map((p, idx) => ({ orden: idx + 1, local: p[0], visitante: p[1] })) });
  }
  return jornadas;
}

async function recalcClassification(connection, idPartido) {
  const [[partido]] = await connection.query('SELECT id_local, id_visitante FROM partidos WHERE id_partido = ?', [idPartido]);
  if (!partido) return;
  const equipos = [partido.id_local, partido.id_visitante];
  for (const idEquipo of equipos) {
    const [[stats]] = await connection.query(`
      SELECT
        SUM(CASE WHEN (p.id_local = ? AND p.goles_local > p.goles_visitante) OR (p.id_visitante = ? AND p.goles_visitante > p.goles_local) THEN 1 ELSE 0 END) AS pg,
        SUM(CASE WHEN p.goles_local = p.goles_visitante THEN 1 ELSE 0 END) AS pe,
        SUM(CASE WHEN (p.id_local = ? AND p.goles_local < p.goles_visitante) OR (p.id_visitante = ? AND p.goles_visitante < p.goles_local) THEN 1 ELSE 0 END) AS pp,
        SUM(CASE WHEN p.id_local = ? THEN p.goles_local ELSE p.goles_visitante END) AS gf,
        SUM(CASE WHEN p.id_local = ? THEN p.goles_visitante ELSE p.goles_local END) AS gc,
        COUNT(*) AS pj
      FROM partidos p
      WHERE (p.id_local = ? OR p.id_visitante = ?) AND p.estado = 'FINALIZADO'
    `, [idEquipo, idEquipo, idEquipo, idEquipo, idEquipo, idEquipo, idEquipo, idEquipo]);
    const pj = Number(stats.pj || 0);
    const pg = Number(stats.pg || 0);
    const pe = Number(stats.pe || 0);
    const pp = Number(stats.pp || 0);
    const gf = Number(stats.gf || 0);
    const gc = Number(stats.gc || 0);
    const dg = gf - gc;
    const puntos = pg * 3 + pe;
    await connection.query(`
      INSERT INTO clasificacion (id_equipo, pj, pg, pe, pp, gf, gc, dg, puntos)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE pj=VALUES(pj), pg=VALUES(pg), pe=VALUES(pe), pp=VALUES(pp), gf=VALUES(gf), gc=VALUES(gc), dg=VALUES(dg), puntos=VALUES(puntos)
    `, [idEquipo, pj, pg, pe, pp, gf, gc, dg, puntos]);
  }
}

function generarPin() {
  return 'ARB-' + crypto.randomInt(1000, 9999);
}

// Carga hasta 6 jugadores por equipo en la alineación si el partido aún no
// tiene ninguna convocatoria. Devuelve cuántas inserciones se hicieron.
async function cargarAlineacionPorDefecto(idPartido) {
  const [partidos] = await pool.query(
    'SELECT id_local, id_visitante FROM partidos WHERE id_partido = ?',
    [idPartido]
  );
  if (partidos.length === 0) throw new Error('Partido no encontrado.');

  const [ya] = await pool.query(
    'SELECT COUNT(*) AS n FROM alineaciones WHERE id_partido = ?',
    [idPartido]
  );
  if (Number(ya[0].n) > 0) return Number(ya[0].n);

  const connection = await pool.getConnection();
  let insertados = 0;
  try {
    await connection.beginTransaction();
    for (const idEquipo of [partidos[0].id_local, partidos[0].id_visitante]) {
      const [jugadores] = await connection.query(
        `SELECT j.id_jugador
         FROM equipo_jugadores ej
         JOIN jugadores j ON j.id_jugador = ej.id_jugador
         WHERE ej.id_equipo = ?
         ORDER BY j.id_jugador ASC
         LIMIT 6`,
        [idEquipo]
      );
      for (const j of jugadores) {
        try {
          await connection.query(
            'INSERT INTO alineaciones (id_partido, id_equipo, id_jugador) VALUES (?, ?, ?)',
            [idPartido, idEquipo, j.id_jugador]
          );
          insertados++;
        } catch (err) {
          if (err.code !== 'ER_DUP_ENTRY') throw err;
        }
      }
    }
    await connection.commit();
    return insertados;
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

// Reparte la tierlist definitiva en 4 equipos equilibrados: un jugador de
// cada tier por equipo y los porteros repartidos.
function mezclar(lista) {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

async function generarEquiposPreview() {
  const [jugadores] = await pool.query(`
    SELECT id_jugador, nombre, foto_url, rol, tier, posicion_tier
    FROM jugadores
    WHERE tier IS NOT NULL
    ORDER BY FIELD(tier, '1','2','3','4','5','6'), posicion_tier ASC
  `);
  if (jugadores.length === 0) {
    throw new Error('Todavía no hay jugadores con tier. Calcula o publica la tierlist definitiva primero.');
  }

  const equipos = ['Equipo 1', 'Equipo 2', 'Equipo 3', 'Equipo 4']
    .map(nombre => ({ nombre, jugadores: [] }));

  const porTier = new Map();
  for (const j of jugadores) {
    const tier = j.rol === 'PORTERO' ? '6' : String(j.tier);
    if (!porTier.has(tier)) porTier.set(tier, []);
    porTier.get(tier).push(j);
  }

  const ordenTiers = ['1', '2', '3', '4', '5', '6'];
  for (const tier of ordenTiers) {
    const lista = mezclar(porTier.get(tier) || []);
    lista.forEach((j, i) => {
      equipos[i % equipos.length].jugadores.push({
        id_jugador: j.id_jugador,
        nombre: j.nombre,
        foto_url: j.foto_url,
        rol: j.rol,
        // El sorteo agrupa a los porteros en el tier 6; el frontend usa este
        // valor para colocar a cada jugador en la casilla correcta.
        tier,
        posicion_tier: j.posicion_tier
      });
    });
  }

  return equipos;
}

module.exports = function crearAdminLigaRouter({ requireAdmin }) {
  const router = express.Router();

  // ---------- Sorteo público (solo lectura: no guarda nada) ----------
  // La web pública y el generador del admin comparten esta vista previa.
  // Nunca escribe en MySQL; guardar equipos sigue siendo exclusivo del admin.
  router.post('/api/equipos/generar', async (req, res) => {
    try {
      const equipos = await generarEquiposPreview();
      res.json({ ok: true, equipos });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // ---------- Estado / config ----------
  router.get('/api/admin/estado', requireAdmin, async (req, res) => {
    const runtime = pool.readRuntime();
    const adminPath = path.resolve(__dirname, '../../../config/admin.json');
    let adminUser = 'admin';
    try { adminUser = JSON.parse(fs.readFileSync(adminPath, 'utf8')).username || 'admin'; } catch {}
    res.json({
      ok: true,
      activeDatabase: pool.getActiveDatabase(),
      runtime,
      adminUser
    });
  });

  // ---------- Temporadas / BBDD ----------
  router.get('/api/admin/temporadas', requireAdmin, async (req, res) => {
    try {
      const runtime = pool.readRuntime();
      // Also discover databases with prefix liga_futbol
      const [dbs] = await pool.query("SHOW DATABASES LIKE 'liga_futbol%'");
      const discovered = dbs.map(r => Object.values(r)[0]);
      const seasons = Array.isArray(runtime.seasons) ? runtime.seasons : [];
      for (const db of discovered) {
        if (!seasons.find(s => s.name === db)) seasons.push({ name: db, label: db, createdAt: null });
      }
      runtime.seasons = seasons;
      runtime.activeDatabase = pool.getActiveDatabase();
      pool.writeRuntime(runtime);
      res.json({ activeDatabase: runtime.activeDatabase, seasons });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/admin/temporadas', requireAdmin, async (req, res) => {
    try {
      const { nombre, etiqueta, activar } = req.body || {};
      let dbName = (nombre || '').trim();
      if (!dbName) {
        const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
        dbName = `liga_futbol_temp_${stamp}`;
      }
      if (!/^[a-zA-Z0-9_]+$/.test(dbName)) return res.status(400).json({ error: 'Nombre inválido. Usa solo letras, números y guion bajo.' });
      await applySchemaToDatabase(dbName);
      const runtime = pool.readRuntime();
      if (!Array.isArray(runtime.seasons)) runtime.seasons = [];
      if (!runtime.seasons.find(s => s.name === dbName)) {
        runtime.seasons.push({ name: dbName, label: (etiqueta || dbName).trim(), createdAt: new Date().toISOString() });
      }
      if (activar) runtime.activeDatabase = dbName;
      pool.writeRuntime(runtime);
      if (activar) {
        await pool.refresh(dbName);
        await ensureSchemaUpgrades();
      }
      res.json({ ok: true, database: dbName, activeDatabase: pool.getActiveDatabase() });
    } catch (err) {
      console.error('Error creando temporada:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/admin/temporadas/activar', requireAdmin, async (req, res) => {
    try {
      const { nombre } = req.body || {};
      if (!nombre || !/^[a-zA-Z0-9_]+$/.test(nombre)) return res.status(400).json({ error: 'Nombre de temporada inválido.' });
      await ensureDatabaseExists(nombre);
      await pool.setActiveDatabase(nombre);
      await ensureSchemaUpgrades();
      res.json({ ok: true, activeDatabase: pool.getActiveDatabase() });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/admin/temporadas/reset', requireAdmin, async (req, res) => {
    try {
      const { nombre } = req.body || {};
      const dbName = (nombre || pool.getActiveDatabase()).trim();
      if (!/^[a-zA-Z0-9_]+$/.test(dbName)) return res.status(400).json({ error: 'Nombre inválido.' });
      await resetSeasonDatabase(dbName);
      if (dbName === pool.getActiveDatabase()) await ensureSchemaUpgrades();
      res.json({
        ok: true,
        database: dbName,
        message: `BBDD ${dbName} reseteada. Se conservaron jugadores y sustitutos; el resto se ha vaciado.`
      });
    } catch (err) {
      console.error('Error reseteando temporada:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ---------- Equipos ----------
  router.get('/api/admin/equipos', requireAdmin, async (req, res) => {
    try {
      const [equipos] = await pool.query(`
        SELECT e.id_equipo, e.nombre,
               COUNT(ej.id_jugador) AS jugadores,
               c.pj, c.pg, c.pe, c.pp, c.gf, c.gc, c.dg, c.puntos
        FROM equipos e
        LEFT JOIN equipo_jugadores ej ON ej.id_equipo = e.id_equipo
        LEFT JOIN clasificacion c ON c.id_equipo = e.id_equipo
        GROUP BY e.id_equipo, e.nombre, c.pj, c.pg, c.pe, c.pp, c.gf, c.gc, c.dg, c.puntos
        ORDER BY e.id_equipo ASC
      `);

      const [plantillas] = await pool.query(`
        SELECT ej.id_equipo, j.id_jugador, j.nombre, j.foto_url, j.rol, j.tier, j.posicion_tier
        FROM equipo_jugadores ej
        JOIN jugadores j ON j.id_jugador = ej.id_jugador
        ORDER BY j.nombre ASC
      `);
      const porEquipo = new Map();
      for (const p of plantillas) {
        if (!porEquipo.has(p.id_equipo)) porEquipo.set(p.id_equipo, []);
        porEquipo.get(p.id_equipo).push({
          id_jugador: p.id_jugador,
          nombre: p.nombre,
          foto_url: p.foto_url,
          rol: p.rol,
          tier: p.tier,
          posicion_tier: p.posicion_tier
        });
      }

      res.json(equipos.map(eq => ({
        ...eq,
        jugadores: Number(eq.jugadores) || 0,
        plantilla: porEquipo.get(eq.id_equipo) || []
      })));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/api/admin/equipos/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { nombre } = req.body || {};
      if (!nombre || !nombre.trim()) return res.status(400).json({ error: 'Nombre obligatorio.' });
      await pool.query('UPDATE equipos SET nombre = ? WHERE id_equipo = ?', [nombre.trim(), id]);
      res.json({ ok: true, id_equipo: Number(id), nombre: nombre.trim() });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ya existe un equipo con ese nombre.' });
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/admin/equipos/crear-defecto', requireAdmin, async (req, res) => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [exist] = await connection.query('SELECT COUNT(*) AS n FROM equipos');
      if (Number(exist[0].n) > 0) {
        await connection.rollback();
        return res.status(400).json({ error: 'Ya existen equipos. Bórralos o usa una BBDD vacía.' });
      }
      const nombres = ['Equipo 1', 'Equipo 2', 'Equipo 3', 'Equipo 4'];
      for (const nombre of nombres) {
        const [r] = await connection.query('INSERT INTO equipos (nombre) VALUES (?)', [nombre]);
        await connection.query('INSERT INTO clasificacion (id_equipo) VALUES (?)', [r.insertId]);
      }
      await connection.commit();
      res.json({ ok: true, message: '4 equipos creados por defecto.' });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  // ---------- Plantillas de equipo ----------
  router.get('/api/admin/jugadores-roster', requireAdmin, async (req, res) => {
    try {
      const [rows] = await pool.query(`
        SELECT j.id_jugador, j.nombre, j.foto_url,
               ej.id_equipo, e.nombre AS equipo_nombre
        FROM jugadores j
        LEFT JOIN equipo_jugadores ej ON ej.id_jugador = j.id_jugador
        LEFT JOIN equipos e ON e.id_equipo = ej.id_equipo
        ORDER BY j.nombre ASC
      `);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/api/admin/equipos/:id/jugadores', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(Number).filter(Boolean))] : null;
    if (!ids) return res.status(400).json({ error: 'Envía la lista de jugadores.' });
    if (ids.length > 6) return res.status(400).json({ error: 'Máximo 6 jugadores por equipo.' });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [eq] = await connection.query('SELECT id_equipo FROM equipos WHERE id_equipo = ?', [id]);
      if (!eq.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Equipo no encontrado.' });
      }
      if (ids.length) {
        const [valid] = await connection.query('SELECT id_jugador FROM jugadores WHERE id_jugador IN (?)', [ids]);
        if (valid.length !== ids.length) {
          await connection.rollback();
          return res.status(400).json({ error: 'Algún jugador no existe.' });
        }
      }
      await connection.query('DELETE FROM equipo_jugadores WHERE id_equipo = ?', [id]);
      for (const idJugador of ids) {
        await connection.query(
          'INSERT INTO equipo_jugadores (id_jugador, id_equipo) VALUES (?, ?) ON DUPLICATE KEY UPDATE id_equipo = VALUES(id_equipo)',
          [idJugador, id]
        );
      }
      await connection.commit();
      res.json({ ok: true, jugadores: ids.length });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  // ---------- Participantes (árbitros sin ficha de jugador) ----------
  router.get('/api/admin/participantes', requireAdmin, async (req, res) => {
    try {
      const [rows] = await pool.query(`
        SELECT pa.id_participante, pa.nombre, pa.arbitro, pa.creado_en,
               (SELECT COUNT(*) FROM partidos p
                 WHERE p.tipo_arbitro = 'PARTICIPANTE' AND p.id_arbitro = pa.id_participante) AS partidos
        FROM participante pa
        ORDER BY pa.nombre ASC
      `);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/admin/participantes', requireAdmin, async (req, res) => {
    try {
      const { nombre, arbitro } = req.body || {};
      const limpio = String(nombre || '').trim();
      if (!limpio) return res.status(400).json({ error: 'El nombre es obligatorio.' });
      const [r] = await pool.query(
        'INSERT INTO participante (nombre, arbitro) VALUES (?, ?)',
        [limpio, arbitro === false || arbitro === 0 || arbitro === '0' ? 0 : 1]
      );
      res.status(201).json({ ok: true, id_participante: r.insertId, nombre: limpio });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ya existe un participante con ese nombre.' });
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/api/admin/participantes/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { nombre, arbitro } = req.body || {};
      const limpio = String(nombre || '').trim();
      if (!limpio) return res.status(400).json({ error: 'El nombre es obligatorio.' });
      const [r] = await pool.query(
        'UPDATE participante SET nombre = ?, arbitro = ? WHERE id_participante = ?',
        [limpio, arbitro === false || arbitro === 0 || arbitro === '0' ? 0 : 1, id]
      );
      if (!r.affectedRows) return res.status(404).json({ error: 'Participante no encontrado.' });
      res.json({ ok: true, id_participante: Number(id), nombre: limpio });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ya existe un participante con ese nombre.' });
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/api/admin/participantes/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      // Si estaba designado en algún partido, se libera el hueco sin tocar el partido.
      await connection.query(
        "UPDATE partidos SET id_arbitro = NULL WHERE tipo_arbitro = 'PARTICIPANTE' AND id_arbitro = ?",
        [id]
      );
      const [r] = await connection.query('DELETE FROM participante WHERE id_participante = ?', [id]);
      if (!r.affectedRows) {
        await connection.rollback();
        return res.status(404).json({ error: 'Participante no encontrado.' });
      }
      await connection.commit();
      res.json({ ok: true });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  // ---------- Calendario / Jornadas ----------
  router.post('/api/admin/calendario/generar', requireAdmin, async (req, res) => {
    const { jornadas: totalJornadas, fechaInicio, horaPrimero, horaSegundo } = req.body || {};
    const total = Number(totalJornadas);
    if (![12, 15, 18].includes(total)) return res.status(400).json({ error: 'Jornadas debe ser 12, 15 o 18.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [equipos] = await connection.query('SELECT id_equipo, nombre FROM equipos ORDER BY id_equipo ASC');
      if (equipos.length !== 4) {
        await connection.rollback();
        return res.status(400).json({ error: `Se requieren exactamente 4 equipos. Actualmente hay ${equipos.length}.` });
      }
      const teamIds = equipos.map(e => e.id_equipo);
      const schedule = buildSchedule(teamIds, total);

      // Preserve nothing from previous schedule; wipe matches/jornadas/events/alineaciones
      await connection.query('DELETE FROM eventos');
      await connection.query('DELETE FROM alineaciones');
      await connection.query('DELETE FROM partidos');
      await connection.query('DELETE FROM jornadas');
      // Reset classification match stats but keep teams
      await connection.query('UPDATE clasificacion SET pj=0, pg=0, pe=0, pp=0, gf=0, gc=0, dg=0, puntos=0');

      const start = fechaInicio ? new Date(fechaInicio + 'T00:00:00') : nextSaturday(new Date());
      const h1 = horaPrimero || '18:00';
      const h2 = horaSegundo || '20:00';

      for (const j of schedule) {
        const fechaJornada = new Date(start);
        fechaJornada.setDate(start.getDate() + (j.numero_jornada - 1) * 7);
        const [jr] = await connection.query('INSERT INTO jornadas (numero_jornada) VALUES (?)', [j.numero_jornada]);
        const idJornada = jr.insertId;
        for (const p of j.partidos) {
          const hora = p.orden === 1 ? h1 : h2;
          const [hh, mm] = hora.split(':').map(Number);
          const fechaPartido = new Date(fechaJornada);
          fechaPartido.setHours(hh || 18, mm || 0, 0, 0);
          const mysqlDt = toMysqlDatetime(fechaPartido);
          await connection.query(
            'INSERT INTO partidos (id_jornada, id_local, id_visitante, fecha, estado) VALUES (?, ?, ?, ?, ?)',
            [idJornada, p.local, p.visitante, mysqlDt, 'PENDIENTE']
          );
        }
      }

      await connection.commit();
      res.json({ ok: true, jornadas: total, partidos: total * 2, message: `Calendario generado: ${total} jornadas, ${total * 2} partidos.` });
    } catch (err) {
      await connection.rollback();
      console.error('Error generando calendario:', err);
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  router.get('/api/admin/partidos', requireAdmin, async (req, res) => {
    try {
      const [rows] = await pool.query(`
        SELECT p.id_partido, p.id_jornada, j.numero_jornada, p.id_local, p.id_visitante,
               el.nombre AS local_nombre, ev.nombre AS visitante_nombre,
               p.fecha, p.goles_local, p.goles_visitante, p.estado, p.minuto_actual,
               p.id_arbitro, p.tipo_arbitro, p.clave_acceso,
               COALESCE(jarb.nombre, sarb.nombre, parb.nombre) AS arbitro_nombre
        FROM partidos p
        JOIN jornadas j ON j.id_jornada = p.id_jornada
        JOIN equipos el ON el.id_equipo = p.id_local
        JOIN equipos ev ON ev.id_equipo = p.id_visitante
        LEFT JOIN jugadores jarb ON p.tipo_arbitro = 'JUGADOR' AND p.id_arbitro = jarb.id_jugador
        LEFT JOIN sustitutos sarb ON p.tipo_arbitro = 'SUSTITUTO' AND p.id_arbitro = sarb.id_sustituto
        LEFT JOIN participante parb ON p.tipo_arbitro = 'PARTICIPANTE' AND p.id_arbitro = parb.id_participante
        ORDER BY j.numero_jornada ASC, p.fecha ASC, p.id_partido ASC
      `);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/api/admin/partidos/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { goles_local, goles_visitante, estado, fecha, minuto_actual } = req.body || {};
    if (estado !== undefined && !ESTADOS_PARTIDO.includes(estado)) {
      return res.status(400).json({ error: 'Estado de partido no válido.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const fields = [];
      const vals = [];
      if (goles_local !== undefined) { fields.push('goles_local = ?'); vals.push(Math.max(0, Number(goles_local))); }
      if (goles_visitante !== undefined) { fields.push('goles_visitante = ?'); vals.push(Math.max(0, Number(goles_visitante))); }
      if (estado !== undefined) { fields.push('estado = ?'); vals.push(estado); }
      if (fecha !== undefined) { fields.push('fecha = ?'); vals.push(fecha ? fecha.replace('T', ' ').slice(0, 19) : null); }
      if (minuto_actual !== undefined) { fields.push('minuto_actual = ?'); vals.push(Math.max(0, Number(minuto_actual))); }
      if (!fields.length) { await connection.rollback(); return res.status(400).json({ error: 'Nada que actualizar.' }); }
      vals.push(id);
      await connection.query(`UPDATE partidos SET ${fields.join(', ')} WHERE id_partido = ?`, vals);
      await recalcClassification(connection, Number(id));
      await connection.commit();
      res.json({ ok: true });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  async function cambiarEstadoFinal(id, nuevoEstado, minutoActual, res) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        'SELECT estado, minuto_actual FROM partidos WHERE id_partido = ? FOR UPDATE',
        [id]
      );
      if (!rows.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Partido no encontrado.' });
      }

      const estadoActual = rows[0].estado;
      if (nuevoEstado === 'FINALIZADO') {
        if (estadoActual === 'CANCELADO') {
          await connection.rollback();
          return res.status(409).json({ error: 'Un partido cancelado no se puede finalizar.' });
        }
        if (estadoActual === 'PENDIENTE') {
          await connection.rollback();
          return res.status(409).json({ error: 'El partido todavía no ha empezado.' });
        }
      }
      if (nuevoEstado === 'CANCELADO' && estadoActual === 'PENDIENTE') {
        await connection.rollback();
        return res.status(409).json({ error: 'El partido todavía no ha empezado. Cancélalo solo cuando esté en juego.' });
      }

      const minuto = Number(minutoActual);
      if (minutoActual !== undefined && minutoActual !== null && Number.isFinite(minuto)) {
        await connection.query(
          'UPDATE partidos SET estado = ?, minuto_actual = ? WHERE id_partido = ?',
          [nuevoEstado, Math.max(0, minuto), id]
        );
      } else {
        await connection.query('UPDATE partidos SET estado = ? WHERE id_partido = ?', [nuevoEstado, id]);
      }

      await recalcClassification(connection, Number(id));
      await connection.commit();

      res.json({
        ok: true,
        estado: nuevoEstado,
        guarda_estadisticas: nuevoEstado === 'FINALIZADO'
      });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  }

  router.post('/api/admin/partidos/:id/finalizar', requireAdmin, async (req, res) => {
    const { minuto_actual } = req.body || {};
    await cambiarEstadoFinal(req.params.id, 'FINALIZADO', minuto_actual, res);
  });

  router.post('/api/admin/partidos/:id/cancelar', requireAdmin, async (req, res) => {
    const { minuto_actual } = req.body || {};
    await cambiarEstadoFinal(req.params.id, 'CANCELADO', minuto_actual, res);
  });

  // Cambiar árbitro de un partido en juego/pausado. El partido queda PAUSADO
  // conservando marcador, eventos, alineaciones y minuto.
  router.post('/api/admin/partidos/:id/cambiar-arbitro', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { idJugador, tipoArbitro, claveAcceso, minuto_actual } = req.body || {};
    const tipo = tipoArbitro === 'SUSTITUTO'
      ? 'SUSTITUTO'
      : tipoArbitro === 'PARTICIPANTE' ? 'PARTICIPANTE' : 'JUGADOR';
    const clave = String(claveAcceso || '').trim();

    if (!idJugador) return res.status(400).json({ error: 'Elige el nuevo árbitro.' });
    if (!clave) return res.status(400).json({ error: 'Indica una nueva clave/PIN para el árbitro.' });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        'SELECT estado, minuto_actual FROM partidos WHERE id_partido = ? FOR UPDATE',
        [id]
      );
      if (!rows.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Partido no encontrado.' });
      }

      const estadoActual = rows[0].estado;
      if (estadoActual === 'FINALIZADO' || estadoActual === 'CANCELADO') {
        await connection.rollback();
        return res.status(409).json({ error: 'El partido ya está cerrado.' });
      }
      if (estadoActual === 'PENDIENTE') {
        await connection.rollback();
        return res.status(409).json({ error: 'El partido todavía no ha empezado. Usa Asignar árbitro.' });
      }

      const minuto = (minuto_actual !== undefined && minuto_actual !== null && Number.isFinite(Number(minuto_actual)))
        ? Math.max(0, Number(minuto_actual))
        : Number(rows[0].minuto_actual || 0);

      await connection.query(
        `UPDATE partidos
         SET id_arbitro = ?, tipo_arbitro = ?, clave_acceso = ?,
             estado = 'PAUSADO', minuto_actual = ?
         WHERE id_partido = ?`,
        [Number(idJugador), tipo, clave, minuto, id]
      );

      await connection.commit();
      res.json({
        ok: true,
        estado: 'PAUSADO',
        clave_acceso: clave,
        message: 'Árbitro cambiado. El partido queda pausado con todos sus datos conservados.'
      });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  // Resetear un partido cancelado: lo deja como si nunca se hubiera jugado.
  router.post('/api/admin/partidos/:id/reset', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        'SELECT estado FROM partidos WHERE id_partido = ? FOR UPDATE',
        [id]
      );
      if (!rows.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Partido no encontrado.' });
      }
      if (rows[0].estado !== 'CANCELADO') {
        await connection.rollback();
        return res.status(409).json({ error: 'Solo se puede resetear un partido cancelado.' });
      }

      await connection.query('DELETE FROM eventos WHERE id_partido = ?', [id]);
      await connection.query('DELETE FROM alineaciones WHERE id_partido = ?', [id]);
      await connection.query(
        `UPDATE partidos
         SET estado = 'PENDIENTE',
             goles_local = 0,
             goles_visitante = 0,
             minuto_actual = 0,
             id_arbitro = NULL,
             tipo_arbitro = 'JUGADOR',
             clave_acceso = NULL
         WHERE id_partido = ?`,
        [id]
      );

      await recalcClassification(connection, Number(id));
      await connection.commit();

      res.json({
        ok: true,
        message: 'Partido reseteado: queda PENDIENTE, 0-0, sin eventos, sin alineaciones y sin árbitro.'
      });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  // ---------- Corrección de goles/eventos (errores árbitro) ----------
  router.get('/api/admin/partidos/:id/eventos', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [eventos] = await pool.query(`
        SELECT e.id_evento, e.tipo, e.minuto, e.id_alineacion, e.id_equipo,
               COALESCE(e.id_equipo, a.id_equipo) AS id_equipo_efectivo,
               eq.nombre AS nombre_equipo,
               COALESCE(j.nombre, s.nombre) AS nombre_jugador
        FROM eventos e
        LEFT JOIN alineaciones a ON a.id_alineacion = e.id_alineacion
        LEFT JOIN equipos eq ON eq.id_equipo = COALESCE(e.id_equipo, a.id_equipo)
        LEFT JOIN jugadores j ON j.id_jugador = a.id_jugador
        LEFT JOIN sustitutos s ON s.id_sustituto = a.id_sustituto
        WHERE e.id_partido = ?
        ORDER BY e.minuto ASC, e.id_evento ASC
      `, [id]);
      res.json(eventos);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/admin/partidos/:id/eventos', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { id_alineacion, id_equipo, tipo, minuto } = req.body || {};
    if (!tipo) return res.status(400).json({ error: 'El tipo es obligatorio.' });
    const tipos = ['GOL', 'ASISTENCIA', 'AMARILLA', 'ROJA', 'PENALTI', 'PENALTI_NO_GOL'];
    if (!tipos.includes(tipo)) return res.status(400).json({ error: 'Tipo inválido.' });
    const esPenalti = tipo === 'PENALTI' || tipo === 'PENALTI_NO_GOL';
    if (!id_alineacion) return res.status(400).json({ error: 'Indica el jugador del evento.' });
    if (esPenalti && !id_equipo) return res.status(400).json({ error: 'Indica el equipo a favor del penalti.' });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [partidoRows] = await connection.query(
        'SELECT id_local, id_visitante FROM partidos WHERE id_partido = ?',
        [id]
      );
      if (!partidoRows.length) { await connection.rollback(); return res.status(404).json({ error: 'Partido no encontrado.' }); }
      const p = partidoRows[0];

      const [al] = await connection.query(
        'SELECT id_equipo FROM alineaciones WHERE id_alineacion = ? AND id_partido = ?',
        [id_alineacion, id]
      );
      if (!al.length) { await connection.rollback(); return res.status(400).json({ error: 'Alineación no válida para este partido.' }); }

      let idEquipoFinal = al[0].id_equipo;
      if (esPenalti) {
        idEquipoFinal = Number(id_equipo);
        if (idEquipoFinal !== Number(p.id_local) && idEquipoFinal !== Number(p.id_visitante)) {
          await connection.rollback();
          return res.status(400).json({ error: 'El equipo del penalti no juega este partido.' });
        }
        if (idEquipoFinal !== Number(al[0].id_equipo)) {
          await connection.rollback();
          return res.status(400).json({ error: 'El lanzador no pertenece al equipo elegido.' });
        }
      }

      await connection.query(
        'INSERT INTO eventos (id_partido, id_alineacion, id_equipo, tipo, minuto) VALUES (?, ?, ?, ?, ?)',
        [id, id_alineacion, idEquipoFinal, tipo, Math.max(0, Number(minuto || 0))]
      );

      if (tipo === 'GOL' || tipo === 'PENALTI') {
        if (Number(idEquipoFinal) === Number(p.id_local)) await connection.query('UPDATE partidos SET goles_local = goles_local + 1 WHERE id_partido = ?', [id]);
        else if (Number(idEquipoFinal) === Number(p.id_visitante)) await connection.query('UPDATE partidos SET goles_visitante = goles_visitante + 1 WHERE id_partido = ?', [id]);
      }
      await recalcClassification(connection, Number(id));
      await connection.commit();
      res.json({ ok: true });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  // Recalcular marcador contando solo los eventos de gol anotados a mano
  router.post('/api/admin/partidos/:id/eventos/recalcular-marcador', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [p] = await connection.query('SELECT id_local, id_visitante FROM partidos WHERE id_partido = ?', [id]);
      if (!p.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Partido no encontrado.' });
      }

      const [goles] = await connection.query(`
        SELECT COALESCE(e.id_equipo, a.id_equipo) AS id_equipo, COUNT(*) AS n
        FROM eventos e
        LEFT JOIN alineaciones a ON a.id_alineacion = e.id_alineacion
        WHERE e.id_partido = ? AND e.tipo IN ('GOL', 'PENALTI')
        GROUP BY COALESCE(e.id_equipo, a.id_equipo)
      `, [id]);

      let golesLocal = 0;
      let golesVisitante = 0;
      for (const r of goles) {
        if (Number(r.id_equipo) === Number(p[0].id_local)) golesLocal = Number(r.n);
        else if (Number(r.id_equipo) === Number(p[0].id_visitante)) golesVisitante = Number(r.n);
      }

      await connection.query(
        'UPDATE partidos SET goles_local = ?, goles_visitante = ? WHERE id_partido = ?',
        [golesLocal, golesVisitante, id]
      );
      await recalcClassification(connection, Number(id));
      await connection.commit();
      res.json({ ok: true, goles_local: golesLocal, goles_visitante: golesVisitante });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  // Editar manualmente un evento ya registrado
  router.put('/api/admin/partidos/:id/eventos/:idEvento', requireAdmin, async (req, res) => {
    const { id, idEvento } = req.params;
    const { id_alineacion, id_equipo, tipo, minuto } = req.body || {};
    const tipos = ['GOL', 'ASISTENCIA', 'AMARILLA', 'ROJA', 'PENALTI', 'PENALTI_NO_GOL'];
    if (!tipos.includes(tipo)) return res.status(400).json({ error: 'Tipo inválido.' });
    if (!id_alineacion) return res.status(400).json({ error: 'Indica el jugador del evento.' });
    if (minuto === undefined) return res.status(400).json({ error: 'Indica el minuto.' });

    const esPenalti = tipo === 'PENALTI' || tipo === 'PENALTI_NO_GOL';
    if (esPenalti && !id_equipo) return res.status(400).json({ error: 'Indica el equipo del penalti.' });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [partidoRows] = await connection.query(
        'SELECT id_local, id_visitante FROM partidos WHERE id_partido = ?',
        [id]
      );
      if (!partidoRows.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Partido no encontrado.' });
      }
      const p = partidoRows[0];

      const [oldRows] = await connection.query(`
        SELECT e.tipo, COALESCE(e.id_equipo, a.id_equipo) AS id_equipo
        FROM eventos e
        LEFT JOIN alineaciones a ON a.id_alineacion = e.id_alineacion
        WHERE e.id_evento = ? AND e.id_partido = ?
      `, [idEvento, id]);
      if (!oldRows.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Evento no encontrado.' });
      }

      const [alinRows] = await connection.query(
        'SELECT id_equipo FROM alineaciones WHERE id_alineacion = ? AND id_partido = ?',
        [id_alineacion, id]
      );
      if (!alinRows.length) {
        await connection.rollback();
        return res.status(400).json({ error: 'El jugador no pertenece a este partido.' });
      }

      const idEquipoFinal = Number(id_equipo || alinRows[0].id_equipo);
      const equiposValidos = [Number(p.id_local), Number(p.id_visitante)];
      if (!equiposValidos.includes(idEquipoFinal)) {
        await connection.rollback();
        return res.status(400).json({ error: 'El equipo no juega este partido.' });
      }
      if (Number(alinRows[0].id_equipo) !== idEquipoFinal) {
        await connection.rollback();
        return res.status(400).json({ error: 'El jugador elegido no pertenece a ese equipo.' });
      }

      await connection.query(
        `UPDATE eventos
         SET tipo = ?, minuto = ?, id_alineacion = ?, id_equipo = ?
         WHERE id_evento = ? AND id_partido = ?`,
        [tipo, Math.max(0, Number(minuto)), id_alineacion, idEquipoFinal, idEvento, id]
      );

      const cuentaGol = t => t === 'GOL' || t === 'PENALTI';
      const equipoAntes = cuentaGol(oldRows[0].tipo) ? Number(oldRows[0].id_equipo) : null;
      const equipoDespues = cuentaGol(tipo) ? idEquipoFinal : null;

      if (equipoAntes !== equipoDespues) {
        const columnaDe = idEquipo => idEquipo === Number(p.id_local) ? 'goles_local' : 'goles_visitante';
        if (equipoAntes) {
          const col = columnaDe(equipoAntes);
          await connection.query(`UPDATE partidos SET ${col} = GREATEST(0, ${col} - 1) WHERE id_partido = ?`, [id]);
        }
        if (equipoDespues) {
          const col = columnaDe(equipoDespues);
          await connection.query(`UPDATE partidos SET ${col} = ${col} + 1 WHERE id_partido = ?`, [id]);
        }
      }

      await recalcClassification(connection, Number(id));
      await connection.commit();
      res.json({ ok: true });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  router.delete('/api/admin/partidos/:id/eventos/:idEvento', requireAdmin, async (req, res) => {
    const { id, idEvento } = req.params;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(`
        SELECT e.id_evento, e.tipo, p.id_local, p.id_visitante,
               COALESCE(e.id_equipo, a.id_equipo) AS id_equipo
        FROM eventos e
        JOIN partidos p ON p.id_partido = e.id_partido
        LEFT JOIN alineaciones a ON a.id_alineacion = e.id_alineacion
        WHERE e.id_evento = ? AND e.id_partido = ?
      `, [idEvento, id]);
      if (!rows.length) { await connection.rollback(); return res.status(404).json({ error: 'Evento no encontrado.' }); }
      const ev = rows[0];
      if (ev.tipo === 'GOL' || ev.tipo === 'PENALTI') {
        if (ev.id_equipo === ev.id_local) await connection.query('UPDATE partidos SET goles_local = GREATEST(0, goles_local - 1) WHERE id_partido = ?', [id]);
        else if (ev.id_equipo === ev.id_visitante) await connection.query('UPDATE partidos SET goles_visitante = GREATEST(0, goles_visitante - 1) WHERE id_partido = ?', [id]);
      }
      await connection.query('DELETE FROM eventos WHERE id_evento = ?', [idEvento]);
      await recalcClassification(connection, Number(id));
      await connection.commit();
      res.json({ ok: true });
    } catch (err) {
      await connection.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  router.get('/api/admin/partidos/:id/alineaciones', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [rows] = await pool.query(`
        SELECT a.id_alineacion, a.id_equipo, eq.nombre AS nombre_equipo,
               a.id_jugador, a.id_sustituto,
               COALESCE(j.nombre, s.nombre) AS nombre_jugador
        FROM alineaciones a
        JOIN equipos eq ON eq.id_equipo = a.id_equipo
        LEFT JOIN jugadores j ON j.id_jugador = a.id_jugador
        LEFT JOIN sustitutos s ON s.id_sustituto = a.id_sustituto
        WHERE a.id_partido = ?
        ORDER BY eq.nombre ASC, nombre_jugador ASC
      `, [id]);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ---------- Generador de equipos (solo admin) ----------
  router.post('/api/admin/equipos/generar', requireAdmin, async (req, res) => {
    try {
      const equipos = await generarEquiposPreview();
      res.json({ ok: true, equipos });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/api/admin/equipos/guardar', requireAdmin, async (req, res) => {
    const { equipos, force } = req.body || {};
    if (!Array.isArray(equipos) || equipos.length !== 4) {
      return res.status(400).json({ error: 'Debes enviar exactamente 4 equipos generados.' });
    }

    const normalizados = [];
    const idsGlobales = new Set();
    for (const eq of equipos) {
      const nombre = String(eq?.nombre || '').trim();
      if (!nombre) return res.status(400).json({ error: 'Todos los equipos necesitan nombre.' });
      const ids = Array.isArray(eq?.jugadores)
        ? eq.jugadores.map(j => Number(j.id_jugador ?? j)).filter(Boolean)
        : [];
      if (ids.some(id => idsGlobales.has(id))) {
        return res.status(400).json({ error: 'Un jugador no puede estar en dos equipos.' });
      }
      ids.forEach(id => idsGlobales.add(id));
      normalizados.push({ nombre, ids });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [partidosExistentes] = await connection.query('SELECT COUNT(*) AS n FROM partidos');
      if (Number(partidosExistentes[0].n) > 0 && !force) {
        await connection.rollback();
        return res.status(409).json({
          code: 'CALENDARIO_EXISTE',
          error: 'Ya hay un calendario generado. Guardar los equipos borrará partidos, eventos y alineaciones. Confirma para continuar.'
        });
      }

      if (idsGlobales.size) {
        const ids = [...idsGlobales];
        const [validos] = await connection.query('SELECT id_jugador FROM jugadores WHERE id_jugador IN (?)', [ids]);
        if (validos.length !== ids.length) {
          await connection.rollback();
          return res.status(400).json({ error: 'Algún jugador del equipo generado ya no existe.' });
        }
      }

      // Borra el calendario previo (si se confirmó) y los equipos anteriores.
      await connection.query('DELETE FROM sustituciones');
      await connection.query('DELETE FROM eventos');
      await connection.query('DELETE FROM alineaciones');
      await connection.query('DELETE FROM partidos');
      await connection.query('DELETE FROM jornadas');
      await connection.query('DELETE FROM equipo_jugadores');
      await connection.query('DELETE FROM clasificacion');
      await connection.query('DELETE FROM equipos');

      for (const eq of normalizados) {
        const [r] = await connection.query('INSERT INTO equipos (nombre) VALUES (?)', [eq.nombre]);
        await connection.query('INSERT INTO clasificacion (id_equipo) VALUES (?)', [r.insertId]);
        for (const idJugador of eq.ids) {
          await connection.query(
            'INSERT INTO equipo_jugadores (id_jugador, id_equipo) VALUES (?, ?)',
            [idJugador, r.insertId]
          );
        }
      }

      await connection.commit();
      res.json({ ok: true, message: 'Equipos guardados en la BBDD.' });
    } catch (err) {
      await connection.rollback();
      if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Hay nombres de equipo repetidos.' });
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  // ---------- Árbitros (unificados en el backend web) ----------
  router.get('/api/admin/arbitros-disponibles', requireAdmin, async (req, res) => {
    try {
      const [jugadores] = await pool.query(
        "SELECT id_jugador AS id, nombre, foto_url, 'JUGADOR' AS tipo FROM jugadores ORDER BY nombre ASC"
      );
      const [sustitutos] = await pool.query(
        "SELECT id_sustituto AS id, nombre, foto_url, 'SUSTITUTO' AS tipo FROM sustitutos WHERE arbitro = 1 ORDER BY nombre ASC"
      );
      const [participantes] = await pool.query(
        "SELECT id_participante AS id, nombre, NULL AS foto_url, 'PARTICIPANTE' AS tipo FROM participante WHERE arbitro = 1 ORDER BY nombre ASC"
      );
      res.json([...jugadores, ...sustitutos, ...participantes]);
    } catch (err) {
      res.status(500).json({ error: 'Error al listar candidatos a árbitro.' });
    }
  });

  router.post('/api/admin/partido/:id/asignar-arbitro', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { idJugador, claveAcceso, tipoArbitro } = req.body || {};
      const clave = String(claveAcceso || '').trim();
      if (!clave) return res.status(400).json({ error: 'Debes proporcionar o generar una clave de acceso.' });

      const tipo = tipoArbitro === 'SUSTITUTO'
        ? 'SUSTITUTO'
        : tipoArbitro === 'PARTICIPANTE' ? 'PARTICIPANTE' : 'JUGADOR';

      const [r] = await pool.query(
        `UPDATE partidos SET id_arbitro = ?, tipo_arbitro = ?, clave_acceso = ? WHERE id_partido = ?`,
        [idJugador || null, tipo, clave, id]
      );
      if (!r.affectedRows) return res.status(404).json({ error: 'Partido no encontrado.' });

      res.json({
        ok: true,
        message: 'Árbitro y clave asignados con éxito. Todos los datos del partido se conservan.',
        id_partido: Number(id),
        id_arbitro: idJugador || null,
        tipo_arbitro: tipo,
        clave_acceso: clave
      });
    } catch (err) {
      res.status(500).json({ error: 'Error al guardar asignación de árbitro.' });
    }
  });

  router.post('/api/admin/partido/:id/preparar', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { idJugador, tipoArbitro, claveAcceso } = req.body || {};
      const tipo = tipoArbitro === 'SUSTITUTO'
        ? 'SUSTITUTO'
        : tipoArbitro === 'PARTICIPANTE' ? 'PARTICIPANTE' : 'JUGADOR';
      const pin = String(claveAcceso || '').trim() || generarPin();

      const [r] = await pool.query(
        `UPDATE partidos
         SET id_arbitro = ?, tipo_arbitro = ?, clave_acceso = ?
         WHERE id_partido = ?`,
        [idJugador || null, tipo, pin, id]
      );
      if (!r.affectedRows) return res.status(404).json({ error: 'Partido no encontrado.' });

      const insertados = await cargarAlineacionPorDefecto(id);
      res.json({
        ok: true,
        message: 'Partido preparado: árbitro asignado y jugadores cargados.',
        id_partido: Number(id),
        clave_acceso: pin,
        jugadores_cargados: insertados
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/admin/partido/:id/pausar', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { minuto } = req.body || {};
      const [rows] = await pool.query('SELECT estado FROM partidos WHERE id_partido = ?', [id]);
      if (!rows.length) return res.status(404).json({ error: 'Partido no encontrado.' });
      if (['FINALIZADO', 'CANCELADO'].includes(rows[0].estado)) {
        return res.status(409).json({ error: 'El partido ya está cerrado.' });
      }
      if (rows[0].estado === 'PENDIENTE') {
        return res.status(409).json({ error: 'El partido todavía no ha empezado.' });
      }

      const minutoGuardar = (minuto !== undefined && minuto !== null) ? Math.max(0, Number(minuto)) : undefined;
      if (minutoGuardar !== undefined) {
        await pool.query("UPDATE partidos SET estado = 'PAUSADO', minuto_actual = ? WHERE id_partido = ?", [minutoGuardar, id]);
      } else {
        await pool.query("UPDATE partidos SET estado = 'PAUSADO' WHERE id_partido = ?", [id]);
      }
      res.json({ ok: true, message: 'Arbitraje pausado.', estado: 'PAUSADO' });
    } catch (err) {
      res.status(500).json({ error: 'Error al pausar el arbitraje.' });
    }
  });

  router.post('/api/admin/partido/:id/reanudar', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [rows] = await pool.query('SELECT estado FROM partidos WHERE id_partido = ?', [id]);
      if (!rows.length) return res.status(404).json({ error: 'Partido no encontrado.' });
      if (['FINALIZADO', 'CANCELADO'].includes(rows[0].estado)) {
        return res.status(409).json({ error: 'El partido ya está cerrado.' });
      }
      if (!['PAUSADO', 'EN_CURSO'].includes(rows[0].estado)) {
        return res.status(409).json({ error: 'Solo se puede reanudar un partido pausado.' });
      }
      await pool.query("UPDATE partidos SET estado = 'EN_CURSO' WHERE id_partido = ?", [id]);
      res.json({ ok: true, message: 'Arbitraje reanudado.', estado: 'EN_CURSO' });
    } catch (err) {
      res.status(500).json({ error: 'Error al reanudar arbitraje.' });
    }
  });

  router.post('/api/admin/partido/:id/alineacion/default', requireAdmin, async (req, res) => {
    try {
      const insertados = await cargarAlineacionPorDefecto(req.params.id);
      res.json({ ok: true, jugadores_cargados: insertados });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ---------- Cambios (jugador sale / sustituto entra) ----------
  router.get('/api/admin/partidos/:id/cambios', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [partidoRows] = await pool.query(
        'SELECT id_local, id_visitante FROM partidos WHERE id_partido = ?',
        [id]
      );
      if (!partidoRows.length) return res.status(404).json({ error: 'Partido no encontrado.' });
      const p = partidoRows[0];

      const [equipos] = await pool.query(
        'SELECT id_equipo, nombre FROM equipos WHERE id_equipo IN (?, ?)',
        [p.id_local, p.id_visitante]
      );

      const [alineaciones] = await pool.query(`
        SELECT a.id_alineacion, a.id_equipo, a.id_jugador, a.id_sustituto,
               COALESCE(j.nombre, s.nombre) AS nombre
        FROM alineaciones a
        LEFT JOIN jugadores j ON j.id_jugador = a.id_jugador
        LEFT JOIN sustitutos s ON s.id_sustituto = a.id_sustituto
        WHERE a.id_partido = ?
        ORDER BY a.id_equipo ASC, nombre ASC
      `, [id]);

      const [sustituciones] = await pool.query(`
        SELECT s.id_sustitucion, s.id_equipo, s.id_jugador_sale, s.id_sustituto_entra,
               s.minuto, j.nombre AS sale_nombre, su.nombre AS entra_nombre
        FROM sustituciones s
        LEFT JOIN jugadores j ON j.id_jugador = s.id_jugador_sale
        LEFT JOIN sustitutos su ON su.id_sustituto = s.id_sustituto_entra
        WHERE s.id_partido = ?
        ORDER BY s.id_sustitucion ASC
      `, [id]);

      const [sustitutos] = await pool.query(
        'SELECT id_sustituto, nombre, rol FROM sustitutos ORDER BY nombre ASC'
      );

      const salidos = new Set(sustituciones.map(s => Number(s.id_jugador_sale)));
      const equiposOut = [p.id_local, p.id_visitante].map(idEquipo => {
        const eq = equipos.find(e => Number(e.id_equipo) === Number(idEquipo)) || {};
        const enCampo = alineaciones
          .filter(a => Number(a.id_equipo) === Number(idEquipo) && a.id_jugador && !salidos.has(Number(a.id_jugador)))
          .map(a => ({ id_jugador: Number(a.id_jugador), id_alineacion: a.id_alineacion, nombre: a.nombre }));
        return { id_equipo: Number(idEquipo), nombre: eq.nombre || `Equipo ${idEquipo}`, en_campo: enCampo };
      });

      res.json({ ok: true, equipos: equiposOut, sustituciones, sustitutos });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/admin/partidos/:id/cambios', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { id_equipo, id_jugador, id_sustituto, minuto } = req.body || {};
    if (!id_equipo || !id_jugador || !id_sustituto) {
      return res.status(400).json({ error: 'Indica equipo, jugador que sale y sustituto que entra.' });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [partidoRows] = await connection.query(
        'SELECT id_local, id_visitante FROM partidos WHERE id_partido = ?',
        [id]
      );
      if (!partidoRows.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Partido no encontrado.' });
      }
      const p = partidoRows[0];
      if (![Number(p.id_local), Number(p.id_visitante)].includes(Number(id_equipo))) {
        await connection.rollback();
        return res.status(400).json({ error: 'Ese equipo no juega este partido.' });
      }

      const [alin] = await connection.query(
        'SELECT id_alineacion FROM alineaciones WHERE id_partido = ? AND id_equipo = ? AND id_jugador = ?',
        [id, id_equipo, id_jugador]
      );
      if (!alin.length) {
        await connection.rollback();
        return res.status(400).json({ error: 'Ese jugador no está convocado en este partido.' });
      }

      const [yaEntra] = await connection.query(
        'SELECT id_alineacion FROM alineaciones WHERE id_partido = ? AND id_sustituto = ?',
        [id, id_sustituto]
      );
      if (yaEntra.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'Ese sustituto ya está en la convocatoria del partido.' });
      }

      const [sus] = await connection.query(
        'SELECT id_sustituto, nombre FROM sustitutos WHERE id_sustituto = ?',
        [id_sustituto]
      );
      if (!sus.length) {
        await connection.rollback();
        return res.status(400).json({ error: 'El sustituto no existe.' });
      }

      const min = Math.max(0, Number(minuto || 0));
      await connection.query(
        'INSERT INTO sustituciones (id_partido, id_equipo, id_jugador_sale, id_sustituto_entra, minuto) VALUES (?, ?, ?, ?, ?)',
        [id, id_equipo, id_jugador, id_sustituto, min]
      );
      // Nueva convocatoria para el sustituto: los eventos anteriores siguen
      // colgando del jugador que salió y las estadísticas no se mezclan.
      await connection.query(
        'INSERT INTO alineaciones (id_partido, id_equipo, id_sustituto) VALUES (?, ?, ?)',
        [id, id_equipo, id_sustituto]
      );

      await connection.commit();
      res.json({ ok: true, message: `Cambio realizado: entra ${sus[0].nombre}.` });
    } catch (err) {
      await connection.rollback();
      if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ese sustituto ya está convocado.' });
      res.status(500).json({ error: err.message });
    } finally {
      connection.release();
    }
  });

  return router;
};

module.exports.ensureCanceladoState = ensureCanceladoState;
module.exports.ensureSchemaUpgrades = ensureSchemaUpgrades;
module.exports.resetSeasonDatabase = resetSeasonDatabase;

function nextSaturday(date) {
  const d = new Date(date);
  const day = d.getDay(); // 0 Sun ... 6 Sat
  const diff = (6 - day + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function toMysqlDatetime(d) {
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
