'use strict';

const jwt = require('jsonwebtoken');
const env = require('../config/env');
const pg = require('../db/postgres');
const { getContext } = require('../lib/asyncContext');
const { unauthorized, forbidden } = require('../lib/httpError');
const { isAdmin } = require('../config/roles');

function extractToken(req) {
  const header = req.header('authorization') || '';
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (!/^Bearer$/i.test(scheme || '') || !token) return null;
  return token.trim();
}

async function loadUser(id) {
  const result = await pg.query(
    `SELECT "ID", "email", "nick", "role", "status", "creation_date", "last_login"
     FROM "db_users" WHERE "ID" = $1 LIMIT 1`,
    [id]
  );
  return result.rows[0] || null;
}

/**
 * Autenticacion opcional: si llega un token, se valida y se carga el usuario
 * real desde la base. Un token invalido/expirado produce 401 incluso en rutas
 * publicas (regla AU-03 de la guia).
 */
async function authenticate(req, res, next) {
  const token = extractToken(req);
  if (!token) return next();

  try {
    const payload = jwt.verify(token, env.auth.jwtSecret, {
      issuer: env.auth.jwtIssuer,
      algorithms: ['HS256']
    });
    if (!payload || !payload.sub) throw new Error('Token sin sujeto');

    const user = await loadUser(payload.sub);
    if (!user || user.status === false) {
      throw unauthorized('La cuenta no existe o esta inactiva');
    }

    req.user = {
      id: Number(user.ID),
      ID: Number(user.ID),
      email: user.email,
      nick: user.nick,
      role: user.role || 'common',
      tokenRole: payload.role || null,
      lastLogin: user.last_login
    };

    const ctx = getContext();
    if (ctx) ctx.actor = req.user;
    return next();
  } catch (error) {
    if (error.status) return next(error);
    return next(unauthorized('Token invalido o expirado', { reason: error.message }));
  }
}

function requireAuth(req, res, next) {
  if (!req.user) return next(unauthorized('Se requiere un JWT valido para este recurso'));
  return next();
}

function requireRole(...roles) {
  const allowed = roles.flat();
  return (req, res, next) => {
    if (!req.user) return next(unauthorized('Se requiere un JWT valido para este recurso'));
    if (!allowed.includes(req.user.role)) {
      return next(
        forbidden(`El rol ${req.user.role} no tiene acceso a esta operacion`, { allowed_roles: allowed })
      );
    }
    return next();
  };
}

function requireAdmin(req, res, next) {
  if (!req.user) return next(unauthorized('Se requiere un JWT valido para este recurso'));
  if (!isAdmin(req.user)) return next(forbidden('Se requiere rol admin o superadmin'));
  return next();
}

function signToken(user) {
  return jwt.sign(
    {
      sub: String(user.ID),
      role: user.role,
      email: user.email,
      nick: user.nick
    },
    env.auth.jwtSecret,
    {
      algorithm: 'HS256',
      issuer: env.auth.jwtIssuer,
      expiresIn: env.auth.jwtExpiresIn
    }
  );
}

module.exports = { authenticate, requireAuth, requireRole, requireAdmin, signToken, extractToken, loadUser };
