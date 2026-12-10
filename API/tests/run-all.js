'use strict';

/**
 * Ejecuta la bateria completa de pruebas de aceptacion de la Unidad 3:
 *   1. API REST (identidad, SQL, NoSQL, integracion, bitacoras, simulacion)
 *   2. Simulacion masiva
 *   3. GraphQL conservado
 *
 * Uso:
 *   node tests/run-all.js
 *   API_URL=https://api.dominio.tech SEED_PASSWORD=... node tests/run-all.js
 *
 * Variables opcionales:
 *   TEST_ALL_SKIP_LOAD=true      omite la simulacion masiva
 *   TEST_ALL_SKIP_GRAPHQL=true   omite la suite GraphQL
 *   TEST_ALL_ONLY=api,graphql    ejecuta solo las suites indicadas
 *
 * Devuelve codigo 1 si alguna suite obligatoria falla.
 */

const path = require('path');
const { spawnSync } = require('child_process');

const suites = [
  { key: 'api', label: 'API REST', file: 'run-api-tests.js' },
  { key: 'load', label: 'Simulacion masiva', file: 'run-simulation.js', skipEnv: 'TEST_ALL_SKIP_LOAD' },
  { key: 'graphql', label: 'GraphQL', file: 'run-graphql-tests.js', skipEnv: 'TEST_ALL_SKIP_GRAPHQL' }
];

const only = String(process.env.TEST_ALL_ONLY || '')
  .split(',')
  .map((value) => value.trim().toLowerCase())
  .filter(Boolean);

const selected = suites.filter((suite) => {
  if (only.length && !only.includes(suite.key)) return false;
  if (suite.skipEnv && String(process.env[suite.skipEnv] || 'false') === 'true') {
    console.log(`[test:all] omitiendo ${suite.label} (${suite.skipEnv}=true)`);
    return false;
  }
  return true;
});

if (!selected.length) {
  console.error('[test:all] no hay suites seleccionadas');
  process.exit(1);
}

console.log(`[test:all] API_URL=${process.env.API_URL || process.env.PUBLIC_URL || 'http://127.0.0.1:4000'}`);
console.log(`[test:all] suites: ${selected.map((suite) => suite.label).join(', ')}`);

const results = [];
for (const suite of selected) {
  console.log(`\n========== ${suite.label} (${suite.file}) ==========`);
  const started = Date.now();
  const result = spawnSync(process.execPath, [path.join(__dirname, suite.file)], {
    stdio: 'inherit',
    env: process.env
  });
  const durationMs = Date.now() - started;
  const ok = result.status === 0;
  results.push({ label: suite.label, ok, status: result.status, durationMs });
  console.log(`[test:all] ${suite.label}: ${ok ? 'OK' : 'FALLO'} (${(durationMs / 1000).toFixed(1)}s)`);
}

const failed = results.filter((result) => !result.ok);
console.log('\n========== Resumen test:all ==========');
for (const result of results) {
  console.log(`${result.ok ? 'OK  ' : 'FAIL'}  ${result.label}  (${(result.durationMs / 1000).toFixed(1)}s)`);
}

if (failed.length) {
  console.error(`[test:all] ${failed.length} suite(s) con fallos`);
  process.exit(1);
}

console.log('[test:all] todas las suites seleccionadas pasaron');
