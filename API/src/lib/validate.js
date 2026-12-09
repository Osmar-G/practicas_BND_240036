'use strict';

const { unprocessable } = require('./httpError');

/**
 * Valida `payload` con un esquema Zod y devuelve los datos normalizados.
 * Lanza 422 con el detalle de campos para no filtrar stack traces.
 */
function parse(schema, payload, message = 'Datos invalidos') {
  const result = schema.safeParse(payload);
  if (result.success) return result.data;
  const details = result.error.issues.map((issue) => ({
    field: issue.path.join('.') || '(cuerpo)',
    message: issue.message,
    code: issue.code
  }));
  throw unprocessable(message, details);
}

function idParam(value, name = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw unprocessable(`El parametro ${name} debe ser un entero positivo`);
  }
  return n;
}

function boolQuery(value) {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return value;
  if (['1', 'true', 'yes'].includes(String(value).toLowerCase())) return true;
  if (['0', 'false', 'no'].includes(String(value).toLowerCase())) return false;
  return undefined;
}

module.exports = { parse, idParam, boolQuery };
