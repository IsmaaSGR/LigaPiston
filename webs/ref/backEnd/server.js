const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const pool = require('./db');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;

// ==========================================
// CORS — Producción: dominios permitidos
// ==========================================
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:3002'
];
if (process.env.FRONTEND_URL) {
  allowedOrigins.push(process.env.FRONTEND_URL);
}

app.use(cors({
  origin: function (origin, cb) {
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('No permitido por CORS'), false);
  },
  credentials: true
}));

app.use(express.json());

app.use(express.static(path.resolve(__dirname, '../frontEnd')));

// ==========================================
// SERVIR FOTOS DESDE LA BASE DE DATOS
// Endpoint: GET /api/foto/jugador/:id  y  GET /api/foto/sustituto/:id
// ==========================================
app.get('/api/foto/jugador/:id', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT foto_blob, foto_mime, nombre FROM jugadores WHERE id_jugador = ?',
      [req.params.id]
    );
    if (rows.length === 0 || !rows[0].foto_blob) {
      return res.status(404).json({ error: 'Foto no encontrada.' });
    }
    const foto = rows[0];
    res.set('Content-Type', foto.foto_mime || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(foto.foto_blob));
  } catch (err) {
    console.error('Error al servir foto de jugador:', err);
    res.status(500).json({ error: 'Error al obtener la foto.' });
  }
});

app.get('/api/foto/sustituto/:id', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT foto_blob, foto_mime, nombre FROM sustitutos WHERE id_sustituto = ?',
      [req.params.id]
    );
    if (rows.length === 0 || !rows[0].foto_blob) {
      return res.status(404).json({ error: 'Foto no encontrada.' });
    }
    const foto = rows[0];
    res.set('Content-Type', foto.foto_mime || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(foto.foto_blob));
  } catch (err) {
    console.error('Error al servir foto de sustituto:', err);
    res.status(500).json({ error: 'Error al obtener la foto.' });
  }
});

// ==========================================
// AUTENTICACIÓN ADMIN
// ==========================================
const ADMIN_CONFIG_PATH = path.resolve(__dirname, '../../../config/admin.json');

function readAdminConfig() {
  try {
    return JSON.parse(fs.readFileSync(ADMIN_CONFIG_PATH, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return { username: 'admin', password: 'changeme' };
  }
}

function getAdminToken() {
  const cfg = readAdminConfig();
  return 'admin-token-' + Buffer.from(`${cfg.username}:${cfg.password}`).toString('base64');
}

function generarPin() {
  return 'ARB-' + crypto.randomInt(1000, 9999);
}

// El panel del árbitro manda la clave con cada petición. Así, si el admin
// cambia el árbitro/PIN, la pestaña antigua deja de poder anotar en cuanto
// sincroniza, sin necesidad de sesiones persistentes en el servidor.
function claveDePeticion(req) {
  const header = req.get ? req.get('X-Ref-Key') : '';
  const body = req.body && req.body.claveAcceso;
  const query = req.query && req.query.clave;
  return String(header || body || query || '').trim();
}

async function exigirClaveArbitro(req, res, idPartido) {
  const clave = claveDePeticion(req);
  if (!clave) {
    res.status(401).json({ error: 'Inicia sesión con la clave del partido.', claveInvalida: true });
    return null;
  }

  const [rows] = await pool.query(
    'SELECT clave_acceso, estado FROM partidos WHERE id_partido = ?',
    [idPartido]
  );
  if (rows.length === 0) {
    res.status(404).json({ error: 'Partido no encontrado.' });
    return null;
  }
  if (!rows[0].clave_acceso || String(rows[0].clave_acceso).trim() !== clave) {
    res.status(401).json({
      error: 'La clave de este partido ha cambiado. Vuelve a iniciar sesión.',
      claveInvalida: true
    });
    return null;
  }
  return rows[0];
}

// Carga 6 jugadores por defecto de cada equipo (los de equipo_jugadores)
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
  if (Number(ya[0].n) > 0) {
    return Number(ya[0].n);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    let insertados = 0;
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

// Candidatos a árbitro: todos los jugadores + sustitutos marcados como árbitro
app.get('/api/admin/arbitros-disponibles', async (req, res) => {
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
              COALESCE(jarb.nombre, sarb.nombre, parb.nombre) AS arbitro_nombre,
              COALESCE(jarb.foto_url, sarb.foto_url, NULL) AS arbitro_foto
       FROM partidos p
       JOIN equipos el ON p.id_local = el.id_equipo
       JOIN equipos ev ON p.id_visitante = ev.id_equipo
       LEFT JOIN jugadores jarb ON p.tipo_arbitro = 'JUGADOR' AND p.id_arbitro = jarb.id_jugador
       LEFT JOIN sustitutos sarb ON p.tipo_arbitro = 'SUSTITUTO' AND p.id_arbitro = sarb.id_sustituto
       LEFT JOIN participante parb ON p.tipo_arbitro = 'PARTICIPANTE' AND p.id_arbitro = parb.id_participante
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

    // El árbitro puede ser un jugador, un sustituto o un participante.
    const tipo = tipoArbitro === 'SUSTITUTO'
      ? 'SUSTITUTO'
      : tipoArbitro === 'PARTICIPANTE' ? 'PARTICIPANTE' : 'JUGADOR';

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

// Preparar partido en un clic: asigna árbitro, genera PIN si falta y carga 6 jugadores por equipo.
app.post('/api/admin/partido/:idPartido/preparar', async (req, res) => {
  try {
    const { idPartido } = req.params;
    const { idJugador, tipoArbitro, claveAcceso } = req.body || {};
    const tipo = tipoArbitro === 'SUSTITUTO'
      ? 'SUSTITUTO'
      : tipoArbitro === 'PARTICIPANTE' ? 'PARTICIPANTE' : 'JUGADOR';
    const pin = (claveAcceso || '').trim() || generarPin();

    await pool.query(
      `UPDATE partidos
       SET id_arbitro = ?, tipo_arbitro = ?, clave_acceso = ?,
           estado = CASE WHEN estado = 'FINALIZADO' THEN 'PENDIENTE' ELSE estado END
       WHERE id_partido = ?`,
      [idJugador || null, tipo, pin, idPartido]
    );

    const insertados = await cargarAlineacionPorDefecto(idPartido);

    res.json({
      ok: true,
      message: 'Partido preparado: árbitro asignado y 6 jugadores por equipo cargados.',
      id_partido: idPartido,
      clave_acceso: pin,
      jugadores_cargados: insertados
    });
  } catch (err) {
    console.error('Error al preparar partido:', err);
    res.status(500).json({ error: err.message });
  }
});

// Cargar/extraer alineación por defecto desde el admin
app.post('/api/admin/partido/:idPartido/alineacion/default', async (req, res) => {
  try {
    const insertados = await cargarAlineacionPorDefecto(req.params.idPartido);
    res.json({ ok: true, jugadores_cargados: insertados });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Parar / Pausar arbitraje
app.post('/api/admin/partido/:idPartido/pausar', async (req, res) => {
  try {
    const { idPartido } = req.params;
    const { minuto } = req.body || {};

    const [partidoRows] = await pool.query(
      'SELECT estado FROM partidos WHERE id_partido = ?',
      [idPartido]
    );
    if (partidoRows.length === 0) {
      return res.status(404).json({ error: 'Partido no encontrado.' });
    }
    if (partidoRows[0].estado === 'FINALIZADO' || partidoRows[0].estado === 'CANCELADO') {
      return res.status(409).json({ error: 'El partido ya está cerrado.' });
    }
    if (partidoRows[0].estado === 'PENDIENTE') {
      return res.status(409).json({ error: 'El partido todavía no ha empezado.' });
    }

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
    const [partidoRows] = await pool.query(
      'SELECT estado FROM partidos WHERE id_partido = ?',
      [idPartido]
    );
    if (partidoRows.length === 0) {
      return res.status(404).json({ error: 'Partido no encontrado.' });
    }
    if (partidoRows[0].estado === 'FINALIZADO' || partidoRows[0].estado === 'CANCELADO') {
      return res.status(409).json({ error: 'El partido ya está cerrado.' });
    }
    if (partidoRows[0].estado !== 'PAUSADO' && partidoRows[0].estado !== 'EN_CURSO') {
      return res.status(409).json({ error: 'Solo se puede reanudar un partido pausado.' });
    }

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
              COALESCE(jarb.nombre, sarb.nombre, parb.nombre) AS arbitro_nombre
       FROM partidos p
       JOIN equipos el ON p.id_local = el.id_equipo
       JOIN equipos ev ON p.id_visitante = ev.id_equipo
       LEFT JOIN jugadores jarb ON p.tipo_arbitro = 'JUGADOR' AND p.id_arbitro = jarb.id_jugador
       LEFT JOIN sustitutos sarb ON p.tipo_arbitro = 'SUSTITUTO' AND p.id_arbitro = sarb.id_sustituto
       LEFT JOIN participante parb ON p.tipo_arbitro = 'PARTICIPANTE' AND p.id_arbitro = parb.id_participante
       WHERE p.clave_acceso = ? AND p.estado NOT IN ('FINALIZADO', 'CANCELADO')`,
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
    const partidoClave = await exigirClaveArbitro(req, res, idPartido);
    if (!partidoClave) return;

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

// Jugadores disponibles por equipo para el botón "Cambiar jugadores"
app.get('/api/arbitro/partido/:idPartido/jugadores-disponibles', async (req, res) => {
  try {
    const { idPartido } = req.params;
    const partidoClave = await exigirClaveArbitro(req, res, idPartido);
    if (!partidoClave) return;
    const [partidos] = await pool.query(
      'SELECT id_local, id_visitante FROM partidos WHERE id_partido = ?',
      [idPartido]
    );
    if (partidos.length === 0) return res.status(404).json({ error: 'Partido no encontrado.' });

    const p = partidos[0];
    const ids = [p.id_local, p.id_visitante];
    const [equiposRows] = await pool.query(
      'SELECT id_equipo, nombre FROM equipos WHERE id_equipo IN (?, ?)',
      ids
    );
    const [jugadores] = await pool.query(
      `SELECT ej.id_equipo, j.id_jugador, j.nombre, j.foto_url
       FROM equipo_jugadores ej
       JOIN jugadores j ON j.id_jugador = ej.id_jugador
       WHERE ej.id_equipo IN (?, ?)
       ORDER BY ej.id_equipo ASC, j.id_jugador ASC`,
      ids
    );

    const equipos = ids.map(id => ({
      id_equipo: id,
      nombre: (equiposRows.find(e => e.id_equipo === id) || {}).nombre || `Equipo ${id}`,
      jugadores: jugadores.filter(j => j.id_equipo === id)
    }));

    res.json({ equipos });
  } catch (err) {
    console.error('Error al listar jugadores disponibles:', err);
    res.status(500).json({ error: 'Error al consultar jugadores disponibles.' });
  }
});

// Cargar alineación por defecto desde el panel del árbitro
app.post('/api/arbitro/partido/:idPartido/alineacion/default', async (req, res) => {
  try {
    const partidoClave = await exigirClaveArbitro(req, res, req.params.idPartido);
    if (!partidoClave) return;
    const insertados = await cargarAlineacionPorDefecto(req.params.idPartido);
    res.json({ ok: true, jugadores_cargados: insertados });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reemplazar jugadores convocados (máximo 6 por equipo)
app.post('/api/arbitro/partido/:idPartido/alineacion/reemplazar', async (req, res) => {
  const { idPartido } = req.params;
  const partidoClave = await exigirClaveArbitro(req, res, idPartido);
  if (!partidoClave) return;
  const { jugadoresLocal = [], jugadoresVisitante = [], force = false } = req.body || {};

  if (!Array.isArray(jugadoresLocal) || !Array.isArray(jugadoresVisitante)) {
    return res.status(400).json({ error: 'Listas de jugadores incorrectas.' });
  }
  if (jugadoresLocal.length > 6 || jugadoresVisitante.length > 6) {
    return res.status(400).json({ error: 'Máximo 6 jugadores por equipo.' });
  }

  const idsLocal = jugadoresLocal.map(Number).filter(Boolean);
  const idsVisitante = jugadoresVisitante.map(Number).filter(Boolean);
  const todosIds = [...new Set([...idsLocal, ...idsVisitante])];

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [partidos] = await connection.query(
      'SELECT id_local, id_visitante FROM partidos WHERE id_partido = ?',
      [idPartido]
    );
    if (partidos.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: 'Partido no encontrado.' });
    }

    if (todosIds.length > 0) {
      const placeholders = todosIds.map(() => '?').join(',');
      const [validos] = await connection.query(
        `SELECT COUNT(*) AS n FROM jugadores WHERE id_jugador IN (${placeholders})`,
        todosIds
      );
      if (Number(validos[0].n) !== todosIds.length) {
        await connection.rollback();
        return res.status(400).json({ error: 'Algún jugador no existe en la base de datos.' });
      }
    }

    const [eventos] = await connection.query(
      'SELECT COUNT(*) AS n FROM eventos WHERE id_partido = ?',
      [idPartido]
    );
    if (Number(eventos[0].n) > 0 && !force) {
      await connection.rollback();
      return res.status(409).json({ error: 'Ya hay eventos registrados. Confirma el cambio forzado para borrarlos.' });
    }

    if (force) {
      await connection.query('DELETE FROM eventos WHERE id_partido = ?', [idPartido]);
    }
    await connection.query('DELETE FROM alineaciones WHERE id_partido = ?', [idPartido]);

    const p = partidos[0];
    for (const id of idsLocal) {
      await connection.query(
        'INSERT INTO alineaciones (id_partido, id_equipo, id_jugador) VALUES (?, ?, ?)',
        [idPartido, p.id_local, id]
      );
    }
    for (const id of idsVisitante) {
      await connection.query(
        'INSERT INTO alineaciones (id_partido, id_equipo, id_jugador) VALUES (?, ?, ?)',
        [idPartido, p.id_visitante, id]
      );
    }

    await connection.commit();
    res.json({
      ok: true,
      message: 'Jugadores actualizados.',
      local: idsLocal.length,
      visitante: idsVisitante.length,
      eventos_borrados: force ? true : false
    });
  } catch (err) {
    await connection.rollback();
    console.error('Error al reemplazar alineación:', err);
    res.status(500).json({ error: err.message });
  } finally {
    connection.release();
  }
});

// Empezar partido: estado EN_CURSO, fecha automática y 6 jugadores por equipo si no los hay
app.post('/api/arbitro/partido/:idPartido/iniciar', async (req, res) => {
  try {
    const { idPartido } = req.params;
    const partidoClave = await exigirClaveArbitro(req, res, idPartido);
    if (!partidoClave) return;
    const [chk] = await pool.query('SELECT estado FROM partidos WHERE id_partido = ?', [idPartido]);
    if (chk.length === 0) return res.status(404).json({ error: 'Partido no encontrado.' });
    if (chk[0].estado === 'FINALIZADO') {
      return res.status(409).json({ error: 'Este partido ya está finalizado.' });
    }
    if (chk[0].estado === 'CANCELADO') {
      return res.status(409).json({ error: 'Este partido está cancelado.' });
    }
    if (chk[0].estado === 'PAUSADO') {
      return res.status(409).json({ error: 'El partido está pausado. Espera a que el administrador lo reanude.' });
    }

    const insertados = await cargarAlineacionPorDefecto(idPartido);
    await pool.query(
      `UPDATE partidos
       SET estado = 'EN_CURSO',
           minuto_actual = CASE WHEN minuto_actual < 1 THEN 1 ELSE minuto_actual END,
           fecha = COALESCE(fecha, NOW())
       WHERE id_partido = ?`,
      [idPartido]
    );

    const [rows] = await pool.query(
      `SELECT p.id_partido, p.id_jornada, p.id_local, p.id_visitante, p.fecha,
              p.goles_local, p.goles_visitante, p.minuto_actual, p.estado,
              el.nombre AS local_nombre, ev.nombre AS visitante_nombre
       FROM partidos p
       JOIN equipos el ON p.id_local = el.id_equipo
       JOIN equipos ev ON p.id_visitante = ev.id_equipo
       WHERE p.id_partido = ?`,
      [idPartido]
    );

    res.json({
      ok: true,
      message: 'Partido iniciado. Alineación por defecto cargada si no se cambió.',
      partido: rows[0],
      jugadores_cargados: insertados
    });
  } catch (err) {
    console.error('Error al iniciar partido:', err);
    res.status(500).json({ error: err.message });
  }
});

// Consultar eventos y estado actual del partido
app.get('/api/arbitro/partido/:idPartido/eventos', async (req, res) => {
  try {
    const { idPartido } = req.params;
    const partidoClave = await exigirClaveArbitro(req, res, idPartido);
    if (!partidoClave) return;

    const [eventos] = await pool.query(
      `SELECT e.id_evento, e.id_partido, e.id_alineacion, e.id_equipo, e.tipo, e.minuto,
              COALESCE(e.id_equipo, a.id_equipo) AS id_equipo_efectivo,
              COALESCE(j.nombre, s.nombre) AS nombre_jugador,
              eq.nombre AS nombre_equipo
       FROM eventos e
       LEFT JOIN alineaciones a ON e.id_alineacion = a.id_alineacion
       LEFT JOIN equipos eq ON eq.id_equipo = COALESCE(e.id_equipo, a.id_equipo)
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
  const {
    idPartido,
    idAlineacion,
    idEquipo,
    tipo,
    minuto,
    idAlineacionAsistencia,
    confirmarSegundaAmarilla
  } = req.body;

  if (!idPartido || !tipo || minuto === undefined) {
    return res.status(400).json({ error: 'Faltan parámetros obligatorios del evento.' });
  }

  const partidoClave = await exigirClaveArbitro(req, res, idPartido);
  if (!partidoClave) return;

  // La asistencia ya no es un evento independiente: solo se guarda junto a un GOL.
  const tiposPermitidos = ['GOL', 'AMARILLA', 'ROJA', 'PENALTI', 'PENALTI_NO_GOL'];
  if (!tiposPermitidos.includes(tipo)) {
    return res.status(400).json({
      error: 'Tipo de evento no válido. La asistencia solo se anota junto a un gol.'
    });
  }

  const esPenalti = tipo === 'PENALTI' || tipo === 'PENALTI_NO_GOL';
  if (!idAlineacion) {
    return res.status(400).json({ error: 'Indica el jugador del evento.' });
  }
  if (esPenalti && !idEquipo) {
    return res.status(400).json({ error: 'Indica a qué equipo va a favor el penalti.' });
  }
  if (idAlineacionAsistencia && tipo !== 'GOL') {
    return res.status(400).json({ error: 'Solo se puede anotar una asistencia cuando hay un gol.' });
  }

  // Verificar si está pausado
  const [chk] = await pool.query('SELECT estado, id_local, id_visitante FROM partidos WHERE id_partido = ?', [idPartido]);
  if (chk.length === 0) {
    return res.status(404).json({ error: 'Partido no encontrado.' });
  }
  if (chk[0].estado === 'PAUSADO') {
    return res.status(403).json({ error: 'El arbitraje está pausado por el administrador.' });
  }
  if (chk[0].estado === 'FINALIZADO') {
    return res.status(409).json({ error: 'El partido ya está finalizado.' });
  }
  if (chk[0].estado === 'CANCELADO') {
    return res.status(409).json({ error: 'El partido está cancelado.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [alinRows] = await connection.query(
      'SELECT id_equipo FROM alineaciones WHERE id_alineacion = ? AND id_partido = ?',
      [idAlineacion, idPartido]
    );
    if (alinRows.length === 0) {
      await connection.rollback();
      return res.status(400).json({ error: 'El jugador no pertenece a la alineación de este partido.' });
    }

    let idEquipoFinal = Number(alinRows[0].id_equipo);
    if (esPenalti) {
      const idEquipoPenalti = Number(idEquipo);
      if (idEquipoPenalti !== Number(chk[0].id_local) && idEquipoPenalti !== Number(chk[0].id_visitante)) {
        await connection.rollback();
        return res.status(400).json({ error: 'El equipo del penalti no juega este partido.' });
      }

      const idEquipoRival = idEquipoPenalti === Number(chk[0].id_local)
        ? Number(chk[0].id_visitante)
        : Number(chk[0].id_local);

      // Al anotar un penalti se elige al jugador del equipo CONTRARIO que lo cometió.
      if (Number(idEquipoFinal) !== idEquipoRival) {
        await connection.rollback();
        return res.status(400).json({
          error: 'El jugador que cometió el penalti debe pertenecer al equipo contrario.'
        });
      }
      idEquipoFinal = idEquipoPenalti;
    }

    // Validar la asistencia (solo para goles y siempre del mismo equipo que el goleador)
    let idAsistenciaFinal = null;
    if (idAlineacionAsistencia) {
      const [asistRows] = await connection.query(
        'SELECT id_equipo FROM alineaciones WHERE id_alineacion = ? AND id_partido = ?',
        [idAlineacionAsistencia, idPartido]
      );
      if (asistRows.length === 0) {
        await connection.rollback();
        return res.status(400).json({ error: 'El asistente no pertenece a la alineación de este partido.' });
      }
      if (Number(asistRows[0].id_equipo) !== Number(idEquipoFinal)) {
        await connection.rollback();
        return res.status(400).json({ error: 'La asistencia debe ser de un jugador del mismo equipo que el goleador.' });
      }
      if (Number(idAlineacionAsistencia) === Number(idAlineacion)) {
        await connection.rollback();
        return res.status(400).json({ error: 'El goleador no puede ser el asistente de su propio gol.' });
      }
      idAsistenciaFinal = Number(idAlineacionAsistencia);
    }

    // Aviso de segunda amarilla: el cliente debe confirmar antes de registrarla.
    if (tipo === 'AMARILLA' && !confirmarSegundaAmarilla) {
      const [amarillas] = await connection.query(
        "SELECT COUNT(*) AS n FROM eventos WHERE id_partido = ? AND id_alineacion = ? AND tipo = 'AMARILLA'",
        [idPartido, idAlineacion]
      );
      if (Number(amarillas[0].n) > 0) {
        await connection.rollback();
        return res.status(409).json({
          error: 'Segunda amarilla: el jugador ya tiene una tarjeta amarilla en este partido.',
          segundaAmarilla: true,
          amarillasPrevias: Number(amarillas[0].n),
          requiereConfirmacion: true
        });
      }
    }

    const [insertResult] = await connection.query(
      'INSERT INTO eventos (id_partido, id_alineacion, id_equipo, tipo, minuto) VALUES (?, ?, ?, ?, ?)',
      [idPartido, idAlineacion, idEquipoFinal, tipo, minuto]
    );
    const insertId = insertResult.insertId;

    if (idAsistenciaFinal) {
      await connection.query(
        'INSERT INTO eventos (id_partido, id_alineacion, id_equipo, tipo, minuto) VALUES (?, ?, ?, ?, ?)',
        [idPartido, idAsistenciaFinal, idEquipoFinal, 'ASISTENCIA', minuto]
      );
    }

    if (tipo === 'GOL' || tipo === 'PENALTI') {
      if (idEquipoFinal === Number(chk[0].id_local)) {
        await connection.query('UPDATE partidos SET goles_local = goles_local + 1 WHERE id_partido = ?', [idPartido]);
      } else if (idEquipoFinal === Number(chk[0].id_visitante)) {
        await connection.query('UPDATE partidos SET goles_visitante = goles_visitante + 1 WHERE id_partido = ?', [idPartido]);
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
      id_evento: insertId,
      tipo,
      minuto,
      asistencia: Boolean(idAsistenciaFinal),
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
    const partidoClave = await exigirClaveArbitro(req, res, idPartido);
    if (!partidoClave) return;
    const { minuto } = req.body || {};

    const [partidoRows] = await pool.query(
      'SELECT estado FROM partidos WHERE id_partido = ?',
      [idPartido]
    );
    if (partidoRows.length === 0) {
      return res.status(404).json({ error: 'Partido no encontrado.' });
    }
    if (partidoRows[0].estado === 'FINALIZADO' || partidoRows[0].estado === 'CANCELADO') {
      return res.status(409).json({ error: 'El partido ya está cerrado.' });
    }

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

  const [eventoDueno] = await pool.query(
    'SELECT id_partido FROM eventos WHERE id_evento = ?',
    [idEvento]
  );
  if (eventoDueno.length === 0) {
    return res.status(404).json({ error: 'Evento no encontrado.' });
  }
  const partidoClave = await exigirClaveArbitro(req, res, eventoDueno[0].id_partido);
  if (!partidoClave) return;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [eventoRows] = await connection.query(
      `SELECT e.id_evento, e.id_partido, e.tipo, p.id_local, p.id_visitante,
              COALESCE(e.id_equipo, a.id_equipo) AS id_equipo
       FROM eventos e
       JOIN partidos p ON e.id_partido = p.id_partido
       LEFT JOIN alineaciones a ON e.id_alineacion = a.id_alineacion
       WHERE e.id_evento = ?`,
      [idEvento]
    );

    if (eventoRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: 'Evento no encontrado.' });
    }

    const ev = eventoRows[0];

    if (ev.tipo === 'GOL' || ev.tipo === 'PENALTI') {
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
    const partidoClave = await exigirClaveArbitro(req, res, idPartido);
    if (!partidoClave) return;
    if (!['EN_CURSO', 'PAUSADO'].includes(estado)) {
      return res.status(400).json({ error: 'Estado no permitido para el árbitro.' });
    }
    if (['FINALIZADO', 'CANCELADO'].includes(partidoClave.estado)) {
      return res.status(409).json({ error: 'El partido ya está cerrado.' });
    }
    await pool.query('UPDATE partidos SET estado = ? WHERE id_partido = ?', [estado, idPartido]);
    res.json({ message: `Estado actualizado a ${estado}`, estado });
  } catch (err) {
    console.error('Error al actualizar estado:', err);
    res.status(500).json({ error: 'Error al cambiar estado.' });
  }
});

async function ensureRefSchema() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS participante (
        id_participante INT AUTO_INCREMENT PRIMARY KEY,
        nombre          VARCHAR(80) NOT NULL UNIQUE,
        arbitro         TINYINT(1) NOT NULL DEFAULT 1,
        creado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    const [cols] = await pool.query("SHOW COLUMNS FROM partidos LIKE 'tipo_arbitro'");
    if (cols.length && !String(cols[0].Type || '').toUpperCase().includes("'PARTICIPANTE'")) {
      await pool.query(
        "ALTER TABLE partidos MODIFY COLUMN tipo_arbitro ENUM('JUGADOR','SUSTITUTO','PARTICIPANTE') NOT NULL DEFAULT 'JUGADOR'"
      );
    }
  } catch (err) {
    console.error('No se pudieron aplicar las migraciones del servidor de árbitro:', err.message);
  }
}

ensureRefSchema().finally(() => {
  app.listen(PORT, '0.0.0.0', () => {
    const adminCfg = readAdminConfig();
    console.log(`[Árbitro App] Servidor activo en http://localhost:${PORT}`);
    console.log(`[Admin] Usuario: ${adminCfg.username} | Password: ${adminCfg.password}`);
  });
});
