'use strict';

const express = require('express');
const { z } = require('zod');
const repo = require('../db/repo');
const { parse, idParam, boolQuery } = require('../lib/validate');
const { ROLES, ROLE_DESCRIPTIONS } = require('../config/roles');
const { ORDER_STATUSES } = require('../services/orderService');
const { TRACKING_STATUSES } = require('../db/schemas');
const { PAYMENT_METHODS, PAYMENT_STATUSES, REFUND_STATUSES } = require('../services/paymentService');
const {
  SHIPMENT_STATUSES,
  RETURN_STATUSES,
  CANCELLATION_STATUSES
} = require('../services/afterSalesService');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

const typeCreateSchema = z
  .object({
    code: z.string().trim().min(2).max(30),
    description: z.string().trim().min(1).max(2000),
    status: z.boolean().optional()
  })
  .strict();

const typeUpdateSchema = typeCreateSchema.partial();

function catalogManagers(actor) {
  return Boolean(actor && ['superadmin', 'admin', 'support'].includes(actor.role));
}

router.get('/roles', (req, res) => {
  res.json({
    data: ROLES.map((role) => ({ role, description: ROLE_DESCRIPTIONS[role] || '' }))
  });
});

router.get('/statuses', (req, res) => {
  res.json({
    data: {
      order: ORDER_STATUSES,
      tracking: TRACKING_STATUSES,
      payment: PAYMENT_STATUSES,
      payment_method: PAYMENT_METHODS,
      refund: REFUND_STATUSES,
      shipment: SHIPMENT_STATUSES,
      return: RETURN_STATUSES,
      cancellation: CANCELLATION_STATUSES
    }
  });
});

router.get(
  '/payment-method-types',
  asyncHandler(async (req, res) => {
    const result = await repo.list('tbc_payment_methods_types', {
      filters: { status: boolQuery(req.query.status) },
      q: req.query.q,
      page: req.query.page,
      limit: req.query.limit,
      includeInactive: req.query.includeInactive === 'true'
    });
    res.json(result);
  })
);

router.get(
  '/payment-method-types/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de tipo de pago');
    res.json({ data: await repo.find('tbc_payment_methods_types', id) });
  })
);

router.post(
  '/payment-method-types',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!catalogManagers(req.user)) {
      const { forbidden } = require('../lib/httpError');
      throw forbidden('Solo admin, superadmin o support pueden administrar tipos de pago');
    }
    const data = parse(typeCreateSchema, req.body || {}, 'Tipo de pago invalido');
    const row = await repo.create('tbc_payment_methods_types', data);
    res.status(201).json({ data: row });
  })
);

router.patch(
  '/payment-method-types/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!catalogManagers(req.user)) {
      const { forbidden } = require('../lib/httpError');
      throw forbidden('Solo admin, superadmin o support pueden administrar tipos de pago');
    }
    const id = idParam(req.params.id, 'id de tipo de pago');
    const data = parse(typeUpdateSchema, req.body || {}, 'Tipo de pago invalido');
    const result = await repo.update('tbc_payment_methods_types', id, data);
    res.json({ data: result.after });
  })
);

router.delete(
  '/payment-method-types/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!catalogManagers(req.user)) {
      const { forbidden } = require('../lib/httpError');
      throw forbidden('Solo admin, superadmin o support pueden administrar tipos de pago');
    }
    const id = idParam(req.params.id, 'id de tipo de pago');
    const row = await repo.remove('tbc_payment_methods_types', id);
    res.json({ data: { ID: row.ID, status: row.status } });
  })
);

module.exports = router;
