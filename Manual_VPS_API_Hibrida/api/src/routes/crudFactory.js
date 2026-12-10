'use strict';

const express = require('express');
const repo = require('../db/repo');
const { getTable } = require('../db/tables');
const { unauthorized, forbidden, notFound } = require('../lib/httpError');
const { isStaff } = require('../lib/access');

/**
 * Construye un router CRUD para una tabla del modelo.
 * - `keys`: nombre de los parametros de ruta que forman la llave (simple o compuesta).
 * - `ownerColumn`: para exigir propiedad cuando el actor no es staff/soporte.
 * - `readRoles`/`writeRoles`: null = publico; array = roles permitidos.
 */
function crudRouter({
  table,
  keys = ['id'],
  ownerColumn = null,
  readRoles = null,
  createRoles = ['superadmin', 'admin'],
  updateRoles = ['superadmin', 'admin'],
  deleteRoles = ['superadmin', 'admin'],
  beforeCreate = null,
  beforeUpdate = null,
  filterList = null,
  allowDelete = true,
  label = null
}) {
  const meta = getTable(table);
  const router = express.Router();
  const resourceLabel = label || meta.label;

  function keyOf(req) {
    const where = {};
    keys.forEach((key, index) => {
      where[meta.pk[index] || key] = req.params[key];
    });
    return where;
  }

  function checkRoles(actor, roles, action) {
    if (roles === null) return;
    if (!actor) throw unauthorized('Se requiere autenticacion para esta operacion');
    if (!roles.includes(actor.role)) {
      throw forbidden(`El rol ${actor.role} no puede ${action} ${resourceLabel.toLowerCase()}`, {
        allowed_roles: roles
      });
    }
  }

  function assertRowAccess(actor, row) {
    if (!ownerColumn) return;
    if (isStaff(actor)) return;
    if (!actor) throw unauthorized('Se requiere autenticacion');
    if (Number(row[ownerColumn]) !== Number(actor.id)) {
      throw notFound(`${resourceLabel} no encontrado`);
    }
  }

  router.get('/', async (req, res, next) => {
    try {
      checkRoles(req.user, readRoles, 'consultar');
      const filters = {};
      const allowed = new Set(meta.filterable);
      for (const [key, value] of Object.entries(req.query)) {
        if (!allowed.has(key)) continue;
        filters[key] = value;
      }
      if (ownerColumn && !isStaff(req.user)) {
        if (!req.user) throw unauthorized('Se requiere autenticacion');
        filters[ownerColumn] = req.user.id;
      }
      if (filterList) filterList(filters, req);

      const result = await repo.list(table, {
        filters,
        q: req.query.q,
        page: req.query.page,
        limit: req.query.limit,
        order: req.query.order,
        direction: req.query.direction,
        includeInactive: req.query.includeInactive === 'true'
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      checkRoles(req.user, readRoles, 'consultar');
      const where = keys.length === 1 ? { [meta.pk[0]]: req.params[keys[0]] } : keyOf(req);
      const row = await repo.findWhere(table, where);
      if (!row) throw notFound(`${resourceLabel} no encontrado`);
      assertRowAccess(req.user, row);
      res.json({ data: row });
    } catch (error) {
      next(error);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      checkRoles(req.user, createRoles, 'crear');
      let data = { ...req.body };
      if (beforeCreate) data = await beforeCreate(data, req.user, req);
      const row = await repo.create(table, data);
      res.status(201).json({ data: row });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      checkRoles(req.user, updateRoles, 'actualizar');
      const where = keys.length === 1 ? { [meta.pk[0]]: req.params[keys[0]] } : keyOf(req);
      const current = await repo.findWhere(table, where);
      if (!current) throw notFound(`${resourceLabel} no encontrado`);
      assertRowAccess(req.user, current);
      let data = { ...req.body };
      if (beforeUpdate) data = await beforeUpdate(data, current, req.user, req);
      const result = await repo.updateWhere(table, where, data);
      res.json({ data: result.after });
    } catch (error) {
      next(error);
    }
  });

  if (allowDelete) {
    router.delete('/:id', async (req, res, next) => {
      try {
        checkRoles(req.user, deleteRoles, 'eliminar');
        const where = keys.length === 1 ? { [meta.pk[0]]: req.params[keys[0]] } : keyOf(req);
        const current = await repo.findWhere(table, where);
        if (!current) throw notFound(`${resourceLabel} no encontrado`);
        assertRowAccess(req.user, current);
        const row = await repo.removeWhere(table, where);
        res.json({ data: row });
      } catch (error) {
        next(error);
      }
    });
  }

  return router;
}

module.exports = { crudRouter };
