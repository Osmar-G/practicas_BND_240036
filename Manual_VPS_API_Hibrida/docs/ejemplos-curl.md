# Ejemplos `curl` · API REST híbrida (Unidad 3)

Recetas listas para copiar y pegar. Sirven para una prueba rápida fuera de
Swagger. Todos los ejemplos asumen la API publicada en el host:

```bash
export API=http://127.0.0.1:40462          # bash
set API=http://127.0.0.1:40462             # cmd
$env:API = 'http://127.0.0.1:40462'        # PowerShell
export SEED_PASSWORD='<clave-demo>'
```

> En Windows PowerShell `curl` es un alias de `Invoke-WebRequest`. Usa
> **`curl.exe`** para que funcionen estos ejemplos tal cual. Si tu API está
> detrás de HTTPS usa `https://api.<tu-dominio>` en `API`.

El prefijo de todos los recursos es `/api/v1`. `/health`, `/docs` y
`/openapi.json` viven en la raíz, sin prefijo.

## 1. Salud y documentación

```bash
curl -s "$API/health"
curl -s "$API/openapi.json" | head -c 200
```

Respuesta de `health` (resumen):

```json
{
  "status": "ok",
  "service": "ecommerce-hybrid-api",
  "uptime_seconds": 12,
  "dependencies": {
    "postgres": { "status": "up", "latency_ms": 3 },
    "mongodb": { "status": "up", "latency_ms": 1 }
  }
}
```

Abre Swagger en el navegador: `$API/docs`.

## 2. Login y token

```bash
TOKEN=$(curl -s -X POST "$API/api/v1/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"superadmin@demo.mx\",\"password\":\"$SEED_PASSWORD\"}" \
  | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).data.token))")
echo "$TOKEN"
```

Respuesta esperada (`200`):

```json
{
  "data": {
    "token": "<jwt>",
    "expires_in": "2h",
    "user": { "id": 1, "email": "superadmin@demo.mx", "role": "superadmin" }
  }
}
```

> Nunca publiques el token en capturas ni en el reporte. Vence según
> `JWT_EXPIRES_IN` (2 h por defecto).

## 3. Identidad

```bash
curl -s "$API/api/v1/auth/me" -H "Authorization: Bearer $TOKEN"
curl -s "$API/api/v1/users?page=1&limit=5" -H "Authorization: Bearer $TOKEN"
```

`/auth/me` devuelve el usuario del token, su rol y su persona asociada.
`/users` requiere rol de staff (`superadmin`, `admin`, `support`).

## 4. Catálogo y lectura (público o con JWT)

```bash
# Productos activos, paginados
curl -s "$API/api/v1/products?page=1&limit=5"

# Ficha con categorías, vendedores y reseñas
curl -s "$API/api/v1/products/1/detail"

# Categorías
curl -s "$API/api/v1/categories?page=1&limit=10"
```

Los `GET` de catálogo no requieren token. Cualquier escritura sí.

## 5. Pedido híbrido (SQL + MongoDB)

Con un token de `buyer` (`buyer@demo.mx`). Usa una `Idempotency-Key` distinta
por pedido; repetirla devuelve el pedido existente en lugar de duplicarlo.

```bash
BUYER=$(curl -s -X POST "$API/api/v1/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"buyer@demo.mx\",\"password\":\"$SEED_PASSWORD\"}" \
  | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).data.token))")

curl -s -X POST "$API/api/v1/orders" \
  -H "Authorization: Bearer $BUYER" \
  -H 'Content-Type: application/json' \
  -H "Idempotency-Key: prueba-$(date +%s)" \
  -d '{"items":[{"product_id":1,"quantity":1}],"shipping_cost":49.9}'
```

Respuesta esperada (`201`) con `data.order`, `data.items` y `data.tracking`.
Si MongoDB no responde, el pedido SQL se confirma igual y la respuesta es
`200` con `"tracking_pending": true`.

Consultas posteriores:

```bash
curl -s "$API/api/v1/orders" -H "Authorization: Bearer $BUYER"
curl -s "$API/api/v1/orders/1/detail" -H "Authorization: Bearer $BUYER"
curl -s "$API/api/v1/orders/1/tracking" -H "Authorization: Bearer $BUYER"
```

## 6. Bitácoras (superadmin)

```bash
# Vista combinada SQL + NoSQL
curl -s "$API/api/v1/logs?page=1&limit=10" -H "Authorization: Bearer $TOKEN"

# Solo una fuente
curl -s "$API/api/v1/logs/sql?page=1&limit=10" -H "Authorization: Bearer $TOKEN"
curl -s "$API/api/v1/logs/nosql?page=1&limit=10" -H "Authorization: Bearer $TOKEN"

# Trazabilidad de una petición (usa el request_id de la respuesta o del log)
curl -s "$API/api/v1/logs/requests/<request_id>" -H "Authorization: Bearer $TOKEN"
```

## 7. Simulación masiva (solo superadmin)

Escribe datos sintéticos identificables por `job_id`; **no borra** lo existente.
`count` está limitado por `SIMULATION_MAX_COUNT` (5000 por defecto).

```bash
# Usuarios sintéticos
curl -s -X POST "$API/api/v1/simulation/users" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"count":20,"seed":42,"batch_size":10}'

# Productos sintéticos
curl -s -X POST "$API/api/v1/simulation/products" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"count":20,"seed":42}'

# Pedidos de prueba
curl -s -X POST "$API/api/v1/simulation/orders" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"count":10,"seed":42}'

# Estado del job y estadísticas de integridad
curl -s "$API/api/v1/simulation/jobs/<job_id>" -H "Authorization: Bearer $TOKEN"
curl -s "$API/api/v1/simulation/statistics" -H "Authorization: Bearer $TOKEN"
```

Otros recursos de simulación: `addresses`, `reviews`, `shipment-tracking` y
`full` (todo el flujo). Todos aceptan `count`, `seed` y `batch_size` cuando
aplica.

## 8. GraphQL conservado (Unidad 2)

GraphQL es un servicio aparte en `40461`. Reutiliza el **mismo JWT** de la API.

```bash
# Consulta de reseñas (pública). Argumentos en snake_case.
curl -s -X POST http://127.0.0.1:40461/graphql \
  -H 'Content-Type: application/json' \
  -d '{"query":"query($id:Int!){ getReviewsByProduct(product_id:$id){ _id product_id user_id rating comment created_at } }","variables":{"id":1}}'

# Alta de reseña (requiere Bearer del comprador)
curl -s -X POST http://127.0.0.1:40461/graphql \
  -H "Authorization: Bearer $BUYER" \
  -H 'Content-Type: application/json' \
  -d '{"query":"mutation($id:Int!,$r:Int!,$c:String){ addReview(product_id:$id,rating:$r,comment:$c){ _id success message } }","variables":{"id":1,"r":5,"c":"Prueba de aceptación"}}'
```

Desde el contenedor de la API usa
`http://host.docker.internal:40461/graphql` en lugar de `127.0.0.1`.

## 9. Errores esperados

| Caso | Código | Cuerpo |
|---|---|---|
| Sin token o token vencido | `401` | `{ "error": { "code": "UNAUTHORIZED", "message": "..." } }` |
| Rol insuficiente | `403` | `{ "error": { "code": "FORBIDDEN", ... } }` |
| Recurso inexistente | `404` | `{ "error": { "code": "NOT_FOUND", ... } }` |
| `Idempotency-Key` repetida | `200` | Pedido existente con `idempotent: true` |
| Mongo caído al crear pedido | `200` | Pedido SQL con `tracking_pending: true` |

La API **no** devuelve hashes, JWT, secretos ni stack traces.

## 10. Notas de PowerShell

```powershell
$API = 'http://127.0.0.1:40462'
$env:SEED_PASSWORD = '<clave-demo>'

$login = curl.exe -s -X POST "$API/api/v1/auth/login" `
  -H 'Content-Type: application/json' `
  -d "{`"email`":`"superadmin@demo.mx`",`"password`":`"$env:SEED_PASSWORD`"}" | ConvertFrom-Json
$TOKEN = $login.data.token

curl.exe -s "$API/api/v1/auth/me" -H "Authorization: Bearer $TOKEN"
```

Para payloads grandes o con acentos, guarda el JSON en un archivo y usa
`-d '@pedido.json'` (bash) o `--data-binary '@pedido.json'` (ambos).
