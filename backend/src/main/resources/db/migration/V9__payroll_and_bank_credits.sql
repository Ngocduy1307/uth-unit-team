ALTER TABLE dossiers
    ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS payroll_records (
    id VARCHAR(36) PRIMARY KEY,
    dossier_id VARCHAR(36) NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
    employer_name VARCHAR(255) NOT NULL,
    pay_period VARCHAR(7) NOT NULL,
    pay_date DATE,
    gross_salary NUMERIC(18, 2),
    net_salary NUMERIC(18, 2) NOT NULL,
    allowances NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
    deductions NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(3) NOT NULL DEFAULT 'VND',
    source VARCHAR(32) NOT NULL DEFAULT 'MANUAL',
    evidence_id VARCHAR(36),
    notes VARCHAR(500),
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_payroll_records_dossier_period
    ON payroll_records(dossier_id, pay_period);
