const request = require('supertest');
const express = require('express');
const pool = require('../../code/backEnd/db');

describe('Referee API endpoints', () => {
  let app;
  let server;
  const PORT = 3001;

  beforeAll(async () => {
    app = express();
    app.use(express.json());
    
    app.get('/health', (req, res) => res.json({ ok: true, service: 'referee' }));
    
    app.get('/api/partidos', async (req, res) => {
      try {
        const [rows] = await pool.query('SELECT id_partido FROM partidos LIMIT 5');
        res.json(rows);
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    });

    server = app.listen(PORT);
    await new Promise(r => setTimeout(r, 500));
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.getPool().end();
  });

  test('GET /health returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('ok', true);
    expect(res.body).toHaveProperty('service', 'referee');
  });

  test('GET /api/partidos returns array', async () => {
    const res = await request(app).get('/api/partidos');
    expect(res.status).toBe(200);
    expect(res.body).toBeInstanceOf(Array);
  });

  test('Database pool works', async () => {
    const [rows] = await pool.query('SELECT 1 as test');
    expect(rows[0]).toHaveProperty('test', 1);
  });
});