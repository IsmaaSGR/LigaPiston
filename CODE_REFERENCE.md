# LigaPiston - Referencia de Código (Code Reference)

> **Versión:** 1.0 | **Fecha:** 2026-12-18 | **Enfoque:** Implementación, patrones, APIs internas, estructuras de datos

---

## 1. CÓDIGO COMPARTIDO BACKEND (`webs/code/backEnd/`)

### 1.1 `db.js` - Pool MySQL + Multi-temporada

```javascript
// Configuración base (desde .env)
function baseConfig() {
  return {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    port: Number(process.env.DB_PORT) || 3306,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
  };
}

// Pool actual (se recrea al cambiar BBDD)
let currentDb = getActiveDatabase();
let pool = mysql.createPool({ ...baseConfig(), database: currentDb });

// API exportada
module.exports = {
  query: (...args) => pool.query(...args),
  getConnection: (...args) => pool.getConnection(...args),
  execute: (...args) => pool.execute(...args),
  getPool,
  refresh,                    // Recrea pool con nueva BBDD
  getActiveDatabase: () => currentDb,
  getConfiguredDatabase: getActiveDatabase,
  setActiveDatabase: async (dbName) => { ... },  // Actualiza runtime.json + pool
  readRuntime,                // Lee config/runtime.json
  writeRuntime,               // Escribe config/runtime.json
  baseConfig,
  RUNTIME_PATH
};
```

**Patrón clave:** `refresh(dbName)` destruye pool anterior y crea uno nuevo. `setActiveDatabase()` es la única forma segura de cambiar BBDD (actualiza `runtime.json` + pool atómicamente).

**Runtime JSON estructura:**
```json
{
  "activeDatabase": "TemporadaSiete",
  "seasons": [
    { "name": "liga_futbol", "label": "Temporada principal", "createdAt": "..." },
    { "name": "TemporadaSiete", "label": "Temporada7", "createdAt": "..." }
  ]
}
```

---

### 1.2 `auth.js` - Autenticación Admin + Utilidades

```javascript
const ADMIN_CONFIG_PATH = path.resolve(__dirname, '../../../config/admin.json');
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;  // 24 horas

let adminTokenCache = { token: null, expiresAt: 0 };

function readAdminConfig() {
  try {
    return JSON.parse(fs.readFileSync(ADMIN_CONFIG_PATH, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return { username: 'admin', password: 'changeme' };
  }
}

// Token: "admin-token-" + base64(username:password:timestamp)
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

// Middleware Express
function requireAdmin(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader) return res.status(401).json({ error: 'Acceso no autorizado...' });
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (token !== getAdminToken()) return res.status(403).json({ error: 'Token inválido o sesión expirada.' });
  next();
}

// Login handler
function loginAdmin(req, res) {
  const { username, password } = req.body || {};
  const cfg = readAdminConfig();
  const userClean = (username || '').trim().toLowerCase();
  const passClean = (password || '').trim();
  const expectedUser = (cfg.username || 'admin').trim().toLowerCase();

  if (userClean === expectedUser && passClean === String(cfg.password)) {
    invalidateAdminToken();  // Fuerza nuevo timestamp
    return res.json({ ok: true, token: getAdminToken(), user: cfg.username, expiresIn: TOKEN_TTL_MS });
  }
  return res.status(401).json({ error: 'Credenciales incorrectas.' });
}

// PIN árbitro: "ARB-XXXX"
function generarPin() {
  return 'ARB-' + crypto.randomInt(1000, 9999);
}
```

**Flujo token:**
1. Login → `invalidateAdminToken()` + `getAdminToken()` → nuevo token con timestamp actual
2. Cada request → `requireAdmin` extrae `Bearer <token>` → compara con `getAdminToken()`
3. `getAdminToken()` usa caché si no expiró (24h), si no regenera
4. Logout → `invalidateAdminToken()` → próximo request regenera

---

### 1.3 `tierlistCore.js` - Núcleo Tierlist (Estado + Cálculo)

```javascript
const TIPOS = new Set(['jugadores', 'sustitutos']);
function normalizarTipo(tipo) { return TIPOS.has(tipo) ? tipo : 'jugadores'; }

// Estado tierlist (tabla tierlist_estado, 1 fila id=1)
async function obtenerEstado(connection = pool) {
  const fila = await leerFilaEstado(connection);
  const jugadores = { abierta: !!fila?.jugadores_abierta, cerrada_en: formatearFecha(fila?.jugadores_cerrada_en) };
  const sustitutos = { abierta: !!fila?.sustitutos_abierta, cerrada_en: formatearFecha(fila?.sustitutos_cerrada_en) };
  jugadores.definitiva_disponible = (await contarDefinitiva(connection, 'jugadores')) > 0;
  sustitutos.definitiva_disponible = (await contarDefinitiva(connection, 'sustitutos')) > 0;
  return { jugadores, sustitutos, actualizado_en: formatearFecha(fila?.actualizado_en) };
}

async function setAbierta(connection, tipo, abierta) {
  const t = normalizarTipo(tipo);
  const campo = t === 'sustitutos' ? 'sustitutos_abierta' : 'jugadores_abierta';
  const campoFecha = t === 'sustitutos' ? 'sustitutos_cerrada_en' : 'jugadores_cerrada_en';
  if (abierta) {
    await connection.query(`UPDATE tierlist_estado SET ${campo} = 1, ${campoFecha} = NULL WHERE id = 1`);
  } else {
    await connection.query(`UPDATE tierlist_estado SET ${campo} = 0, ${campoFecha} = NOW() WHERE id = 1`);
  }
}

// CÁLCULO DEFINITIVA - Algoritmo principal
function agregarVotos(votos) {
  const campoStats = {}, porteroStats = {};
  votos.forEach(v => {
    const id = v.id_votado;
    if (String(v.tier) === '6' || String(v.tier).toUpperCase() === 'PORTERO') {
      if (!porteroStats[id]) porteroStats[id] = { id, nombre: v.nombre, foto_url: v.foto_url, totalPos: 0, count: 0 };
      porteroStats[id].totalPos += Number(v.posicion);
      porteroStats[id].count += 1;
    } else {
      const globalRank = (Number(v.tier) - 1) * 4 + Number(v.posicion);  // T1P1=1, T1P2=2... T5P4=20
      if (!campoStats[id]) campoStats[id] = { id, nombre: v.nombre, foto_url: v.foto_url, totalRank: 0, count: 0 };
      campoStats[id].totalRank += globalRank;
      campoStats[id].count += 1;
    }
  });
  // Orden: media asc (mejor), votos recibidos desc, id asc
  function ordenarRanking(a, b) { return a.media - b.media || b.votosRecibidos - a.votosRecibidos || a.id - b.id; }
  return {
    campoRanking: Object.values(campoStats).map(p => ({...p, media: Number((p.totalRank/p.count).toFixed(2)), votosRecibidos: p.count })).sort(ordenarRanking),
    porteroRanking: Object.values(porteroStats).map(p => ({...p, media: Number((p.totalPos/p.count).toFixed(2)), votosRecibidos: p.count })).sort(ordenarRanking)
  };
}

async function calcularDefinitivaJugadores(connection = pool) {
  const [votos] = await connection.query(`
    SELECT vt.id_votado, vt.tier, vt.posicion, j.nombre, j.foto_url
    FROM votos_tierlist vt JOIN jugadores j ON vt.id_votado = j.id_jugador
  `);
  if (!votos.length) throw { statusCode: 400, message: 'No hay votos aprobados...' };

  const { campoRanking, porteroRanking } = agregarVotos(votos);
  await connection.query('UPDATE jugadores SET tier = NULL, posicion_tier = NULL');

  // Top 20 campo → Tiers 1-5 (4 por tier)
  campoRanking.slice(0, 20).forEach((p, i) => {
    p.tier = String(Math.floor(i/4) + 1);
    p.posicion_tier = (i%4) + 1;
  });
  // Top 4 porteros → Tier 6
  porteroRanking.slice(0, 4).forEach((p, i) => { p.tier = '6'; p.posicion_tier = i+1; });

  // Persistir
  for (const p of [...campoRanking.slice(0,20), ...porteroRanking.slice(0,4)]) {
    await connection.query('UPDATE jugadores SET tier = ?, posicion_tier = ? WHERE id_jugador = ?', [p.tier, p.posicion_tier, p.id]);
  }
  return { totalJugadoresCampo: 20, totalPorteros: 4, campo: campoRanking.slice(0,20), porteros: porteroRanking.slice(0,4) };
}

// Igual para sustitutos (calcularDefinitivaSustitutos)
```

**Detalles algoritmo:**
- **Campo:** `globalRank = (tier-1)*4 + posicion` → rango 1-20. Media aritmética de globalRanks.
- **Porteros:** Media de `posicion` (1-4).
- **Empates:** 1) menor media, 2) más votos recibidos, 3) menor ID.
- **Asignación:** Campo top 20 → T1-T5 (4 c/tier). Porteros top 4 → T6 (PORTERO).
- **Limpieza:** `UPDATE ... SET tier=NULL, posicion_tier=NULL` antes de asignar.

---

## 2. BACKEND TIER (3000) - `webs/tier/backEnd/`

### 2.1 `server.js` - Estructura General

```javascript
const express = require('express');
const pool = require('../../code/backEnd/db');
const crearRouterSustitutos = require('./sustitutos');  // Router modular
const tierlistCore = require('../../code/backEnd/tierlistCore');
const { requireAdmin, loginAdmin, ... } = require('../../code/backEnd/auth');

// Middleware global: Helmet, CORS (3000/3001/3002), RateLimit, body-parser
// Multer para fotos → resources/players/

// Rutas:
// - POST /api/admin/login, /api/admin/logout
// - GET /api/equipos, /api/calendario, /api/tabla, /api/tabla/equipo/:id
// - POST /api/votante/login (jugadores)
// - POST /api/votos (envío a moderación)
// - GET /api/tierlist/estado, /api/tierlist/definitiva
// - ADMIN: /api/admin/jugadores, /generar-clave, CRUD jugador, moderación, tierlist estado
// - app.use(crearRouterSustitutos({ requireAdmin, upload }))  // Montar router sustitutos
```

### 2.2 `sustitutos.js` - Router Modular Tierlist Sustitutos

```javascript
function crearRouterSustitutos({ requireAdmin, upload }) {
  const router = express.Router();
  const pool = require('../code/backEnd/db');
  const tierlistCore = require('../code/backEnd/tierlistCore');

  // Votante login sustitutos
  router.post('/api/sustitutos/votante/login', authLimiter, async (req, res) => { ... });

  // Enviar votos sustitutos a moderación
  router.post('/api/sustitutos/votos', voteLimiter, async (req, res) => { ... });

  // Admin endpoints (requireAdmin)
  router.get('/api/admin/sustitutos', requireAdmin, async (req, res) => { ... });
  router.post('/api/admin/sustituto/:id/generar-clave', requireAdmin, ...);
  router.post('/api/admin/sustitutos/generar-todas-claves', requireAdmin, ...);
  router.post('/api/admin/sustituto', requireAdmin, upload.single('foto'), ...);
  router.put('/api/admin/sustituto/:id/rol', requireAdmin, ...);
  router.delete('/api/admin/sustituto/:id', requireAdmin, ...);

  // Moderación sustitutos
  router.get('/api/admin/tierlists-sustitutos/pendientes', requireAdmin, ...);
  router.get('/api/admin/tierlists-sustitutos/:idEnvio', requireAdmin, ...);
  router.post('/api/admin/tierlists-sustitutos/:idEnvio/aprobar', requireAdmin, ...);
  router.post('/api/admin/tierlists-sustitutos/:idEnvio/rechazar', requireAdmin, ...);

  // Definitiva sustitutos
  router.get('/api/tierlist/definitiva-sustitutos', async (req, res) => { ... });

  return router;
}
module.exports = crearRouterSustitutos;
```

**Patrón:** Factory function que recibe dependencias (`requireAdmin`, `upload`) → permite test y reuso.

---

## 3. BACKEND REF (3001) - `webs/ref/backEnd/server.js`

### 3.1 Autenticación Árbitro (Clave por Partido)

```javascript
// Extrae clave de header, body o query
function claveDePeticion(req) {
  const header = req.get ? req.get('X-Ref-Key') : '';
  const body = req.body && req.body.claveAcceso;
  const query = req.query && req.query.clave;
  return String(header || body || query || '').trim();
}

// Valida clave contra partido
async function exigirClaveArbitro(req, res, idPartido) {
  const clave = claveDePeticion(req);
  if (!clave) { res.status(401).json({ error: 'Inicia sesión...', claveInvalida: true }); return null; }
  const [rows] = await pool.query('SELECT clave_acceso, estado FROM partidos WHERE id_partido = ?', [idPartido]);
  if (!rows.length) { res.status(404).json({ error: 'Partido no encontrado.' }); return null; }
  if (!rows[0].clave_acceso || String(rows[0].clave_acceso).trim() !== clave) {
    res.status(401).json({ error: 'La clave ha cambiado. Vuelve a iniciar sesión.', claveInvalida: true });
    return null;
  }
  return rows[0];
}
```

### 3.2 Carga Alineación Por Defecto (6 primeros de plantilla)

```javascript
async function cargarAlineacionPorDefecto(idPartido) {
  const [partidos] = await pool.query('SELECT id_local, id_visitante FROM partidos WHERE id_partido = ?', [idPartido]);
  const [ya] = await pool.query('SELECT COUNT(*) AS n FROM alineaciones WHERE id_partido = ?', [idPartido]);
  if (Number(ya[0].n) > 0) return Number(ya[0].n);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let insertados = 0;
    for (const idEquipo of [partidos[0].id_local, partidos[0].id_visitante]) {
      const [jugadores] = await conn.query(
        `SELECT j.id_jugador FROM equipo_jugadores ej JOIN jugadores j ON j.id_jugador = ej.id_jugador WHERE ej.id_equipo = ? ORDER BY j.id_jugador LIMIT 6`, [idEquipo]);
      for (const j of jugadores) {
        try { await conn.query('INSERT INTO alineaciones (id_partido, id_equipo, id_jugador) VALUES (?, ?, ?)', [idPartido, idEquipo, j.id_jugador]); insertados++; }
        catch (e) { if (e.code !== 'ER_DUP_ENTRY') throw e; }
      }
    }
    await conn.commit(); return insertados;
  } finally { conn.release(); }
}
```

### 3.3 Eventos en Vivo (Árbitro)

```javascript
// POST /api/arbitro/evento
// Body: { idPartido, idAlineacion, idEquipo, tipo, minuto, idAlineacionAsistencia?, confirmarSegundaAmarilla? }
// Validaciones:
// - Partido no PAUSADO/FINALIZADO/CANCELADO
// - Jugador pertenece a alineación del partido
// - Penalti: idEquipo obligatorio, jugador debe ser del equipo rival
// - Asistencia: solo con GOL, mismo equipo, distinto jugador
// - 2ª Amarilla: detecta si ya tiene amarilla → pide confirmación
// Transacción:
// 1. INSERT eventos (gol/asistencia/amarilla/roja/penalti)
// 2. Si GOL/PENALTI → UPDATE partidos goles_local/goles_visitante
// 3. UPDATE partidos minuto_actual, estado EN_CURSO si era PENDIENTE
```

### 3.4 Reemplazar Alineación (Árbitro - máx 6/equipo)

```javascript
// POST /api/arbitro/partido/:id/alineacion/reemplazar
// Body: { jugadoresLocal: [], jugadoresVisitante: [], force: false }
// Validaciones:
// - force=true borra eventos previos del partido
// - DELETE alineaciones + INSERT nuevos (transacción)
// - Verifica que IDs existen en jugadores
```

---

## 4. BACKEND ADMIN (3002) - `webs/administracion/backEnd/server.js`

### 4.1 Gestión Temporadas (Multi-BBDD)

```javascript
// POST /api/admin/temporadas/crear
// 1. CREATE DATABASE IF NOT EXISTS `nombre`
// 2. pool.setActiveDatabase(nombre)  // Cambia pool + runtime.json
// 3. Ejecuta schema.sql completo
// 4. Si copiarDe: INSERT INTO tabla SELECT * FROM `copiarDe`.tabla (11 tablas)

// POST /api/admin/temporadas/activar
// - Verifica si BBDD existe (SELECT 1 FROM `nombre`.jugadores)
// - Si no existe: crea BBDD + ejecuta schema (conexión sin DB → con DB)
// - pool.setActiveDatabase(nombre)

// POST /api/admin/temporadas/reset
// - conservarRoster=true: TRUNCATE tablas partidas (12 tablas) + reset stats jugadores/sustitutos
// - conservarRoster=false: Ejecuta schema.sql completo (DROP + CREATE)
```

### 4.2 Generar Calendario Round-Robin (4 Equipos)

```javascript
// POST /api/admin/calendario/generar { numJornadas: 12|15|18, fechaInicio? }
// 1. DELETE FROM partidos, jornadas
// 2. Verifica 4 equipos
// 3. Pares únicos: 6 combinaciones (0-1, 0-2, 0-3, 1-2, 1-3, 2-3)
// 4. Vueltas = ceil(jornadas/6)
// 5. Alterna local/visitante cada vuelta (v%2===1 → invertida)
// 6. Partidos ordenados = jornadas * 2
// 7. Transacción: INSERT jornadas (fecha base + 7 días/jornada) + 2 partidos/jornada (20:00, 22:00)
```

### 4.3 Recalcular Clasificación (Desde Partido Hacia Adelante)

```javascript
async function recalcularClasificacion(desdeIdPartido) {
  // 1. Partidos afectados: WHERE id_partido >= ? ORDER BY id_jornada, id_partido
  // 2. Jornadas únicas afectadas
  // 3. TODOS los partidos de esas jornadas (para recalcular completa)
  // 4. Stats por equipo: PJ, PG, PE, PP, GF, GC, DG, PTS
  // 5. Solo partidos FINALIZADO/EN_CURSO/PAUSADO
  // 6. UPDATE clasificacion por equipo (transacción)
}
```

### 4.4 Corrección Eventos (Admin)

```javascript
// POST /api/admin/partido/:id/evento
// - Inserta evento (GOL/ASISTENCIA/AMARILLA/ROJA/PENALTI/PENALTI_NO_GOL)
// - Si GOL/PENALTI → actualiza goles_local/goles_visitante
// - Si ASISTENCIA + GOL → inserta evento ASISTENCIA separado
// - Llama recalcularClasificacion(idPartido)

// DELETE /api/admin/evento/:id
// - Si GOL/PENALTI → resta gol (GREATEST(0, ...))
// - Borra evento + asistencia asociada (misma minuta, distinta alineación)
// - recalcularClasificacion
```

### 4.5 Sustituciones en Partido

```javascript
// POST /api/admin/partido/:id/sustitucion { idAlineacion, idSustituto, minuto }
// 1. Verifica alineación existe y pertenece al partido
// 2. INSERT INTO sustituciones (id_partido, id_alineacion, id_sustituto, minuto)
// 3. UPDATE alineaciones SET id_jugador=NULL, id_sustituto=? WHERE id_alineacion=?
```

---

## 5. PATRONES DE CÓDIGO REUTILIZADOS

### 5.1 Transacciones Estándar

```javascript
const conn = await pool.getConnection();
try {
  await conn.beginTransaction();
  // ... queries
  await conn.commit();
  res.json({ ok: true, ... });
} catch (err) {
  await conn.rollback();
  res.status(err.statusCode || 500).json({ error: err.message });
} finally {
  conn.release();
}
```

### 5.2 Rate Limiting por Tipo

```javascript
const globalLimiter = rateLimit({ windowMs: 15*60*1000, max: 300 });
const authLimiter = rateLimit({ windowMs: 15*60*1000, max: 20 });
const voteLimiter = rateLimit({ windowMs: 60*60*1000, max: 24 });
const refereeLoginLimiter = rateLimit({ windowMs: 15*60*1000, max: 10 });
```

### 5.3 Multer Upload (Fotos)

```javascript
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, playersUploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const sanitized = (req.body.nombre || 'player').toLowerCase().trim().replace(/[^a-z0-9]/g, '_');
    cb(null, `${sanitized}_${Date.now()}${ext}`);
  }
});
const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|webp|gif/;
    cb(null, allowed.test(path.extname(file.originalname).toLowerCase()) && allowed.test(file.mimetype));
  },
  limits: { fileSize: 5*1024*1024 }
});
// Uso: upload.single('foto') en routes POST
```

### 5.4 CORS Restrictivo

```javascript
const allowedOrigins = ['http://localhost:3000','http://localhost:3001','http://localhost:3002', ...];
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) callback(null, true);
    else callback(new Error('No permitido por CORS'));
  },
  credentials: true
}));
```

### 5.5 Helmet Config

```javascript
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
```

---

## 6. FRONTEND - JS SHARED (`webs/*/frontEnd/shared/`)

### 6.1 `voter-auth.js` - Auth Votante (Tierlist Pública)

```javascript
const VOTER_KEY = 'voter_key';  // sessionStorage
const VOTER_TYPE = 'voter_type'; // 'jugadores' | 'sustitutos'

// Login: POST /api/votante/login o /api/sustitutos/votante/login
// Guarda en sessionStorage: voter_key + voter_type
// Intercepta fetch para añadir header X-Voter-Key
// Función: VoterAuth.requireKey() → redirige a login si no hay clave
```

### 6.2 `anti-capture.js` - Protección Client-Side

```javascript
// Bloquea: PrintScreen, Cmd+Shift+3/4/5 (macOS), Ctrl+S/P, Ctrl+Shift+I/J/C (DevTools)
// Blur al perder foco (window.blur)
// Detecta DevTools abiertos (resize/performance)
// Añade watermark invisible en screenshots
// NOTA: Solo disuasorio, no seguridad real
```

### 6.3 `tierBoard.js` - Componente Tierlist Definitiva (Read-Only)

```javascript
const TierBoard = {
  render(container, players) {
    // players: [{ id_jugador, nombre, foto_url, tier, posicion_tier }, ...]
    // Agrupa por tier (1-6), renderiza columnas con header + jugadores ordenados
    // Tier 6 = PORTERO (badge especial)
    // Usa CSS variables para colores tier (--tier-1...--tier-gk)
  }
};
// Uso: TierBoard.render(document.getElementById('definitivaJugadores'), data);
```

### 6.4 `index.js` - Utilidades Compartidas

```javascript
const SharedUtils = {
  getInitials: (name) => name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0,2),
  showToast: (msg, type) => { /* crea .toast en body, auto-remove 4s */ },
  fetchJson: async (url, options) => { /* fetch con headers, error handling */ }
};
```

---

## 7. FRONTEND ADMIN - `admin.js` Patrones

### 7.1 Fetch Wrapper con Auth

```javascript
const API_BASE = window.location.protocol === 'file:' ? 'http://localhost:3002' : '';
let adminToken = null;

async function fetchJson(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (adminToken) headers['Authorization'] = `Bearer ${adminToken}`;
  const res = await fetch(`${API_BASE}${url}`, { headers, ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// Login
const data = await fetchJson('/api/admin/login', { method: 'POST', body: JSON.stringify({username, password}) });
adminToken = data.token;
```

### 7.2 Carga Paralela Inicial

```javascript
async function cargarTodo() {
  await Promise.all([
    cargarTemporadas(), cargarCalendario(), cargarEquipos(),
    cargarJugadores(), cargarSustitutos(), cargarParticipantes(),
    cargarPartidosCorreccion(), cargarEstadoTierlistJugadores(),
    cargarPendientesJugadores(), cargarDefinitivaJugadores(),
    cargarEstadoTierlistSustitutos(), cargarPendientesSustitutos(),
    cargarDefinitivaSustitutos()
  ]);
}
```

### 7.3 Render Tablas Admin (Patrón Común)

```javascript
async function cargarJugadores() {
  const data = await fetchJson('/api/admin/jugadores');
  $('jugadoresList').innerHTML = `
    <table class="admin-table">
      <thead><tr><th>Foto</th><th>Nombre</th><th>Rol</th><th>Tier</th><th>Clave</th><th>Votado</th><th>Acciones</th></tr></thead>
      <tbody>${data.map(j => `
        <tr>
          <td>${j.foto_url ? `<img src="${j.foto_url}" style="width:40px;height:40px;border-radius:50%;">` : '—'}</td>
          <td>${j.nombre}</td>
          <td><span class="badge">${j.rol}</span></td>
          <td>${j.tier ? `T${j.tier} #${j.posicion_tier}` : '—'}</td>
          <td><code>${j.clave_votacion || '—'}</code></td>
          <td>${j.voto_completado ? '✅' : '❌'}</td>
          <td>
            <button onclick="generarClaveJugador(${j.id_jugador})">🔑</button>
            <button onclick="cambiarRolJugador(${j.id_jugador}, '${j.rol}')">🔄</button>
            <button onclick="borrarJugador(${j.id_jugador})">🗑</button>
          </td>
        </tr>
      `).join('')}</tbody>
    </table>`;
}
```

### 7.4 Formularios Multipart (Crear con Foto)

```javascript
$('formCrearJugador').addEventListener('submit', async (e) => {
  e.preventDefault();
  const formData = new FormData();
  formData.append('nombre', $('jugadorNombre').value.trim());
  formData.append('rol', $('jugadorRol').value);
  if ($('jugadorFoto').files[0]) formData.append('foto', $('jugadorFoto').files[0]);
  const res = await fetch(`${API_BASE}/api/admin/jugador`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${adminToken}` },  // SIN Content-Type (browser lo pone con boundary)
    body: formData
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  toast('Creado: ' + data.nombre);
  e.target.reset();
  cargarJugadores();
});
```

### 7.5 Handlers Globales (window.fn)

```javascript
window.generarClaveJugador = async (id) => { ... };
window.cambiarRolJugador = async (id, rolActual) => { ... };
window.borrarJugador = async (id) => { ... };
// Llamados desde onclick en HTML renderizado dinámicamente
```

---

## 8. ESTRUCTURAS DE DATOS CLAVE (API Responses)

### 8.1 Jugador (Admin)
```json
{
  "id_jugador": 1,
  "nombre": "Juan",
  "foto_url": "/resources/players/juan_123456.png",
  "rol": "CAMPO",
  "clave_votacion": "VOTE-1234",
  "voto_completado": 0,
  "tier": "2",
  "posicion_tier": 3
}
```

### 8.2 Sustituto (Admin)
```json
{
  "id_sustituto": 1,
  "nombre": "Pedro",
  "foto_url": null,
  "rol": "PORTERO",
  "arbitro": 1,
  "clave_votacion": "VOTE-5678",
  "voto_completado": 1,
  "tier": "6",
  "posicion_tier": 1
}
```

### 8.3 Partido (Admin/Árbitro)
```json
{
  "id_partido": 1,
  "id_jornada": 1,
  "id_local": 1, "id_visitante": 2,
  "fecha": "2026-01-15T20:00:00.000Z",
  "goles_local": 3, "goles_visitante": 2,
  "clave_acceso": "ARB-4521",
  "minuto_actual": 42,
  "estado": "EN_CURSO",
  "id_arbitro": 5, "tipo_arbitro": "JUGADOR",
  "local_nombre": "Equipo A", "visitante_nombre": "Equipo B",
  "arbitro_nombre": "Juan", "arbitro_foto": "/resources/players/..."
}
```

### 8.4 Evento
```json
{
  "id_evento": 1,
  "id_partido": 1,
  "id_alineacion": 5,
  "id_equipo": 1,
  "tipo": "GOL",
  "minuto": 23,
  "nombre_jugador": "Juan",
  "nombre_equipo": "Equipo A"
}
```

### 8.5 Tierlist Estado
```json
{
  "jugadores": { "abierta": true, "cerrada_en": null, "definitiva_disponible": false },
  "sustitutos": { "abierta": false, "cerrada_en": "2026-12-18T10:00:00.000Z", "definitiva_disponible": true },
  "actualizado_en": "2026-12-18T10:00:00.000Z"
}
```

### 8.6 Clasificación (Tabla)
```json
{
  "ok": true,
  "clasificacion": [{
    "posicion": 1,
    "id_equipo": 1,
    "nombre": "Equipo A",
    "pj": 5, "pg": 4, "pe": 1, "pp": 0,
    "gf": 12, "gc": 5, "dg": 7, "puntos": 13,
    "en_vivo": 0,
    "forma": ["V","V","E","V","V"]
  }],
  "en_vivo": [{ "id_partido": 3, "jornada": 2, "local": "A", "visitante": "B", "goles_local": 1, "goles_visitante": 0, "estado": "EN_CURSO", "minuto": 23 }],
  "actualizado": "2026-12-18T11:00:00.000Z"
}
```

---

## 9. MIGRACIONES Y ESQUEMA DINÁMICO

### 9.1 `ensureTierlistEstado()` - Se ejecuta al arrancar tier/admin
```javascript
await connection.query(`
  CREATE TABLE IF NOT EXISTS tierlist_estado (
    id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    jugadores_abierta TINYINT(1) NOT NULL DEFAULT 1,
    sustitutos_abierta TINYINT(1) NOT NULL DEFAULT 1,
    jugadores_cerrada_en DATETIME NULL,
    sustitutos_cerrada_en DATETIME NULL,
    actualizado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);
await connection.query('INSERT IGNORE INTO tierlist_estado (id) VALUES (1)');
```

### 9.2 `ensureRefSchema()` - Se ejecuta al arrancar ref (3001)
```javascript
// Crea tabla participante si no existe
// Altera ENUM tipo_arbitro para añadir 'PARTICIPANTE' si falta
const [cols] = await pool.query("SHOW COLUMNS FROM partidos LIKE 'tipo_arbitro'");
if (cols.length && !String(cols[0].Type).includes("'PARTICIPANTE'")) {
  await pool.query("ALTER TABLE partidos MODIFY COLUMN tipo_arbitro ENUM('JUGADOR','SUSTITUTO','PARTICIPANTE') NOT NULL DEFAULT 'JUGADOR'");
}
```

---

## 10. TESTS - ESTRUCTURA

```
webs/*/backEnd/
├── jest.config.js
├── *.test.js
```
- **tierlistCore.test.js**: Tests cálculo definitiva, agregación votos, ordenación
- **db.test.js**: Tests pool, refresh, runtime.json read/write
- **server.test.js**: Tests endpoints con Supertest (auth, rate limit, validaciones)

```bash
cd webs/tier/backEnd && npm test
cd webs/ref/backEnd && npm test
cd webs/administracion/backEnd && npm test
```

---

## 11. DOCKER - `docker-compose.yml` Clave

```yaml
services:
  mysql:
    image: mysql:8
    environment:
      MYSQL_ROOT_PASSWORD: ${DB_PASSWORD}
      MYSQL_DATABASE: liga_futbol
    volumes:
      - mysql_data:/var/lib/mysql
      - ./schema.sql:/docker-entrypoint-initdb.d/schema.sql
    ports: ["3306:3306"]
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "localhost"]
      interval: 10s
      timeout: 5s
      retries: 5

  tier:
    build: ./webs/tier/backEnd
    ports: ["3000:3000"]
    depends_on: mysql
    environment:
      DB_HOST: mysql
      DB_PASSWORD: ${DB_PASSWORD}
      DB_NAME: liga_futbol
      PORT: 3000

  ref:
    build: ./webs/ref/backEnd
    ports: ["3001:3001"]
    depends_on: mysql
    environment: [DB_HOST=mysql, DB_PASSWORD=${DB_PASSWORD}, ...]

  administracion:
    build: ./webs/administracion/backEnd
    ports: ["3002:3002"]
    depends_on: mysql
    environment: [DB_HOST=mysql, DB_PASSWORD=${DB_PASSWORD}, ...]

volumes:
  mysql_data:
```

**Dockerfile típico (backend):**
```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 3000
CMD ["node", "server.js"]
```

---

## 12. SCRIPTS WINDOWS - `iniciar_todo.bat`

```bat
@echo off
chcp 65001 >nul
cd /d "%~dp0"

:: Matar procesos Node previos
taskkill /F /IM node.exe >nul 2>&1

:: Arrancar 3 servidores en background (ventanas ocultas)
powershell -Command "Start-Process 'node' -ArgumentList 'webs\tier\backEnd\server.js' -WindowStyle Hidden"
powershell -Command "Start-Process 'node' -ArgumentList 'webs\ref\backEnd\server.js' -WindowStyle Hidden"
powershell -Command "Start-Process 'node' -ArgumentList 'webs\administracion\backEnd\server.js' -WindowStyle Hidden"

:: Esperar y abrir SOLO lobby (puerto 3000)
timeout /t 3 >nul
start http://localhost:3000
echo Servidores iniciados. Solo se abre el lobby (3000).
```

---

## 13. CHECKLIST DE REVISIÓN DE CÓDIGO

| Área | Qué Verificar |
|------|---------------|
| **Auth** | Tokens 24h, invalidate en logout, rate limits login |
| **Transacciones** | beginTransaction/commit/rollback/finally release en TODAS las escrituras multi-query |
| **Validación** | Body params, existencia FKs, permisos (rol portero/tier 6, máx 6/equipo) |
| **SQL Injection** | Solo placeholders `?` - NUNCA string concatenation en queries |
| **CORS** | Orígenes permitidos exactos, credentials true |
| **Multer** | File filter + size limit + sanitización nombre |
| **Multi-DB** | `pool.setActiveDatabase()` único punto de cambio BBDD |
| **Claves** | VOTE-XXXX (votantes), ARB-XXXX (árbitro), UNIQUE en BD |
| **Clasificación** | Recalculada solo al FINALIZAR, on-the-fly en /api/tabla |
| **Tierlist** | Moderación PENDIENTE→APROBADO mueve a votos definitivos, borra previos del votante |

---

## 14. EXTENDER - GUÍA RÁPIDA

### Añadir Endpoint Admin (3002)
```javascript
// 1. En server.js
app.get('/api/admin/nuevo-endpoint', requireAdmin, async (req, res) => {
  try { const [rows] = await pool.query('SELECT ...'); res.json(rows); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// 2. En admin.js
async function cargarNuevo() {
  const data = await fetchJson('/api/admin/nuevo-endpoint');
  $('contenedor').innerHTML = render(data);
}
window.accionNueva = async (id) => { await fetchJson('/api/admin/accion/'+id, {method:'POST'}); cargarNuevo(); };
```

### Añadir Columna BD
1. `ALTER TABLE tabla ADD COLUMN nueva_columna TIPO;`
2. `schema.sql` → añadir en CREATE TABLE
3. Backend: actualizar SELECT/INSERT en queries afectadas
4. Frontend: añadir columna en tabla admin, campo en formulario

### Cambiar Tema Visual
1. Editar `webs/tier/frontEnd/shared/variables.css` (design tokens)
2. Copiar a `webs/ref/frontEnd/shared/variables.css` y `webs/administracion/frontEnd/shared/variables.css`
3. Variables CSS propagan automáticamente

---

**Fin de referencia de código.** Para arquitectura general y flujos, ver `AI_AGENTS.md`.