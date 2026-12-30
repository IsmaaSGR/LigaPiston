const { loginAdmin, requireAdmin, invalidateAdminToken, getAdminToken, readAdminConfig, TOKEN_TTL_MS } = require('./auth');
const request = require('supertest');
const express = require('express');

describe('auth.js - Admin authentication', () => {
  let app;
  let adminToken;

  beforeAll(() => {
    app = express();
    app.use(express.json());

    app.post('/api/admin/login', loginAdmin);
    
    app.get('/api/admin/test', requireAdmin, (req, res) => {
      res.json({ ok: true });
    });
  });

  beforeEach(() => {
    adminToken = getAdminToken();
  });

  test('readAdminConfig returns default config', () => {
    const config = readAdminConfig();
    expect(config).toHaveProperty('username');
    expect(config).toHaveProperty('password');
  });

  test('getAdminToken returns a token string', () => {
    const token = getAdminToken();
    expect(typeof token).toBe('string');
    expect(token).toContain('admin-token-');
  });

  test('getAdminToken returns cached token within TTL', () => {
    const token1 = getAdminToken();
    const token2 = getAdminToken();
    expect(token1).toBe(token2);
  });

  test('TOKEN_TTL_MS is 24 hours', () => {
    expect(TOKEN_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });

  test('loginAdmin returns token on valid credentials', async () => {
    const res = await request(app)
      .post('/api/admin/login')
      .send({ username: 'admin', password: 'cambia-esta-contrasena' });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('ok', true);
    expect(res.body).toHaveProperty('token');
    expect(res.body).toHaveProperty('expiresIn', TOKEN_TTL_MS);
  });

  test('loginAdmin fails on invalid credentials', async () => {
    const res = await request(app)
      .post('/api/admin/login')
      .send({ username: 'admin', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
  });

  test('requireAdmin rejects without token', async () => {
    const res = await request(app).get('/api/admin/test');
    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
  });

  test('requireAdmin rejects with invalid token', async () => {
    const res = await request(app)
      .get('/api/admin/test')
      .set('Authorization', 'Bearer invalid-token');
    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  test('requireAdmin accepts valid token', async () => {
    const res = await request(app)
      .get('/api/admin/test')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('ok', true);
  });

  test('invalidateAdminToken invalidates current token', async () => {
    const oldToken = adminToken;
    invalidateAdminToken();
    const newToken = getAdminToken();
    expect(newToken).not.toBe(oldToken);
    
    const res = await request(app)
      .get('/api/admin/test')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(res.status).toBe(403);
  });
});