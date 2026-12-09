'use strict';

const express = require('express');
const pg = require('../db/postgres');
const repo = require('../db/repo');
const audit = require('../lib/audit');
const { notFound, unprocessable } = require('../lib/httpError');
const { idParam } = require('../lib/validate');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await pg.query(
      `SELECT w."user_ID", w."product_ID", w."status", w."creation_date", w."last_update",
              p."SKU", p."name", p."current_price", p."current_stock", p."status" AS product_status
         FROM "tbd_users_wishlist_products" w
         JOIN "tb_products" p ON p."ID" = w."product_ID"
        WHERE w."user_ID" = $1 AND w."status" = true
        ORDER BY w."creation_date" DESC`,
      [req.user.id]
    );
    res.json({ data: result.rows });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const productId = idParam((req.body || {}).product_id, 'product_id');
    const product = await pg.query('SELECT "ID", "status" FROM "tb_products" WHERE "ID" = $1 LIMIT 1', [productId]);
    if (!product.rowCount) throw notFound('Producto no encontrado');
    if (product.rows[0].status === false) throw unprocessable('El producto esta inactivo');

    const result = await pg.query(
      `INSERT INTO "tbd_users_wishlist_products" ("user_ID", "product_ID", "status", "creation_date", "last_update")
       VALUES ($1, $2, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT ("user_ID", "product_ID")
       DO UPDATE SET "status" = true, "last_update" = CURRENT_TIMESTAMP
       RETURNING *`,
      [req.user.id, productId]
    );

    await audit.sqlEvent({
      table: 'tbd_users_wishlist_products',
      operation: 'Create',
      recordId: productId,
      description: `Producto ${productId} agregado a la lista de deseos del usuario ${req.user.id}`,
      after: result.rows[0]
    });
    res.status(201).json({ data: result.rows[0] });
  })
);

router.get(
  '/:productId',
  asyncHandler(async (req, res) => {
    const productId = idParam(req.params.productId, 'id de producto');
    const row = await repo.findWhere('tbd_users_wishlist_products', {
      user_ID: req.user.id,
      product_ID: productId
    });
    if (!row || row.status === false) throw notFound('El producto no esta en la lista de deseos');
    res.json({ data: row });
  })
);

router.delete(
  '/:productId',
  asyncHandler(async (req, res) => {
    const productId = idParam(req.params.productId, 'id de producto');
    const row = await repo.removeWhere('tbd_users_wishlist_products', {
      user_ID: req.user.id,
      product_ID: productId
    });
    res.json({ data: { user_ID: row.user_ID, product_ID: row.product_ID, status: row.status } });
  })
);

module.exports = router;
