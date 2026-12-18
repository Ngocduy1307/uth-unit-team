-- V22: pin search_path for schema-local trigger/helper functions.
-- Dynamic catalog lookup keeps this migration aligned with the actual installed
-- function inventory and avoids hard-coding function signatures.
DO $$
DECLARE
    fn RECORD;
BEGIN
    FOR fn IN
        SELECT p.oid::regprocedure AS signature
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'data_ai'
          AND p.prokind = 'f'
          AND p.proname NOT LIKE 'pg_%'
    LOOP
        EXECUTE format('ALTER FUNCTION %s SET search_path = data_ai, pg_temp', fn.signature);
    END LOOP;
END $$;
