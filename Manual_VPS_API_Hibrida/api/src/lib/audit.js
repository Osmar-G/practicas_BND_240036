'use strict';

const crypto = require('crypto');
const env = require('../config/env');
const pg = require('../db/postgres');
const { getContext } = require('./asyncContext');

const REDACTED = '[REDACTED]';
const SENSITIVE_KEYS = /^(password|password_hash|passwd|token|authorization|secret|jwt|cvv|card_number)$/i;

function redact(value, depth = 0) {
  if (value === null || value === undefined || depth > 4) return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  if (typeof value === 'object') {
    if (value instanceof Date) return value.toISOString();
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      out[key] = SENSITIVE_KEYS.test(key) ? REDACTED : redact(val, depth + 1);
    }
    return out;
  }
  return value;
}

function actorInfo() {
  const ctx = getContext() || {};
  const actor = ctx.actor || null;
  return {
    requestId: ctx.requestId || null,
    actorId: actor ? actor.id : null,
    actorRole: actor ? actor.role : 'not_registered',
    ip: ctx.ip || null,
    method: ctx.method || null,
    endpoint: ctx.endpoint || null
  };
}

async function insertSqlLog(row, client) {
  const columns = [
    'table_name',
    'table_operation',
    'db_user',
    'record_id',
    'operation_date',
    'table_description',
    'operation_status',
    'request_id',
    'actor_id',
    'actor_role',
    'endpoint',
    'method',
    'outcome',
    'http_status',
    'duration_ms',
    'source',
    'ip',
    'before_data',
    'after_data'
  ];
  const values = [
    row.table_name,
    row.table_operation,
    row.db_user,
    row.record_id,
    new Date(),
    row.table_description,
    row.operation_status,
    row.request_id,
    row.actor_id,
    row.actor_role,
    row.endpoint,
    row.method,
    row.outcome,
    row.http_status,
    row.duration_ms,
    row.source,
    row.ip,
    row.before_data ? JSON.stringify(row.before_data) : null,
    row.after_data ? JSON.stringify(row.after_data) : null
  ];
  const placeholders = columns.map((_, i) => `$${i + 1}`).join(', ');
  const sql = `INSERT INTO "tb_logs" (${columns.map((c) => `"${c}"`).join(', ')}) VALUES (${placeholders})`;
  try {
    if (client) await client.query(sql, values);
    else await pg.query(sql, values);
  } catch (error) {
    if (error.code !== '42703') throw error;
    // Compatibilidad con el esquema original (sin columnas de correlacion).
    const legacySql = `INSERT INTO "tb_logs"
      ("table_name", "table_operation", "db_user", "record_id", "operation_date", "table_description", "operation_status")
      VALUES ($1, $2, $3, $4, $5, $6, $7)`;
    const legacyValues = values.slice(0, 7);
    if (client) await client.query(legacySql, legacyValues);
    else await pg.query(legacySql, legacyValues);
  }
}

async function sqlEvent({
  table,
  operation,
  recordId = null,
  description,
  outcome = 'SUCCESS',
  success = true,
  before = null,
  after = null,
  client = null,
  source = 'api',
  httpStatus = null
}) {
  if (!env.audit.enabled) return;
  try {
    const info = actorInfo();
    await insertSqlLog(
      {
        table_name: table,
        table_operation: operation,
        db_user: info.actorId ? String(info.actorId) : 'anonymous',
        record_id: recordId,
        table_description: String(description || '').slice(0, 4000),
        operation_status: success,
        request_id: info.requestId,
        actor_id: info.actorId,
        actor_role: info.actorRole,
        endpoint: info.endpoint,
        method: info.method,
        outcome,
        http_status: httpStatus,
        duration_ms: null,
        source,
        ip: info.ip,
        before_data: before ? redact(before) : null,
        after_data: after ? redact(after) : null
      },
      client
    );
  } catch (error) {
    console.error('[audit][sql] no se pudo registrar el evento:', error.message);
  }
}

async function nosqlEvent({
  collection,
  operation,
  recordId = null,
  description,
  outcome = 'SUCCESS',
  success = true,
  before = null,
  after = null,
  source = 'api',
  engine = 'mongodb',
  httpStatus = null,
  jobId = null,
  durationMs = null
}) {
  if (!env.audit.enabled) return;
  let mongo;
  try {
    mongo = require('../db/mongo');
    const db = await mongo.getDb();
    if (!db) return;
    const info = actorInfo();
    const doc = {
      event_id: `evt-${crypto.randomUUID()}`,
      request_id: info.requestId,
      job_id: jobId,
      actor_id: info.actorId,
      actor_role: info.actorRole,
      occurred_at: new Date(),
      ip: info.ip,
      engine,
      resource: collection,
      collection,
      record_id: recordId ? String(recordId) : null,
      operation,
      method: info.method,
      endpoint: info.endpoint,
      outcome,
      http_status: httpStatus,
      description: String(description || '').slice(0, 2000),
      source,
      duration_ms: durationMs,
      before: before ? redact(before) : null,
      after: after ? redact(after) : null,
      status: success ? 'SUCCESS' : 'ERROR'
    };
    await db.collection('col_logs').insertOne(doc);
  } catch (error) {
    console.error('[audit][nosql] no se pudo registrar el evento:', error.message);
  }
}

async function requestEvent({ statusCode = null, description, outcome, durationMs = null }) {
  const ctx = getContext() || {};
  if (!ctx.requestId) return;
  await nosqlEvent({
    collection: 'api',
    operation: ctx.method === 'GET' ? 'Read' : ctx.method === 'DELETE' ? 'Delete' : ctx.method === 'POST' ? 'Create' : 'Update',
    description: description || `${ctx.method} ${ctx.endpoint}`,
    outcome,
    success: outcome === 'SUCCESS',
    engine: 'api',
    source: 'api',
    httpStatus: statusCode,
    durationMs
  });
}

async function errorEvent(error, { statusCode = 500, description } = {}) {
  const ctx = getContext() || {};
  await nosqlEvent({
    collection: 'api',
    operation: 'Error',
    description: description || `${ctx.method || ''} ${ctx.endpoint || ''}: ${error.message}`.trim(),
    outcome: 'ERROR',
    success: false,
    engine: 'api',
    source: 'api',
    httpStatus: statusCode
  });
}

module.exports = { sqlEvent, nosqlEvent, requestEvent, errorEvent, redact };
