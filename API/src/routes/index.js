'use strict';

const express = require('express');
const health = require('./health');
const auth = require('./auth');
const users = require('./users');
const products = require('./products');
const categories = require('./categories');
const orders = require('./orders');
const carts = require('./carts');
const payments = require('./payments');
const shipments = require('./shipments');
const returns = require('./returns');
const cancellations = require('./cancellations');
const wishlist = require('./wishlist');
const paymentMethods = require('./paymentMethods');
const catalogs = require('./catalogs');
const logs = require('./logs');
const simulation = require('./simulation');

const router = express.Router();

router.get('/', (req, res) => {
  res.json({
    data: {
      name: 'E-Commerce Hybrid API',
      version: 'v1',
      docs: '/docs',
      openapi: '/openapi.json',
      health: '/health',
      resources: [
        'auth',
        'users',
        'products',
        'categories',
        'orders',
        'cart',
        'payments',
        'shipments',
        'returns',
        'cancellations',
        'wishlist',
        'payment-methods',
        'catalogs',
        'logs',
        'simulation'
      ]
    }
  });
});

router.use('/health', health);
router.use('/auth', auth);
router.use('/users', users);
router.use('/products', products);
router.use('/categories', categories);
router.use('/orders', orders);
router.use('/cart', carts);
router.use('/payments', payments);
router.use('/shipments', shipments);
router.use('/returns', returns);
router.use('/cancellations', cancellations);
router.use('/wishlist', wishlist);
router.use('/payment-methods', paymentMethods);
router.use('/catalogs', catalogs);
router.use('/logs', logs);
router.use('/simulation', simulation);

module.exports = router;
