'use strict';

const pg = require('../db/postgres');
const repo = require('../db/repo');
const mongo = require('../db/mongo');
const { forbidden, unavailable } = require('../lib/httpError');
const { isStaff } = require('../lib/access');

const LOG_ROLES = ['superadmin', 'admin', 'support'];

function assertLogAccess(actor) {
  if (!actor) throw forbidden('Se requiere autenticacion para consultar bitacoras');
  if (!LOG_ROLES.includes(actor.role)) {
    throw forbidden('Solo superadmin, admin o support pueden consultar las bitacoras');
  }
}

function mongoCollection() {
  return mongo
    .getDb()
    .then((db) => {
      if (!db) throw unavailable('MongoDB no esta disponible para consultar los logs NoSQL');
      return db.collection(mongo.COLLECTIONS.logs);
    });
}

function pageInfo(options = {}) {
  return repo.pagination(options);
}

async function listSqlLogs(options = {}, actor) {
  assertLogAccess(actor);
  const filters = {};
  for (const key of ['table_name', 'table_operation', 'db_user', 'record_id', 'actor_id', 'actor_role', 'outcome', 'http_status', 'request_id', 'endpoint', 'source']) {
    if (options[key] !== undefined && options[key] !== '') filters[key] = options[key];
  }
  if (options.from) filters.operation_date_from = options.from;
  if (options.to) filters.operation_date_to = options.to;

  return repo.list('tb_logs', {
    filters,
    q: options.q,
    page: options.page,
    limit: options.limit,
    order: options.order,
    direction: options.direction,
    includeInactive: true,
    resource: 'logs'
  });
}

function buildNosqlFilter(options = {}) {
  const filter = {};
  if (options.engine) filter.engine = options.engine;
  if (options.collection || options.resource) filter.collection = options.collection || options.resource;
  if (options.operation) filter.operation = options.operation;
  if (options.outcome) filter.outcome = options.outcome;
  if (options.actor_id) filter.actor_id = Number(options.actor_id);
  if (options.actor_role) filter.actor_role = options.actor_role;
  if (options.request_id) filter.request_id = options.request_id;
  if (options.source) filter.source = options.source;
  if (options.http_status) filter.http_status = Number(options.http_status);

  if (options.from || options.to) {
    filter.occurred_at = {};
    if (options.from) filter.occurred_at.$gte = new Date(options.from);
    if (options.to) filter.occurred_at.$lte = new Date(options.to);
  }
  if (options.q) {
    const escaped = String(options.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { description: { $regex: escaped, $options: 'i' } },
      { endpoint: { $regex: escaped, $options: 'i' } },
      { operation: { $regex: escaped, $options: 'i' } }
    ];
  }
  return filter;
}

async function listNosqlLogs(options = {}, actor) {
  assertLogAccess(actor);
  const col = await mongoCollection();
  const info = pageInfo(options);
  const filter = buildNosqlFilter(options);
  const sort = { occurred_at: -1, _id: -1 };
  const [docs, total] = await Promise.all([
    col.find(filter).sort(sort).skip(info.offset).limit(info.limit).toArray(),
    col.countDocuments(filter)
  ]);
  return {
    data: docs.map(mongo.serialize),
    meta: { page: info.page, limit: info.limit, total, pages: Math.ceil(total / info.limit) || 0 }
  };
}

async function listCombined(options = {}, actor) {
  assertLogAccess(actor);
  const [sql, nosql] = await Promise.allSettled([listSqlLogs(options, actor), listNosqlLogs(options, actor)]);
  const result = {
    sql: sql.status === 'fulfilled' ? sql.value : { data: [], meta: null, error: String(sql.reason && sql.reason.message) },
    nosql: nosql.status === 'fulfilled' ? nosql.value : { data: [], meta: null, error: String(nosql.reason && nosql.reason.message) }
  };
  result.partial = sql.status !== 'fulfilled' || nosql.status !== 'fulfilled';
  return result;
}

async function requestTrace(requestId, actor) {
  assertLogAccess(actor);
  const sql = await repo
    .list('tb_logs', {
      filters: { request_id: requestId },
      limit: 100,
      includeInactive: true,
      resource: 'logs'
    })
    .catch(() => ({ data: [], meta: null }));

  let nosql = { data: [], meta: null };
  try {
    const col = await mongoCollection();
    const docs = await col.find({ request_id: requestId }).sort({ occurred_at: 1 }).limit(200).toArray();
    nosql = { data: docs.map(mongo.serialize), total: docs.length };
  } catch (_) {
    /* La bitacora NoSQL es opcional para el trazado. */
  }

  return {
    request_id: requestId,
    sql: sql.data,
    nosql: nosql.data,
    engines: { sql: sql.meta ? 'ok' : 'unavailable', mongo: nosql.meta ? 'ok' : 'unavailable' }
  };
}

async function statistics(options = {}, actor) {
  assertLogAccess(actor);
  const params = [];
  const clauses = [];
  if (options.from) {
    params.push(new Date(options.from));
    clauses.push(`"operation_date" >= $${params.length}`);
  }
  if (options.to) {
    params.push(new Date(options.to));
    clauses.push(`"operation_date" <= $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const sqlStats = await pg
    .query(
      `SELECT "table_name", "table_operation", "outcome", COUNT(*)::int AS total
         FROM "tb_logs" ${where}
        GROUP BY "table_name", "table_operation", "outcome"
        ORDER BY total DESC
        LIMIT 100`,
      params
    )
    .catch(() => ({ rows: [] }));

  let nosqlStats = [];
  try {
    const col = await mongoCollection();
    const match = {};
    if (options.from || options.to) {
      match.occurred_at = {};
      if (options.from) match.occurred_at.$gte = new Date(options.from);
      if (options.to) match.occurred_at.$lte = new Date(options.to);
    }
    nosqlStats = await col
      .aggregate([
        { $match: match },
        {
          $group: {
            _id: { engine: '$engine', operation: '$operation', outcome: '$outcome' },
            total: { $sum: 1 }
          }
        },
        { $sort: { total: -1 } },
        { $limit: 100 }
      ])
      .toArray();
  } catch (_) {
    nosqlStats = [];
  }

  return {
    sql: sqlStats.rows,
    nosql: nosqlStats.map((row) => ({
      engine: row._id.engine,
      operation: row._id.operation,
      outcome: row._id.outcome,
      total: row.total
    })),
    generated_at: new Date().toISOString()
  };
}

module.exports = {
  LOG_ROLES,
  assertLogAccess,
  listSqlLogs,
  listNosqlLogs,
  listCombined,
  requestTrace,
  statistics
};
