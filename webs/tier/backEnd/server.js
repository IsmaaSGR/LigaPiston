const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const pool = require('./db');
const crearRouterSustitutos = require('./sustitutos');
const crearAdminLigaRouter = require('./adminLiga');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Directorio compartido de imágenes de jugadores
const playersUploadDir = path.resolve(__dirname, '../../../resources/players');
if (!fs.existsSync(playersUploadDir)) {
  fs.mkdirSync(playersUploadDir, { recursive: true });
}

// Configuración de Multer para fotos
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, playersUploadDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname);
    const sanitizedName = (req.body.nombre || 'player')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]/g, '_');
    const uniqueSuffix = Date.now();
    cb(null, `${sanitizedName}_${uniqueSuffix}${ext}`);
  }
});

const upload = multer({
  storage: storage,
  fileFilter: function (req, file, cb) {
    const allowed = /jpeg|jpg|png|webp|gif/;
    const ext = allowed.test(path.extname(file.originalname).toLowerCase());
    const mime = allowed.test(file.mimetype);
    if (ext && mime) {
      return cb(null, true);
    }
    cb(new Error('Solo se permiten imágenes (JPEG, PNG, WEBP, GIF).'));
  },
  limits: { fileSize: 5 * 1024 * 1024 }
});

// Estáticos
app.use('/resources/players', express.static(playersUploadDir));
app.use(express.static(path.resolve(__dirname, '../frontEnd')));

// ==========================================
// SEGURIDAD Y AUTENTICACIÓN ADMIN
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

// POST /api/admin/login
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
  return res.status(401).json({ error: 'Usuario o contraseña de administrador incorrectos.' });
});

// ==========================================
// ENDPOINTS DE JUGADORES Y CLAVES DE VOTACIÓN
// ==========================================

// Autenticación de un jugador para votar con su CLAVE DE ACCESO
// POST /api/votante/login
app.post('/api/votante/login', async (req, res) => {
  try {
    const { claveAcceso } = req.body || {};
    if (!claveAcceso || !claveAcceso.trim()) {
      return res.status(400).json({ error: 'Debes introducir tu clave de acceso.' });
    }

    const [rows] = await pool.query(
      'SELECT id_jugador, nombre, foto_url, clave_votacion, voto_completado FROM jugadores WHERE clave_votacion = ?',
      [claveAcceso.trim()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Clave de acceso no válida.' });
    }

    const jugador = rows[0];

    // Verificar si ya ha votado (clave de un solo uso)
    if (jugador.voto_completado) {
      return res.status(403).json({
        error: `El jugador ${jugador.nombre} ya ha completado su votación. Las claves son de un solo uso.`
      });
    }

    res.json({
      ok: true,
      jugador: {
        id_jugador: jugador.id_jugador,
        nombre: jugador.nombre,
        foto_url: jugador.foto_url
      }
    });
  } catch (err) {
    console.error('Error al validar clave votante:', err);
    res.status(500).json({ error: 'Error del servidor al validar clave.' });
  }
});

// Generar o regenerar clave de votación para un jugador (SOLO ADMIN)
// POST /api/admin/jugador/:id/generar-clave
app.post('/api/admin/jugador/:id/generar-clave', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const pin = 'VOTE-' + Math.floor(1000 + Math.random() * 9000);

    // Al generar nueva clave, restablece voto_completado a FALSE por si el admin quiere permitirle volver a votar
    await pool.query(
      'UPDATE jugadores SET clave_votacion = ?, voto_completado = FALSE WHERE id_jugador = ?',
      [pin, id]
    );

    res.json({ message: 'Nueva clave generada', id_jugador: id, clave_votacion: pin });
  } catch (err) {
    res.status(500).json({ error: 'Error al generar clave: ' + err.message });
  }
});

// Generar claves para TODOS los jugadores que no tengan o regenerar todas (SOLO ADMIN)
app.post('/api/admin/jugadores/generar-todas-claves', requireAdmin, async (req, res) => {
  try {
    const [jugadores] = await pool.query('SELECT id_jugador FROM jugadores');
    for (const j of jugadores) {
      const pin = 'VOTE-' + Math.floor(1000 + Math.random() * 9000);
      await pool.query(
        'UPDATE jugadores SET clave_votacion = ?, voto_completado = FALSE WHERE id_jugador = ?',
        [pin, j.id_jugador]
      );
    }
    res.json({ message: 'Se han regenerado claves de un solo uso para todos los jugadores.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Subir nuevo jugador con foto (SOLO ADMIN)
// POST /api/admin/jugador
app.post('/api/admin/jugador', requireAdmin, upload.single('foto'), async (req, res) => {
  try {
    const { nombre } = req.body;
    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ error: 'El nombre del jugador es obligatorio.' });
    }

    let foto_url = null;
    if (req.file) {
      foto_url = `/resources/players/${req.file.filename}`;
    }

    const pin = 'VOTE-' + Math.floor(1000 + Math.random() * 9000);

    const [result] = await pool.query(
      'INSERT INTO jugadores (nombre, foto_url, clave_votacion, voto_completado) VALUES (?, ?, ?, FALSE)',
      [nombre.trim(), foto_url, pin]
    );

    res.status(201).json({
      message: 'Jugador registrado exitosamente',
      id_jugador: result.insertId,
      nombre: nombre.trim(),
      foto_url,
      clave_votacion: pin
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Ya existe un jugador con este nombre.' });
    }
    console.error('Error al insertar jugador:', err);
    res.status(500).json({ error: 'Error interno del servidor al crear el jugador.' });
  }
});

// Eliminar jugador (SOLO ADMIN)
app.delete('/api/admin/jugador/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM jugadores WHERE id_jugador = ?', [id]);
    res.json({ message: 'Jugador eliminado correctamente.' });
  } catch (err) {
    console.error('Error al eliminar jugador:', err);
    res.status(500).json({ error: 'Error al eliminar jugador.' });
  }
});

// Listar todos los jugadores (público para las tarjetas de votación)
// GET /api/jugadores
app.get('/api/jugadores', async (req, res) => {
  try {
    const [jugadores] = await pool.query(
      'SELECT id_jugador, nombre, foto_url, voto_completado FROM jugadores ORDER BY nombre ASC'
    );
    res.json(jugadores);
  } catch (err) {
    console.error('Error al obtener jugadores:', err);
    res.status(500).json({ error: 'Error al consultar la lista de jugadores.' });
  }
});

// Listar todos los jugadores CON CLAVES (SOLO ADMIN)
app.get('/api/admin/jugadores', requireAdmin, async (req, res) => {
  try {
    const [jugadores] = await pool.query(
      'SELECT id_jugador, nombre, foto_url, clave_votacion, voto_completado FROM jugadores ORDER BY nombre ASC'
    );
    res.json(jugadores);
  } catch (err) {
    res.status(500).json({ error: 'Error al listar jugadores con claves.' });
  }
});

// ==========================================
// VOTACIONES DE TIERLIST Y MODERACIÓN ADMIN
// ==========================================

// Enviar tierlist para moderación
// POST /api/votos
app.post('/api/votos', async (req, res) => {
  const { idVotante, claveAcceso, votos } = req.body;

  if (!idVotante || !Array.isArray(votos) || votos.length === 0) {
    return res.status(400).json({ error: 'Estructura de votos inválida.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // 1. Validar que la clave sea válida y no haya votado
    const [chk] = await connection.query(
      'SELECT id_jugador, nombre, voto_completado, clave_votacion FROM jugadores WHERE id_jugador = ?',
      [idVotante]
    );

    if (chk.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: 'Jugador votante no encontrado.' });
    }

    const jug = chk[0];
    if (claveAcceso && jug.clave_votacion !== claveAcceso.trim()) {
      await connection.rollback();
      return res.status(403).json({ error: 'Clave de votación no válida para este jugador.' });
    }

    if (jug.voto_completado) {
      await connection.rollback();
      return res.status(403).json({ error: 'Ya has emitido tu voto. La clave era de un solo uso.' });
    }

    // 2. Crear envío en borrador
    const [envioRes] = await connection.query(
      "INSERT INTO envios_tierlist (id_votante, estado) VALUES (?, 'PENDIENTE')",
      [idVotante]
    );
    const idEnvio = envioRes.insertId;

    const insertDraftQuery = `
      INSERT INTO votos_tierlist_borrador (id_envio, id_votado, tier, posicion)
      VALUES (?, ?, ?, ?)
    `;

    for (const v of votos) {
      if (!v.idVotado || !v.tier || !v.posicion) {
        throw new Error('Datos de voto incompletos en uno o más registros.');
      }
      // Los porteros se guardan como tier numérico 6 (compatibilidad con "PORTERO" antiguo)
      const tier = String(v.tier).toUpperCase() === 'PORTERO' ? '6' : String(v.tier);
      await connection.query(insertDraftQuery, [idEnvio, v.idVotado, tier, v.posicion]);
    }

    // 3. Marcar voto como completado (clave consumida)
    await connection.query(
      'UPDATE jugadores SET voto_completado = TRUE WHERE id_jugador = ?',
      [idVotante]
    );

    await connection.commit();
    res.json({
      message: '¡Tierlist enviada con éxito! Tu clave ha sido consumida y tu votación está en revisión por el administrador.',
      idEnvio,
      totalVotos: votos.length
    });
  } catch (err) {
    await connection.rollback();
    console.error('Error al guardar votos:', err);
    res.status(500).json({ error: err.message || 'Error al guardar los votos.' });
  } finally {
    connection.release();
  }
});

// Listar envíos pendientes (SOLO ADMIN)
app.get('/api/admin/tierlists/pendientes', requireAdmin, async (req, res) => {
  try {
    const [pendientes] = await pool.query(
      `SELECT e.id_envio, e.id_votante, e.fecha_envio, e.estado,
              j.nombre AS nombre_votante, j.foto_url AS foto_votante,
              COUNT(v.id_votado) AS total_votos
       FROM envios_tierlist e
       JOIN jugadores j ON e.id_votante = j.id_jugador
       LEFT JOIN votos_tierlist_borrador v ON e.id_envio = v.id_envio
       WHERE e.estado = 'PENDIENTE'
       GROUP BY e.id_envio, e.id_votante, e.fecha_envio, e.estado, j.nombre, j.foto_url
       ORDER BY e.fecha_envio DESC`
    );
    res.json(pendientes);
  } catch (err) {
    console.error('Error al obtener pendientes:', err);
    res.status(500).json({ error: 'Error al consultar tierlists pendientes.' });
  }
});

// Ver detalle de una tierlist (SOLO ADMIN)
app.get('/api/admin/tierlists/:idEnvio', requireAdmin, async (req, res) => {
  try {
    const { idEnvio } = req.params;
    const [detalles] = await pool.query(
      `SELECT v.id_votado, v.tier, v.posicion,
              j.nombre AS nombre_jugador, j.foto_url AS foto_jugador
       FROM votos_tierlist_borrador v
       JOIN jugadores j ON v.id_votado = j.id_jugador
       WHERE v.id_envio = ?
       ORDER BY v.tier ASC, v.posicion ASC`,
      [idEnvio]
    );
    res.json(detalles);
  } catch (err) {
    res.status(500).json({ error: 'Error al consultar el detalle de la tierlist.' });
  }
});

// Aprobar tierlist (SOLO ADMIN)
app.post('/api/admin/tierlists/:idEnvio/aprobar', requireAdmin, async (req, res) => {
  const { idEnvio } = req.params;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [envio] = await connection.query(
      'SELECT id_envio, id_votante FROM envios_tierlist WHERE id_envio = ?',
      [idEnvio]
    );
    if (envio.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: 'Envío no encontrado.' });
    }
    const idVotante = envio[0].id_votante;

    await connection.query('DELETE FROM votos_tierlist WHERE id_votante = ?', [idVotante]);

    await connection.query(
      `INSERT INTO votos_tierlist (id_votante, id_votado, tier, posicion)
       SELECT ?, id_votado, tier, posicion
       FROM votos_tierlist_borrador
       WHERE id_envio = ?`,
      [idVotante, idEnvio]
    );

    await connection.query(
      "UPDATE envios_tierlist SET estado = 'APROBADO' WHERE id_envio = ?",
      [idEnvio]
    );

    await connection.commit();
    res.json({ message: '¡Tierlist aprobada e insertada de forma definitiva en la BBDD!' });
  } catch (err) {
    await connection.rollback();
    console.error('Error al aprobar tierlist:', err);
    res.status(500).json({ error: 'Error al aprobar la tierlist.' });
  } finally {
    connection.release();
  }
});

// Rechazar tierlist (SOLO ADMIN)
app.post('/api/admin/tierlists/:idEnvio/rechazar', requireAdmin, async (req, res) => {
  const { idEnvio } = req.params;
  try {
    await pool.query(
      "UPDATE envios_tierlist SET estado = 'RECHAZADO' WHERE id_envio = ?",
      [idEnvio]
    );
    res.json({ message: 'Tierlist rechazada correctamente. No se incluirá en el cálculo definitivo.' });
  } catch (err) {
    res.status(500).json({ error: 'Error al rechazar tierlist.' });
  }
});

// ==========================================
// CÁLCULO AUTOMÁTICO DE TIERLIST DEFINITIVA (MEDIAS)
// ==========================================
app.post('/api/admin/calcular-tierlist', requireAdmin, async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [votos] = await connection.query(`
      SELECT vt.id_votado, vt.tier, vt.posicion, j.nombre, j.foto_url
      FROM votos_tierlist vt
      JOIN jugadores j ON vt.id_votado = j.id_jugador
    `);

    if (votos.length === 0) {
      await connection.rollback();
      return res.status(400).json({
        error: 'No hay votos aprobados en la base de datos para calcular la media.'
      });
    }

    const campoStats = {};
    const porteroStats = {};

    votos.forEach(v => {
      const id = v.id_votado;
      if (v.tier === '6' || v.tier === 'PORTERO') {
        if (!porteroStats[id]) {
          porteroStats[id] = { id, nombre: v.nombre, foto_url: v.foto_url, totalPos: 0, count: 0 };
        }
        porteroStats[id].totalPos += Number(v.posicion);
        porteroStats[id].count += 1;
      } else {
        const tierNum = Number(v.tier);
        const globalRank = (tierNum - 1) * 4 + Number(v.posicion);

        if (!campoStats[id]) {
          campoStats[id] = { id, nombre: v.nombre, foto_url: v.foto_url, totalRank: 0, count: 0 };
        }
        campoStats[id].totalRank += globalRank;
        campoStats[id].count += 1;
      }
    });

    // Desempate: a igual media, va primero quien haya recibido más votos
    const ordenarRanking = (a, b) =>
      a.media - b.media ||
      b.votosRecibidos - a.votosRecibidos ||
      a.id - b.id;

    const campoRanking = Object.values(campoStats).map(p => ({
      id: p.id,
      nombre: p.nombre,
      foto_url: p.foto_url,
      media: Number((p.totalRank / p.count).toFixed(2)),
      votosRecibidos: p.count
    })).sort(ordenarRanking);

    const porteroRanking = Object.values(porteroStats).map(p => ({
      id: p.id,
      nombre: p.nombre,
      foto_url: p.foto_url,
      media: Number((p.totalPos / p.count).toFixed(2)),
      votosRecibidos: p.count
    })).sort(ordenarRanking);

    await connection.query('UPDATE jugadores SET tier = NULL, posicion_tier = NULL');

    const tiersAsignados = [];
    campoRanking.slice(0, 20).forEach((player, index) => {
      const tierIndex = Math.floor(index / 4) + 1;
      const posIndex = (index % 4) + 1;

      player.tier = String(tierIndex);
      player.posicion_tier = posIndex;
      tiersAsignados.push(player);
    });

    for (const p of tiersAsignados) {
      await connection.query(
        'UPDATE jugadores SET tier = ?, posicion_tier = ? WHERE id_jugador = ?',
        [p.tier, p.posicion_tier, p.id]
      );
    }

    const porterosAsignados = [];
    porteroRanking.slice(0, 4).forEach((player, index) => {
      player.tier = '6';
      player.posicion_tier = index + 1;
      porterosAsignados.push(player);
    });

    for (const p of porterosAsignados) {
      await connection.query(
        'UPDATE jugadores SET tier = ?, posicion_tier = ? WHERE id_jugador = ?',
        [p.tier, p.posicion_tier, p.id]
      );
    }

    await connection.commit();

    res.json({
      message: '¡Tierlist definitiva calculada y guardada con éxito en MySQL!',
      totalJugadoresCampo: tiersAsignados.length,
      totalPorteros: porterosAsignados.length,
      campo: tiersAsignados,
      porteros: porterosAsignados
    });
  } catch (err) {
    await connection.rollback();
    console.error('Error al calcular tierlist:', err);
    res.status(500).json({ error: 'Error al calcular la media de votos: ' + err.message });
  } finally {
    connection.release();
  }
});

// Endpoint público para consultar la Tierlist Definitiva oficial
app.get('/api/tierlist/definitiva', async (req, res) => {
  try {
    const [jugadores] = await pool.query(`
      SELECT id_jugador, nombre, foto_url, tier, posicion_tier
      FROM jugadores
      WHERE tier IS NOT NULL
      ORDER BY FIELD(tier, '1', '2', '3', '4', '5', '6'), posicion_tier ASC
    `);
    res.json(jugadores);
  } catch (err) {
    res.status(500).json({ error: 'Error al consultar tierlist definitiva.' });
  }
});

// ==========================================
// EQUIPOS Y CALENDARIO DE LA LIGA
// ==========================================
app.get('/api/equipos', async (req, res) => {
  try {
    const [filas] = await pool.query(`
      SELECT e.id_equipo, e.nombre AS equipo,
             j.id_jugador, j.nombre AS jugador, j.foto_url, j.tier, j.posicion_tier
      FROM equipos e
      LEFT JOIN equipo_jugadores ej ON ej.id_equipo = e.id_equipo
      LEFT JOIN jugadores j ON j.id_jugador = ej.id_jugador
      ORDER BY e.id_equipo ASC,
               FIELD(j.tier, '1', '2', '3', '4', '5', '6') ASC,
               j.posicion_tier ASC
    `);

    const equipos = [];
    const porId = new Map();

    for (const fila of filas) {
      let equipo = porId.get(fila.id_equipo);
      if (!equipo) {
        equipo = { id_equipo: fila.id_equipo, nombre: fila.equipo, jugadores: [] };
        porId.set(fila.id_equipo, equipo);
        equipos.push(equipo);
      }

      if (fila.id_jugador) {
        equipo.jugadores.push({
          id_jugador: fila.id_jugador,
          nombre: fila.jugador,
          foto_url: fila.foto_url,
          tier: fila.tier,
          posicion_tier: fila.posicion_tier
        });
      }
    }

    res.json(equipos);
  } catch (err) {
    console.error('Error al consultar equipos:', err);
    res.status(500).json({ error: 'Error al consultar los equipos.' });
  }
});

app.get('/api/calendario', async (req, res) => {
  try {
    const [filas] = await pool.query(`
      SELECT j.id_jornada, j.numero_jornada, p.id_partido,
             DATE_FORMAT(p.fecha, '%Y-%m-%dT%H:%i:%s') AS fecha,
             p.estado, p.goles_local, p.goles_visitante,
             el.nombre AS local, ev.nombre AS visitante
      FROM jornadas j
      JOIN partidos p ON p.id_jornada = j.id_jornada
      JOIN equipos el ON el.id_equipo = p.id_local
      JOIN equipos ev ON ev.id_equipo = p.id_visitante
      ORDER BY j.numero_jornada ASC, p.fecha ASC, p.id_partido ASC
    `);

    const jornadas = [];
    const porId = new Map();

    for (const fila of filas) {
      let jornada = porId.get(fila.id_jornada);
      if (!jornada) {
        jornada = {
          id_jornada: fila.id_jornada,
          numero_jornada: fila.numero_jornada,
          fecha: fila.fecha,
          partidos: []
        };
        porId.set(fila.id_jornada, jornada);
        jornadas.push(jornada);
      }

      jornada.partidos.push({
        id_partido: fila.id_partido,
        fecha: fila.fecha,
        estado: fila.estado,
        local: fila.local,
        visitante: fila.visitante,
        goles_local: fila.goles_local,
        goles_visitante: fila.goles_visitante
      });
    }

    res.json(jornadas);
  } catch (err) {
    console.error('Error al consultar el calendario:', err);
    res.status(500).json({ error: 'Error al consultar el calendario.' });
  }
});

// ==========================================
// ADMIN LIGA / TEMPORADAS / CALENDARIO / CORRECCIONES
// ==========================================
app.use(crearAdminLigaRouter({ requireAdmin }));

// ==========================================
// TIERLIST DE SUSTITUTOS (router independiente)
// ==========================================
app.use(crearRouterSustitutos({ requireAdmin, upload }));

app.listen(PORT, '0.0.0.0', () => {
  const adminCfg = readAdminConfig();
  console.log(`[Tierlist App] Servidor activo en http://localhost:${PORT}`);
  console.log(`[Admin] Usuario: ${adminCfg.username} | Password: ${adminCfg.password}`);
  console.log(`[Admin] Panel unificado: http://localhost:${PORT}/admin.html`);
});
