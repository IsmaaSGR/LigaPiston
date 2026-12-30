const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  host: 'localhost',
  user: 'postgres',
  password: '',
  port: 5432,
  max: 10
});

async function main() {
  try {
    console.log('=== Creando base de datos liga_piston ===');
    await pool.query('CREATE DATABASE liga_piston');
    console.log('Base de datos creada.');
    
    console.log('=== Conectando a liga_piston ===');
    const pgPool = new Pool({
      host: 'localhost',
      user: 'postgres',
      password: '',
      port: 5432,
      database: 'liga_piston'
    });
    
    const schema = fs.readFileSync(path.resolve(process.cwd(), './schema_postgres.sql'), 'utf8');
    console.log('=== Aplicando schema ===');
    await pgPool.query(schema);
    console.log('Schema aplicado exitosamente.');
    
    // Insertar fila por defecto en tierlist_estado
    await pgPool.query('INSERT INTO tierlist_estado (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
    console.log('Fila tierlist_estado insertada.');
    
    // Crear 4 equipos
    await pgPool.query(
      "INSERT INTO equipos (nombre) VALUES ('Equipo A'), ('Equipo B'), ('Equipo C'), ('Equipo D')"
    );
    console.log('4 equipos insertados.');
    
    // Verificar todo
    const [eqs] = await pgPool.query('SELECT id_equipo, nombre FROM equipos ORDER BY id_equipo');
    console.log('Equipos:', JSON.stringify(eqs));
    
    const [estado] = await pgPool.query('SELECT * FROM tierlist_estado WHERE id = 1');
    console.log('Tierlist estado:', JSON.stringify(estado));
    
    await pgPool.end();
    await pool.end();
    console.log('\n=== BASE DE DATOS LISTA ===');
  } catch (err) {
    console.error('ERROR:', err.message);
    await pool.end();
    process.exit(1);
  }
}

main();