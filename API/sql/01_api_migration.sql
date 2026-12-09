-- ============================================================================
-- 01_api_migration.sql
-- Evoluciona el modelo de la Unidad 1/2 para soportar la API hibrida.
-- Es idempotente: puede aplicarse varias veces sobre la misma base.
-- ============================================================================

SET search_path TO ecommerce, public;

-- ---------------------------------------------------------------------------
-- db_users.role: los 7 roles funcionales de la guia (not_registered no se
-- almacena: representa al visitante anonimo).
-- ---------------------------------------------------------------------------
ALTER TABLE "db_users" ADD COLUMN IF NOT EXISTS "role" varchar(20) NOT NULL DEFAULT 'common';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_db_users_role') THEN
    ALTER TABLE "db_users"
      ADD CONSTRAINT "ck_db_users_role"
      CHECK ("role" IN ('superadmin', 'admin', 'seller', 'buyer', 'support', 'common'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_db_users_role" ON "db_users" ("role");

-- ---------------------------------------------------------------------------
-- tb_buyer_orders: propiedad del comprador e idempotencia de la API.
-- El modelo original solo guardaba seller_ID; sin buyer_ID no es posible
-- aplicar control de acceso por propietario.
-- ---------------------------------------------------------------------------
ALTER TABLE "tb_buyer_orders" ADD COLUMN IF NOT EXISTS "buyer_ID" integer;
ALTER TABLE "tb_buyer_orders" ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(100);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_buyer_orders_buyer') THEN
    ALTER TABLE "tb_buyer_orders"
      ADD CONSTRAINT "fk_buyer_orders_buyer"
      FOREIGN KEY ("buyer_ID") REFERENCES "db_users" ("ID");
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_buyer_orders_buyer" ON "tb_buyer_orders" ("buyer_ID");
CREATE INDEX IF NOT EXISTS "idx_buyer_orders_seller" ON "tb_buyer_orders" ("seller_ID");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_buyer_orders_idempotency"
  ON "tb_buyer_orders" ("idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

-- ---------------------------------------------------------------------------
-- tb_logs: columnas de correlacion y trazabilidad de la API.
-- Los triggers de auditoria (03_audit_triggers.sql) llenan operation_date,
-- table_name, table_operation, record_id y table_description; la API agrega
-- request_id, actor, resultado HTTP y datos antes/despues.
-- ---------------------------------------------------------------------------
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "request_id" varchar(100);
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "actor_id" integer;
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "actor_role" varchar(20);
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "endpoint" varchar(255);
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "method" varchar(10);
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "outcome" varchar(20);
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "http_status" integer;
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "duration_ms" integer;
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "source" varchar(40) DEFAULT 'api';
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "ip" varchar(64);
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "before_data" jsonb;
ALTER TABLE "tb_logs" ADD COLUMN IF NOT EXISTS "after_data" jsonb;

CREATE INDEX IF NOT EXISTS "idx_tb_logs_operation_date" ON "tb_logs" ("operation_date" DESC);
CREATE INDEX IF NOT EXISTS "idx_tb_logs_request_id" ON "tb_logs" ("request_id");
CREATE INDEX IF NOT EXISTS "idx_tb_logs_actor" ON "tb_logs" ("actor_id", "operation_date" DESC);
CREATE INDEX IF NOT EXISTS "idx_tb_logs_table" ON "tb_logs" ("table_name", "operation_date" DESC);
CREATE INDEX IF NOT EXISTS "idx_tb_logs_outcome" ON "tb_logs" ("outcome");

-- ---------------------------------------------------------------------------
-- Ajustes de integridad utiles para la API.
-- ---------------------------------------------------------------------------
-- El detalle de pedido debe provenir de un producto con vendedor activo.
CREATE INDEX IF NOT EXISTS "idx_order_items_order" ON "tbd_order_items" ("seller_order_ID");
CREATE INDEX IF NOT EXISTS "idx_order_items_product" ON "tbd_order_items" ("product_ID");
CREATE INDEX IF NOT EXISTS "idx_payments_order" ON "tb_payments" ("order_ID");
CREATE INDEX IF NOT EXISTS "idx_payments_status" ON "tb_payments" ("payment_status");
CREATE INDEX IF NOT EXISTS "idx_shipments_order" ON "tb_shipments" ("buyer_order_ID");
CREATE INDEX IF NOT EXISTS "idx_returns_order" ON "tb_returns" ("buyer_order_ID");
CREATE INDEX IF NOT EXISTS "idx_cancellations_order" ON "tb_cancellations" ("buyer_order_ID");
CREATE INDEX IF NOT EXISTS "idx_refunds_payment" ON "tb_refunds" ("payment_ID");
CREATE INDEX IF NOT EXISTS "idx_products_status" ON "tb_products" ("status");
CREATE INDEX IF NOT EXISTS "idx_products_seller_date" ON "tbd_products_users" ("user_ID", "status");

-- Un solo domicilio predeterminado activo por usuario en la tabla SQL espejo.
CREATE UNIQUE INDEX IF NOT EXISTS "uq_user_addresses_default"
  ON "tb_user_addresses" ("user_ID")
  WHERE "is_default" = true AND "status" = true;

COMMENT ON COLUMN "db_users"."role" IS 'Rol funcional de la API: superadmin, admin, seller, buyer, support o common';
COMMENT ON COLUMN "tb_buyer_orders"."buyer_ID" IS 'Comprador propietario del pedido (agregado por la Unidad 3)';
COMMENT ON COLUMN "tb_buyer_orders"."idempotency_key" IS 'Clave del header Idempotency-Key para evitar pedidos duplicados';
