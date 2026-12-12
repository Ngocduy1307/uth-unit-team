CREATE TABLE IF NOT EXISTS income_source_decisions (
    id VARCHAR(36) PRIMARY KEY,
    dossier_id VARCHAR(36) NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
    source_key VARCHAR(64) NOT NULL,
    source_name VARCHAR(128) NOT NULL,
    monthly_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
    evidence_label VARCHAR(255) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'NEEDS_REVIEW',
    note TEXT,
    reviewed_by VARCHAR(64),
    reviewed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT uq_income_source_decision UNIQUE (dossier_id, source_key)
);

CREATE INDEX IF NOT EXISTS idx_income_source_decisions_dossier ON income_source_decisions(dossier_id);
