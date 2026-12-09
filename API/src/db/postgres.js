'use strict';

const { Pool, types } = require('pg');
const env = require('../config/env');

// numeric -> Number (importes y coordenadas). Se conserva precision razonable.
types.setTypeParser(1700, (value) => (value === null ? null : Number.parseFloat(value)));
// int8 -> Number cuando es seguro (ids grandes). Evita strings inesperados.
types.setTypeParser(20, (value) => {
  if (value === null) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : value;
});

const config = env.postgres.connectionString
  ? { connectionString: env.postgres.connectionString }
  : {
      host: env.postgres.host,
      port: env.postgres.port,
      database: env.postgres.database,
      user: env.postgres.user,
      password: env.postgres.password
    };

const pool = new Pool({
  ...config,
  ssl: env.postgres.ssl ? { rejectUnauthorized: false } : false,
  max: Number(process.env.PG_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS || 8000),
  application_name: 'ecommerce-hybrid-api'
});

pool.on('connect', (client) => {
  const schema = String(env.postgres.schema).replace(/[^a-zA-Z0-9_]/g, '');
  // `app.source=api` permite que los triggers de auditoria ignoren las
  // escrituras de la API (que ya registran su propio evento) y solo auditen
  // cambios externos, por ejemplo desde psql.
  client
    .query(`SET search_path TO "${schema}", public; SET app.source = 'api'`)
    .catch(() => {});
});

pool.on('error', (err) => {
  console.error('[postgres] error en conexion inactiva:', err.message);
});

async function query(text, params = []) {
  return pool.query(text, params);
}

/**
 * Ejecuta varias sentencias en una transaccion y propaga el contexto de
 * auditoria (request_id / actor) para que los triggers de tb_logs no
 * dupliquen eventos generados por la API.
 */
async function withTransaction(fn) {
  const client = await pool.connect();
  const { getRequestId, getActor } = require('./../lib/asyncContext');
  const actor = getActor() || {};
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.request_id', $1, true),
              set_config('app.actor_id', $2, true),
              set_config('app.actor_role', $3, true)`,
      [String(getRequestId() || ''), String(actor.id || ''), String(actor.role || '')]
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      /* ignore */
    }
    throw error;
  } finally {
    client.release();
  }
}

async function healthCheck() {
  const started = Date.now();
  try {
    await pool.query('SELECT 1');
    return { status: 'up', latency_ms: Date.now() - started };
  } catch (error) {
    return { status: 'down', error: error.message, latency_ms: Date.now() - started };
  }
}

async function close() {
  await pool.end();
}

module.exports = { pool, query, withTransaction, healthCheck, close };
