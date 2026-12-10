'use strict';

const express = require('express');
const orderService = require('../services/orderService');
const { idParam } = require('../lib/validate');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ data: await orderService.getMyCart(req.user) });
  })
);

router.post(
  '/items',
  asyncHandler(async (req, res) => {
    const result = await orderService.addCartItem(req.user, req.body || {});
    res.status(201).json({ data: result });
  })
);

router.patch(
  '/items/:productId/:providerId',
  asyncHandler(async (req, res) => {
    const productId = idParam(req.params.productId, 'id de producto');
    const providerId = idParam(req.params.providerId, 'id de proveedor');
    const result = await orderService.updateCartItem(req.user, productId, providerId, req.body || {});
    res.json({ data: result });
  })
);

router.delete(
  '/items/:productId/:providerId',
  asyncHandler(async (req, res) => {
    const productId = idParam(req.params.productId, 'id de producto');
    const providerId = idParam(req.params.providerId, 'id de proveedor');
    const result = await orderService.removeCartItem(req.user, productId, providerId);
    res.json({ data: result });
  })
);

router.delete(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ data: await orderService.clearCart(req.user) });
  })
);

router.post(
  '/checkout',
  asyncHandler(async (req, res) => {
    const result = await orderService.checkoutCart(req.user, req.body || {});
    res.status(201).json({ data: result });
  })
);

module.exports = router;
