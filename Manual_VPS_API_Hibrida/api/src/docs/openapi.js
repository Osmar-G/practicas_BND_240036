'use strict';

/**
 * Especificacion OpenAPI 3.0 de la API hibrida.
 * Swagger UI se monta en /docs y el JSON en /openapi.json.
 */

const pkg = require('../../package.json');
const env = require('../config/env');

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

// TODO(VPS): PUBLIC_URL debe ser la URL HTTPS real publicada por el proxy
// inverso (por ejemplo https://api.proyectos-integradores-7b-itiid.tech).
// Si se deja vacia, Swagger usa una URL relativa y el contrato exportado no
// mostrara la base remota. Cambiar el dominio solo requiere editar .env.
const publicServerUrl = (env.publicUrl || '').trim().replace(/\/+$/, '') || '/';

const idParam = (name = 'id', description = 'Identificador numerico') => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'integer', minimum: 1 }
});

const queryParam = (name, description, schema = { type: 'string' }) => ({
  name,
  in: 'query',
  required: false,
  description,
  schema
});
const pageParam = queryParam('page', 'Numero de pagina (desde 1)', { type: 'integer', minimum: 1, default: 1 });
const limitParam = queryParam('limit', 'Registros por pagina (maximo 100)', { type: 'integer', minimum: 1, maximum: 100, default: 20 });
const includeInactiveParam = queryParam('includeInactive', 'Incluye registros con status=false', { type: 'boolean', default: false });

const jsonBody = (schema, example) => ({
  required: true,
  content: {
    'application/json': {
      schema,
      ...(example ? { example } : {})
    }
  }
});

const jsonResponse = (description, schema, example) => ({
  description,
  content: {
    'application/json': {
      schema,
      ...(example ? { example } : {})
    }
  }
});

const ok = (dataSchema, description = 'Operacion exitosa') =>
  jsonResponse(description, {
    type: 'object',
    properties: { data: dataSchema }
  });

const paginated = (itemSchema) =>
  jsonResponse('Listado paginado', {
    type: 'object',
    properties: {
      data: { type: 'array', items: itemSchema },
      meta: ref('Pagination')
    }
  });

const errors = (...codes) => {
  const map = {
    400: { description: 'Solicitud invalida', content: { 'application/json': { schema: ref('Error') } } },
    401: { description: 'No autenticado o token invalido', content: { 'application/json': { schema: ref('Error') } } },
    403: { description: 'Sin permisos para la operacion', content: { 'application/json': { schema: ref('Error') } } },
    404: { description: 'Recurso no encontrado', content: { 'application/json': { schema: ref('Error') } } },
    409: { description: 'Conflicto con el estado actual', content: { 'application/json': { schema: ref('Error') } } },
    422: { description: 'Error de validacion', content: { 'application/json': { schema: ref('Error') } } },
    503: { description: 'Dependencia no disponible', content: { 'application/json': { schema: ref('Error') } } }
  };
  return Object.fromEntries(codes.map((code) => [String(code), map[code]]));
};

const authed = [{ bearerAuth: [] }];
const publicOp = [];

const specs = {
  openapi: '3.0.3',
  info: {
    title: 'E-Commerce Hybrid API (PostgreSQL + MongoDB)',
    version: pkg.version,
    description:
      'API REST hibrida de la Unidad 3. Expone recursos de negocio sobre PostgreSQL y colecciones MongoDB ' +
      '(domicilios, resenas, seguimiento y bitacoras). Autenticacion con JWT Bearer y control de acceso por rol. ' +
      'Prefijo versionado: /api/v1. Ninguna respuesta expone contrasenas, hashes, tokens ni trazas internas.',
    contact: { name: 'UTXJ - Optativa I Bases de Datos en la Nube' }
  },
  servers: [
    {
      url: publicServerUrl,
      description: publicServerUrl === '/' ? 'Servidor actual (relativo)' : 'Servidor publicado (PUBLIC_URL)'
    }
  ],
  tags: [
    { name: 'Salud', description: 'Estado del servicio y dependencias' },
    { name: 'Autenticacion', description: 'Registro, login y perfil de sesion' },
    { name: 'Usuarios', description: 'Cuentas, perfiles y domicilios NoSQL' },
    { name: 'Productos', description: 'Catalogo, detalle hibrido, vendedores y resenas' },
    { name: 'Categorias', description: 'Categorias jerarquicas' },
    { name: 'Pedidos', description: 'Pedidos, estados, pagos asociados y seguimiento' },
    { name: 'Carrito', description: 'Carrito y checkout' },
    { name: 'Pagos', description: 'Pagos, transacciones y reembolsos' },
    { name: 'Envios', description: 'Envios de pedidos' },
    { name: 'Devoluciones', description: 'Devoluciones de articulos' },
    { name: 'Cancelaciones', description: 'Cancelaciones de pedidos' },
    { name: 'Lista de deseos', description: 'Productos favoritos del usuario' },
    { name: 'Metodos de pago', description: 'Metodos guardados por el usuario' },
    { name: 'Catalogos', description: 'Roles, estados y tipos de pago' },
    { name: 'Bitacoras', description: 'Consulta de auditoria SQL y NoSQL (solo staff)' },
    { name: 'Simulacion', description: 'Generacion masiva de datos sinteticos (solo superadmin)' }
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Salud'],
        summary: 'Estado del servicio (sin secretos)',
        security: publicOp,
        responses: {
          200: jsonResponse('Estado del servicio', ref('Health'), {
            status: 'ok',
            service: 'ecommerce-hybrid-api',
            version: pkg.version,
            dependencies: { postgres: { status: 'up', latency_ms: 4 }, mongodb: { status: 'up', latency_ms: 3 } }
          })
        }
      }
    },
    '/api/v1/health': {
      get: {
        tags: ['Salud'],
        summary: 'Estado del servicio bajo el prefijo versionado',
        security: publicOp,
        responses: { 200: jsonResponse('Estado del servicio', ref('Health')) }
      }
    },
    '/api/v1/auth/register': {
      post: {
        tags: ['Autenticacion'],
        summary: 'Registro publico (rol common forzado)',
        security: publicOp,
        requestBody: jsonBody(ref('RegisterRequest')),
        responses: {
          201: ok(ref('RegisterResponse'), 'Cuenta creada'),
          ...errors(409, 422)
        }
      }
    },
    '/api/v1/auth/login': {
      post: {
        tags: ['Autenticacion'],
        summary: 'Inicio de sesion y emision de JWT',
        security: publicOp,
        requestBody: jsonBody(ref('LoginRequest'), { identifier: 'buyer@demo.mx', password: 'Secreta123' }),
        responses: {
          200: ok(ref('AuthResponse'), 'Token emitido'),
          ...errors(400, 401)
        }
      }
    },
    '/api/v1/auth/me': {
      get: {
        tags: ['Autenticacion'],
        summary: 'Perfil del usuario autenticado',
        security: authed,
        responses: { 200: ok(ref('UserProfile')), ...errors(401) }
      }
    },
    '/api/v1/auth/logout': {
      post: {
        tags: ['Autenticacion'],
        summary: 'Cierre de sesion informativo',
        security: authed,
        responses: { 200: ok({ type: 'object', properties: { message: { type: 'string' } } }), ...errors(401) }
      }
    },

    '/api/v1/users': {
      get: {
        tags: ['Usuarios'],
        summary: 'Listar usuarios (staff)',
        security: authed,
        parameters: [
          queryParam('email', 'Filtro exacto por correo'),
          queryParam('nick', 'Filtro exacto por nick'),
          queryParam('role', 'Filtro por rol'),
          queryParam('status', 'Filtro por estado', { type: 'boolean' }),
          queryParam('q', 'Busqueda libre'),
          pageParam,
          limitParam,
          includeInactiveParam
        ],
        responses: { 200: paginated(ref('User')), ...errors(401, 403) }
      },
      post: {
        tags: ['Usuarios'],
        summary: 'Crear usuario con rol (admin/superadmin)',
        security: authed,
        requestBody: jsonBody(ref('UserCreate')),
        responses: { 201: ok(ref('UserProfile'), 'Usuario creado'), ...errors(401, 403, 409, 422) }
      }
    },
    '/api/v1/users/{id}': {
      get: {
        tags: ['Usuarios'],
        summary: 'Consultar usuario (staff o el propio usuario)',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok(ref('UserProfile')), ...errors(401, 403, 404) }
      },
      patch: {
        tags: ['Usuarios'],
        summary: 'Actualizar usuario o perfil',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody(ref('UserUpdate')),
        responses: { 200: ok(ref('UserProfile')), ...errors(400, 401, 403, 404, 409, 422) }
      },
      delete: {
        tags: ['Usuarios'],
        summary: 'Baja logica de usuario (admin/superadmin)',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { id: { type: 'integer' }, status: { type: 'boolean' } } }), ...errors(401, 403, 404) }
      }
    },
    '/api/v1/users/{id}/profile': {
      get: {
        tags: ['Usuarios'],
        summary: 'Perfil hibrido (datos SQL + domicilios NoSQL)',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok(ref('UserProfile')), ...errors(401, 403, 404, 503) }
      }
    },
    '/api/v1/users/{uid}/addresses': {
      get: {
        tags: ['Usuarios'],
        summary: 'Listar domicilios NoSQL del usuario',
        security: authed,
        parameters: [idParam('uid', 'Id del usuario'), pageParam, limitParam, includeInactiveParam],
        responses: { 200: paginated(ref('Address')), ...errors(401, 403, 503) }
      },
      post: {
        tags: ['Usuarios'],
        summary: 'Crear domicilio NoSQL',
        security: authed,
        parameters: [idParam('uid', 'Id del usuario')],
        requestBody: jsonBody(ref('AddressCreate')),
        responses: { 201: ok(ref('Address'), 'Domicilio creado'), ...errors(401, 403, 404, 422, 503) }
      }
    },
    '/api/v1/users/{uid}/addresses/{id}': {
      get: {
        tags: ['Usuarios'],
        summary: 'Consultar domicilio NoSQL',
        security: authed,
        parameters: [idParam('uid', 'Id del usuario'), idParam('id', 'ObjectId del domicilio')],
        responses: { 200: ok(ref('Address')), ...errors(401, 403, 404, 422, 503) }
      },
      patch: {
        tags: ['Usuarios'],
        summary: 'Actualizar domicilio NoSQL',
        security: authed,
        parameters: [idParam('uid', 'Id del usuario'), idParam('id', 'ObjectId del domicilio')],
        requestBody: jsonBody({ type: 'object', additionalProperties: true }),
        responses: { 200: ok(ref('Address')), ...errors(400, 401, 403, 404, 422, 503) }
      },
      delete: {
        tags: ['Usuarios'],
        summary: 'Baja logica de domicilio NoSQL',
        security: authed,
        parameters: [idParam('uid', 'Id del usuario'), idParam('id', 'ObjectId del domicilio')],
        responses: { 200: ok({ type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' } } }), ...errors(401, 403, 404, 422, 503) }
      }
    },

    '/api/v1/products': {
      get: {
        tags: ['Productos'],
        summary: 'Listar catalogo con filtros y paginacion',
        security: publicOp,
        parameters: [
          queryParam('SKU', 'SKU exacto'),
          queryParam('seller_id', 'Filtra por vendedor', { type: 'integer' }),
          queryParam('category_id', 'Filtra por categoria', { type: 'integer' }),
          queryParam('min_price', 'Precio minimo', { type: 'number' }),
          queryParam('max_price', 'Precio maximo', { type: 'number' }),
          queryParam('q', 'Busqueda por nombre, SKU o descripcion'),
          queryParam('status', 'Filtra por estado', { type: 'boolean' }),
          pageParam,
          limitParam,
          includeInactiveParam
        ],
        responses: { 200: paginated(ref('Product')) }
      },
      post: {
        tags: ['Productos'],
        summary: 'Crear producto (seller/admin/superadmin/support)',
        security: authed,
        requestBody: jsonBody(ref('ProductCreate')),
        responses: { 201: ok(ref('Product'), 'Producto creado'), ...errors(401, 403, 404, 409, 422) }
      }
    },
    '/api/v1/products/{id}': {
      get: {
        tags: ['Productos'],
        summary: 'Consultar producto con categorias y vendedores',
        security: publicOp,
        parameters: [idParam()],
        responses: { 200: ok(ref('Product')), ...errors(404) }
      },
      patch: {
        tags: ['Productos'],
        summary: 'Actualizar producto (vendedor asignado o staff)',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody(ref('ProductUpdate')),
        responses: { 200: ok(ref('Product')), ...errors(400, 401, 403, 404, 422) }
      },
      delete: {
        tags: ['Productos'],
        summary: 'Baja logica de producto',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { id: { type: 'integer' }, status: { type: 'boolean' } } }), ...errors(401, 403, 404) }
      }
    },
    '/api/v1/products/{id}/detail': {
      get: {
        tags: ['Productos'],
        summary: 'Detalle hibrido: producto SQL + resumen de resenas NoSQL',
        security: publicOp,
        parameters: [idParam()],
        responses: { 200: ok(ref('ProductDetail')), ...errors(404, 503) }
      }
    },
    '/api/v1/products/{id}/sellers': {
      get: {
        tags: ['Productos'],
        summary: 'Vendedores asignados al producto',
        security: publicOp,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'array', items: ref('ProductSeller') }), ...errors(404) }
      },
      post: {
        tags: ['Productos'],
        summary: 'Asignar vendedor al producto',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody({
          type: 'object',
          required: ['user_ID'],
          properties: {
            user_ID: { type: 'integer' },
            type_ownership: { type: 'string', enum: ['Owner', 'Reseller', 'Distributor'] },
            avalaible_date: { type: 'string', format: 'date-time' }
          }
        }),
        responses: { 201: ok(ref('ProductSeller')), ...errors(401, 403, 404, 422) }
      }
    },
    '/api/v1/products/{id}/sellers/{userId}': {
      delete: {
        tags: ['Productos'],
        summary: 'Retirar vendedor del producto',
        security: authed,
        parameters: [idParam(), idParam('userId', 'Id del vendedor')],
        responses: { 200: ok({ type: 'object', additionalProperties: true }), ...errors(401, 403, 404) }
      }
    },
    '/api/v1/products/{id}/reviews': {
      get: {
        tags: ['Productos'],
        summary: 'Listar resenas NoSQL del producto',
        security: publicOp,
        parameters: [idParam(), pageParam, limitParam, queryParam('rating', 'Filtra por calificacion', { type: 'integer' })],
        responses: { 200: paginated(ref('Review')), ...errors(404, 503) }
      },
      post: {
        tags: ['Productos'],
        summary: 'Crear resena (una activa por usuario y producto)',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody(ref('ReviewCreate')),
        responses: { 201: ok(ref('Review'), 'Resena creada'), ...errors(401, 404, 409, 422, 503) }
      }
    },
    '/api/v1/products/{pid}/reviews/{id}': {
      get: {
        tags: ['Productos'],
        summary: 'Consultar resena',
        security: publicOp,
        parameters: [idParam('pid', 'Id del producto'), idParam('id', 'ObjectId de la resena')],
        responses: { 200: ok(ref('Review')), ...errors(404, 422, 503) }
      },
      patch: {
        tags: ['Productos'],
        summary: 'Editar o moderar resena',
        security: authed,
        parameters: [idParam('pid', 'Id del producto'), idParam('id', 'ObjectId de la resena')],
        requestBody: jsonBody(ref('ReviewUpdate')),
        responses: { 200: ok(ref('Review')), ...errors(401, 403, 404, 422, 503) }
      },
      delete: {
        tags: ['Productos'],
        summary: 'Baja logica de resena',
        security: authed,
        parameters: [idParam('pid', 'Id del producto'), idParam('id', 'ObjectId de la resena')],
        responses: { 200: ok({ type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' } } }), ...errors(401, 403, 404, 422, 503) }
      }
    },

    '/api/v1/categories': {
      get: {
        tags: ['Categorias'],
        summary: 'Listar categorias',
        security: publicOp,
        parameters: [queryParam('sup_id_category', 'Categoria superior', { type: 'integer' }), pageParam, limitParam, includeInactiveParam],
        responses: { 200: paginated(ref('Category')) }
      },
      post: {
        tags: ['Categorias'],
        summary: 'Crear categoria (admin/superadmin/support)',
        security: authed,
        requestBody: jsonBody(ref('CategoryCreate')),
        responses: { 201: ok(ref('Category')), ...errors(401, 403, 404, 409, 422) }
      }
    },
    '/api/v1/categories/{id}': {
      get: {
        tags: ['Categorias'],
        summary: 'Consultar categoria',
        security: publicOp,
        parameters: [idParam()],
        responses: { 200: ok(ref('Category')), ...errors(404) }
      },
      patch: {
        tags: ['Categorias'],
        summary: 'Actualizar categoria',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody(ref('CategoryCreate')),
        responses: { 200: ok(ref('Category')), ...errors(400, 401, 403, 404, 422) }
      },
      delete: {
        tags: ['Categorias'],
        summary: 'Baja logica de categoria',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { id: { type: 'integer' }, status: { type: 'boolean' } } }), ...errors(401, 403, 404) }
      }
    },

    '/api/v1/orders': {
      get: {
        tags: ['Pedidos'],
        summary: 'Listar pedidos visibles para el usuario',
        security: authed,
        parameters: [
          queryParam('status', 'Estado de cumplimiento'),
          queryParam('buyer_id', 'Filtro staff por comprador', { type: 'integer' }),
          queryParam('seller_id', 'Filtro staff por vendedor', { type: 'integer' }),
          queryParam('from', 'Fecha inicial ISO 8601', { type: 'string', format: 'date-time' }),
          queryParam('to', 'Fecha final ISO 8601', { type: 'string', format: 'date-time' }),
          pageParam,
          limitParam
        ],
        responses: { 200: paginated(ref('Order')), ...errors(401) }
      },
      post: {
        tags: ['Pedidos'],
        summary: 'Crear pedido con Idempotency-Key opcional',
        security: authed,
        parameters: [
          {
            name: 'Idempotency-Key',
            in: 'header',
            required: false,
            description: 'Evita duplicar pedidos si se reintenta la misma solicitud',
            schema: { type: 'string', maxLength: 100 }
          }
        ],
        requestBody: jsonBody(ref('OrderCreate')),
        responses: {
          201: ok(ref('OrderCreated'), 'Pedido creado'),
          200: ok(ref('OrderCreated'), 'Pedido idempotente o seguimiento pendiente'),
          202: ok(ref('OrderCreated'), 'Pedido creado; seguimiento NoSQL pendiente'),
          ...errors(400, 401, 403, 404, 409, 422)
        }
      }
    },
    '/api/v1/orders/{id}': {
      get: {
        tags: ['Pedidos'],
        summary: 'Consultar pedido con articulos',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok(ref('Order')), ...errors(401, 403, 404) }
      }
    },
    '/api/v1/orders/{id}/detail': {
      get: {
        tags: ['Pedidos'],
        summary: 'Detalle hibrido: pedido, pagos, envios y seguimiento',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok(ref('OrderDetail')), ...errors(401, 403, 404, 503) }
      }
    },
    '/api/v1/orders/{id}/status': {
      patch: {
        tags: ['Pedidos'],
        summary: 'Cambiar estado del pedido (transiciones validas)',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody(ref('OrderStatusUpdate')),
        responses: { 200: ok(ref('OrderStatusResult')), 202: ok(ref('OrderStatusResult'), 'Seguimiento pendiente'), ...errors(400, 401, 403, 404, 409, 422) }
      }
    },
    '/api/v1/orders/{id}/payments': {
      post: {
        tags: ['Pedidos', 'Pagos'],
        summary: 'Registrar pago para el pedido',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody(ref('PaymentCreate')),
        responses: { 201: ok(ref('Payment')), ...errors(400, 401, 403, 404, 409, 422) }
      }
    },
    '/api/v1/orders/{oid}/tracking': {
      get: {
        tags: ['Pedidos'],
        summary: 'Listar documentos de seguimiento NoSQL',
        security: authed,
        parameters: [idParam('oid', 'Id del pedido'), pageParam, limitParam],
        responses: { 200: paginated(ref('Tracking')), ...errors(401, 403, 404, 503) }
      },
      post: {
        tags: ['Pedidos'],
        summary: 'Crear seguimiento del pedido (vendedor/staff)',
        security: authed,
        parameters: [idParam('oid', 'Id del pedido')],
        requestBody: jsonBody(ref('TrackingCreate')),
        responses: { 201: ok(ref('Tracking')), ...errors(401, 403, 404, 409, 422, 503) }
      }
    },
    '/api/v1/orders/{oid}/tracking/{id}': {
      get: {
        tags: ['Pedidos'],
        summary: 'Consultar seguimiento',
        security: authed,
        parameters: [idParam('oid', 'Id del pedido'), idParam('id', 'ObjectId del seguimiento')],
        responses: { 200: ok(ref('Tracking')), ...errors(401, 403, 404, 422, 503) }
      },
      patch: {
        tags: ['Pedidos'],
        summary: 'Agregar evento al seguimiento',
        security: authed,
        parameters: [idParam('oid', 'Id del pedido'), idParam('id', 'ObjectId del seguimiento')],
        requestBody: jsonBody(ref('TrackingUpdate')),
        responses: { 200: ok(ref('Tracking')), ...errors(400, 401, 403, 404, 422, 503) }
      },
      delete: {
        tags: ['Pedidos'],
        summary: 'Baja logica de seguimiento (staff)',
        security: authed,
        parameters: [idParam('oid', 'Id del pedido'), idParam('id', 'ObjectId del seguimiento')],
        responses: { 200: ok({ type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' } } }), ...errors(401, 403, 404, 422, 503) }
      }
    },

    '/api/v1/cart': {
      get: {
        tags: ['Carrito'],
        summary: 'Obtener el carrito del usuario',
        security: authed,
        responses: { 200: ok(ref('Cart')), ...errors(401) }
      },
      delete: {
        tags: ['Carrito'],
        summary: 'Vaciar el carrito',
        security: authed,
        responses: { 200: ok({ type: 'object', properties: { cart_id: { type: 'integer' }, removed: { type: 'integer' } } }), ...errors(401) }
      }
    },
    '/api/v1/cart/items': {
      post: {
        tags: ['Carrito'],
        summary: 'Agregar producto al carrito',
        security: authed,
        requestBody: jsonBody({
          type: 'object',
          required: ['product_id'],
          properties: {
            product_id: { type: 'integer' },
            quantity: { type: 'integer', minimum: 1, default: 1 },
            provider_id: { type: 'integer' }
          }
        }),
        responses: { 201: ok(ref('Cart')), ...errors(401, 404, 409, 422) }
      }
    },
    '/api/v1/cart/items/{productId}/{providerId}': {
      patch: {
        tags: ['Carrito'],
        summary: 'Actualizar cantidad (0 elimina el item)',
        security: authed,
        parameters: [idParam('productId', 'Id del producto'), idParam('providerId', 'Id del proveedor')],
        requestBody: jsonBody({ type: 'object', required: ['quantity'], properties: { quantity: { type: 'integer', minimum: 0 } } }),
        responses: { 200: ok(ref('Cart')), ...errors(401, 404, 422) }
      },
      delete: {
        tags: ['Carrito'],
        summary: 'Quitar producto del carrito',
        security: authed,
        parameters: [idParam('productId', 'Id del producto'), idParam('providerId', 'Id del proveedor')],
        responses: { 200: ok(ref('Cart')), ...errors(401, 404) }
      }
    },
    '/api/v1/cart/checkout': {
      post: {
        tags: ['Carrito'],
        summary: 'Convertir el carrito en pedidos (agrupados por vendedor)',
        security: authed,
        requestBody: jsonBody({ type: 'object', properties: { address_id: { type: 'integer' } } }),
        responses: { 201: ok({ type: 'object', properties: { orders: { type: 'array', items: ref('OrderCreated') }, count: { type: 'integer' } } }), ...errors(400, 401, 409, 422) }
      }
    },

    '/api/v1/payments': {
      get: {
        tags: ['Pagos'],
        summary: 'Listar pagos visibles para el usuario',
        security: authed,
        parameters: [queryParam('order_id', 'Filtra por pedido', { type: 'integer' }), queryParam('payment_status', 'Estado del pago'), pageParam, limitParam],
        responses: { 200: paginated(ref('Payment')), ...errors(401) }
      },
      post: {
        tags: ['Pagos'],
        summary: 'Registrar pago indicando order_id',
        security: authed,
        requestBody: jsonBody({ allOf: [{ type: 'object', required: ['order_id'], properties: { order_id: { type: 'integer' } } }, ref('PaymentCreate')] }),
        responses: { 201: ok(ref('Payment')), ...errors(400, 401, 403, 404, 409, 422) }
      }
    },
    '/api/v1/payments/refunds': {
      get: {
        tags: ['Pagos'],
        summary: 'Listar reembolsos visibles para el usuario',
        security: authed,
        parameters: [queryParam('refund_status', 'Estado del reembolso'), pageParam, limitParam],
        responses: { 200: paginated(ref('Refund')), ...errors(401) }
      }
    },
    '/api/v1/payments/{id}': {
      get: {
        tags: ['Pagos'],
        summary: 'Consultar pago con transacciones y reembolsos',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { payment: ref('Payment'), order: ref('Order'), transactions: { type: 'array', items: ref('PaymentTransaction') }, refunds: { type: 'array', items: ref('Refund') } } }), ...errors(401, 403, 404) }
      },
      patch: {
        tags: ['Pagos'],
        summary: 'Actualizar estado del pago',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody({ type: 'object', properties: { payment_status: { type: 'string', enum: ['Pending', 'Authorized', 'Paid', 'Failed', 'Refunded', 'PartiallyRefunded'] }, provider_reference: { type: 'string' }, paid_date: { type: 'string', format: 'date-time' } } }),
        responses: { 200: ok(ref('Payment')), ...errors(400, 401, 403, 404, 409, 422) }
      }
    },
    '/api/v1/payments/{id}/transactions': {
      get: {
        tags: ['Pagos'],
        summary: 'Transacciones del pago',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { payment_id: { type: 'integer' }, data: { type: 'array', items: ref('PaymentTransaction') } } }), ...errors(401, 403, 404) }
      }
    },
    '/api/v1/payments/{id}/refunds': {
      post: {
        tags: ['Pagos'],
        summary: 'Registrar reembolso (staff)',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody({ type: 'object', required: ['amount', 'refund_reason'], properties: { amount: { type: 'number' }, refund_reason: { type: 'string' }, cancellation_ID: { type: 'integer' }, return_ID: { type: 'integer' }, resolution_notes: { type: 'string' } } }),
        responses: { 201: ok(ref('Refund')), ...errors(400, 401, 403, 404, 409, 422) }
      }
    },

    '/api/v1/shipments': {
      get: {
        tags: ['Envios'],
        summary: 'Listar envios visibles',
        security: authed,
        parameters: [queryParam('order_id', 'Filtra por pedido', { type: 'integer' }), queryParam('shipment_status', 'Estado del envio'), pageParam, limitParam],
        responses: { 200: paginated(ref('Shipment')), ...errors(401) }
      },
      post: {
        tags: ['Envios'],
        summary: 'Crear envio (vendedor del pedido o staff)',
        security: authed,
        requestBody: jsonBody(ref('ShipmentCreate')),
        responses: { 201: ok(ref('Shipment')), ...errors(400, 401, 403, 404, 422) }
      }
    },
    '/api/v1/shipments/{id}': {
      get: {
        tags: ['Envios'],
        summary: 'Consultar envio',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { shipment: ref('Shipment'), order: ref('Order') } }), ...errors(401, 403, 404) }
      },
      patch: {
        tags: ['Envios'],
        summary: 'Actualizar envio',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody({ type: 'object', additionalProperties: true }),
        responses: { 200: ok(ref('Shipment')), ...errors(400, 401, 403, 404, 422) }
      },
      delete: {
        tags: ['Envios'],
        summary: 'Baja logica de envio (staff)',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', additionalProperties: true }), ...errors(401, 403, 404) }
      }
    },

    '/api/v1/returns': {
      get: {
        tags: ['Devoluciones'],
        summary: 'Listar devoluciones visibles',
        security: authed,
        parameters: [queryParam('order_id', 'Filtra por pedido', { type: 'integer' }), queryParam('return_status', 'Estado de la devolucion'), pageParam, limitParam],
        responses: { 200: paginated(ref('Return')), ...errors(401) }
      },
      post: {
        tags: ['Devoluciones'],
        summary: 'Solicitar devolucion de un articulo',
        security: authed,
        requestBody: jsonBody(ref('ReturnCreate')),
        responses: { 201: ok(ref('Return')), ...errors(400, 401, 403, 404, 409, 422) }
      }
    },
    '/api/v1/returns/{id}': {
      get: {
        tags: ['Devoluciones'],
        summary: 'Consultar devolucion',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { return: ref('Return'), order: ref('Order'), items: { type: 'array', items: ref('ReturnItem') } } }), ...errors(401, 403, 404) }
      },
      patch: {
        tags: ['Devoluciones'],
        summary: 'Resolver devolucion',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody({ type: 'object', properties: { return_status: { type: 'string' }, resolution_notes: { type: 'string' }, received_date: { type: 'string', format: 'date-time' }, resolved_date: { type: 'string', format: 'date-time' } } }),
        responses: { 200: ok(ref('Return')), ...errors(400, 401, 403, 404, 422) }
      },
      delete: {
        tags: ['Devoluciones'],
        summary: 'Baja logica de devolucion (staff)',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { id: { type: 'integer' }, status: { type: 'boolean' } } }), ...errors(401, 403, 404) }
      }
    },

    '/api/v1/cancellations': {
      get: {
        tags: ['Cancelaciones'],
        summary: 'Listar cancelaciones visibles',
        security: authed,
        parameters: [queryParam('order_id', 'Filtra por pedido', { type: 'integer' }), queryParam('cancellation_status', 'Estado de la cancelacion'), pageParam, limitParam],
        responses: { 200: paginated(ref('Cancellation')), ...errors(401) }
      },
      post: {
        tags: ['Cancelaciones'],
        summary: 'Solicitar cancelacion de pedido',
        security: authed,
        requestBody: jsonBody(ref('CancellationCreate')),
        responses: { 201: ok({ type: 'object', properties: { cancellation: ref('Cancellation'), order: ref('Order') } }), ...errors(400, 401, 403, 404, 409, 422) }
      }
    },
    '/api/v1/cancellations/{id}': {
      get: {
        tags: ['Cancelaciones'],
        summary: 'Consultar cancelacion',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { cancellation: ref('Cancellation'), order: ref('Order'), items: { type: 'array', items: { type: 'object' } } } }), ...errors(401, 403, 404) }
      },
      patch: {
        tags: ['Cancelaciones'],
        summary: 'Resolver cancelacion (staff)',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody({ type: 'object', properties: { cancellation_status: { type: 'string' }, resolution_notes: { type: 'string' }, resolved_date: { type: 'string', format: 'date-time' } } }),
        responses: { 200: ok(ref('Cancellation')), ...errors(400, 401, 403, 404, 422) }
      },
      delete: {
        tags: ['Cancelaciones'],
        summary: 'Baja logica de cancelacion (staff)',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { id: { type: 'integer' }, status: { type: 'boolean' } } }), ...errors(401, 403, 404) }
      }
    },

    '/api/v1/wishlist': {
      get: {
        tags: ['Lista de deseos'],
        summary: 'Listar productos favoritos del usuario',
        security: authed,
        responses: { 200: ok({ type: 'array', items: ref('WishlistItem') }), ...errors(401) }
      },
      post: {
        tags: ['Lista de deseos'],
        summary: 'Agregar producto a la lista de deseos',
        security: authed,
        requestBody: jsonBody({ type: 'object', required: ['product_id'], properties: { product_id: { type: 'integer' } } }),
        responses: { 201: ok(ref('WishlistItem')), ...errors(401, 404, 422) }
      }
    },
    '/api/v1/wishlist/{productId}': {
      get: {
        tags: ['Lista de deseos'],
        summary: 'Consultar un favorito',
        security: authed,
        parameters: [idParam('productId', 'Id del producto')],
        responses: { 200: ok(ref('WishlistItem')), ...errors(401, 404) }
      },
      delete: {
        tags: ['Lista de deseos'],
        summary: 'Quitar producto de favoritos',
        security: authed,
        parameters: [idParam('productId', 'Id del producto')],
        responses: { 200: ok(ref('WishlistItem')), ...errors(401, 404) }
      }
    },

    '/api/v1/payment-methods': {
      get: {
        tags: ['Metodos de pago'],
        summary: 'Listar metodos de pago guardados',
        security: authed,
        parameters: [pageParam, limitParam, includeInactiveParam],
        responses: { 200: paginated(ref('PaymentMethod')), ...errors(401) }
      },
      post: {
        tags: ['Metodos de pago'],
        summary: 'Guardar metodo de pago (solo last_four)',
        security: authed,
        requestBody: jsonBody(ref('PaymentMethodCreate')),
        responses: { 201: ok(ref('PaymentMethod')), ...errors(401, 404, 422) }
      }
    },
    '/api/v1/payment-methods/{id}': {
      get: {
        tags: ['Metodos de pago'],
        summary: 'Consultar metodo de pago',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok(ref('PaymentMethod')), ...errors(401, 404) }
      },
      patch: {
        tags: ['Metodos de pago'],
        summary: 'Actualizar metodo de pago',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody({ type: 'object', additionalProperties: true }),
        responses: { 200: ok(ref('PaymentMethod')), ...errors(401, 403, 404, 422) }
      },
      delete: {
        tags: ['Metodos de pago'],
        summary: 'Baja logica de metodo de pago',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { ID: { type: 'integer' }, status: { type: 'boolean' } } }), ...errors(401, 403, 404) }
      }
    },

    '/api/v1/catalogs/roles': {
      get: {
        tags: ['Catalogos'],
        summary: 'Roles del sistema',
        security: publicOp,
        responses: { 200: ok({ type: 'array', items: { type: 'object', properties: { role: { type: 'string' }, description: { type: 'string' } } } }) }
      }
    },
    '/api/v1/catalogs/statuses': {
      get: {
        tags: ['Catalogos'],
        summary: 'Estados canonicos por dominio',
        security: publicOp,
        responses: { 200: ok({ type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } }) }
      }
    },
    '/api/v1/catalogs/payment-method-types': {
      get: {
        tags: ['Catalogos'],
        summary: 'Tipos de metodo de pago',
        security: publicOp,
        parameters: [pageParam, limitParam, includeInactiveParam],
        responses: { 200: paginated(ref('PaymentMethodType')) }
      },
      post: {
        tags: ['Catalogos'],
        summary: 'Crear tipo de metodo de pago (staff)',
        security: authed,
        requestBody: jsonBody({ type: 'object', required: ['code', 'description'], properties: { code: { type: 'string' }, description: { type: 'string' }, status: { type: 'boolean' } } }),
        responses: { 201: ok(ref('PaymentMethodType')), ...errors(401, 403, 409, 422) }
      }
    },
    '/api/v1/catalogs/payment-method-types/{id}': {
      get: {
        tags: ['Catalogos'],
        summary: 'Consultar tipo de metodo de pago',
        security: publicOp,
        parameters: [idParam()],
        responses: { 200: ok(ref('PaymentMethodType')), ...errors(404) }
      },
      patch: {
        tags: ['Catalogos'],
        summary: 'Actualizar tipo de metodo de pago (staff)',
        security: authed,
        parameters: [idParam()],
        requestBody: jsonBody({ type: 'object', additionalProperties: true }),
        responses: { 200: ok(ref('PaymentMethodType')), ...errors(401, 403, 404, 422) }
      },
      delete: {
        tags: ['Catalogos'],
        summary: 'Baja logica de tipo de metodo de pago (staff)',
        security: authed,
        parameters: [idParam()],
        responses: { 200: ok({ type: 'object', properties: { ID: { type: 'integer' }, status: { type: 'boolean' } } }), ...errors(401, 403, 404) }
      }
    },

    '/api/v1/logs': {
      get: {
        tags: ['Bitacoras'],
        summary: 'Bitacoras combinadas SQL + NoSQL (staff)',
        security: authed,
        parameters: [queryParam('outcome', 'SUCCESS, DENIED o ERROR'), queryParam('operation', 'Operacion'), queryParam('from', 'Desde ISO 8601', { type: 'string', format: 'date-time' }), queryParam('to', 'Hasta ISO 8601', { type: 'string', format: 'date-time' }), pageParam, limitParam],
        responses: { 200: jsonResponse('Bitacoras combinadas', { type: 'object', properties: { sql: { type: 'object' }, nosql: { type: 'object' }, partial: { type: 'boolean' } } }), ...errors(401, 403) }
      }
    },
    '/api/v1/logs/sql': {
      get: {
        tags: ['Bitacoras'],
        summary: 'Bitacora SQL (tb_logs)',
        security: authed,
        parameters: [queryParam('table_name', 'Tabla'), queryParam('table_operation', 'Create, Read, Update o Delete'), queryParam('request_id', 'Identificador de solicitud'), pageParam, limitParam],
        responses: { 200: paginated(ref('SqlLog')), ...errors(401, 403) }
      }
    },
    '/api/v1/logs/nosql': {
      get: {
        tags: ['Bitacoras'],
        summary: 'Bitacora NoSQL (col_logs)',
        security: authed,
        parameters: [queryParam('engine', 'api, mongodb'), queryParam('operation', 'Operacion'), queryParam('request_id', 'Identificador de solicitud'), pageParam, limitParam],
        responses: { 200: paginated(ref('NosqlLog')), ...errors(401, 403, 503) }
      }
    },
    '/api/v1/logs/requests/{requestId}': {
      get: {
        tags: ['Bitacoras'],
        summary: 'Trazado completo de una solicitud',
        security: authed,
        parameters: [{ name: 'requestId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: ok({ type: 'object', properties: { request_id: { type: 'string' }, sql: { type: 'array' }, nosql: { type: 'array' } } }), ...errors(401, 403) }
      }
    },
    '/api/v1/logs/statistics': {
      get: {
        tags: ['Bitacoras'],
        summary: 'Estadisticas agregadas de auditoria',
        security: authed,
        parameters: [queryParam('from', 'Desde ISO 8601', { type: 'string', format: 'date-time' }), queryParam('to', 'Hasta ISO 8601', { type: 'string', format: 'date-time' })],
        responses: { 200: ok({ type: 'object', properties: { sql: { type: 'array' }, nosql: { type: 'array' }, generated_at: { type: 'string' } } }), ...errors(401, 403) }
      }
    },

    '/api/v1/simulation/users': {
      post: {
        tags: ['Simulacion'],
        summary: 'Generar usuarios y personas sinteticas (superadmin)',
        security: authed,
        requestBody: jsonBody({ allOf: [ref('SimulationRequest')], required: ['count'] }, { count: 25, role: 'buyer', seed: 42, batchSize: 100 }),
        responses: { 201: ok(ref('SimulationJob')), ...errors(401, 403, 422) }
      }
    },
    '/api/v1/simulation/products': {
      post: {
        tags: ['Simulacion'],
        summary: 'Generar productos, categoria y vendedor (superadmin)',
        security: authed,
        requestBody: jsonBody({ allOf: [ref('SimulationRequest')], required: ['count'] }, { count: 50, seed: 42, batchSize: 100 }),
        responses: { 201: ok(ref('SimulationJob')), ...errors(401, 403, 422) }
      }
    },
    '/api/v1/simulation/orders': {
      post: {
        tags: ['Simulacion'],
        summary: 'Generar pedidos, detalles e importes congruentes (superadmin)',
        security: authed,
        requestBody: jsonBody({ allOf: [ref('SimulationRequest')], required: ['count'] }, { count: 80, seed: 42, batchSize: 100 }),
        responses: { 201: ok(ref('SimulationJob')), ...errors(401, 403, 422) }
      }
    },
    '/api/v1/simulation/addresses': {
      post: {
        tags: ['Simulacion'],
        summary: 'Generar domicilios MongoDB con espejo SQL (superadmin)',
        security: authed,
        requestBody: jsonBody({ allOf: [ref('SimulationRequest')], required: ['count'] }, { count: 40, seed: 42, batchSize: 100 }),
        responses: { 201: ok(ref('SimulationJob')), ...errors(401, 403, 422, 503) }
      }
    },
    '/api/v1/simulation/reviews': {
      post: {
        tags: ['Simulacion'],
        summary: 'Generar resenas MongoDB vinculadas a usuarios y productos (superadmin)',
        security: authed,
        requestBody: jsonBody({ allOf: [ref('SimulationRequest')], required: ['count'] }, { count: 60, seed: 42, batchSize: 100 }),
        responses: { 201: ok(ref('SimulationJob')), ...errors(401, 403, 422, 503) }
      }
    },
    '/api/v1/simulation/shipment-tracking': {
      post: {
        tags: ['Simulacion'],
        summary: 'Generar seguimientos cronologicos en MongoDB (superadmin)',
        security: authed,
        requestBody: jsonBody({ allOf: [ref('SimulationRequest')], required: ['count'] }, { count: 30, seed: 42, batchSize: 100 }),
        responses: { 201: ok(ref('SimulationJob')), ...errors(401, 403, 422, 503) }
      }
    },
    '/api/v1/simulation/full': {
      post: {
        tags: ['Simulacion'],
        summary: 'Simulacion coordinada de todos los recursos (superadmin)',
        security: authed,
        requestBody: jsonBody(ref('SimulationFullRequest'), {
          users: 100,
          products: 60,
          orders: 120,
          addresses: 80,
          reviews: 90,
          tracking: 70,
          seed: 42,
          batchSize: 100
        }),
        responses: { 201: ok(ref('SimulationJob')), ...errors(401, 403, 422, 503) }
      }
    },
    '/api/v1/simulation/jobs/{id}': {
      get: {
        tags: ['Simulacion'],
        summary: 'Consultar el resultado de una simulacion (superadmin)',
        security: authed,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', example: 'sim-lz4k2-9f1d2c3b' } }],
        responses: { 200: ok(ref('SimulationJob')), ...errors(401, 403, 404) }
      }
    },
    '/api/v1/simulation/statistics': {
      get: {
        tags: ['Simulacion'],
        summary: 'Totales, distribucion y referencias invalidas (superadmin)',
        security: authed,
        responses: { 200: ok(ref('SimulationStatistics')), ...errors(401, 403) }
      }
    }
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Token emitido por POST /api/v1/auth/login'
      }
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string', example: 'Datos invalidos' },
              details: { type: 'object', additionalProperties: true },
              request_id: { type: 'string', example: 'req-4f0c2a9e-1c2f-4f0e-b7c1-9f1d2c3b4a5e' }
            }
          }
        }
      },
      Pagination: {
        type: 'object',
        properties: {
          page: { type: 'integer', example: 1 },
          limit: { type: 'integer', example: 20 },
          total: { type: 'integer', example: 120 },
          pages: { type: 'integer', example: 6 }
        }
      },
      Health: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['ok', 'degraded'] },
          service: { type: 'string' },
          version: { type: 'string' },
          environment: { type: 'string' },
          uptime_seconds: { type: 'integer' },
          timestamp: { type: 'string', format: 'date-time' },
          dependencies: {
            type: 'object',
            properties: {
              postgres: { type: 'object', properties: { status: { type: 'string' }, latency_ms: { type: 'integer' } } },
              mongodb: { type: 'object', properties: { status: { type: 'string' }, latency_ms: { type: 'integer' } } }
            }
          }
        }
      },
      RegisterRequest: {
        type: 'object',
        required: ['email', 'nick', 'password', 'given_names'],
        properties: {
          email: { type: 'string', format: 'email' },
          nick: { type: 'string', minLength: 3 },
          password: { type: 'string', minLength: 8 },
          given_names: { type: 'string' },
          family_names: { type: 'string' },
          courtesy_title: { type: 'string' },
          birth_date: { type: 'string', format: 'date' },
          gender: { type: 'string', enum: ['hombre', 'mujer', 'Prefiero no decirlo'] },
          country_code: { type: 'string', minLength: 2, maxLength: 2 },
          phone: { type: 'string' }
        }
      },
      RegisterResponse: {
        type: 'object',
        properties: {
          user: ref('User'),
          person: { type: 'object', additionalProperties: true }
        }
      },
      LoginRequest: {
        type: 'object',
        properties: {
          identifier: { type: 'string', description: 'Correo o nick' },
          email: { type: 'string', format: 'email' },
          nick: { type: 'string' },
          password: { type: 'string' }
        }
      },
      AuthResponse: {
        type: 'object',
        properties: {
          token: { type: 'string' },
          token_type: { type: 'string', example: 'Bearer' },
          expires_in: { type: 'integer', example: 7200 },
          user: ref('User')
        }
      },
      User: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          email: { type: 'string', format: 'email' },
          nick: { type: 'string' },
          role: { type: 'string', enum: ['superadmin', 'admin', 'seller', 'buyer', 'support', 'common', 'not_registered'] },
          status: { type: 'boolean' },
          creation_date: { type: 'string', format: 'date-time' },
          last_login: { type: 'string', format: 'date-time', nullable: true }
        }
      },
      UserProfile: {
        type: 'object',
        properties: {
          user: ref('User'),
          person: { type: 'object', nullable: true, additionalProperties: true },
          addresses: { type: 'array', items: ref('Address') },
          engines: { type: 'object', properties: { sql: { type: 'string' }, mongo: { type: 'string' } } }
        }
      },
      UserCreate: {
        type: 'object',
        required: ['email', 'nick', 'password', 'given_names'],
        properties: {
          email: { type: 'string', format: 'email' },
          nick: { type: 'string', minLength: 3 },
          password: { type: 'string', minLength: 8 },
          role: { type: 'string', enum: ['superadmin', 'admin', 'seller', 'buyer', 'support', 'common'] },
          status: { type: 'boolean' },
          given_names: { type: 'string' },
          family_names: { type: 'string' },
          courtesy_title: { type: 'string' },
          birth_date: { type: 'string', format: 'date' },
          gender: { type: 'string', enum: ['hombre', 'mujer', 'Prefiero no decirlo'] },
          country_code: { type: 'string', minLength: 2, maxLength: 2 },
          phone: { type: 'string' }
        }
      },
      UserUpdate: {
        type: 'object',
        properties: {
          email: { type: 'string', format: 'email' },
          nick: { type: 'string' },
          password: { type: 'string', minLength: 8 },
          role: { type: 'string' },
          status: { type: 'boolean' },
          given_names: { type: 'string' },
          family_names: { type: 'string' },
          courtesy_title: { type: 'string' },
          birth_date: { type: 'string', format: 'date' },
          gender: { type: 'string' },
          country_code: { type: 'string' },
          phone: { type: 'string' }
        }
      },
      Address: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'ObjectId de MongoDB' },
          user_id: { type: 'integer' },
          address_label: { type: 'string' },
          recipient_name: { type: 'string' },
          recipient_phone: { type: 'string' },
          street: { type: 'string' },
          exterior_number: { type: 'string' },
          interior_number: { type: 'string' },
          neighborhood: { type: 'string' },
          city: { type: 'string' },
          state: { type: 'string' },
          country: { type: 'string' },
          postal_code: { type: 'string' },
          references: { type: 'string' },
          delivery_instructions: { type: 'string' },
          is_default: { type: 'boolean' },
          status: { type: 'string', enum: ['active', 'inactive'] }
        }
      },
      AddressCreate: {
        type: 'object',
        required: ['recipient_name', 'street', 'city', 'state', 'postal_code'],
        properties: {
          address_label: { type: 'string' },
          recipient_name: { type: 'string' },
          recipient_phone: { type: 'string' },
          street: { type: 'string' },
          exterior_number: { type: 'string' },
          interior_number: { type: 'string' },
          neighborhood: { type: 'string' },
          city: { type: 'string' },
          state: { type: 'string' },
          country: { type: 'string', default: 'MX' },
          postal_code: { type: 'string' },
          references: { type: 'string' },
          delivery_instructions: { type: 'string' },
          is_default: { type: 'boolean' }
        }
      },
      Product: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          SKU: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          current_price: { type: 'number' },
          current_stock: { type: 'integer' },
          status: { type: 'boolean' },
          creation_date: { type: 'string', format: 'date-time' },
          categories: { type: 'array', items: ref('Category') },
          sellers: { type: 'array', items: ref('ProductSeller') }
        }
      },
      ProductDetail: {
        type: 'object',
        properties: {
          product: ref('Product'),
          categories: { type: 'array', items: ref('Category') },
          sellers: { type: 'array', items: ref('ProductSeller') },
          reviews: { type: 'array', items: ref('Review') },
          review_summary: {
            type: 'object',
            properties: {
              total_reviews: { type: 'integer' },
              average_rating: { type: 'number', nullable: true },
              rating_distribution: { type: 'object', additionalProperties: { type: 'integer' } }
            }
          },
          engines: { type: 'object', properties: { sql: { type: 'string' }, mongo: { type: 'string' } } }
        }
      },
      ProductCreate: {
        type: 'object',
        required: ['SKU', 'name', 'current_price', 'current_stock', 'category_ids'],
        properties: {
          SKU: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          current_price: { type: 'number', minimum: 0 },
          current_stock: { type: 'integer', minimum: 0 },
          status: { type: 'boolean' },
          seller_id: { type: 'integer' },
          category_ids: { type: 'array', items: { type: 'integer' }, minItems: 1 },
          type_ownership: { type: 'string', enum: ['Owner', 'Reseller', 'Distributor'] }
        }
      },
      ProductUpdate: {
        type: 'object',
        properties: {
          SKU: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          current_price: { type: 'number' },
          current_stock: { type: 'integer' },
          status: { type: 'boolean' },
          category_ids: { type: 'array', items: { type: 'integer' } }
        }
      },
      ProductSeller: {
        type: 'object',
        properties: {
          user_ID: { type: 'integer' },
          product_ID: { type: 'integer' },
          type_ownership: { type: 'string', enum: ['Owner', 'Reseller', 'Distributor'] },
          avalaible_date: { type: 'string', format: 'date-time' },
          status: { type: 'boolean' },
          nick: { type: 'string' },
          email: { type: 'string' }
        }
      },
      Category: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          name: { type: 'string' },
          description: { type: 'string' },
          sup_id_category: { type: 'integer', nullable: true },
          status: { type: 'boolean' }
        }
      },
      CategoryCreate: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          sup_id_category: { type: 'integer', nullable: true },
          status: { type: 'boolean' }
        }
      },
      Review: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          product_id: { type: 'integer' },
          user_id: { type: 'integer' },
          rating: { type: 'integer', minimum: 1, maximum: 5 },
          title: { type: 'string' },
          comment: { type: 'string' },
          verified_purchase: { type: 'boolean' },
          status: { type: 'string', enum: ['active', 'hidden', 'removed'] },
          created_at: { type: 'string', format: 'date-time' }
        }
      },
      ReviewCreate: {
        type: 'object',
        required: ['rating'],
        properties: {
          rating: { type: 'integer', minimum: 1, maximum: 5 },
          title: { type: 'string' },
          comment: { type: 'string' }
        }
      },
      ReviewUpdate: {
        type: 'object',
        properties: {
          rating: { type: 'integer', minimum: 1, maximum: 5 },
          title: { type: 'string' },
          comment: { type: 'string' },
          status: { type: 'string', enum: ['active', 'hidden', 'removed'] }
        }
      },
      Order: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          seller_ID: { type: 'integer' },
          buyer_ID: { type: 'integer' },
          subtotal: { type: 'number' },
          shipping_cost: { type: 'number' },
          fulfillment_status: { type: 'string', enum: ['Pending', 'Accepted', 'Preparing', 'Sent', 'Delivered', 'Canceled', 'Returned'] },
          status: { type: 'boolean' },
          creation_date: { type: 'string', format: 'date-time' },
          items: { type: 'array', items: ref('OrderItem') }
        }
      },
      OrderItem: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          seller_order_ID: { type: 'integer' },
          product_ID: { type: 'integer' },
          provider_ID: { type: 'integer' },
          product_name: { type: 'string' },
          quantity: { type: 'integer' },
          unit_price: { type: 'number' },
          subtotal: { type: 'number' }
        }
      },
      OrderCreate: {
        type: 'object',
        required: ['items'],
        properties: {
          seller_id: { type: 'integer', description: 'Obligatorio si el actor no es seller' },
          buyer_id: { type: 'integer', description: 'Solo staff puede registrar a nombre de otro comprador' },
          address_id: { type: 'integer', description: 'Domicilio SQL del comprador' },
          shipping_cost: { type: 'number', minimum: 0 },
          items: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              required: ['product_id', 'quantity'],
              properties: {
                product_id: { type: 'integer' },
                quantity: { type: 'integer', minimum: 1 },
                provider_id: { type: 'integer' }
              }
            }
          }
        }
      },
      OrderCreated: {
        type: 'object',
        properties: {
          order: ref('Order'),
          items: { type: 'array', items: ref('OrderItem') },
          tracking: ref('Tracking'),
          tracking_pending: { type: 'boolean' },
          idempotent: { type: 'boolean' }
        }
      },
      OrderDetail: {
        type: 'object',
        properties: {
          order: ref('Order'),
          items: { type: 'array', items: ref('OrderItem') },
          shipments: { type: 'array', items: ref('Shipment') },
          payments: { type: 'array', items: ref('Payment') },
          buyer: ref('User'),
          seller: ref('User'),
          tracking: { type: 'array', items: ref('Tracking') },
          engines: { type: 'object' }
        }
      },
      OrderStatusUpdate: {
        type: 'object',
        required: ['fulfillment_status'],
        properties: {
          fulfillment_status: { type: 'string', enum: ['Pending', 'Accepted', 'Preparing', 'Sent', 'Delivered', 'Canceled', 'Returned'] },
          description: { type: 'string' },
          location: { type: 'string' }
        }
      },
      OrderStatusResult: {
        type: 'object',
        properties: {
          order: ref('Order'),
          tracking: ref('Tracking'),
          tracking_pending: { type: 'boolean' }
        }
      },
      Cart: {
        type: 'object',
        properties: {
          cart_id: { type: 'integer' },
          items: { type: 'array', items: { type: 'object', additionalProperties: true } },
          subtotal: { type: 'number' },
          item_count: { type: 'integer' }
        }
      },
      Payment: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          order_ID: { type: 'integer' },
          amount: { type: 'number' },
          currency: { type: 'string' },
          payment_method: { type: 'string', enum: ['Card', 'SPEI', 'Transfer', 'Cash'] },
          provider: { type: 'string' },
          provider_reference: { type: 'string' },
          payment_status: { type: 'string', enum: ['Pending', 'Authorized', 'Paid', 'Failed', 'Refunded', 'PartiallyRefunded'] },
          paid_date: { type: 'string', format: 'date-time', nullable: true }
        }
      },
      PaymentCreate: {
        type: 'object',
        required: ['payment_method'],
        properties: {
          amount: { type: 'number', minimum: 0.01 },
          currency: { type: 'string', minLength: 3, maxLength: 3, default: 'MXN' },
          payment_method: { type: 'string', enum: ['Card', 'SPEI', 'Transfer', 'Cash'] },
          provider: { type: 'string' },
          provider_reference: { type: 'string' }
        }
      },
      PaymentTransaction: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          payment_ID: { type: 'integer' },
          event_type: { type: 'string' },
          amount: { type: 'number' },
          creation_date: { type: 'string', format: 'date-time' }
        }
      },
      Refund: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          payment_ID: { type: 'integer' },
          amount: { type: 'number' },
          refund_reason: { type: 'string' },
          refund_status: { type: 'string', enum: ['Requested', 'Approved', 'Processing', 'Completed', 'Rejected', 'Failed'] }
        }
      },
      Tracking: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          order_id: { type: 'integer' },
          carrier: { type: 'string' },
          tracking_number: { type: 'string' },
          current_status: { type: 'string', enum: ['PENDIENTE', 'PREPARANDO', 'EN_TRANSITO', 'ENTREGADO', 'FALLIDO', 'DEVUELTO'] },
          events: { type: 'array', items: ref('TrackingEvent') },
          status: { type: 'string', enum: ['active', 'inactive'] }
        }
      },
      TrackingEvent: {
        type: 'object',
        properties: {
          status: { type: 'string' },
          description: { type: 'string' },
          location: { type: 'string' },
          occurred_at: { type: 'string', format: 'date-time' }
        }
      },
      TrackingCreate: {
        type: 'object',
        properties: {
          shipment_id: { type: 'integer' },
          carrier: { type: 'string' },
          tracking_number: { type: 'string' },
          status: { type: 'string', default: 'PENDIENTE' },
          description: { type: 'string' },
          location: { type: 'string' },
          occurred_at: { type: 'string', format: 'date-time' }
        }
      },
      TrackingUpdate: {
        type: 'object',
        properties: {
          status: { type: 'string' },
          description: { type: 'string' },
          location: { type: 'string' },
          carrier: { type: 'string' },
          tracking_number: { type: 'string' },
          occurred_at: { type: 'string', format: 'date-time' }
        }
      },
      Shipment: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          buyer_order_ID: { type: 'integer' },
          address_ID: { type: 'integer' },
          carrier: { type: 'string' },
          tracking_number: { type: 'string' },
          shipping_cost: { type: 'number' },
          shipment_status: { type: 'string', enum: ['Pending', 'Preparing', 'Shipped', 'InTransit', 'Delivered', 'Failed', 'Returned'] },
          shipped_date: { type: 'string', format: 'date-time', nullable: true },
          delivered_date: { type: 'string', format: 'date-time', nullable: true },
          status: { type: 'boolean' }
        }
      },
      ShipmentCreate: {
        type: 'object',
        required: ['buyer_order_ID', 'address_ID'],
        properties: {
          buyer_order_ID: { type: 'integer' },
          address_ID: { type: 'integer' },
          carrier: { type: 'string' },
          tracking_number: { type: 'string' },
          shipping_cost: { type: 'number' },
          shipment_status: { type: 'string' },
          shipped_date: { type: 'string', format: 'date-time' },
          estimated_delivery_date: { type: 'string', format: 'date-time' }
        }
      },
      Return: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          buyer_order_ID: { type: 'integer' },
          order_item_ID: { type: 'integer' },
          user_ID: { type: 'integer' },
          quantity: { type: 'integer' },
          return_reason: { type: 'string' },
          return_status: { type: 'string', enum: ['Requested', 'Authorized', 'Rejected', 'InTransit', 'Received', 'Inspected', 'Completed'] },
          status: { type: 'boolean' }
        }
      },
      ReturnCreate: {
        type: 'object',
        required: ['buyer_order_ID', 'order_item_ID', 'return_reason'],
        properties: {
          buyer_order_ID: { type: 'integer' },
          order_item_ID: { type: 'integer' },
          quantity: { type: 'integer', minimum: 1, default: 1 },
          return_reason: { type: 'string' },
          item_condition: { type: 'string', enum: ['Unknown', 'New', 'Opened', 'Damaged'] }
        }
      },
      ReturnItem: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          return_ID: { type: 'integer' },
          order_item_ID: { type: 'integer' },
          quantity: { type: 'integer' },
          unit_amount: { type: 'number' },
          item_condition: { type: 'string' }
        }
      },
      Cancellation: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          buyer_order_ID: { type: 'integer' },
          user_ID: { type: 'integer' },
          cancellation_reason: { type: 'string' },
          cancellation_status: { type: 'string', enum: ['Requested', 'Approved', 'Rejected', 'Completed'] },
          status: { type: 'boolean' }
        }
      },
      CancellationCreate: {
        type: 'object',
        required: ['buyer_order_ID', 'cancellation_reason'],
        properties: {
          buyer_order_ID: { type: 'integer' },
          cancellation_reason: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              required: ['order_item_ID'],
              properties: {
                order_item_ID: { type: 'integer' },
                quantity: { type: 'integer', minimum: 1 },
                unit_amount: { type: 'number' },
                item_reason: { type: 'string' }
              }
            }
          }
        }
      },
      WishlistItem: {
        type: 'object',
        properties: {
          user_ID: { type: 'integer' },
          product_ID: { type: 'integer' },
          status: { type: 'boolean' },
          SKU: { type: 'string' },
          name: { type: 'string' },
          current_price: { type: 'number' }
        }
      },
      PaymentMethod: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          user_ID: { type: 'integer' },
          payment_method_type_ID: { type: 'integer' },
          provider: { type: 'string' },
          provider_method_ref: { type: 'string' },
          label: { type: 'string' },
          last_four: { type: 'string' },
          is_default: { type: 'boolean' },
          status: { type: 'boolean' }
        }
      },
      PaymentMethodCreate: {
        type: 'object',
        required: ['payment_method_type_ID', 'provider', 'provider_method_ref'],
        properties: {
          payment_method_type_ID: { type: 'integer' },
          provider: { type: 'string' },
          provider_method_ref: { type: 'string' },
          label: { type: 'string' },
          last_four: { type: 'string', pattern: '^\\d{4}$' },
          is_default: { type: 'boolean' }
        }
      },
      PaymentMethodType: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          code: { type: 'string' },
          description: { type: 'string' },
          status: { type: 'boolean' }
        }
      },
      SqlLog: {
        type: 'object',
        properties: {
          ID: { type: 'integer' },
          table_name: { type: 'string' },
          table_operation: { type: 'string', enum: ['Create', 'Read', 'Update', 'Delete'] },
          actor_id: { type: 'integer', nullable: true },
          actor_role: { type: 'string' },
          outcome: { type: 'string' },
          request_id: { type: 'string' },
          operation_date: { type: 'string', format: 'date-time' }
        }
      },
      NosqlLog: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          request_id: { type: 'string' },
          actor_id: { type: 'integer', nullable: true },
          actor_role: { type: 'string' },
          engine: { type: 'string' },
          collection: { type: 'string' },
          operation: { type: 'string' },
          outcome: { type: 'string' },
          occurred_at: { type: 'string', format: 'date-time' }
        }
      },
      SimulationRequest: {
        type: 'object',
        properties: {
          count: { type: 'integer', minimum: 1, maximum: 5000, example: 25 },
          role: { type: 'string', enum: ['admin', 'seller', 'buyer', 'support', 'common'] },
          status: { type: 'boolean', default: true },
          seed: { type: 'integer', minimum: 0, maximum: 2147483647, description: 'Semilla reproducible' },
          batchSize: { type: 'integer', minimum: 1, maximum: 500, default: 100 }
        }
      },
      SimulationFullRequest: {
        type: 'object',
        properties: {
          users: { type: 'integer', minimum: 0, maximum: 5000, default: 0 },
          products: { type: 'integer', minimum: 0, maximum: 5000, default: 0 },
          orders: { type: 'integer', minimum: 0, maximum: 5000, default: 0 },
          addresses: { type: 'integer', minimum: 0, maximum: 5000, default: 0 },
          reviews: { type: 'integer', minimum: 0, maximum: 5000, default: 0 },
          tracking: { type: 'integer', minimum: 0, maximum: 5000, default: 0 },
          seed: { type: 'integer', minimum: 0, maximum: 2147483647 },
          batchSize: { type: 'integer', minimum: 1, maximum: 500, default: 100 }
        }
      },
      SimulationJob: {
        type: 'object',
        properties: {
          job_id: { type: 'string', example: 'sim-lz4k2-9f1d2c3b' },
          type: { type: 'string', example: 'full' },
          status: { type: 'string', enum: ['RUNNING', 'SUCCESS', 'ERROR'] },
          actor_id: { type: 'integer' },
          actor_role: { type: 'string', example: 'superadmin' },
          seed: { type: 'integer' },
          requested: { type: 'object', additionalProperties: true },
          created: {
            type: 'object',
            additionalProperties: true,
            example: { users: 100, products: 60, orders: 120, addresses: 80, reviews: 90, shipment_tracking: 70 }
          },
          error: {
            type: 'object',
            nullable: true,
            properties: { code: { type: 'string' }, message: { type: 'string' } }
          },
          started_at: { type: 'string', format: 'date-time' },
          finished_at: { type: 'string', format: 'date-time', nullable: true },
          duration_ms: { type: 'integer' }
        }
      },
      SimulationStatistics: {
        type: 'object',
        properties: {
          generated_at: { type: 'string', format: 'date-time' },
          sql: {
            type: 'object',
            properties: {
              users: { type: 'integer' },
              users_by_role: { type: 'object', additionalProperties: { type: 'integer' } },
              products: { type: 'integer' },
              stock_units: { type: 'integer' },
              categories: { type: 'integer' },
              orders: { type: 'integer' },
              orders_by_status: { type: 'object', additionalProperties: { type: 'integer' } },
              order_items: { type: 'integer' },
              address_mirrors: { type: 'integer' },
              audit_events: { type: 'integer' }
            }
          },
          nosql: {
            type: 'object',
            properties: {
              status: { type: 'string', enum: ['up', 'unavailable'] },
              addresses: { type: 'integer' },
              reviews: { type: 'integer' },
              shipment_tracking: { type: 'integer' },
              logs: { type: 'integer' },
              warning: { type: 'string' }
            }
          },
          invalid_references: { type: 'object', additionalProperties: { type: 'integer' } },
          jobs: { type: 'array', items: ref('SimulationJob') }
        }
      }
    }
  }
};

module.exports = specs;
