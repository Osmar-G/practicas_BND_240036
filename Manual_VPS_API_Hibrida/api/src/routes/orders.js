'use strict';

const express = require('express');
const orderService = require('../services/orderService');
const paymentService = require('../services/paymentService');
const nosql = require('../services/nosqlService');
const { loadOrder, assertOrderAccess } = require('../lib/access');
const { idParam, boolQuery } = require('../lib/validate');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await orderService.listOrders(
      {
        status: req.query.status,
        buyer_id: req.query.buyer_id,
        seller_id: req.query.seller_id,
        from: req.query.from,
        to: req.query.to,
        page: req.query.page,
        limit: req.query.limit,
        order: req.query.order,
        direction: req.query.direction,
        includeInactive: req.query.includeInactive === 'true'
      },
      req.user
    );
    res.json(result);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const idempotencyKey = req.header('idempotency-key');
    const result = await orderService.createOrder(req.body || {}, req.user, { idempotencyKey });
    const status = result.idempotent || result.tracking_pending ? 200 : 201;
    res.status(status).json({ data: result });
  })
);

router.get(
  '/:id/detail',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de pedido');
    res.json({ data: await orderService.orderDetail(id, req.user) });
  })
);

router.patch(
  '/:id/status',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de pedido');
    const result = await orderService.updateOrderStatus(id, req.body || {}, req.user);
    res.status(result.tracking_pending ? 202 : 200).json({ data: result });
  })
);

router.post(
  '/:id/payments',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de pedido');
    const result = await paymentService.createPayment(id, req.body || {}, req.user);
    res.status(201).json({ data: result });
  })
);

/* ------------------------------ Seguimiento ----------------------------- */

router.get(
  '/:oid/tracking',
  asyncHandler(async (req, res) => {
    const oid = idParam(req.params.oid, 'id de pedido');
    const order = await loadOrder(oid);
    assertOrderAccess(req.user, order);
    const result = await nosql.listTracking(oid, {
      page: req.query.page,
      limit: req.query.limit,
      includeInactive: req.query.includeInactive === 'true'
    });
    res.json(result);
  })
);

router.post(
  '/:oid/tracking',
  asyncHandler(async (req, res) => {
    const oid = idParam(req.params.oid, 'id de pedido');
    const result = await nosql.createTracking(req.user, oid, req.body || {});
    res.status(201).json({ data: result });
  })
);

router.get(
  '/:oid/tracking/:id',
  asyncHandler(async (req, res) => {
    const oid = idParam(req.params.oid, 'id de pedido');
    const order = await loadOrder(oid);
    assertOrderAccess(req.user, order);
    res.json({ data: await nosql.getTracking(oid, req.params.id) });
  })
);

router.patch(
  '/:oid/tracking/:id',
  asyncHandler(async (req, res) => {
    const oid = idParam(req.params.oid, 'id de pedido');
    const result = await nosql.updateTracking(req.user, oid, req.params.id, req.body || {});
    res.json({ data: result });
  })
);

router.delete(
  '/:oid/tracking/:id',
  asyncHandler(async (req, res) => {
    const oid = idParam(req.params.oid, 'id de pedido');
    const result = await nosql.deleteTracking(req.user, oid, req.params.id);
    res.json({ data: result });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de pedido');
    res.json({ data: await orderService.getOrder(id, req.user) });
  })
);

module.exports = router;
