'use strict';

const crypto = require('crypto');
const { runWithContext, getContext } = require('../lib/asyncContext');
const audit = require('../lib/audit');

const SKIP_AUDIT = [/^\/health/, /^\/docs/, /^\/openapi\.json/, /^\/favicon\.ico/, /^\/$/];

function sanitizeRequestId(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9_.:-]{8,100}$/.test(trimmed)) return null;
  return trimmed;
}

function requestContext(req, res, next) {
  const requestId = sanitizeRequestId(req.header('x-request-id')) || `req-${crypto.randomUUID()}`;
  const context = {
    requestId,
    ip: req.ip,
    method: req.method,
    endpoint: req.originalUrl.split('?')[0],
    startedAt: Date.now(),
    actor: null,
    userAgent: req.header('user-agent') || null
  };

  res.setHeader('X-Request-Id', requestId);
  req.requestId = requestId;

  runWithContext(context, () => {
    res.on('finish', () => {
      const ctx = getContext();
      if (!ctx) return;
      const path = ctx.endpoint || '';
      if (SKIP_AUDIT.some((pattern) => pattern.test(path))) return;
      const status = res.statusCode;
      const outcome = status < 400 ? 'SUCCESS' : status === 401 || status === 403 ? 'DENIED' : 'ERROR';
      const duration = Date.now() - ctx.startedAt;
      ctx.durationMs = duration;
      Promise.resolve()
        .then(() =>
          audit.requestEvent({
            statusCode: status,
            outcome,
            durationMs: duration,
            description: `${ctx.method} ${path} -> HTTP ${status} (${duration} ms)`
          })
        )
        .catch(() => {});
    });
    next();
  });
}

function requestTimeout(ms) {
  return (req, res, next) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        res.status(503).json({
          error: {
            code: 'REQUEST_TIMEOUT',
            message: 'La solicitud excedio el tiempo maximo de procesamiento',
            request_id: req.requestId
          }
        });
      }
    }, ms);
    timer.unref?.();
    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  };
}

module.exports = { requestContext, requestTimeout, sanitizeRequestId };
