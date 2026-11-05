// ==========================================
// Tierlist de SUSTITUTOS - Router independiente
// Espejo de la lógica de jugadores, sobre la tabla `sustitutos`.
// Se monta desde server.js con app.use(crearRouterSustitutos({ requireAdmin, upload }))
// ==========================================
const express = require('express');
const pool = require('./db');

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
        'SELECT id_sustituto, nombre, foto_url FROM sustitutos ORDER BY nombre ASC'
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
        'SELECT id_sustituto, nombre, foto_url, arbitro FROM sustitutos ORDER BY nombre ASC'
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
      if (!nombre || !nombre.trim()) {
        return res.status(400).json({ error: 'El nombre del sustituto es obligatorio.' });
      }

      const foto_url = req.file ? `/resources/players/${req.file.filename}` : null;

      const [result] = await pool.query(
        'INSERT INTO sustitutos (nombre, foto_url) VALUES (?, ?)',
        [nombre.trim(), foto_url]
      );

      res.status(201).json({
        message: 'Sustituto registrado exitosamente',
        id_sustituto: result.insertId,
        nombre: nombre.trim(),
        foto_url
      });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'Ya existe un sustituto con este nombre.' });
      }
      console.error('Error al insertar sustituto:', err);
      res.status(500).json({ error: 'Error interno del servidor al crear el sustituto.' });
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

      const [votos] = await connection.query(`
        SELECT vt.id_votado, vt.tier, vt.posicion, s.nombre, s.foto_url
        FROM votos_tierlist_sustitutos vt
        JOIN sustitutos s ON vt.id_votado = s.id_sustituto
      `);

      if (votos.length === 0) {
        await connection.rollback();
        return res.status(400).json({
          error: 'No hay votos aprobados de sustitutos para calcular la media.'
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
          const globalRank = (Number(v.tier) - 1) * 4 + Number(v.posicion);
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

      await connection.query('UPDATE sustitutos SET tier = NULL, posicion_tier = NULL');

      const tiersAsignados = [];
      campoRanking.slice(0, 20).forEach((player, index) => {
        player.tier = String(Math.floor(index / 4) + 1);
        player.posicion_tier = (index % 4) + 1;
        tiersAsignados.push(player);
      });

      for (const p of tiersAsignados) {
        await connection.query(
          'UPDATE sustitutos SET tier = ?, posicion_tier = ? WHERE id_sustituto = ?',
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
          'UPDATE sustitutos SET tier = ?, posicion_tier = ? WHERE id_sustituto = ?',
          [p.tier, p.posicion_tier, p.id]
        );
      }

      await connection.commit();

      res.json({
        message: '¡Tierlist definitiva de sustitutos calculada y guardada con éxito!',
        totalJugadoresCampo: tiersAsignados.length,
        totalPorteros: porterosAsignados.length,
        campo: tiersAsignados,
        porteros: porterosAsignados
      });
    } catch (err) {
      await connection.rollback();
      console.error('Error al calcular tierlist de sustitutos:', err);
      res.status(500).json({ error: 'Error al calcular la media de votos: ' + err.message });
    } finally {
      connection.release();
    }
  });

  return router;
};
