-- V19: prevent duplicate OCR outputs when a document pipeline is retried.
-- Additive only: legacy rows are retained and no reviewed evidence is deleted.
SET search_path TO data_ai;

ALTER TABLE extracted_fields
    ADD COLUMN IF NOT EXISTS output_key VARCHAR(64);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM extracted_fields
        WHERE output_key IS NOT NULL
        GROUP BY output_key HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'V19 blocked: duplicate extracted_fields.output_key values exist; review before migration';
    END IF;

    IF EXISTS (
        SELECT 1 FROM processing_results
        WHERE document_id IS NOT NULL
        GROUP BY document_id, pipeline_version HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'V19 blocked: duplicate ProcessingResult rows exist for document_id + pipeline_version; review before migration';
    END IF;

    IF EXISTS (
        SELECT 1 FROM payroll_evidence
        WHERE document_id IS NOT NULL
        GROUP BY document_id HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'V19 blocked: multiple PayrollEvidence rows exist for one document; review before migration';
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_extracted_fields_output_key
    ON extracted_fields(output_key) WHERE output_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_processing_results_document_version
    ON processing_results(document_id, pipeline_version)
    WHERE document_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_evidence_document
    ON payroll_evidence(document_id)
    WHERE document_id IS NOT NULL;

COMMENT ON COLUMN extracted_fields.output_key IS
    'SHA-256 idempotency key for a deterministic OCR output within a document and pipeline version; NULL for legacy/manual rows.';
