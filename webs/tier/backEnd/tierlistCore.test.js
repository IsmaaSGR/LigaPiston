const tierlistCore = require('../../code/backEnd/tierlistCore');
const pool = require('../../code/backEnd/db');

describe('tierlistCore', () => {
  beforeAll(async () => {
    await pool.query('DELETE FROM tierlist_estado');
    await pool.query('INSERT INTO tierlist_estado (id, jugadores_abierta, sustitutos_abierta) VALUES (1, 1, 1) ON DUPLICATE KEY UPDATE jugadores_abierta=1, sustitutos_abierta=1');
  });

  test('obtenerEstado devuelve estado de ambas tierlists', async () => {
    const estado = await tierlistCore.obtenerEstado();
    expect(estado).toHaveProperty('jugadores');
    expect(estado).toHaveProperty('sustitutos');
    expect(estado.jugadores).toHaveProperty('abierta');
    expect(estado.sustitutos).toHaveProperty('abierta');
  });

  test('setAbierta y obtenerEstado funcionan correctamente', async () => {
    const conn = await pool.getConnection();
    try {
      await tierlistCore.setAbierta(conn, 'jugadores', false);
      const estado = await tierlistCore.obtenerEstado();
      expect(estado.jugadores.abierta).toBe(false);
      
      await tierlistCore.setAbierta(conn, 'jugadores', true);
      const estado2 = await tierlistCore.obtenerEstado();
      expect(estado2.jugadores.abierta).toBe(true);
    } finally {
      conn.release();
    }
  });

  test('calcularDefinitiva sin votos lanza error esperado', async () => {
    const conn = await pool.getConnection();
    try {
      await tierlistCore.calcularDefinitiva('jugadores', conn);
    } catch (err) {
      expect(err.message).toContain('No hay votos');
      expect(err.statusCode).toBe(400);
    } finally {
      conn.release();
    }
  });
});

afterAll(async () => {
  await pool.getPool().end();
});