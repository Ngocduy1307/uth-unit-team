-- V24: complete source-page lineage, support multiple payroll periods per PDF,
-- and align DATA-AI date/monetary types with the shared data contract.
-- Additive/versioned only: never edit V1-V23 after deployment.
SET search_path TO data_ai;

-- Refuse to coerce unknown historical date formats into NULL or incorrect dates.
DO $$
DECLARE
    invalid_value TEXT;
BEGIN
    SELECT transaction_date INTO invalid_value
    FROM transactions
    WHERE transaction_date IS NOT NULL
      AND btrim(transaction_date) <> ''
      AND NOT (
          (btrim(transaction_date) ~ '^\d{4}-\d{2}-\d{2}$'
           AND to_char(to_date(btrim(transaction_date), 'YYYY-MM-DD'), 'YYYY-MM-DD') = btrim(transaction_date))
          OR
          (btrim(transaction_date) ~ '^\d{2}/\d{2}/\d{4}$'
           AND to_char(to_date(btrim(transaction_date), 'DD/MM/YYYY'), 'DD/MM/YYYY') = btrim(transaction_date))
          OR
          (btrim(transaction_date) ~ '^\d{2}-\d{2}-\d{4}$'
           AND to_char(to_date(btrim(transaction_date), 'DD-MM-YYYY'), 'DD-MM-YYYY') = btrim(transaction_date))
      )
    LIMIT 1;

    IF invalid_value IS NOT NULL THEN
        RAISE EXCEPTION 'V24 blocked: transactions.transaction_date contains an unsupported/invalid value: %', invalid_value
            USING HINT = 'Normalize legacy transaction_date values to YYYY-MM-DD, DD/MM/YYYY or DD-MM-YYYY before retrying this migration.';
    END IF;
END $$;

-- Calendar dates are dates, not timestamps. Use UTC explicitly when deriving
-- the historical case analysis day from TIMESTAMPTZ.
ALTER TABLE cases
    ALTER COLUMN analysis_date TYPE DATE
    USING CASE WHEN analysis_date IS NULL THEN NULL
               ELSE (analysis_date AT TIME ZONE 'UTC')::date END;

ALTER TABLE transactions
    ALTER COLUMN transaction_date TYPE DATE
    USING CASE
        WHEN transaction_date IS NULL OR btrim(transaction_date) = '' THEN NULL
        WHEN btrim(transaction_date) ~ '^\d{4}-\d{2}-\d{2}$' THEN to_date(btrim(transaction_date), 'YYYY-MM-DD')
        WHEN btrim(transaction_date) ~ '^\d{2}/\d{2}/\d{4}$' THEN to_date(btrim(transaction_date), 'DD/MM/YYYY')
        WHEN btrim(transaction_date) ~ '^\d{2}-\d{2}-\d{4}$' THEN to_date(btrim(transaction_date), 'DD-MM-YYYY')
        ELSE NULL
    END;

-- A transaction can originate from a PDF statement page or a CSV row.
-- Keep source_row for row order and source_page for PDF provenance.
ALTER TABLE transactions
    ADD COLUMN IF NOT EXISTS source_page INTEGER;

ALTER TABLE transactions
    ADD CONSTRAINT ck_transactions_source_page_positive_v24
    CHECK (source_page IS NULL OR source_page > 0) NOT VALID;
ALTER TABLE transactions
    VALIDATE CONSTRAINT ck_transactions_source_page_positive_v24;

-- Widen captured monetary values without changing their semantics. No
-- affordability formulas or Financial Engine tables are introduced here.
ALTER TABLE transactions
    ALTER COLUMN amount_vnd TYPE NUMERIC(24,6) USING amount_vnd::numeric(24,6);
ALTER TABLE payroll_evidence
    ALTER COLUMN gross_amount TYPE NUMERIC(24,6) USING gross_amount::numeric(24,6),
    ALTER COLUMN net_amount TYPE NUMERIC(24,6) USING net_amount::numeric(24,6);
ALTER TABLE income_ledger_months
    ALTER COLUMN observed_amount TYPE NUMERIC(24,6) USING observed_amount::numeric(24,6),
    ALTER COLUMN accepted_amount TYPE NUMERIC(24,6) USING accepted_amount::numeric(24,6),
    ALTER COLUMN excluded_amount TYPE NUMERIC(24,6) USING excluded_amount::numeric(24,6);
ALTER TABLE customer_expense_declarations
    ALTER COLUMN amount_vnd TYPE NUMERIC(24,6) USING amount_vnd::numeric(24,6);
ALTER TABLE customer_liability_declarations
    ALTER COLUMN outstanding_balance_vnd TYPE NUMERIC(24,6) USING outstanding_balance_vnd::numeric(24,6),
    ALTER COLUMN monthly_payment_vnd TYPE NUMERIC(24,6) USING monthly_payment_vnd::numeric(24,6),
    ALTER COLUMN overdue_amount_vnd TYPE NUMERIC(24,6) USING overdue_amount_vnd::numeric(24,6);
ALTER TABLE customer_employments
    ALTER COLUMN monthly_income_declared TYPE NUMERIC(24,6) USING monthly_income_declared::numeric(24,6);
ALTER TABLE loan_applications
    ALTER COLUMN requested_amount TYPE NUMERIC(24,6) USING requested_amount::numeric(24,6);

-- V19's one-row-per-document rule prevents one PDF from carrying multiple
-- salary periods. Idempotency is now scoped to a document-page candidate.
ALTER TABLE payroll_evidence
    ADD COLUMN IF NOT EXISTS output_key VARCHAR(64);

ALTER TABLE payroll_evidence
    ADD CONSTRAINT ck_payroll_evidence_period_order_v24
    CHECK (pay_period_start IS NULL OR pay_period_end IS NULL OR pay_period_end >= pay_period_start)
    NOT VALID;
ALTER TABLE payroll_evidence
    VALIDATE CONSTRAINT ck_payroll_evidence_period_order_v24;

DROP INDEX IF EXISTS uq_payroll_evidence_document;
CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_evidence_output_key
    ON payroll_evidence(output_key)
    WHERE output_key IS NOT NULL;


COMMENT ON COLUMN transactions.source_page IS
    'One-based PDF page anchor for a statement transaction; NULL for legacy or non-PDF sources.';
COMMENT ON COLUMN payroll_evidence.output_key IS
    'SHA-256 idempotency key scoped to document + source page for OCR payroll candidates; NULL for legacy/manual rows.';
COMMENT ON COLUMN cases.analysis_date IS
    'Calendar date anchoring the six-month evidence window; stored as DATE, not a timestamp.';
COMMENT ON COLUMN transactions.transaction_date IS
    'Statement transaction calendar date; stored as DATE for stable month/range filtering.';
