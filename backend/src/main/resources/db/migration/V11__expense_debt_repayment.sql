CREATE TABLE IF NOT EXISTS expenses (
    id VARCHAR(36) PRIMARY KEY,
    dossier_id VARCHAR(36) NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
    dossier_version BIGINT NOT NULL DEFAULT 0,
    category VARCHAR(64) NOT NULL,
    description VARCHAR(500),
    amount NUMERIC(18, 2) NOT NULL,
    frequency VARCHAR(24) NOT NULL DEFAULT 'MONTHLY',
    monthly_equivalent NUMERIC(18, 2) NOT NULL,
    source VARCHAR(32) NOT NULL DEFAULT 'MANUAL',
    is_recurring BOOLEAN NOT NULL DEFAULT TRUE,
    idempotency_key VARCHAR(128) UNIQUE,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_expenses_dossier_id ON expenses(dossier_id);

CREATE TABLE IF NOT EXISTS debt_records (
    id VARCHAR(36) PRIMARY KEY,
    dossier_id VARCHAR(36) NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
    dossier_version BIGINT NOT NULL DEFAULT 0,
    lender_name VARCHAR(255) NOT NULL,
    debt_type VARCHAR(32) NOT NULL,
    principal_amount NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
    outstanding_balance NUMERIC(18, 2) NOT NULL,
    interest_rate NUMERIC(6, 3) NOT NULL DEFAULT 0.000,
    monthly_payment NUMERIC(18, 2) NOT NULL,
    remaining_months INT NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    idempotency_key VARCHAR(128) UNIQUE,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_debt_records_dossier_id ON debt_records(dossier_id);

CREATE TABLE IF NOT EXISTS payroll_deductions (
    id VARCHAR(36) PRIMARY KEY,
    dossier_id VARCHAR(36) NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
    payroll_record_id VARCHAR(36) REFERENCES payroll_records(id) ON DELETE SET NULL,
    dossier_version BIGINT NOT NULL DEFAULT 0,
    deduction_type VARCHAR(32) NOT NULL,
    description VARCHAR(500),
    amount NUMERIC(18, 2) NOT NULL,
    pay_period VARCHAR(7) NOT NULL,
    idempotency_key VARCHAR(128) UNIQUE,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_payroll_deductions_dossier_id ON payroll_deductions(dossier_id);

CREATE TABLE IF NOT EXISTS repayment_schedules (
    id VARCHAR(36) PRIMARY KEY,
    debt_record_id VARCHAR(36) NOT NULL REFERENCES debt_records(id) ON DELETE CASCADE,
    dossier_id VARCHAR(36) NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
    installment_number INT NOT NULL,
    due_date DATE NOT NULL,
    principal_due NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
    interest_due NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
    total_due NUMERIC(18, 2) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'UPCOMING',
    paid_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_repayment_schedule_debt_installment UNIQUE (debt_record_id, installment_number)
);

CREATE INDEX IF NOT EXISTS idx_repayment_schedules_dossier_id ON repayment_schedules(dossier_id);
CREATE INDEX IF NOT EXISTS idx_repayment_schedules_debt_id ON repayment_schedules(debt_record_id, installment_number);
