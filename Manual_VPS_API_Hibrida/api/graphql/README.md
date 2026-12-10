# GraphQL · servicio conservado (Unidad 2)

Servicio Apollo Server que conserva la consulta `getReviewsByProduct` y la
mutación `addReview` sobre `col_products_reviews`, con validación de
referencias en PostgreSQL y trazabilidad en `col_logs`.

- Endpoint: `POST /graphql` (también acepta `GET` para la consola Apollo).
- Salud: `GET /health`.
- Puerto interno: `4000`; en el VPS se publica en `40461` (servicio existente).

## Variables

Copia `.env.example` como `.env`. `GRAPHQL_JWT_SECRET` debe ser **el mismo**
`JWT_SECRET` de la API REST para aceptar sus tokens.

## Ejecución local

```bash
cd graphql
npm install
npm start
```

## Ejecución con Docker (integrada al VPS)

El `docker-compose.vps.yml` de la raíz solo levanta la API. Para el GraphQL
existente puedes conservar el contenedor de la Unidad 2 y solo actualizar su
código:

```bash
docker build -t ecommerce-graphql:1.0.0 graphql
docker rm -f graphql_api
docker run -d --name graphql_api --restart unless-stopped \
  --env-file graphql/.env -p 40461:4000 \
  --add-host host.docker.internal:host-gateway \
  ecommerce-graphql:1.0.0
```

## Operaciones

Consulta pública (solo reseñas activas):

```graphql
query {
  getReviewsByProduct(product_id: 5, limit: 10, offset: 0, min_rating: 3) {
    _id
    product_id
    user_id
    rating
    title
    comment
    verified_purchase
    status
    created_at
  }
}
```

Mutación protegida (requiere JWT de la API):

```graphql
mutation {
  addReview(product_id: 5, rating: 5, comment: "Reseña creada desde GraphQL") {
    _id
    success
    message
  }
}
```

Cabecera:

```http
Authorization: Bearer <JWT>
```

Reglas:

- Solo roles `buyer`, `common`, `seller`, `admin`, `superadmin` pueden escribir.
- El `user_id` se deriva del claim `sub` del JWT; no se acepta del cliente.
- Se valida que el producto y el usuario existan y estén activos en PostgreSQL.
- Se evita una segunda reseña activa del mismo usuario/producto.
- Cada intento (éxito, denegado o error) se registra en `col_logs` con
  `engine: "graphql"`, actor, rol, `request_id` e IP.

## Prueba de lectura cruzada

1. Crea una reseña por REST (`POST /api/v1/products/{id}/reviews`) o por GraphQL.
2. Consúltala por GraphQL con `getReviewsByProduct`.
3. Consúltala por REST con `GET /api/v1/products/{id}/reviews`.
4. Verifica el evento en `GET /api/v1/logs/nosql?collection=col_products_reviews`.
