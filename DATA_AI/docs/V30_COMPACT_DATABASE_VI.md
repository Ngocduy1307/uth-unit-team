# V30 — Tối giản mạnh database DATA–AI, Maker-only

## 1. Phạm vi và kết quả thiết kế

| Mốc | Bảng vật lý nghiệp vụ | Flyway | Tổng |
|---|---:|---:|---:|
| V28 | 66 | 1 | 67 |
| V29 | 57 | 1 | 58 |
| V30 (mục tiêu migration) | 21 | 1 | 22 |

Giảm 36 bảng so với V29 (62,1%), giảm 45 so với V28 (67,2%). V30 xóa danh mục bank và gom 42 bảng vật lý V29 thành 7 bảng typed-domain. Không tạo bản lưu dữ liệu thứ hai. 54 compatibility views (12 của V29 và 42 của V30) vẫn hỗ trợ tên truy vấn/ORM cũ. Chúng xuất hiện ở PostgreSQL **Views**, không phải **Tables**. Bảng storage thực sự chỉ có 22 (gồm Flyway). Đây là thiết kế hợp nhất vật lý, không phải xóa toàn bộ khái niệm nghiệp vụ hoặc chuyển hết sang một cột JSON.

## 2. Danh sách 22 bảng vật lý đích

| # | Bảng | Dùng để làm gì |
|---:|---|---|
| 1 | cases | Hồ sơ chính, trạng thái hiện hành, người vay, mã hồ sơ |
| 2 | customer_records | Thông tin khách hàng, địa chỉ, công việc/thu nhập khai báo |
| 3 | customer_declarations | Thông tin hộ gia đình, chi tiêu, nợ, tài khoản nhận lương khai báo |
| 4 | case_history | Phiên bản hồ sơ và khách hàng, lần nộp/điều chỉnh; audit nghiệp vụ; lịch sử bản khai cũ chỉ đọc |
| 5 | customer_consents | Đồng ý, từ chối, thu hồi; chứng cứ đồng ý/phạm vi |
| 6 | staff_users | Nhân viên Maker, Checker, System Admin |
| 7 | access_roles | Danh mục đúng 3 role con người |
| 8 | staff_user_roles | Gán role duy nhất cho mỗi tài khoản |
| 9 | role_permissions | Liên kết quyền với role |
| 10 | case_audit_entries | Audit quản trị, lịch sử quyền, chuỗi audit hồ sơ bất biến |
| 11 | documents | Metadata tài liệu, bản gốc lưu theo cấu hình storage, kiểm tra hash |
| 12 | extracted_fields | Các trường OCR, tọa độ, độ tin cậy |
| 13 | transactions | Giao dịch từ sao kê (dữ liệu lớn, cần index riêng) |
| 14 | processing_records | Kết quả OCR, pipeline, lỗi chất lượng, sửa OCR, an toàn tài liệu, thay tài liệu, export |
| 15 | evidence_records | Lương, ledger thu nhập, đối chiếu và kiểm duyệt chứng cứ |
| 16 | governance_records | Phiên bản phân tích, freeze, sự kiện Maker–Checker và override |
| 17 | workflow_records | Đơn vay, Camunda binding, inbox/outbox, yêu cầu bổ sung, nộp lại, mở lại, gate, export package |
| 18 | ai_handoff_records | Đầu vào AI/Business Engine, phiên bản khai báo, quyết định review, bundle, lịch trả nợ và receipt |
| 19 | configuration_records | Biểu mẫu, danh mục trường, nguồn dữ liệu, mapping, danh mục permission |
| 20 | service_assertion_nonces | Chống replay chữ ký liên service |
| 21 | api_idempotency_records | Chống ghi trùng khi HTTP retry |
| 22 | flyway_schema_history | Lịch sử migration do Flyway quản lý |

Không gộp nonce với audit, hoặc khóa quyền với dữ liệu OCR. Những loại này có vòng đời, tải ghi và yêu cầu bảo mật khác nhau. Không gộp giao dịch và extracted fields vào hồ sơ do số lượng bản ghi lớn. Không tạo bảng riêng cho version nữa vì case_history đã lưu.

## 3. Ánh xạ 42 bảng cũ thành 7 bảng mới

- **customer_records (3):** customer_profiles, customer_addresses, customer_employments.
- **configuration_records (5):** form_definitions, form_field_definitions, source_inventory, field_mapping_registry, permissions.
- **processing_records (7):** processing_results, pipeline_runs, data_quality_issues, ocr_field_corrections, document_security_events, document_replacements, export_jobs.
- **evidence_records (7):** payroll_evidence, income_ledger_months, earning_match_candidates, evidence_manifest_entries, transaction_duplicate_candidates, evidence_reconciliation_runs, evidence_review_decisions.
- **governance_records (5):** case_analysis_versions, case_governance_events, case_override_requests, case_override_events, case_override_application_receipts.
- **workflow_records (9):** loan_applications, case_workflow_bindings, workflow_outbox_events, workflow_inbox_events, case_evidence_requests, case_resubmissions, case_workflow_reopens, case_workflow_release_gates, case_workflow_export_packages.
- **ai_handoff_records (6):** case_input_declaration_revisions, case_input_declaration_evidence_links, case_input_review_decisions, case_financial_input_bundles, case_proposed_schedule_references, case_business_engine_receipts.

Các nhóm V29: case_history, case_audit_entries, customer_consents, customer_declarations tiếp tục giữ. Bản ghi có record_type và cột PostgreSQL đúng kiểu, không lưu trùng. Migration dựng lại chỉ mục, CHECK theo loại, khóa ngoại có discriminator, guard và trigger tương thích. Mọi dữ liệu nguồn được đối chiếu count và EXCEPT ALL trước khi DROP; gặp UUID trùng liên loại hoặc cấu trúc tùy chỉnh không hỗ trợ thì dừng/rollback, không tự ý đổi ID. Không dùng DROP CASCADE để xóa phụ thuộc.

## 4. Không còn quản lý ngân hàng

- Xóa vật lý bank_organizations; bank_branches đã xóa ở V29. Không còn API /api/v1/admin/banks.
- Xóa bank_organization_id trên cases và bank_id UUID trên customer_profiles, staff_users. Các liên kết lịch sử của danh mục ngân hàng được ghi vào audit trước khi xóa. BANK không còn trong access_roles hoặc bảng gán quyền.
- Chỉ có MAKER (tạo/cập nhật hồ sơ và thao tác Maker), CHECKER (kiểm tra/duyệt theo workflow), SYSTEM_ADMIN (quản trị). Tài khoản vốn chỉ có BANK bị thu hồi role, **không tự nâng thành Maker/Checker/Admin**; admin cần gán role hợp lệ nếu cần sử dụng tiếp.
- Backend vẫn xác thực, ký các header actor/role. Đối với hồ sơ mới X-Bank-Id dùng chuỗi kỹ thuật **UNIT** (không chọn ngân hàng); trường bank_id ở CaseCreate/LoanApplicationCreate là legacy tùy chọn, mặc định UNIT. Giá trị lịch sử và chữ ký/hashes không sửa; service liên quan dùng đúng scope legacy nếu truy cập hồ sơ cũ. Các trường bank_name trong nội dung sao kê/tài khoản hưởng lương là dữ liệu chứng từ, không phải quản lý ngân hàng.
- Đây là hệ thống một đơn vị: Maker, Checker, System Admin được xem hồ sơ trong workspace chung. Không triển khai dưới mô hình nhiều tenant độc lập. Các service claims chuyên biệt (scanner/workflow/business engine và một số tên authority cũ) không phải account roles và vẫn dùng đúng hợp đồng signed integration; không đưa chúng vào access_roles.

## 5. Hồ sơ, version, đồng ý

Maker ghi nhận đồng ý thật của khách hàng trước khi tạo đơn vay; không giả mạo đồng ý mặc định. case_history lưu trạng thái/phiên bản trước và sau, gồm dữ liệu ban đầu tại V29 nếu lúc đó đã tồn tại. Nếu lịch sử trước V29 chưa được ghi thì không thể tái tạo. V30 tiếp tục clone trigger lịch sử theo logical record type, loại bỏ cột kỹ thuật mới khỏi snapshots gốc. customer_consents vẫn giữ bằng chứng để tra cứu; audit quản trị và phân quyền lưu chung case_audit_entries.

## 6. Cách kiểm tra và triển khai an toàn

**Bản source này chưa được thực thi migration trên PostgreSQL thật trong môi trường làm việc.** 426 kiểm thử Python đã pass; đó không thay thế kiểm tra Flyway và PostgreSQL. Không chạy ngay trên database chính. V30 cần PostgreSQL 15+. Trên PostgreSQL 18+ có thay đổi catalogue NOT NULL; V29 cũ chưa xét contype n. Bản zip giữ nguyên byte V1-V29; nếu V29 chưa áp dụng, script prepare_pending_v29_pg18 có thể điều chỉnh đúng một kiểm tra để tương thích trên clone. Không sửa file V29 đã được áp dụng; phải duy trì đúng checksum Flyway (kể cả nếu trước đây đã chạy bản V29 được sửa riêng).

1. Dừng Backend, DATA-AI, Camunda và các worker đang ghi.
2. Dùng pgAdmin 4/pg_dump tạo backup custom của DB V28 hoặc V29 và backup thư mục storage cùng .env/key cũ. **Không tạo key mới thay key đã dùng mã hóa.** Tạo DB clone tên data_unit_v30_test, restore backup.
3. Giải nén source vào thư mục mới. Copy cấu hình riêng hiện tại (.env) và lưu bằng chứng/đường dẫn storage cho clone; sửa DATABASE_URL đến clone, APP_ENV=test/development, REQUIRED_FLYWAY_VERSION=30. Không copy ngược .env mẫu lên .env cũ.
4. Trong PowerShell, từ thư mục DATA_AI, kích hoạt .venv, cài dependencies phù hợp:

```powershell
python -m scripts.prepare_local_demo --show-db
python -m scripts.prepare_local_demo --confirm-local-db data_unit_v30_test --flyway "C:\Tools\Flyway\flyway-13.15.0\flyway.cmd"
```

Script backup trước, giữ key, migrate V27 tới V28 nếu cần, mã hóa/validate tên nếu chưa làm, tương thích pending V29 trên PG18+ khi đang ở clone, migrate đến V30 và Flyway validate. Đường dẫn Flyway phải đúng với máy. Nếu V29 đã áp dụng phiên bản có checksum khác, dùng file V29 đúng với bản đang áp dụng, đừng repair để bỏ qua mismatch.

5. Nếu quản lý Flyway thủ công, chạy encrypt_customer_names đúng thứ tự sau V28 và trước V29/V30. Trên PostgreSQL 18+, với V29 chưa áp dụng, có thể dùng `python -m scripts.prepare_pending_v29_pg18 --confirm-test-db data_unit_v30_test` trước khi migrate. Giữ đúng file đã test khi migrate DB chính. Không sửa migration đã chạy. Không Flyway clean, không drop schema, không xóa dữ liệu.
6. Kiểm tra schema và thử ghi (rollback tất cả fixture):

```powershell
python -m scripts.verify_v30_database
python -m scripts.verify_v30_database --write-smoke --confirm-test-db data_unit_v30_test
python -m pytest -q
```

Verifier phải trả 22 bảng vật lý, 21 business, 54 compatibility views, 3 roles. Kiểm tra số lượng từng view và bản ghi trước/sau migration; kiểm tra hồ sơ demo, OCR chạy lại, Maker/Checker, customer history, consent, Excel export, freeze/override, workflow outbox, AI handoff. Readiness /ready cần báo Flyway 30.

7. Kiểm tra Backend đang dùng chung database: SELECT/INSERT/UPDATE/DELETE view tương thích với API hiện có, nhưng không đảm bảo câu lệnh PostgreSQL ON CONFLICT trên compatibility views, CREATE FK trực tiếp tới view, các bảng bên ngoài schema hoặc các query phụ thuộc constraint/index cũ. Việc tích hợp và đo latency, lock/EXPLAIN ANALYZE trên data thật thuộc bước nghiệm thu. Nếu bất kỳ test lỗi, dừng; clone có thể bỏ và phục hồi lại từ backup. Chỉ sau khi clone pass, mới dùng cùng migration file đã xác thực và nâng DB chính.

## 7. Bằng chứng code

- db/migration/V30__compact_single_tenant_domains.sql: migration transactional, copy/verify, giữ khóa ngoại theo loại, trigger, 22 bảng.
- app/models.py: ORM logical projections; V30_COMPATIBILITY_VIEWS.
- app/main.py, app/schemas.py, app/security.py: Maker-only, ba role, bỏ bank CRUD/scoped bank UUID; giữ signed integration.
- app/governance.py: snapshot schema V10.0.0.4, không ghi bank organization mới.
- app/export_service.py: export staff single-workspace.
- contracts/data-ai-openapi.json: OpenAPI đã regenerate.
- scripts/verify_v30_database.py: kiểm tra thực PostgreSQL; smoke trên clone và rollback.
- scripts/prepare_local_demo.py, scripts/encrypt_customer_names.py, scripts/seed_local_demo.py: workflow nâng version/seed demo.
- tests/test_v30_compact_schema.py: manifest, role, contract, guard (static/unit).
- db/preflight/V29_before_lean_schema.sql: kiểm tra V29 lịch sử.

Giới hạn: alias/view cũ sẽ vẫn tồn tại; giảm bảng vật lý không đồng nghĩa tự động tăng hiệu năng. Các nhóm rộng có nhiều index/khóa ngoại điều kiện. Chưa có kết quả benchmark, DB migration thực tế hoặc test tích hợp Backend ngoài source. Không coi zip này là production-ready trước bước 6 và 7.
