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
    const result = await afterSales.listShipments(
      {
        order_id: req.query.order_id,
        shipment_status: req.query.shipment_status,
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
    const result = await afterSales.createShipment(req.body || {}, req.user);
    res.status(201).json({ data: result });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de envio');
    res.json({ data: await afterSales.getShipment(id, req.user) });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de envio');
    const result = await afterSales.updateShipment(id, req.body || {}, req.user);
    res.json({ data: result });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de envio');
    res.json({ data: await afterSales.deleteShipment(id, req.user) });
  })
);

module.exports = router;
