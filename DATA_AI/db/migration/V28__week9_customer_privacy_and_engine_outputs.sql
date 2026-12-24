SET search_path TO data_ai;
-- Do not modify already installed migrations. Legacy names are encrypted by the
-- application-side backfill, with a vault-provided key, before API traffic resumes.
ALTER TABLE customer_profiles ALTER COLUMN full_name TYPE TEXT;
ALTER TABLE customer_profiles ADD CONSTRAINT ck_customer_name_ciphertext_v28
    CHECK (full_name LIKE 'enc:v1:%') NOT VALID;
ALTER TABLE customer_salary_accounts ALTER COLUMN account_holder_name TYPE TEXT;
ALTER TABLE customer_salary_accounts ADD CONSTRAINT ck_salary_holder_ciphertext_v28
    CHECK (account_holder_name IS NULL OR account_holder_name LIKE 'enc:v1:%') NOT VALID;
-- New app submissions cannot write a plaintext top-level customer name.
ALTER TABLE applicant_submissions ADD CONSTRAINT ck_submission_name_ciphertext_v28
    CHECK (NOT (form_data ? 'full_name') OR form_data->>'full_name' IS NULL
           OR form_data->>'full_name' LIKE 'enc:v1:%') NOT VALID;
-- Linked cases must use a consistent bank code AND FK, even if a direct BE write
-- bypasses the application API. Existing historical inconsistent rows are reported.
CREATE OR REPLACE FUNCTION enforce_linked_case_bank_v28() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $$
BEGIN
    IF NEW.customer_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM customer_profiles c JOIN bank_organizations b ON b.id=c.bank_id
        WHERE c.id=NEW.customer_id AND b.id=NEW.bank_organization_id
          AND b.bank_code=NEW.bank_id
    ) THEN
        RAISE EXCEPTION 'linked case must identify its customer bank' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_linked_case_bank_v28 BEFORE INSERT OR UPDATE OF customer_id,bank_id,bank_organization_id
ON cases FOR EACH ROW EXECUTE FUNCTION enforce_linked_case_bank_v28();

ALTER TABLE case_business_engine_receipts ADD COLUMN calculation_output JSONB;
ALTER TABLE case_business_engine_receipts ADD CONSTRAINT ck_engine_output_object_v28
    CHECK(calculation_output IS NULL OR jsonb_typeof(calculation_output)='object');

-- Keep original identity immutable. The scanner may move storage_path into
-- quarantine; the file content and original filename/hash must not change.
CREATE OR REPLACE FUNCTION protect_document_original_v28() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $$
BEGIN
    IF TG_OP='DELETE' THEN
        RAISE EXCEPTION 'original documents cannot be deleted' USING ERRCODE='55000';
    END IF;
    IF (NEW.case_id,NEW.original_filename,NEW.sha256,NEW.file_size,NEW.mime_type)
        IS DISTINCT FROM (OLD.case_id,OLD.original_filename,OLD.sha256,OLD.file_size,OLD.mime_type)
        OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
        RAISE EXCEPTION 'original document identity is immutable' USING ERRCODE='55000';
    END IF;
    IF OLD.evidence_status='SUPERSEDED' AND NEW.evidence_status IS DISTINCT FROM OLD.evidence_status THEN
        RAISE EXCEPTION 'superseded document cannot be reactivated' USING ERRCODE='55000';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_protect_document_original_v28 BEFORE UPDATE OR DELETE ON documents
FOR EACH ROW EXECUTE FUNCTION protect_document_original_v28();

CREATE TABLE document_replacements (
    id UUID PRIMARY KEY,
    case_id UUID NOT NULL REFERENCES cases(id) ON DELETE RESTRICT,
    old_document_id UUID NOT NULL UNIQUE,
    new_document_id UUID NOT NULL UNIQUE,
    reason TEXT NOT NULL CHECK(length(trim(reason))>=8),
    replaced_by VARCHAR(160) NOT NULL,
    replaced_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK(old_document_id<>new_document_id),
    FOREIGN KEY(old_document_id,case_id) REFERENCES documents(id,case_id) ON DELETE RESTRICT,
    FOREIGN KEY(new_document_id,case_id) REFERENCES documents(id,case_id) ON DELETE RESTRICT
);
CREATE TRIGGER trg_guard_frozen_document_replacements BEFORE INSERT ON document_replacements
FOR EACH ROW EXECUTE FUNCTION guard_case_data_when_frozen();
CREATE TRIGGER trg_document_replacements_append_only BEFORE UPDATE OR DELETE ON document_replacements
FOR EACH ROW EXECUTE FUNCTION deny_ocr_field_correction_mutation();
