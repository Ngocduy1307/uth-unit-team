ALTER TABLE dossier_documents
    ADD COLUMN IF NOT EXISTS evidence_id VARCHAR(36) REFERENCES evidence_records(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_dossier_documents_evidence_id
    ON dossier_documents (evidence_id);
