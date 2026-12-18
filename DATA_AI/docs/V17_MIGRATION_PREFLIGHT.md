# V17 Flyway preflight and recovery

## Why this exists

V8 installs `trg_document_security_events_append_only`. V17 backfills
`document_security_events.scanned_sha256` with an `UPDATE` before creating its
own V17 append-only trigger. On an existing database that has qualifying legacy
scan rows with a NULL `scanned_sha256`, the V8 trigger rejects that UPDATE and
Flyway V17 fails. V20 removes the duplicate V17 trigger only after V17 has
successfully completed; V20 cannot repair a V17 migration that never completed.

Do not edit V8 or V17 migration files in an environment where their Flyway
checksums may already be recorded.

## Preflight

1. Stop DATA-AI writers and take/verify a database backup.
2. Inspect migration history and rows that V17 would update:

```sql
SELECT version, description, success
FROM flyway_schema_history
WHERE version IN ('8', '17', '20')
ORDER BY installed_rank;

SELECT count(*) AS rows_v17_would_backfill
FROM data_ai.document_security_events e
JOIN data_ai.documents d ON d.id = e.document_id
WHERE e.scanned_sha256 IS NULL
  AND e.event_type IN ('SCAN_COMPLETED', 'SCAN_INFECTED')
  AND e.scan_status IN ('CLEAN', 'INFECTED')
  AND d.sha256 ~ '^[0-9a-fA-F]{64}$';
```

If V17 is already successful, do not rerun it. Verify that the canonical V8
append-only trigger exists. Run `db/operations/restore_document_security_append_only.sql`
only if it is missing.

## Controlled recovery when V17 is pending or failed

This procedure is for a PostgreSQL database where the V8 trigger is present and
V17 has not been successfully applied:

1. Confirm the previous failed V17 attempt was rolled back completely. Check
   the migration history and verify the V17 columns, constraints and indexes
   are absent or match the exact expected pre-migration state. PostgreSQL DDL
   is transactional under the normal Flyway configuration, but verify rather
   than assume.
2. Temporarily remove only the V8 append-only trigger:

```sql
DROP TRIGGER IF EXISTS trg_document_security_events_append_only
    ON data_ai.document_security_events;
```

3. If and only if Flyway has a failed V17 history row and the database state is
   confirmed rolled back, run `flyway repair` to clear that failed history
   entry. Do not use `repair` to mask partially applied DDL or a checksum drift.
4. Run Flyway through V17 only (for example, `flyway -target=17 migrate`). V17
   performs the legacy hash backfill and creates its own temporary append-only
   trigger.
5. Immediately restore the canonical V8 trigger with
   `db/operations/restore_document_security_append_only.sql`.
6. Run the remaining migrations normally. V20 drops the redundant V17 trigger
   and retains the canonical V8 trigger.
7. Verify after V20:

```sql
SELECT t.tgname
FROM pg_trigger t
WHERE t.tgrelid = 'data_ai.document_security_events'::regclass
  AND NOT t.tgisinternal
ORDER BY t.tgname;
```

The expected append-only trigger is
`trg_document_security_events_append_only`; the redundant
`trg_document_security_events_append_only_v17` should not remain after V20.

Do not leave the table without its canonical append-only trigger. Keep the
maintenance window open until Flyway has completed and trigger verification
passes. Record the preflight row count, Flyway output and verification query in
the deployment evidence.
