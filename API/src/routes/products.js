'use strict';

const express = require('express');
const catalogService = require('../services/catalogService');
const nosql = require('../services/nosqlService');
const { isStaff } = require('../lib/access');
const { idParam, boolQuery } = require('../lib/validate');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

/* --------------------------- Catalogo publico --------------------------- */

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await catalogService.listProducts({
      status: boolQuery(req.query.status),
      SKU: req.query.SKU,
      seller_id: req.query.seller_id,
      category_id: req.query.category_id,
      min_price: req.query.min_price,
      max_price: req.query.max_price,
      q: req.query.q,
      page: req.query.page,
      limit: req.query.limit,
      order: req.query.order,
      direction: req.query.direction,
      includeInactive: req.query.includeInactive === 'true'
    });
    res.json(result);
  })
);

router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await catalogService.createProduct(req.body || {}, req.user);
    res.status(201).json({ data: result });
  })
);

router.get(
  '/:id/detail',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de producto');
    const result = await catalogService.productDetail(id);
    res.json({ data: result });
  })
);

/* ------------------------------- Vendedores ----------------------------- */

router.get(
  '/:id/sellers',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de producto');
    const product = await catalogService.findProduct(id);
    if (!product) {
      const { notFound } = require('../lib/httpError');
      throw notFound('Producto no encontrado');
    }
    res.json({ data: await catalogService.listProductSellers(id) });
  })
);

router.post(
  '/:id/sellers',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de producto');
    const result = await catalogService.addProductSeller(id, req.body || {}, req.user);
    res.status(201).json({ data: result });
  })
);

router.delete(
  '/:id/sellers/:userId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de producto');
    const userId = idParam(req.params.userId, 'id de usuario');
    const result = await catalogService.removeProductSeller(id, userId, req.user);
    res.json({ data: result });
  })
);

/* -------------------------------- Resenas ------------------------------- */

router.get(
  '/:id/reviews',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de producto');
    const result = await nosql.listReviews(id, {
      page: req.query.page,
      limit: req.query.limit,
      direction: req.query.direction,
      rating: req.query.rating,
      user_id: req.query.user_id,
      includeHidden: req.query.includeHidden === 'true',
      status: req.query.status
    });
    res.json(result);
  })
);

router.post(
  '/:id/reviews',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de producto');
    const result = await nosql.createReview(req.user, id, req.body || {});
    res.status(201).json({ data: result });
  })
);

router.get(
  '/:pid/reviews/:id',
  asyncHandler(async (req, res) => {
    const pid = idParam(req.params.pid, 'id de producto');
    const result = await nosql.getReview(pid, req.params.id);
    res.json({ data: result });
  })
);

router.patch(
  '/:pid/reviews/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const pid = idParam(req.params.pid, 'id de producto');
    const result = await nosql.updateReview(req.user, pid, req.params.id, req.body || {}, {
      canModerate: isStaff(req.user)
    });
    res.json({ data: result });
  })
);

router.delete(
  '/:pid/reviews/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const pid = idParam(req.params.pid, 'id de producto');
    const result = await nosql.deleteReview(req.user, pid, req.params.id, {
      canModerate: isStaff(req.user)
    });
    res.json({ data: result });
  })
);

/* --------------------------- Ficha y escritura -------------------------- */

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de producto');
    const result = await catalogService.getProduct(id);
    res.json({ data: result });
  })
);

router.patch(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de producto');
    const result = await catalogService.updateProduct(id, req.body || {}, req.user);
    res.json({ data: result });
  })
);

router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de producto');
    const result = await catalogService.deleteProduct(id, req.user);
    res.json({ data: result });
  })
);

module.exports = router;
