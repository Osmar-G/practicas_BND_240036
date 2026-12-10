'use strict';

/**
 * Ejecuta archivos SQL en orden sobre PostgreSQL.
 * Uso:
 *   node scripts/run-sql.js sql/00_schema_postgresql.sql sql/01_api_migration.sql
 *   npm run db:migrate   (ejecuta sql/*.sql en orden alfabetico)
 */
const fs = require('fs');
const path = require('path');
const pg = require('../src/db/postgres');

const SQL_DIR = path.resolve(__dirname, '..', 'sql');

function resolveFiles(args) {
  if (args.length) return args.map((file) => path.resolve(file));
  return fs
    .readdirSync(SQL_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => path.join(SQL_DIR, name));
}

async function main() {
  const files = resolveFiles(process.argv.slice(2));
  if (!files.length) throw new Error('No se encontraron archivos SQL');

  for (const file of files) {
    const sql = fs.readFileSync(file, 'utf8');
    console.log(`[sql] aplicando ${path.basename(file)}`);
    await pg.query(sql);
  }
  console.log(`[sql] ${files.length} archivo(s) aplicados correctamente`);
}

main()
  .then(() => pg.close())
  .catch(async (error) => {
    console.error('[sql] error:', error.message);
    try {
      await pg.close();
    } catch (_) {
      /* ignore */
    }
    process.exit(1);
  });
