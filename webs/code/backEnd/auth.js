// ==========================================
// Utilidades de autenticación compartidas (con expiración 24h)
// ==========================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ADMIN_CONFIG_PATH = path.resolve(__dirname, '../../../config/admin.json');
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas

let adminTokenCache = { token: null, expiresAt: 0 };

function readAdminConfig() {
  try {
    return JSON.parse(fs.readFileSync(ADMIN_CONFIG_PATH, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return { username: 'admin', password: 'changeme' };
  }
}

function getAdminToken() {
  const now = Date.now();
  if (adminTokenCache.token && now < adminTokenCache.expiresAt) {
    return adminTokenCache.token;
  }
  const cfg = readAdminConfig();
  const token = 'admin-token-' + Buffer.from(`${cfg.username}:${cfg.password}:${now}`).toString('base64');
  adminTokenCache = { token, expiresAt: now + TOKEN_TTL_MS };
  return token;
}

function invalidateAdminToken() {
  adminTokenCache = { token: null, expiresAt: 0 };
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

function loginAdmin(req, res) {
  const { username, password } = req.body || {};
  const cfg = readAdminConfig();
  const userClean = (username || '').trim().toLowerCase();
  const passClean = (password || '').trim();
  const expectedUser = (cfg.username || 'admin').trim().toLowerCase();

  if (userClean === expectedUser && passClean === String(cfg.password)) {
    invalidateAdminToken(); // Fuerza regeneración con nuevo timestamp
    return res.json({
      ok: true,
      token: getAdminToken(),
      user: cfg.username || 'admin',
      expiresIn: TOKEN_TTL_MS
    });
  }
  return res.status(401).json({ error: 'Credenciales de administrador incorrectas.' });
}

function generarPin() {
  return 'ARB-' + crypto.randomInt(1000, 9999);
}

module.exports = {
  readAdminConfig,
  getAdminToken,
  requireAdmin,
  loginAdmin,
  invalidateAdminToken,
  generarPin,
  TOKEN_TTL_MS
};