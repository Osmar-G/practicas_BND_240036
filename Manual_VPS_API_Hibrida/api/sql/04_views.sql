-- ============================================================================
-- 04_views.sql
-- Vistas de consulta y reporte para la API hibrida (Unidad 3).
-- Son de solo lectura: no sustituyen a las tablas ni a la logica de la API.
-- Idempotente: CREATE OR REPLACE VIEW puede aplicarse varias veces.
-- ============================================================================

SET search_path TO ecommerce, public;

-- ---------------------------------------------------------------------------
-- Catalogo consolidado: producto + categorias activas + vendedores activos.
-- Evita que el cliente haga N+1 peticiones para pintar una ficha o un listado.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW "vw_catalogo_productos" AS
SELECT
  p."ID"            AS product_id,
  p."SKU"           AS sku,
  p."name"          AS nombre,
  p."description"   AS descripcion,
  p."current_price" AS precio,
  p."current_stock" AS existencia,
  p."status"        AS activo,
  p."creation_date" AS fecha_creacion,
  p."last_update"   AS fecha_actualizacion,
  COALESCE(
    string_agg(DISTINCT c."name", ', ' ORDER BY c."name") FILTER (WHERE c."ID" IS NOT NULL),
    ''
  ) AS categorias,
  COALESCE(
    string_agg(DISTINCT u."nick", ', ' ORDER BY u."nick") FILTER (WHERE u."ID" IS NOT NULL),
    ''
  ) AS vendedores
FROM "tb_products" p
LEFT JOIN "tbd_products_categories" pc
  ON pc."product_Id" = p."ID" AND pc."status" = true
LEFT JOIN "tbc_categories" c
  ON c."ID" = pc."category_Id" AND c."status" = true
LEFT JOIN "tbd_products_users" pu
  ON pu."product_ID" = p."ID" AND pu."status" = true
LEFT JOIN "db_users" u
  ON u."ID" = pu."user_ID" AND u."status" = true
GROUP BY p."ID";

COMMENT ON VIEW "vw_catalogo_productos" IS
  'Producto con categorias y vendedores activos agregados para consulta publica';

-- ---------------------------------------------------------------------------
-- Resumen de pedidos: importes, piezas, comprador, vendedor, ultimo pago,
-- ultimo envio y seguimiento NoSQL (si existe la coleccion espejo).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW "vw_resumen_pedidos" AS
SELECT
  o."ID"                  AS order_id,
  o."seller_ID"           AS seller_id,
  o."buyer_ID"            AS buyer_id,
  o."fulfillment_status"  AS estado,
  o."status"              AS activo,
  o."subtotal"            AS subtotal,
  o."shipping_cost"       AS costo_envio,
  (o."subtotal" + o."shipping_cost") AS total,
  COALESCE(items.lineas, 0)   AS lineas,
  COALESCE(items.piezas, 0)   AS piezas,
  o."creation_date"       AS fecha_creacion,
  o."last_update"         AS fecha_actualizacion,
  buyer."nick"            AS comprador,
  buyer."email"           AS comprador_email,
  seller."nick"           AS vendedor,
  seller."email"          AS vendedor_email,
  pay."payment_status"    AS ultimo_estado_pago,
  pay."amount"            AS ultimo_importe_pago,
  ship."shipment_status"  AS ultimo_estado_envio,
  ship."tracking_number"  AS numero_guia
FROM "tb_buyer_orders" o
LEFT JOIN "db_users" buyer  ON buyer."ID"  = o."buyer_ID"
LEFT JOIN "db_users" seller ON seller."ID" = o."seller_ID"
LEFT JOIN LATERAL (
  SELECT
    COUNT(*)::int              AS lineas,
    COALESCE(SUM(oi."quantity"), 0)::int AS piezas
  FROM "tbd_order_items" oi
  WHERE oi."seller_order_ID" = o."ID"
) items ON true
LEFT JOIN LATERAL (
  SELECT p."payment_status", p."amount"
  FROM "tb_payments" p
  WHERE p."order_ID" = o."ID"
  ORDER BY p."ID" DESC
  LIMIT 1
) pay ON true
LEFT JOIN LATERAL (
  SELECT s."shipment_status", s."tracking_number"
  FROM "tb_shipments" s
  WHERE s."buyer_order_ID" = o."ID"
  ORDER BY s."ID" DESC
  LIMIT 1
) ship ON true;

COMMENT ON VIEW "vw_resumen_pedidos" IS
  'Pedido con totales, comprador, vendedor, ultimo pago y ultimo envio';

-- ---------------------------------------------------------------------------
-- Ventas por vendedor: pedidos totales/entregados, unidades e ingresos.
-- Solo se suman importes de pedidos entregados para no inflar el reporte.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW "vw_ventas_por_vendedor" AS
WITH pedidos AS (
  SELECT
    o."seller_ID" AS seller_id,
    COUNT(*)::int AS pedidos,
    COUNT(*) FILTER (WHERE o."fulfillment_status" = 'Delivered')::int AS pedidos_entregados,
    COALESCE(SUM(o."subtotal")      FILTER (WHERE o."fulfillment_status" = 'Delivered'), 0)::numeric(14,2) AS ventas_subtotal,
    COALESCE(SUM(o."shipping_cost") FILTER (WHERE o."fulfillment_status" = 'Delivered'), 0)::numeric(14,2) AS envios_cobrados,
    MAX(o."creation_date") AS ultimo_pedido
  FROM "tb_buyer_orders" o
  GROUP BY o."seller_ID"
),
unidades AS (
  SELECT
    o."seller_ID" AS seller_id,
    COALESCE(SUM(oi."quantity"), 0)::int AS piezas_entregadas
  FROM "tb_buyer_orders" o
  JOIN "tbd_order_items" oi ON oi."seller_order_ID" = o."ID"
  WHERE o."fulfillment_status" = 'Delivered'
  GROUP BY o."seller_ID"
)
SELECT
  u."ID"           AS seller_id,
  u."nick"         AS vendedor,
  u."email"        AS email,
  u."role"         AS rol,
  u."status"       AS activo,
  COALESCE(p.pedidos, 0)           AS pedidos,
  COALESCE(p.pedidos_entregados, 0) AS pedidos_entregados,
  COALESCE(un.piezas_entregadas, 0) AS piezas_entregadas,
  COALESCE(p.ventas_subtotal, 0)   AS ventas_subtotal,
  COALESCE(p.envios_cobrados, 0)   AS envios_cobrados,
  (COALESCE(p.ventas_subtotal, 0) + COALESCE(p.envios_cobrados, 0))::numeric(14,2) AS ingresos_entregados,
  CASE
    WHEN COALESCE(p.pedidos_entregados, 0) = 0 THEN 0
    ELSE ROUND(
      (COALESCE(p.ventas_subtotal, 0) + COALESCE(p.envios_cobrados, 0)) / p.pedidos_entregados,
      2
    )
  END AS ticket_promedio,
  p.ultimo_pedido
FROM "db_users" u
LEFT JOIN pedidos  p  ON p.seller_id  = u."ID"
LEFT JOIN unidades un ON un.seller_id = u."ID"
WHERE u."role" = 'seller'
   OR p.seller_id IS NOT NULL;

COMMENT ON VIEW "vw_ventas_por_vendedor" IS
  'Metricas de venta por vendedor; los ingresos solo consideran pedidos Delivered';

-- ---------------------------------------------------------------------------
-- Productos con stock bajo o agotado. El umbral es fijo (10 unidades) para
-- que la vista sea consumible por cualquier cliente SQL; la API puede filtrar
-- con current_stock <= :umbral sobre esta misma vista.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW "vw_productos_stock_bajo" AS
SELECT
  p."ID"            AS product_id,
  p."SKU"           AS sku,
  p."name"          AS nombre,
  p."current_stock" AS existencia,
  p."current_price" AS precio,
  (p."current_stock" * p."current_price")::numeric(14,2) AS valor_inventario,
  10 AS umbral,
  CASE
    WHEN p."current_stock" <= 0 THEN 'Agotado'
    ELSE 'Bajo'
  END AS nivel,
  p."last_update" AS fecha_actualizacion
FROM "tb_products" p
WHERE p."status" = true
  AND p."current_stock" <= 10;

COMMENT ON VIEW "vw_productos_stock_bajo" IS
  'Productos activos con existencia menor o igual al umbral de 10 unidades';

-- ---------------------------------------------------------------------------
-- Valor del cliente: pedidos, gasto acumulado, ticket promedio y segmento.
-- Se excluyen pedidos cancelados. Un pedido cancelado no es ingreso.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW "vw_valor_clientes" AS
WITH compras AS (
  SELECT
    o."buyer_ID" AS buyer_id,
    COUNT(*)::int AS pedidos,
    COUNT(*) FILTER (WHERE o."fulfillment_status" = 'Delivered')::int AS pedidos_entregados,
    COUNT(*) FILTER (WHERE o."fulfillment_status" = 'Canceled')::int AS pedidos_cancelados,
    COALESCE(
      SUM(o."subtotal" + o."shipping_cost")
        FILTER (WHERE o."fulfillment_status" <> 'Canceled'),
      0
    )::numeric(14,2) AS gasto_total,
    MAX(o."creation_date") AS ultimo_pedido
  FROM "tb_buyer_orders" o
  WHERE o."buyer_ID" IS NOT NULL
  GROUP BY o."buyer_ID"
)
SELECT
  u."ID"       AS buyer_id,
  u."nick"     AS comprador,
  u."email"    AS email,
  u."role"     AS rol,
  u."status"   AS activo,
  COALESCE(c.pedidos, 0)            AS pedidos,
  COALESCE(c.pedidos_entregados, 0) AS pedidos_entregados,
  COALESCE(c.pedidos_cancelados, 0) AS pedidos_cancelados,
  COALESCE(c.gasto_total, 0)        AS gasto_total,
  CASE
    WHEN COALESCE(c.pedidos, 0) = 0 THEN 0
    ELSE ROUND(c.gasto_total / c.pedidos, 2)
  END AS ticket_promedio,
  c.ultimo_pedido,
  CASE
    WHEN COALESCE(c.pedidos, 0) = 0 THEN 'Sin compras'
    WHEN c.gasto_total >= 10000 THEN 'VIP'
    WHEN c.gasto_total >= 3000  THEN 'Frecuente'
    ELSE 'Ocasional'
  END AS segmento
FROM "db_users" u
LEFT JOIN compras c ON c.buyer_id = u."ID"
WHERE c.buyer_id IS NOT NULL;

COMMENT ON VIEW "vw_valor_clientes" IS
  'Clientes con pedidos, gasto acumulado, ticket promedio y segmento comercial';

-- ---------------------------------------------------------------------------
-- Bitacora consolidada de solo lectura. La API escribe en tb_logs y col_logs;
-- esta vista normaliza las columnas mas utiles de tb_logs para reportes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW "vw_bitacora_sql" AS
SELECT
  l."ID"              AS log_id,
  l."request_id"      AS request_id,
  l."table_name"      AS tabla,
  l."table_operation" AS operacion,
  l."record_id"       AS registro_id,
  l."actor_id"        AS actor_id,
  l."actor_role"      AS actor_rol,
  l."db_user"         AS usuario_bd,
  l."endpoint"        AS endpoint,
  l."method"          AS metodo,
  l."http_status"     AS http_status,
  l."outcome"         AS resultado,
  l."duration_ms"     AS duracion_ms,
  l."source"          AS origen,
  l."operation_date"  AS fecha,
  l."table_description" AS descripcion
FROM "tb_logs" l;

COMMENT ON VIEW "vw_bitacora_sql" IS
  'Vista plana de tb_logs para reportes de auditoria de la API';

-- ---------------------------------------------------------------------------
-- Privilegios de lectura para los roles creados en 02_db_roles.sql.
-- Se valida la existencia del rol para que el archivo pueda aplicarse solo.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  views text := '"vw_catalogo_productos", "vw_resumen_pedidos", "vw_ventas_por_vendedor", "vw_productos_stock_bajo", "vw_valor_clientes", "vw_bitacora_sql"';
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecommerce_readonly') THEN
    EXECUTE format('GRANT SELECT ON %s TO ecommerce_readonly', views);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecommerce_auditor') THEN
    EXECUTE format('GRANT SELECT ON %s TO ecommerce_auditor', views);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecommerce_api') THEN
    EXECUTE format('GRANT SELECT ON %s TO ecommerce_api', views);
  END IF;
END $$;
