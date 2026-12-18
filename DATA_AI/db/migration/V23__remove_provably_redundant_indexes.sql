-- V23: remove only standalone indexes fully covered by an existing unique index.
-- Keep composite indexes used for distinct query patterns (including consent
-- timeline and income-ledger month lookups).
DROP INDEX IF EXISTS data_ai.ix_cases_external_case_id;
DROP INDEX IF EXISTS data_ai.ix_documents_case_id;
DROP INDEX IF EXISTS data_ai.ix_transactions_case_id;
