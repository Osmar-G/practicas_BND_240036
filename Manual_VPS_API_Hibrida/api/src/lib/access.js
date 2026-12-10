'use strict';

const pg = require('../db/postgres');
const { forbidden, notFound } = require('./httpError');
const { isAdmin } = require('../config/roles');

const STAFF_ROLES = ['superadmin', 'admin', 'support'];

function roleOf(actor) {
  return actor ? actor.role : 'not_registered';
}

function isStaff(actor) {
  return Boolean(actor && STAFF_ROLES.includes(actor.role));
}

function isAuthenticated(actor) {
  return Boolean(actor && actor.id);
}

function isSelf(actor, userId) {
  return Boolean(actor && Number(actor.id) === Number(userId));
}

function assertAuthenticated(actor) {
  if (!isAuthenticated(actor)) throw forbidden('Se requiere una cuenta autenticada');
}

function canAccessUser(actor, userId) {
  return isStaff(actor) || isSelf(actor, userId);
}

function assertUserAccess(actor, userId) {
  if (!canAccessUser(actor, userId)) {
    throw forbidden('No tienes permisos sobre los datos de este usuario');
  }
}

function canAccessOrder(actor, order) {
  if (!order || !actor) return false;
  if (isStaff(actor)) return true;
  if (Number(order.buyer_ID) === Number(actor.id)) return true;
  if (Number(order.seller_ID) === Number(actor.id)) return true;
  return false;
}

function assertOrderAccess(actor, order) {
  if (!canAccessOrder(actor, order)) {
    throw forbidden('No tienes permisos sobre este pedido');
  }
}

async function loadOrder(orderId) {
  const result = await pg.query('SELECT * FROM "tb_buyer_orders" WHERE "ID" = $1 LIMIT 1', [orderId]);
  if (!result.rowCount) throw notFound('Pedido no encontrado');
  return result.rows[0];
}

async function isProductSeller(actor, productId) {
  if (!actor) return false;
  if (isAdmin(actor) || actor.role === 'support') return true;
  const result = await pg.query(
    `SELECT 1 FROM "tbd_products_users"
     WHERE "user_ID" = $1 AND "product_ID" = $2 AND "status" = true
     LIMIT 1`,
    [actor.id, productId]
  );
  return result.rowCount > 0;
}

async function assertProductManager(actor, productId) {
  assertAuthenticated(actor);
  const allowed = await isProductSeller(actor, productId);
  if (!allowed) throw forbidden('No tienes permisos sobre este producto');
}

module.exports = {
  STAFF_ROLES,
  roleOf,
  isStaff,
  isAuthenticated,
  isSelf,
  assertAuthenticated,
  canAccessUser,
  assertUserAccess,
  canAccessOrder,
  assertOrderAccess,
  loadOrder,
  isProductSeller,
  assertProductManager
};
