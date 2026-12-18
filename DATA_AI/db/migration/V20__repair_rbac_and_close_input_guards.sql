-- V20: repair V18 RBAC seeds and close workflow/security guard gaps.
-- Additive migration: do not edit V16-V19 because they may already be deployed.
SET search_path TO data_ai;

-- V18 reused IDs already assigned by V16. Seed by stable business codes using
-- fresh UUIDs, so existing installations and clean installs converge safely.
INSERT INTO access_roles (id, role_code, role_name, description) VALUES
    ('a0000000-0000-4000-8000-000000000014',
     'BACKEND_SCOPE_ATTESTOR', 'Backend Scope Attestor',
     'Backend/SSO-signed scope and consent attestation ingress'),
    ('a0000000-0000-4000-8000-000000000015',
     'BACKEND_DATA_INGESTOR', 'Backend Data Ingestor',
     'Versioned applicant declaration ingress from the authoritative Backend')
ON CONFLICT (role_code) DO NOTHING;

INSERT INTO permissions (id, permission_code, resource, action, description) VALUES
    ('b0000000-0000-4000-8000-000000000026', 'SCOPE_CONSENT_ATTEST', 'CASE_SCOPE_CONSENT', 'CREATE',
     'Record Backend-authoritative scope and consent attestation'),
    ('b0000000-0000-4000-8000-000000000027', 'APPLICANT_DECLARATION_INGEST', 'CASE_DECLARATION', 'CREATE',
     'Ingest immutable versioned applicant declaration payloads'),
    ('b0000000-0000-4000-8000-000000000028', 'FINANCIAL_INPUT_BUNDLE_CREATE', 'FINANCIAL_INPUT_BUNDLE', 'CREATE',
     'Create hash-bound DATA-AI input handoff for the Financial Engine'),
    ('b0000000-0000-4000-8000-000000000029', 'FINANCIAL_INPUT_BUNDLE_READ', 'FINANCIAL_INPUT_BUNDLE', 'READ',
     'Read a scoped DATA-AI input bundle from the Financial Engine'),
    ('b0000000-0000-4000-8000-000000000030', 'CASE_INPUT_MAKER_REVIEW', 'CASE_INPUT_REVIEW', 'CREATE',
     'Record Maker-only evidence anchored input review'),
    ('b0000000-0000-4000-8000-000000000031', 'PROPOSED_SCHEDULE_REFERENCE_CREATE', 'PROPOSED_SCHEDULE_REFERENCE', 'CREATE',
     'Record external Business Engine schedule reference'),
    ('b0000000-0000-4000-8000-000000000032', 'BUSINESS_ENGINE_RECEIPT_CREATE', 'BUSINESS_ENGINE_RECEIPT', 'CREATE',
     'Record external Business Engine calculation receipt'),
    ('b0000000-0000-4000-8000-000000000033', 'APPLICANT_DECLARATION_READ', 'CASE_DECLARATION', 'READ',
     'Read scoped declaration revision metadata')
ON CONFLICT (permission_code) DO NOTHING;

-- Rebuild the intended V18 grants by codes; this also repairs partially seeded DBs.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM access_roles r
JOIN permissions p ON
    (r.role_code = 'BACKEND_SCOPE_ATTESTOR' AND p.permission_code = 'SCOPE_CONSENT_ATTEST')
 OR (r.role_code = 'BACKEND_DATA_INGESTOR' AND p.permission_code = 'APPLICANT_DECLARATION_INGEST')
 OR (r.role_code = 'DATA_AI_SERVICE' AND p.permission_code = 'FINANCIAL_INPUT_BUNDLE_CREATE')
 OR (r.role_code = 'BUSINESS_ENGINE' AND p.permission_code IN (
        'FINANCIAL_INPUT_BUNDLE_READ',
        'PROPOSED_SCHEDULE_REFERENCE_CREATE',
        'BUSINESS_ENGINE_RECEIPT_CREATE'))
 OR (r.role_code = 'MAKER' AND p.permission_code = 'CASE_INPUT_MAKER_REVIEW')
 OR (r.role_code IN ('BACKEND_DATA_INGESTOR', 'MAKER', 'CHECKER', 'DATA_AI_SERVICE')
        AND p.permission_code = 'APPLICANT_DECLARATION_READ')
ON CONFLICT DO NOTHING;

-- V14/V16's guard function already understands case-owned rows through case_id.
-- Protect only new input/declaration/review/attestation tables. The handoff
-- bundle, proposed schedule and receipt tables are intentionally post-freeze.
DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'case_input_declaration_revisions',
        'case_input_declaration_evidence_links',
        'case_input_review_decisions',
        'case_scope_consent_attestations'
    ] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', 'trg_guard_frozen_' || t, t);
        EXECUTE format(
            'CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I '
            'FOR EACH ROW EXECUTE FUNCTION guard_case_data_when_frozen()',
            'trg_guard_frozen_' || t, t
        );
    END LOOP;
END $$;

-- V8 already installed the canonical append-only trigger on this table.
-- V17 installed a second trigger with the same behavior; retain V8 and remove
-- only the redundant V17 trigger. No historical security-event rows are updated.
DROP TRIGGER IF EXISTS trg_document_security_events_append_only_v17
    ON document_security_events;

-- A document must enter the system unscanned. CLEAN/INFECTED may only be reached
-- later through the existing hash-bound ClamAV attestation update guard.
CREATE OR REPLACE FUNCTION guard_document_scan_status_insert_v20()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.malware_scan_status IS NULL OR NEW.malware_scan_status NOT IN ('NOT_SCANNED', 'PENDING') THEN
        RAISE EXCEPTION 'new documents must start NOT_SCANNED or PENDING; a ClamAV scan is required'
            USING ERRCODE = '23514',
                  CONSTRAINT = 'ck_documents_scan_status_insert_v20';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_document_scan_status_insert_v20 ON documents;
CREATE TRIGGER trg_guard_document_scan_status_insert_v20
    BEFORE INSERT ON documents
    FOR EACH ROW EXECUTE FUNCTION guard_document_scan_status_insert_v20();

COMMENT ON FUNCTION guard_document_scan_status_insert_v20() IS
    'New documents cannot be inserted as CLEAN or INFECTED; scan verdicts require a later byte-bound ClamAV attestation.';
