const pool = require('./db');

describe('Database pool (shared)', () => {
  test('pool connects and runs simple query', async () => {
    const [rows] = await pool.query('SELECT 1 as test');
    expect(rows).toBeInstanceOf(Array);
    expect(rows[0]).toHaveProperty('test', 1);
  });

  test('pool gets connection and releases', async () => {
    const conn = await pool.getConnection();
    expect(conn).toBeDefined();
    expect(typeof conn.query).toBe('function');
    conn.release();
  });

  test('pool executes transaction', async () => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('SELECT 1');
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  });

  test('getActiveDatabase returns liga_futbol', () => {
    const { getActiveDatabase } = require('./db');
    expect(getActiveDatabase()).toBe('liga_futbol');
  });
});

afterAll(async () => {
  await pool.getPool().end();
});