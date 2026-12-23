// ==========================================
// Tierlist de SUSTITUTOS - Router independiente
// Espejo de la lógica de jugadores, sobre la tabla `sustitutos`.
// Se monta desde server.js con app.use(crearRouterSustitutos({ requireAdmin, upload }))
// ==========================================
const express = require('express');
const pool = require('./db');
const tierlistCore = require('./tierlistCore');

module.exports = function crearRouterSustitutos({ requireAdmin, upload }) {
  const router = express.Router();

  // ==========================================
  // PÚBLICO
  // ==========================================

  // Login para votar la tierlist de sustitutos.
  // Lo usan los MISMOS jugadores y las MISMAS claves que la tierlist normal.
  const loginVotante = async (req, res) => {
    try {
      const { claveAcceso } = req.body || {};
      if (!claveAcceso || !claveAcceso.trim()) {
        return res.status(400).json({ error: 'Debes introducir tu clave de acceso.' });
      }

      const estado = await tierlistCore.obtenerEstado();
      if (!estado.sustitutos.abierta) {
        return res.status(403).json({
          error: 'La tierlist de sustitutos está cerrada. Consulta la tierlist definitiva sin clave.',
          cerrada: true
        });
      }

      const [rows] = await pool.query(
        'SELECT id_jugador, nombre, foto_url, voto_completado_sustitutos FROM jugadores WHERE clave_votacion = ?',
        [claveAcceso.trim()]
      );

      if (rows.length === 0) {
        return res.status(401).json({ error: 'Clave de acceso no válida.' });
      }

      const jugador = rows[0];
      if (jugador.voto_completado_sustitutos) {
        return res.status(403).json({
          error: `El jugador ${jugador.nombre} ya ha completado la votación de sustitutos. Cada jugador vota una sola vez.`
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
      console.error('Error al validar clave de votante:', err);
      res.status(500).json({ error: 'Error del servidor al validar la clave.' });
    }
  };

  router.post(['/api/tierlist-sustitutos/login', '/api/sustituto/login'], loginVotante);

  // Listar sustitutos (público, para el banquillo del tablero)
  router.get('/api/sustitutos', async (req, res) => {
    try {
      const [sustitutos] = await pool.query(
        'SELECT id_sustituto, nombre, foto_url, rol FROM sustitutos ORDER BY nombre ASC'
      );
      res.json(sustitutos);
    } catch (err) {
      console.error('Error al obtener sustitutos:', err);
      res.status(500).json({ error: 'Error al consultar la lista de sustitutos.' });
    }
  });

  // Enviar tierlist de sustitutos a moderación (el votante es un jugador)
  router.post('/api/sustitutos/votos', async (req, res) => {
    const { idVotante, claveAcceso, votos } = req.body;

    if (!idVotante || !Array.isArray(votos) || votos.length === 0) {
      return res.status(400).json({ error: 'Estructura de votos inválida.' });
    }

    try {
      const estado = await tierlistCore.obtenerEstado();
      if (!estado.sustitutos.abierta) {
        return res.status(403).json({
          error: 'La tierlist de sustitutos está cerrada. Ya no se admiten votos.',
          cerrada: true
        });
      }
    } catch (err) {
      return res.status(500).json({ error: 'No se pudo comprobar el estado de la tierlist.' });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [chk] = await connection.query(
        'SELECT id_jugador, nombre, voto_completado_sustitutos, clave_votacion FROM jugadores WHERE id_jugador = ?',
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

      if (jug.voto_completado_sustitutos) {
        await connection.rollback();
        return res.status(403).json({ error: 'Ya has emitido tu voto de sustitutos. Cada jugador vota una sola vez.' });
      }

      // Validar que cada sustituto va a la zona que le corresponde según su rol.
      const idsVotados = [...new Set(votos.map(v => Number(v.idVotado)).filter(Boolean))];
      if (idsVotados.length === 0) {
        await connection.rollback();
        return res.status(400).json({ error: 'No hay sustitutos válidos en la votación.' });
      }
      const [rolesRows] = await connection.query(
        'SELECT id_sustituto, rol FROM sustitutos WHERE id_sustituto IN (?)',
        [idsVotados]
      );
      const roles = new Map(rolesRows.map(r => [Number(r.id_sustituto), String(r.rol || 'CAMPO').toUpperCase()]));

      for (const v of votos) {
        if (!v.idVotado || !v.tier || !v.posicion) {
          await connection.rollback();
          return res.status(400).json({ error: 'Datos de voto incompletos en uno o más registros.' });
        }
        const tier = String(v.tier).toUpperCase() === 'PORTERO' ? '6' : String(v.tier);
        const rol = roles.get(Number(v.idVotado));
        if (!rol) {
          await connection.rollback();
          return res.status(400).json({ error: 'Uno de los sustitutos votados ya no existe.' });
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

      const [envioRes] = await connection.query(
        "INSERT INTO envios_tierlist_sustitutos (id_votante, estado) VALUES (?, 'PENDIENTE')",
        [idVotante]
      );
      const idEnvio = envioRes.insertId;

      const insertDraftQuery = `
        INSERT INTO votos_tierlist_sustitutos_borrador (id_envio, id_votado, tier, posicion)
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

      await connection.query(
        'UPDATE jugadores SET voto_completado_sustitutos = TRUE WHERE id_jugador = ?',
        [idVotante]
      );

      await connection.commit();
      res.json({
        message: '¡Tierlist de sustitutos enviada con éxito! Tu votación está en revisión por el administrador.',
        idEnvio,
        totalVotos: votos.length
      });
    } catch (err) {
      await connection.rollback();
      console.error('Error al guardar votos de sustitutos:', err);
      res.status(500).json({ error: err.message || 'Error al guardar los votos.' });
    } finally {
      connection.release();
    }
  });

  // Tierlist definitiva de sustitutos (público)
  router.get('/api/tierlist-sustitutos/definitiva', async (req, res) => {
    try {
      const [sustitutos] = await pool.query(`
        SELECT id_sustituto, nombre, foto_url, tier, posicion_tier
        FROM sustitutos
        WHERE tier IS NOT NULL
        ORDER BY FIELD(tier, '1', '2', '3', '4', '5', '6'), posicion_tier ASC
      `);
      res.json(sustitutos);
    } catch (err) {
      res.status(500).json({ error: 'Error al consultar la tierlist definitiva de sustitutos.' });
    }
  });

  // ==========================================
  // ADMIN: GESTIÓN DE SUSTITUTOS
  // ==========================================

  // Listar sustitutos (para el panel de admin)
  router.get('/api/admin/sustitutos', requireAdmin, async (req, res) => {
    try {
      const [sustitutos] = await pool.query(
        'SELECT id_sustituto, nombre, foto_url, rol, arbitro FROM sustitutos ORDER BY nombre ASC'
      );
      res.json(sustitutos);
    } catch (err) {
      res.status(500).json({ error: 'Error al listar sustitutos.' });
    }
  });

  // Subir nuevo sustituto con foto
  router.post('/api/admin/sustituto', requireAdmin, upload.single('foto'), async (req, res) => {
    try {
      const { nombre } = req.body;
      const rol = String(req.body.rol || '').toUpperCase() === 'PORTERO' ? 'PORTERO' : 'CAMPO';
      if (!nombre || !nombre.trim()) {
        return res.status(400).json({ error: 'El nombre del sustituto es obligatorio.' });
      }

      let foto_blob = null;
      let foto_mime = null;
      let foto_url = null;

      if (req.file) {
        foto_blob = req.file.buffer;
        foto_mime = req.file.mimetype;
      }

      const [result] = await pool.query(
        'INSERT INTO sustitutos (nombre, foto_blob, foto_mime, foto_url, rol) VALUES (?, ?, ?, ?, ?)',
        [nombre.trim(), foto_blob, foto_mime, foto_url, rol]
      );

      res.status(201).json({
        message: 'Sustituto registrado exitosamente',
        id_sustituto: result.insertId,
        nombre: nombre.trim(),
        foto_url,
        rol
      });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'Ya existe un sustituto con este nombre.' });
      }
      console.error('Error al insertar sustituto:', err);
      res.status(500).json({ error: 'Error interno del servidor al crear el sustituto.' });
    }
  });

  // Cambiar el rol de un sustituto (campo / portero)
  router.put('/api/admin/sustituto/:id/rol', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const rol = String(req.body?.rol || '').toUpperCase() === 'PORTERO' ? 'PORTERO' : 'CAMPO';
      const [result] = await pool.query(
        'UPDATE sustitutos SET rol = ?, tier = NULL, posicion_tier = NULL WHERE id_sustituto = ?',
        [rol, id]
      );
      if (result.affectedRows === 0) return res.status(404).json({ error: 'Sustituto no encontrado.' });
      res.json({ message: 'Rol actualizado.', id_sustituto: Number(id), rol });
    } catch (err) {
      console.error('Error al cambiar rol de sustituto:', err);
      res.status(500).json({ error: 'Error al cambiar el rol del sustituto.' });
    }
  });

  // Eliminar sustituto
  router.delete('/api/admin/sustituto/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      await pool.query('DELETE FROM sustitutos WHERE id_sustituto = ?', [id]);
      res.json({ message: 'Sustituto eliminado correctamente.' });
    } catch (err) {
      console.error('Error al eliminar sustituto:', err);
      res.status(500).json({ error: 'Error al eliminar sustituto.' });
    }
  });

  // ==========================================
  // ADMIN: MODERACIÓN DE TIERLISTS DE SUSTITUTOS
  // ==========================================

  // Listar envíos pendientes
  router.get('/api/admin/tierlists-sustitutos/pendientes', requireAdmin, async (req, res) => {
    try {
      const [pendientes] = await pool.query(
        `SELECT e.id_envio, e.id_votante, e.fecha_envio, e.estado,
                j.nombre AS nombre_votante, j.foto_url AS foto_votante,
                COUNT(v.id_votado) AS total_votos
         FROM envios_tierlist_sustitutos e
         JOIN jugadores j ON e.id_votante = j.id_jugador
         LEFT JOIN votos_tierlist_sustitutos_borrador v ON e.id_envio = v.id_envio
         WHERE e.estado = 'PENDIENTE'
         GROUP BY e.id_envio, e.id_votante, e.fecha_envio, e.estado, j.nombre, j.foto_url
         ORDER BY e.fecha_envio DESC`
      );
      res.json(pendientes);
    } catch (err) {
      console.error('Error al obtener pendientes de sustitutos:', err);
      res.status(500).json({ error: 'Error al consultar tierlists pendientes de sustitutos.' });
    }
  });

  // Ver detalle de una tierlist de sustituto
  router.get('/api/admin/tierlists-sustitutos/:idEnvio', requireAdmin, async (req, res) => {
    try {
      const { idEnvio } = req.params;
      const [detalles] = await pool.query(
        `SELECT v.id_votado, v.tier, v.posicion,
                s.nombre AS nombre_jugador, s.foto_url AS foto_jugador
         FROM votos_tierlist_sustitutos_borrador v
         JOIN sustitutos s ON v.id_votado = s.id_sustituto
         WHERE v.id_envio = ?
         ORDER BY v.tier ASC, v.posicion ASC`,
        [idEnvio]
      );
      res.json(detalles);
    } catch (err) {
      res.status(500).json({ error: 'Error al consultar el detalle de la tierlist del sustituto.' });
    }
  });

  // Aprobar tierlist de sustituto
  router.post('/api/admin/tierlists-sustitutos/:idEnvio/aprobar', requireAdmin, async (req, res) => {
    const { idEnvio } = req.params;
    const connection = await pool.getConnection();

    try {
      await connection.beginTransaction();

      const [envio] = await connection.query(
        'SELECT id_envio, id_votante FROM envios_tierlist_sustitutos WHERE id_envio = ?',
        [idEnvio]
      );
      if (envio.length === 0) {
        await connection.rollback();
        return res.status(404).json({ error: 'Envío no encontrado.' });
      }
      const idVotante = envio[0].id_votante;

      await connection.query('DELETE FROM votos_tierlist_sustitutos WHERE id_votante = ?', [idVotante]);

      await connection.query(
        `INSERT INTO votos_tierlist_sustitutos (id_votante, id_votado, tier, posicion)
         SELECT ?, id_votado, tier, posicion
         FROM votos_tierlist_sustitutos_borrador
         WHERE id_envio = ?`,
        [idVotante, idEnvio]
      );

      await connection.query(
        "UPDATE envios_tierlist_sustitutos SET estado = 'APROBADO' WHERE id_envio = ?",
        [idEnvio]
      );

      await connection.commit();
      res.json({ message: '¡Tierlist de sustitutos aprobada e insertada de forma definitiva!' });
    } catch (err) {
      await connection.rollback();
      console.error('Error al aprobar tierlist de sustituto:', err);
      res.status(500).json({ error: 'Error al aprobar la tierlist del sustituto.' });
    } finally {
      connection.release();
    }
  });

  // Rechazar tierlist de sustituto
  router.post('/api/admin/tierlists-sustitutos/:idEnvio/rechazar', requireAdmin, async (req, res) => {
    const { idEnvio } = req.params;
    try {
      await pool.query(
        "UPDATE envios_tierlist_sustitutos SET estado = 'RECHAZADO' WHERE id_envio = ?",
        [idEnvio]
      );
      res.json({ message: 'Tierlist de sustituto rechazada correctamente.' });
    } catch (err) {
      res.status(500).json({ error: 'Error al rechazar la tierlist del sustituto.' });
    }
  });

  // ==========================================
  // ADMIN: CÁLCULO DE TIERLIST DEFINITIVA DE SUSTITUTOS
  // ==========================================
  router.post('/api/admin/calcular-tierlist-sustitutos', requireAdmin, async (req, res) => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const resultado = await tierlistCore.calcularDefinitivaSustitutos(connection);
      await connection.commit();

      res.json({
        message: '¡Tierlist definitiva de sustitutos calculada y guardada con éxito!',
        ...resultado
      });
    } catch (err) {
      await connection.rollback();
      console.error('Error al calcular tierlist de sustitutos:', err);
      res.status(err.statusCode || 500).json({ error: err.message || 'Error al calcular la media de votos.' });
    } finally {
      connection.release();
    }
  });

  return router;
};
