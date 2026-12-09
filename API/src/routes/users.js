'use strict';

const express = require('express');
const userService = require('../services/userService');
const nosql = require('../services/nosqlService');
const { assertUserAccess } = require('../lib/access');
const { idParam, boolQuery } = require('../lib/validate');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await userService.listUsers(
      {
        email: req.query.email,
        nick: req.query.nick,
        role: req.query.role,
        status: boolQuery(req.query.status),
        q: req.query.q,
        page: req.query.page,
        limit: req.query.limit,
        order: req.query.order,
        direction: req.query.direction,
        includeInactive: req.query.includeInactive === 'true'
      },
      req.user
    );
    res.json(result);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const result = await userService.createUser(req.body || {}, req.user);
    res.status(201).json({ data: result });
  })
);

router.get(
  '/:id/profile',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de usuario');
    const result = await userService.profile(id, req.user);
    res.json({ data: result });
  })
);

router.get(
  '/:uid/addresses',
  asyncHandler(async (req, res) => {
    const uid = idParam(req.params.uid, 'id de usuario');
    assertUserAccess(req.user, uid);
    const result = await nosql.listAddresses(uid, {
      page: req.query.page,
      limit: req.query.limit,
      includeInactive: req.query.includeInactive === 'true',
      is_default: boolQuery(req.query.is_default)
    });
    res.json(result);
  })
);

router.post(
  '/:uid/addresses',
  asyncHandler(async (req, res) => {
    const uid = idParam(req.params.uid, 'id de usuario');
    const result = await nosql.createAddress(req.user, uid, req.body || {});
    res.status(201).json({ data: result });
  })
);

router.get(
  '/:uid/addresses/:id',
  asyncHandler(async (req, res) => {
    const uid = idParam(req.params.uid, 'id de usuario');
    assertUserAccess(req.user, uid);
    const result = await nosql.getAddress(uid, req.params.id);
    res.json({ data: result });
  })
);

router.patch(
  '/:uid/addresses/:id',
  asyncHandler(async (req, res) => {
    const uid = idParam(req.params.uid, 'id de usuario');
    const result = await nosql.updateAddress(req.user, uid, req.params.id, req.body || {});
    res.json({ data: result });
  })
);

router.delete(
  '/:uid/addresses/:id',
  asyncHandler(async (req, res) => {
    const uid = idParam(req.params.uid, 'id de usuario');
    const result = await nosql.deleteAddress(req.user, uid, req.params.id);
    res.json({ data: result });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de usuario');
    const result = await userService.getUser(id, req.user);
    res.json({ data: result });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de usuario');
    const result = await userService.updateUser(id, req.body || {}, req.user);
    res.json({ data: result });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id, 'id de usuario');
    const result = await userService.deleteUser(id, req.user);
    res.json({ data: result });
  })
);

module.exports = router;
