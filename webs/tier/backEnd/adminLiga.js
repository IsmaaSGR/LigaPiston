const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('./db');

const SCHEMA_PATH = path.resolve(__dirname, '../../../schema.sql');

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

module.exports = function crearAdminLigaRouter({ requireAdmin }) {
  const router = express.Router();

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
      if (activar) await pool.refresh(dbName);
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
      // Recreate empty schema: drop tables by reapplying schema. Our schema drops tables.
      await applySchemaToDatabase(dbName);
      res.json({ ok: true, database: dbName, message: `BBDD ${dbName} recreada vacía.` });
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
      res.json(equipos);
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
               p.id_arbitro, p.tipo_arbitro, p.clave_acceso
        FROM partidos p
        JOIN jornadas j ON j.id_jornada = p.id_jornada
        JOIN equipos el ON el.id_equipo = p.id_local
        JOIN equipos ev ON ev.id_equipo = p.id_visitante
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

  // ---------- Corrección de goles/eventos (errores árbitro) ----------
  router.get('/api/admin/partidos/:id/eventos', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [eventos] = await pool.query(`
        SELECT e.id_evento, e.tipo, e.minuto, e.id_alineacion,
               a.id_equipo, eq.nombre AS nombre_equipo,
               COALESCE(j.nombre, s.nombre) AS nombre_jugador
        FROM eventos e
        JOIN alineaciones a ON a.id_alineacion = e.id_alineacion
        JOIN equipos eq ON eq.id_equipo = a.id_equipo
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
    const { id_alineacion, tipo, minuto } = req.body || {};
    if (!id_alineacion || !tipo) return res.status(400).json({ error: 'id_alineacion y tipo son obligatorios.' });
    const tipos = ['GOL', 'ASISTENCIA', 'AMARILLA', 'ROJA'];
    if (!tipos.includes(tipo)) return res.status(400).json({ error: 'Tipo inválido.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [al] = await connection.query(
        'SELECT a.id_alineacion, a.id_equipo, p.id_local, p.id_visitante FROM alineaciones a JOIN partidos p ON p.id_partido = a.id_partido WHERE a.id_alineacion = ? AND a.id_partido = ?',
        [id_alineacion, id]
      );
      if (!al.length) { await connection.rollback(); return res.status(400).json({ error: 'Alineación no válida para este partido.' }); }
      const a = al[0];
      await connection.query('INSERT INTO eventos (id_partido, id_alineacion, tipo, minuto) VALUES (?, ?, ?, ?)', [id, id_alineacion, tipo, Math.max(0, Number(minuto || 0))]);
      if (tipo === 'GOL') {
        if (a.id_equipo === a.id_local) await connection.query('UPDATE partidos SET goles_local = goles_local + 1 WHERE id_partido = ?', [id]);
        else if (a.id_equipo === a.id_visitante) await connection.query('UPDATE partidos SET goles_visitante = goles_visitante + 1 WHERE id_partido = ?', [id]);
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
        SELECT e.id_evento, e.tipo, a.id_equipo, p.id_local, p.id_visitante
        FROM eventos e
        JOIN alineaciones a ON a.id_alineacion = e.id_alineacion
        JOIN partidos p ON p.id_partido = e.id_partido
        WHERE e.id_evento = ? AND e.id_partido = ?
      `, [idEvento, id]);
      if (!rows.length) { await connection.rollback(); return res.status(404).json({ error: 'Evento no encontrado.' }); }
      const ev = rows[0];
      if (ev.tipo === 'GOL') {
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

  return router;
};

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
