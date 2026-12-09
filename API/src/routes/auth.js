'use strict';

const express = require('express');
const authService = require('../services/authService');
const audit = require('../lib/audit');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('./helpers');

const router = express.Router();

/**
 * Registro publico. El rol siempre es `common`; cualquier intento de enviar
 * un rol privilegiado se ignora porque el servicio solo acepta los campos
 * permitidos del perfil.
 */
router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const result = await authService.register({
      email: body.email,
      nick: body.nick,
      password: body.password,
      person: body.person || body
    });
    res.status(201).json({ data: result });
  })
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const result = await authService.login({
      identifier: body.identifier,
      email: body.email,
      nick: body.nick,
      password: body.password,
      ip: req.ip
    });
    res.json({ data: result });
  })
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await authService.me(req.user.id);
    res.json({ data: result });
  })
);

/** Cierre de sesion informativo (JWT sin estado); deja constancia en la bitacora. */
router.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    await audit.nosqlEvent({
      collection: 'auth',
      operation: 'Logout',
      recordId: req.user.id,
      description: `Cierre de sesion de ${req.user.nick}`,
      source: 'auth'
    });
    res.json({ data: { message: 'Sesion cerrada. Descarta el token en el cliente.' } });
  })
);

module.exports = router;
