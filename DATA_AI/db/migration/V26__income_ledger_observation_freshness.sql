-- V26: bind Maker confirmation to the exact observed-income ledger snapshot.
-- Additive only. Applied migration files V1-V25 remain immutable.
SET search_path TO data_ai;

ALTER TABLE income_ledger_months
    ADD COLUMN IF NOT EXISTS observed_updated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS observed_source_hash VARCHAR(64);

-- Preserve existing reviews where the application recorded reviewed_at;
-- unreviewed legacy observations become current at migration time and must
-- still pass the normal Maker review gate before Financial Engine handoff.
UPDATE income_ledger_months
SET observed_updated_at = COALESCE(reviewed_at, CURRENT_TIMESTAMP)
WHERE observed_updated_at IS NULL;

COMMENT ON COLUMN income_ledger_months.observed_updated_at IS
    'Timestamp of the latest source-derived observed_amount snapshot. A Maker review is current only when its decision is at or after this timestamp.';

COMMENT ON COLUMN income_ledger_months.observed_source_hash IS
    'SHA-256 of the source transaction rows used to build observed_amount. A source-set change invalidates the previous Maker review even when the monthly sum is unchanged.';

-- Record the exact source row a Maker excludes when confirming a duplicate pair.
-- Historical V13 append-only rows remain unchanged; old confirmations without a
-- selected transaction are treated as unresolved until reviewed again.
ALTER TABLE evidence_review_decisions
    ADD COLUMN IF NOT EXISTS resolved_duplicate_transaction_id UUID,
    ADD COLUMN IF NOT EXISTS previous_transaction_review_status VARCHAR(30);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_evidence_review_resolved_transaction_case'
          AND conrelid = 'data_ai.evidence_review_decisions'::regclass
    ) THEN
        ALTER TABLE evidence_review_decisions
            ADD CONSTRAINT fk_evidence_review_resolved_transaction_case
            FOREIGN KEY (resolved_duplicate_transaction_id, case_id)
            REFERENCES transactions (id, case_id) ON DELETE RESTRICT;
    END IF;
END $$;

COMMENT ON COLUMN evidence_review_decisions.resolved_duplicate_transaction_id IS
    'Maker-selected transaction row excluded from observed ledger totals for a CONFIRMED_DUPLICATE decision.';
COMMENT ON COLUMN evidence_review_decisions.previous_transaction_review_status IS
    'Prior row review_status retained so a later NOT_DUPLICATE or NEEDS_MORE_EVIDENCE decision can restore the source row.';
