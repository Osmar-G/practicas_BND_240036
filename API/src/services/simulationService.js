'use strict';

/**
 * Simulacion masiva de informacion (Fase F de la guia de la Unidad 3).
 *
 * Genera datos sinteticos coherentes sobre PostgreSQL y MongoDB reutilizando
 * los mismos modelos y reglas del E-Commerce. Solo el rol superadmin puede
 * ejecutarla. Cada ejecucion produce un job_id, conteos reales, duracion y
 * errores, y deja evidencia en tb_logs y col_logs.
 *
 * El generador usa un PRNG determinista a partir de `seed`, por lo que dos
 * ejecuciones con la misma semilla producen la misma distribucion (los
 * identificadores llevan una marca de tiempo para no chocar con ejecuciones
 * anteriores).
 */

const crypto = require('crypto');
const { z } = require('zod');
const pg = require('../db/postgres');
const mongo = require('../db/mongo');
const audit = require('../lib/audit');
const { parse } = require('../lib/validate');
const { hashPassword } = require('./authService');
const { forbidden, notFound, unavailable, unprocessable } = require('../lib/httpError');

const MAX_COUNT = Number.parseInt(process.env.SIMULATION_MAX_COUNT, 10) || 5000;
const MAX_BATCH = Math.min(Number.parseInt(process.env.SIMULATION_MAX_BATCH, 10) || 500, 2000);
const JOB_RETENTION = Number.parseInt(process.env.SIMULATION_JOB_RETENTION, 10) || 200;
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'Demo1234!';

const REAL_ROLES = ['admin', 'seller', 'buyer', 'support', 'common'];

const FIRST_NAMES = [
  'Ana', 'Luis', 'Maria', 'Jorge', 'Sofia', 'Carlos', 'Lucia', 'Miguel', 'Elena', 'Diego',
  'Fernanda', 'Ricardo', 'Paola', 'Andres', 'Daniela', 'Hector', 'Valeria', 'Raul', 'Camila', 'Ivan'
];
const LAST_NAMES = [
  'Hernandez', 'Garcia', 'Lopez', 'Martinez', 'Rodriguez', 'Perez', 'Sanchez', 'Ramirez',
  'Cruz', 'Flores', 'Gomez', 'Morales', 'Vazquez', 'Reyes', 'Jimenez', 'Torres', 'Diaz', 'Mendoza'
];
const CITIES = [
  ['Xicotepec de Juarez', 'Puebla', '73000'],
  ['Puebla', 'Puebla', '72000'],
  ['Ciudad de Mexico', 'Ciudad de Mexico', '01000'],
  ['Guadalajara', 'Jalisco', '44100'],
  ['Monterrey', 'Nuevo Leon', '64000'],
  ['Veracruz', 'Veracruz', '91700'],
  ['Queretaro', 'Queretaro', '76000'],
  ['Merida', 'Yucatan', '97000']
];
const STREETS = ['Av. Juarez', 'Calle Hidalgo', 'Av. Reforma', 'Calle 5 de Mayo', 'Priv. Allende', 'Av. Universidad', 'Calle Morelos', 'Blvd. Central'];
const NEIGHBORHOODS = ['Centro', 'La Palma', 'El Mirador', 'San Jose', 'Las Flores', 'Revolucion'];
const PRODUCT_ADJECTIVES = ['Premium', 'Compacto', 'Profesional', 'Basico', 'Deluxe', 'Ecologico', 'Portatil', 'Reforzado'];
const PRODUCT_NOUNS = ['Teclado', 'Mouse', 'Monitor', 'Silla', 'Mochila', 'Lampara', 'Audifonos', 'Bocina', 'Camara', 'Cargador'];
const REVIEW_TITLES = ['Excelente', 'Muy bueno', 'Cumple lo esperado', 'Regular', 'No me convencio'];
const REVIEW_COMMENTS = [
  'Llego en buen estado y funciona correctamente.',
  'La relacion calidad-precio es adecuada.',
  'El envio tardo un poco, pero el producto esta bien.',
  'Cumple con lo anunciado.',
  'Volveria a comprar con este vendedor.'
];
const CARRIERS = ['PaqueteExpress', 'EnviaYa', 'Logistica del Norte', 'Mensajeria UTXJ'];

const ORDER_STATUSES = ['Pending', 'Accepted', 'Preparing', 'Sent', 'Delivered', 'Canceled', 'Returned'];
const ORDER_STATUS_WEIGHTS = [5, 5, 10, 15, 55, 5, 5];
const TRACKING_SEQUENCE = {
  Pending: ['PENDIENTE'],
  Accepted: ['PENDIENTE', 'PREPARANDO'],
  Preparing: ['PENDIENTE', 'PREPARANDO'],
  Sent: ['PENDIENTE', 'PREPARANDO', 'EN_TRANSITO'],
  Delivered: ['PENDIENTE', 'PREPARANDO', 'EN_TRANSITO', 'ENTREGADO'],
  Canceled: ['PENDIENTE', 'FALLIDO'],
  Returned: ['PENDIENTE', 'PREPARANDO', 'EN_TRANSITO', 'ENTREGADO', 'DEVUELTO']
};
const TRACKING_DESCRIPTIONS = {
  PENDIENTE: 'Pedido recibido, pendiente de confirmacion.',
  PREPARANDO: 'Pedido en preparacion por el vendedor.',
  EN_TRANSITO: 'El paquete va en ruta.',
  ENTREGADO: 'Pedido entregado al comprador.',
  FALLIDO: 'No fue posible completar la entrega.',
  DEVUELTO: 'El pedido fue devuelto al vendedor.'
};

const jobs = new Map();

/* ---------------------------------------------------------------------------
 * Utilidades
 * ------------------------------------------------------------------------- */

function makeRandom(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, values) {
  return values[Math.floor(rng() * values.length)];
}

function between(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function money(value) {
  return Math.round(Number(value) * 100) / 100;
}

function weightedStatus(rng) {
  const total = ORDER_STATUS_WEIGHTS.reduce((a, b) => a + b, 0);
  let point = rng() * total;
  for (let i = 0; i < ORDER_STATUSES.length; i += 1) {
    point -= ORDER_STATUS_WEIGHTS[i];
    if (point <= 0) return ORDER_STATUSES[i];
  }
  return ORDER_STATUSES[ORDER_STATUSES.length - 1];
}

function daysAgo(rng, maxDays) {
  const date = new Date();
  date.setTime(date.getTime() - between(rng, 1, maxDays) * 24 * 60 * 60 * 1000);
  date.setHours(between(rng, 6, 22), between(rng, 0, 59), between(rng, 0, 59), 0);
  return date;
}

function addHours(date, hours) {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

function chunk(values, size) {
  const out = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

function sumCounts(created) {
  return Object.values(created || {}).reduce((total, value) => total + (typeof value === 'number' ? value : 0), 0);
}

function assertSuperadmin(actor) {
  if (!actor || actor.role !== 'superadmin') {
    throw forbidden('Solo el rol superadmin puede ejecutar la simulacion masiva');
  }
}

function newJobId() {
  return `sim-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

function runTag(seed) {
  return `${Date.now().toString(36)}${String(seed).slice(-5)}`.replace(/[^a-z0-9]/gi, '');
}

function rememberJob(job) {
  jobs.set(job.job_id, job);
  while (jobs.size > JOB_RETENTION) {
    jobs.delete(jobs.keys().next().value);
  }
}

async function recordJob(job) {
  try {
    await audit.nosqlEvent({
      collection: 'simulation',
      operation: 'Create',
      recordId: job.job_id,
      jobId: job.job_id,
      description: `Simulacion ${job.type} ${job.status}: ${sumCounts(job.created)} registros en ${job.duration_ms} ms`,
      outcome: job.status === 'SUCCESS' ? 'SUCCESS' : 'ERROR',
      success: job.status === 'SUCCESS',
      durationMs: job.duration_ms,
      source: 'simulation',
      after: job
    });
  } catch (_) {
    /* la evidencia principal ya esta en memoria */
  }
  try {
    await audit.sqlEvent({
      table: 'simulation',
      operation: 'Create',
      description: `Simulacion ${job.type} ${job.status}: ${sumCounts(job.created)} registros en ${job.duration_ms} ms`,
      outcome: job.status === 'SUCCESS' ? 'SUCCESS' : 'ERROR',
      success: job.status === 'SUCCESS',
      source: 'simulation',
      after: { job_id: job.job_id, type: job.type, requested: job.requested, created: job.created, error: job.error }
    });
  } catch (_) {
    /* no interrumpir la simulacion por la bitacora */
  }
}

async function runJob(type, params, actor, executor) {
  assertSuperadmin(actor);
  const seed = params.seed === undefined ? between(makeRandom(Date.now()), 1, 2147483647) : Number(params.seed);
  const job = {
    job_id: newJobId(),
    type,
    status: 'RUNNING',
    actor_id: actor.id,
    actor_role: actor.role,
    seed,
    requested: params,
    created: {},
    error: null,
    started_at: new Date(),
    duration_ms: 0
  };
  rememberJob(job);
  const started = Date.now();
  try {
    job.created = (await executor({ ...params, seed }, actor, job.job_id)) || {};
    job.status = 'SUCCESS';
  } catch (error) {
    job.status = 'ERROR';
    job.error = { code: error.code || 'SIMULATION_ERROR', message: error.message };
    job.duration_ms = Date.now() - started;
    rememberJob(job);
    await recordJob(job);
    throw error;
  }
  job.duration_ms = Date.now() - started;
  job.finished_at = new Date();
  rememberJob(job);
  await recordJob(job);
  return job;
}

/* ---------------------------------------------------------------------------
 * Usuarios
 * ------------------------------------------------------------------------- */

async function generateUsers(params, actor, jobId, { roleMix = false } = {}) {
  const { count, seed } = params;
  const rng = makeRandom(seed);
  const tag = runTag(seed);
  const passwordHash = await hashPassword(SEED_PASSWORD);
  const batchSize = params.batch_size || 100;

  const rows = [];
  for (let i = 0; i < count; i += 1) {
    let role = params.role || 'common';
    if (roleMix) {
      if (i === 0) role = 'seller';
      else if (i === 1) role = 'buyer';
      else {
        const roll = rng();
        if (roll < 0.62) role = 'buyer';
        else if (roll < 0.82) role = 'seller';
        else if (roll < 0.92) role = 'common';
        else if (roll < 0.97) role = 'support';
        else role = 'admin';
      }
    }
    const given = `${pick(rng, FIRST_NAMES)}${rng() < 0.4 ? ` ${pick(rng, FIRST_NAMES)}` : ''}`;
    rows.push({
      email: `sim.${tag}.${i}@demo.local`,
      nick: `sim_${tag}_${i}`,
      role,
      status: params.status === undefined ? true : params.status,
      courtesy_title: rng() < 0.5 ? null : pick(rng, ['Lic.', 'Ing.', 'Mtro.', 'Dra.']),
      given_names: given,
      family_names: `${pick(rng, LAST_NAMES)} ${pick(rng, LAST_NAMES)}`,
      birth_date: `${between(rng, 1965, 2004)}-${String(between(rng, 1, 12)).padStart(2, '0')}-${String(between(rng, 1, 28)).padStart(2, '0')}`,
      gender: pick(rng, ['hombre', 'mujer', 'Prefiero no decirlo']),
      country_code: 'MX',
      phone: `+52${between(rng, 1000000000, 9999999999)}`
    });
  }

  const ids = [];
  for (const group of chunk(rows, batchSize)) {
    const created = await pg.withTransaction(async (client) => {
      const userParams = [];
      const userValues = group.map((row, index) => {
        const base = index * 5;
        userParams.push(row.email, row.nick, passwordHash, row.role, row.status);
        return `(lower($${base + 1}), $${base + 2}, $${base + 3}, $${base + 4}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, $${base + 5})`;
      });
      const userResult = await client.query(
        `INSERT INTO "db_users"
           ("email", "nick", "password", "role", "creation_date", "last_update", "status")
         VALUES ${userValues.join(', ')}
         RETURNING "ID", "email"`,
        userParams
      );
      const byEmail = new Map(userResult.rows.map((row) => [row.email, row.ID]));

      const personParams = [];
      const personValues = group.map((row, index) => {
        const userId = byEmail.get(row.email);
        const base = index * 8;
        personParams.push(
          userId,
          row.courtesy_title,
          row.given_names,
          row.family_names,
          row.birth_date,
          row.gender,
          row.country_code,
          row.phone
        );
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`;
      });
      await client.query(
        `INSERT INTO "tb_people"
           ("user_ID", "courtesy_title", "given_names", "family_names", "birth_date",
            "gender", "country_code", "phone", "status", "creation_date", "last_update")
         VALUES ${personValues.join(', ')}`,
        personParams
      );
      return userResult.rows.map((row) => row.ID);
    });
    ids.push(...created);
  }

  await audit.sqlEvent({
    table: 'db_users',
    operation: 'Create',
    description: `Simulacion: ${count} usuarios y personas creados`,
    after: { job_id: jobId, users: count, first_id: ids[0] || null, last_id: ids[ids.length - 1] || null },
    source: 'simulation'
  });

  return {
    users: count,
    people: count,
    roles: rows.reduce((acc, row) => {
      acc[row.role] = (acc[row.role] || 0) + 1;
      return acc;
    }, {}),
    sample_ids: ids.slice(0, 5)
  };
}

/* ---------------------------------------------------------------------------
 * Catalogo: categorias y productos
 * ------------------------------------------------------------------------- */

async function ensureCategories(client, rng, tag) {
  const result = await client.query('SELECT "ID", "name" FROM "tbc_categories" WHERE "status" = true ORDER BY "ID"');
  if (result.rowCount) return result.rows;
  const inserted = await client.query(
    `INSERT INTO "tbc_categories" ("name", "description", "status", "creation_date", "last_update")
     VALUES ($1, $2, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     RETURNING "ID", "name"`,
    [`Simulacion ${tag}`, 'Categoria creada por la simulacion masiva']
  );
  return inserted.rows;
}

async function loadSellers() {
  const result = await pg.query(
    `SELECT "ID" FROM "db_users"
      WHERE "status" = true AND "role" IN ('seller', 'admin', 'superadmin')
      ORDER BY "ID"`
  );
  return result.rows.map((row) => row.ID);
}

async function generateProducts(params, actor, jobId) {
  const { count, seed } = params;
  const rng = makeRandom(seed);
  const tag = runTag(seed);
  const batchSize = params.batch_size || 100;

  const sellers = await loadSellers();
  if (!sellers.length) {
    throw unprocessable('No hay vendedores activos. Ejecuta primero POST /api/v1/simulation/users con role=seller');
  }

  const existing = await pg.query('SELECT "ID", "name" FROM "tbc_categories" WHERE "status" = true ORDER BY "ID"');
  const categories = existing.rowCount
    ? existing.rows
    : await pg.withTransaction((client) => ensureCategories(client, rng, tag));

  const products = [];
  for (let i = 0; i < count; i += 1) {
    const sellerId = sellers[i % sellers.length];
    products.push({
      SKU: `SIM-${tag}-${i}`.slice(0, 50),
      name: `${pick(rng, PRODUCT_ADJECTIVES)} ${pick(rng, PRODUCT_NOUNS)} ${between(rng, 1, 999)}`.slice(0, 250),
      description: 'Producto sintetico generado por la simulacion masiva de la Unidad 3.',
      current_price: money(between(rng, 2500, 450000) / 100),
      current_stock: between(rng, 0, 500),
      status: true,
      seller_id: sellerId,
      category_id: pick(rng, categories).ID
    });
  }

  const ids = [];
  let relations = 0;
  for (const group of chunk(products, batchSize)) {
    const created = await pg.withTransaction(async (client) => {
      const productParams = [];
      const productValues = group.map((row, index) => {
        const base = index * 6;
        productParams.push(row.SKU, row.name, row.description, row.current_price, row.current_stock, row.status);
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`;
      });
      const productResult = await client.query(
        `INSERT INTO "tb_products"
           ("SKU", "name", "description", "current_price", "current_stock", "status", "creation_date", "last_update")
         VALUES ${productValues.join(', ')}
         RETURNING "ID", "SKU"`,
        productParams
      );
      const bySku = new Map(productResult.rows.map((row) => [row.SKU, row.ID]));

      const ownerParams = [];
      const categoryParams = [];
      const ownerValues = [];
      const categoryValues = [];
      group.forEach((row, index) => {
        const productId = bySku.get(row.SKU);
        const ownerBase = index * 2;
        ownerParams.push(row.seller_id, productId);
        ownerValues.push(`($${ownerBase + 1}, $${ownerBase + 2}, 'Owner', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`);
        const categoryBase = index * 2;
        categoryParams.push(productId, row.category_id);
        categoryValues.push(`($${categoryBase + 1}, $${categoryBase + 2}, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`);
        ids.push(productId);
        relations += 1;
      });

      await client.query(
        `INSERT INTO "tbd_products_users"
           ("user_ID", "product_ID", "type_ownership", "status", "avalaible_date", "creation_date", "last_update")
         VALUES ${ownerValues.join(', ')}`,
        ownerParams
      );
      await client.query(
        `INSERT INTO "tbd_products_categories"
           ("product_Id", "category_Id", "status", "creation_date", "last_update")
         VALUES ${categoryValues.join(', ')}
         ON CONFLICT ("product_Id", "category_Id") DO NOTHING`,
        categoryParams
      );
      return productResult.rows.map((row) => row.ID);
    });
    if (!created.length) {
      // Sin filas insertadas no hay nada que registrar para este lote.
      continue;
    }
  }

  await audit.sqlEvent({
    table: 'tb_products',
    operation: 'Create',
    description: `Simulacion: ${count} productos creados con vendedor y categoria`,
    after: { job_id: jobId, products: count, relations, first_id: ids[0] || null, last_id: ids[ids.length - 1] || null },
    source: 'simulation'
  });

  return {
    products: count,
    product_seller_links: relations,
    product_category_links: relations,
    sample_ids: ids.slice(0, 5)
  };
}

/* ---------------------------------------------------------------------------
 * Pedidos
 * ------------------------------------------------------------------------- */

async function buyerColumnAvailable() {
  try {
    await pg.query('SELECT "buyer_ID" FROM "tb_buyer_orders" LIMIT 0');
    return true;
  } catch (_) {
    return false;
  }
}

async function generateOrders(params, actor, jobId) {
  const { count, seed } = params;
  const rng = makeRandom(seed);
  const batchSize = params.batch_size || 100;

  if (!(await buyerColumnAvailable())) {
    throw unprocessable('Falta aplicar sql/01_api_migration.sql: tb_buyer_orders.buyer_ID no existe');
  }

  const buyersResult = await pg.query(
    `SELECT "ID" FROM "db_users"
      WHERE "status" = true AND "role" IN ('buyer', 'common')
      ORDER BY "ID"`
  );
  if (!buyersResult.rowCount) {
    throw unprocessable('No hay compradores activos. Ejecuta primero POST /api/v1/simulation/users con role=buyer');
  }
  const buyers = buyersResult.rows.map((row) => row.ID);

  const productsResult = await pg.query(
    `SELECT p."ID", p."name", p."current_price", p."current_stock", pu."user_ID" AS seller_id
       FROM "tb_products" p
       JOIN "tbd_products_users" pu ON pu."product_ID" = p."ID" AND pu."status" = true
      WHERE p."status" = true
      ORDER BY p."ID"`
  );
  if (!productsResult.rowCount) {
    throw unprocessable('No hay productos activos con vendedor. Ejecuta primero POST /api/v1/simulation/products');
  }
  const bySeller = new Map();
  for (const product of productsResult.rows) {
    if (!bySeller.has(product.seller_id)) bySeller.set(product.seller_id, []);
    bySeller.get(product.seller_id).push(product);
  }
  const sellers = [...bySeller.keys()];

  const specs = [];
  for (let i = 0; i < count; i += 1) {
    const sellerId = pick(rng, sellers);
    const pool = bySeller.get(sellerId);
    const buyerId = pick(rng, buyers);
    const itemCount = Math.min(pool.length, between(rng, 1, 4));
    const chosen = [];
    const used = new Set();
    while (chosen.length < itemCount) {
      const product = pick(rng, pool);
      if (used.has(product.ID)) continue;
      used.add(product.ID);
      chosen.push(product);
    }
    const items = chosen.map((product) => {
      const quantity = between(rng, 1, 3);
      return {
        product_id: product.ID,
        name: product.name,
        quantity,
        unit_price: money(product.current_price),
        subtotal: money(product.current_price * quantity)
      };
    });
    const subtotal = money(items.reduce((total, item) => total + item.subtotal, 0));
    specs.push({
      seller_id: sellerId,
      buyer_id: buyerId,
      subtotal,
      shipping_cost: money(between(rng, 0, 25000) / 100),
      fulfillment_status: weightedStatus(rng),
      creation_date: daysAgo(rng, 150),
      items
    });
  }

  const ids = [];
  for (const group of chunk(specs, batchSize)) {
    const created = await pg.withTransaction(async (client) => {
      const orderIds = [];
      for (const spec of group) {
        const orderResult = await client.query(
          `INSERT INTO "tb_buyer_orders"
             ("seller_ID", "buyer_ID", "subtotal", "shipping_cost", "fulfillment_status",
              "status", "creation_date", "last_update")
           VALUES ($1, $2, $3, $4, $5, true, $6, $6)
           RETURNING "ID"`,
          [spec.seller_id, spec.buyer_id, spec.subtotal, spec.shipping_cost, spec.fulfillment_status, spec.creation_date]
        );
        const orderId = orderResult.rows[0].ID;
        orderIds.push(orderId);

        const itemParams = [];
        const itemValues = spec.items.map((item, index) => {
          const base = index * 7;
          itemParams.push(orderId, item.product_id, spec.seller_id, item.name, item.quantity, item.unit_price, item.subtotal);
          return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, CURRENT_TIMESTAMP)`;
        });
        await client.query(
          `INSERT INTO "tbd_order_items"
             ("seller_order_ID", "product_ID", "provider_ID", "product_name",
              "quantity", "unit_price", "subtotal", "creation_date")
           VALUES ${itemValues.join(', ')}`,
          itemParams
        );

        for (const item of spec.items) {
          await client.query(
            `UPDATE "tb_products"
                SET "current_stock" = GREATEST("current_stock" - $1, 0),
                    "last_update" = CURRENT_TIMESTAMP
              WHERE "ID" = $2`,
            [item.quantity, item.product_id]
          );
        }
      }
      return orderIds;
    });
    ids.push(...created);
  }

  await audit.sqlEvent({
    table: 'tb_buyer_orders',
    operation: 'Create',
    description: `Simulacion: ${count} pedidos con detalle y descuento de existencias`,
    after: { job_id: jobId, orders: count, first_id: ids[0] || null, last_id: ids[ids.length - 1] || null },
    source: 'simulation'
  });

  return {
    orders: count,
    order_items: specs.reduce((total, spec) => total + spec.items.length, 0),
    sample_ids: ids.slice(0, 5)
  };
}

/* ---------------------------------------------------------------------------
 * Domicilios (Mongo + espejo SQL)
 * ------------------------------------------------------------------------- */

async function generateAddresses(params, actor, jobId) {
  const { count, seed } = params;
  const rng = makeRandom(seed);
  const batchSize = params.batch_size || 100;

  const db = await mongo.getDb();
  if (!db) throw unavailable('MongoDB no esta disponible para crear domicilios simulados');

  const usersResult = await pg.query(
    `SELECT "ID", "email", "nick" FROM "db_users"
      WHERE "status" = true AND "role" IN ('buyer', 'common', 'seller')
      ORDER BY "ID"`
  );
  if (!usersResult.rowCount) {
    throw unprocessable('No hay usuarios activos para asociar domicilios. Ejecuta primero /simulation/users');
  }
  const users = usersResult.rows;
  const col = db.collection(mongo.COLLECTIONS.addresses);

  const addresses = [];
  for (let i = 0; i < count; i += 1) {
    const user = pick(rng, users);
    const [city, state, postal] = pick(rng, CITIES);
    addresses.push({
      user_id: user.ID,
      address_label: pick(rng, ['Casa', 'Oficina', 'Casa de un familiar', 'Bodega']),
      recipient_name: `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`,
      recipient_phone: `+52${between(rng, 1000000000, 9999999999)}`,
      street: pick(rng, STREETS),
      exterior_number: String(between(rng, 1, 999)),
      interior_number: rng() < 0.3 ? String(between(rng, 1, 50)) : null,
      neighborhood: pick(rng, NEIGHBORHOODS),
      city,
      state,
      country: 'MX',
      postal_code: postal,
      references: rng() < 0.4 ? 'Porton negro, timbre a la derecha.' : null,
      delivery_instructions: rng() < 0.3 ? 'Entregar por la tarde.' : null,
      latitude: money(19.0 + rng() * 4),
      longitude: money(-99.5 + rng() * 4),
      is_default: i % 7 === 0
    });
  }

  let mirrored = 0;
  for (const group of chunk(addresses, batchSize)) {
    const sqlIds = await pg.withTransaction(async (client) => {
      const ids = [];
      for (const row of group) {
        const result = await client.query(
          `INSERT INTO "tb_user_addresses"
             ("user_ID", "address_label", "recipient_name", "recipient_phone",
              "delivery_instructions", "latitude", "longitude", "is_default",
              "status", "creation_date", "last_update")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
           RETURNING "ID"`,
          [
            row.user_id,
            row.address_label,
            row.recipient_name,
            row.recipient_phone,
            row.delivery_instructions,
            row.latitude,
            row.longitude,
            row.is_default
          ]
        );
        ids.push(result.rows[0].ID);
      }
      return ids;
    });

    const now = new Date();
    const docs = group.map((row, index) => ({
      ...row,
      status: 'active',
      created_at: now,
      updated_at: now,
      created_by: actor.id,
      sql_address_id: sqlIds[index]
    }));

    try {
      await col.insertMany(docs, { ordered: true });
      mirrored += docs.length;
    } catch (error) {
      await pg
        .query('DELETE FROM "tb_user_addresses" WHERE "ID" = ANY($1::bigint[])', [sqlIds])
        .catch(() => {});
      throw error;
    }

    await audit.nosqlEvent({
      collection: mongo.COLLECTIONS.addresses,
      operation: 'Create',
      recordId: jobId,
      jobId,
      description: `Simulacion: ${docs.length} domicilios creados en MongoDB y espejo SQL`,
      source: 'simulation',
      after: { count: docs.length, user_ids: [...new Set(docs.map((doc) => doc.user_id))].slice(0, 10) }
    });
  }

  await audit.sqlEvent({
    table: 'tb_user_addresses',
    operation: 'Create',
    description: `Simulacion: ${mirrored} domicilios espejo creados`,
    after: { job_id: jobId, addresses: mirrored },
    source: 'simulation'
  });

  return { addresses: mirrored, address_mirrors: mirrored };
}

/* ---------------------------------------------------------------------------
 * Resenas (Mongo)
 * ------------------------------------------------------------------------- */

async function deliveredPairs() {
  try {
    const result = await pg.query(
      `SELECT DISTINCT o."buyer_ID" AS user_id, oi."product_ID" AS product_id
         FROM "tbd_order_items" oi
         JOIN "tb_buyer_orders" o ON o."ID" = oi."seller_order_ID"
        WHERE o."fulfillment_status" = 'Delivered'`
    );
    return new Set(result.rows.map((row) => `${row.product_id}:${row.user_id}`));
  } catch (_) {
    return new Set();
  }
}

async function generateReviews(params, actor, jobId) {
  const { count, seed } = params;
  const rng = makeRandom(seed);
  const batchSize = params.batch_size || 100;

  const db = await mongo.getDb();
  if (!db) throw unavailable('MongoDB no esta disponible para crear resenas simuladas');

  const usersResult = await pg.query(
    `SELECT "ID" FROM "db_users"
      WHERE "status" = true AND "role" IN ('buyer', 'common', 'seller')
      ORDER BY "ID"`
  );
  const productsResult = await pg.query(
    'SELECT "ID" FROM "tb_products" WHERE "status" = true ORDER BY "ID"'
  );
  if (!usersResult.rowCount || !productsResult.rowCount) {
    throw unprocessable('Se requieren usuarios y productos activos para simular resenas');
  }
  const users = usersResult.rows.map((row) => row.ID);
  const products = productsResult.rows.map((row) => row.ID);

  const col = db.collection(mongo.COLLECTIONS.reviews);
  const existing = await col
    .find({}, { projection: { product_id: 1, user_id: 1, status: 1 } })
    .toArray();
  const used = new Set(existing.map((doc) => `${doc.product_id}:${doc.user_id}`));
  const verified = await deliveredPairs();

  const docs = [];
  let attempts = 0;
  while (docs.length < count && attempts < count * 10) {
    attempts += 1;
    const productId = pick(rng, products);
    const userId = pick(rng, users);
    const key = `${productId}:${userId}`;
    if (used.has(key)) continue;
    used.add(key);
    const created = daysAgo(rng, 120);
    docs.push({
      product_id: productId,
      user_id: userId,
      rating: between(rng, 1, 5),
      title: pick(rng, REVIEW_TITLES),
      comment: pick(rng, REVIEW_COMMENTS),
      verified_purchase: verified.has(key),
      status: 'active',
      created_at: created,
      updated_at: created
    });
  }

  let inserted = 0;
  for (const group of chunk(docs, batchSize)) {
    await col.insertMany(group, { ordered: true });
    inserted += group.length;
    await audit.nosqlEvent({
      collection: mongo.COLLECTIONS.reviews,
      operation: 'Create',
      recordId: jobId,
      jobId,
      description: `Simulacion: ${group.length} resenas creadas`,
      source: 'simulation',
      after: { count: group.length, product_ids: [...new Set(group.map((doc) => doc.product_id))].slice(0, 10) }
    });
  }

  return {
    reviews: inserted,
    skipped_duplicates: count - inserted,
    verified_reviews: docs.filter((doc) => doc.verified_purchase).length
  };
}

/* ---------------------------------------------------------------------------
 * Seguimiento (Mongo)
 * ------------------------------------------------------------------------- */

function trackingEventsFor(order, rng) {
  const sequence = TRACKING_SEQUENCE[order.fulfillment_status] || ['PENDIENTE'];
  let occurred = addHours(new Date(order.creation_date), between(rng, 1, 6));
  return sequence.map((status) => {
    const event = {
      status,
      description: TRACKING_DESCRIPTIONS[status],
      location: `${pick(rng, CITIES)[0]}, ${pick(rng, CITIES)[1]}`,
      occurred_at: occurred,
      actor_id: null,
      actor_role: 'simulation',
      created_at: new Date()
    };
    occurred = addHours(occurred, between(rng, 6, 36));
    return event;
  });
}

async function generateTracking(params, actor, jobId) {
  const { count, seed } = params;
  const rng = makeRandom(seed);
  const batchSize = params.batch_size || 100;

  const db = await mongo.getDb();
  if (!db) throw unavailable('MongoDB no esta disponible para crear seguimientos simulados');

  const ordersResult = await pg.query(
    `SELECT "ID", "fulfillment_status", "creation_date"
       FROM "tb_buyer_orders"
      WHERE "status" = true
      ORDER BY "ID" DESC`
  );
  if (!ordersResult.rowCount) {
    throw unprocessable('No hay pedidos para simular seguimientos. Ejecuta primero /simulation/orders');
  }
  const col = db.collection(mongo.COLLECTIONS.tracking);
  const active = new Set(
    (await col.distinct('order_id', { status: 'active' })).map((value) => Number(value))
  );
  const available = ordersResult.rows.filter((order) => !active.has(Number(order.ID)));
  if (!available.length) {
    throw unprocessable('Todos los pedidos ya tienen seguimiento activo');
  }

  const chosen = [];
  const used = new Set();
  while (chosen.length < Math.min(count, available.length)) {
    const order = pick(rng, available);
    if (used.has(order.ID)) continue;
    used.add(order.ID);
    chosen.push(order);
  }

  const now = new Date();
  const docs = chosen.map((order) => {
    const events = trackingEventsFor(order, rng);
    return {
      order_id: Number(order.ID),
      shipment_id: null,
      carrier: pick(rng, CARRIERS),
      tracking_number: `TRK-${runTag(seed).toUpperCase()}-${order.ID}`,
      current_status: events[events.length - 1].status,
      events,
      status: 'active',
      created_at: now,
      updated_at: now,
      created_by: actor.id
    };
  });

  let inserted = 0;
  for (const group of chunk(docs, batchSize)) {
    await col.insertMany(group, { ordered: true });
    inserted += group.length;
    await audit.nosqlEvent({
      collection: mongo.COLLECTIONS.tracking,
      operation: 'Create',
      recordId: jobId,
      jobId,
      description: `Simulacion: ${group.length} seguimientos creados`,
      source: 'simulation',
      after: { count: group.length, order_ids: group.map((doc) => doc.order_id).slice(0, 10) }
    });
  }

  return { shipment_tracking: inserted, events: docs.reduce((total, doc) => total + doc.events.length, 0) };
}

/* ---------------------------------------------------------------------------
 * Simulacion completa
 * ------------------------------------------------------------------------- */

async function generateFull(params, actor, jobId) {
  const created = {};
  const errors = [];

  if (params.users > 0) {
    Object.assign(created, await generateUsers({ ...params, count: params.users, role: undefined }, actor, jobId, { roleMix: true }));
  }
  if (params.products > 0) {
    try {
      Object.assign(created, await generateProducts({ ...params, count: params.products }, actor, jobId));
    } catch (error) {
      errors.push({ step: 'products', message: error.message });
      throw error;
    }
  }
  if (params.orders > 0) {
    try {
      Object.assign(created, await generateOrders({ ...params, count: params.orders }, actor, jobId));
    } catch (error) {
      errors.push({ step: 'orders', message: error.message });
      throw error;
    }
  }
  if (params.addresses > 0) {
    Object.assign(created, await generateAddresses({ ...params, count: params.addresses }, actor, jobId));
  }
  if (params.reviews > 0) {
    Object.assign(created, await generateReviews({ ...params, count: params.reviews }, actor, jobId));
  }
  if (params.tracking > 0) {
    Object.assign(created, await generateTracking({ ...params, count: params.tracking }, actor, jobId));
  }
  if (errors.length) created.errors = errors.length;
  return created;
}

/* ---------------------------------------------------------------------------
 * Estadisticas y jobs
 * ------------------------------------------------------------------------- */

async function statistics(actor) {
  assertSuperadmin(actor);

  const [users, roles, products, categories, orders, orderStatuses, items, addresses, logs] = await Promise.all([
    pg.query('SELECT COUNT(*)::int AS total FROM "db_users"'),
    pg.query('SELECT "role", COUNT(*)::int AS total FROM "db_users" GROUP BY "role" ORDER BY "role"'),
    pg.query('SELECT COUNT(*)::int AS total, COALESCE(SUM("current_stock"), 0)::int AS stock FROM "tb_products" WHERE "status" = true'),
    pg.query('SELECT COUNT(*)::int AS total FROM "tbc_categories" WHERE "status" = true'),
    pg.query('SELECT COUNT(*)::int AS total FROM "tb_buyer_orders"'),
    pg.query('SELECT "fulfillment_status", COUNT(*)::int AS total FROM "tb_buyer_orders" GROUP BY "fulfillment_status" ORDER BY "fulfillment_status"'),
    pg.query('SELECT COUNT(*)::int AS total FROM "tbd_order_items"'),
    pg.query('SELECT COUNT(*)::int AS total FROM "tb_user_addresses" WHERE "status" = true'),
    pg.query('SELECT COUNT(*)::int AS total FROM "tb_logs"')
  ]);

  const result = {
    generated_at: new Date().toISOString(),
    sql: {
      users: users.rows[0].total,
      users_by_role: Object.fromEntries(roles.rows.map((row) => [row.role || 'sin_rol', row.total])),
      products: products.rows[0].total,
      stock_units: products.rows[0].stock,
      categories: categories.rows[0].total,
      orders: orders.rows[0].total,
      orders_by_status: Object.fromEntries(orderStatuses.rows.map((row) => [row.fulfillment_status, row.total])),
      order_items: items.rows[0].total,
      address_mirrors: addresses.rows[0].total,
      audit_events: logs.rows[0].total
    },
    nosql: { status: 'up' },
    jobs: [...jobs.values()].slice(-10).reverse(),
    invalid_references: {}
  };

  try {
    const db = await mongo.getDb();
    if (!db) throw new Error('MongoDB no disponible');
    const [addressesCount, reviewsCount, trackingCount, logsCount] = await Promise.all([
      db.collection(mongo.COLLECTIONS.addresses).countDocuments({ status: 'active' }),
      db.collection(mongo.COLLECTIONS.reviews).countDocuments({ status: 'active' }),
      db.collection(mongo.COLLECTIONS.tracking).countDocuments({ status: 'active' }),
      db.collection(mongo.COLLECTIONS.logs).estimatedDocumentCount()
    ]);
    result.nosql = {
      status: 'up',
      addresses: addressesCount,
      reviews: reviewsCount,
      shipment_tracking: trackingCount,
      logs: logsCount
    };

    const addressUsers = (await db.collection(mongo.COLLECTIONS.addresses).distinct('user_id')).map(Number);
    const reviewUsers = (await db.collection(mongo.COLLECTIONS.reviews).distinct('user_id')).map(Number);
    const reviewProducts = (await db.collection(mongo.COLLECTIONS.reviews).distinct('product_id')).map(Number);
    const trackingOrders = (await db.collection(mongo.COLLECTIONS.tracking).distinct('order_id')).map(Number);

    const [orphanAddresses, orphanReviewUsers, orphanReviewProducts, orphanTracking] = await Promise.all([
      pg.query(
        `SELECT COUNT(*)::int AS total FROM unnest($1::int[]) AS u
          WHERE NOT EXISTS (SELECT 1 FROM "db_users" WHERE "ID" = u)`,
        [addressUsers]
      ),
      pg.query(
        `SELECT COUNT(*)::int AS total FROM unnest($1::int[]) AS u
          WHERE NOT EXISTS (SELECT 1 FROM "db_users" WHERE "ID" = u)`,
        [reviewUsers]
      ),
      pg.query(
        `SELECT COUNT(*)::int AS total FROM unnest($1::int[]) AS p
          WHERE NOT EXISTS (SELECT 1 FROM "tb_products" WHERE "ID" = p)`,
        [reviewProducts]
      ),
      pg.query(
        `SELECT COUNT(*)::int AS total FROM unnest($1::int[]) AS o
          WHERE NOT EXISTS (SELECT 1 FROM "tb_buyer_orders" WHERE "ID" = o)`,
        [trackingOrders]
      )
    ]);
    result.invalid_references = {
      addresses_without_user: orphanAddresses.rows[0].total,
      review_users_without_user: orphanReviewUsers.rows[0].total,
      reviews_without_product: orphanReviewProducts.rows[0].total,
      tracking_without_order: orphanTracking.rows[0].total
    };
  } catch (error) {
    result.nosql = { status: 'unavailable', warning: error.message };
  }

  return result;
}

async function getJob(jobId, actor) {
  assertSuperadmin(actor);
  const job = jobs.get(jobId);
  if (job) return job;
  try {
    const db = await mongo.getDb();
    if (!db) throw new Error('MongoDB no disponible');
    const doc = await db
      .collection(mongo.COLLECTIONS.logs)
      .findOne({ job_id: jobId, collection: 'simulation' }, { sort: { occurred_at: -1 } });
    if (doc && doc.after) return doc.after;
  } catch (_) {
    /* se responde 404 con el mensaje generico */
  }
  throw notFound('Trabajo de simulacion no encontrado');
}

/* ---------------------------------------------------------------------------
 * Esquemas de entrada
 * ------------------------------------------------------------------------- */

const seedField = z.coerce.number().int().min(0).max(2147483647).optional();
const batchField = z.coerce.number().int().min(1).max(MAX_BATCH).optional();
const countField = z.coerce.number().int().min(1).max(MAX_COUNT);

const usersSchema = z
  .object({
    count: countField,
    role: z.enum(REAL_ROLES).optional(),
    status: z.boolean().optional(),
    seed: seedField,
    batch_size: batchField
  })
  .strict();

const productsSchema = z.object({ count: countField, seed: seedField, batch_size: batchField }).strict();
const ordersSchema = z.object({ count: countField, seed: seedField, batch_size: batchField }).strict();
const addressesSchema = z.object({ count: countField, seed: seedField, batch_size: batchField }).strict();
const reviewsSchema = z.object({ count: countField, seed: seedField, batch_size: batchField }).strict();
const trackingSchema = z.object({ count: countField, seed: seedField, batch_size: batchField }).strict();

const optionalCount = z.coerce.number().int().min(0).max(MAX_COUNT).optional();
const fullSchema = z
  .object({
    users: optionalCount,
    products: optionalCount,
    orders: optionalCount,
    addresses: optionalCount,
    reviews: optionalCount,
    tracking: optionalCount,
    seed: seedField,
    batch_size: batchField
  })
  .strict();

function normalizeBody(payload) {
  const body = { ...(payload || {}) };
  if (body.batchSize !== undefined && body.batch_size === undefined) body.batch_size = body.batchSize;
  delete body.batchSize;
  return body;
}

function fullParams(payload) {
  const data = parse(fullSchema, normalizeBody(payload), 'Parametros de simulacion invalidos');
  const params = {
    users: data.users || 0,
    products: data.products || 0,
    orders: data.orders || 0,
    addresses: data.addresses || 0,
    reviews: data.reviews || 0,
    tracking: data.tracking || 0,
    seed: data.seed,
    batch_size: data.batch_size || 100
  };
  const total = params.users + params.products + params.orders + params.addresses + params.reviews + params.tracking;
  if (total === 0) throw unprocessable('Indica al menos una cantidad mayor que cero');
  return params;
}

/* ---------------------------------------------------------------------------
 * API publica del servicio
 * ------------------------------------------------------------------------- */

function simulateUsers(payload, actor) {
  const params = parse(usersSchema, normalizeBody(payload), 'Parametros de usuarios invalidos');
  return runJob('users', params, actor, (data, currentActor, jobId) =>
    generateUsers(data, currentActor, jobId, { roleMix: false })
  );
}

function simulateProducts(payload, actor) {
  const params = parse(productsSchema, normalizeBody(payload), 'Parametros de productos invalidos');
  return runJob('products', params, actor, generateProducts);
}

function simulateOrders(payload, actor) {
  const params = parse(ordersSchema, normalizeBody(payload), 'Parametros de pedidos invalidos');
  return runJob('orders', params, actor, generateOrders);
}

function simulateAddresses(payload, actor) {
  const params = parse(addressesSchema, normalizeBody(payload), 'Parametros de domicilios invalidos');
  return runJob('addresses', params, actor, generateAddresses);
}

function simulateReviews(payload, actor) {
  const params = parse(reviewsSchema, normalizeBody(payload), 'Parametros de resenas invalidos');
  return runJob('reviews', params, actor, generateReviews);
}

function simulateTracking(payload, actor) {
  const params = parse(trackingSchema, normalizeBody(payload), 'Parametros de seguimiento invalidos');
  return runJob('shipment-tracking', params, actor, generateTracking);
}

function simulateFull(payload, actor) {
  const params = fullParams(payload);
  return runJob('full', params, actor, generateFull);
}

module.exports = {
  simulateUsers,
  simulateProducts,
  simulateOrders,
  simulateAddresses,
  simulateReviews,
  simulateTracking,
  simulateFull,
  getJob,
  statistics,
  MAX_COUNT,
  MAX_BATCH
};
