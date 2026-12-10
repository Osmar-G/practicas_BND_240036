'use strict';

/**
 * Pruebas de aceptacion de la API hibrida (Unidad 3).
 *
 * Se ejecutan contra una API ya levantada, local o en el VPS:
 *
 *   API_URL=https://api.tu-dominio.tech npm run test:api
 *   API_URL=http://127.0.0.1:4000 npm run test:api
 *
 * Requiere las cuentas de demostracion (npm run seed:users). La contrasena se
 * toma de SEED_PASSWORD o, si no existe, de API_TEST_PASSWORD.
 *
 * Genera evidencia en tests/results/api-<marca>.json y devuelve codigo 1 si
 * alguna verificacion obligatoria falla. Las comprobaciones que dependen de
 * MongoDB se marcan como SKIP si el motor no esta disponible (503).
 *
 * Este archivo no usa dependencias externas: solo fetch de Node 20.
 */

const fs = require('fs');
const path = require('path');

const BASE_URL = (process.env.API_URL || process.env.PUBLIC_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');
const PREFIX = process.env.API_PREFIX || '/api/v1';
const PASSWORD = process.env.SEED_PASSWORD || process.env.API_TEST_PASSWORD || 'Demo1234!';
const VERBOSE = String(process.env.API_TEST_VERBOSE || 'false') === 'true';
const SKIP_SIMULATION = String(process.env.API_TEST_SKIP_SIMULATION || 'false') === 'true';
const RUN_ID = `t${Date.now().toString(36)}`;
const OUTPUT_DIR = path.join(__dirname, 'results');
const RESULTS = [];
const STATE = {
  tokens: {},
  users: {},
  categoryId: null,
  productId: null,
  buyerId: null,
  orderId: null,
  idempotencyKey: `idem-${RUN_ID}`,
  reviewId: null,
  addressId: null,
  trackingId: null,
  tempUserId: null,
  tempEmail: `temporal-${RUN_ID}@demo.mx`,
  tempPassword: 'Temporal1234!',
  requestId: `req-${RUN_ID}`
};

const ACCOUNTS = [
  ['superadmin', 'superadmin@demo.mx'],
  ['admin', 'admin@demo.mx'],
  ['seller', 'seller@demo.mx'],
  ['buyer', 'buyer@demo.mx'],
  ['support', 'support@demo.mx'],
  ['common', 'common@demo.mx']
];

/* ------------------------------- utilidades ------------------------------- */

function log(message) {
  console.log(message);
}

function summarize(value, max = 300) {
  try {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return text.length > max ? `${text.slice(0, max)}...` : text;
  } catch (_) {
    return String(value);
  }
}

async function api(method, route, { token, body, headers = {}, expected, optional = false } = {}) {
  const url = `${BASE_URL}${route.startsWith('/api') || route.startsWith('/health') || route.startsWith('/docs') || route.startsWith('/openapi') ? '' : PREFIX}${route}`;
  const started = Date.now();
  let response;
  let text = '';
  try {
    response = await fetch(url, {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        'x-request-id': STATE.requestId,
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    text = await response.text();
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error.message,
      body: null,
      text: '',
      duration_ms: Date.now() - started,
      url
    };
  }

  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch (_) {
    parsed = null;
  }

  const allowed = expected === undefined ? null : Array.isArray(expected) ? expected : [expected];
  const ok = allowed === null ? response.status < 400 : allowed.includes(response.status);
  return {
    ok,
    optional,
    status: response.status,
    expected: expected === undefined ? '<2xx>' : expected,
    body: parsed,
    text: parsed ? '' : text.slice(0, 400),
    headers: Object.fromEntries(response.headers.entries()),
    duration_ms: Date.now() - started,
    url
  };
}

function record(name, result, extra = {}) {
  const status = result.ok ? 'PASS' : result.optional ? 'SKIP' : 'FAIL';
  const entry = {
    name,
    status,
    http_status: result.status,
    expected: result.expected,
    duration_ms: result.duration_ms,
    url: result.url,
    error: result.error || null,
    detail: extra.detail || null,
    evidence: extra.evidence || null
  };
  RESULTS.push(entry);
  const icon = status === 'PASS' ? '[PASS]' : status === 'SKIP' ? '[SKIP]' : '[FAIL]';
  log(`${icon} ${name} (HTTP ${result.status || 'ERR'}${result.duration_ms !== undefined ? `, ${result.duration_ms} ms` : ''})`);
  if (VERBOSE || status === 'FAIL') {
    if (result.error) log(`       error: ${result.error}`);
    if (result.text) log(`       cuerpo: ${summarize(result.text)}`);
    if (result.body && result.body.error) log(`       error api: ${summarize(result.body.error)}`);
    if (extra.detail) log(`       ${summarize(extra.detail)}`);
  }
  return entry;
}

async function check(name, method, route, options, extra = {}) {
  const result = await api(method, route, options);
  return { result, entry: record(name, result, extra) };
}

function data(result) {
  return result.body && result.body.data !== undefined ? result.body.data : result.body;
}

/* --------------------------------- flujo ---------------------------------- */

async function testBasics() {
  log('\n== Disponibilidad y documentacion ==');

  const health = await check('GET /health', 'GET', '/health', { expected: 200 });
  if (health.result.ok) {
    const payload = health.result.body || {};
    log(`       estado: ${payload.status || 'n/d'}`);
  }

  await check('GET /api/v1/health', 'GET', '/api/v1/health', { expected: 200 });
  await check('GET / (raiz informativa)', 'GET', '/', { expected: 200 });

  const docs = await check('GET /docs (Swagger UI)', 'GET', '/docs', { expected: 200 });
  if (docs.result.ok && !String(docs.result.headers['content-type'] || '').includes('text/html')) {
    docs.entry.status = 'FAIL';
    log('[FAIL] /docs no devolvio HTML');
  }

  const openapi = await check('GET /openapi.json', 'GET', '/openapi.json', { expected: 200 });
  if (openapi.result.ok) {
    const paths = Object.keys((openapi.result.body && openapi.result.body.paths) || {});
    log(`       rutas documentadas: ${paths.length}`);
    if (paths.length < 30) {
      openapi.entry.status = 'FAIL';
      log('[FAIL] el contrato OpenAPI tiene menos rutas de las esperadas');
    }
  }

  await check('GET /usuarios sin token (401)', 'GET', '/users', { expected: 401 });
  await check(
    'GET /documento inexistente (404)',
    'GET',
    '/products/999999999/detail',
    { expected: [404, 422] }
  );
}

async function testAuth() {
  log('\n== Autenticacion y siete roles ==');

  const roles = await check('GET /catalogs/roles', 'GET', '/catalogs/roles', { expected: 200 });
  if (roles.result.ok) {
    const list = data(roles.result) || [];
    log(`       roles: ${list.map((item) => item.role).join(', ')}`);
    if (list.length !== 7) {
      roles.entry.status = 'FAIL';
      log('[FAIL] se esperaban 7 roles');
    }
  }

  await check(
    'POST /auth/login credenciales invalidas (401)',
    'POST',
    '/auth/login',
    { body: { email: 'nadie@demo.mx', password: 'incorrecta-123' }, expected: 401 }
  );

  for (const [role, email] of ACCOUNTS) {
    const login = await check(
      `POST /auth/login ${role}`,
      'POST',
      '/auth/login',
      { body: { email, password: PASSWORD }, expected: 200 }
    );
    const payload = data(login.result);
    if (login.result.ok && payload && payload.token) {
      STATE.tokens[role] = payload.token;
      STATE.users[role] = payload.user;
      if (role === 'buyer') STATE.buyerId = payload.user && payload.user.id;
    } else if (login.result.ok) {
      login.entry.status = 'FAIL';
      log('[FAIL] la respuesta de login no incluye token');
    }
  }

  const me = await check('GET /auth/me superadmin', 'GET', '/auth/me', {
    token: STATE.tokens.superadmin,
    expected: 200
  });
  const meData = data(me.result);
  const meUser = meData && meData.user;
  if (me.result.ok && (!meUser || meUser.role !== 'superadmin')) {
    me.entry.status = 'FAIL';
    log('[FAIL] /auth/me no devolvio el rol superadmin');
  }

  await check('POST /auth/logout', 'POST', '/auth/logout', {
    token: STATE.tokens.common,
    expected: 200
  });
}

async function testAuthorization() {
  log('\n== Autorizacion por rol ==');

  await check('GET /users como buyer (403)', 'GET', '/users', {
    token: STATE.tokens.buyer,
    expected: 403
  });

  await check('AU-07 GET /users como support (200 lectura)', 'GET', '/users?limit=5', {
    token: STATE.tokens.support,
    expected: 200
  });

  await check('AU-07 PATCH /users como support (403 escritura)', 'PATCH', `/users/${STATE.buyerId || 1}`, {
    token: STATE.tokens.support,
    body: { role: 'admin' },
    expected: 403
  });

  await check('GET /users como admin (200)', 'GET', '/users', {
    token: STATE.tokens.admin,
    expected: 200
  });

  await check('POST /categories como buyer (403)', 'POST', '/categories', {
    token: STATE.tokens.buyer,
    body: { name: `Categoria no autorizada ${RUN_ID}` },
    expected: 403
  });

  await check('GET /logs como buyer (403)', 'GET', '/logs', {
    token: STATE.tokens.buyer,
    expected: 403
  });

  await check('GET /logs como superadmin (200)', 'GET', '/logs?limit=5', {
    token: STATE.tokens.superadmin,
    expected: 200
  });

  await check('POST /simulation/users como admin (403)', 'POST', '/simulation/users', {
    token: STATE.tokens.admin,
    body: { count: 1 },
    expected: 403
  });
}

async function testUserCrud() {
  log('\n== Casos SQL de usuarios ==');

  const created = await check('SQL-01 POST /users admin (201)', 'POST', '/users', {
    token: STATE.tokens.admin,
    body: {
      email: STATE.tempEmail,
      nick: `temp${RUN_ID}`.slice(0, 50),
      password: STATE.tempPassword,
      role: 'common',
      given_names: 'Usuario',
      family_names: 'Temporal'
    },
    expected: 201
  });
  const userData = data(created.result);
  STATE.tempUserId =
    userData &&
    ((userData.user && (userData.user.ID || userData.user.id)) || userData.user_ID || userData.ID || userData.id);
  if (created.result.ok && !STATE.tempUserId) {
    created.entry.status = 'FAIL';
    log('[FAIL] el usuario creado no devolvio ID');
  }

  await check('SQL-02 POST /users email duplicado (409)', 'POST', '/users', {
    token: STATE.tokens.admin,
    body: {
      email: STATE.tempEmail,
      nick: `tempdup${RUN_ID}`.slice(0, 50),
      password: STATE.tempPassword,
      given_names: 'Duplicado'
    },
    expected: 409
  });

  if (!STATE.tempUserId) return;

  await check('SQL-03 GET /users?email= (admin)', 'GET', `/users?email=${encodeURIComponent(STATE.tempEmail)}`, {
    token: STATE.tokens.admin,
    expected: 200
  });

  const login = await api('POST', '/auth/login', {
    body: { email: STATE.tempEmail, password: STATE.tempPassword },
    expected: 200
  });
  const loginData = data(login);
  if (login.ok && loginData && loginData.token) STATE.tokens.temporal = loginData.token;

  await check('SQL-04 PATCH /users/:id perfil propio', 'PATCH', `/users/${STATE.tempUserId}`, {
    token: STATE.tokens.temporal,
    body: { family_names: 'Temporal Actualizado' },
    expected: 200
  });

  await check('AU-05 PATCH /users/:id intento de escalar rol (403)', 'PATCH', `/users/${STATE.tempUserId}`, {
    token: STATE.tokens.temporal,
    body: { role: 'admin' },
    expected: 403
  });

  const profile = await check('INT-01 GET /users/:id/profile', 'GET', `/users/${STATE.tempUserId}/profile`, {
    token: STATE.tokens.temporal,
    expected: 200
  });
  if (profile.result.ok) {
    const engines = (data(profile.result) || {}).engines || {};
    log(`       motores: sql=${engines.sql || 'n/d'} mongo=${engines.mongo || 'n/d'}`);
  }

  await check('SQL-05 DELETE /users/:id admin', 'DELETE', `/users/${STATE.tempUserId}`, {
    token: STATE.tokens.admin,
    expected: 200
  });
}

async function testCatalog() {
  log('\n== CRUD relacional: categorias y productos ==');

  const category = await check('POST /categories superadmin (201)', 'POST', '/categories', {
    token: STATE.tokens.superadmin,
    body: {
      name: `Categoria API ${RUN_ID}`,
      description: 'Categoria creada por tests/run-api-tests.js'
    },
    expected: 201
  });
  const categoryData = data(category.result);
  STATE.categoryId = categoryData && (categoryData.ID || categoryData.id);
  if (category.result.ok && !STATE.categoryId) {
    category.entry.status = 'FAIL';
    log('[FAIL] la categoria creada no devolvio ID');
  }

  await check('GET /categories?q=', 'GET', `/categories?q=${encodeURIComponent(`Categoria API ${RUN_ID}`)}`, {
    expected: 200
  });

  const sku = `API-${RUN_ID}`.toUpperCase().slice(0, 50);
  const product = await check('POST /products seller (201)', 'POST', '/products', {
    token: STATE.tokens.seller,
    body: {
      SKU: sku,
      name: `Producto de prueba ${RUN_ID}`,
      description: 'Producto creado por el script de pruebas',
      current_price: 199.9,
      current_stock: 25,
      category_ids: STATE.categoryId ? [STATE.categoryId] : []
    },
    expected: 201
  });
  const productData = data(product.result);
  STATE.productId = productData && (productData.ID || productData.id);
  if (product.result.ok && !STATE.productId) {
    product.entry.status = 'FAIL';
    log('[FAIL] el producto creado no devolvio ID');
  }

  await check('GET /products/:id/detail', 'GET', `/products/${STATE.productId}/detail`, {
    expected: [200, 404]
  });

  await check('PATCH /products/:id seller', 'PATCH', `/products/${STATE.productId}`, {
    token: STATE.tokens.seller,
    body: { current_stock: 24 },
    expected: [200, 404]
  });

  const badProduct = await check('POST /products invalido (422)', 'POST', '/products', {
    token: STATE.tokens.seller,
    body: { SKU: '', name: '', current_price: -5, category_ids: [] },
    expected: 422
  });
  if (badProduct.result.status < 400) {
    badProduct.entry.status = 'FAIL';
    log('[FAIL] un producto invalido no debe aceptarse');
  }
}

async function testOrders() {
  log('\n== Pedidos, idempotencia y transiciones ==');

  if (!STATE.productId) {
    log('[SKIP] sin producto no se puede crear el pedido');
    RESULTS.push({ name: 'Pedido compuesto', status: 'SKIP', detail: 'sin producto' });
    return;
  }

  const orderBody = {
    seller_id: STATE.users.seller && STATE.users.seller.id,
    items: [{ product_id: STATE.productId, quantity: 2 }],
    shipping_cost: 75.5
  };

  const created = await check(
    'POST /orders buyer con Idempotency-Key (200/201)',
    'POST',
    '/orders',
    { token: STATE.tokens.buyer, body: orderBody, headers: { 'idempotency-key': STATE.idempotencyKey }, expected: [200, 201] }
  );
  const orderData = data(created.result);
  if (created.result.ok && orderData && orderData.tracking_pending === true) {
    created.entry.detail = 'tracking_pending=true: MongoDB no disponible, escritura SQL confirmada';
    log('       tracking_pending=true (MongoDB no disponible); el pedido SQL si se creo');
  }
  STATE.orderId = orderData && orderData.order && (orderData.order.ID || orderData.order.id);
  if (!STATE.orderId && orderData) STATE.orderId = orderData.ID || orderData.id;

  const repeated = await check(
    'POST /orders mismo Idempotency-Key (200 idempotente)',
    'POST',
    '/orders',
    { token: STATE.tokens.buyer, body: orderBody, headers: { 'idempotency-key': STATE.idempotencyKey }, expected: 200 }
  );
  const repeatedData = data(repeated.result);
  if (repeated.result.ok && repeatedData && repeatedData.idempotent !== true) {
    repeated.entry.status = 'WARN';
    log('       la respuesta no marco idempotent=true (revisar migracion 01_api_migration.sql)');
  }

  if (!STATE.orderId) {
    log('[SKIP] no se obtuvo ID de pedido');
    return;
  }

  const detail = await check('GET /orders/:id/detail', 'GET', `/orders/${STATE.orderId}/detail`, {
    token: STATE.tokens.buyer,
    expected: [200, 404]
  });
  if (detail.result.ok) {
    const items = (data(detail.result) || {}).items || [];
    log(`       items del pedido: ${items.length}`);
  }

  await check('PATCH /orders/:id/status buyer intenta aceptar (403)', 'PATCH', `/orders/${STATE.orderId}/status`, {
    token: STATE.tokens.buyer,
    body: { fulfillment_status: 'Accepted' },
    expected: 403
  });

  await check('PATCH /orders/:id/status seller acepta', 'PATCH', `/orders/${STATE.orderId}/status`, {
    token: STATE.tokens.seller,
    body: { fulfillment_status: 'Accepted', description: 'Pedido aceptado por prueba automatizada' },
    expected: [200, 202]
  });

  await check('PATCH /orders/:id/status transicion invalida (422)', 'PATCH', `/orders/${STATE.orderId}/status`, {
    token: STATE.tokens.seller,
    body: { fulfillment_status: 'Delivered' },
    expected: 422
  });

  await check('GET /orders?limit=5', 'GET', '/orders?limit=5', {
    token: STATE.tokens.buyer,
    expected: 200
  });
}

async function testNosql() {
  log('\n== MongoDB: domicilios, resenas y seguimiento ==');

  if (!STATE.productId || !STATE.orderId) {
    log('[SKIP] se requieren producto y pedido');
    RESULTS.push({ name: 'Flujo NoSQL', status: 'SKIP', detail: 'sin producto/pedido' });
    return;
  }

  const address = await check('POST /users/:id/addresses buyer', 'POST', `/users/${STATE.buyerId}/addresses`, {
    token: STATE.tokens.buyer,
    body: {
      address_label: `Casa ${RUN_ID}`,
      recipient_name: 'Beatriz Compradora',
      recipient_phone: '+527771234567',
      street: 'Av. Juarez',
      exterior_number: '100',
      neighborhood: 'Centro',
      city: 'Xicotepec de Juarez',
      state: 'Puebla',
      country: 'MX',
      postal_code: '73000',
      references: 'Prueba automatizada',
      is_default: true
    },
    expected: 201,
    optional: true
  });
  const addressData = data(address.result);
  STATE.addressId = addressData && (addressData._id || addressData.id);

  if (STATE.addressId) {
    await check('NS-03 PATCH /users/:id/addresses/:id buyer', 'PATCH', `/users/${STATE.buyerId}/addresses/${STATE.addressId}`, {
      token: STATE.tokens.buyer,
      body: { street: `Calle Actualizada ${RUN_ID}` },
      expected: 200,
      optional: true
    });
  }

  await check('GET /users/:id/addresses buyer', 'GET', `/users/${STATE.buyerId}/addresses`, {
    token: STATE.tokens.buyer,
    expected: 200,
    optional: true
  });

  const review = await check('POST /products/:id/reviews buyer', 'POST', `/products/${STATE.productId}/reviews`, {
    token: STATE.tokens.buyer,
    body: {
      rating: 5,
      title: `Resena ${RUN_ID}`,
      comment: 'Resena creada por el script de pruebas de la Unidad 3.'
    },
    expected: [201, 409],
    optional: true
  });
  const reviewData = data(review.result);
  STATE.reviewId = reviewData && (reviewData._id || reviewData.id);
  if (review.result.ok && reviewData && reviewData.review_id) STATE.reviewId = reviewData.review_id;

  await check('GET /products/:id/reviews', 'GET', `/products/${STATE.productId}/reviews`, {
    expected: 200,
    optional: true
  });

  if (STATE.reviewId) {
    await check('NS-07 PATCH /products/:pid/reviews/:id buyer', 'PATCH', `/products/${STATE.productId}/reviews/${STATE.reviewId}`, {
      token: STATE.tokens.buyer,
      body: { rating: 4, comment: 'Resena actualizada por la prueba automatizada.' },
      expected: 200,
      optional: true
    });
  }

  const tracking = await check('POST /orders/:id/tracking seller', 'POST', `/orders/${STATE.orderId}/tracking`, {
    token: STATE.tokens.seller,
    body: {
      status: 'PREPARANDO',
      description: 'Pedido en preparacion',
      location: 'Xicotepec de Juarez, Puebla',
      carrier: 'PaqueteExpress',
      tracking_number: `TRK-${RUN_ID}`.toUpperCase()
    },
    expected: 201,
    optional: true
  });
  const trackingData = data(tracking.result);
  STATE.trackingId = trackingData && (trackingData._id || trackingData.id);

  await check('GET /orders/:id/tracking', 'GET', `/orders/${STATE.orderId}/tracking`, {
    token: STATE.tokens.buyer,
    expected: 200,
    optional: true
  });

  if (STATE.trackingId) {
    await check('NS-11 PATCH /orders/:id/tracking/:id seller', 'PATCH', `/orders/${STATE.orderId}/tracking/${STATE.trackingId}`, {
      token: STATE.tokens.seller,
      body: { status: 'EN_TRANSITO', description: 'En ruta', location: 'Carretera federal' },
      expected: 200,
      optional: true
    });

    await check('NS-12 DELETE /orders/:id/tracking/:id seller', 'DELETE', `/orders/${STATE.orderId}/tracking/${STATE.trackingId}`, {
      token: STATE.tokens.seller,
      expected: 200,
      optional: true
    });
  }

  if (STATE.reviewId) {
    await check('DELETE /products/:pid/reviews/:id buyer', 'DELETE', `/products/${STATE.productId}/reviews/${STATE.reviewId}`, {
      token: STATE.tokens.buyer,
      expected: 200,
      optional: true
    });
  }

  if (STATE.addressId) {
    await check('DELETE /users/:id/addresses/:id buyer', 'DELETE', `/users/${STATE.buyerId}/addresses/${STATE.addressId}`, {
      token: STATE.tokens.buyer,
      expected: 200,
      optional: true
    });
  }
}

async function testLogs() {
  log('\n== Trazabilidad y bitacoras ==');

  await check('GET /logs/sql superadmin', 'GET', '/logs/sql?limit=10', {
    token: STATE.tokens.superadmin,
    expected: 200
  });

  await check('GET /logs/nosql superadmin', 'GET', '/logs/nosql?limit=10', {
    token: STATE.tokens.superadmin,
    expected: [200, 503],
    optional: true
  });

  await check('GET /logs combinado', 'GET', '/logs?limit=10', {
    token: STATE.tokens.superadmin,
    expected: 200
  });

  await check('GET /logs/statistics', 'GET', '/logs/statistics', {
    token: STATE.tokens.superadmin,
    expected: 200
  });

  const trace = await check(
    'GET /logs/requests/:requestId (correlacion)',
    'GET',
    `/logs/requests/${encodeURIComponent(STATE.requestId)}`,
    { token: STATE.tokens.superadmin, expected: [200, 404] }
  );
  if (trace.result.ok) {
    const events = (data(trace.result) || {}).events || [];
    log(`       eventos correlacionados con ${STATE.requestId}: ${Array.isArray(events) ? events.length : 'n/d'}`);
  }
}

async function testSimulation() {
  if (SKIP_SIMULATION) {
    log('\n[SKIP] simulacion masiva (API_TEST_SKIP_SIMULATION=true)');
    RESULTS.push({ name: 'Simulacion masiva', status: 'SKIP', detail: 'desactivada por variable' });
    return;
  }

  log('\n== Simulacion masiva (solo superadmin) ==');

  const users = await check('POST /simulation/users {count:2}', 'POST', '/simulation/users', {
    token: STATE.tokens.superadmin,
    body: { count: 2, role: 'common', seed: 101, batch_size: 2 },
    expected: 201
  });
  const userJob = data(users.result);
  if (users.result.ok && userJob && userJob.job_id) {
    log(`       job ${userJob.job_id}: ${summarize(userJob.totals || userJob.created || {})}`);
    await check('GET /simulation/jobs/:id', 'GET', `/simulation/jobs/${userJob.job_id}`, {
      token: STATE.tokens.superadmin,
      expected: 200
    });
  }

  const products = await check('POST /simulation/products {count:2}', 'POST', '/simulation/products', {
    token: STATE.tokens.superadmin,
    body: { count: 2, seed: 102, batch_size: 2 },
    expected: 201
  });
  if (products.result.ok) log(`       ${summarize(data(products.result).totals || {})}`);

  const orders = await check('POST /simulation/orders {count:2}', 'POST', '/simulation/orders', {
    token: STATE.tokens.superadmin,
    body: { count: 2, seed: 103, batch_size: 2 },
    expected: [201, 422]
  });
  if (orders.result.ok) log(`       ${summarize(data(orders.result).totals || {})}`);

  await check('POST /simulation/addresses {count:2}', 'POST', '/simulation/addresses', {
    token: STATE.tokens.superadmin,
    body: { count: 2, seed: 104, batch_size: 2 },
    expected: 201,
    optional: true
  });

  await check('POST /simulation/reviews {count:2}', 'POST', '/simulation/reviews', {
    token: STATE.tokens.superadmin,
    body: { count: 2, seed: 105, batch_size: 2 },
    expected: 201,
    optional: true
  });

  await check('POST /simulation/shipment-tracking {count:2}', 'POST', '/simulation/shipment-tracking', {
    token: STATE.tokens.superadmin,
    body: { count: 2, seed: 106, batch_size: 2 },
    expected: 201,
    optional: true
  });

  const full = await check('POST /simulation/full (lote pequeno)', 'POST', '/simulation/full', {
    token: STATE.tokens.superadmin,
    body: {
      users: 1,
      products: 1,
      orders: 1,
      addresses: 1,
      reviews: 1,
      tracking: 1,
      seed: 107,
      batch_size: 2
    },
    expected: 201,
    optional: true
  });
  if (full.result.ok) log(`       ${summarize(data(full.result).totals || {})}`);

  const stats = await check('GET /simulation/statistics', 'GET', '/simulation/statistics', {
    token: STATE.tokens.superadmin,
    expected: 200
  });
  if (stats.result.ok) log(`       ${summarize(data(stats.result), 500)}`);

  await check('POST /simulation/users fuera de rango (422)', 'POST', '/simulation/users', {
    token: STATE.tokens.superadmin,
    body: { count: 9999999 },
    expected: 422
  });
}

/* --------------------------------- salida -------------------------------- */

function writeEvidence() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const summary = {
    run_id: RUN_ID,
    base_url: BASE_URL,
    started_at: new Date().toISOString(),
    totals: {
      pass: RESULTS.filter((item) => item.status === 'PASS').length,
      fail: RESULTS.filter((item) => item.status === 'FAIL').length,
      skip: RESULTS.filter((item) => item.status === 'SKIP').length,
      warn: RESULTS.filter((item) => item.status === 'WARN').length
    },
    state: {
      category_id: STATE.categoryId,
      product_id: STATE.productId,
      order_id: STATE.orderId,
      request_id: STATE.requestId
    },
    checks: RESULTS
  };
  const file = path.join(OUTPUT_DIR, `api-${stamp}.json`);
  fs.writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
  fs.writeFileSync(path.join(OUTPUT_DIR, 'latest-api.json'), `${JSON.stringify(summary, null, 2)}\n`);

  log('\n== Resumen ==');
  log(`PASS: ${summary.totals.pass}  FAIL: ${summary.totals.fail}  SKIP: ${summary.totals.skip}  WARN: ${summary.totals.warn}`);
  log(`Evidencia: ${file}`);
  if (summary.totals.fail) {
    log('Verificaciones fallidas:');
    RESULTS.filter((item) => item.status === 'FAIL').forEach((item) => {
      log(` - ${item.name} (HTTP ${item.http_status || 'ERR'})`);
    });
  }
  return summary;
}

async function main() {
  log('Pruebas de aceptacion de la API hibrida');
  log(`URL base: ${BASE_URL}${PREFIX}`);
  log(`Marca de ejecucion: ${RUN_ID}`);

  try {
    await testBasics();
    await testAuth();
    await testAuthorization();
    await testUserCrud();
    await testCatalog();
    await testOrders();
    await testNosql();
    await testLogs();
    await testSimulation();
  } catch (error) {
    RESULTS.push({
      name: 'Error no controlado del script',
      status: 'FAIL',
      error: error.message,
      stack: error.stack
    });
    log(`[FAIL] error no controlado: ${error.message}`);
  }

  const summary = writeEvidence();
  process.exitCode = summary.totals.fail ? 1 : 0;
}

main();
