# Schemas NoSQL y validación

Las colecciones se crean con validadores `$jsonSchema` (`validationLevel:
"moderate"`, `validationAction: "error"`). El script es idempotente: si la
colección existe, actualiza el validador con `collMod`.

## Creación de colecciones

```javascript
// mongodb/02_collections_schemas.js (extracto)
db.getSiblingDB('ecommerce_nosql').createCollection('col_users_adress', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['user_id', 'address_label', 'recipient_name', 'street',
                 'city', 'state', 'country', 'postal_code', 'status'],
      properties: {
        user_id: { bsonType: ['int', 'long', 'double'] },
        address_label: { bsonType: 'string', maxLength: 80 },
        country: { bsonType: 'string', maxLength: 3 },
        is_default: { bsonType: 'bool' },
        status: { enum: ['active', 'inactive'] }
      }
    }
  },
  validationLevel: 'moderate',
  validationAction: 'error'
});
```

Cada colección de negocio tiene su propio esquema:

| Colección | Reglas clave |
|---|---|
| `col_users_adress` | `user_id` numérico obligatorio; `status` en `active/inactive`; `country` ≤ 3. |
| `col_products_reviews` | `rating` entero 1–5; `status` en `active/hidden/removed`; índice único parcial por producto/usuario. |
| `col_shipment_tracking` | `order_id` y `events[]` obligatorios; `events` con al menos un elemento; estados de seguimiento enumerados. |
| `col_logs` | Sin validador estricto: registra eventos heterogéneos de API, GraphQL y simulación. |

## Orden de aplicación

```bash
# Copiar los scripts al contenedor o ejecutarlos con mongosh
mongosh "mongodb://usuario:clave@HOST:40459/ecommerce_nosql?authSource=admin" mongodb/01_users_roles.js
mongosh "mongodb://usuario:clave@HOST:40459/ecommerce_nosql?authSource=admin" mongodb/02_collections_schemas.js
mongosh "mongodb://usuario:clave@HOST:40459/ecommerce_nosql?authSource=admin" mongodb/04_indexes.js
mongosh "mongodb://usuario:clave@HOST:40459/ecommerce_nosql?authSource=admin" mongodb/05_views.js
mongosh "mongodb://usuario:clave@HOST:40459/ecommerce_nosql?authSource=admin" mongodb/07_verify.js
```

`03_seed_data.js` es opcional: genera datos de demostración para las unidades
anteriores. La API y la simulación no dependen de él.

## Validación desde la API

- Zod valida el cuerpo antes de llegar al driver.
- La API valida que `user_id`, `product_id`, `order_id` y `shipment_id` existan
  en PostgreSQL.
- `GET /api/v1/simulation/statistics` devuelve `invalid_references` con
  documentos cuyo ID SQL no existe.
- `mongodb/07_verify.js` verifica colecciones, validadores, índices y vistas.

## Reglas de integridad

1. Domicilio: se escribe el documento y el espejo `tb_user_addresses`; si el
   espejo falla, se compensa el documento.
2. Reseña: una sola reseña activa por `product_id` + `user_id`.
3. Seguimiento: un documento activo por `order_id`; el historial vive en
   `events[]` y `current_status` refleja el último evento.
4. Bitácora: `col_logs` nunca guarda contraseñas, hashes, JWT ni cuerpos
   completos con datos sensibles.
