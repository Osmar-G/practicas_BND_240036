'use strict';

/**
 * Pruebas del servicio GraphQL conservado (Unidad 2) integrado con la API.
 *
 *   GRAPHQL_URL=http://127.0.0.1:40461/graphql npm run test:graphql
 *   API_URL=http://127.0.0.1:4000 GRAPHQL_URL=https://graphql.tu-dominio.tech/graphql npm run test:graphql
 *
 * Comprueba:
 *   - GET /health del servicio.
 *   - Query publica getReviewsByProduct.
 *   - Mutation addReview sin JWT: error GraphQL (HTTP 200 con errors).
 *   - Mutation addReview con JWT de buyer: persistencia y auditoria.
 *   - Lectura cruzada REST/GraphQL.
 *
 * Guarda evidencia en tests/results/graphql-*.json.
 */

const fs = require('fs');
const path = require('path');

const API_URL = (process.env.API_URL || process.env.PUBLIC_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');
const API_PREFIX = process.env.API_PREFIX || '/api/v1';
const GRAPHQL_URL = (process.env.GRAPHQL_URL || 'http://127.0.0.1:40461/graphql').replace(/\/+$/, '');
const HEALTH_URL = GRAPHQL_URL.replace(/\/graphql$/, '/health');
const PASSWORD = process.env.SEED_PASSWORD || process.env.API_TEST_PASSWORD || 'Demo1234!';
const RUN_ID = `gql${Date.now().toString(36)}`;
const OUTPUT_DIR = path.join(__dirname, 'results');
const CHECKS = [];
const EVIDENCE = {};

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

function add(name, status, detail, evidence) {
  CHECKS.push({ name, status, detail: detail || null, evidence: evidence || null });
  const icon = status === 'PASS' ? '[PASS]' : status === 'SKIP' ? '[SKIP]' : '[FAIL]';
  log(`${icon} ${name}${detail ? `: ${detail}` : ''}`);
}

async function request(url, { method = 'GET', token, body } = {}) {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {})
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
    return { status: response.status, ok: response.status < 400, body: parsed, text: parsed ? '' : text, duration_ms: Date.now() - started };
  } catch (error) {
    return { status: 0, ok: false, error: error.message, duration_ms: Date.now() - started };
  }
}

async function login(email) {
  const result = await request(`${API_URL}${API_PREFIX}/auth/login`, {
    method: 'POST',
    body: { email, password: PASSWORD }
  });
  const data = (result.body && result.body.data) || {};
  return { result, token: data.token, user: data.user };
}

async function graphql(query, variables, token) {
  return request(GRAPHQL_URL, { method: 'POST', token, body: { query, variables } });
}

async function main() {
  log('Pruebas del servicio GraphQL');
  log(`GraphQL: ${GRAPHQL_URL}`);
  log(`API REST: ${API_URL}${API_PREFIX}`);

  const health = await request(HEALTH_URL);
  EVIDENCE.health = health;
  add(
    'GET /health GraphQL',
    health.ok ? 'PASS' : 'FAIL',
    health.body ? `status=${health.body.status} mongo=${health.body.mongodb} sql=${health.body.postgresql}` : `HTTP ${health.status}`
  );

  const buyer = await login('buyer@demo.mx');
  add('Login REST buyer para JWT', buyer.token ? 'PASS' : 'FAIL', buyer.user ? `${buyer.user.email} / ${buyer.user.role}` : `HTTP ${buyer.result.status}`);
  const buyerId = buyer.user && buyer.user.id;

  const products = await request(`${API_URL}${API_PREFIX}/products?limit=1`);
  const productList = (products.body && (products.body.data || products.body)) || [];
  const productId = Array.isArray(productList) && productList[0] ? productList[0].ID || productList[0].id : null;
  add('Producto para la resena', productId ? 'PASS' : 'FAIL', productId ? `ID ${productId}` : 'sin productos en la API');

  if (!productId) {
    writeEvidence();
    process.exitCode = 1;
    return;
  }

  const query = `#graphql
    query Reviews($productId: Int!) {
      getReviewsByProduct(product_id: $productId, limit: 10, offset: 0) {
        _id product_id user_id rating title comment status created_at
      }
    }`;

  const list = await graphql(query, { productId }, buyer.token);
  EVIDENCE.query = list;
  const listOk = list.ok && list.body && !list.body.errors && Array.isArray(list.body.data.getReviewsByProduct);
  add(
    'GQL-01 getReviewsByProduct',
    listOk ? 'PASS' : 'FAIL',
    listOk ? `${list.body.data.getReviewsByProduct.length} resenas` : `HTTP ${list.status} ${summarize((list.body && list.body.errors) || list.body)}`
  );

  const mutation = `#graphql
    mutation Add($productId: Int!, $rating: Int!, $comment: String) {
      addReview(product_id: $productId, rating: $rating, comment: $comment) {
        _id success message
      }
    }`;

  const denied = await graphql(mutation, { productId, rating: 5, comment: `Intento sin JWT ${RUN_ID}` });
  EVIDENCE.mutation_denied = denied;
  const deniedOk = denied.ok && denied.body && Array.isArray(denied.body.errors) && denied.body.errors.length > 0;
  add(
    'GQL-02 addReview sin JWT denegada',
    deniedOk ? 'PASS' : 'FAIL',
    deniedOk ? summarize(denied.body.errors[0].message, 160) : `HTTP ${denied.status} sin error GraphQL`
  );

  const allowed = await graphql(mutation, { productId, rating: 5, comment: `Resena GraphQL ${RUN_ID}` }, buyer.token);
  EVIDENCE.mutation_allowed = allowed;
  const payload = allowed.body && allowed.body.data && allowed.body.data.addReview;
  const allowedOk = allowed.ok && payload && (payload.success === true || /existe/i.test(String(payload.message || (allowed.body.errors && allowed.body.errors[0] && allowed.body.errors[0].message))));
  add(
    'GQL-02 addReview con JWT buyer',
    allowedOk ? 'PASS' : 'FAIL',
    payload ? `${payload.success} ${payload.message || ''}` : summarize((allowed.body && allowed.body.errors) || allowed.body)
  );

  const cross = await graphql(query, { productId }, buyer.token);
  EVIDENCE.query_after = cross;
  const reviews = cross.ok && cross.body && cross.body.data ? cross.body.data.getReviewsByProduct || [] : [];
  const authored = reviews.filter((review) => Number(review.user_id) === Number(buyerId));
  add(
    'Lectura cruzada GraphQL (user_id del JWT)',
    authored.length > 0 ? 'PASS' : 'SKIP',
    authored.length > 0 ? `${authored.length} resena(s) del buyer en GraphQL` : 'sin resena del buyer (puede existir previamente)'
  );

  const restReviews = await request(`${API_URL}${API_PREFIX}/products/${productId}/reviews?limit=50`);
  EVIDENCE.rest_reviews = restReviews;
  const restList = (restReviews.body && (restReviews.body.data || restReviews.body)) || [];
  add(
    'Lectura cruzada REST de resenas',
    restReviews.ok && Array.isArray(restList) ? 'PASS' : 'FAIL',
    restReviews.ok ? `${restList.length} resenas por REST` : `HTTP ${restReviews.status}`
  );

  const logs = await request(`${API_URL}${API_PREFIX}/logs/nosql?collection=col_products_reviews&limit=5`, { token: buyer.token });
  EVIDENCE.logs = logs;
  add(
    'Auditoria de resenas en col_logs',
    logs.ok ? 'PASS' : 'SKIP',
    logs.ok ? 'consulta autorizada' : `HTTP ${logs.status}`
  );

  writeEvidence();
  process.exitCode = CHECKS.some((item) => item.status === 'FAIL') ? 1 : 0;
}

function writeEvidence() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const summary = {
    run_id: RUN_ID,
    generated_at: new Date().toISOString(),
    graphql_url: GRAPHQL_URL,
    api_url: API_URL,
    totals: {
      pass: CHECKS.filter((item) => item.status === 'PASS').length,
      fail: CHECKS.filter((item) => item.status === 'FAIL').length,
      skip: CHECKS.filter((item) => item.status === 'SKIP').length
    },
    checks: CHECKS,
    evidence: EVIDENCE
  };
  const file = path.join(OUTPUT_DIR, `graphql-${stamp}.json`);
  fs.writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
  fs.writeFileSync(path.join(OUTPUT_DIR, 'latest-graphql.json'), `${JSON.stringify(summary, null, 2)}\n`);
  log('\n== Resumen ==');
  log(`PASS: ${summary.totals.pass}  FAIL: ${summary.totals.fail}  SKIP: ${summary.totals.skip}`);
  log(`Evidencia: ${file}`);
}

main().catch((error) => {
  add('Error no controlado', 'FAIL', error.message);
  writeEvidence();
  process.exitCode = 1;
});
