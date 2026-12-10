'use strict';

const { z } = require('zod');
const pg = require('../db/postgres');
const repo = require('../db/repo');
const audit = require('../lib/audit');
const { parse } = require('../lib/validate');
const {
  hashPassword,
  sanitizeUser,
  findPersonByUser
} = require('./authService');
const nosql = require('./nosqlService');
const {
  isStaff,
  isSelf,
  assertAuthenticated
} = require('../lib/access');
const {
  badRequest,
  forbidden,
  notFound,
  conflict,
  unprocessable
} = require('../lib/httpError');
const { ROLES, roleExists } = require('../config/roles');

const GENDERS = ['hombre', 'mujer', 'Prefiero no decirlo'];

const userCreateSchema = z
  .object({
    email: z.string().trim().email().max(100),
    nick: z.string().trim().min(3).max(50),
    password: z.string().min(8).max(100),
    role: z.string().trim().optional(),
    status: z.boolean().optional(),
    courtesy_title: z.string().trim().max(50).optional(),
    given_names: z.string().trim().min(1).max(150),
    family_names: z.string().trim().max(150).optional(),
    birth_date: z.string().trim().max(10).optional(),
    gender: z.enum(GENDERS).optional(),
    country_code: z.string().trim().length(2).optional(),
    phone: z.string().trim().max(25).optional()
  })
  .strict();

const userUpdateSchema = z
  .object({
    email: z.string().trim().email().max(100).optional(),
    nick: z.string().trim().min(3).max(50).optional(),
    password: z.string().min(8).max(100).optional(),
    role: z.string().trim().optional(),
    status: z.boolean().optional(),
    courtesy_title: z.string().trim().max(50).optional(),
    given_names: z.string().trim().min(1).max(150).optional(),
    family_names: z.string().trim().max(150).optional(),
    birth_date: z.string().trim().max(10).optional(),
    gender: z.enum(GENDERS).optional(),
    country_code: z.string().trim().length(2).optional(),
    phone: z.string().trim().max(25).optional()
  })
  .strict();

function assertRoleAssignment(actor, role) {
  if (!role) return;
  if (!roleExists(role)) throw unprocessable(`Rol invalido. Valores permitidos: ${ROLES.join(', ')}`);
  if (role === 'superadmin' && actor.role !== 'superadmin') {
    throw forbidden('Solo un superadmin puede asignar el rol superadmin');
  }
}

async function listUsers(options, actor) {
  assertAuthenticated(actor);
  if (!isStaff(actor)) throw forbidden('Solo admin, superadmin o support pueden listar usuarios');
  const filters = {};
  if (options.email) filters.email = options.email;
  if (options.nick) filters.nick = options.nick;
  if (options.status !== undefined) filters.status = options.status;
  if (options.role) filters.role = options.role;

  const result = await repo.list('db_users', {
    filters,
    q: options.q,
    page: options.page,
    limit: options.limit,
    order: options.order,
    direction: options.direction,
    includeInactive: options.includeInactive
  });
  return {
    data: result.data.map(sanitizeUser),
    meta: result.meta
  };
}

async function getUser(id, actor) {
  assertAuthenticated(actor);
  if (!isStaff(actor) && !isSelf(actor, id)) {
    throw forbidden('No tienes permisos sobre este usuario');
  }
  const user = await repo.find('db_users', id);
  if (!user) throw notFound('Usuario no encontrado');
  const person = await findPersonByUser(id);
  return { user: sanitizeUser(user), person };
}

async function createUser(payload, actor) {
  assertAuthenticated(actor);
  if (!['admin', 'superadmin'].includes(actor.role)) {
    throw forbidden('Solo admin o superadmin pueden crear usuarios');
  }
  const data = parse(userCreateSchema, payload, 'Usuario invalido');
  const role = data.role || 'common';
  assertRoleAssignment(actor, role);

  const duplicate = await pg.query(
    'SELECT "ID" FROM "db_users" WHERE lower("email") = lower($1) OR "nick" = $2 LIMIT 1',
    [data.email, data.nick]
  );
  if (duplicate.rowCount) throw conflict('Ya existe una cuenta con ese correo o nick');

  const passwordHash = await hashPassword(data.password);

  return pg.withTransaction(async (client) => {
    const userResult = await client.query(
      `INSERT INTO "db_users" ("email", "nick", "password", "role", "creation_date", "status")
       VALUES (lower($1), $2, $3, $4, CURRENT_TIMESTAMP, $5)
       RETURNING *`,
      [data.email, data.nick, passwordHash, role, data.status === undefined ? true : data.status]
    );
    const user = userResult.rows[0];

    const personResult = await client.query(
      `INSERT INTO "tb_people"
         ("user_ID", "courtesy_title", "given_names", "family_names", "birth_date", "gender", "country_code", "phone", "status", "creation_date", "last_update")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        user.ID,
        data.courtesy_title || null,
        data.given_names,
        data.family_names || null,
        data.birth_date || null,
        data.gender || 'Prefiero no decirlo',
        data.country_code || 'MX',
        data.phone || null
      ]
    );

    await audit.sqlEvent({
      table: 'db_users',
      operation: 'Create',
      recordId: user.ID,
      description: `Alta administrativa de usuario con rol ${role}`,
      after: sanitizeUser({ ...user, password: '[REDACTED]' }),
      client
    });

    return { user: sanitizeUser(user), person: personResult.rows[0] };
  });
}

async function updateUser(id, payload, actor) {
  assertAuthenticated(actor);
  const target = await repo.find('db_users', id);
  if (!target) throw notFound('Usuario no encontrado');

  const self = isSelf(actor, id);
  const admin = ['admin', 'superadmin'].includes(actor.role);
  if (!self && !admin) throw forbidden('No tienes permisos para actualizar este usuario');
  if (target.role === 'superadmin' && !self && actor.role !== 'superadmin') {
    throw forbidden('Un administrador no puede modificar a un superadmin');
  }

  const data = parse(userUpdateSchema, payload, 'Usuario invalido');
  const userPatch = {};
  const personPatch = {};

  if (data.email !== undefined) userPatch.email = data.email.toLowerCase();
  if (data.nick !== undefined) userPatch.nick = data.nick;

  if (data.role !== undefined) {
    if (!admin) throw forbidden('Solo admin o superadmin pueden cambiar roles');
    if (self && data.role !== target.role) throw forbidden('No puedes cambiar tu propio rol');
    assertRoleAssignment(actor, data.role);
    userPatch.role = data.role;
  }
  if (data.status !== undefined) {
    if (!admin) throw forbidden('Solo admin o superadmin pueden cambiar el estado de la cuenta');
    if (self && data.status === false) throw forbidden('No puedes desactivar tu propia cuenta');
    userPatch.status = data.status;
  }
  if (data.password !== undefined) {
    if (!self && !admin) throw forbidden('No tienes permisos para cambiar la contrasena');
    userPatch.password = await hashPassword(data.password);
  }

  for (const field of ['courtesy_title', 'given_names', 'family_names', 'birth_date', 'gender', 'country_code', 'phone']) {
    if (data[field] !== undefined) personPatch[field] = data[field];
  }

  if (!Object.keys(userPatch).length && !Object.keys(personPatch).length) {
    throw badRequest('No se enviaron campos permitidos para actualizar');
  }

  if (userPatch.email || userPatch.nick) {
    const duplicate = await pg.query(
      'SELECT "ID" FROM "db_users" WHERE (lower("email") = lower($1) OR "nick" = $2) AND "ID" <> $3 LIMIT 1',
      [userPatch.email || target.email, userPatch.nick || target.nick, id]
    );
    if (duplicate.rowCount) throw conflict('Ya existe una cuenta con ese correo o nick');
  }

  return pg.withTransaction(async (client) => {
    let user = target;
    let person = await findPersonByUser(id);
    if (Object.keys(userPatch).length) {
      const result = await repo.update('db_users', id, userPatch, { client });
      user = result.after;
    }
    if (Object.keys(personPatch).length) {
      if (person) {
        const result = await repo.update('tb_people', person.person_ID, personPatch, { client });
        person = result.after;
      } else {
        const result = await repo.create(
          'tb_people',
          { ...personPatch, user_ID: id, given_names: personPatch.given_names || target.nick },
          { client }
        );
        person = result;
      }
    }
    return { user: sanitizeUser(user), person };
  });
}

async function deleteUser(id, actor) {
  assertAuthenticated(actor);
  if (!['admin', 'superadmin'].includes(actor.role)) {
    throw forbidden('Solo admin o superadmin pueden dar de baja usuarios');
  }
  if (isSelf(actor, id)) throw forbidden('No puedes dar de baja tu propia cuenta');
  const target = await repo.find('db_users', id);
  if (!target) throw notFound('Usuario no encontrado');
  if (target.role === 'superadmin' && actor.role !== 'superadmin') {
    throw forbidden('Un administrador no puede dar de baja a un superadmin');
  }
  const row = await repo.remove('db_users', id);
  return { id: row.ID, status: row.status };
}

async function profile(id, actor) {
  assertAuthenticated(actor);
  if (!isStaff(actor) && !isSelf(actor, id)) {
    throw forbidden('No tienes permisos sobre este perfil');
  }
  const user = await repo.find('db_users', id);
  if (!user) throw notFound('Usuario no encontrado');
  const person = await findPersonByUser(id);
  let addresses = [];
  let warning = null;
  try {
    const result = await nosql.listAddresses(id, { limit: 100 });
    addresses = result.data;
  } catch (error) {
    warning = `No se pudieron recuperar los domicilios NoSQL: ${error.code || error.message}`;
  }
  return {
    user: sanitizeUser(user),
    person,
    addresses,
    engines: { sql: 'ok', mongo: warning ? 'unavailable' : 'ok' },
    ...(warning ? { warning } : {})
  };
}

async function personForUser(userId) {
  return findPersonByUser(userId);
}

module.exports = {
  userCreateSchema,
  userUpdateSchema,
  listUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser,
  profile,
  personForUser
};
