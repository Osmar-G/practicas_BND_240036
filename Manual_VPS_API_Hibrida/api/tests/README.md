# Pruebas de la API híbrida

Scripts reproducibles para verificar identidad, SQL, NoSQL, integración,
GraphQL, simulación, bitácoras y disponibilidad. No requieren dependencias
adicionales: usan `fetch` de Node.js 20.

## Requisitos

1. API levantada y accesible (`API_URL`).
2. Esquema SQL aplicado (`npm run db:migrate`).
3. Cuentas demo creadas (`npm run seed:users`).
4. MongoDB disponible para los casos NoSQL y GraphQL.
5. Servicio GraphQL disponible para `test:graphql`.

## Comandos

```powershell
# Contra la API local
npm run test:api
npm run test:load
npm run test:graphql

# Contra el VPS
$env:API_URL = 'https://api.proyectos-integradores-7b-itiid.tech'
$env:GRAPHQL_URL = 'https://api.proyectos-integradores-7b-itiid.tech/graphql'
$env:SEED_PASSWORD = '<clave-demo>'
npm run test:api
npm run test:load
npm run test:graphql
```

Salida esperada al final:

```text
== Resumen ==
PASS: 62  FAIL: 0  SKIP: 0  WARN: 0
Evidencia: ...\tests\results\api-2026-...json
```

## Variables

| Variable | Uso | Valor por defecto |
|---|---|---|
| `API_URL` | URL base de la API | `http://127.0.0.1:4000` |
| `API_PREFIX` | Prefijo versionado | `/api/v1` |
| `GRAPHQL_URL` | Endpoint GraphQL | `http://127.0.0.1:40461/graphql` |
| `SEED_PASSWORD` | Contraseña de cuentas demo | pedida / `Demo1234!` local |
| `API_TEST_VERBOSE` | Muestra cuerpos y errores | `false` |
| `API_TEST_SKIP_SIMULATION` | Omite la simulación en `test:api` | `false` |
| `SIM_USERS` … `SIM_TRACKING` | Volumen por etapa | `10` |
| `SIM_BATCH` | Tamaño de lote | `10` |
| `SIM_SEED` | Semilla determinista | `2026` |

## Archivos

| Archivo | Contenido |
|---|---|
| `run-api-tests.js` | 60+ verificaciones: salud, Swagger, login de los seis roles, autorización, CRUD SQL, CRUD NoSQL, integración, bitácoras y simulación. |
| `run-simulation.js` | Simulación por etapas, simulación completa, determinismo, estadísticas y referencias huérfanas. |
| `run-graphql-tests.js` | Health, query pública, mutación denegada y autorizada, lectura cruzada REST/GraphQL. |
| `cases.md` | Matriz de casos AU/SQL/NS/INT/GQL/SIM/LOG/VAL/VPS con resultados esperados. |
| `results/` | Evidencia JSON de cada corrida (`latest-*.json` apunta a la última). |

## Interpretación de resultados

- `PASS`: la solicitud obtuvo el código esperado y el cuerpo útil.
- `FAIL`: código o cuerpo distinto al esperado; el proceso termina con código 1.
- `SKIP`: caso dependiente de MongoDB o GraphQL no disponible (`503`); no cuenta
  como aprobado.
- `WARN`: respuesta correcta con una observación, por ejemplo idempotencia no
  marcada.

Cada evidencia incluye `url`, `http_status`, `duration_ms`, `request_id` y el
estado final. Para revisar la bitácora de una corrida:

```http
GET /api/v1/logs/requests/<request_id>
Authorization: Bearer <JWT superadmin>
```

## Datos creados por las pruebas

`run-api-tests.js` crea una categoría, un producto, un usuario temporal, un
pedido, un domicilio, una reseña y un seguimiento; elimina el usuario, el
domicilio, la reseña y el seguimiento al final. El producto y el pedido se
conservan para no romper la trazabilidad del pedido y se identifican con el
sufijo de la corrida (`RUN_ID`). Ejecuta las pruebas contra una base de
demostración, no contra datos de producción.

La simulación masiva escribe datos sintéticos identificables por `job_id` y
`request_id`; no borra información existente.

## Pruebas manuales del VPS

Las siguientes no se automatizan porque dependen del entorno del VPS:

1. Abrir Swagger con HTTPS desde una red externa y ejecutar una petición.
2. Reiniciar el contenedor sin `down -v` y comprobar persistencia.
3. Verificar `health`, GraphQL, pgAdmin y Mongo Express.
4. Detener MongoDB y confirmar `tracking_pending: true` en `POST /orders`.
5. Intentar una escritura con JWT vencido o adulterado.

Los pasos y comandos están en `docs/despliegue-vps.md`; los resultados se
documentan en el reporte PDF.
