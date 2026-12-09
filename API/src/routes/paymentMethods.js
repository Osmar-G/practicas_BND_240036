'use strict';

const express = require('express');
const { z } = require('zod');
const pg = require('../db/postgres');
const repo = require('../db/repo');
const { parse } = require('../lib/validate');
const { idParam } = require('../lib/validate');
const { forbidden, notFound } = require('../lib/httpError');
const { isStaff } = require('../lib/access');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

const methodSchema = z
  .object({
    payment_method_type_ID: z.coerce.number().int().positive(),
    provider: z.string().trim().min(1).max(60),
    provider_method_ref: z.string().trim().min(1).max(255),
    label: z.string().trim().max(100).optional(),
    last_four: z.string().trim().regex(/^\d{4}$/).optional(),
    is_default: z.boolean().optional(),
    status: z.boolean().optional()
  })
  .strict();

const methodUpdateSchema = methodSchema.partial().omit({ payment_method_type_ID: true, provider: true, provider_method_ref: true });

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filters = {};
    if (isStaff(req.user) && req.query.user_id) filters.user_ID = idParam(req.query.user_id, 'user_id');
    else filters.user_ID = req.user.id;
    if (req.query.status !== undefined) filters.status = req.query.status === 'true';
    const result = await repo.list('tbd_user_payment_methods', {
      filters,
      page: req.query.page,
      limit: req.query.limit,
      includeInactive: req.query.includeInactive === 'true'
    });
    res.json({ data: result.data, meta: result.meta });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const data = parse(methodSchema, req.body || {}, 'Metodo de pago invalido');
    const type = await pg.query(
      'SELECT "ID" FROM "tbc_payment_methods_types" WHERE "ID" = $1 AND "status" = true LIMIT 1',
      [data.payment_method_type_ID]
    );
    if (!type.rowCount) throw notFound('El tipo de metodo de pago no existe o esta inactivo');

    if (data.is_default) {
      await pg.query(
        'UPDATE "tbd_user_payment_methods" SET "is_default" = false, "last_update" = CURRENT_TIMESTAMP WHERE "user_ID" = $1',
        [req.user.id]
      );
    }
    const row = await repo.create('tbd_user_payment_methods', { ...data, user_ID: req.user.id });
    res.status(201).json({ data: row });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de metodo de pago');
    const row = await repo.find('tbd_user_payment_methods', id);
    if (!row) throw notFound('Metodo de pago no encontrado');
    if (!isStaff(req.user) && Number(row.user_ID) !== Number(req.user.id)) {
      throw notFound('Metodo de pago no encontrado');
    }
    res.json({ data: row });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de metodo de pago');
    const row = await repo.find('tbd_user_payment_methods', id);
    if (!row) throw notFound('Metodo de pago no encontrado');
    if (Number(row.user_ID) !== Number(req.user.id) && !isStaff(req.user)) {
      throw forbidden('No tienes permisos sobre este metodo de pago');
    }
    const data = parse(methodUpdateSchema, req.body || {}, 'Metodo de pago invalido');
    if (data.is_default) {
      await pg.query(
        'UPDATE "tbd_user_payment_methods" SET "is_default" = false, "last_update" = CURRENT_TIMESTAMP WHERE "user_ID" = $1 AND "ID" <> $2',
        [row.user_ID, id]
      );
    }
    const result = await repo.update('tbd_user_payment_methods', id, data);
    res.json({ data: result.after });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de metodo de pago');
    const row = await repo.find('tbd_user_payment_methods', id);
    if (!row) throw notFound('Metodo de pago no encontrado');
    if (Number(row.user_ID) !== Number(req.user.id) && !isStaff(req.user)) {
      throw forbidden('No tienes permisos sobre este metodo de pago');
    }
    const removed = await repo.remove('tbd_user_payment_methods', id);
    res.json({ data: { ID: removed.ID, status: removed.status } });
  })
);

module.exports = router;
