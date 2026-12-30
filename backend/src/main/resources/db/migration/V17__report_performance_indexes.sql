CREATE INDEX IF NOT EXISTS idx_dossiers_bank_status_updated
    ON dossiers (bank_code, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_dossiers_status_updated
    ON dossiers (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_dossiers_maker_id
    ON dossiers (maker_id);

CREATE INDEX IF NOT EXISTS idx_calculation_results_dossier_status_ver
    ON calculation_results (dossier_id, status, analysis_version DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_dossier_created
    ON audit_logs (dossier_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created
    ON audit_logs (actor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created
    ON audit_logs (action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_income_source_decisions_dossier_created
    ON income_source_decisions (dossier_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_expenses_dossier_created
    ON expenses (dossier_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_debt_records_dossier_created
    ON debt_records (dossier_id, created_at ASC);
