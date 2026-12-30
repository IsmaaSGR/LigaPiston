const mysql = require('mysql2/promise');
const fs = require('fs');

async function run() {
  try {
    const conn = await mysql.createConnection({host:'localhost',user:'root',password:'',port:3306, multipleStatements: true});
    const runtime = JSON.parse(fs.readFileSync('C:/Users/ismae/Documents/GitHub/LigaPiston/config/runtime.json', 'utf8'));
    for (const s of runtime.seasons) {
      await conn.query(`DROP DATABASE IF EXISTS \`${s.name}\``);
      console.log('Dropped:', s.name);
    }
    await conn.end();
    console.log('All dropped');
  } catch(e) {
    console.error('Error:', e.message);
  }
}
run();