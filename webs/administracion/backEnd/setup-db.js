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
    
    // Split schema into individual statements (remove comments and split by ;)
    const statements = schema
      .split('\n')
      .filter(line => line.trim() && !line.trim().startsWith('--'))
      .join('\n')
      .split(';')
      .map(s => s.trim())
      .filter(s => s.length > 0);
    
    // Filter out the CREATE DATABASE and USE statements
    const filteredStatements = statements.filter(s => 
      !s.toUpperCase().startsWith('CREATE DATABASE') && 
      !s.toUpperCase().startsWith('USE ')
    );
    
    // Create each database and apply schema
    for (const season of runtime.seasons) {
      const dbName = season.name;
      console.log('Creating database:', dbName);
      await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
      await conn.query(`USE \`${dbName}\``);
      
      // Execute each statement individually
      for (const stmt of filteredStatements) {
        try {
          await conn.query(stmt);
        } catch (e) {
          console.error('Error executing:', stmt.substring(0, 80), '...');
          console.error('Error:', e.message);
        }
      }
      console.log('Schema applied to:', dbName);
    }
    
    await conn.end();
    console.log('All done!');
  } catch(e) {
    console.error('Error:', e.message, e.code);
  }
}
run();