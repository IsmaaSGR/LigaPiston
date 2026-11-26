const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const pool = require('./db');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// Directorio compartido de fotos
const playersUploadDir = path.resolve(__dirname, '../../../resources/players');
if (!fs.existsSync(playersUploadDir)) {
  fs.mkdirSync(playersUploadDir, { recursive: true });
}
app.use('/resources/players', express.static(playersUploadDir));
app.use(express.static(path.resolve(__dirname, '../frontEnd')));

// ==========================================
// AUTENTICACIÓN ADMIN
// ==========================================
const ADMIN_CONFIG_PATH = path.resolve(__dirname, '../../../config/admin.json');

function readAdminConfig() {
  try {
    return JSON.parse(fs.readFileSync(ADMIN_CONFIG_PATH, 'utf8'));
  } catch {
    return { username: 'admin', password: 'changeme' };
  }
}

function getAdminToken() {
  const cfg = readAdminConfig();
  return 'admin-token-' + Buffer.from(`${cfg.username}:${cfg.password}`).toString('base64');
}

function requireAdmin(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader) {
    return res.status(401).json({ error: 'Acceso no autorizado. Inicia sesión como administrador.' });
  }
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (token !== getAdminToken()) {
    return res.status(403).json({ error: 'Token inválido o sesión de administrador expirada.' });
  }
  next();
}

app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body || {};
  const cfg = readAdminConfig();
  const userClean = (username || '').trim().toLowerCase();
  const passClean = (password || '').trim();
  const expectedUser = (cfg.username || 'admin').trim().toLowerCase();

  if (userClean === expectedUser && passClean === String(cfg.password)) {
    return res.json({
      ok: true,
      token: getAdminToken(),
      user: cfg.username || 'admin'
    });
  }
  return res.status(401).json({ error: 'Credenciales de administrador incorrectas.' });
});

// ==========================================
// GESTIÓN ADMIN (PARTIDOS Y ÁRBITROS)
// ==========================================

// Obtener todos los jugadores de la BBDD para el selector de árbitros
app.get('/api/admin/jugadores', async (req, res) => {
  try {
    const [jugadores] = await pool.query(
      'SELECT id_jugador, nombre, foto_url FROM jugadores ORDER BY nombre ASC'
    );
    res.json(jugadores);
  } catch (err) {
    console.error('Error al listar jugadores:', err);
    res.status(500).json({ error: 'Error al listar jugadores.' });
  }
});

// Candidatos a árbitro: todos los jugadores + sustitutos marcados como árbitro (flag gestionado desde Java)
app.get('/api/admin/arbitros-disponibles', async (req, res) => {
  try {
    const [jugadores] = await pool.query(
      "SELECT id_jugador AS id, nombre, foto_url, 'JUGADOR' AS tipo FROM jugadores ORDER BY nombre ASC"
    );
    const [sustitutos] = await pool.query(
      "SELECT id_sustituto AS id, nombre, foto_url, 'SUSTITUTO' AS tipo FROM sustitutos WHERE arbitro = 1 ORDER BY nombre ASC"
    );
    res.json([...jugadores, ...sustitutos]);
  } catch (err) {
    console.error('Error al listar candidatos a árbitro:', err);
    res.status(500).json({ error: 'Error al listar candidatos a árbitro.' });
  }
});

// Listar todos los partidos y su estado actual
app.get('/api/admin/partidos', async (req, res) => {
  try {
    const [partidos] = await pool.query(
      `SELECT p.id_partido, p.id_jornada, p.id_local, p.id_visitante, p.fecha,
              p.goles_local, p.goles_visitante, p.clave_acceso, p.minuto_actual, p.estado,
              p.id_arbitro, p.tipo_arbitro,
              el.nombre AS local_nombre,
              ev.nombre AS visitante_nombre,
              COALESCE(jarb.nombre, sarb.nombre) AS arbitro_nombre,
              COALESCE(jarb.foto_url, sarb.foto_url) AS arbitro_foto
       FROM partidos p
       JOIN equipos el ON p.id_local = el.id_equipo
       JOIN equipos ev ON p.id_visitante = ev.id_equipo
       LEFT JOIN jugadores jarb ON p.tipo_arbitro = 'JUGADOR' AND p.id_arbitro = jarb.id_jugador
       LEFT JOIN sustitutos sarb ON p.tipo_arbitro = 'SUSTITUTO' AND p.id_arbitro = sarb.id_sustituto
       ORDER BY p.id_partido DESC`
    );
    res.json(partidos);
  } catch (err) {
    console.error('Error al listar partidos:', err);
    res.status(500).json({ error: 'Error al consultar partidos.' });
  }
});

// Asignar árbitro (jugador) y generar clave de acceso (incluso a mitad de partido)
app.post('/api/admin/partido/:idPartido/asignar-arbitro', async (req, res) => {
  try {
    const { idPartido } = req.params;
    const { idJugador, claveAcceso, tipoArbitro } = req.body;

    if (!claveAcceso || !claveAcceso.trim()) {
      return res.status(400).json({ error: 'Debes proporcionar o generar una clave de acceso.' });
    }

    // El árbitro puede ser un jugador o un sustituto (solo los marcados con arbitro = 1)
    const tipo = tipoArbitro === 'SUSTITUTO' ? 'SUSTITUTO' : 'JUGADOR';

    await pool.query(
      `UPDATE partidos 
       SET id_arbitro = ?, tipo_arbitro = ?, clave_acceso = ?
       WHERE id_partido = ?`,
      [idJugador || null, tipo, claveAcceso.trim(), idPartido]
    );

    res.json({
      message: 'Árbitro y clave asignados con éxito. Todos los datos del partido se conservan.',
      id_partido: idPartido,
      id_arbitro: idJugador,
      tipo_arbitro: tipo,
      clave_acceso: claveAcceso.trim()
    });
  } catch (err) {
    console.error('Error al asignar árbitro:', err);
    res.status(500).json({ error: 'Error al guardar asignación de árbitro.' });
  }
});

// Parar / Pausar arbitraje
app.post('/api/admin/partido/:idPartido/pausar', async (req, res) => {
  try {
    const { idPartido } = req.params;
    const { minuto } = req.body;

    const minutoGuardar = (minuto !== undefined && minuto !== null) ? Number(minuto) : undefined;

    if (minutoGuardar !== undefined) {
      await pool.query(
        "UPDATE partidos SET estado = 'PAUSADO', minuto_actual = ? WHERE id_partido = ?",
        [minutoGuardar, idPartido]
      );
    } else {
      await pool.query(
        "UPDATE partidos SET estado = 'PAUSADO' WHERE id_partido = ?",
        [idPartido]
      );
    }

    res.json({ message: 'Arbitraje pausado.', estado: 'PAUSADO' });
  } catch (err) {
    console.error('Error al pausar arbitraje:', err);
    res.status(500).json({ error: 'Error al pausar el arbitraje.' });
  }
});

// Reanudar arbitraje
app.post('/api/admin/partido/:idPartido/reanudar', async (req, res) => {
  try {
    const { idPartido } = req.params;
    await pool.query("UPDATE partidos SET estado = 'EN_CURSO' WHERE id_partido = ?", [idPartido]);
    res.json({ message: 'Arbitraje reanudado.', estado: 'EN_CURSO' });
  } catch (err) {
    console.error('Error al reanudar arbitraje:', err);
    res.status(500).json({ error: 'Error al reanudar arbitraje.' });
  }
});

// Añadir jugador a la alineación del partido
app.post('/api/admin/partido/:idPartido/alineacion', async (req, res) => {
  try {
    const { idPartido } = req.params;
    const { idEquipo, idJugador } = req.body;

    if (!idEquipo || !idJugador) {
      return res.status(400).json({ error: 'Equipo y Jugador son obligatorios.' });
    }

    await pool.query(
      'INSERT INTO alineaciones (id_partido, id_equipo, id_jugador) VALUES (?, ?, ?)',
      [idPartido, idEquipo, idJugador]
    );

    res.json({ message: 'Jugador añadido a la convocatoria.' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'El jugador ya está convocado en este partido.' });
    }
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// ENDPOINTS OFICIALES DEL ÁRBITRO
// ==========================================

// Login con clave única
app.post('/api/arbitro/login', async (req, res) => {
  try {
    const { claveAcceso } = req.body;
    if (!claveAcceso || !claveAcceso.trim()) {
      return res.status(400).json({ error: 'Debes proporcionar la clave de acceso.' });
    }

    const [partidos] = await pool.query(
      `SELECT p.id_partido, p.id_jornada, p.id_local, p.id_visitante, p.estado,
              p.goles_local, p.goles_visitante, p.fecha, p.minuto_actual,
              el.nombre AS local_nombre, ev.nombre AS visitante_nombre,
              COALESCE(jarb.nombre, sarb.nombre) AS arbitro_nombre
       FROM partidos p
       JOIN equipos el ON p.id_local = el.id_equipo
       JOIN equipos ev ON p.id_visitante = ev.id_equipo
       LEFT JOIN jugadores jarb ON p.tipo_arbitro = 'JUGADOR' AND p.id_arbitro = jarb.id_jugador
       LEFT JOIN sustitutos sarb ON p.tipo_arbitro = 'SUSTITUTO' AND p.id_arbitro = sarb.id_sustituto
       WHERE p.clave_acceso = ? AND p.estado <> 'FINALIZADO'`,
      [claveAcceso.trim()]
    );

    if (partidos.length === 0) {
      return res.status(401).json({
        error: 'Clave no válida o el partido asociado ya ha finalizado.'
      });
    }

    const partido = partidos[0];
    const token = Buffer.from(`${partido.id_partido}:${claveAcceso}:${Date.now()}`).toString('base64');

    res.json({
      message: 'Acceso autorizado',
      token,
      partido
    });
  } catch (err) {
    console.error('Error en login arbitro:', err);
    res.status(500).json({ error: 'Error del servidor al autenticar árbitro.' });
  }
});

// Consultar alineaciones
app.get('/api/arbitro/partido/:idPartido/alineaciones', async (req, res) => {
  try {
    const { idPartido } = req.params;

    const [alineaciones] = await pool.query(
      `SELECT a.id_alineacion, a.id_equipo, 
              COALESCE(j.nombre, s.nombre) AS nombre_jugador,
              COALESCE(j.foto_url, s.foto_url) AS foto_url,
              CASE WHEN j.id_jugador IS NOT NULL THEN 'JUGADOR' ELSE 'SUSTITUTO' END AS tipo_convocado
       FROM alineaciones a
       LEFT JOIN jugadores j ON a.id_jugador = j.id_jugador
       LEFT JOIN sustitutos s ON a.id_sustituto = s.id_sustituto
       WHERE a.id_partido = ?
       ORDER BY a.id_equipo ASC, nombre_jugador ASC`,
      [idPartido]
    );

    res.json(alineaciones);
  } catch (err) {
    console.error('Error al obtener alineaciones:', err);
    res.status(500).json({ error: 'Error al consultar las alineaciones del partido.' });
  }
});

// Consultar eventos y estado actual del partido
app.get('/api/arbitro/partido/:idPartido/eventos', async (req, res) => {
  try {
    const { idPartido } = req.params;

    const [eventos] = await pool.query(
      `SELECT e.id_evento, e.id_partido, e.id_alineacion, e.tipo, e.minuto,
              a.id_equipo,
              COALESCE(j.nombre, s.nombre) AS nombre_jugador,
              eq.nombre AS nombre_equipo
       FROM eventos e
       JOIN alineaciones a ON e.id_alineacion = a.id_alineacion
       JOIN equipos eq ON a.id_equipo = eq.id_equipo
       LEFT JOIN jugadores j ON a.id_jugador = j.id_jugador
       LEFT JOIN sustitutos s ON a.id_sustituto = s.id_sustituto
       WHERE e.id_partido = ?
       ORDER BY e.minuto DESC, e.id_evento DESC`,
      [idPartido]
    );

    const [partidos] = await pool.query(
      'SELECT id_partido, goles_local, goles_visitante, estado, minuto_actual FROM partidos WHERE id_partido = ?',
      [idPartido]
    );

    res.json({
      partido: partidos[0] || null,
      eventos
    });
  } catch (err) {
    console.error('Error al consultar eventos:', err);
    res.status(500).json({ error: 'Error al consultar los eventos del partido.' });
  }
});

// Registrar evento en vivo
app.post('/api/arbitro/evento', async (req, res) => {
  const { idPartido, idAlineacion, tipo, minuto } = req.body;

  if (!idPartido || !idAlineacion || !tipo || minuto === undefined) {
    return res.status(400).json({ error: 'Faltan parámetros obligatorios del evento.' });
  }

  // Verificar si está pausado
  const [chk] = await pool.query('SELECT estado FROM partidos WHERE id_partido = ?', [idPartido]);
  if (chk.length > 0 && chk[0].estado === 'PAUSADO') {
    return res.status(403).json({ error: 'El arbitraje está pausado por el administrador.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [insertResult] = await connection.query(
      'INSERT INTO eventos (id_partido, id_alineacion, tipo, minuto) VALUES (?, ?, ?, ?)',
      [idPartido, idAlineacion, tipo, minuto]
    );

    if (tipo === 'GOL') {
      const [alinRows] = await connection.query(
        'SELECT a.id_equipo, p.id_local, p.id_visitante FROM alineaciones a JOIN partidos p ON a.id_partido = p.id_partido WHERE a.id_alineacion = ?',
        [idAlineacion]
      );

      if (alinRows.length > 0) {
        const { id_equipo, id_local, id_visitante } = alinRows[0];
        if (id_equipo === id_local) {
          await connection.query('UPDATE partidos SET goles_local = goles_local + 1 WHERE id_partido = ?', [idPartido]);
        } else if (id_equipo === id_visitante) {
          await connection.query('UPDATE partidos SET goles_visitante = goles_visitante + 1 WHERE id_partido = ?', [idPartido]);
        }
      }
    }

    // Actualizar minuto actual del partido y pasar a EN_CURSO si estaba pendiente
    await connection.query(
      `UPDATE partidos 
       SET minuto_actual = ?,
           estado = CASE WHEN estado = 'PENDIENTE' THEN 'EN_CURSO' ELSE estado END 
       WHERE id_partido = ?`,
      [minuto, idPartido]
    );

    await connection.commit();

    const [partidoActualizado] = await pool.query(
      'SELECT goles_local, goles_visitante, estado, minuto_actual FROM partidos WHERE id_partido = ?',
      [idPartido]
    );

    res.status(201).json({
      message: 'Evento registrado con éxito',
      id_evento: insertResult.insertId,
      tipo,
      minuto,
      partido: partidoActualizado[0]
    });
  } catch (err) {
    await connection.rollback();
    console.error('Error al registrar evento:', err);
    res.status(500).json({ error: 'Error al registrar el evento.' });
  } finally {
    connection.release();
  }
});

// Actualizar minuto periódicamente desde el cliente
app.post('/api/arbitro/partido/:idPartido/minuto', async (req, res) => {
  try {
    const { idPartido } = req.params;
    const { minuto } = req.body;
    if (minuto !== undefined) {
      await pool.query('UPDATE partidos SET minuto_actual = ? WHERE id_partido = ?', [minuto, idPartido]);
    }
    res.json({ ok: true, minuto });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Deshacer evento
app.delete('/api/arbitro/evento/:idEvento', async (req, res) => {
  const { idEvento } = req.params;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [eventoRows] = await connection.query(
      `SELECT e.id_evento, e.id_partido, e.tipo, a.id_equipo, p.id_local, p.id_visitante
       FROM eventos e
       JOIN alineaciones a ON e.id_alineacion = a.id_alineacion
       JOIN partidos p ON e.id_partido = p.id_partido
       WHERE e.id_evento = ?`,
      [idEvento]
    );

    if (eventoRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: 'Evento no encontrado.' });
    }

    const ev = eventoRows[0];

    if (ev.tipo === 'GOL') {
      if (ev.id_equipo === ev.id_local) {
        await connection.query('UPDATE partidos SET goles_local = GREATEST(0, goles_local - 1) WHERE id_partido = ?', [ev.id_partido]);
      } else if (ev.id_equipo === ev.id_visitante) {
        await connection.query('UPDATE partidos SET goles_visitante = GREATEST(0, goles_visitante - 1) WHERE id_partido = ?', [ev.id_partido]);
      }
    }

    await connection.query('DELETE FROM eventos WHERE id_evento = ?', [idEvento]);

    await connection.commit();

    const [partidoActualizado] = await pool.query(
      'SELECT goles_local, goles_visitante, estado, minuto_actual FROM partidos WHERE id_partido = ?',
      [ev.id_partido]
    );

    res.json({
      message: 'Evento eliminado correctamente.',
      partido: partidoActualizado[0]
    });
  } catch (err) {
    await connection.rollback();
    console.error('Error al deshacer evento:', err);
    res.status(500).json({ error: 'Error al deshacer el evento.' });
  } finally {
    connection.release();
  }
});

// Finalizar partido
app.post('/api/arbitro/partido/:idPartido/estado', async (req, res) => {
  const { idPartido } = req.params;
  const { estado } = req.body;

  try {
    await pool.query('UPDATE partidos SET estado = ? WHERE id_partido = ?', [estado, idPartido]);
    res.json({ message: `Estado actualizado a ${estado}`, estado });
  } catch (err) {
    console.error('Error al actualizar estado:', err);
    res.status(500).json({ error: 'Error al cambiar estado.' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  const adminCfg = readAdminConfig();
  console.log(`[Árbitro App] Servidor activo en http://localhost:${PORT}`);
  console.log(`[Admin] Usuario: ${adminCfg.username} | Password: ${adminCfg.password}`);
});
