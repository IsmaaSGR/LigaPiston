const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const RUNTIME_PATH = path.resolve(__dirname, '../../../config/runtime.json');

function readRuntime() {
  try {
    // En Windows el archivo puede haberse guardado con BOM; JSON.parse no lo
    // admite y haría que se perdieran las temporadas registradas.
    const raw = fs.readFileSync(RUNTIME_PATH, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return { activeDatabase: process.env.DB_NAME || 'liga_futbol', seasons: [] };
  }
}

function writeRuntime(data) {
  fs.mkdirSync(path.dirname(RUNTIME_PATH), { recursive: true });
  fs.writeFileSync(RUNTIME_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function getActiveDatabase() {
  return readRuntime().activeDatabase || process.env.DB_NAME || 'liga_futbol';
}

function baseConfig() {
  return {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '2003',
    port: Number(process.env.DB_PORT) || 3306,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
  };
}

let currentDb = getActiveDatabase();
let pool = mysql.createPool({ ...baseConfig(), database: currentDb });

async function refresh(database) {
  const dbName = database || getActiveDatabase();
  if (pool) {
    try { await pool.end(); } catch {}
  }
  currentDb = dbName;
  pool = mysql.createPool({ ...baseConfig(), database: currentDb });
  return pool;
}

function getPool() { return pool; }

module.exports = {
  query: (...args) => pool.query(...args),
  getConnection: (...args) => pool.getConnection(...args),
  execute: (...args) => pool.execute(...args),
  getPool,
  refresh,
  getActiveDatabase: () => currentDb,
  getConfiguredDatabase: getActiveDatabase,
  setActiveDatabase: async (dbName) => {
    const runtime = readRuntime();
    runtime.activeDatabase = dbName;
    if (!Array.isArray(runtime.seasons)) runtime.seasons = [];
    if (!runtime.seasons.find(s => s.name === dbName)) {
      runtime.seasons.push({ name: dbName, label: dbName, createdAt: new Date().toISOString() });
    }
    writeRuntime(runtime);
    await refresh(dbName);
    return dbName;
  },
  readRuntime,
  writeRuntime,
  baseConfig,
  RUNTIME_PATH
};
