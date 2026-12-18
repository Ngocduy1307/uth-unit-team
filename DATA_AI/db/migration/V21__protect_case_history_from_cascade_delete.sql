-- V21: preserve case-linked evidence, declarations and audit history.
-- Additive migration: retain V1-V20 unchanged. Case removal must be an explicit
-- retention/erasure workflow, not an implicit cascade from the cases row.
SET search_path TO data_ai;

DO $$
DECLARE
    fk RECORD;
    definition TEXT;
BEGIN
    FOR fk IN
        SELECT c.conrelid::regclass AS child_table, c.conname,
               pg_get_constraintdef(c.oid) AS constraint_definition
        FROM pg_constraint c
        WHERE c.contype = 'f'
          AND c.confrelid = 'data_ai.cases'::regclass
          AND c.confdeltype = 'c'
          AND c.connamespace = 'data_ai'::regnamespace
        ORDER BY c.conrelid::regclass::text, c.conname
    LOOP
        definition := replace(fk.constraint_definition, 'ON DELETE CASCADE', 'ON DELETE RESTRICT');
        IF definition = fk.constraint_definition THEN
            RAISE EXCEPTION 'V21 could not convert FK %.% to RESTRICT', fk.child_table, fk.conname;
        END IF;
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.child_table, fk.conname);
        EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', fk.child_table, fk.conname, definition);
    END LOOP;
END $$;

COMMENT ON TABLE cases IS
    'Case root. Deletion is restricted while dependent evidence, declarations, workflow or audit records exist; use an approved retention/erasure workflow.';
