-- V27: per-format Shadow observability and append-only Maker OCR field correction history.
-- Additive only. One existing PostgreSQL schema/database; Flyway remains the only migration owner.
SET search_path TO data_ai;

ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS source_format VARCHAR(24) NOT NULL DEFAULT 'UNKNOWN';

ALTER TABLE extracted_fields
    ADD CONSTRAINT uq_extracted_fields_id_document UNIQUE (id, document_id);

CREATE TABLE IF NOT EXISTS ocr_field_corrections (
    id UUID PRIMARY KEY,
    case_id UUID NOT NULL REFERENCES cases(id) ON DELETE RESTRICT,
    document_id UUID NOT NULL,
    field_id UUID NOT NULL,
    field_name VARCHAR(100) NOT NULL,
    original_raw_value TEXT NULL,
    original_normalized_value JSONB NULL,
    corrected_raw_value TEXT NOT NULL,
    corrected_normalized_value JSONB NOT NULL,
    original_value_sha256 VARCHAR(64) NOT NULL,
    corrected_value_sha256 VARCHAR(64) NOT NULL,
    reason TEXT NOT NULL,
    corrected_by VARCHAR(160) NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    training_eligible BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT fk_ocr_correction_document_case
        FOREIGN KEY (document_id, case_id) REFERENCES documents(id, case_id) ON DELETE RESTRICT,
    CONSTRAINT fk_ocr_correction_field_document
        FOREIGN KEY (field_id, document_id) REFERENCES extracted_fields(id, document_id) ON DELETE RESTRICT,
    CONSTRAINT ck_ocr_correction_reason CHECK (length(trim(reason)) >= 8),
    CONSTRAINT ck_ocr_correction_actor CHECK (length(trim(corrected_by)) > 0),
    CONSTRAINT ck_ocr_correction_original_hash CHECK (original_value_sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_ocr_correction_corrected_hash CHECK (corrected_value_sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_ocr_correction_no_training CHECK (training_eligible = FALSE)
);

CREATE INDEX IF NOT EXISTS ix_ocr_field_corrections_case_time
    ON ocr_field_corrections(case_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS ix_ocr_field_corrections_field_time
    ON ocr_field_corrections(field_id, occurred_at DESC);

-- Reuse V14's database-level frozen-input guard for new corrections.
CREATE TRIGGER trg_guard_frozen_ocr_field_corrections
    BEFORE INSERT ON ocr_field_corrections
    FOR EACH ROW EXECUTE FUNCTION guard_case_data_when_frozen();

CREATE OR REPLACE FUNCTION deny_ocr_field_correction_mutation()
RETURNS TRIGGER LANGUAGE plpgsql
SET search_path = pg_catalog, data_ai AS $$
BEGIN
    RAISE EXCEPTION 'ocr_field_corrections is append-only; insert a new correction event'
        USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER trg_ocr_field_corrections_append_only
    BEFORE UPDATE OR DELETE ON ocr_field_corrections
    FOR EACH ROW EXECUTE FUNCTION deny_ocr_field_correction_mutation();

COMMENT ON COLUMN documents.source_format IS
    'Observed processing format: PDF_DIGITAL, PDF_SCANNED, PDF_MIXED, IMAGE_SCANNED, CSV or UNKNOWN. It does not identify a bank-approved layout.';
COMMENT ON TABLE ocr_field_corrections IS
    'Append-only, case/document/field-bound Maker correction values and reasons. Not eligible for AI training without separate formal approval.';
