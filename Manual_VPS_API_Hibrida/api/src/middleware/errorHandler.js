'use strict';

const env = require('../config/env');
const audit = require('../lib/audit');
const { HttpError } = require('../lib/httpError');

function mapDatabaseError(error) {
  if (!error || !error.code) return null;
  switch (error.code) {
    case '23505': {
      const detail = String(error.detail || '');
      const match = detail.match(/Key \((.+?)\)=/);
      return {
        status: 409,
        code: 'DUPLICATE_KEY',
        message: 'Ya existe un registro con ese valor unico',
        details: match ? { field: match[1] } : undefined
      };
    }
    case '23503':
      return {
        status: 409,
        code: 'FOREIGN_KEY_VIOLATION',
        message: 'La operacion viola una referencia entre tablas',
        details: { detail: error.detail }
      };
    case '23514':
      return {
        status: 422,
        code: 'CHECK_VIOLATION',
        message: 'Un valor no cumple las restricciones del modelo',
        details: { constraint: error.constraint }
      };
    case '23502':
      return {
        status: 422,
        code: 'NOT_NULL_VIOLATION',
        message: 'Falta un campo obligatorio',
        details: { column: error.column }
      };
    case '22P02':
      return { status: 400, code: 'INVALID_INPUT', message: 'Formato de dato invalido en la solicitud' };
    case '42703':
      return {
        status: 500,
        code: 'SCHEMA_MISMATCH',
        message: 'El esquema de la base no coincide con el esperado por la API. Aplica las migraciones de /sql.'
      };
    case '42P01':
      return {
        status: 503,
        code: 'TABLE_NOT_FOUND',
        message: 'No se encontro una tabla requerida. Verifica el esquema y search_path de PostgreSQL.'
      };
    case 'ECONNREFUSED':
    case 'ETIMEDOUT':
      return { status: 503, code: 'DATABASE_UNAVAILABLE', message: 'La base de datos no esta disponible' };
    default:
      return null;
  }
}

function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'ENDPOINT_NOT_FOUND',
      message: `No existe el endpoint ${req.method} ${req.originalUrl.split('?')[0]}`,
      request_id: req.requestId
    }
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(error, req, res, next) {
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Error interno del servidor';
  let details;

  if (error instanceof HttpError) {
    status = error.status;
    code = error.code;
    message = error.message;
    details = error.details;
  } else if (error && error.name === 'ZodError') {
    status = 422;
    code = 'VALIDATION_ERROR';
    message = 'Datos invalidos';
    details = (error.issues || []).map((issue) => ({
      field: issue.path.join('.') || '(cuerpo)',
      message: issue.message
    }));
  } else {
    const mapped = mapDatabaseError(error);
    if (mapped) {
      status = mapped.status;
      code = mapped.code;
      message = mapped.message;
      details = mapped.details;
    } else if (error && error.code === 11000) {
      status = 409;
      code = 'DUPLICATE_DOCUMENT';
      message = 'Ya existe un documento con esa llave';
    } else if (error && String(error.name).startsWith('Mongo')) {
      status = 503;
      code = 'NOSQL_UNAVAILABLE';
      message = 'MongoDB no esta disponible o rechazo la operacion';
    }
  }

  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl} ->`, error);
    if (env.isProduction) details = undefined;
    else if (!details && error) details = { message: error.message };
    audit.errorEvent(error, { statusCode: status }).catch(() => {});
  } else if (env.nodeEnv !== 'test' && status !== 401 && status !== 403 && status !== 422) {
    console.warn(`[warn] ${req.method} ${req.originalUrl} -> ${status} ${code}: ${message}`);
  }

  if (res.headersSent) return;
  res.status(status).json({
    error: {
      code,
      message,
      ...(details ? { details } : {}),
      request_id: req.requestId
    }
  });
}

module.exports = { errorHandler, notFoundHandler };
