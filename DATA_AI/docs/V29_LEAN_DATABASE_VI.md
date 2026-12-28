# V29 – Tối giản database theo Maker-only

**Phạm vi:** Phạm Anh Tuấn – DATA & AI. Một PostgreSQL dùng chung với Backend; Flyway là nơi duy nhất tạo/sửa schema. Giữ nguyên các migration V1–V28 để không sai checksum đã triển khai.

## 1. Kết quả thiết kế

| | V28 | V29 |
|---|---:|---:|
| Bảng vật lý nghiệp vụ DATA-AI | 66 | 57 |
| Flyway schema history | 1 | 1 |
| Tổng bảng vật lý | 67 | 58 |
| View tương thích tên cũ (không lưu riêng) | 0 | 12 |

**Giảm 9 bảng vật lý (~13,4%).** Con số 58 là mục tiêu kiểm tra sau khi Flyway V29 chạy thành công, không phải kết quả đã đo trên PostgreSQL của người dùng.

### Các bảng được gộp

| Trước V29 | Sau V29 | Dữ liệu chính |
|---|---|---|
| applicant_submissions, audit_events, customer_declaration_revisions | case_history | bản khai Maker, nhật ký hồ sơ, lịch sử khai báo cũ, snapshot thay đổi phiên bản |
| case_audit_entries, management_audit_logs, staff_role_assignment_history | case_audit_entries | hành động nhân viên, audit chuỗi hash hồ sơ, lịch sử quyền |
| consent_events, case_scope_consent_attestations | customer_consents | đồng ý/từ chối/thu hồi, bằng chứng xác nhận phạm vi và consent của Backend |
| customer_household_profiles, customer_expense_declarations, customer_liability_declarations, customer_salary_accounts | customer_declarations | khai báo hộ gia đình, chi phí, nghĩa vụ nợ, tài khoản nhận lương |
| bank_branches | **Bỏ** | không còn quản lý chi nhánh; bỏ staff_users.branch_id |
| staff_users.staff_type | **Bỏ cột** | loại nhân viên xác định từ RBAC, không lưu trùng với role |

Những tên cũ còn lại dưới dạng **view SQL có điều kiện record_type**, không phải bảng vật lý. Không tạo schema bằng SQLAlchemy create_all. Một số ORM mapping vẫn dùng view để không phải sửa đồng loạt OCR/Financial Engine/Backend đang query tên cũ. View chain cũ tên `case_audit_chain`; khi đọc chuỗi hash hãy dùng view này thay vì lấy toàn bộ case_audit_entries. `customer_declaration_revisions` là view lịch sử chỉ đọc; ghi mới phải đi qua flow revision Maker/Backend V18 nếu cần.

### Vì sao không gộp tất cả?

- **customer_profiles** là thông tin khách hàng hiện tại, khóa tham chiếu của nhiều hồ sơ. Bản gốc và các lần sửa đã được snapshot vào case_history. Nếu bỏ bảng master, sẽ khó truy vấn khách hàng hiện tại, mất FK và có thể trộn dữ liệu giữa khách hàng/hồ sơ.
- **bank_organizations** chỉ còn danh mục tổ chức/ngân hàng để cô lập dữ liệu từng ngân hàng và định tuyến hồ sơ. Bỏ bảng này sẽ làm mất tenant scope và phải thay đổi contract Backend. Không còn chi nhánh.
- **case_input_declaration_revisions** giữ bản khai có hash, dấu vết chứng từ và review dùng để handoff Financial Engine; không phải bản khai self-service cũ. Gộp bừa với snapshot lịch sử sẽ ảnh hưởng FK/version lineage.
- Không bỏ phân quyền, chống trùng, replay protection, OCR, source evidence, tài liệu gốc, Maker–Checker freeze, workflow inbox/outbox hoặc receipt từ Financial Engine: các bảng có vòng đời và ràng buộc khác nhau.
- Form definition và field definition là cấu hình cha–con có nhiều trường; không chứa cùng dữ liệu.
- Phần V29 ưu tiên giảm bảng **thật sự chồng lấn**; không nhét toàn bộ nghiệp vụ vào một JSON chung. Kỳ sau, nếu Backend xác nhận bỏ workflow/override hoặc bỏ một nghiệp vụ, mới xem xét bỏ hẳn nhóm bảng tương ứng.

## 2. Access roles – đúng 4 vai trò người dùng

| Role | Trách nhiệm |
|---|---|
| BANK | Chỉ đọc hồ sơ trong phạm vi ngân hàng; quyết định duyệt/từ chối thuộc Backend/ngân hàng. |
| SYSTEM_ADMIN | Quản lý tài khoản, phân quyền, cấu hình, audit. Không tạo hồ sơ thay Maker. |
| MAKER | Tạo khách hàng, tạo hồ sơ vay, sửa thông tin, nhập/xác nhận chứng từ và khai báo. |
| CHECKER | Kiểm tra độc lập; không tạo hồ sơ, không làm thay Maker. |

Chỉ một role người dùng trên mỗi tài khoản để tránh xung đột Maker–Checker. Role cũ không thuộc 4 nhóm sẽ bị thu hồi trong migration, lưu lại vai trò cũ trong audit (không tự tăng quyền). Nếu một tài khoản còn nhiều role giữ lại, migration thu hồi các quyền xung đột để System Admin cấp lại một role rõ ràng. Backend phải gửi X-Actor-Roles=MAKER với chữ ký hợp lệ khi tạo/sửa hồ sơ, và đồng bộ quyền SSO mới. Các claim kỹ thuật như DATA_AI_SERVICE, DOCUMENT_SCANNER, WORKFLOW_ORCHESTRATOR, BUSINESS_ENGINE, BACKEND_DATA_INGESTOR, BACKEND_SCOPE_ATTESTOR, BACKEND_STAFF_SYNC vẫn chạy theo signed service identity, **không phải role người dùng trong access_roles**.

Một số flow override/release cần authority ngoài hệ thống; DATA-AI không tự cấp quyền cho BANK hay SYSTEM_ADMIN để thay thế. Backend phải thống nhất với nghiệp vụ. DB dùng chung không thể chứng minh danh tính người dùng chỉ từ kết nối DB dùng chung; Backend phải kiểm tra quyền trước mọi direct write. API DATA-AI đã chặn create/update khách hàng/case/submission không phải Maker.

## 3. Phiên bản và lịch sử

`case_history` gồm record_type:
- `applicant_submissions`: snapshot form trước/sau chỉnh sửa; `form_version` là phiên bản schema (ví dụ 1.1); `submission_version_no` tăng 1,2,3... trên từng case/applicant. Không sửa/xóa snapshot cũ.
- `audit_events`: các hoạt động kỹ thuật theo hồ sơ.
- `customer_declaration_revisions`: lịch sử khai báo cũ được giữ nguyên, không ghi mới.
- `ENTITY_VERSION`: snapshot trước/sau cho cases, loan_applications, customer_profiles, customer_addresses, customer_employments và customer_declarations. Có subject_type, subject_id, version_no, change_kind, before_data, after_data, recorded_by, recorded_at. Các hồ sơ tồn tại trước V29 có mốc MIGRATION_BASELINE; không giả định mốc này là dữ liệu gốc lúc tạo trước đây. Các hồ sơ mới có INITIAL, sau đó UPDATE. Snapshot giữ ciphertext ở DB, API lịch sử che các trường định danh nhạy cảm.

Ví dụ: Maker tạo hồ sơ, trạng thái DRAFT → version 1 (INITIAL); cập nhật SUBMITTED → version 2 (UPDATE), giữ cả trạng thái cũ và mới.

API:
- GET /api/v1/cases/{case_id}/history
- GET /api/v1/customers/{customer_id}/history

`case_audit_entries` chứa chuỗi hash gốc cùng các dòng management audit và role assignment. Giữ sequence/hash của chain cũ nguyên vẹn; log quản trị không có case_id hoặc chain hash giả. Hành động hệ thống tự động không có actor người dùng thì actor được ghi từ DB session; app API đặt actor transaction-local khi tạo/sửa. Không tuyên bố hash-chain cho management log.

## 4. Đồng ý khách hàng

Maker không được gửi hồ sơ nếu form_data.consent không đúng boolean true hoặc thiếu consent_reference. Ghi consent vào customer_consents qua view consent_events; Backend vẫn xác thực sự đồng ý và bằng chứng thực tế. Nếu không có notice version, ghi UNVERIFIED, không giả mạo phiên bản thông báo pháp lý. Scope attestation riêng của Backend cũng lưu cùng bảng vật lý thông qua record_type khác. Chỉ một bảng lưu consent, vẫn giữ lịch sử từ chối/thu hồi và trạng thái khác. Không mặc định khách hàng đã đồng ý từ việc họ sử dụng hệ thống. Demo không phải consent thật.

## 5. Vận hành V28 → V29 an toàn (Windows)

**Tuyệt đối không chạy Flyway clean, không xóa DB, không ghi đè .env, không đổi CUSTOMER_NAME_KEYS, không xóa storage.** Đây là migration gom bảng vật lý nên phải dừng cả Backend, DATA-AI và worker viết DB khi migrate. V1–V28 giữ nguyên.

1. Giữ source/thư mục cũ; giải nén bản V29 sang thư mục riêng, dùng .env và key cũ đúng database. Copy storage cũ (hoặc cấu hình STORAGE_DIR tới vị trí cũ). Không copy venv giữa phiên bản hệ điều hành; cài requirements nếu cần.
2. Tại pgAdmin chạy `db/preflight/V29_before_lean_schema.sql` trên database V28, lưu lại kết quả thống kê. Đảm bảo không còn tên plaintext tại customer_profiles và salary accounts; nếu còn, chạy `python -m scripts.encrypt_customer_names` sau khi backup và trước V29.
3. Tạo pg_dump, giữ cùng .env/key/storage ở vị trí an toàn ngoài Git; restore vào database thử nghiệm có tên kết thúc `_v29_test`. **Trước tiên phải test migration trên bản restore này.**
4. Cấu hình .env của bản thử nghiệm trỏ đúng database clone, dùng cùng key cũ. Đặt `REQUIRED_FLYWAY_VERSION=29`. Dùng chính cấu hình Flyway đã chạy V28, sửa URL database test và target=29. Chạy `flyway info`, `flyway validate`, `flyway migrate`, `flyway validate`, `flyway info`. Nếu từ V27 trước hết migrate target 28, chạy mã hóa tên bằng key đúng, sau mới target 29.
5. Kiểm chứng:
   ```powershell
   python -m scripts.check_database
   python -m scripts.verify_v29_database
   python -m scripts.verify_v29_database --write-smoke --confirm-test-db data_ai_v29_test
   python -m pytest -q
   ```
   Thay data_ai_v29_test bằng tên database clone thực tế. Write-smoke chỉ chạy local DB test có hậu tố _v29_test, mọi dữ liệu thử sẽ rollback, không tạo consent thật.
6. Kiểm tra Bên Backend/Maker/Checker: tạo khách hàng & form với consent true; từ chối nếu BANK/CHECKER/SYSTEM_ADMIN tạo; cập nhật hồ sơ xem lịch sử version; thử OCR, freeze, Excel export, API history, idempotency và đối chiếu 100 hồ sơ cũ. Kiểm tra chain hash cũ và mã hóa bằng key.
7. Khi clone đạt, mới backup lần nữa, nâng DB chính và sau đó khởi động API + Backend. **Không chạy seed lại 100 hồ sơ nếu dữ liệu cũ đã có.** Nếu cần chạy seed mới, script đã chuyển target V29.
8. Nếu migrate lỗi, dừng, đọc lỗi và kiểm tra trạng thái Flyway; PostgreSQL/Flyway mặc định xử lý migration này trong transaction. Không tự chạy repair/clean. Với rollback triển khai sau khi đã migrate thành công, restore backup vào database mới và dùng source V28 tương ứng; không đảo bằng lệnh DROP.

SQL đếm bảng thực (không đếm view):

```sql
SELECT count(*) FROM information_schema.tables
WHERE table_schema='data_ai' AND table_type='BASE TABLE';

SELECT role_code FROM data_ai.access_roles ORDER BY role_code;

SELECT record_type,count(*) FROM data_ai.case_history GROUP BY record_type;
SELECT record_type,count(*) FROM data_ai.case_audit_entries GROUP BY record_type;
SELECT record_type,count(*) FROM data_ai.customer_consents GROUP BY record_type;
SELECT record_type,count(*) FROM data_ai.customer_declarations GROUP BY record_type;
```

## 6. Tình trạng kiểm thử

- Import app và configure SQLAlchemy mappers: đạt.
- OpenAPI tái tạo với FastAPI 0.115.12, Starlette 0.46.2, Pydantic 2.13.4, pydantic-settings 2.15.0 tương ứng requirements.
- 422 Python test đạt, gồm 20 test bổ sung V29. Xem `TEST_EVIDENCE_V29.txt`.
- **Chưa thực thi Flyway/DDL V29 trên PostgreSQL thật trong môi trường tạo file.** Cần chạy bước 4–6 trên bản restore trước. Script migration có kiểm tra số hàng và so sánh dữ liệu EXCEPT ALL trước khi bỏ bảng nguồn; đây là cơ chế kiểm chứng khi thực thi, chưa phải bằng chứng migrate thành công.
- Đồng bộ Backend/SSO và định tuyến Maker frontend thực tế chưa được xác minh. Frontend mẫu dùng route Spring Boot đề xuất /api/staff/maker/applications, Backend phải triển khai/proxy. Mọi migration dùng PostgreSQL transaction bình thường, không CASCADE drop; nếu deployment có foreign key/view/RLS/column grants riêng ngoài source thì dừng để review.

### File thay đổi chính
- db/migration/V29__lean_maker_case_history_audit_consent.sql
- db/preflight/V29_before_lean_schema.sql
- app/models.py, app/main.py, app/schemas.py, app/config.py, app/governance.py
- contracts/data-ai-openapi.json, contracts/data-ai-openapi-notes.md
- scripts/verify_v29_database.py, scripts/check_database.py, scripts/prepare_local_demo.py
- tests/test_v29_lean_schema.py
- examples/frontend/CustomerApplicationForm.tsx

### Sơ đồ logic (tên vật lý)
```mermaid
erDiagram
    bank_organizations ||--o{ staff_users : scope
    bank_organizations ||--o{ customer_profiles : scope
    access_roles ||--o{ staff_user_roles : permission
    staff_users ||--o| staff_user_roles : role
    access_roles ||--o{ role_permissions : assigns
    permissions ||--o{ role_permissions : grants
    customer_profiles ||--o{ cases : owns
    customer_profiles ||--o{ customer_addresses : has
    customer_profiles ||--o{ customer_employments : has
    cases ||--o| loan_applications : application
    cases ||--o{ case_history : history
    cases ||--o{ customer_declarations : declarations
    cases ||--o{ customer_consents : consent
    cases ||--o{ case_audit_entries : case_chain
    cases ||--o{ documents : evidence
    documents ||--o{ extracted_fields : OCR
    cases ||--o{ transactions : data
    cases ||--o{ case_input_declaration_revisions : verified_lineage
    cases ||--o{ case_analysis_versions : frozen_versions
    cases ||--o{ case_financial_input_bundles : handoff
```

## 7. Danh sách đầy đủ 57 bảng nghiệp vụ vật lý

1. `access_roles`
2. `api_idempotency_records`
3. `bank_organizations`
4. `case_analysis_versions`
5. `case_audit_entries`
6. `case_business_engine_receipts`
7. `case_evidence_requests`
8. `case_financial_input_bundles`
9. `case_governance_events`
10. `case_history`
11. `case_input_declaration_evidence_links`
12. `case_input_declaration_revisions`
13. `case_input_review_decisions`
14. `case_override_application_receipts`
15. `case_override_events`
16. `case_override_requests`
17. `case_proposed_schedule_references`
18. `case_resubmissions`
19. `case_workflow_bindings`
20. `case_workflow_export_packages`
21. `case_workflow_release_gates`
22. `case_workflow_reopens`
23. `cases`
24. `customer_addresses`
25. `customer_consents`
26. `customer_declarations`
27. `customer_employments`
28. `customer_profiles`
29. `data_quality_issues`
30. `document_replacements`
31. `document_security_events`
32. `documents`
33. `earning_match_candidates`
34. `evidence_manifest_entries`
35. `evidence_reconciliation_runs`
36. `evidence_review_decisions`
37. `export_jobs`
38. `extracted_fields`
39. `field_mapping_registry`
40. `form_definitions`
41. `form_field_definitions`
42. `income_ledger_months`
43. `loan_applications`
44. `ocr_field_corrections`
45. `payroll_evidence`
46. `permissions`
47. `pipeline_runs`
48. `processing_results`
49. `role_permissions`
50. `service_assertion_nonces`
51. `source_inventory`
52. `staff_user_roles`
53. `staff_users`
54. `transaction_duplicate_candidates`
55. `transactions`
56. `workflow_inbox_events`
57. `workflow_outbox_events`

Bảng thứ 58: `flyway_schema_history` (Flyway tự quản lý).

12 view tương thích (không có bản lưu riêng):
- `applicant_submissions`
- `audit_events`
- `case_audit_chain`
- `case_scope_consent_attestations`
- `consent_events`
- `customer_declaration_revisions`
- `customer_expense_declarations`
- `customer_household_profiles`
- `customer_liability_declarations`
- `customer_salary_accounts`
- `management_audit_logs`
- `staff_role_assignment_history`
