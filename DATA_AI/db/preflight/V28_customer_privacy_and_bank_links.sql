-- Run on a restored staging copy before V28. Reports counts only, no PII.
SELECT count(*) AS linked_cases_missing_or_inconsistent_bank
FROM data_ai.cases c
LEFT JOIN data_ai.customer_profiles cp ON cp.id=c.customer_id
LEFT JOIN data_ai.bank_organizations b ON b.id=cp.bank_id
WHERE c.customer_id IS NOT NULL
AND (c.bank_organization_id IS DISTINCT FROM cp.bank_id OR c.bank_id IS DISTINCT FROM b.bank_code OR b.id IS NULL);
SELECT count(*) AS legacy_profile_names FROM data_ai.customer_profiles WHERE full_name NOT LIKE 'enc:v1:%';
SELECT count(*) AS legacy_salary_account_names FROM data_ai.customer_salary_accounts
WHERE account_holder_name IS NOT NULL AND account_holder_name NOT LIKE 'enc:v1:%';
SELECT count(*) AS historical_plaintext_submission_names FROM data_ai.applicant_submissions
WHERE form_data->>'full_name' IS NOT NULL AND form_data->>'full_name' NOT LIKE 'enc:v1:%';
-- Do not UPDATE frozen versions / immutable history: obtain BE/PO-approved mapping and governed reopen as needed.
