CREATE TABLE IF NOT EXISTS policy_versions (
    id VARCHAR(36) PRIMARY KEY,
    version_code VARCHAR(64) NOT NULL UNIQUE,
    description TEXT,
    max_dti_limit NUMERIC(5, 4) NOT NULL DEFAULT 0.5000,
    min_residual_limit NUMERIC(18, 2) NOT NULL DEFAULT 5000000.00,
    stress1_income_factor NUMERIC(5, 4) NOT NULL DEFAULT 0.8000,
    stress2_income_factor NUMERIC(5, 4) NOT NULL DEFAULT 0.8000,
    stress2_expense_factor NUMERIC(5, 4) NOT NULL DEFAULT 1.1000,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO policy_versions (
    id,
    version_code,
    description,
    max_dti_limit,
    min_residual_limit,
    stress1_income_factor,
    stress2_income_factor,
    stress2_expense_factor,
    is_active
) VALUES (
    'pol-2026-v1',
    'POL-2026-V1',
    'Standard retail affordability policy: DTI <= 50%, min residual >= 5,000,000 VND, Stress1 (-20% income), Stress2 (-20% income, +10% expense)',
    0.5000,
    5000000.00,
    0.8000,
    0.8000,
    1.1000,
    TRUE
)
ON CONFLICT (version_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS calculation_results (
    id VARCHAR(36) PRIMARY KEY,
    dossier_id VARCHAR(36) NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
    analysis_version INTEGER NOT NULL,
    policy_version_id VARCHAR(36) NOT NULL REFERENCES policy_versions(id),
    dossier_version BIGINT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'VALID',
    policy_outcome VARCHAR(32) NOT NULL,
    eligible_net_income NUMERIC(18, 2) NOT NULL,
    declared_living_expenses NUMERIC(18, 2) NOT NULL,
    floor_living_expenses NUMERIC(18, 2) NOT NULL,
    effective_living_expenses NUMERIC(18, 2) NOT NULL,
    existing_debt_service NUMERIC(18, 2) NOT NULL,
    proposed_loan_amount NUMERIC(18, 2) NOT NULL,
    proposed_loan_tenor_months INTEGER NOT NULL,
    proposed_interest_rate NUMERIC(5, 2) NOT NULL,
    proposed_loan_payment NUMERIC(18, 2) NOT NULL,
    failure_reason TEXT,
    created_by VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_calculation_results_dossier_version UNIQUE (dossier_id, analysis_version)
);

CREATE INDEX IF NOT EXISTS idx_calculation_results_dossier_id
    ON calculation_results (dossier_id, analysis_version DESC);

CREATE TABLE IF NOT EXISTS scenario_details (
    id VARCHAR(36) PRIMARY KEY,
    calculation_result_id VARCHAR(36) NOT NULL REFERENCES calculation_results(id) ON DELETE CASCADE,
    scenario_type VARCHAR(32) NOT NULL,
    adjusted_income NUMERIC(18, 2) NOT NULL,
    effective_expense NUMERIC(18, 2) NOT NULL,
    existing_debt_service NUMERIC(18, 2) NOT NULL,
    proposed_loan_payment NUMERIC(18, 2) NOT NULL,
    total_debt_service NUMERIC(18, 2) NOT NULL,
    residual_rt NUMERIC(18, 2) NOT NULL,
    dti_qt NUMERIC(8, 4) NOT NULL,
    policy_status VARCHAR(32) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_scenario_details_calc_type UNIQUE (calculation_result_id, scenario_type)
);

CREATE INDEX IF NOT EXISTS idx_scenario_details_calc_id
    ON scenario_details (calculation_result_id);
