const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

async function run() {
  try {
    const conn = await mysql.createConnection({host:'localhost',user:'root',password:'',port:3306, multipleStatements: true});
    
    // Read runtime.json to get all seasons
    const runtime = JSON.parse(fs.readFileSync('C:/Users/ismae/Documents/GitHub/LigaPiston/config/runtime.json', 'utf8'));
    
    // Read schema.sql
    const schema = fs.readFileSync('C:/Users/ismae/Documents/GitHub/LigaPiston/schema.sql', 'utf8');
    
    // Create each database and apply schema
    for (const season of runtime.seasons) {
      const dbName = season.name;
      console.log('Creating database:', dbName);
      await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
      await conn.query(`USE \`${dbName}\``);
      await conn.query(schema);
      console.log('Schema applied to:', dbName);
    }
    
    await conn.end();
    console.log('All done!');
  } catch(e) {
    console.error('Error:', e.message, e.code);
  }
}
run();