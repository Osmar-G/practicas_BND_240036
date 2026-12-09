'use strict';

const env = require('./config/env');
const buildApp = require('./app');
const pg = require('./db/postgres');
const mongo = require('./db/mongo');

const app = buildApp();

const server = app.listen(env.port, () => {
  console.log(`[api] escuchando en http://localhost:${env.port}${env.apiPrefix}`);
  console.log(`[api] documentacion: http://localhost:${env.port}/docs`);
  console.log(`[api] salud: http://localhost:${env.port}/health`);
});

// Las conexiones se intentan en segundo plano: la API debe arrancar aunque
// PostgreSQL o MongoDB no esten disponibles (p. ej. durante el despliegue).
pg.healthCheck()
  .then((result) => console.log(`[postgres] ${result.status} (${result.latency_ms} ms)`))
  .catch(() => {});
mongo.connect().catch(() => {});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[api] recibido ${signal}; cerrando recursos...`);
  server.close(async () => {
    try {
      await pg.close();
    } catch (_) {
      /* ignore */
    }
    try {
      await mongo.close();
    } catch (_) {
      /* ignore */
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.error('[api] promesa rechazada sin manejar:', reason);
});
process.on('uncaughtException', (error) => {
  console.error('[api] excepcion no capturada:', error);
});

module.exports = server;
