-- V25: remove the duplicate non-unique income-ledger index.
-- V2 already created a UNIQUE(case_id, period_month) constraint whose backing
-- B-tree index supports the same equality/range access path. Keep that unique
-- index; remove only the redundant standalone copy.
DROP INDEX IF EXISTS data_ai.ix_income_ledger_case_month;
