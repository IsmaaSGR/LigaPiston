const mysql = require('mysql2/promise');

async function run() {
  const conn = await mysql.createConnection({
    host: 'localhost', user: 'root', password: '', port: 3306,
    database: 'liga_futbol', multipleStatements: true
  });
  
  await conn.query(`INSERT IGNORE INTO equipos (nombre) VALUES ('Equipo Alpha'), ('Equipo Beta'), ('Equipo Gamma'), ('Equipo Delta')`);
  
  const [rows] = await conn.query('SELECT id_equipo, nombre FROM equipos ORDER BY id_equipo');
  console.log('Equipos insertados:');
  for (const r of rows) console.log(' ', r.id_equipo, '-', r.nombre);
  
  await conn.end();
}
run().catch(e => console.error(e));
