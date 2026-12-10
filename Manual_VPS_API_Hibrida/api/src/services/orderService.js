'use strict';

const { z } = require('zod');
const pg = require('../db/postgres');
const audit = require('../lib/audit');
const { parse } = require('../lib/validate');
const nosql = require('./nosqlService');
const {
  assertAuthenticated,
  assertOrderAccess,
  canAccessOrder,
  isStaff,
  loadOrder
} = require('../lib/access');
const {
  badRequest,
  forbidden,
  notFound,
  conflict,
  unprocessable
} = require('../lib/httpError');

const ORDER_STATUSES = ['Pending', 'Accepted', 'Preparing', 'Sent', 'Delivered', 'Canceled', 'Returned'];

const TRANSITIONS = {
  Pending: ['Accepted', 'Canceled'],
  Accepted: ['Preparing', 'Canceled'],
  Preparing: ['Sent', 'Canceled'],
  Sent: ['Delivered', 'Returned'],
  Delivered: ['Returned'],
  Canceled: [],
  Returned: []
};

const TRACKING_BY_STATUS = {
  Pending: 'PENDIENTE',
  Accepted: 'PREPARANDO',
  Preparing: 'PREPARANDO',
  Sent: 'EN_TRANSITO',
  Delivered: 'ENTREGADO',
  Canceled: 'FALLIDO',
  Returned: 'DEVUELTO'
};

const orderItemSchema = z
  .object({
    product_id: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().positive().max(100000),
    provider_id: z.coerce.number().int().positive().optional()
  })
  .strict();

const orderCreateSchema = z
  .object({
    seller_id: z.coerce.number().int().positive().optional(),
    buyer_id: z.coerce.number().int().positive().optional(),
    address_id: z.coerce.number().int().positive().optional(),
    shipping_cost: z.coerce.number().min(0).max(9999999).optional(),
    items: z.array(orderItemSchema).min(1).max(200)
  })
  .strict();

const statusUpdateSchema = z
  .object({
    fulfillment_status: z.enum(ORDER_STATUSES),
    description: z.string().trim().max(500).optional(),
    location: z.string().trim().max(200).optional()
  })
  .strict();

let idempotencySupport = null;
async function hasIdempotencyColumn() {
  if (idempotencySupport !== null) return idempotencySupport;
  try {
    const result = await pg.query(
      `SELECT 1 FROM information_schema.columns
        WHERE table_name = 'tb_buyer_orders' AND column_name = 'idempotency_key' LIMIT 1`
    );
    idempotencySupport = result.rowCount > 0;
  } catch (_) {
    idempotencySupport = false;
  }
  return idempotencySupport;
}

async function listOrders(options, actor) {
  assertAuthenticated(actor);
  const page = Math.max(Number(options.page) || 1, 1);
  const limit = Math.min(Math.max(Number(options.limit) || 20, 1), 100);
  const offset = (page - 1) * limit;
  const params = [];
  const clauses = [];

  if (!isStaff(actor)) {
    if (actor.role === 'seller') {
      params.push(actor.id);
      clauses.push(`o."seller_ID" = $${params.length}`);
    } else {
      params.push(actor.id);
      clauses.push(`o."buyer_ID" = $${params.length}`);
    }
  }
  if (options.status) {
    params.push(options.status);
    clauses.push(`o."fulfillment_status" = $${params.length}`);
  }
  if (options.buyer_id && isStaff(actor)) {
    params.push(Number(options.buyer_id));
    clauses.push(`o."buyer_ID" = $${params.length}`);
  }
  if (options.seller_id && isStaff(actor)) {
    params.push(Number(options.seller_id));
    clauses.push(`o."seller_ID" = $${params.length}`);
  }
  if (options.from) {
    params.push(new Date(options.from));
    clauses.push(`o."creation_date" >= $${params.length}`);
  }
  if (options.to) {
    params.push(new Date(options.to));
    clauses.push(`o."creation_date" <= $${params.length}`);
  }
  if (options.includeInactive !== true) clauses.push('o."status" = true');

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const orderColumn = options.order === 'creation_date' ? 'o."creation_date"' : 'o."ID"';
  const direction = String(options.direction || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const [rows, count] = await Promise.all([
    pg.query(
      `SELECT o.* FROM "tb_buyer_orders" o ${where} ORDER BY ${orderColumn} ${direction} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    ),
    pg.query(`SELECT COUNT(*)::int AS total FROM "tb_buyer_orders" o ${where}`, params)
  ]);

  return {
    data: rows.rows,
    meta: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) || 0 }
  };
}

async function getOrder(id, actor) {
  assertAuthenticated(actor);
  const order = await loadOrder(id);
  assertOrderAccess(actor, order);
  const items = await listOrderItems(id);
  return { ...order, items };
}

async function listOrderItems(orderId, client = null) {
  const runner = client || pg;
  const result = await runner.query(
    `SELECT oi.*, p."SKU", p."name" AS product_catalog_name, p."status" AS product_status
       FROM "tbd_order_items" oi
       LEFT JOIN "tb_products" p ON p."ID" = oi."product_ID"
      WHERE oi."seller_order_ID" = $1
      ORDER BY oi."ID"`,
    [orderId]
  );
  return result.rows;
}

async function resolveProvider(client, productId, providerId) {
  if (providerId) {
    const result = await client.query(
      `SELECT "user_ID", "product_ID", "type_ownership"
         FROM "tbd_products_users"
        WHERE "product_ID" = $1 AND "user_ID" = $2 AND "status" = true
        LIMIT 1`,
      [productId, providerId]
    );
    if (!result.rowCount) {
      throw unprocessable('El proveedor indicado no esta asociado al producto', { product_id: productId, provider_id: providerId });
    }
    return result.rows[0];
  }
  const result = await client.query(
    `SELECT "user_ID", "product_ID", "type_ownership"
       FROM "tbd_products_users"
      WHERE "product_ID" = $1 AND "status" = true
      ORDER BY CASE "type_ownership" WHEN 'Owner' THEN 0 WHEN 'Reseller' THEN 1 ELSE 2 END, "user_ID"
      LIMIT 1`,
    [productId]
  );
  if (!result.rowCount) {
    throw unprocessable('El producto no tiene un vendedor/proveedor activo', { product_id: productId });
  }
  return result.rows[0];
}

async function createOrder(payload, actor, { idempotencyKey = null } = {}) {
  assertAuthenticated(actor);
  const data = parse(orderCreateSchema, payload, 'Pedido invalido');

  const isPrivileged = ['superadmin', 'admin', 'support'].includes(actor.role);
  const buyerId = isPrivileged && data.buyer_id ? data.buyer_id : actor.id;
  let sellerId = data.seller_id;
  if (!sellerId) {
    if (actor.role === 'seller') sellerId = actor.id;
    else throw unprocessable('Debes indicar seller_id');
  }
  if (actor.role === 'seller' && Number(sellerId) !== Number(actor.id)) {
    throw forbidden('Un seller solo puede registrar pedidos a su nombre');
  }
  if (!isPrivileged && Number(buyerId) !== Number(actor.id)) {
    throw forbidden('No puedes registrar pedidos a nombre de otro comprador');
  }

  const buyer = await pg.query('SELECT "ID" FROM "db_users" WHERE "ID" = $1 AND "status" = true LIMIT 1', [buyerId]);
  if (!buyer.rowCount) throw notFound('El comprador indicado no existe o esta inactivo');
  const seller = await pg.query('SELECT "ID" FROM "db_users" WHERE "ID" = $1 AND "status" = true LIMIT 1', [sellerId]);
  if (!seller.rowCount) throw notFound('El vendedor indicado no existe o esta inactivo');

  if (data.address_id) {
    const address = await pg.query(
      'SELECT "ID" FROM "tb_user_addresses" WHERE "ID" = $1 AND "user_ID" = $2 AND "status" = true LIMIT 1',
      [data.address_id, buyerId]
    );
    if (!address.rowCount) throw unprocessable('El domicilio indicado no existe o no pertenece al comprador');
  }

  const useIdempotency = idempotencyKey && (await hasIdempotencyColumn());
  if (useIdempotency) {
    const existing = await pg.query(
      'SELECT "ID" FROM "tb_buyer_orders" WHERE "idempotency_key" = $1 LIMIT 1',
      [String(idempotencyKey).slice(0, 100)]
    );
    if (existing.rowCount) {
      const order = await loadOrder(existing.rows[0].ID);
      return {
        order: { ...order, items: await listOrderItems(order.ID) },
        idempotent: true,
        tracking: await safeLatestTracking(order.ID),
        tracking_pending: false
      };
    }
  }

  const created = await pg.withTransaction(async (client) => {
    const items = [];
    let subtotal = 0;

    for (const item of data.items) {
      const productResult = await client.query(
        `SELECT "ID", "SKU", "name", "current_price", "current_stock", "status"
           FROM "tb_products" WHERE "ID" = $1 FOR UPDATE`,
        [item.product_id]
      );
      const product = productResult.rows[0];
      if (!product) throw notFound(`Producto ${item.product_id} no encontrado`);
      if (product.status === false) throw conflict(`El producto ${product.SKU} esta inactivo`);
      if (Number(product.current_stock) < item.quantity) {
        throw conflict(`Existencia insuficiente para ${product.SKU}`, {
          requested: item.quantity,
          available: product.current_stock
        });
      }
      const provider = await resolveProvider(client, item.product_id, item.provider_id);
      const unitPrice = Number(product.current_price);
      const lineSubtotal = Number((unitPrice * item.quantity).toFixed(2));
      subtotal += lineSubtotal;
      items.push({
        product_ID: product.ID,
        provider_ID: provider.user_ID,
        product_name: product.name,
        quantity: item.quantity,
        unit_price: unitPrice,
        subtotal: lineSubtotal
      });
    }

    const shippingCost = data.shipping_cost === undefined ? 0 : Number(data.shipping_cost);
    subtotal = Number(subtotal.toFixed(2));

    const columns = ['"seller_ID"', '"buyer_ID"', '"subtotal"', '"shipping_cost"', '"fulfillment_status"', '"status"', '"creation_date"', '"last_update"'];
    const values = [sellerId, buyerId, subtotal, shippingCost, 'Pending', true];
    let placeholders = '$1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP';
    if (useIdempotency) {
      columns.push('"idempotency_key"');
      values.push(String(idempotencyKey).slice(0, 100));
      placeholders += `, $${values.length}`;
    }
    const orderResult = await client.query(
      `INSERT INTO "tb_buyer_orders" (${columns.join(', ')}) VALUES (${placeholders}) RETURNING *`,
      values
    );
    const order = orderResult.rows[0];

    for (const item of items) {
      await client.query(
        `INSERT INTO "tbd_order_items"
           ("seller_order_ID", "product_ID", "provider_ID", "product_name", "quantity", "unit_price", "subtotal", "creation_date")
         VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)`,
        [order.ID, item.product_ID, item.provider_ID, item.product_name, item.quantity, item.unit_price, item.subtotal]
      );
      await client.query(
        `UPDATE "tb_products" SET "current_stock" = "current_stock" - $1, "last_update" = CURRENT_TIMESTAMP WHERE "ID" = $2`,
        [item.quantity, item.product_ID]
      );
    }

    if (data.address_id) {
      await client.query(
        `INSERT INTO "tb_shipments"
           ("buyer_order_ID", "address_ID", "shipping_cost", "shipment_status", "status", "creation_date", "last_update")
         VALUES ($1, $2, $3, 'Pending', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [order.ID, data.address_id, shippingCost]
      );
    }

    await audit.sqlEvent({
      table: 'tb_buyer_orders',
      operation: 'Create',
      recordId: order.ID,
      description: `Alta de pedido del comprador ${buyerId} al vendedor ${sellerId}`,
      after: order,
      client
    });

    return { order, items: await listOrderItems(order.ID, client) };
  });

  // Escritura hibrida: el pedido ya existe en SQL. Si Mongo falla, se informa pendiente.
  let tracking = null;
  let trackingPending = false;
  try {
    tracking = await nosql.createTracking(
      actor,
      created.order.ID,
      {
        status: 'PENDIENTE',
        description: 'Pedido registrado; en espera de preparacion'
      },
      { internal: true }
    );
  } catch (error) {
    trackingPending = true;
    await audit.nosqlEvent({
      collection: 'col_shipment_tracking',
      operation: 'Create',
      recordId: created.order.ID,
      description: `Seguimiento pendiente para el pedido ${created.order.ID}: ${error.message}`,
      outcome: 'PENDING',
      success: false,
      httpStatus: 202
    });
  }

  return {
    order: created.order,
    items: created.items,
    tracking,
    tracking_pending: trackingPending
  };
}

async function safeLatestTracking(orderId) {
  try {
    return await nosql.latestTracking(orderId);
  } catch (_) {
    return null;
  }
}

async function updateOrderStatus(id, payload, actor) {
  assertAuthenticated(actor);
  const data = parse(statusUpdateSchema, payload, 'Cambio de estado invalido');
  const order = await loadOrder(id);
  assertOrderAccess(actor, order);

  const next = data.fulfillment_status;
  const current = order.fulfillment_status;
  if (next === current) throw conflict(`El pedido ya se encuentra en estado ${current}`);
  if (!(TRANSITIONS[current] || []).includes(next)) {
    throw unprocessable(`Transicion no permitida: ${current} -> ${next}`, {
      allowed: TRANSITIONS[current] || []
    });
  }

  const buyer = Number(order.buyer_ID) === Number(actor.id);
  if (buyer && actor.role !== 'seller' && next !== 'Canceled') {
    throw forbidden('El comprador solo puede cancelar su pedido');
  }
  if (buyer && !['Pending', 'Accepted'].includes(current)) {
    throw conflict('El pedido ya no puede cancelarse en su estado actual');
  }

  const updated = await pg.query(
    `UPDATE "tb_buyer_orders" SET "fulfillment_status" = $1, "last_update" = CURRENT_TIMESTAMP
      WHERE "ID" = $2 RETURNING *`,
    [next, id]
  );

  await audit.sqlEvent({
    table: 'tb_buyer_orders',
    operation: 'Update',
    recordId: id,
    description: `Transicion de pedido ${current} -> ${next}`,
    before: order,
    after: updated.rows[0]
  });

  let tracking = null;
  let trackingPending = false;
  try {
    tracking = await nosql.latestTracking(id);
    if (tracking && tracking.id) {
      tracking = await nosql.updateTracking(
        actor,
        id,
        tracking.id,
        {
          status: TRACKING_BY_STATUS[next],
          description: data.description || `Pedido en estado ${next}`,
          location: data.location
        },
        { internal: true }
      );
    } else {
      tracking = await nosql.createTracking(
        actor,
        id,
        {
          status: TRACKING_BY_STATUS[next],
          description: data.description || `Pedido en estado ${next}`,
          location: data.location
        },
        { internal: true }
      );
    }
  } catch (error) {
    trackingPending = true;
    await audit.nosqlEvent({
      collection: 'col_shipment_tracking',
      operation: 'Update',
      recordId: id,
      description: `No se pudo actualizar el seguimiento del pedido ${id}: ${error.message}`,
      outcome: 'PENDING',
      success: false,
      httpStatus: 202
    });
  }

  return { order: updated.rows[0], tracking, tracking_pending: trackingPending };
}

async function orderDetail(id, actor) {
  assertAuthenticated(actor);
  const order = await loadOrder(id);
  assertOrderAccess(actor, order);

  const [items, shipments, payments, buyer, seller] = await Promise.all([
    listOrderItems(id),
    pg.query('SELECT * FROM "tb_shipments" WHERE "buyer_order_ID" = $1 ORDER BY "ID"', [id]),
    pg.query('SELECT * FROM "tb_payments" WHERE "order_ID" = $1 ORDER BY "ID"', [id]),
    pg.query('SELECT "ID", "email", "nick" FROM "db_users" WHERE "ID" = $1', [order.buyer_ID]),
    pg.query('SELECT "ID", "email", "nick" FROM "db_users" WHERE "ID" = $1', [order.seller_ID])
  ]);

  let tracking = null;
  let warning = null;
  try {
    tracking = await nosql.trackingHistory(id);
  } catch (error) {
    warning = `No se pudo recuperar el seguimiento NoSQL: ${error.code || error.message}`;
  }

  return {
    order,
    items,
    shipments: shipments.rows,
    payments: payments.rows,
    buyer: buyer.rows[0] || null,
    seller: seller.rows[0] || null,
    tracking,
    engines: { sql: 'ok', mongo: warning ? 'unavailable' : 'ok' },
    ...(warning ? { warning } : {})
  };
}

/* ---------------------------------------------------------------------------
 * Carritos
 * ------------------------------------------------------------------------- */

async function getOrCreateCart(userId, client = null) {
  const runner = client || pg;
  const existing = await runner.query('SELECT * FROM "tb_carts" WHERE "user_ID" = $1 LIMIT 1', [userId]);
  if (existing.rowCount) {
    if (existing.rows[0].status === false) {
      await runner.query('UPDATE "tb_carts" SET "status" = true, "last_update" = CURRENT_TIMESTAMP WHERE "ID" = $1', [existing.rows[0].ID]);
      existing.rows[0].status = true;
    }
    return existing.rows[0];
  }
  const created = await runner.query(
    `INSERT INTO "tb_carts" ("user_ID", "status", "creation_date", "last_update")
     VALUES ($1, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) RETURNING *`,
    [userId]
  );
  return created.rows[0];
}

async function cartContents(cartId, client = null) {
  const runner = client || pg;
  const items = await runner.query(
    `SELECT ci."cart_ID", ci."provider_ID", ci."product_ID", ci."quantity",
            p."SKU", p."name", p."current_price", p."current_stock", p."status" AS product_status,
            (p."current_price" * ci."quantity") AS line_total
       FROM "tbd_carts_items" ci
       JOIN "tb_products" p ON p."ID" = ci."product_ID"
      WHERE ci."cart_ID" = $1
      ORDER BY ci."creation_date", ci."product_ID"`,
    [cartId]
  );
  const subtotal = items.rows.reduce((acc, row) => acc + Number(row.line_total || 0), 0);
  return {
    cart_id: cartId,
    items: items.rows,
    subtotal: Number(subtotal.toFixed(2)),
    item_count: items.rows.reduce((acc, row) => acc + Number(row.quantity), 0)
  };
}

async function getMyCart(actor) {
  assertAuthenticated(actor);
  const cart = await getOrCreateCart(actor.id);
  return cartContents(cart.ID);
}

async function addCartItem(actor, payload) {
  assertAuthenticated(actor);
  const data = parse(
    z.object({
      product_id: z.coerce.number().int().positive(),
      quantity: z.coerce.number().int().positive().max(10000).default(1),
      provider_id: z.coerce.number().int().positive().optional()
    }),
    payload,
    'Item de carrito invalido'
  );

  return pg.withTransaction(async (client) => {
    const cart = await getOrCreateCart(actor.id, client);
    const product = await client.query('SELECT * FROM "tb_products" WHERE "ID" = $1 AND "status" = true LIMIT 1', [data.product_id]);
    if (!product.rowCount) throw notFound('Producto no encontrado o inactivo');
    const provider = await resolveProvider(client, data.product_id, data.provider_id);

    const result = await client.query(
      `INSERT INTO "tbd_carts_items" ("cart_ID", "provider_ID", "product_ID", "quantity", "creation_date")
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
       ON CONFLICT ("cart_ID", "provider_ID", "product_ID")
       DO UPDATE SET "quantity" = "tbd_carts_items"."quantity" + EXCLUDED."quantity"
       RETURNING *`,
      [cart.ID, provider.user_ID, data.product_id, data.quantity]
    );

    await audit.sqlEvent({
      table: 'tbd_carts_items',
      operation: 'Create',
      recordId: cart.ID,
      description: `Producto ${data.product_id} agregado al carrito ${cart.ID}`,
      after: result.rows[0],
      client
    });
    return cartContents(cart.ID, client);
  });
}

async function updateCartItem(actor, productId, providerId, payload) {
  assertAuthenticated(actor);
  const data = parse(z.object({ quantity: z.coerce.number().int().min(0).max(10000) }), payload, 'Cantidad invalida');
  const cart = await getOrCreateCart(actor.id);

  if (data.quantity === 0) {
    await pg.query(
      'DELETE FROM "tbd_carts_items" WHERE "cart_ID" = $1 AND "product_ID" = $2 AND "provider_ID" = $3',
      [cart.ID, productId, providerId]
    );
  } else {
    const result = await pg.query(
      `UPDATE "tbd_carts_items" SET "quantity" = $1
        WHERE "cart_ID" = $2 AND "product_ID" = $3 AND "provider_ID" = $4 RETURNING *`,
      [data.quantity, cart.ID, productId, providerId]
    );
    if (!result.rowCount) throw notFound('Item del carrito no encontrado');
    await audit.sqlEvent({
      table: 'tbd_carts_items',
      operation: 'Update',
      recordId: cart.ID,
      description: `Cantidad del producto ${productId} actualizada en el carrito ${cart.ID}`,
      after: result.rows[0]
    });
  }
  return cartContents(cart.ID);
}

async function removeCartItem(actor, productId, providerId) {
  assertAuthenticated(actor);
  const cart = await getOrCreateCart(actor.id);
  const result = await pg.query(
    'DELETE FROM "tbd_carts_items" WHERE "cart_ID" = $1 AND "product_ID" = $2 AND "provider_ID" = $3 RETURNING *',
    [cart.ID, productId, providerId]
  );
  if (!result.rowCount) throw notFound('Item del carrito no encontrado');
  await audit.sqlEvent({
    table: 'tbd_carts_items',
    operation: 'Delete',
    recordId: cart.ID,
    description: `Producto ${productId} eliminado del carrito ${cart.ID}`,
    before: result.rows[0]
  });
  return cartContents(cart.ID);
}

async function clearCart(actor) {
  assertAuthenticated(actor);
  const cart = await getOrCreateCart(actor.id);
  const result = await pg.query('DELETE FROM "tbd_carts_items" WHERE "cart_ID" = $1 RETURNING *', [cart.ID]);
  if (result.rowCount) {
    await audit.sqlEvent({
      table: 'tbd_carts_items',
      operation: 'Delete',
      recordId: cart.ID,
      description: `Vaciado del carrito ${cart.ID}`,
      before: result.rows
    });
  }
  return { cart_id: cart.ID, removed: result.rowCount };
}

async function checkoutCart(actor, payload = {}) {
  assertAuthenticated(actor);
  const data = payload || {};
  const cart = await getOrCreateCart(actor.id);
  const contents = await cartContents(cart.ID);
  if (!contents.items.length) throw conflict('El carrito esta vacio');
  if (data.address_id) {
    const address = await pg.query(
      'SELECT "ID" FROM "tb_user_addresses" WHERE "ID" = $1 AND "user_ID" = $2 AND "status" = true LIMIT 1',
      [data.address_id, actor.id]
    );
    if (!address.rowCount) throw unprocessable('El domicilio indicado no existe o no pertenece al usuario');
  }

  const groups = new Map();
  for (const item of contents.items) {
    const sellerId = Number(item.provider_ID);
    if (!groups.has(sellerId)) groups.set(sellerId, []);
    groups.get(sellerId).push({ product_id: item.product_ID, quantity: item.quantity, provider_id: item.provider_ID });
  }

  const orders = [];
  for (const [sellerId, items] of groups.entries()) {
    const result = await createOrder(
      { seller_id: sellerId, address_id: data.address_id, items },
      actor
    );
    orders.push(result);
  }
  await clearCart(actor);
  return { orders, count: orders.length };
}

module.exports = {
  ORDER_STATUSES,
  TRANSITIONS,
  orderCreateSchema,
  statusUpdateSchema,
  listOrders,
  getOrder,
  listOrderItems,
  createOrder,
  updateOrderStatus,
  orderDetail,
  getMyCart,
  cartContents,
  addCartItem,
  updateCartItem,
  removeCartItem,
  clearCart,
  checkoutCart
};
