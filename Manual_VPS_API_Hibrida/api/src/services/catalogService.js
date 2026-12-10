'use strict';

const { z } = require('zod');
const pg = require('../db/postgres');
const repo = require('../db/repo');
const audit = require('../lib/audit');
const { parse } = require('../lib/validate');
const nosql = require('./nosqlService');
const {
  assertAuthenticated,
  assertProductManager,
  isStaff
} = require('../lib/access');
const { forbidden, notFound, conflict, unprocessable } = require('../lib/httpError');
const { isAdmin } = require('../config/roles');

const OWNERSHIP_TYPES = ['Owner', 'Reseller', 'Distributor'];
const PRODUCT_MANAGER_ROLES = ['superadmin', 'admin', 'seller', 'support'];

const productCreateSchema = z
  .object({
    SKU: z.string().trim().min(1).max(50),
    name: z.string().trim().min(1).max(250),
    description: z.string().trim().max(5000).optional(),
    current_price: z.coerce.number().min(0).max(99999999),
    current_stock: z.coerce.number().int().min(0).max(100000000),
    status: z.boolean().optional(),
    seller_id: z.coerce.number().int().positive().optional(),
    category_ids: z.array(z.coerce.number().int().positive()).min(1).max(50),
    type_ownership: z.enum(OWNERSHIP_TYPES).optional()
  })
  .strict();

const productUpdateSchema = z
  .object({
    SKU: z.string().trim().min(1).max(50).optional(),
    name: z.string().trim().min(1).max(250).optional(),
    description: z.string().trim().max(5000).optional(),
    current_price: z.coerce.number().min(0).max(99999999).optional(),
    current_stock: z.coerce.number().int().min(0).max(100000000).optional(),
    status: z.boolean().optional(),
    category_ids: z.array(z.coerce.number().int().positive()).min(1).max(50).optional()
  })
  .strict();

const categoryCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).optional(),
    sup_id_category: z.coerce.number().int().positive().nullable().optional(),
    status: z.boolean().optional()
  })
  .strict();

const categoryUpdateSchema = categoryCreateSchema.partial();

const sellerAssignSchema = z
  .object({
    user_ID: z.coerce.number().int().positive(),
    type_ownership: z.enum(OWNERSHIP_TYPES).optional(),
    avalaible_date: z.coerce.date().optional()
  })
  .strict();

async function listProducts(options = {}) {
  const page = Math.max(Number(options.page) || 1, 1);
  const limit = Math.min(Math.max(Number(options.limit) || 20, 1), 100);
  const offset = (page - 1) * limit;
  const params = [];
  const clauses = [];

  const includeInactive = Boolean(options.includeInactive);
  if (!includeInactive) clauses.push('p."status" = true');
  if (options.status !== undefined) {
    params.push(options.status);
    clauses.push(`p."status" = $${params.length}`);
  }
  if (options.SKU) {
    params.push(options.SKU);
    clauses.push(`p."SKU" = $${params.length}`);
  }
  if (options.seller_id) {
    params.push(Number(options.seller_id));
    clauses.push(
      `EXISTS (SELECT 1 FROM "tbd_products_users" pu WHERE pu."product_ID" = p."ID" AND pu."user_ID" = $${params.length} AND pu."status" = true)`
    );
  }
  if (options.category_id) {
    params.push(Number(options.category_id));
    clauses.push(
      `EXISTS (SELECT 1 FROM "tbd_products_categories" pc WHERE pc."product_Id" = p."ID" AND pc."category_Id" = $${params.length} AND pc."status" = true)`
    );
  }
  if (options.min_price !== undefined) {
    params.push(Number(options.min_price));
    clauses.push(`p."current_price" >= $${params.length}`);
  }
  if (options.max_price !== undefined) {
    params.push(Number(options.max_price));
    clauses.push(`p."current_price" <= $${params.length}`);
  }
  if (options.q) {
    params.push(`%${String(options.q).replace(/[%_]/g, '\\$&')}%`);
    clauses.push(`(p."name" ILIKE $${params.length} OR p."description" ILIKE $${params.length} OR p."SKU" ILIKE $${params.length})`);
  }

  const orderable = { ID: 'p."ID"', name: 'p."name"', current_price: 'p."current_price"', current_stock: 'p."current_stock"', creation_date: 'p."creation_date"' };
  const orderColumn = orderable[options.order] || orderable.ID;
  const direction = String(options.direction || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const sql = `SELECT p.* FROM "tb_products" p ${where} ORDER BY ${orderColumn} ${direction} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
  const countSql = `SELECT COUNT(*)::int AS total FROM "tb_products" p ${where}`;

  const [rows, count] = await Promise.all([
    pg.query(sql, [...params, limit, offset]),
    pg.query(countSql, params)
  ]);
  return {
    data: rows.rows,
    meta: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) || 0 }
  };
}

async function findProduct(id) {
  const result = await pg.query('SELECT * FROM "tb_products" WHERE "ID" = $1 LIMIT 1', [id]);
  return result.rows[0] || null;
}

async function getProduct(id) {
  const product = await findProduct(id);
  if (!product) throw notFound('Producto no encontrado');
  const [categories, sellers] = await Promise.all([listProductCategories(id), listProductSellers(id)]);
  return { ...product, categories, sellers };
}

async function listProductCategories(productId, client = null) {
  const runner = client || pg;
  const result = await runner.query(
    `SELECT c.* FROM "tbc_categories" c
       JOIN "tbd_products_categories" pc ON pc."category_Id" = c."ID"
      WHERE pc."product_Id" = $1 AND pc."status" = true
      ORDER BY c."name"`,
    [productId]
  );
  return result.rows;
}

async function listProductSellers(productId, client = null) {
  const runner = client || pg;
  const result = await runner.query(
    `SELECT pu."user_ID", pu."type_ownership", pu."avalaible_date", pu."status",
            u."nick", u."email"
       FROM "tbd_products_users" pu
       JOIN "db_users" u ON u."ID" = pu."user_ID"
      WHERE pu."product_ID" = $1 AND pu."status" = true
      ORDER BY pu."type_ownership", pu."user_ID"`,
    [productId]
  );
  return result.rows;
}

async function validateCategories(categoryIds, client = null) {
  const runner = client || pg;
  const result = await runner.query(
    'SELECT "ID" FROM "tbc_categories" WHERE "ID" = ANY($1::int[]) AND "status" = true',
    [categoryIds]
  );
  const found = new Set(result.rows.map((row) => row.ID));
  const missing = categoryIds.filter((id) => !found.has(id));
  if (missing.length) throw unprocessable('Una o mas categorias no existen o estan inactivas', { missing });
}

async function createProduct(payload, actor) {
  assertAuthenticated(actor);
  if (!PRODUCT_MANAGER_ROLES.includes(actor.role)) {
    throw forbidden('Solo seller, admin, superadmin o support pueden crear productos');
  }
  const data = parse(productCreateSchema, payload, 'Producto invalido');

  let sellerId = data.seller_id;
  if (!sellerId) sellerId = actor.id;
  if (actor.role === 'seller' && sellerId !== actor.id) {
    throw forbidden('Un seller solo puede crear productos a su nombre');
  }
  if (actor.role !== 'seller' && sellerId !== actor.id && !['admin', 'superadmin', 'support'].includes(actor.role)) {
    throw forbidden('No puedes asignar el producto a otro vendedor');
  }

  const owner = await pg.query(
    `SELECT "ID", "role", "status" FROM "db_users" WHERE "ID" = $1 LIMIT 1`,
    [sellerId]
  );
  if (!owner.rowCount) throw notFound('El vendedor indicado no existe');
  if (owner.rows[0].status === false) throw conflict('El vendedor indicado esta inactivo');

  await validateCategories(data.category_ids);

  return pg.withTransaction(async (client) => {
    const productResult = await client.query(
      `INSERT INTO "tb_products"
         ("SKU", "name", "description", "current_price", "current_stock", "status", "creation_date", "last_update")
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        data.SKU,
        data.name,
        data.description || null,
        data.current_price,
        data.current_stock,
        data.status === undefined ? true : data.status
      ]
    );
    const product = productResult.rows[0];

    await client.query(
      `INSERT INTO "tbd_products_users"
         ("user_ID", "product_ID", "type_ownership", "status", "avalaible_date", "creation_date", "last_update")
       VALUES ($1, $2, $3, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [sellerId, product.ID, data.type_ownership || 'Owner']
    );

    for (const categoryId of [...new Set(data.category_ids)]) {
      await client.query(
        `INSERT INTO "tbd_products_categories" ("product_Id", "category_Id", "status", "creation_date", "last_update")
         VALUES ($1, $2, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT ("product_Id", "category_Id") DO UPDATE SET "status" = true, "last_update" = CURRENT_TIMESTAMP`,
        [product.ID, categoryId]
      );
    }

    await audit.sqlEvent({
      table: 'tb_products',
      operation: 'Create',
      recordId: product.ID,
      description: `Alta de producto ${product.SKU} para el vendedor ${sellerId}`,
      after: product,
      client
    });

    return {
      ...product,
      categories: await listProductCategories(product.ID, client),
      sellers: await listProductSellers(product.ID, client)
    };
  });
}

async function updateProduct(id, payload, actor) {
  assertAuthenticated(actor);
  await assertProductManager(actor, id);
  const data = parse(productUpdateSchema, payload, 'Producto invalido');
  const { category_ids: categoryIds, ...fields } = data;
  if (categoryIds) await validateCategories(categoryIds);

  return pg.withTransaction(async (client) => {
    let product = await findProduct(id);
    if (!product) throw notFound('Producto no encontrado');

    if (Object.keys(fields).length) {
      const result = await repo.update('tb_products', id, fields, { client });
      product = result.after;
    }
    if (categoryIds) {
      await client.query('DELETE FROM "tbd_products_categories" WHERE "product_Id" = $1', [id]);
      for (const categoryId of [...new Set(categoryIds)]) {
        await client.query(
          `INSERT INTO "tbd_products_categories" ("product_Id", "category_Id", "status", "creation_date", "last_update")
           VALUES ($1, $2, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [id, categoryId]
        );
      }
    }
    return {
      ...product,
      categories: await listProductCategories(id, client),
      sellers: await listProductSellers(id, client)
    };
  });
}

async function deleteProduct(id, actor) {
  assertAuthenticated(actor);
  await assertProductManager(actor, id);
  const product = await findProduct(id);
  if (!product) throw notFound('Producto no encontrado');
  const row = await repo.remove('tb_products', id);
  return { id: row.ID, status: row.status };
}

async function productDetail(id) {
  const product = await findProduct(id);
  if (!product) throw notFound('Producto no encontrado');
  const [categories, sellers] = await Promise.all([listProductCategories(id), listProductSellers(id)]);

  let reviews = null;
  let summary = { total_reviews: 0, average_rating: null, rating_distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } };
  let warning = null;
  try {
    const [summaryResult, listResult] = await Promise.all([
      nosql.reviewSummary(id),
      nosql.listReviews(id, { limit: 5, direction: 'DESC' })
    ]);
    summary = summaryResult;
    reviews = listResult.data;
  } catch (error) {
    warning = `No se pudieron recuperar las resenas NoSQL: ${error.code || error.message}`;
  }

  return {
    product,
    categories,
    sellers,
    reviews,
    review_summary: summary,
    engines: { sql: 'ok', mongo: warning ? 'unavailable' : 'ok' },
    ...(warning ? { warning } : {})
  };
}

async function addProductSeller(productId, payload, actor) {
  assertAuthenticated(actor);
  await assertProductManager(actor, productId);
  const data = parse(sellerAssignSchema, payload, 'Vendedor invalido');
  if (!isAdmin(actor) && actor.role !== 'support' && data.user_ID !== actor.id) {
    throw forbidden('Un seller solo puede administrar su propia asignacion');
  }
  const user = await pg.query('SELECT "ID" FROM "db_users" WHERE "ID" = $1 LIMIT 1', [data.user_ID]);
  if (!user.rowCount) throw notFound('El usuario indicado no existe');
  const product = await findProduct(productId);
  if (!product) throw notFound('Producto no encontrado');

  const result = await pg.query(
    `INSERT INTO "tbd_products_users"
       ("user_ID", "product_ID", "type_ownership", "status", "avalaible_date", "creation_date", "last_update")
     VALUES ($1, $2, $3, true, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT ("user_ID", "product_ID")
     DO UPDATE SET "type_ownership" = EXCLUDED."type_ownership", "status" = true, "last_update" = CURRENT_TIMESTAMP
     RETURNING *`,
    [data.user_ID, productId, data.type_ownership || 'Reseller', data.avalaible_date || new Date()]
  );

  await audit.sqlEvent({
    table: 'tbd_products_users',
    operation: 'Create',
    recordId: productId,
    description: `Asignacion del producto ${productId} al usuario ${data.user_ID}`,
    after: result.rows[0]
  });
  return result.rows[0];
}

async function removeProductSeller(productId, userId, actor) {
  assertAuthenticated(actor);
  await assertProductManager(actor, productId);
  if (!isAdmin(actor) && actor.role !== 'support' && Number(userId) !== Number(actor.id)) {
    throw forbidden('Un seller solo puede administrar su propia asignacion');
  }
  const row = await repo.removeWhere('tbd_products_users', { user_ID: userId, product_ID: productId });
  return { user_ID: row.user_ID, product_ID: row.product_ID, status: row.status };
}

/* ---------------------------------------------------------------------------
 * Categorias
 * ------------------------------------------------------------------------- */

async function listCategories(options = {}) {
  const filters = {};
  if (options.status !== undefined) filters.status = options.status;
  if (options.sup_id_category !== undefined) filters.sup_id_category = options.sup_id_category;
  const result = await repo.list('tbc_categories', {
    filters,
    q: options.q,
    page: options.page,
    limit: options.limit,
    order: options.order,
    direction: options.direction,
    includeInactive: options.includeInactive
  });
  return result;
}

async function getCategory(id) {
  const row = await repo.find('tbc_categories', id);
  if (!row) throw notFound('Categoria no encontrada');
  return row;
}

async function createCategory(payload, actor) {
  assertAuthenticated(actor);
  if (!['admin', 'superadmin', 'support'].includes(actor.role)) {
    throw forbidden('Solo admin, superadmin o support pueden crear categorias');
  }
  const data = parse(categoryCreateSchema, payload, 'Categoria invalida');
  if (data.sup_id_category) {
    const parent = await repo.find('tbc_categories', data.sup_id_category);
    if (!parent) throw notFound('La categoria superior no existe');
  }
  return repo.create('tbc_categories', { ...data, last_update: new Date() });
}

async function updateCategory(id, payload, actor) {
  assertAuthenticated(actor);
  if (!['admin', 'superadmin', 'support'].includes(actor.role)) {
    throw forbidden('Solo admin, superadmin o support pueden actualizar categorias');
  }
  const data = parse(categoryUpdateSchema, payload, 'Categoria invalida');
  if (data.sup_id_category) {
    if (Number(data.sup_id_category) === Number(id)) throw unprocessable('Una categoria no puede ser su propia categoria superior');
    const parent = await repo.find('tbc_categories', data.sup_id_category);
    if (!parent) throw notFound('La categoria superior no existe');
  }
  const result = await repo.update('tbc_categories', id, data);
  return result.after;
}

async function deleteCategory(id, actor) {
  assertAuthenticated(actor);
  if (!['admin', 'superadmin', 'support'].includes(actor.role)) {
    throw forbidden('Solo admin, superadmin o support pueden dar de baja categorias');
  }
  const row = await repo.remove('tbc_categories', id);
  return { id: row.ID, status: row.status };
}

module.exports = {
  productCreateSchema,
  productUpdateSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  listProducts,
  getProduct,
  findProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  productDetail,
  listProductCategories,
  listProductSellers,
  addProductSeller,
  removeProductSeller,
  listCategories,
  getCategory,
  createCategory,
  updateCategory,
  deleteCategory
};
