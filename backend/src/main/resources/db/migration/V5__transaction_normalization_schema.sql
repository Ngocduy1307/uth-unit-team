ALTER TABLE transaction_ledger
    ADD COLUMN IF NOT EXISTS normalized_description TEXT,
    ADD COLUMN IF NOT EXISTS normalized_category VARCHAR(32),
    ADD COLUMN IF NOT EXISTS is_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS duplicate_group_id VARCHAR(64),
    ADD COLUMN IF NOT EXISTS is_anomaly BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS anomaly_reason VARCHAR(255),
    ADD COLUMN IF NOT EXISTS external_transaction_id VARCHAR(64),
    ADD COLUMN IF NOT EXISTS normalized_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_trans_ledger_duplicate ON transaction_ledger(dossier_id, is_duplicate);
CREATE INDEX IF NOT EXISTS idx_trans_ledger_norm_category ON transaction_ledger(dossier_id, normalized_category);

CREATE TABLE IF NOT EXISTS statement_normalization_runs (
    id VARCHAR(36) PRIMARY KEY,
    dossier_id VARCHAR(36) NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
    source_system VARCHAR(32) NOT NULL DEFAULT 'DATA_AI',
    total_transactions INT NOT NULL DEFAULT 0,
    duplicate_count INT NOT NULL DEFAULT 0,
    anomaly_count INT NOT NULL DEFAULT 0,
    months_covered INT NOT NULL DEFAULT 0,
    has_six_month_continuity BOOLEAN NOT NULL DEFAULT FALSE,
    continuity_notes TEXT,
    executed_by VARCHAR(64) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_norm_runs_dossier_id ON statement_normalization_runs(dossier_id);
