-- ============================================================================
-- 03_audit_triggers.sql
-- Auditoria de escrituras externas en tb_logs.
--
-- La API registra sus propios eventos (con request_id, actor, resultado HTTP
-- y datos antes/despues). Para no duplicar, la conexion de la API marca
-- `app.source = 'api'` y los triggers se omiten. Las escrituras hechas desde
-- psql u otros clientes si quedan auditadas.
-- ============================================================================

SET search_path TO ecommerce, public;

CREATE OR REPLACE FUNCTION "fn_api_audit_row"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_source text := current_setting('app.source', true);
  v_actor text := NULLIF(current_setting('app.actor_id', true), '');
  v_operation text;
  v_payload jsonb;
  v_record bigint;
  v_description text;
BEGIN
  IF v_source = 'api' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_operation := 'Create';
    v_payload := to_jsonb(NEW);
  ELSIF TG_OP = 'UPDATE' THEN
    v_operation := 'Update';
    v_payload := to_jsonb(NEW);
  ELSE
    v_operation := 'Delete';
    v_payload := to_jsonb(OLD);
  END IF;

  v_record := COALESCE(NULLIF(v_payload->>'ID', ''), NULLIF(v_payload->>'person_ID', ''))::bigint;
  v_description := format('Cambio externo %s en %s (registro %s)', v_operation, TG_TABLE_NAME, COALESCE(v_record::text, '?'));

  INSERT INTO "tb_logs"
    ("table_name", "table_operation", "db_user", "record_id", "operation_date",
     "table_description", "operation_status", "source")
  VALUES
    (TG_TABLE_NAME, v_operation, COALESCE(v_actor, 'external'), v_record, CURRENT_TIMESTAMP,
     v_description, true, 'trigger');

  RETURN COALESCE(NEW, OLD);
EXCEPTION WHEN OTHERS THEN
  -- La auditoria nunca debe abortar la transaccion de negocio.
  RETURN COALESCE(NEW, OLD);
END;
$$;

DO $$
DECLARE
  tbl text;
  audited text[] := ARRAY[
    'db_users', 'tb_people', 'tb_products', 'tbd_products_users',
    'tb_buyer_orders', 'tbd_order_items', 'tb_payments', 'tb_payment_transactions',
    'tb_shipments', 'tb_returns', 'tb_cancellations', 'tb_refunds',
    'tb_user_addresses', 'tb_carts', 'tbd_carts_items', 'tbd_users_wishlist_products'
  ];
BEGIN
  FOREACH tbl IN ARRAY audited LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', 'trg_audit_' || tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION "fn_api_audit_row"()',
      'trg_audit_' || tbl,
      tbl
    );
  END LOOP;
END $$;

COMMENT ON FUNCTION "fn_api_audit_row"() IS 'Registra en tb_logs las escrituras externas; omite las de la API (app.source=api)';
