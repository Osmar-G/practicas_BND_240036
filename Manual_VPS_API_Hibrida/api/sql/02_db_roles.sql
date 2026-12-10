-- ============================================================================
-- 02_db_roles.sql
-- Roles de PostgreSQL para la API (equivalente PostgreSQL del script MySQL
-- de la practica anterior). No fija contrasenas: asignalas con:
--   ALTER ROLE ecommerce_api PASSWORD 'una-clave-larga-y-unica';
--
-- Si usas docker-compose con POSTGRES_USER=ecommerce_api, el rol ya existe
-- como propietario de la base y solo se refuerzan sus privilegios.
-- ============================================================================

SET search_path TO ecommerce, public;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecommerce_api') THEN
    CREATE ROLE ecommerce_api LOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecommerce_readonly') THEN
    CREATE ROLE ecommerce_readonly NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecommerce_auditor') THEN
    CREATE ROLE ecommerce_auditor NOLOGIN;
  END IF;
END $$;

-- Conexion a la base actual.
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO ecommerce_api, ecommerce_readonly, ecommerce_auditor', current_database());
END $$;

GRANT USAGE ON SCHEMA ecommerce TO ecommerce_api, ecommerce_readonly, ecommerce_auditor;

-- API: CRUD funcional sobre el esquema.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ecommerce TO ecommerce_api;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ecommerce TO ecommerce_api;
REVOKE DELETE, TRUNCATE ON "tb_logs" FROM ecommerce_api;
GRANT INSERT, SELECT ON "tb_logs" TO ecommerce_api;

-- Solo lectura para reportes.
GRANT SELECT ON ALL TABLES IN SCHEMA ecommerce TO ecommerce_readonly;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA ecommerce TO ecommerce_readonly;

-- Auditor: lectura de bitacoras y vistas de consulta.
GRANT SELECT ON ALL TABLES IN SCHEMA ecommerce TO ecommerce_auditor;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA ecommerce TO ecommerce_auditor;

-- Objetos futuros creados por el rol migrador.
ALTER DEFAULT PRIVILEGES IN SCHEMA ecommerce
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ecommerce_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA ecommerce
  GRANT USAGE, SELECT ON SEQUENCES TO ecommerce_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA ecommerce
  GRANT SELECT ON TABLES TO ecommerce_readonly, ecommerce_auditor;

COMMENT ON ROLE ecommerce_api IS 'Cuenta de aplicacion para la API hibrida';
COMMENT ON ROLE ecommerce_readonly IS 'Consultas de solo lectura para reportes';
COMMENT ON ROLE ecommerce_auditor IS 'Consulta de bitacoras y trazabilidad';
