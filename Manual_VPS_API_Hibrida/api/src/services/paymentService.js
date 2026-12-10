'use strict';

const { z } = require('zod');
const pg = require('../db/postgres');
const repo = require('../db/repo');
const audit = require('../lib/audit');
const { parse } = require('../lib/validate');
const { assertAuthenticated, assertOrderAccess, isStaff, loadOrder } = require('../lib/access');
const { badRequest, forbidden, notFound, conflict, unprocessable } = require('../lib/httpError');

const PAYMENT_METHODS = ['Card', 'SPEI', 'Transfer', 'Cash'];
const PAYMENT_STATUSES = ['Pending', 'Authorized', 'Paid', 'Failed', 'Refunded', 'PartiallyRefunded'];
const REFUND_STATUSES = ['Requested', 'Approved', 'Processing', 'Completed', 'Rejected', 'Failed'];

const PAYMENT_TRANSITIONS = {
  Pending: ['Authorized', 'Paid', 'Failed'],
  Authorized: ['Paid', 'Failed'],
  Paid: ['Refunded', 'PartiallyRefunded'],
  Failed: ['Pending', 'Authorized'],
  Refunded: [],
  PartiallyRefunded: ['Refunded']
};

const paymentCreateSchema = z
  .object({
    amount: z.coerce.number().min(0.01).max(99999999).optional(),
    currency: z.string().trim().length(3).optional(),
    payment_method: z.enum(PAYMENT_METHODS),
    provider: z.string().trim().max(50).optional(),
    provider_reference: z.string().trim().max(150).optional()
  })
  .strict();

const paymentUpdateSchema = z
  .object({
    payment_status: z.enum(PAYMENT_STATUSES).optional(),
    provider_reference: z.string().trim().max(150).optional(),
    paid_date: z.coerce.date().optional()
  })
  .strict();

const refundCreateSchema = z
  .object({
    amount: z.coerce.number().min(0.01).max(99999999),
    refund_reason: z.string().trim().min(1).max(500),
    cancellation_ID: z.coerce.number().int().positive().optional(),
    return_ID: z.coerce.number().int().positive().optional(),
    resolution_notes: z.string().trim().max(2000).optional()
  })
  .strict();

function orderTotal(order) {
  return Number((Number(order.subtotal || 0) + Number(order.shipping_cost || 0)).toFixed(2));
}

async function loadPayment(id) {
  const result = await pg.query('SELECT * FROM "tb_payments" WHERE "ID" = $1 LIMIT 1', [id]);
  if (!result.rowCount) throw notFound('Pago no encontrado');
  return result.rows[0];
}

async function paymentAccess(payment, actor) {
  const order = await loadOrder(payment.order_ID);
  assertOrderAccess(actor, order);
  return order;
}

async function listPayments(options = {}, actor) {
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
    clauses.push(`p."order_ID" = $${params.length}`);
  }
  if (options.payment_status) {
    params.push(options.payment_status);
    clauses.push(`p."payment_status" = $${params.length}`);
  }
  if (options.payment_method) {
    params.push(options.payment_method);
    clauses.push(`p."payment_method" = $${params.length}`);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const [rows, count] = await Promise.all([
    pg.query(
      `SELECT p.* FROM "tb_payments" p
         JOIN "tb_buyer_orders" o ON o."ID" = p."order_ID"
        ${where}
        ORDER BY p."ID" DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    ),
    pg.query(
      `SELECT COUNT(*)::int AS total FROM "tb_payments" p
         JOIN "tb_buyer_orders" o ON o."ID" = p."order_ID" ${where}`,
      params
    )
  ]);

  return {
    data: rows.rows,
    meta: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) || 0 }
  };
}

async function getPayment(id, actor) {
  assertAuthenticated(actor);
  const payment = await loadPayment(id);
  const order = await paymentAccess(payment, actor);
  const [transactions, refunds] = await Promise.all([
    pg.query('SELECT * FROM "tb_payment_transactions" WHERE "payment_ID" = $1 ORDER BY "ID"', [id]),
    pg.query('SELECT * FROM "tb_refunds" WHERE "payment_ID" = $1 ORDER BY "ID"', [id])
  ]);
  return { payment, order, transactions: transactions.rows, refunds: refunds.rows };
}

async function createPayment(orderId, payload, actor) {
  assertAuthenticated(actor);
  const data = parse(paymentCreateSchema, payload, 'Pago invalido');
  const order = await loadOrder(orderId);
  assertOrderAccess(actor, order);

  if (!isStaff(actor) && Number(order.buyer_ID) !== Number(actor.id)) {
    throw forbidden('Solo el comprador del pedido puede registrar el pago');
  }
  if (['Canceled', 'Returned'].includes(order.fulfillment_status)) {
    throw conflict('No se puede cobrar un pedido cancelado o devuelto');
  }

  const total = orderTotal(order);
  const amount = data.amount === undefined ? total : Number(data.amount);
  if (amount > total + 0.01) {
    throw unprocessable('El monto del pago excede el total del pedido', { order_total: total, amount });
  }

  return pg.withTransaction(async (client) => {
    const paid = await client.query(
      `SELECT COALESCE(SUM("amount"), 0)::numeric AS total
         FROM "tb_payments"
        WHERE "order_ID" = $1 AND "payment_status" IN ('Paid', 'Authorized', 'PartiallyRefunded')`,
      [orderId]
    );
    if (Number(paid.rows[0].total) + amount > total + 0.01) {
      throw conflict('El pedido ya cuenta con pagos suficientes', {
        order_total: total,
        already_registered: Number(paid.rows[0].total)
      });
    }

    const result = await client.query(
      `INSERT INTO "tb_payments"
         ("order_ID", "amount", "currency", "payment_method", "provider", "provider_reference", "payment_status", "creation_date")
       VALUES ($1, $2, $3, $4, $5, $6, 'Pending', CURRENT_TIMESTAMP)
       RETURNING *`,
      [orderId, amount, (data.currency || 'MXN').toUpperCase(), data.payment_method, data.provider || null, data.provider_reference || null]
    );
    const payment = result.rows[0];

    await client.query(
      `INSERT INTO "tb_payment_transactions" ("payment_ID", "event_type", "amount", "event_reference", "remarks", "creation_date")
       VALUES ($1, 'Created', $2, $3, $4, CURRENT_TIMESTAMP)`,
      [payment.ID, amount, data.provider_reference || null, `Pago registrado mediante ${data.payment_method}`]
    );

    await audit.sqlEvent({
      table: 'tb_payments',
      operation: 'Create',
      recordId: payment.ID,
      description: `Alta de pago del pedido ${orderId} por ${amount} ${payment.currency}`,
      after: payment,
      client
    });

    return payment;
  });
}

async function updatePayment(id, payload, actor) {
  assertAuthenticated(actor);
  const data = parse(paymentUpdateSchema, payload, 'Actualizacion de pago invalida');
  const payment = await loadPayment(id);
  const order = await paymentAccess(payment, actor);

  const isBuyer = Number(order.buyer_ID) === Number(actor.id);
  if (!isStaff(actor) && !isBuyer) {
    throw forbidden('No tienes permisos para actualizar este pago');
  }
  if (isBuyer && !isStaff(actor) && data.payment_status && !['Paid', 'Failed'].includes(data.payment_status)) {
    throw forbidden('El comprador solo puede confirmar o reportar un pago');
  }

  if (data.payment_status && data.payment_status !== payment.payment_status) {
    const allowed = PAYMENT_TRANSITIONS[payment.payment_status] || [];
    if (!allowed.includes(data.payment_status)) {
      throw unprocessable(`Transicion de pago no permitida: ${payment.payment_status} -> ${data.payment_status}`, {
        allowed
      });
    }
  }

  return pg.withTransaction(async (client) => {
    const patch = {};
    if (data.payment_status) patch.payment_status = data.payment_status;
    if (data.provider_reference !== undefined) patch.provider_reference = data.provider_reference;
    if (data.payment_status === 'Paid') patch.paid_date = data.paid_date || new Date();
    if (data.paid_date) patch.paid_date = data.paid_date;
    if (!Object.keys(patch).length) throw badRequest('No se enviaron campos permitidos para actualizar');

    const columns = Object.keys(patch);
    const result = await client.query(
      `UPDATE "tb_payments" SET ${columns.map((c, i) => `"${c}" = $${i + 1}`).join(', ')}, "last_update" = CURRENT_TIMESTAMP
        WHERE "ID" = $${columns.length + 1} RETURNING *`,
      [...columns.map((c) => patch[c]), id]
    );

    if (data.payment_status) {
      const eventType = {
        Authorized: 'Authorized',
        Paid: 'Captured',
        Failed: 'Failed',
        Refunded: 'Refunded',
        PartiallyRefunded: 'PartiallyRefunded'
      }[data.payment_status];
      if (eventType) {
        await client.query(
          `INSERT INTO "tb_payment_transactions" ("payment_ID", "event_type", "amount", "remarks", "creation_date")
           VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
          [id, eventType, payment.amount, `Cambio de estado a ${data.payment_status}`]
        );
      }
    }

    await audit.sqlEvent({
      table: 'tb_payments',
      operation: 'Update',
      recordId: id,
      description: `Actualizacion de pago #${id}`,
      before: payment,
      after: result.rows[0],
      client
    });

    return result.rows[0];
  });
}

async function listTransactions(paymentId, actor) {
  assertAuthenticated(actor);
  const payment = await loadPayment(paymentId);
  await paymentAccess(payment, actor);
  const result = await pg.query(
    'SELECT * FROM "tb_payment_transactions" WHERE "payment_ID" = $1 ORDER BY "creation_date", "ID"',
    [paymentId]
  );
  return { payment_id: Number(paymentId), data: result.rows };
}

async function createRefund(paymentId, payload, actor) {
  assertAuthenticated(actor);
  if (!isStaff(actor)) throw forbidden('Solo admin, superadmin o support pueden registrar reembolsos');
  const payment = await loadPayment(paymentId);
  await paymentAccess(payment, actor);
  if (!['Paid', 'PartiallyRefunded'].includes(payment.payment_status)) {
    throw conflict('Solo se pueden reembolsar pagos cobrados');
  }

  const data = parse(refundCreateSchema, payload, 'Reembolso invalido');
  const refunded = await pg.query(
    `SELECT COALESCE(SUM("amount"), 0)::numeric AS total
       FROM "tb_refunds"
      WHERE "payment_ID" = $1 AND "refund_status" NOT IN ('Rejected', 'Failed')`,
    [paymentId]
  );
  const refundedTotal = Number(refunded.rows[0].total);
  if (refundedTotal + Number(data.amount) > Number(payment.amount) + 0.01) {
    throw unprocessable('El reembolso excede el monto disponible del pago', {
      payment_amount: Number(payment.amount),
      already_refunded: refundedTotal,
      requested: Number(data.amount)
    });
  }

  return pg.withTransaction(async (client) => {
    const result = await client.query(
      `INSERT INTO "tb_refunds"
         ("payment_ID", "cancellation_ID", "return_ID", "amount", "currency", "refund_reason", "refund_status",
          "requested_date", "status", "creation_date")
       VALUES ($1, $2, $3, $4, $5, $6, 'Requested', CURRENT_TIMESTAMP, true, CURRENT_TIMESTAMP)
       RETURNING *`,
      [paymentId, data.cancellation_ID || null, data.return_ID || null, data.amount, payment.currency, data.refund_reason]
    );

    await audit.sqlEvent({
      table: 'tb_refunds',
      operation: 'Create',
      recordId: result.rows[0].ID,
      description: `Solicitud de reembolso del pago ${paymentId} por ${data.amount}`,
      after: result.rows[0],
      client
    });

    return result.rows[0];
  });
}

async function listRefunds(options = {}, actor) {
  assertAuthenticated(actor);
  const filters = {};
  if (options.refund_status) filters.refund_status = options.refund_status;
  if (options.payment_id) filters.payment_ID = options.payment_id;
  if (options.return_id) filters.return_ID = options.return_id;
  if (options.cancellation_id) filters.cancellation_ID = options.cancellation_id;

  if (isStaff(actor)) {
    return repo.list('tb_refunds', {
      filters,
      page: options.page,
      limit: options.limit,
      order: options.order,
      direction: options.direction
    });
  }

  const page = Math.max(Number(options.page) || 1, 1);
  const limit = Math.min(Math.max(Number(options.limit) || 20, 1), 100);
  const offset = (page - 1) * limit;
  const result = await pg.query(
    `SELECT r.* FROM "tb_refunds" r
       JOIN "tb_payments" p ON p."ID" = r."payment_ID"
       JOIN "tb_buyer_orders" o ON o."ID" = p."order_ID"
      WHERE (o."buyer_ID" = $1 OR o."seller_ID" = $1)
      ORDER BY r."ID" DESC LIMIT $2 OFFSET $3`,
    [actor.id, limit, offset]
  );
  return { data: result.rows, meta: { page, limit, total: result.rowCount, pages: 1 } };
}

module.exports = {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  REFUND_STATUSES,
  paymentCreateSchema,
  paymentUpdateSchema,
  refundCreateSchema,
  orderTotal,
  listPayments,
  getPayment,
  createPayment,
  updatePayment,
  listTransactions,
  createRefund,
  listRefunds
};
