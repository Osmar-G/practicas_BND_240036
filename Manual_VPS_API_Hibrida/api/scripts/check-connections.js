'use strict';

/**
 * Verificacion previa al despliegue de la API en el VPS.
 *
 * Comprueba conectividad con PostgreSQL y MongoDB existentes, el esquema
 * relacional, las migraciones de la API, las colecciones, vistas e indices
 * de MongoDB. No modifica datos.
 *
 * Uso:
 *   $env:ENV_FILE = ".env.vps"; node scripts/check-connections.js
 *   node scripts/check-connections.js            # usa .env
 */

const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

const envFile = process.env.ENV_FILE || '.env';
const envPath = path.isAbsolute(envFile) ? envFile : path.join(__dirname, '..', envFile);
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
} else {
  dotenv.config();
}

process.env.ENV_FILE = envPath;

const env = require('../src/config/env');
const pg = require('../src/db/postgres');
const { MongoClient } = require('mongodb');

const results = [];

function pass(name, detail) {
  results.push({ name, status: 'OK', detail });
  console.log(`[OK]   ${name}${detail ? `: ${detail}` : ''}`);
}

function warn(name, detail) {
  results.push({ name, status: 'WARN', detail });
  console.log(`[WARN] ${name}${detail ? `: ${detail}` : ''}`);
}

function fail(name, detail) {
  results.push({ name, status: 'FAIL', detail });
  console.log(`[FAIL] ${name}${detail ? `: ${detail}` : ''}`);
}

function safeUri(uri) {
  return String(uri || '').replace(/\/\/([^:@/]+):([^@/]+)@/, '//$1:***@');
}

async function checkPostgres() {
  console.log('\n-- PostgreSQL --');
  console.log(`host=${env.postgres.host} port=${env.postgres.port} db=${env.postgres.database} schema=${env.postgres.schema}`);
  let pool;
  try {
    pool = pg.pool;
    const ping = await pool.query('SELECT current_database() AS db, current_schema() AS schema, version() AS version');
    pass('conexion', `${ping.rows[0].db} / ${String(ping.rows[0].version).split(',')[0]}`);

    const tables = await pool.query(
      `SELECT COUNT(*)::int AS total
         FROM information_schema.tables
        WHERE table_schema = $1 AND table_type = 'BASE TABLE'`,
      [env.postgres.schema]
    );
    const total = tables.rows[0].total;
    if (total >= 26) pass('tablas del esquema', `${total} tablas en ${env.postgres.schema}`);
    else fail('tablas del esquema', `${total} tablas; se esperaban al menos 26. Aplica sql/00_schema_postgresql.sql`);

    const required = ['db_users', 'tb_people', 'tb_products', 'tb_buyer_orders', 'tbd_order_items', 'tb_logs'];
    const found = await pool.query(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = $1 AND table_name = ANY($2::text[])`,
      [env.postgres.schema, required]
    );
    const missing = required.filter((name) => !found.rows.some((row) => row.table_name === name));
    if (missing.length) fail('tablas clave', `faltan: ${missing.join(', ')}`);
    else pass('tablas clave', required.join(', '));

    const migration = await pool.query(
      `SELECT column_name
         FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = 'tb_buyer_orders'
          AND column_name IN ('buyer_ID', 'idempotency_key')`,
      [env.postgres.schema]
    );
    const columns = migration.rows.map((row) => row.column_name);
    if (columns.includes('buyer_ID')) pass('migracion 01_api_migration', 'buyer_ID presente');
    else fail('migracion 01_api_migration', 'falta buyer_ID. Ejecuta sql/01_api_migration.sql');
    if (columns.includes('idempotency_key')) pass('idempotencia', 'idempotency_key presente');
    else warn('idempotencia', 'sin idempotency_key; POST /orders no sera idempotente');

    const views = await pool.query(
      `SELECT COUNT(*)::int AS total
         FROM information_schema.views
        WHERE table_schema = $1`,
      [env.postgres.schema]
    );
    if (views.rows[0].total >= 6) pass('vistas SQL', `${views.rows[0].total} vistas`);
    else warn('vistas SQL', `${views.rows[0].total} vistas; se esperaban 6 (sql/04_views.sql)`);

    const logs = await pool.query(
      `SELECT COUNT(*)::int AS total FROM "${env.postgres.schema}"."tb_logs"`
    );
    pass('tb_logs', `${logs.rows[0].total} eventos registrados`);
  } catch (error) {
    fail('conexion PostgreSQL', error.message);
  } finally {
    if (pool) await pool.end().catch(() => {});
  }
}

async function checkMongo() {
  console.log('\n-- MongoDB --');
  console.log(`uri=${safeUri(env.mongo.uri)} db=${env.mongo.database}`);
  const client = new MongoClient(env.mongo.uri, {
    serverSelectionTimeoutMS: env.mongo.serverSelectionTimeoutMS
  });
  try {
    await client.connect();
    const admin = client.db('admin');
    const ping = await admin.command({ ping: 1 });
    pass('conexion', `ping ok=${ping.ok}`);

    const db = client.db(env.mongo.database);
    const collections = await db.listCollections({}, { nameOnly: false }).toArray();
    const names = collections.map((item) => item.name);
    const expected = ['col_users_adress', 'col_products_reviews', 'col_shipment_tracking', 'col_logs'];
    const missing = expected.filter((name) => !names.includes(name));
    if (missing.length) fail('colecciones', `faltan: ${missing.join(', ')}`);
    else pass('colecciones', expected.join(', '));

    const views = collections.filter((item) => item.type === 'view').map((item) => item.name);
    if (views.length >= 5) pass('vistas MongoDB', `${views.length}: ${views.join(', ')}`);
    else warn('vistas MongoDB', `${views.length} vistas; se esperaban 5 (mongodb/05_views.js)`);

    for (const name of expected) {
      if (!names.includes(name)) continue;
      const count = await db.collection(name).estimatedDocumentCount();
      pass(`documentos ${name}`, String(count));
    }

    const indexes = await db.collection('col_users_adress').indexes();
    if (indexes.some((index) => index.key && index.key.user_id)) pass('indices col_users_adress', 'user_id indexado');
    else warn('indices col_users_adress', 'sin indice por user_id (mongodb/04_indexes.js)');

    const enabled = await admin.command({ listDatabases: 1, nameOnly: true });
    const databases = enabled.databases.map((item) => item.name);
    pass('bases visibles', databases.join(', '));
  } catch (error) {
    fail('conexion MongoDB', error.message);
  } finally {
    await client.close().catch(() => {});
  }
}

async function main() {
  console.log('Verificacion de conexiones para API hibrida');
  console.log(`archivo de entorno: ${envPath}`);
  console.log(`entorno: ${env.nodeEnv}`);

  await checkPostgres();
  await checkMongo();

  const failures = results.filter((item) => item.status === 'FAIL');
  const warnings = results.filter((item) => item.status === 'WARN');
  console.log('\n-- Resumen --');
  console.log(`OK: ${results.filter((item) => item.status === 'OK').length}  WARN: ${warnings.length}  FAIL: ${failures.length}`);
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error('Error inesperado:', error.message);
  process.exitCode = 1;
});
