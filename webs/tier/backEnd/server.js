const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const pool = require('./db');
const crearRouterSustitutos = require('./sustitutos');
const crearAdminLigaRouter = require('./adminLiga');
const tierlistCore = require('./tierlistCore');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const app = express();
const PORT = process.env.PORT || 3000;

// ==========================================
// CORS — Producción: dominios permitidos
// En desarrollo: localhost. En producción: FRONTEND_URL (variable de entorno)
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
    // Permite peticiones sin origen (curl, Postman, apps móviles)
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('No permitido por CORS'), false);
  },
  credentials: true
}));

app.use(express.json());

// Configuración de Multer para fotos — Almacenamiento en memoria (para guardar en BBDD)
const upload = multer({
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

// Estáticos del frontend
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
// SEGURIDAD Y AUTENTICACIÓN ADMIN
// ==========================================

// ==========================================
// SEGURIDAD Y AUTENTICACIÓN ADMIN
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

    const estado = await tierlistCore.obtenerEstado();
    if (!estado.jugadores.abierta) {
      return res.status(403).json({
        error: 'La tierlist de jugadores está cerrada. Consulta la tierlist definitiva sin clave.',
        cerrada: true
      });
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
    const rol = String(req.body.rol || '').toUpperCase() === 'PORTERO' ? 'PORTERO' : 'CAMPO';
    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ error: 'El nombre del jugador es obligatorio.' });
    }

    let foto_blob = null;
    let foto_mime = null;
    let foto_url = null;

    if (req.file) {
      foto_blob = req.file.buffer;
      foto_mime = req.file.mimetype;
      // La URL se construye desde el frontend usando el ID del jugador
      // foto_url se deja NULL y el frontend usará /api/foto/jugador/:id con el ID correspondiente
    }

    const pin = 'VOTE-' + Math.floor(1000 + Math.random() * 9000);

    const [result] = await pool.query(
      'INSERT INTO jugadores (nombre, foto_blob, foto_mime, foto_url, rol, clave_votacion, voto_completado) VALUES (?, ?, ?, ?, ?, ?, FALSE)',
      [nombre.trim(), foto_blob, foto_mime, foto_url, rol, pin]
    );

    res.status(201).json({
      message: 'Jugador registrado exitosamente',
      id_jugador: result.insertId,
      nombre: nombre.trim(),
      foto_url,
      rol,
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

// Cambiar el rol de un jugador (campo / portero)
app.put('/api/admin/jugador/:id/rol', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const rol = String(req.body?.rol || '').toUpperCase() === 'PORTERO' ? 'PORTERO' : 'CAMPO';
    const [result] = await pool.query(
      'UPDATE jugadores SET rol = ?, tier = NULL, posicion_tier = NULL WHERE id_jugador = ?',
      [rol, id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Jugador no encontrado.' });
    res.json({ message: 'Rol actualizado.', id_jugador: Number(id), rol });
  } catch (err) {
    console.error('Error al cambiar rol de jugador:', err);
    res.status(500).json({ error: 'Error al cambiar el rol del jugador.' });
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
      'SELECT id_jugador, nombre, foto_url, rol, voto_completado FROM jugadores ORDER BY nombre ASC'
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
      'SELECT id_jugador, nombre, foto_url, rol, clave_votacion, voto_completado FROM jugadores ORDER BY nombre ASC'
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

  try {
    const estado = await tierlistCore.obtenerEstado();
    if (!estado.jugadores.abierta) {
      return res.status(403).json({
        error: 'La tierlist de jugadores está cerrada. Ya no se admiten votos.',
        cerrada: true
      });
    }
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo comprobar el estado de la tierlist.' });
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

    // 2. Validar que cada jugador va a la zona que le corresponde según su rol.
    const idsVotados = [...new Set(votos.map(v => Number(v.idVotado)).filter(Boolean))];
    if (idsVotados.length === 0) {
      await connection.rollback();
      return res.status(400).json({ error: 'No hay jugadores válidos en la votación.' });
    }
    const [rolesRows] = await connection.query(
      'SELECT id_jugador, rol FROM jugadores WHERE id_jugador IN (?)',
      [idsVotados]
    );
    const roles = new Map(rolesRows.map(r => [Number(r.id_jugador), String(r.rol || 'CAMPO').toUpperCase()]));

    for (const v of votos) {
      if (!v.idVotado || !v.tier || !v.posicion) {
        await connection.rollback();
        return res.status(400).json({ error: 'Datos de voto incompletos en uno o más registros.' });
      }
      const tier = String(v.tier).toUpperCase() === 'PORTERO' ? '6' : String(v.tier);
      const rol = roles.get(Number(v.idVotado));
      if (!rol) {
        await connection.rollback();
        return res.status(400).json({ error: 'Uno de los jugadores votados ya no existe.' });
      }
      if (rol === 'PORTERO' && tier !== '6') {
        await connection.rollback();
        return res.status(400).json({ error: 'Los porteros solo pueden colocarse en la tier PORTERO.' });
      }
      if (rol !== 'PORTERO' && tier === '6') {
        await connection.rollback();
        return res.status(400).json({ error: 'Solo los porteros pueden colocarse en la tier PORTERO.' });
      }
    }

    // 3. Crear envío en borrador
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
// ESTADO DE LAS TIERLISTS (ABIERTA / CERRADA)
// ==========================================
app.get('/api/tierlist/estado', async (req, res) => {
  try {
    const estado = await tierlistCore.obtenerEstado();
    res.json({ ok: true, ...estado });
  } catch (err) {
    console.error('Error al consultar estado de tierlists:', err);
    res.status(500).json({ error: 'Error al consultar el estado de las tierlists.' });
  }
});

// Abrir/cerrar la votación. Al cerrar se publica la definitiva con los votos aprobados.
app.post('/api/admin/tierlist/estado', requireAdmin, async (req, res) => {
  const tipo = req.body?.tipo === 'sustitutos' ? 'sustitutos' : 'jugadores';
  const abierta = req.body?.abierta === true || req.body?.abierta === 1 || req.body?.abierta === '1';

  try {
    // DDL fuera de la transacción: CREATE TABLE provocaría un commit implícito.
    await tierlistCore.ensureTierlistEstado();

    const connection = await pool.getConnection();
    let calculo = null;
    try {
      await connection.beginTransaction();

      if (!abierta) {
        try {
          calculo = await tierlistCore.calcularDefinitiva(tipo, connection);
        } catch (err) {
          // Cerrar siempre debe funcionar aunque todavía no haya votos aprobados.
          calculo = { error: err.message };
        }
      }

      await tierlistCore.setAbierta(connection, tipo, abierta);
      await connection.commit();
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }

    const estado = await tierlistCore.obtenerEstado();
    res.json({
      ok: true,
      tipo,
      abierta,
      ...estado,
      calculo,
      message: abierta
        ? 'Votación abierta de nuevo.'
        : 'Tierlist cerrada. La definitiva ya está disponible sin clave.'
    });
  } catch (err) {
    console.error('Error al cambiar estado de tierlist:', err);
    res.status(500).json({ error: 'Error al cambiar el estado de la tierlist: ' + err.message });
  }
});

// ==========================================
// CÁLCULO AUTOMÁTICO DE TIERLIST DEFINITIVA (MEDIAS)
// ==========================================
app.post('/api/admin/calcular-tierlist', requireAdmin, async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const resultado = await tierlistCore.calcularDefinitivaJugadores(connection);
    await connection.commit();

    res.json({
      message: '¡Tierlist definitiva calculada y guardada con éxito en MySQL!',
      ...resultado
    });
  } catch (err) {
    await connection.rollback();
    console.error('Error al calcular tierlist:', err);
    res.status(err.statusCode || 500).json({ error: err.message || 'Error al calcular la media de votos.' });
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
// TABLA DE CLASIFICACIÓN EN VIVO (PÚBLICA)
// ==========================================
app.get('/api/tabla', async (req, res) => {
  try {
    const [equipos] = await pool.query(
      'SELECT id_equipo, nombre FROM equipos ORDER BY id_equipo ASC'
    );
    const [partidos] = await pool.query(`
      SELECT p.id_partido, p.id_jornada, p.id_local, p.id_visitante,
             p.goles_local, p.goles_visitante, p.estado, p.minuto_actual,
             el.nombre AS local_nombre, ev.nombre AS visitante_nombre
      FROM partidos p
      JOIN equipos el ON el.id_equipo = p.id_local
      JOIN equipos ev ON ev.id_equipo = p.id_visitante
      WHERE p.estado IN ('FINALIZADO', 'EN_CURSO', 'PAUSADO')
      ORDER BY p.id_jornada ASC, p.id_partido ASC
    `);

    const stats = new Map(equipos.map(e => [Number(e.id_equipo), {
      id_equipo: Number(e.id_equipo),
      nombre: e.nombre,
      pj: 0, pg: 0, pe: 0, pp: 0,
      gf: 0, gc: 0, dg: 0, puntos: 0,
      en_vivo: 0,
      resultados: []
    }]));

    const enVivo = [];

    for (const p of partidos) {
      const local = stats.get(Number(p.id_local));
      const visitante = stats.get(Number(p.id_visitante));
      if (!local || !visitante) continue;

      const gl = Number(p.goles_local || 0);
      const gv = Number(p.goles_visitante || 0);
      const esVivo = p.estado !== 'FINALIZADO';

      local.pj++;
      visitante.pj++;
      local.gf += gl;
      local.gc += gv;
      visitante.gf += gv;
      visitante.gc += gl;

      if (gl > gv) {
        local.pg++; visitante.pp++;
        local.puntos += 3;
        if (!esVivo) local.resultados.push('V');
        if (!esVivo) visitante.resultados.push('D');
      } else if (gl < gv) {
        visitante.pg++; local.pp++;
        visitante.puntos += 3;
        if (!esVivo) visitante.resultados.push('V');
        if (!esVivo) local.resultados.push('D');
      } else {
        local.pe++; visitante.pe++;
        local.puntos++; visitante.puntos++;
        if (!esVivo) {
          local.resultados.push('E');
          visitante.resultados.push('E');
        }
      }

      if (esVivo) {
        local.en_vivo++;
        visitante.en_vivo++;
        enVivo.push({
          id_partido: p.id_partido,
          jornada: p.id_jornada,
          local: p.local_nombre,
          visitante: p.visitante_nombre,
          goles_local: gl,
          goles_visitante: gv,
          estado: p.estado,
          minuto: p.minuto_actual || 1
        });
      }
    }

    const clasificacion = [...stats.values()].map(s => {
      s.dg = s.gf - s.gc;
      s.forma = s.resultados.slice(-5);
      delete s.resultados;
      return s;
    }).sort((a, b) =>
      b.puntos - a.puntos ||
      b.dg - a.dg ||
      b.gf - a.gf ||
      a.nombre.localeCompare(b.nombre)
    ).map((s, i) => ({ ...s, posicion: i + 1 }));

    res.json({
      ok: true,
      clasificacion,
      en_vivo: enVivo,
      actualizado: new Date().toISOString()
    });
  } catch (err) {
    console.error('Error al consultar tabla:', err);
    res.status(500).json({ error: 'Error al consultar la clasificación.' });
  }
});

// ==========================================
// ESTADÍSTICAS POR JUGADOR DE UN EQUIPO (PÚBLICA)
// ==========================================
app.get('/api/tabla/equipo/:id', async (req, res) => {
  const idEquipo = Number(req.params.id);
  if (!idEquipo) return res.status(400).json({ error: 'Equipo inválido.' });
  try {
    const [[equipo]] = await pool.query(
      'SELECT id_equipo, nombre FROM equipos WHERE id_equipo = ?',
      [idEquipo]
    );
    if (!equipo) return res.status(404).json({ error: 'Equipo no encontrado.' });

    // Las estadísticas se calculan directamente de los eventos para que las
    // correcciones del admin se reflejen siempre, sin contadores desfasados.
    const [jugadores] = await pool.query(`
      SELECT j.id_jugador, j.nombre, j.foto_url, j.rol, j.tier, j.posicion_tier, j.mvp,
             COUNT(DISTINCT pa.id_partido) AS pj,
             COALESCE(SUM(CASE WHEN e.tipo = 'GOL' THEN 1 ELSE 0 END), 0) AS goles,
             COALESCE(SUM(CASE WHEN e.tipo = 'ASISTENCIA' THEN 1 ELSE 0 END), 0) AS asistencias,
             COALESCE(SUM(CASE WHEN e.tipo = 'AMARILLA' THEN 1 ELSE 0 END), 0) AS amarillas,
             COALESCE(SUM(CASE WHEN e.tipo = 'ROJA' THEN 1 ELSE 0 END), 0) AS rojas
      FROM equipo_jugadores ej
      JOIN jugadores j ON j.id_jugador = ej.id_jugador
      LEFT JOIN alineaciones a ON a.id_jugador = j.id_jugador
      LEFT JOIN partidos pa ON pa.id_partido = a.id_partido AND pa.estado <> 'CANCELADO'
      LEFT JOIN eventos e ON e.id_alineacion = a.id_alineacion AND pa.id_partido IS NOT NULL
      WHERE ej.id_equipo = ?
      GROUP BY j.id_jugador, j.nombre, j.foto_url, j.rol, j.tier, j.posicion_tier, j.mvp
      ORDER BY goles DESC, asistencias DESC, j.nombre ASC
    `, [idEquipo]);

    res.json({ ok: true, equipo, jugadores });
  } catch (err) {
    console.error('Error al consultar estadísticas del equipo:', err);
    res.status(500).json({ error: 'Error al consultar las estadísticas del equipo.' });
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

async function startServer() {
  try {
    await crearAdminLigaRouter.ensureSchemaUpgrades();
  } catch (err) {
    console.error('No se pudieron aplicar las migraciones de la BBDD:', err.message);
  }

  app.listen(PORT, '0.0.0.0', () => {
    const adminCfg = readAdminConfig();
    console.log(`[Tierlist App] Servidor activo en http://localhost:${PORT}`);
    console.log(`[Admin] Usuario: ${adminCfg.username} | Password: ${adminCfg.password}`);
    console.log(`[Admin] Panel unificado: http://localhost:${PORT}/admin.html`);
  });
}

startServer();
