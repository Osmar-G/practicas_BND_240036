'use strict';

const express = require('express');
const pg = require('../db/postgres');
const mongo = require('../db/mongo');
const env = require('../config/env');
const pkg = require('../../package.json');
const { asyncHandler } = require('./helpers');

const router = express.Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const started = Date.now();
    const [postgres, mongodb] = await Promise.all([pg.healthCheck(), mongo.healthCheck()]);
    const up = postgres.status === 'up' && mongodb.status === 'up';
    res.status(200).json({
      status: up ? 'ok' : 'degraded',
      service: 'ecommerce-hybrid-api',
      version: pkg.version,
      environment: env.nodeEnv,
      uptime_seconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      latency_ms: Date.now() - started,
      dependencies: {
        postgres: {
          status: postgres.status,
          latency_ms: postgres.latency_ms,
          ...(postgres.error && !env.isProduction ? { error: postgres.error } : {})
        },
        mongodb: {
          status: mongodb.status,
          latency_ms: mongodb.latency_ms,
          ...(mongodb.error && !env.isProduction ? { error: mongodb.error } : {})
        }
      }
    });
  })
);

module.exports = router;
