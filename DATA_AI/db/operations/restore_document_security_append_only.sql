-- Operational helper for the V17 Flyway recovery procedure.
-- Run only after V17 has successfully completed, and before running later
-- migrations if you had to temporarily remove the V8 append-only trigger.
SET search_path TO data_ai;

DROP TRIGGER IF EXISTS trg_document_security_events_append_only
    ON document_security_events;

CREATE TRIGGER trg_document_security_events_append_only
    BEFORE UPDATE OR DELETE ON document_security_events
    FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();

COMMENT ON TRIGGER trg_document_security_events_append_only ON document_security_events IS
    'Canonical V8 append-only guard. V20 removes only the redundant V17 guard.';
