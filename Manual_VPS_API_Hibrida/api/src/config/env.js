'use strict';

const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: process.env.ENV_FILE || path.join(__dirname, '..', '..', '.env') });

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';

const jwtSecret = process.env.JWT_SECRET || '';
if (!jwtSecret && isProduction) {
  throw new Error('JWT_SECRET es obligatorio en produccion. Definelo en el archivo .env del VPS.');
}
if (isProduction && /(dev-only|cambia-este|REEMPLAZAR|changeme)/i.test(jwtSecret)) {
  throw new Error('JWT_SECRET sigue siendo un valor de ejemplo. Genera uno aleatorio de 32+ caracteres.');
}
if (isProduction && jwtSecret.length < 32) {
  throw new Error('JWT_SECRET debe tener al menos 32 caracteres en produccion.');
}

const env = {
  nodeEnv: NODE_ENV,
  isProduction,
  apiPrefix: process.env.API_PREFIX || '/api/v1',
  port: int(process.env.PORT, 4000),
  // TODO(VPS): PUBLIC_URL debe ser la URL HTTPS publicada por el proxy inverso.
  // Se usa en OpenAPI/Swagger para indicar la base remota correcta.
  publicUrl: process.env.PUBLIC_URL || '',

  postgres: {
    connectionString: process.env.DATABASE_URL || '',
    host: process.env.POSTGRES_HOST || 'postgres_db',
    port: int(process.env.POSTGRES_PORT, 5432),
    database: process.env.POSTGRES_DB || 'ecommerce_sql',
    user: process.env.POSTGRES_USER || 'ecommerce_api',
    password: process.env.POSTGRES_PASSWORD || '',
    // El stack del VPS usa el esquema `ecommerce`; `public` solo como respaldo
    // explicito. Si el equipo usa otro, define POSTGRES_SCHEMA en .env.
    schema: process.env.POSTGRES_SCHEMA || 'ecommerce',
    ssl: bool(process.env.POSTGRES_SSL, false)
  },

  mongo: {
    uri: process.env.MONGO_URI || 'mongodb://mongodb:27017',
    database: process.env.MONGO_DB_NAME || 'ecommerce_nosql',
    serverSelectionTimeoutMS: int(process.env.MONGO_TIMEOUT_MS, 5000)
  },

  auth: {
    jwtSecret: jwtSecret || 'dev-only-secret-change-me-please-32-chars-minimum',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '2h',
    jwtIssuer: process.env.JWT_ISSUER || 'ecommerce-hybrid-api',
    bcryptRounds: int(process.env.BCRYPT_ROUNDS, 12),
    allowLegacyPasswords: bool(process.env.ALLOW_LEGACY_PASSWORDS, false),
    maxLoginAttemptsPerMinute: int(process.env.LOGIN_RATE_LIMIT, 20)
  },

  http: {
    corsOrigin: process.env.CORS_ORIGIN || '*',
    trustProxy: bool(process.env.TRUST_PROXY, true),
    bodyLimit: process.env.BODY_LIMIT || '1mb',
    requestTimeoutMs: int(process.env.REQUEST_TIMEOUT_MS, 30000)
  },

  pagination: {
    defaultLimit: int(process.env.DEFAULT_PAGE_LIMIT, 20),
    maxLimit: int(process.env.MAX_PAGE_LIMIT, 100)
  },

  audit: {
    enabled: bool(process.env.AUDIT_ENABLED, true),
    logReads: bool(process.env.AUDIT_LOG_READS, true)
  },

  swagger: {
    enabled: bool(process.env.SWAGGER_ENABLED, true)
  }
};

module.exports = env;
