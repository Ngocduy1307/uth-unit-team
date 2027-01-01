ALTER TABLE dossiers
    ADD COLUMN IF NOT EXISTS is_shadow BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS shadow_tenant_id VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_dossiers_bank_shadow_tenant
    ON dossiers (bank_code, is_shadow, shadow_tenant_id);

CREATE TABLE IF NOT EXISTS staff_time_logs (
    id VARCHAR(36) PRIMARY KEY,
    dossier_id VARCHAR(36) NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
    bank_code VARCHAR(32) NOT NULL,
    is_shadow BOOLEAN NOT NULL DEFAULT FALSE,
    actor_id VARCHAR(128) NOT NULL,
    actor_role VARCHAR(32) NOT NULL,
    stage VARCHAR(64) NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL,
    duration_ms BIGINT NOT NULL CHECK (duration_ms >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_time_logs_dossier_stage
    ON staff_time_logs (dossier_id, stage);

CREATE INDEX IF NOT EXISTS idx_staff_time_logs_bank_shadow_created
    ON staff_time_logs (bank_code, is_shadow, created_at DESC);
