'use strict';

const express = require('express');
const simulationService = require('../services/simulationService');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

router.use(requireAuth, requireRole('superadmin'));

router.post(
  '/users',
  asyncHandler(async (req, res) => {
    const job = await simulationService.simulateUsers(req.body || {}, req.user);
    res.status(201).json({ data: job });
  })
);

router.post(
  '/products',
  asyncHandler(async (req, res) => {
    const job = await simulationService.simulateProducts(req.body || {}, req.user);
    res.status(201).json({ data: job });
  })
);

router.post(
  '/orders',
  asyncHandler(async (req, res) => {
    const job = await simulationService.simulateOrders(req.body || {}, req.user);
    res.status(201).json({ data: job });
  })
);

router.post(
  '/addresses',
  asyncHandler(async (req, res) => {
    const job = await simulationService.simulateAddresses(req.body || {}, req.user);
    res.status(201).json({ data: job });
  })
);

router.post(
  '/reviews',
  asyncHandler(async (req, res) => {
    const job = await simulationService.simulateReviews(req.body || {}, req.user);
    res.status(201).json({ data: job });
  })
);

router.post(
  '/shipment-tracking',
  asyncHandler(async (req, res) => {
    const job = await simulationService.simulateTracking(req.body || {}, req.user);
    res.status(201).json({ data: job });
  })
);

router.post(
  '/full',
  asyncHandler(async (req, res) => {
    const job = await simulationService.simulateFull(req.body || {}, req.user);
    res.status(201).json({ data: job });
  })
);

router.get(
  '/jobs/:id',
  asyncHandler(async (req, res) => {
    res.json({ data: await simulationService.getJob(req.params.id, req.user) });
  })
);

router.get(
  '/statistics',
  asyncHandler(async (req, res) => {
    res.json({ data: await simulationService.statistics(req.user) });
  })
);

module.exports = router;
