'use strict';

const express = require('express');
const logService = require('../services/logService');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

router.use(requireAuth);

function logOptions(req) {
  return {
    table_name: req.query.table_name,
    table_operation: req.query.table_operation,
    db_user: req.query.db_user,
    record_id: req.query.record_id,
    actor_id: req.query.actor_id,
    actor_role: req.query.actor_role,
    outcome: req.query.outcome,
    http_status: req.query.http_status,
    request_id: req.query.request_id,
    endpoint: req.query.endpoint,
    source: req.query.source,
    engine: req.query.engine,
    collection: req.query.collection,
    resource: req.query.resource,
    operation: req.query.operation,
    from: req.query.from,
    to: req.query.to,
    q: req.query.q,
    page: req.query.page,
    limit: req.query.limit,
    order: req.query.order,
    direction: req.query.direction
  };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await logService.listCombined(logOptions(req), req.user));
  })
);

router.get(
  '/sql',
  asyncHandler(async (req, res) => {
    res.json(await logService.listSqlLogs(logOptions(req), req.user));
  })
);

router.get(
  '/nosql',
  asyncHandler(async (req, res) => {
    res.json(await logService.listNosqlLogs(logOptions(req), req.user));
  })
);

router.get(
  '/statistics',
  asyncHandler(async (req, res) => {
    res.json({ data: await logService.statistics(logOptions(req), req.user) });
  })
);

router.get(
  '/requests/:requestId',
  asyncHandler(async (req, res) => {
    res.json({ data: await logService.requestTrace(req.params.requestId, req.user) });
  })
);

module.exports = router;
