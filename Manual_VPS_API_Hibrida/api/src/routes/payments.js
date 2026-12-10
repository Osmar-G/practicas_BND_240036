'use strict';

const express = require('express');
const paymentService = require('../services/paymentService');
const { idParam } = require('../lib/validate');
const { badRequest } = require('../lib/httpError');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await paymentService.listPayments(
      {
        order_id: req.query.order_id,
        payment_status: req.query.payment_status,
        payment_method: req.query.payment_method,
        page: req.query.page,
        limit: req.query.limit
      },
      req.user
    );
    res.json(result);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { order_id: orderId, ...body } = req.body || {};
    if (!orderId) throw badRequest('Debes indicar order_id');
    const result = await paymentService.createPayment(idParam(orderId, 'order_id'), body, req.user);
    res.status(201).json({ data: result });
  })
);

router.get(
  '/refunds',
  asyncHandler(async (req, res) => {
    const result = await paymentService.listRefunds(
      {
        refund_status: req.query.refund_status,
        payment_id: req.query.payment_id,
        return_id: req.query.return_id,
        cancellation_id: req.query.cancellation_id,
        page: req.query.page,
        limit: req.query.limit
      },
      req.user
    );
    res.json(result);
  })
);

router.get(
  '/:id/transactions',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de pago');
    res.json({ data: await paymentService.listTransactions(id, req.user) });
  })
);

router.post(
  '/:id/refunds',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de pago');
    const result = await paymentService.createRefund(id, req.body || {}, req.user);
    res.status(201).json({ data: result });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de pago');
    res.json({ data: await paymentService.getPayment(id, req.user) });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de pago');
    const result = await paymentService.updatePayment(id, req.body || {}, req.user);
    res.json({ data: result });
  })
);

module.exports = router;
