ALTER TABLE affordability_snapshots
    ADD COLUMN IF NOT EXISTS dossier_version BIGINT;
