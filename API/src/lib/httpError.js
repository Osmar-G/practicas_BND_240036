'use strict';

class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = status < 500;
  }
}

const badRequest = (message = 'Solicitud invalida', details) =>
  new HttpError(400, 'BAD_REQUEST', message, details);
const unauthorized = (message = 'Autenticacion requerida', details) =>
  new HttpError(401, 'UNAUTHORIZED', message, details);
const forbidden = (message = 'No tienes permisos para esta operacion', details) =>
  new HttpError(403, 'FORBIDDEN', message, details);
const notFound = (message = 'Recurso no encontrado', details) =>
  new HttpError(404, 'NOT_FOUND', message, details);
const conflict = (message = 'Conflicto con el estado actual del recurso', details) =>
  new HttpError(409, 'CONFLICT', message, details);
const unprocessable = (message = 'Datos invalidos', details) =>
  new HttpError(422, 'VALIDATION_ERROR', message, details);
const unavailable = (message = 'Dependencia no disponible', details) =>
  new HttpError(503, 'DEPENDENCY_UNAVAILABLE', message, details);

module.exports = {
  HttpError,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  unprocessable,
  unavailable
};
