'use strict';

/**
 * Prueba de carga y simulacion masiva (Unidad 3, fase F).
 *
 * Ejecuta la simulacion completa por etapas contra una API levantada y
 * verifica conteos reales, jobs, bitacoras y estadisticas hibridas.
 *
 *   API_URL=http://127.0.0.1:4000 npm run test:load
 *   API_URL=https://api.tu-dominio.tech npm run test:load
 *
 * Variables opcionales:
 *   SIM_USERS=10 SIM_PRODUCTS=10 SIM_ORDERS=10 SIM_ADDRESSES=10
 *   SIM_REVIEWS=10 SIM_TRACKING=10 SIM_BATCH=10 SIM_SEED=2026
 *
 * Solo usa superadmin. Guarda evidencia en tests/results/simulation-*.json.
 */

const fs = require('fs');
const path = require('path');

const BASE_URL = (process.env.API_URL || process.env.PUBLIC_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');
const PREFIX = process.env.API_PREFIX || '/api/v1';
const PASSWORD = process.env.SEED_PASSWORD || process.env.API_TEST_PASSWORD || 'Demo1234!';
const SUPERADMIN_EMAIL = process.env.SIM_SUPERADMIN_EMAIL || 'superadmin@demo.mx';
const BATCH = positive(process.env.SIM_BATCH, 10);
const SEED = positive(process.env.SIM_SEED, 2026);
const COUNTS = {
  users: positive(process.env.SIM_USERS, 10),
  products: positive(process.env.SIM_PRODUCTS, 10),
  orders: positive(process.env.SIM_ORDERS, 10),
  addresses: positive(process.env.SIM_ADDRESSES, 10),
  reviews: positive(process.env.SIM_REVIEWS, 10),
  tracking: positive(process.env.SIM_TRACKING, 10)
};
const RUN_ID = `sim${Date.now().toString(36)}`;
const OUTPUT_DIR = path.join(__dirname, 'results');
const CHECKS = [];
const EVIDENCE = {};

function positive(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function log(message) {
  console.log(message);
}

function summarize(value, max = 400) {
  try {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return text.length > max ? `${text.slice(0, max)}...` : text;
  } catch (_) {
    return String(value);
  }
}

async function api(method, route, { token, body } = {}) {
  const url = `${BASE_URL}${route.startsWith('/api') || route.startsWith('/health') ? '' : PREFIX}${route}`;
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        'x-request-id': `req-${RUN_ID}`
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch (_) {
      parsed = null;
    }
    return { status: response.status, ok: response.status < 400, body: parsed, duration_ms: Date.now() - started, url };
  } catch (error) {
    return { status: 0, ok: false, error: error.message, duration_ms: Date.now() - started, url };
  }
}

function add(name, status, detail, evidence) {
  CHECKS.push({ name, status, detail: detail || null, evidence: evidence || null });
  const icon = status === 'PASS' ? '[PASS]' : status === 'SKIP' ? '[SKIP]' : '[FAIL]';
  log(`${icon} ${name}${detail ? `: ${detail}` : ''}`);
}

function createdCounts(job) {
  const created = (job && job.created) || {};
  return Object.fromEntries(
    Object.entries(created).filter(([, value]) => typeof value === 'number' || (value && typeof value === 'object' && !Array.isArray(value)))
  );
}

function totalCreated(job) {
  return Object.values((job && job.created) || {}).reduce((sum, value) => sum + (typeof value === 'number' ? value : 0), 0);
}

async function stats(token) {
  const result = await api('GET', '/simulation/statistics', { token });
  if (!result.ok) return null;
  return (result.body && result.body.data) || result.body;
}

async function runStage(token, name, route, payload, { optional = false } = {}) {
  const result = await api('POST', route, { token, body: payload });
  EVIDENCE[name] = {
    http_status: result.status,
    duration_ms: result.duration_ms,
    request: payload,
    response: result.body,
    error: result.error || null
  };
  if (!result.ok) {
    add(`Simulacion ${name}`, optional ? 'SKIP' : 'FAIL', `HTTP ${result.status} en ${result.duration_ms} ms`, summarize(result.body));
    return null;
  }
  const job = (result.body && result.body.data) || result.body;
  const total = totalCreated(job);
  add(
    `Simulacion ${name}`,
    total > 0 ? 'PASS' : 'FAIL',
    `${total} registros en ${job.duration_ms} ms, job ${job.job_id || 'n/d'}`,
    createdCounts(job)
  );
  return job;
}

async function main() {
  log('Prueba de simulacion masiva e integridad hibrida');
  log(`URL base: ${BASE_URL}${PREFIX}`);
  log(`Escenario: users=${COUNTS.users} products=${COUNTS.products} orders=${COUNTS.orders} ` +
    `addresses=${COUNTS.addresses} reviews=${COUNTS.reviews} tracking=${COUNTS.tracking} batch=${BATCH} seed=${SEED}`);

  const login = await api('POST', '/auth/login', {
    body: { email: SUPERADMIN_EMAIL, password: PASSWORD }
  });
  if (!login.ok) {
    add('Login superadmin', 'FAIL', `HTTP ${login.status}`);
    writeEvidence();
    process.exitCode = 1;
    return;
  }
  const auth = (login.body && login.body.data) || login.body;
  const token = auth.token;
  add('Login superadmin', token ? 'PASS' : 'FAIL', auth.user ? `${auth.user.email} / ${auth.user.role}` : '');

  const before = await stats(token);
  EVIDENCE.statistics_before = before;
  if (before) {
    log(`Estado previo: usuarios=${before.sql.users} productos=${before.sql.products} pedidos=${before.sql.orders} ` +
      `logs_sql=${before.sql.audit_events} nosql=${before.nosql && before.nosql.status}`);
  }

  // Usuarios con mezcla de roles: garantiza vendedores y compradores.
  const usersJob = await runStage(token, 'users-mix', '/simulation/users', {
    count: COUNTS.users,
    seed: SEED,
    batch_size: BATCH
  });
  if (usersJob && usersJob.job_id) {
    const job = await api('GET', `/simulation/jobs/${usersJob.job_id}`, { token });
    add('Job de usuarios recuperable', job.ok ? 'PASS' : 'FAIL', `HTTP ${job.status}`);
  }

  const productsJob = await runStage(token, 'products', '/simulation/products', {
    count: COUNTS.products,
    seed: SEED + 1,
    batch_size: BATCH
  });
  const ordersJob = await runStage(token, 'orders', '/simulation/orders', {
    count: COUNTS.orders,
    seed: SEED + 2,
    batch_size: BATCH
  });
  const addressesJob = await runStage(token, 'addresses', '/simulation/addresses', {
    count: COUNTS.addresses,
    seed: SEED + 3,
    batch_size: BATCH
  }, { optional: true });
  const reviewsJob = await runStage(token, 'reviews', '/simulation/reviews', {
    count: COUNTS.reviews,
    seed: SEED + 4,
    batch_size: BATCH
  }, { optional: true });
  const trackingJob = await runStage(token, 'tracking', '/simulation/shipment-tracking', {
    count: COUNTS.tracking,
    seed: SEED + 5,
    batch_size: BATCH
  }, { optional: true });

  const fullJob = await runStage(token, 'full', '/simulation/full', {
    users: 2,
    products: 2,
    orders: 2,
    addresses: 2,
    reviews: 2,
    tracking: 2,
    seed: SEED + 10,
    batch_size: Math.min(BATCH, 5)
  }, { optional: true });

  // Determinismo basico: misma semilla, mismo tipo, misma cantidad.
  const repeat = await api('POST', '/simulation/users', {
    token,
    body: { count: 3, role: 'common', seed: 4242, batch_size: 3 }
  });
  const repeat2 = await api('POST', '/simulation/users', {
    token,
    body: { count: 3, role: 'common', seed: 4242, batch_size: 3 }
  });
  if (repeat.ok && repeat2.ok) {
    const a = (repeat.body.data && repeat.body.data.created) || {};
    const b = (repeat2.body.data && repeat2.body.data.created) || {};
    add(
      'Determinismo con la misma semilla',
      a.users === b.users ? 'PASS' : 'FAIL',
      `users=${a.users} vs ${b.users}`
    );
  } else {
    add('Determinismo con la misma semilla', 'SKIP', `HTTP ${repeat.status}/${repeat2.status}`);
  }

  const after = await stats(token);
  EVIDENCE.statistics_after = after;
  if (before && after) {
    const deltaUsers = after.sql.users - before.sql.users;
    const deltaProducts = after.sql.products - before.sql.products;
    const deltaOrders = after.sql.orders - before.sql.orders;
    add(
      'Crecimiento de datos SQL',
      deltaUsers > 0 && deltaProducts > 0 && deltaOrders > 0 ? 'PASS' : 'FAIL',
      `usuarios +${deltaUsers}, productos +${deltaProducts}, pedidos +${deltaOrders}`
    );
    add(
      'Auditoria SQL incrementada',
      after.sql.audit_events > before.sql.audit_events ? 'PASS' : 'FAIL',
      `tb_logs ${before.sql.audit_events} -> ${after.sql.audit_events}`
    );
    if (after.nosql && after.nosql.status === 'up') {
      add(
        'MongoDB con documentos',
        after.nosql.addresses + after.nosql.reviews + after.nosql.shipment_tracking > 0 ? 'PASS' : 'SKIP',
        `domicilios=${after.nosql.addresses} resenas=${after.nosql.reviews} seguimiento=${after.nosql.shipment_tracking} logs=${after.nosql.logs}`
      );
      const invalid = after.invalid_references || {};
      const totalInvalid = Object.values(invalid).reduce((sum, value) => sum + Number(value || 0), 0);
      add(
        'Integridad referencial SQL-NoSQL',
        totalInvalid === 0 ? 'PASS' : 'FAIL',
        totalInvalid === 0 ? 'sin referencias huerfanas' : summarize(invalid)
      );
    } else {
      add('MongoDB con documentos', 'SKIP', after.nosql ? after.nosql.warning || after.nosql.status : 'sin datos');
    }

    if (after.jobs && after.jobs.length) {
      add('Historial de jobs', 'PASS', `${after.jobs.length} jobs recientes`);
    }
  }

  // Evidencia de bitacora de simulacion.
  const sqlLogs = await api('GET', '/logs/sql?source=simulation&limit=5', { token });
  add(
    'Bitacora SQL de simulacion',
    sqlLogs.ok ? 'PASS' : 'FAIL',
    `HTTP ${sqlLogs.status}`
  );
  const nosqlLogs = await api('GET', '/logs/nosql?source=simulation&limit=5', { token });
  add(
    'Bitacora NoSQL de simulacion',
    nosqlLogs.ok ? 'PASS' : 'SKIP',
    `HTTP ${nosqlLogs.status}`
  );

  EVIDENCE.jobs = {
    users: usersJob && usersJob.job_id,
    products: productsJob && productsJob.job_id,
    orders: ordersJob && ordersJob.job_id,
    addresses: addressesJob && addressesJob.job_id,
    reviews: reviewsJob && reviewsJob.job_id,
    tracking: trackingJob && trackingJob.job_id,
    full: fullJob && fullJob.job_id
  };

  writeEvidence(login.body);
  const failures = CHECKS.filter((item) => item.status === 'FAIL');
  process.exitCode = failures.length ? 1 : 0;
}

function writeEvidence(auth) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const summary = {
    run_id: RUN_ID,
    base_url: BASE_URL,
    generated_at: new Date().toISOString(),
    scenario: { ...COUNTS, batch: BATCH, seed: SEED },
    auth: auth && auth.data ? { user: auth.data.user && auth.data.user.email, role: auth.data.user && auth.data.user.role } : null,
    totals: {
      pass: CHECKS.filter((item) => item.status === 'PASS').length,
      fail: CHECKS.filter((item) => item.status === 'FAIL').length,
      skip: CHECKS.filter((item) => item.status === 'SKIP').length
    },
    checks: CHECKS,
    evidence: EVIDENCE
  };
  const file = path.join(OUTPUT_DIR, `simulation-${stamp}.json`);
  fs.writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
  fs.writeFileSync(path.join(OUTPUT_DIR, 'latest-simulation.json'), `${JSON.stringify(summary, null, 2)}\n`);
  log('\n== Resumen ==');
  log(`PASS: ${summary.totals.pass}  FAIL: ${summary.totals.fail}  SKIP: ${summary.totals.skip}`);
  log(`Evidencia: ${file}`);
}

main().catch((error) => {
  add('Error no controlado', 'FAIL', error.message);
  writeEvidence(null);
  process.exitCode = 1;
});
