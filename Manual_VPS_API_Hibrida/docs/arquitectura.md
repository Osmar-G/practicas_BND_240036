# Arquitectura de la solución

La Unidad 3 incorpora una **API REST híbrida** al stack que ya existía en el VPS
(PostgreSQL + pgAdmin de la Unidad 1 y MongoDB + Mongo Express + GraphQL de la
Unidad 2). La API no crea bases nuevas: es una capa de aplicación que valida,
autoriza, audita y combina ambos motores.

## Componentes

| Componente | Tecnología | Puerto VPS | Función |
|---|---|---|---|
| API REST | Node.js 20 + Express 4 | `40462` (`API_HOST_PORT`) | Endpoints `/api/v1`, Swagger, health, auditoría. |
| PostgreSQL | PostgreSQL 16 | `40456` | 26 tablas del modelo relacional (Unidad 1). |
| pgAdmin | pgAdmin 4 | `40458` | Administración SQL. |
| MongoDB | MongoDB 7 con `--auth` | `40459` | 4 colecciones documentales (Unidad 2). |
| Mongo Express | Mongo Express | `40460` | Administración NoSQL. |
| GraphQL | Apollo Server 4 | `40461` | `getReviewsByProduct` y `addReview`. |
| Proxy inverso | Caddy o Nginx + Certbot | `443` | HTTPS y publicación del Swagger. |

## Vista lógica

```mermaid
flowchart LR
  U[Usuario / Swagger UI<br/>HTTPS] --> P[Proxy inverso<br/>Caddy o Nginx]
  P --> A[API REST<br/>Node.js 20 + Express]
  A -->|pg / SQL parametrizado| S[(PostgreSQL<br/>ecommerce_sql)]
  A -->|driver mongodb| M[(MongoDB<br/>ecommerce_nosql)]
  A -->|JWT propio| A
  G[GraphQL<br/>Apollo Server] -->|validación de referencias| S
  G -->|reseñas y bitácora| M
  PA[pgAdmin] --> S
  ME[Mongo Express] --> M
  A -->|tb_logs| S
  A -->|col_logs| M
```

## Flujo de una petición

1. El proxy termina TLS y reenvía a `api:4000`.
2. `helmet`, CORS, límite de tasa y `x-request-id` asignan contexto.
3. El middleware JWT valida firma, expiración, emisor y rol.
4. Zod valida el cuerpo y rechaza campos no declarados.
5. El servicio ejecuta la operación SQL y/o NoSQL.
6. La auditoría escribe en `tb_logs` (PostgreSQL) y `col_logs` (MongoDB) con el
   mismo `request_id`.
7. La respuesta omite hashes, JWT, secretos y stack traces.

## Escritura híbrida de un pedido

```mermaid
sequenceDiagram
  autonumber
  participant C as Comprador
  participant A as API REST
  participant S as PostgreSQL
  participant M as MongoDB
  C->>A: POST /api/v1/orders + Idempotency-Key
  A->>A: Validar JWT, rol buyer y payload
  A->>S: BEGIN
  A->>S: Validar vendedor, producto, stock y dirección
  A->>S: INSERT tb_buyer_orders + tbd_order_items
  A->>S: UPDATE stock
  A->>S: COMMIT
  A->>M: INSERT col_shipment_tracking
  alt MongoDB disponible
    M-->>A: documento creado
    A-->>C: 201 Created
  else MongoDB no disponible
    A->>S: Registrar tracking_pending en bitácora
    A-->>C: 200 con tracking_pending=true
  end
  A->>S: Auditoría tb_logs
  A->>M: Auditoría col_logs
```

## Decisiones relevantes

| Tema | Decisión |
|---|---|
| Domicilios | MongoDB es la fuente de verdad; `tb_user_addresses` es un espejo SQL para las llaves numéricas de envíos. |
| Idempotencia | `Idempotency-Key` en `POST /orders`; el reintento devuelve el pedido existente con `idempotent: true`. |
| Fallo parcial | Si Mongo falla tras confirmar SQL, la API responde `200/202` con `tracking_pending: true`; el pedido no se pierde. |
| Auditoría | Registro de aplicación en ambos motores; los triggers SQL solo auditan escrituras externas (`SET app.source='api'`). |
| Simulación | Síncrona, determinista por `seed`, con lotes y límites configurables; exclusiva de `superadmin`. |
| GraphQL | Se conserva la Unidad 2, protegido con el JWT de la API y con auditoría en `col_logs`. |
| Secretos | Solo `.env.example`; las credenciales reales se comparten por canal autorizado. |

## Despliegue

El compose de la raíz (`docker-compose.yml`) construye `./api` y publica
`40462`. Usa `extra_hosts: host.docker.internal:host-gateway` para llegar a los
puertos publicados por los contenedores existentes. La alternativa por red
interna y el detalle de firewall, HTTPS y persistencia están en
[despliegue-vps.md](despliegue-vps.md).
