'use strict';

const env = require('../config/env');
const pg = require('./postgres');
const audit = require('../lib/audit');
const { getTable } = require('./tables');
const { badRequest, notFound } = require('../lib/httpError');

function q(identifier) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw badRequest(`Identificador invalido: ${identifier}`);
  }
  return `"${identifier}"`;
}

function normalizeValue(value) {
  if (value === 'null') return null;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

function pickWritable(meta, data) {
  const out = {};
  for (const [key, value] of Object.entries(data || {})) {
    if (!meta.columnSet.has(key)) continue;
    if (!meta.writable.includes(key)) continue;
    if (value === undefined) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Construye WHERE con filtros exactos y rangos (campo_from / campo_to).
 * Solo columnas declaradas en filterable (previene inyeccion de identificadores).
 */
function buildWhere(meta, filters = {}, { q: search, includeInactive = false } = {}) {
  const clauses = [];
  const params = [];

  for (const [rawKey, rawValue] of Object.entries(filters || {})) {
    let key = rawKey;
    let operator = '=';
    if (rawKey.endsWith('_from')) {
      key = rawKey.slice(0, -5);
      operator = '>=';
    } else if (rawKey.endsWith('_to')) {
      key = rawKey.slice(0, -3);
      operator = '<=';
    }
    if (!meta.filterable.includes(key)) continue;
    const value = normalizeValue(rawValue);
    if (value === undefined || value === '') continue;

    if (Array.isArray(value)) {
      if (!value.length) continue;
      params.push(value.map(normalizeValue));
      clauses.push(`${q(key)} = ANY($${params.length})`);
      continue;
    }
    if (value === null) {
      clauses.push(`${q(key)} IS NULL`);
      continue;
    }
    params.push(value);
    clauses.push(`${q(key)} ${operator} $${params.length}`);
  }

  if (search && meta.searchable.length) {
    const like = `%${String(search).replace(/[%_]/g, '\\$&')}%`;
    const parts = meta.searchable.map((column) => `${q(column)}::text ILIKE $${params.length + 1}`);
    params.push(like);
    clauses.push(`(${parts.join(' OR ')})`);
  }

  if (meta.softDelete && !includeInactive && filters && filters[meta.softDelete] === undefined) {
    clauses.push(`${q(meta.softDelete)} = true`);
  }

  return {
    where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  };
}

function pagination({ page = 1, limit = env.pagination.defaultLimit } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || env.pagination.defaultLimit, 1), env.pagination.maxLimit);
  const safePage = Math.max(Number(page) || 1, 1);
  return { page: safePage, limit: safeLimit, offset: (safePage - 1) * safeLimit };
}

function orderBy(meta, order, direction) {
  const column = order && meta.columnSet.has(order) ? order : meta.defaultOrder[0];
  const dir = String(direction || meta.defaultOrder[1] || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  return `${q(column)} ${dir}`;
}

function metaFor(tableName) {
  return getTable(tableName);
}

async function list(tableName, options = {}) {
  const meta = metaFor(tableName);
  const { filters = {}, q: search, order, direction, includeInactive = false, resource } = options;
  const pageInfo = pagination(options);
  const built = buildWhere(meta, filters, { q: search, includeInactive });
  const orderClause = orderBy(meta, order, direction);

  const sql = `SELECT * FROM ${q(meta.table)} ${built.where} ORDER BY ${orderClause} LIMIT $${built.params.length + 1} OFFSET $${built.params.length + 2}`;
  const countSql = `SELECT COUNT(*)::int AS total FROM ${q(meta.table)} ${built.where}`;

  const [rowsResult, countResult] = await Promise.all([
    pg.query(sql, [...built.params, pageInfo.limit, pageInfo.offset]),
    pg.query(countSql, built.params)
  ]);

  const total = countResult.rows[0] ? countResult.rows[0].total : 0;

  if (env.audit.logReads && meta.audit) {
    await audit.sqlEvent({
      table: meta.table,
      operation: 'Read',
      description: `Consulta de ${meta.label.toLowerCase()} (${rowsResult.rowCount} registros, pagina ${pageInfo.page})`,
      source: resource || 'api'
    });
  }

  return {
    data: rowsResult.rows,
    meta: {
      page: pageInfo.page,
      limit: pageInfo.limit,
      total,
      pages: Math.ceil(total / pageInfo.limit) || 0
    }
  };
}

async function find(tableName, id, { resource } = {}) {
  const meta = metaFor(tableName);
  if (meta.pk.length !== 1) throw badRequest('Esta entidad requiere llave compuesta');
  const sql = `SELECT * FROM ${q(meta.table)} WHERE ${q(meta.pk[0])} = $1 LIMIT 1`;
  const result = await pg.query(sql, [id]);
  const row = result.rows[0] || null;

  if (row && env.audit.logReads && meta.audit) {
    await audit.sqlEvent({
      table: meta.table,
      operation: 'Read',
      recordId: row[meta.pk[0]],
      description: `Consulta de ${meta.label.toLowerCase()} #${row[meta.pk[0]]}`,
      source: resource || 'api'
    });
  }
  return row;
}

async function create(tableName, data, { client = null, resource } = {}) {
  const meta = metaFor(tableName);
  const payload = pickWritable(meta, data);
  if (!Object.keys(payload).length) throw badRequest('No se enviaron campos permitidos para crear el registro');
  // last_update no es un campo editable por el cliente, pero varias tablas lo
  // declaran NOT NULL sin default: se rellena aqui como en update().
  if (meta.columnSet.has('last_update')) payload.last_update = new Date();

  const columns = Object.keys(payload);
  const sql = `INSERT INTO ${q(meta.table)} (${columns.map(q).join(', ')})
    VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})
    RETURNING *`;
  const runner = client || pg;
  const result = await runner.query(sql, columns.map((c) => payload[c]));
  const row = result.rows[0];

  if (meta.audit) {
    await audit.sqlEvent({
      table: meta.table,
      operation: 'Create',
      recordId: row[meta.pk[0]],
      description: `Alta de ${meta.label.toLowerCase()} #${row[meta.pk[0]]}`,
      after: row,
      client,
      source: resource || 'api'
    });
  }
  return row;
}

async function update(tableName, id, data, { client = null, resource } = {}) {
  const meta = metaFor(tableName);
  if (meta.pk.length !== 1) throw badRequest('Esta entidad requiere llave compuesta');
  const payload = pickWritable(meta, data);
  if (meta.columnSet.has('last_update')) payload.last_update = new Date();
  if (!Object.keys(payload).length) throw badRequest('No se enviaron campos permitidos para actualizar');

  const before = await find(tableName, id);
  if (!before) throw notFound(`${meta.label} no encontrado`);

  const columns = Object.keys(payload);
  const sql = `UPDATE ${q(meta.table)} SET ${columns.map((c, i) => `${q(c)} = $${i + 1}`).join(', ')}
    WHERE ${q(meta.pk[0])} = $${columns.length + 1}
    RETURNING *`;
  const runner = client || pg;
  const result = await runner.query(sql, [...columns.map((c) => payload[c]), id]);
  const row = result.rows[0];

  if (meta.audit) {
    await audit.sqlEvent({
      table: meta.table,
      operation: 'Update',
      recordId: id,
      description: `Actualizacion de ${meta.label.toLowerCase()} #${id}`,
      before,
      after: row,
      client,
      source: resource || 'api'
    });
  }
  return { before, after: row };
}

async function remove(tableName, id, { client = null, resource } = {}) {
  const meta = metaFor(tableName);
  if (meta.pk.length !== 1) throw badRequest('Esta entidad requiere llave compuesta');
  const before = await find(tableName, id);
  if (!before) throw notFound(`${meta.label} no encontrado`);
  const runner = client || pg;

  let row;
  if (meta.softDelete) {
    const extra = meta.columnSet.has('last_update') ? `, ${q('last_update')} = CURRENT_TIMESTAMP` : '';
    const result = await runner.query(
      `UPDATE ${q(meta.table)} SET ${q(meta.softDelete)} = false${extra} WHERE ${q(meta.pk[0])} = $1 RETURNING *`,
      [id]
    );
    row = result.rows[0];
  } else {
    const result = await runner.query(`DELETE FROM ${q(meta.table)} WHERE ${q(meta.pk[0])} = $1 RETURNING *`, [id]);
    row = result.rows[0];
  }

  if (meta.audit) {
    await audit.sqlEvent({
      table: meta.table,
      operation: 'Delete',
      recordId: id,
      description: `${meta.softDelete ? 'Baja logica' : 'Eliminacion'} de ${meta.label.toLowerCase()} #${id}`,
      before,
      after: row,
      client,
      source: resource || 'api'
    });
  }
  return row;
}

async function exists(tableName, where) {
  const meta = metaFor(tableName);
  const clauses = [];
  const params = [];
  for (const [key, value] of Object.entries(where)) {
    if (!meta.columnSet.has(key)) continue;
    params.push(value);
    clauses.push(`${q(key)} = $${params.length}`);
  }
  if (!clauses.length) return false;
  const result = await pg.query(`SELECT 1 FROM ${q(meta.table)} WHERE ${clauses.join(' AND ')} LIMIT 1`, params);
  return result.rowCount > 0;
}

async function count(tableName, filters = {}, { client = null } = {}) {
  const meta = metaFor(tableName);
  const built = buildWhere(meta, filters, { includeInactive: true });
  const runner = client || pg;
  const result = await runner.query(`SELECT COUNT(*)::int AS total FROM ${q(meta.table)} ${built.where}`, built.params);
  return result.rows[0].total;
}

/** Convierte un objeto llave en WHERE seguro usando solo columnas reales. */
function keyClause(meta, where) {
  const clauses = [];
  const params = [];
  for (const [key, value] of Object.entries(where || {})) {
    if (!meta.columnSet.has(key)) continue;
    params.push(value);
    clauses.push(`${q(key)} = $${params.length}`);
  }
  if (!clauses.length) throw badRequest('La llave del recurso no es valida');
  return { where: clauses.join(' AND '), params };
}

/** Busca por llave simple o compuesta. */
async function findWhere(tableName, where, { client = null, resource } = {}) {
  const meta = metaFor(tableName);
  const built = keyClause(meta, where);
  const runner = client || pg;
  const result = await runner.query(`SELECT * FROM ${q(meta.table)} WHERE ${built.where} LIMIT 1`, built.params);
  const row = result.rows[0] || null;
  if (row && env.audit.logReads && meta.audit) {
    await audit.sqlEvent({
      table: meta.table,
      operation: 'Read',
      recordId: row[meta.pk[0]],
      description: `Consulta de ${meta.label.toLowerCase()} (${meta.pk.map((k) => `${k}=${where[k]}`).join(', ')})`,
      source: resource || 'api'
    });
  }
  return row;
}

/** Actualiza por llave simple o compuesta. */
async function updateWhere(tableName, where, data, { client = null, resource } = {}) {
  const meta = metaFor(tableName);
  const built = keyClause(meta, where);
  const payload = pickWritable(meta, data);
  if (meta.columnSet.has('last_update')) payload.last_update = new Date();
  if (!Object.keys(payload).length) throw badRequest('No se enviaron campos permitidos para actualizar');

  const before = await findWhere(tableName, where, { client });
  if (!before) throw notFound(`${meta.label} no encontrado`);

  const columns = Object.keys(payload);
  const sql = `UPDATE ${q(meta.table)} SET ${columns.map((c, i) => `${q(c)} = $${i + 1}`).join(', ')}
    WHERE ${built.where} RETURNING *`;
  const runner = client || pg;
  const result = await runner.query(sql, [...columns.map((c) => payload[c]), ...built.params]);
  const row = result.rows[0];

  if (meta.audit) {
    await audit.sqlEvent({
      table: meta.table,
      operation: 'Update',
      recordId: row ? row[meta.pk[0]] : null,
      description: `Actualizacion de ${meta.label.toLowerCase()}`,
      before,
      after: row,
      client,
      source: resource || 'api'
    });
  }
  return { before, after: row };
}

/** Elimina (o da de baja logica) por llave simple o compuesta. */
async function removeWhere(tableName, where, { client = null, resource } = {}) {
  const meta = metaFor(tableName);
  const built = keyClause(meta, where);
  const before = await findWhere(tableName, where, { client });
  if (!before) throw notFound(`${meta.label} no encontrado`);
  const runner = client || pg;

  let row;
  if (meta.softDelete) {
    const extra = meta.columnSet.has('last_update') ? `, ${q('last_update')} = CURRENT_TIMESTAMP` : '';
    const result = await runner.query(
      `UPDATE ${q(meta.table)} SET ${q(meta.softDelete)} = false${extra} WHERE ${built.where} RETURNING *`,
      built.params
    );
    row = result.rows[0];
  } else {
    const result = await runner.query(`DELETE FROM ${q(meta.table)} WHERE ${built.where} RETURNING *`, built.params);
    row = result.rows[0];
  }

  if (meta.audit) {
    await audit.sqlEvent({
      table: meta.table,
      operation: 'Delete',
      recordId: row ? row[meta.pk[0]] : null,
      description: `${meta.softDelete ? 'Baja logica' : 'Eliminacion'} de ${meta.label.toLowerCase()}`,
      before,
      after: row,
      client,
      source: resource || 'api'
    });
  }
  return row;
}

module.exports = {
  q,
  list,
  find,
  create,
  update,
  remove,
  exists,
  count,
  pickWritable,
  pagination,
  findWhere,
  updateWhere,
  removeWhere
};
