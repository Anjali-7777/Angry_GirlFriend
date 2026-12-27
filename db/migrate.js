const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required for migrations.');
  process.exit(1);
}
const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false });
client.connect().then(async () => {
  await client.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  console.log('LoveLedger PostgreSQL schema is ready.');
}).catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => client.end());
