-- Run on V28 before migration. Read-only. No names, phone or documents printed.
SELECT version, success FROM data_ai.flyway_schema_history ORDER BY installed_rank DESC LIMIT 1;
SELECT table_type,count(*) FROM information_schema.tables WHERE table_schema='data_ai' GROUP BY table_type;
SELECT 'customer_profiles' AS table_name,count(*) AS legacy_unencrypted
FROM data_ai.customer_profiles WHERE full_name NOT LIKE 'enc:v1:%'
UNION ALL
SELECT 'customer_salary_accounts',count(*) FROM data_ai.customer_salary_accounts
WHERE account_holder_name IS NOT NULL AND account_holder_name NOT LIKE 'enc:v1:%';
SELECT r.role_code,count(l.staff_user_id) AS assignments
FROM data_ai.access_roles r LEFT JOIN data_ai.staff_user_roles l ON l.role_id=r.id
GROUP BY r.role_code ORDER BY r.role_code;
SELECT 'cases' AS table_name,count(*) FROM data_ai.cases
UNION ALL SELECT 'customer_profiles',count(*) FROM data_ai.customer_profiles
UNION ALL SELECT 'loan_applications',count(*) FROM data_ai.loan_applications
UNION ALL SELECT 'applicant_submissions',count(*) FROM data_ai.applicant_submissions
UNION ALL SELECT 'audit_events',count(*) FROM data_ai.audit_events
UNION ALL SELECT 'case_audit_entries',count(*) FROM data_ai.case_audit_entries
UNION ALL SELECT 'consent_events',count(*) FROM data_ai.consent_events
UNION ALL SELECT 'case_scope_consent_attestations',count(*) FROM data_ai.case_scope_consent_attestations
UNION ALL SELECT 'management_audit_logs',count(*) FROM data_ai.management_audit_logs
UNION ALL SELECT 'customer_declaration_revisions',count(*) FROM data_ai.customer_declaration_revisions
UNION ALL SELECT 'staff_role_assignment_history',count(*) FROM data_ai.staff_role_assignment_history
UNION ALL SELECT 'customer_household_profiles',count(*) FROM data_ai.customer_household_profiles
UNION ALL SELECT 'customer_expense_declarations',count(*) FROM data_ai.customer_expense_declarations
UNION ALL SELECT 'customer_liability_declarations',count(*) FROM data_ai.customer_liability_declarations
UNION ALL SELECT 'customer_salary_accounts',count(*) FROM data_ai.customer_salary_accounts;
