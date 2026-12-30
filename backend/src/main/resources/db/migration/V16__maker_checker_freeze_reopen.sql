ALTER TABLE dossiers
    ADD COLUMN IF NOT EXISTS submitted_analysis_version INTEGER,
    ADD COLUMN IF NOT EXISTS frozen_at TIMESTAMPTZ;

ALTER TABLE calculation_results
    ADD COLUMN IF NOT EXISTS frozen_at TIMESTAMPTZ;
