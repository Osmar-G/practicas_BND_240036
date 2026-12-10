'use strict';

const ROLES = ['superadmin', 'admin', 'seller', 'buyer', 'support', 'common', 'not_registered'];

const ROLE_DESCRIPTIONS = {
  superadmin: 'Administracion integral, roles, auditoria completa.',
  admin: 'Gestion operativa, usuarios, catalogo y auditoria autorizada.',
  seller: 'Productos propios y pedidos/ventas que le correspondan.',
  buyer: 'Perfil, domicilios, pedidos y resenas propias.',
  support: 'Consultas de soporte y cambios expresamente autorizados.',
  common: 'Catalogo, perfil propio y operaciones basicas.',
  not_registered: 'Visitante anonimo: solo lectura publica y registro.'
};

const ADMIN_ROLES = ['superadmin', 'admin'];
const CATALOG_MANAGER_ROLES = ['superadmin', 'admin', 'support'];

function isAdmin(user) {
  return Boolean(user && ADMIN_ROLES.includes(user.role));
}

function isSuperadmin(user) {
  return Boolean(user && user.role === 'superadmin');
}

function canManageCatalog(user) {
  return Boolean(user && CATALOG_MANAGER_ROLES.includes(user.role));
}

function roleExists(role) {
  return ROLES.includes(role);
}

module.exports = {
  ROLES,
  ROLE_DESCRIPTIONS,
  ADMIN_ROLES,
  CATALOG_MANAGER_ROLES,
  isAdmin,
  isSuperadmin,
  canManageCatalog,
  roleExists
};
