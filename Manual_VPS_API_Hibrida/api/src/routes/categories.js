'use strict';

const express = require('express');
const catalogService = require('../services/catalogService');
const { idParam, boolQuery } = require('../lib/validate');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await catalogService.listCategories({
      status: boolQuery(req.query.status),
      sup_id_category: req.query.sup_id_category,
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

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de categoria');
    res.json({ data: await catalogService.getCategory(id) });
  })
);

router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await catalogService.createCategory(req.body || {}, req.user);
    res.status(201).json({ data: result });
  })
);

router.patch(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de categoria');
    const result = await catalogService.updateCategory(id, req.body || {}, req.user);
    res.json({ data: result });
  })
);

router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de categoria');
    const result = await catalogService.deleteCategory(id, req.user);
    res.json({ data: result });
  })
);

module.exports = router;
