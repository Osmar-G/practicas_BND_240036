'use strict';

const { z } = require('zod');
const pg = require('../db/postgres');
const repo = require('../db/repo');
const audit = require('../lib/audit');
const { parse } = require('../lib/validate');
const {
  assertAuthenticated,
  assertOrderAccess,
  isStaff,
  loadOrder
} = require('../lib/access');
const { badRequest, forbidden, notFound, conflict, unprocessable } = require('../lib/httpError');

const SHIPMENT_STATUSES = ['Pending', 'Preparing', 'Shipped', 'InTransit', 'Delivered', 'Failed', 'Returned'];
const RETURN_STATUSES = ['Requested', 'Authorized', 'Rejected', 'InTransit', 'Received', 'Inspected', 'Completed'];
const CANCELLATION_STATUSES = ['Requested', 'Approved', 'Rejected', 'Completed'];
const ITEM_CONDITIONS = ['Unknown', 'New', 'Opened', 'Damaged'];

const SHIPMENT_TRANSITIONS = {
  Pending: ['Preparing', 'Shipped', 'Failed'],
  Preparing: ['Shipped', 'Failed'],
  Shipped: ['InTransit', 'Delivered', 'Returned'],
  InTransit: ['Delivered', 'Failed', 'Returned'],
  Delivered: ['Returned'],
  Failed: ['Pending', 'Preparing', 'Returned'],
  Returned: []
};

const RETURN_TRANSITIONS = {
  Requested: ['Authorized', 'Rejected'],
  Authorized: ['InTransit', 'Received', 'Rejected'],
  InTransit: ['Received'],
  Received: ['Inspected'],
  Inspected: ['Completed'],
  Completed: [],
  Rejected: []
};

const TRACKING_BY_SHIPMENT = {
  Pending: 'PENDIENTE',
  Preparing: 'PREPARANDO',
  Shipped: 'EN_TRANSITO',
  InTransit: 'EN_TRANSITO',
  Delivered: 'ENTREGADO',
  Failed: 'FALLIDO',
  Returned: 'DEVUELTO'
};

const shipmentCreateSchema = z
  .object({
    buyer_order_ID: z.coerce.number().int().positive(),
    address_ID: z.coerce.number().int().positive(),
    carrier: z.string().trim().max(100).optional(),
    tracking_number: z.string().trim().max(150).optional(),
    shipping_cost: z.coerce.number().min(0).max(9999999).optional(),
    shipment_status: z.enum(SHIPMENT_STATUSES).optional(),
    shipped_date: z.coerce.date().optional(),
    estimated_delivery_date: z.coerce.date().optional()
  })
  .strict();

const shipmentUpdateSchema = z
  .object({
    carrier: z.string().trim().max(100).optional(),
    tracking_number: z.string().trim().max(150).optional(),
    shipping_cost: z.coerce.number().min(0).max(9999999).optional(),
    shipment_status: z.enum(SHIPMENT_STATUSES).optional(),
    shipped_date: z.coerce.date().optional(),
    estimated_delivery_date: z.coerce.date().optional(),
    delivered_date: z.coerce.date().optional()
  })
  .strict();

const cancellationItemSchema = z
  .object({
    order_item_ID: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().positive().max(100000).default(1),
    unit_amount: z.coerce.number().min(0).max(99999999).optional(),
    item_reason: z.string().trim().max(500).optional()
  })
  .strict();

const returnCreateSchema = z
  .object({
    buyer_order_ID: z.coerce.number().int().positive(),
    order_item_ID: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().positive().max(100000).default(1),
    return_reason: z.string().trim().min(1).max(500),
    item_condition: z.enum(ITEM_CONDITIONS).optional()
  })
  .strict();

const returnUpdateSchema = z
  .object({
    return_status: z.enum(RETURN_STATUSES).optional(),
    resolution_notes: z.string().trim().max(2000).optional(),
    received_date: z.coerce.date().optional(),
    resolved_date: z.coerce.date().optional()
  })
  .strict();

const cancellationCreateSchema = z
  .object({
    buyer_order_ID: z.coerce.number().int().positive(),
    cancellation_reason: z.string().trim().min(1).max(500),
    items: z.array(cancellationItemSchema).max(200).optional()
  })
  .strict();

const cancellationUpdateSchema = z
  .object({
    cancellation_status: z.enum(CANCELLATION_STATUSES).optional(),
    resolution_notes: z.string().trim().max(2000).optional(),
    resolved_date: z.coerce.date().optional()
  })
  .strict();

/* ---------------------------------------------------------------------------
 * Envios
 * ------------------------------------------------------------------------- */

async function loadShipment(id) {
  const result = await pg.query('SELECT * FROM "tb_shipments" WHERE "ID" = $1 LIMIT 1', [id]);
  if (!result.rowCount) throw notFound('Envio no encontrado');
  return result.rows[0];
}

async function listShipments(options = {}, actor) {
  assertAuthenticated(actor);
  const page = Math.max(Number(options.page) || 1, 1);
  const limit = Math.min(Math.max(Number(options.limit) || 20, 1), 100);
  const offset = (page - 1) * limit;
  const params = [];
  const clauses = [];

  if (!isStaff(actor)) {
    params.push(actor.id);
    clauses.push(`(o."buyer_ID" = $${params.length} OR o."seller_ID" = $${params.length})`);
  }
  if (options.order_id) {
    params.push(Number(options.order_id));
    clauses.push(`s."buyer_order_ID" = $${params.length}`);
  }
  if (options.shipment_status) {
    params.push(options.shipment_status);
    clauses.push(`s."shipment_status" = $${params.length}`);
  }
  if (options.includeInactive !== true) clauses.push('s."status" = true');

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const [rows, count] = await Promise.all([
    pg.query(
      `SELECT s.* FROM "tb_shipments" s
         JOIN "tb_buyer_orders" o ON o."ID" = s."buyer_order_ID"
        ${where} ORDER BY s."ID" DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    ),
    pg.query(
      `SELECT COUNT(*)::int AS total FROM "tb_shipments" s
         JOIN "tb_buyer_orders" o ON o."ID" = s."buyer_order_ID" ${where}`,
      params
    )
  ]);

  return {
    data: rows.rows,
    meta: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) || 0 }
  };
}

async function getShipment(id, actor) {
  assertAuthenticated(actor);
  const shipment = await loadShipment(id);
  const order = await loadOrder(shipment.buyer_order_ID);
  assertOrderAccess(actor, order);
  return { shipment, order };
}

async function createShipment(payload, actor) {
  assertAuthenticated(actor);
  const data = parse(shipmentCreateSchema, payload, 'Envio invalido');
  const order = await loadOrder(data.buyer_order_ID);
  assertOrderAccess(actor, order);

  if (!isStaff(actor) && Number(order.seller_ID) !== Number(actor.id)) {
    throw forbidden('Solo el vendedor del pedido o un administrador pueden registrar el envio');
  }
  if (['Canceled', 'Returned'].includes(order.fulfillment_status)) {
    throw conflict('No se puede crear un envio para un pedido cancelado o devuelto');
  }

  const address = await pg.query(
    'SELECT "ID" FROM "tb_user_addresses" WHERE "ID" = $1 AND "user_ID" = $2 AND "status" = true LIMIT 1',
    [data.address_ID, order.buyer_ID]
  );
  if (!address.rowCount) throw unprocessable('El domicilio indicado no pertenece al comprador del pedido');

  return pg.withTransaction(async (client) => {
    const result = await client.query(
      `INSERT INTO "tb_shipments"
         ("buyer_order_ID", "address_ID", "carrier", "tracking_number", "shipping_cost", "shipment_status",
          "shipped_date", "estimated_delivery_date", "status", "creation_date")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        data.buyer_order_ID,
        data.address_ID,
        data.carrier || null,
        data.tracking_number || null,
        data.shipping_cost === undefined ? Number(order.shipping_cost || 0) : data.shipping_cost,
        data.shipment_status || 'Pending',
        data.shipped_date || null,
        data.estimated_delivery_date || null
      ]
    );

    await audit.sqlEvent({
      table: 'tb_shipments',
      operation: 'Create',
      recordId: result.rows[0].ID,
      description: `Alta de envio para el pedido ${data.buyer_order_ID}`,
      after: result.rows[0],
      client
    });
    return result.rows[0];
  });
}

async function updateShipment(id, payload, actor) {
  assertAuthenticated(actor);
  const data = parse(shipmentUpdateSchema, payload, 'Actualizacion de envio invalida');
  const shipment = await loadShipment(id);
  const order = await loadOrder(shipment.buyer_order_ID);
  assertOrderAccess(actor, order);
  if (!isStaff(actor) && Number(order.seller_ID) !== Number(actor.id)) {
    throw forbidden('Solo el vendedor del pedido o un administrador pueden actualizar el envio');
  }
  if (data.shipment_status && data.shipment_status !== shipment.shipment_status) {
    const allowed = SHIPMENT_TRANSITIONS[shipment.shipment_status] || [];
    if (!allowed.includes(data.shipment_status)) {
      throw unprocessable(`Transicion de envio no permitida: ${shipment.shipment_status} -> ${data.shipment_status}`, {
        allowed
      });
    }
  }

  return pg.withTransaction(async (client) => {
    const patch = { ...data };
    if (data.shipment_status === 'Shipped' && !data.shipped_date) patch.shipped_date = new Date();
    if (data.shipment_status === 'Delivered' && !data.delivered_date) patch.delivered_date = new Date();
    if (!Object.keys(patch).length) throw badRequest('No se enviaron campos permitidos para actualizar');

    const columns = Object.keys(patch);
    const result = await client.query(
      `UPDATE "tb_shipments" SET ${columns.map((c, i) => `"${c}" = $${i + 1}`).join(', ')}, "last_update" = CURRENT_TIMESTAMP
        WHERE "ID" = $${columns.length + 1} RETURNING *`,
      [...columns.map((c) => patch[c]), id]
    );

    await audit.sqlEvent({
      table: 'tb_shipments',
      operation: 'Update',
      recordId: id,
      description: `Actualizacion del envio #${id}`,
      before: shipment,
      after: result.rows[0],
      client
    });

    return result.rows[0];
  });
}

async function deleteShipment(id, actor) {
  assertAuthenticated(actor);
  if (!isStaff(actor)) throw forbidden('Solo un administrador puede dar de baja un envio');
  const shipment = await loadShipment(id);
  const row = await repo.remove('tb_shipments', id);
  return { id: row.ID, status: row.status, previous_status: shipment.shipment_status };
}

/* ---------------------------------------------------------------------------
 * Devoluciones
 * ------------------------------------------------------------------------- */

async function loadReturn(id) {
  const result = await pg.query('SELECT * FROM "tb_returns" WHERE "ID" = $1 LIMIT 1', [id]);
  if (!result.rowCount) throw notFound('Devolucion no encontrada');
  return result.rows[0];
}

async function listReturns(options = {}, actor) {
  assertAuthenticated(actor);
  const page = Math.max(Number(options.page) || 1, 1);
  const limit = Math.min(Math.max(Number(options.limit) || 20, 1), 100);
  const offset = (page - 1) * limit;
  const params = [];
  const clauses = [];

  if (!isStaff(actor)) {
    params.push(actor.id);
    clauses.push(`(o."buyer_ID" = $${params.length} OR o."seller_ID" = $${params.length})`);
  }
  if (options.order_id) {
    params.push(Number(options.order_id));
    clauses.push(`r."buyer_order_ID" = $${params.length}`);
  }
  if (options.return_status) {
    params.push(options.return_status);
    clauses.push(`r."return_status" = $${params.length}`);
  }
  if (options.includeInactive !== true) clauses.push('r."status" = true');

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const [rows, count] = await Promise.all([
    pg.query(
      `SELECT r.* FROM "tb_returns" r
         JOIN "tb_buyer_orders" o ON o."ID" = r."buyer_order_ID"
        ${where} ORDER BY r."ID" DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    ),
    pg.query(
      `SELECT COUNT(*)::int AS total FROM "tb_returns" r
         JOIN "tb_buyer_orders" o ON o."ID" = r."buyer_order_ID" ${where}`,
      params
    )
  ]);

  return {
    data: rows.rows,
    meta: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) || 0 }
  };
}

async function getReturn(id, actor) {
  assertAuthenticated(actor);
  const row = await loadReturn(id);
  const order = await loadOrder(row.buyer_order_ID);
  assertOrderAccess(actor, order);
  const items = await pg.query('SELECT * FROM "tbd_return_items" WHERE "return_ID" = $1 ORDER BY "ID"', [id]);
  return { return: row, order, items: items.rows };
}

async function createReturn(payload, actor) {
  assertAuthenticated(actor);
  const data = parse(returnCreateSchema, payload, 'Devolucion invalida');
  const order = await loadOrder(data.buyer_order_ID);
  assertOrderAccess(actor, order);
  if (!isStaff(actor) && Number(order.buyer_ID) !== Number(actor.id)) {
    throw forbidden('Solo el comprador del pedido puede solicitar la devolucion');
  }
  if (!['Sent', 'Delivered'].includes(order.fulfillment_status)) {
    throw conflict('Solo se pueden devolver pedidos enviados o entregados');
  }

  const item = await pg.query(
    'SELECT * FROM "tbd_order_items" WHERE "ID" = $1 AND "seller_order_ID" = $2 LIMIT 1',
    [data.order_item_ID, data.buyer_order_ID]
  );
  if (!item.rowCount) throw notFound('El articulo indicado no pertenece al pedido');
  if (data.quantity > Number(item.rows[0].quantity)) {
    throw unprocessable('La cantidad a devolver excede la cantidad comprada', {
      purchased: Number(item.rows[0].quantity)
    });
  }

  return pg.withTransaction(async (client) => {
    const unitAmount = Number(item.rows[0].subtotal || 0) / Number(item.rows[0].quantity || 1);
    const result = await client.query(
      `INSERT INTO "tb_returns"
         ("buyer_order_ID", "order_item_ID", "user_ID", "quantity", "return_reason", "return_status",
          "requested_date", "status", "creation_date")
       VALUES ($1, $2, $3, $4, $5, 'Requested', CURRENT_TIMESTAMP, true, CURRENT_TIMESTAMP)
       RETURNING *`,
      [data.buyer_order_ID, data.order_item_ID, order.buyer_ID, data.quantity, data.return_reason]
    );
    const row = result.rows[0];

    await client.query(
      `INSERT INTO "tbd_return_items"
         ("return_ID", "order_item_ID", "quantity", "unit_amount", "item_reason", "item_condition", "status", "creation_date")
       VALUES ($1, $2, $3, $4, $5, $6, true, CURRENT_TIMESTAMP)`,
      [row.ID, data.order_item_ID, data.quantity, Number(unitAmount.toFixed(2)), data.return_reason, data.item_condition || 'Unknown']
    );

    await audit.sqlEvent({
      table: 'tb_returns',
      operation: 'Create',
      recordId: row.ID,
      description: `Solicitud de devolucion del pedido ${data.buyer_order_ID}`,
      after: row,
      client
    });
    return row;
  });
}

async function updateReturn(id, payload, actor) {
  assertAuthenticated(actor);
  const data = parse(returnUpdateSchema, payload, 'Actualizacion de devolucion invalida');
  const row = await loadReturn(id);
  const order = await loadOrder(row.buyer_order_ID);
  assertOrderAccess(actor, order);
  if (!isStaff(actor) && Number(order.seller_ID) !== Number(actor.id)) {
    throw forbidden('Solo el vendedor del pedido o un administrador pueden actualizar la devolucion');
  }
  if (data.return_status && data.return_status !== row.return_status) {
    const allowed = RETURN_TRANSITIONS[row.return_status] || [];
    if (!allowed.includes(data.return_status)) {
      throw unprocessable(`Transicion de devolucion no permitida: ${row.return_status} -> ${data.return_status}`, {
        allowed
      });
    }
  }

  const patch = { ...data };
  if (data.return_status === 'Received' && !data.received_date) patch.received_date = new Date();
  if (data.return_status === 'Completed' && !data.resolved_date) patch.resolved_date = new Date();
  if (!Object.keys(patch).length) throw badRequest('No se enviaron campos permitidos para actualizar');

  const columns = Object.keys(patch);
  const result = await pg.query(
    `UPDATE "tb_returns" SET ${columns.map((c, i) => `"${c}" = $${i + 1}`).join(', ')}, "last_update" = CURRENT_TIMESTAMP
      WHERE "ID" = $${columns.length + 1} RETURNING *`,
    [...columns.map((c) => patch[c]), id]
  );

  await audit.sqlEvent({
    table: 'tb_returns',
    operation: 'Update',
    recordId: id,
    description: `Actualizacion de la devolucion #${id}`,
    before: row,
    after: result.rows[0]
  });
  return result.rows[0];
}

async function deleteReturn(id, actor) {
  assertAuthenticated(actor);
  if (!isStaff(actor)) throw forbidden('Solo un administrador puede dar de baja una devolucion');
  const row = await repo.remove('tb_returns', id);
  return { id: row.ID, status: row.status };
}

/* ---------------------------------------------------------------------------
 * Cancelaciones
 * ------------------------------------------------------------------------- */

async function loadCancellation(id) {
  const result = await pg.query('SELECT * FROM "tb_cancellations" WHERE "ID" = $1 LIMIT 1', [id]);
  if (!result.rowCount) throw notFound('Cancelacion no encontrada');
  return result.rows[0];
}

async function listCancellations(options = {}, actor) {
  assertAuthenticated(actor);
  const page = Math.max(Number(options.page) || 1, 1);
  const limit = Math.min(Math.max(Number(options.limit) || 20, 1), 100);
  const offset = (page - 1) * limit;
  const params = [];
  const clauses = [];

  if (!isStaff(actor)) {
    params.push(actor.id);
    clauses.push(`(o."buyer_ID" = $${params.length} OR o."seller_ID" = $${params.length})`);
  }
  if (options.order_id) {
    params.push(Number(options.order_id));
    clauses.push(`c."buyer_order_ID" = $${params.length}`);
  }
  if (options.cancellation_status) {
    params.push(options.cancellation_status);
    clauses.push(`c."cancellation_status" = $${params.length}`);
  }
  if (options.includeInactive !== true) clauses.push('c."status" = true');

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const [rows, count] = await Promise.all([
    pg.query(
      `SELECT c.* FROM "tb_cancellations" c
         JOIN "tb_buyer_orders" o ON o."ID" = c."buyer_order_ID"
        ${where} ORDER BY c."ID" DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    ),
    pg.query(
      `SELECT COUNT(*)::int AS total FROM "tb_cancellations" c
         JOIN "tb_buyer_orders" o ON o."ID" = c."buyer_order_ID" ${where}`,
      params
    )
  ]);

  return {
    data: rows.rows,
    meta: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) || 0 }
  };
}

async function getCancellation(id, actor) {
  assertAuthenticated(actor);
  const row = await loadCancellation(id);
  const order = await loadOrder(row.buyer_order_ID);
  assertOrderAccess(actor, order);
  const items = await pg.query('SELECT * FROM "tbd_cancellation_items" WHERE "cancellation_ID" = $1 ORDER BY "ID"', [id]);
  return { cancellation: row, order, items: items.rows };
}

async function createCancellation(payload, actor) {
  assertAuthenticated(actor);
  const data = parse(cancellationCreateSchema, payload, 'Cancelacion invalida');
  const order = await loadOrder(data.buyer_order_ID);
  assertOrderAccess(actor, order);
  if (!isStaff(actor) && Number(order.buyer_ID) !== Number(actor.id)) {
    throw forbidden('Solo el comprador del pedido puede solicitar la cancelacion');
  }
  if (!['Pending', 'Accepted'].includes(order.fulfillment_status)) {
    throw conflict('El pedido ya no puede cancelarse en su estado actual', {
      fulfillment_status: order.fulfillment_status
    });
  }

  const open = await pg.query(
    'SELECT "ID" FROM "tb_cancellations" WHERE "buyer_order_ID" = $1 AND "status" = true AND "cancellation_status" IN (\'Requested\', \'Approved\') LIMIT 1',
    [data.buyer_order_ID]
  );
  if (open.rowCount) throw conflict('El pedido ya tiene una cancelacion en proceso', { cancellation_id: open.rows[0].ID });

  return pg.withTransaction(async (client) => {
    const result = await client.query(
      `INSERT INTO "tb_cancellations"
         ("buyer_order_ID", "user_ID", "cancellation_reason", "cancellation_status", "requested_date", "status", "creation_date")
       VALUES ($1, $2, $3, 'Requested', CURRENT_TIMESTAMP, true, CURRENT_TIMESTAMP)
       RETURNING *`,
      [data.buyer_order_ID, order.buyer_ID, data.cancellation_reason]
    );
    const row = result.rows[0];

    for (const item of data.items || []) {
      const belongs = await client.query(
        'SELECT "ID", "subtotal", "quantity" FROM "tbd_order_items" WHERE "ID" = $1 AND "seller_order_ID" = $2 LIMIT 1',
        [item.order_item_ID, data.buyer_order_ID]
      );
      if (!belongs.rowCount) throw notFound(`El articulo ${item.order_item_ID} no pertenece al pedido`);
      const fallback = Number(belongs.rows[0].subtotal || 0) / Number(belongs.rows[0].quantity || 1);
      await client.query(
        `INSERT INTO "tbd_cancellation_items"
           ("cancellation_ID", "order_item_ID", "quantity", "unit_amount", "item_reason", "status", "creation_date")
         VALUES ($1, $2, $3, $4, $5, true, CURRENT_TIMESTAMP)`,
        [
          row.ID,
          item.order_item_ID,
          item.quantity,
          item.unit_amount === undefined ? Number(fallback.toFixed(2)) : item.unit_amount,
          item.item_reason || data.cancellation_reason
        ]
      );
    }

    const updatedOrder = await client.query(
      `UPDATE "tb_buyer_orders" SET "fulfillment_status" = 'Canceled', "last_update" = CURRENT_TIMESTAMP
        WHERE "ID" = $1 RETURNING *`,
      [data.buyer_order_ID]
    );

    await audit.sqlEvent({
      table: 'tb_cancellations',
      operation: 'Create',
      recordId: row.ID,
      description: `Solicitud de cancelacion del pedido ${data.buyer_order_ID}`,
      after: row,
      client
    });
    await audit.sqlEvent({
      table: 'tb_buyer_orders',
      operation: 'Update',
      recordId: data.buyer_order_ID,
      description: `Pedido cancelado por solicitud ${row.ID}`,
      before: order,
      after: updatedOrder.rows[0],
      client
    });

    return { cancellation: row, order: updatedOrder.rows[0] };
  });
}

async function updateCancellation(id, payload, actor) {
  assertAuthenticated(actor);
  if (!isStaff(actor)) throw forbidden('Solo admin, superadmin o support pueden resolver cancelaciones');
  const data = parse(cancellationUpdateSchema, payload, 'Actualizacion de cancelacion invalida');
  const row = await loadCancellation(id);

  const patch = { ...data };
  if (data.cancellation_status && ['Completed', 'Rejected'].includes(data.cancellation_status) && !data.resolved_date) {
    patch.resolved_date = new Date();
  }
  if (!Object.keys(patch).length) throw badRequest('No se enviaron campos permitidos para actualizar');

  const columns = Object.keys(patch);
  const result = await pg.query(
    `UPDATE "tb_cancellations" SET ${columns.map((c, i) => `"${c}" = $${i + 1}`).join(', ')}, "last_update" = CURRENT_TIMESTAMP
      WHERE "ID" = $${columns.length + 1} RETURNING *`,
    [...columns.map((c) => patch[c]), id]
  );

  await audit.sqlEvent({
    table: 'tb_cancellations',
    operation: 'Update',
    recordId: id,
    description: `Resolucion de la cancelacion #${id}`,
    before: row,
    after: result.rows[0]
  });
  return result.rows[0];
}

async function deleteCancellation(id, actor) {
  assertAuthenticated(actor);
  if (!isStaff(actor)) throw forbidden('Solo un administrador puede dar de baja una cancelacion');
  const row = await repo.remove('tb_cancellations', id);
  return { id: row.ID, status: row.status };
}

module.exports = {
  SHIPMENT_STATUSES,
  RETURN_STATUSES,
  CANCELLATION_STATUSES,
  shipmentCreateSchema,
  shipmentUpdateSchema,
  returnCreateSchema,
  returnUpdateSchema,
  cancellationCreateSchema,
  cancellationUpdateSchema,
  // Envios
  listShipments,
  getShipment,
  createShipment,
  updateShipment,
  deleteShipment,
  // Devoluciones
  listReturns,
  getReturn,
  createReturn,
  updateReturn,
  deleteReturn,
  // Cancelaciones
  listCancellations,
  getCancellation,
  createCancellation,
  updateCancellation,
  deleteCancellation,
  // Catalogos de apoyo
  TRACKING_BY_SHIPMENT,
  SHIPMENT_TRANSITIONS
};
