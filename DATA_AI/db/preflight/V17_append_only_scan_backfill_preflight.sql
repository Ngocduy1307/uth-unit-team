-- READ ONLY preflight for V17__production_security_scan_and_integrity.sql.
-- V17 backfills document_security_events.scanned_sha256 with UPDATE, while V8
-- protects that table with an append-only UPDATE/DELETE trigger.
-- Run only when V17 is still pending. This script never changes database state.

SELECT count(*) AS v17_rows_that_require_backfill
FROM data_ai.document_security_events e
JOIN data_ai.documents d ON d.id = e.document_id
WHERE e.scanned_sha256 IS NULL
  AND e.event_type IN ('SCAN_COMPLETED', 'SCAN_INFECTED')
  AND e.scan_status IN ('CLEAN', 'INFECTED')
  AND d.sha256 ~ '^[0-9a-fA-F]{64}$';

SELECT e.id AS event_id, e.document_id, e.event_type, e.scan_status,
       d.sha256 AS document_sha256, e.scanned_sha256
FROM data_ai.document_security_events e
JOIN data_ai.documents d ON d.id = e.document_id
WHERE e.scanned_sha256 IS NULL
  AND e.event_type IN ('SCAN_COMPLETED', 'SCAN_INFECTED')
  AND e.scan_status IN ('CLEAN', 'INFECTED')
  AND d.sha256 ~ '^[0-9a-fA-F]{64}$'
ORDER BY e.occurred_at, e.id
LIMIT 100;

SELECT t.tgname AS trigger_name,
       CASE t.tgenabled WHEN 'O' THEN 'ENABLED' WHEN 'D' THEN 'DISABLED'
                        WHEN 'R' THEN 'REPLICA' WHEN 'A' THEN 'ALWAYS' END AS trigger_state,
       pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_trigger t
JOIN pg_class r ON r.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = r.relnamespace
WHERE n.nspname = 'data_ai'
  AND r.relname = 'document_security_events'
  AND NOT t.tgisinternal
ORDER BY t.tgname;
