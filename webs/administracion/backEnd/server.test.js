const request = require('supertest');
const express = require('express');
const pool = require('../../code/backEnd/db');
const { loginAdmin, requireAdmin, invalidateAdminToken, getAdminToken } = require('../../code/backEnd/auth');

describe('Administracion API endpoints', () => {
  let app;
  let adminToken;

  beforeAll(async () => {
    app = express();
    app.use(express.json());

    app.get('/health', (req, res) => res.json({ ok: true, service: 'administracion' }));
    
    app.post('/api/admin/login', loginAdmin);
    
    app.get('/api/admin/temporadas', requireAdmin, async (req, res) => {
      try {
        const [rows] = await pool.query('SELECT id_equipo, nombre FROM equipos LIMIT 5');
        res.json(rows);
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    });
  });

  beforeEach(() => {
    adminToken = getAdminToken();
  });

  test('GET /health returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('ok', true);
    expect(res.body).toHaveProperty('service', 'administracion');
  });

  test('POST /api/admin/login returns token on valid credentials', async () => {
    const res = await request(app)
      .post('/api/admin/login')
      .send({ username: 'admin', password: 'cambia-esta-contrasena' });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('ok', true);
    expect(res.body).toHaveProperty('token');
    expect(res.body).toHaveProperty('expiresIn', 86400000);
  });

  test('POST /api/admin/login fails on invalid credentials', async () => {
    const res = await request(app)
      .post('/api/admin/login')
      .send({ username: 'admin', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
  });

  test('requireAdmin rejects without token', async () => {
    const res = await request(app).get('/api/admin/temporadas');
    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
  });

  test('requireAdmin rejects with invalid token', async () => {
    const res = await request(app)
      .get('/api/admin/temporadas')
      .set('Authorization', 'Bearer invalid-token');
    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  test('requireAdmin accepts valid token', async () => {
    const res = await request(app)
      .get('/api/admin/temporadas')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toBeInstanceOf(Array);
  });

  test('invalidateAdminToken invalidates token', async () => {
    const oldToken = adminToken;
    invalidateAdminToken();
    const newToken = getAdminToken();
    expect(newToken).not.toBe(oldToken);
    
    const res = await request(app)
      .get('/api/admin/temporadas')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(res.status).toBe(403);
  });
});

afterAll(async () => {
  await pool.getPool().end();
});