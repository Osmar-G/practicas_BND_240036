-- ============================================================================
-- 05_graphql_reader.sql
-- Cuenta tecnica de solo lectura para el servicio GraphQL conservado.
-- GraphQL necesita validar que el producto y el usuario del JWT existan en
-- PostgreSQL antes de insertar una resena en MongoDB; no requiere escritura.
--
-- Ejecutar una sola vez:
--   psql -U <admin> -d ecommerce_sql -f sql/05_graphql_reader.sql
-- Luego asigna la contrasena:
--   ALTER ROLE graphql_reader PASSWORD 'una-clave-larga-y-unica';
-- ============================================================================

SET search_path TO ecommerce, public;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'graphql_reader') THEN
    CREATE ROLE graphql_reader LOGIN;
  END IF;
END $$;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO graphql_reader', current_database());
END $$;

GRANT USAGE ON SCHEMA ecommerce TO graphql_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA ecommerce TO graphql_reader;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA ecommerce TO graphql_reader;

ALTER DEFAULT PRIVILEGES IN SCHEMA ecommerce
  GRANT SELECT ON TABLES TO graphql_reader;

COMMENT ON ROLE graphql_reader IS 'Solo lectura para validar referencias desde GraphQL';
