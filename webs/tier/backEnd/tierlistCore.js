// ==========================================
// Núcleo compartido de tierlists
// Estado abierto/cerrado + cálculo de la tierlist definitiva.
// Lo usan el servidor principal y el router de sustitutos.
// ==========================================
const pool = require('./db');

const TIPOS = new Set(['jugadores', 'sustitutos']);

function normalizarTipo(tipo) {
  return TIPOS.has(tipo) ? tipo : 'jugadores';
}

async function ensureTierlistEstado(connection = pool) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS tierlist_estado (
      id                 TINYINT UNSIGNED NOT NULL PRIMARY KEY,
      jugadores_abierta  TINYINT(1) NOT NULL DEFAULT 1,
      sustitutos_abierta TINYINT(1) NOT NULL DEFAULT 1,
      jugadores_cerrada_en  DATETIME NULL,
      sustitutos_cerrada_en DATETIME NULL,
      actualizado_en     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await connection.query('INSERT IGNORE INTO tierlist_estado (id) VALUES (1)');
}

function formatearFecha(valor) {
  if (!valor) return null;
  return valor instanceof Date ? valor.toISOString() : String(valor);
}

async function leerFilaEstado(connection = pool) {
  try {
    const [rows] = await connection.query('SELECT * FROM tierlist_estado WHERE id = 1');
    if (rows.length) return rows[0];
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') throw err;
  }
  await ensureTierlistEstado(connection);
  const [rows] = await connection.query('SELECT * FROM tierlist_estado WHERE id = 1');
  return rows[0] || null;
}

async function contarDefinitiva(connection, tabla) {
  try {
    const [[row]] = await connection.query(`SELECT COUNT(*) AS total FROM ${tabla} WHERE tier IS NOT NULL`);
    return Number(row?.total || 0);
  } catch {
    return 0;
  }
}

async function obtenerEstado(connection = pool) {
  const fila = await leerFilaEstado(connection);
  const jugadores = {
    abierta: fila ? !!fila.jugadores_abierta : true,
    cerrada_en: formatearFecha(fila?.jugadores_cerrada_en)
  };
  const sustitutos = {
    abierta: fila ? !!fila.sustitutos_abierta : true,
    cerrada_en: formatearFecha(fila?.sustitutos_cerrada_en)
  };
  jugadores.definitiva_disponible = (await contarDefinitiva(connection, 'jugadores')) > 0;
  sustitutos.definitiva_disponible = (await contarDefinitiva(connection, 'sustitutos')) > 0;

  return {
    jugadores,
    sustitutos,
    actualizado_en: formatearFecha(fila?.actualizado_en)
  };
}

async function setAbierta(connection, tipo, abierta) {
  const t = normalizarTipo(tipo);
  const campo = t === 'sustitutos' ? 'sustitutos_abierta' : 'jugadores_abierta';
  const campoFecha = t === 'sustitutos' ? 'sustitutos_cerrada_en' : 'jugadores_cerrada_en';

  if (abierta) {
    await connection.query(
      `UPDATE tierlist_estado SET ${campo} = 1, ${campoFecha} = NULL WHERE id = 1`
    );
  } else {
    await connection.query(
      `UPDATE tierlist_estado SET ${campo} = 0, ${campoFecha} = NOW() WHERE id = 1`
    );
  }
}

function ordenarRanking(a, b) {
  return a.media - b.media || b.votosRecibidos - a.votosRecibidos || a.id - b.id;
}

function agregarVotos(votos) {
  const campoStats = {};
  const porteroStats = {};

  votos.forEach(v => {
    const id = v.id_votado;
    if (String(v.tier) === '6' || String(v.tier).toUpperCase() === 'PORTERO') {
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

  return { campoRanking, porteroRanking };
}

async function calcularDefinitivaJugadores(connection = pool) {
  const [votos] = await connection.query(`
    SELECT vt.id_votado, vt.tier, vt.posicion, j.nombre, j.foto_url
    FROM votos_tierlist vt
    JOIN jugadores j ON vt.id_votado = j.id_jugador
  `);

  if (votos.length === 0) {
    const err = new Error('No hay votos aprobados de jugadores para calcular la tierlist definitiva.');
    err.statusCode = 400;
    throw err;
  }

  const { campoRanking, porteroRanking } = agregarVotos(votos);

  await connection.query('UPDATE jugadores SET tier = NULL, posicion_tier = NULL');

  const tiersAsignados = [];
  campoRanking.slice(0, 20).forEach((player, index) => {
    player.tier = String(Math.floor(index / 4) + 1);
    player.posicion_tier = (index % 4) + 1;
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

  return {
    totalJugadoresCampo: tiersAsignados.length,
    totalPorteros: porterosAsignados.length,
    campo: tiersAsignados,
    porteros: porterosAsignados
  };
}

async function calcularDefinitivaSustitutos(connection = pool) {
  const [votos] = await connection.query(`
    SELECT vt.id_votado, vt.tier, vt.posicion, s.nombre, s.foto_url
    FROM votos_tierlist_sustitutos vt
    JOIN sustitutos s ON vt.id_votado = s.id_sustituto
  `);

  if (votos.length === 0) {
    const err = new Error('No hay votos aprobados de sustitutos para calcular la tierlist definitiva.');
    err.statusCode = 400;
    throw err;
  }

  const { campoRanking, porteroRanking } = agregarVotos(votos);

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

  return {
    totalJugadoresCampo: tiersAsignados.length,
    totalPorteros: porterosAsignados.length,
    campo: tiersAsignados,
    porteros: porterosAsignados
  };
}

async function calcularDefinitiva(tipo, connection = pool) {
  return normalizarTipo(tipo) === 'sustitutos'
    ? calcularDefinitivaSustitutos(connection)
    : calcularDefinitivaJugadores(connection);
}

module.exports = {
  ensureTierlistEstado,
  obtenerEstado,
  setAbierta,
  calcularDefinitivaJugadores,
  calcularDefinitivaSustitutos,
  calcularDefinitiva
};
