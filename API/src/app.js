'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const swaggerUi = require('swagger-ui-express');

const env = require('./config/env');
const { requestContext, requestTimeout } = require('./middleware/requestContext');
const { authenticate } = require('./middleware/auth');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const routes = require('./routes');
const health = require('./routes/health');
const openapi = require('./docs/openapi');

function corsOptions() {
  const origin = env.http.corsOrigin;
  if (!origin || origin === '*') return { origin: true, credentials: false };
  return {
    origin: origin.split(',').map((value) => value.trim()).filter(Boolean),
    credentials: false
  };
}

function buildApp() {
  const app = express();

  app.disable('x-powered-by');
  if (env.http.trustProxy) app.set('trust proxy', 1);

  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
  app.use(cors(corsOptions()));
  app.use(express.json({ limit: env.http.bodyLimit }));
  app.use(express.urlencoded({ extended: false, limit: env.http.bodyLimit }));

  app.use(requestContext);
  app.use(requestTimeout(env.http.requestTimeoutMs));

  // /health se mantiene fuera del prefijo y no requiere autenticacion.
  app.use('/health', health);

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: Number(process.env.API_RATE_LIMIT || 300),
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path.startsWith('/health')
  });
  app.use(env.apiPrefix, apiLimiter);

  const loginLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: env.auth.maxLoginAttemptsPerMinute,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Demasiados intentos de autenticacion. Espera un minuto.'
      }
    }
  });
  app.use(`${env.apiPrefix}/auth/login`, loginLimiter);

  app.use(authenticate);

  if (env.swagger.enabled) {
    app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, {
      customSiteTitle: 'E-Commerce Hybrid API',
      swaggerOptions: { persistAuthorization: true, displayRequestDuration: true }
    }));
    app.get('/openapi.json', (req, res) => res.json(openapi));
  }

  app.get('/', (req, res) => {
    res.json({
      data: {
        name: 'E-Commerce Hybrid API',
        version: 'v1',
        documentation: env.swagger.enabled ? '/docs' : null,
        openapi: env.swagger.enabled ? '/openapi.json' : null,
        health: '/health',
        api: env.apiPrefix
      }
    });
  });

  app.use(env.apiPrefix, routes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = buildApp;
