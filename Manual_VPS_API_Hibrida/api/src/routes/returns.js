'use strict';

const express = require('express');
const afterSales = require('../services/afterSalesService');
const { idParam } = require('../lib/validate');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await afterSales.listReturns(
      {
        order_id: req.query.order_id,
        return_status: req.query.return_status,
        includeInactive: req.query.includeInactive === 'true',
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
    const result = await afterSales.createReturn(req.body || {}, req.user);
    res.status(201).json({ data: result });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de devolucion');
    res.json({ data: await afterSales.getReturn(id, req.user) });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de devolucion');
    const result = await afterSales.updateReturn(id, req.body || {}, req.user);
    res.json({ data: result });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de devolucion');
    res.json({ data: await afterSales.deleteReturn(id, req.user) });
  })
);

module.exports = router;
