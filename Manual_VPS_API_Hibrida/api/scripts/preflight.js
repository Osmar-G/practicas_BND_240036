'use strict';

/**
 * Preflight de configuracion para desplegar la API en el VPS.
 *
 * Revisa el archivo .env (o las variables del proceso, por ejemplo dentro del
 * contenedor) SIN abrir conexiones ni mostrar secretos. Sirve para detectar
 * errores de configuracion antes de construir/levantar el servicio.
 *
 * Uso:
 *   docker compose exec api npm run preflight
 *   cd api && ENV_FILE=../.env npm run preflight      (bash)
 *   cd api && $env:ENV_FILE='../.env'; npm.cmd run preflight   (PowerShell)
 *
 * Para comprobar ademas las conexiones reales usa `npm run check:connections`.
 */

const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

const envFile = process.env.ENV_FILE || '.env';
const envPath = path.isAbsolute(envFile) ? envFile : path.join(__dirname, '..', envFile);
const envFileExists = fs.existsSync(envPath);
if (envFileExists) {
  dotenv.config({ path: envPath });
} else {
  dotenv.config();
}

const results = [];

function record(status, name, detail) {
  results.push({ status, name, detail });
  const label = status.padEnd(4);
  console.log(`[${label}] ${name}${detail ? `: ${detail}` : ''}`);
}

const ok = (name, detail) => record('OK', name, detail);
const warn = (name, detail) => record('WARN', name, detail);
const fail = (name, detail) => record('FAIL', name, detail);

const PLACEHOLDER =
  /(REEMPLAZAR|CAMBIAR|cambia-este|cambia_esto|changeme|change-me|dev-only|tu-dominio|TU-DOMINIO|example\.com)/i;

function isSet(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function isPlaceholder(value) {
  return PLACEHOLDER.test(String(value || ''));
}

function isValidUrl(value) {
  try {
    // eslint-disable-next-line no-new
    new URL(value);
    return true;
  } catch (_) {
    return false;
  }
}

function isValidPort(value) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 && n < 65536;
}

/* ------------------------------ Aplicacion ------------------------------- */

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
if (['production', 'development', 'test'].includes(nodeEnv)) ok('NODE_ENV', nodeEnv);
else warn('NODE_ENV', `${nodeEnv} no es un valor habitual`);

const jwtSecret = process.env.JWT_SECRET || '';
if (!isSet(jwtSecret)) {
  fail('JWT_SECRET', 'obligatorio; define un secreto aleatorio de 32+ caracteres');
} else if (isPlaceholder(jwtSecret)) {
  fail('JWT_SECRET', 'sigue siendo el valor de ejemplo; genera uno nuevo');
} else if (jwtSecret.length < 32) {
  (isProduction ? fail : warn)('JWT_SECRET', `${jwtSecret.length} caracteres; minimo 32 en produccion`);
} else {
  ok('JWT_SECRET', `${jwtSecret.length} caracteres`);
}

const graphqlSecret = process.env.GRAPHQL_JWT_SECRET || '';
if (isSet(graphqlSecret) && isSet(jwtSecret)) {
  if (isPlaceholder(graphqlSecret)) warn('GRAPHQL_JWT_SECRET', 'sigue siendo el valor de ejemplo');
  else if (graphqlSecret !== jwtSecret) {
    warn('GRAPHQL_JWT_SECRET', 'no coincide con JWT_SECRET; GraphQL rechazara los tokens de la API');
  } else ok('GRAPHQL_JWT_SECRET', 'coincide con JWT_SECRET');
} else if (!isSet(graphqlSecret)) {
  warn('GRAPHQL_JWT_SECRET', 'sin definir; configura el mismo JWT_SECRET en graphql/.env');
}

const publicUrl = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
if (!isSet(publicUrl)) {
  warn('PUBLIC_URL', 'vacio; Swagger usara una URL relativa (no sirve para documentar la URL remota)');
} else if (!isValidUrl(publicUrl)) {
  fail('PUBLIC_URL', `no es una URL valida: ${publicUrl}`);
} else if (isProduction && !publicUrl.startsWith('https://')) {
  fail('PUBLIC_URL', 'en produccion debe empezar con https:// (proxy inverso + certificado)');
} else {
  ok('PUBLIC_URL', publicUrl);
}

const apiPrefix = process.env.API_PREFIX || '/api/v1';
if (!apiPrefix.startsWith('/')) fail('API_PREFIX', 'debe empezar con "/"');
else if (apiPrefix.endsWith('/')) fail('API_PREFIX', 'no debe terminar con "/"');
else ok('API_PREFIX', apiPrefix);

const corsOrigin = (process.env.CORS_ORIGIN || '*').trim();
if (isProduction && corsOrigin === '*') {
  warn('CORS_ORIGIN', '* en produccion; restringelo a la URL publica');
} else if (isSet(publicUrl) && corsOrigin !== '*' && isValidUrl(publicUrl)) {
  const expected = new URL(publicUrl).origin;
  if (!corsOrigin.split(',').map((item) => item.trim()).includes(expected)) {
    warn('CORS_ORIGIN', `no incluye el origen de PUBLIC_URL (${expected})`);
  } else ok('CORS_ORIGIN', expected);
} else {
  ok('CORS_ORIGIN', corsOrigin);
}

if (publicUrl.startsWith('https://') && String(process.env.TRUST_PROXY || 'true').toLowerCase() === 'false') {
  warn('TRUST_PROXY', 'false detras de un proxy; las IP/URL percibidas pueden ser incorrectas');
}

const rounds = Number.parseInt(process.env.BCRYPT_ROUNDS, 10);
if (Number.isNaN(rounds)) ok('BCRYPT_ROUNDS', '12 (valor por defecto)');
else if (rounds < 10) warn('BCRYPT_ROUNDS', `${rounds}; se recomienda 10 o mas`);
else ok('BCRYPT_ROUNDS', String(rounds));

const containerPort = process.env.PORT || '4000';
if (!isValidPort(containerPort)) fail('PORT', `${containerPort} no es un puerto valido`);
else ok('PORT', containerPort);

const hostPort = process.env.API_HOST_PORT || '40462';
if (!isValidPort(hostPort)) fail('API_HOST_PORT', `${hostPort} no es un puerto valido`);
else ok('API_HOST_PORT', hostPort);

/* ------------------------------- PostgreSQL ------------------------------ */

const databaseUrl = process.env.DATABASE_URL || '';
if (isSet(databaseUrl)) {
  if (!/^postgres(ql)?:\/\//i.test(databaseUrl)) {
    fail('DATABASE_URL', 'debe empezar con postgres:// o postgresql://');
  } else if (isPlaceholder(databaseUrl)) {
    fail('DATABASE_URL', 'contiene un valor de ejemplo');
  } else {
    ok('DATABASE_URL', 'definida (tiene prioridad sobre POSTGRES_*)');
  }
} else {
  const pgHost = process.env.POSTGRES_HOST || '';
  const pgPort = process.env.POSTGRES_PORT || '5432';
  const pgDb = process.env.POSTGRES_DB || '';
  const pgUser = process.env.POSTGRES_USER || '';
  const pgPassword = process.env.POSTGRES_PASSWORD || '';

  if (!isSet(pgHost)) fail('POSTGRES_HOST', 'sin definir (o define DATABASE_URL)');
  else if (pgHost === 'localhost' || pgHost === '127.0.0.1') {
    warn('POSTGRES_HOST', `${pgHost} no funciona dentro del contenedor; usa host.docker.internal o el servicio`);
  } else ok('POSTGRES_HOST', pgHost);

  if (!isValidPort(pgPort)) fail('POSTGRES_PORT', `${pgPort} no es un puerto valido`);
  else ok('POSTGRES_PORT', pgPort);

  if (!isSet(pgDb)) fail('POSTGRES_DB', 'sin definir');
  else ok('POSTGRES_DB', pgDb);

  if (!isSet(pgUser)) fail('POSTGRES_USER', 'sin definir');
  else ok('POSTGRES_USER', pgUser);

  if (!isSet(pgPassword)) fail('POSTGRES_PASSWORD', 'sin definir');
  else if (isPlaceholder(pgPassword)) fail('POSTGRES_PASSWORD', 'sigue siendo el valor de ejemplo');
  else ok('POSTGRES_PASSWORD', 'definida');
}

const pgSchema = process.env.POSTGRES_SCHEMA || 'public';
if (pgSchema === 'public') {
  warn('POSTGRES_SCHEMA', 'public; el stack del VPS usa "ecommerce"');
} else {
  ok('POSTGRES_SCHEMA', pgSchema);
}

/* --------------------------------- MongoDB ------------------------------- */

const mongoUri = (process.env.MONGO_URI || '').trim();
if (!isSet(mongoUri)) {
  fail('MONGO_URI', 'sin definir');
} else if (!/^mongodb(\+srv)?:\/\//i.test(mongoUri)) {
  fail('MONGO_URI', 'debe empezar con mongodb:// o mongodb+srv://');
} else if (isPlaceholder(mongoUri)) {
  fail('MONGO_URI', 'contiene un valor de ejemplo');
} else if (/(localhost|127\.0\.0\.1)/.test(mongoUri)) {
  warn('MONGO_URI', 'localhost no funciona dentro del contenedor; usa host.docker.internal o el servicio');
} else if (isProduction && !/[?&]authSource=/.test(mongoUri)) {
  warn('MONGO_URI', 'sin authSource; MongoDB del VPS arranca con --auth');
} else {
  ok('MONGO_URI', 'definida');
}

if (!isSet(process.env.MONGO_DB_NAME || '')) warn('MONGO_DB_NAME', 'sin definir; se usara ecommerce_nosql');
else ok('MONGO_DB_NAME', process.env.MONGO_DB_NAME);

/* --------------------------- Datos y simulacion -------------------------- */

const seedPassword = process.env.SEED_PASSWORD || '';
if (!isSet(seedPassword)) {
  warn('SEED_PASSWORD', 'sin definir; no se podran crear cuentas demo');
} else if (isPlaceholder(seedPassword)) {
  warn('SEED_PASSWORD', 'sigue siendo el valor de ejemplo; cambialo antes de probar');
} else if (seedPassword.length < 8) {
  warn('SEED_PASSWORD', `${seedPassword.length} caracteres; el seed exige 8 o mas`);
} else {
  ok('SEED_PASSWORD', 'definida');
}

const maxCount = Number.parseInt(process.env.SIMULATION_MAX_COUNT, 10);
const maxBatch = Number.parseInt(process.env.SIMULATION_MAX_BATCH, 10);
if (Number.isNaN(maxCount) || maxCount <= 0) warn('SIMULATION_MAX_COUNT', 'sin definir; se usara 5000');
else ok('SIMULATION_MAX_COUNT', String(maxCount));
if (Number.isNaN(maxBatch) || maxBatch <= 0) warn('SIMULATION_MAX_BATCH', 'sin definir; se usara 500');
else ok('SIMULATION_MAX_BATCH', String(maxBatch));
if (!Number.isNaN(maxCount) && !Number.isNaN(maxBatch) && maxBatch > maxCount) {
  warn('SIMULATION_MAX_BATCH', 'es mayor que SIMULATION_MAX_COUNT');
}

/* ----------------------- Auditoria y documentacion ----------------------- */

if (String(process.env.SWAGGER_ENABLED || 'true').toLowerCase() === 'false') {
  (isProduction ? warn : ok)('SWAGGER_ENABLED', 'false; la guia exige Swagger en linea para el docente');
}
if (String(process.env.AUDIT_ENABLED || 'true').toLowerCase() === 'false') {
  warn('AUDIT_ENABLED', 'false; se perdera la bitacora de la API');
}
if (String(process.env.AUDIT_LOG_READS || 'true').toLowerCase() === 'false') {
  warn('AUDIT_LOG_READS', 'false; no se auditaran lecturas');
}
if (String(process.env.ALLOW_LEGACY_PASSWORDS || 'false').toLowerCase() === 'true') {
  warn('ALLOW_LEGACY_PASSWORDS', 'true; solo para migrar contrasenas heredadas');
}

/* --------------------------------- Resumen ------------------------------- */

const failures = results.filter((item) => item.status === 'FAIL');
const warnings = results.filter((item) => item.status === 'WARN');
const passed = results.filter((item) => item.status === 'OK');

console.log('\n-- Resumen del preflight --');
console.log(`archivo: ${envPath}${envFileExists ? '' : ' (no existe; se usaron variables del proceso)'}`);
console.log(`entorno: ${nodeEnv}`);
console.log(`OK: ${passed.length}  WARN: ${warnings.length}  FAIL: ${failures.length}`);

if (failures.length) {
  console.log('\nCorrige los FAIL antes de desplegar. Revisa .env.example y docs/despliegue-vps.md.');
  process.exitCode = 1;
} else {
  console.log('\nConfiguracion lista. Siguiente paso: npm run check:connections.');
}
