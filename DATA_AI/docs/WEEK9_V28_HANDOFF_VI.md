# DATA–AI V28 — bàn giao tuần 9 (25/12/2026)
Phạm Anh Tuấn — DATA & AI. Nguồn: source V27 hiện tại, biên bản 22/12, Workflow(2), RFP UNIT, Jira KAN-469/468/467/466/437, tin nhắn liên kết ID + mã hóa tên.

## 1. Trạng thái và ranh giới
Bản V28 là **bản tích hợp để test**; không phải G2/G3/G4 đã nghiệm thu. Không thay đổi migration V1–V27, không tách cơ sở dữ liệu; dùng PostgreSQL chung DATA-AI và BE, Flyway quản lý một schema migration. BE/SSO xác thực customer/staff, Financial Engine tính I/E/D, P, residual, DSR, stress/policy. DATA-AI nhận dữ liệu, OCR, chuẩn hóa, đề xuất ghép, provenance, review và giải thích có căn cứ. Không phê duyệt/đánh giá tín dụng tự động; AI dự báo fraud/default là option RFP ngoài scope.

### Đã bổ sung
- V28: kiểm soát liên kết customer UUID / case UUID / bank UUID đồng nhất; `GET /api/v1/cases` có danh sách phân trang theo bank, `GET /api/v1/cases/{id}` trả customer_id. Existing FK `loan_applications(case_id,customer_id)` tiếp tục bảo vệ loan.
- Fernet field encryption cho `customer_profiles.full_name`, `customer_salary_accounts.account_holder_name`, top-level `applicant_submissions.form_data.full_name` mới. Keyring secret manager, không hardcode, không tự sinh key cho mỗi lần chạy; đọc ORM được giải mã sau authorization. Tên không được dùng làm ID hoặc tìm bằng SQL plaintext. BE ghi qua API, nếu ghi trực tiếp phải dùng cùng envelope `enc:v1:<Fernet token>`. PostgreSQL CHECK chỉ kiểm tra prefix; khóa thực tế quyết định decrypt. Dữ liệu OCR, tên trong chứng từ, payload khai báo JSON khác, snapshot/audit lịch sử vẫn giữ nội dung bằng chứng (cần DB/volume encryption và ACL); không tuyên bố mã hóa cấp trường tất cả PII. Dừng traffic trước backfill; không ghi đè snapshot đã hash hay bypass frozen guard. Tên trong lịch sử trước V28 và backup cũ phải được bảo vệ theo chính sách ngân hàng.
- `document_replacements` append-only + endpoint replace, nguyên bản giữ SHA/filename, không delete/overwrite metadata; bản cũ SUPERSEDED, loại khỏi đánh giá active/ledger, cập nhật nguồn mới và review lại. File bytes vẫn cần protected immutable/versioned storage, checksum chỉ phát hiện thay đổi. Yêu cầu new doc CLEAN+process, Maker riêng, same-case; freeze/reopen vẫn áp dụng. Kiểm thử chuỗi replacement và export lịch sử với BE/Tester.
- KAN-467: correction lấy giá trị effective trước lần sửa kế tiếp, vẫn giữ OCR raw ban đầu, reason/actor/time/hash, training_eligible FALSE; reset Maker review và match candidate. Không lấy kỳ lương/gross làm ngày nhận/net mặc định. KAN-466: chống confirm một giao dịch/phiếu/kỳ lương nhiều lần trong case; ledger thiếu giữ NULL, không impute. Tiền ngoại tệ không tự quy đổi thành VND.
- M AI 03: receipt COMPLETED mới yêu cầu `calculation_output` theo ENGINE_OUTPUT_V1, hash chính xác canonical JSON, 6 tháng bridge, 3 scenario, đúng số kỳ hạn, giữ payment schedule giữa stress, evidence document UUID cùng bundle, unknown giữ null. Endpoint explanation chỉ render template từ dữ liệu có thật, không tính lại. Export có snapshot full output + explanation; legacy hash-only receipt cần Financial Engine gửi lại bản mới, không giả số liệu. Contract `contracts/financial-engine-output-v1.schema.json`.
- M AI 04: BPMN/DMN candidate + job mapping trong camunda/. Chưa có BE/Camunda runtime/SSO/worker license và các API external được triển khai thật nên chưa thể claim CAT 01–06. Existing inbox/outbox case gates làm integration boundary.
- Giảm log nhạy cảm: SQLAlchemy hide_parameters, validation response bỏ input, customer audit changed field names, document audit hash; Camunda only routing metadata, no raw values. Cần test log thực tế BE, FE, reverse proxy, Camunda Operate; không bật SQL echo/HTTP request-body logging.

## 2. Quy tắc tuần 9 và Jira
| Yêu cầu | File chính | Kiểm chứng còn phải làm |
|---|---|---|
| 20 trường + raw/normalized/confidence/anchor | app/document_intelligence.py, models.ExtractedField, /fields, OCR catalog | PO/bank chốt danh sách/layout; 400 labels độc lập |
| 7 nhóm tiền vào | app/classifier.py, app/normalizer.py, app/service.py | mẫu 2 schema CSV ngân hàng, các trường hợp ambiguous |
| Missing month / pay date khác earning period | app/ledger.py, app/data_handoff.py, V24/V26/V28 | Rerun, missing tháng, 13th-month, cross-month payment |
| File integrity + version | app/service.py, app/main.py, V28, integrity audit | scanner, storage WORM, concurrent replacement |
| KAN-469 warning confidence thấp | V27 + app/service.py, /shadow-quality | scanner và real faint scan, đo false positive |
| KAN-468 lỗi theo format | /shadow-quality, classify_source_format, fixture scan/blur/mixed/CSV | layout mới, 2 schema thật, blind labels |
| KAN-467 correction burden | corrections GET/POST, audit, /shadow-quality | FE reason/history, repeated edits/concurrency |
| KAN-466 20 fields + payroll link | evaluate_shadow_ocr.py, ledger, readiness, no double-confirm | 400 hồ sơ được gán nhãn trước khi chạy |
| KAN-437 monitor OCR | pipeline_runs, processing_results, quality issues, shadow endpoint | staging monitoring/alert và triage |
| 400 thực tế độc lập | templates/shadow_gold_labels_template.csv + evaluate_shadow_ocr.py + shadow_case_gap_labels_template.csv | Không có bộ thực tế được phép sử dụng. Tester/PO thu 200 đủ + 200 unresolved/out-of-scope, freeze chính sách, double-label, adjudicate, disjoint tuning. |
| 50 throughput | 50 fixture đầu x 10 PDF pages & 300 CSV rows, run_week9_batch.py, evaluate_shadow_throughput.py | ClamAV, worker/DB staging thực; ≥48/50 trong 5 phút, 50/50 trong 60 phút |
| Backup | scripts/backup_postgres.sh, restore_postgres.sh, backup_week9_bundle.sh, docs/WEEK9_BACKUP_RESTORE.md | KMS, TLS, offsite, RPO/RTO, coordinated Camunda restore |

### Quy tắc 20 trường + 2 anchors (provisional, PO signoff)
1. account_holder_name — PERSON_NAME
2. account_number — ACCOUNT_IDENTIFIER
3. bank_name — ORGANIZATION
4. statement_period — PERIOD_TEXT
5. statement_start_date — DATE
6. statement_end_date — DATE
7. opening_balance — MONEY
8. closing_balance — MONEY
9. gross_salary — MONEY
10. net_salary — MONEY
11. payment_date — DATE
12. employer_name — ORGANIZATION
13. employee_name — PERSON_NAME
14. employee_id — IDENTIFIER
15. tax_code — TAX_IDENTIFIER
16. identity_number_masked — IDENTITY_IDENTIFIER
17. document_date — DATE
18. currency — CURRENCY
19. phone_number — PHONE
20. branch_name — ORGANIZATION

Hai anchor bổ sung: pay_period_start và pay_period_end. Giữ riêng payment_date, giữ Unicode và leading zero; amount Decimal(24,6) ở DB. Confidence là tín hiệu heuristic/chưa calibrated, không phải accuracy.

| 7 loại credit | Ý nghĩa |
|---|---|
| salary_candidate | Lương định kỳ nghi vấn; chưa tính eligible |
| variable_pay | Thưởng/phụ cấp/lương 13; policy owner xác định |
| reimbursement | Hoàn ứng/chi phí công tác |
| transfer | Tự chuyển tiền/chuyển khoản |
| borrowing | Tiền vay/giải ngân |
| reversal | Hoàn tiền/hoàn phí |
| unknown | Không rõ nguồn, Maker xem |
Mọi loại chỉ là suggestion; không tự coi eligible. Debit là not_credit ngoài 7 nhóm.

## 3. Cài đặt và nạp dữ liệu cho nhóm (Windows PowerShell)
Giữ .env cũ của bạn, KHÔNG gửi key/DB password qua chat/Git. Source phát hành loại bỏ .env, venv, storage của source gốc để tránh phát tán secrets/PII, không xóa bản gốc upload. Sao lưu DB và chứng từ gốc trước khi thay source. Restore vào DB staging để test trước. Dùng cùng DATABASE_URL từ một máy PostgreSQL trung tâm, không chạy Docker Postgres độc lập trên máy của từng thành viên.
1. `python -m pip install -r requirements-dev.txt`
2. Chạy V28 preflight `db/preflight/V28_customer_privacy_and_bank_links.sql` trên restored copy. Xử lý dòng legacy lệch scope bằng BE-approved mapping; tuyệt đối không tự sửa frozen records.
3. Tạo key đúng một lần: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. Lưu an toàn vào secret manager / .env bảo mật: CUSTOMER_NAME_KEYS=<key>; REQUIRED_FLYWAY_VERSION=28. Các API replica dùng cùng keyring, key mới đặt đầu, giữ key cũ cho decrypt. Không đổi key rồi xóa key cũ tùy tiện.
4. Dùng Flyway config hiện tại trỏ **đúng shared DB/schema**: `flyway validate`, `flyway migrate`. Nếu dùng compose local staging đã cấu hình đúng: `docker compose run --rm flyway`. Không dùng repair để bỏ qua migration checksum.
5. `python -m scripts.encrypt_customer_names` (trước khi bật API). Script sẽ báo lỗi thay vì bỏ qua frozen/inconsistent history; BE/DBA cần kế hoạch được phê duyệt nếu phát hiện trường hợp đó. Tên trong snapshot lịch sử đã hash không bị rewrite.
6. `python -m uvicorn app.main:app --host 127.0.0.1 --port 8001`; GET /ready phải migration 28, scanner configured (prod bắt buộc). Dev only: NOT_CONFIGURED không nghĩa là OCR được phép chạy. Tesseract vie+eng, ClamAV và bảo vệ storage phải được cài.

### 100 hồ sơ test: nạp trên một DB test chung một lần
- Chỉ dùng DB tên kết thúc _test, _staging hoặc _demo; APP_ENV=development/test/testing, không production.
- `python -m scripts.seed_week9 --confirm-test-db --bank-code DEMO-WEEK9`
- `python -m scripts.verify_week9_database --bank-code DEMO-WEEK9`
- `python -m scripts.storage_integrity_audit`
- Nếu chỉ cần file báo cáo giả để test upload từ FE: `python -m scripts.seed_week9 --generate-only sample_data/week9_fixtures` (500 tài liệu, fixture_truth.json). Không phải 400 gold thật. 100 case có customer, loan, địa chỉ, employment, household, expense, liability, salary account, 5 bản khai, 5 file chứng từ. 50 case đầu không xung đột, 50 case sau có lệch số và một số scan/blur/mixed. Mỗi bộ 6 trang lương + 2 trang sao kê tổng hợp + 1 budget + 1 liabilities + 300 dòng CSV; 30.000 dòng nằm trong CSV, chưa tự sinh normalized transactions hay fake OCR. Không giả consent, bank verification, repayment schedule hay quyết định Maker/Checker. 
- Backend/SSO map nhân sự tester vào bank scope DEMO-WEEK9 (chính role MAKER, CHECKER, BANK_STAFF ...). GET /api/v1/cases?limit=100 trả 100 case. Customer vẫn chỉ được xem hồ sơ riêng qua BE; ngân hàng khác không xem được. Các máy truy cập chung BE/API service và shared protected STORAGE_DIR; không share password trực tiếp tới FE. Đặt BE/API trên máy server được phép, truy cập riêng qua LAN/VPN/TLS. Port compose localhost là chủ ý không public DB.
- Chạy thật 50 hồ sơ: cấu hình scanner, OCR, consent/scope attestations hợp lệ cho test nếu required; `python -m scripts.run_week9_batch --confirm-test-db --output batch50.csv`; `python -m scripts.evaluate_shadow_throughput batch50.csv`. Có --count 100 để chạy toàn bộ, không dùng 100-row output cho gate 50.
- Gold labels: `python -m scripts.evaluate_shadow_ocr labels.csv --output metrics.json`; `python -m scripts.evaluate_shadow_case_gaps case_labels.csv --output gaps.json`. RFP aggregate F1>=.90, field accuracy>=.95 at coverage>=.80, match precision>=.98 at recall>=.80; bổ sung per-case view tuần 9. Material gap recall>=.95, false machine-ready=0. Không dùng labels sinh từ OCR output làm truth.

## 4. Handoff giao cho các bên
- DATA: migration/preflight, backup, FK/PII, seed, schema, chất lượng nguồn, update layout khi có mẫu được duyệt.
- AI: catalog, OCR, confidence, 7 categories, evidence match, metrics, explanation. Không huấn luyện từ Maker corrections.
- BE: giữ user auth/RBAC, áp dụng contract mới engine output, signed service assertions, scope/consent, canonical hash, shared bank mapping, real schedule, Camunda workers/inbox/outbox. Đảm bảo không log PII.
- FE: danh sách case, upload, anchors raw/normalized/confidence, Maker correction old/new/reason, review history, replacement, explanation/unknown, export.
- Tester: chạy regression + integration cả PostgreSQL/Flyway, test duplicate upload/rerun, cross tenant, Maker≠Checker, same salary link, frozen guard, finance schedule hash, scanner and storage, backup/recovery, 400 adjudicated corpus, batch50; Camunda CAT 01–06, G3/G4 do chủ sở hữu duyệt.
- Nếu legacy hash-only receipt: reopen/version mới được quản trị, engine trả exact output; không dùng số demo để phê duyệt.

## 5. Kết quả test tác vụ này (cô lập)
- Python regression cuối: 365 passed; xem test evidence trong TEST_EVIDENCE_V28.txt.
- PostgreSQL 16.2: trực tiếp chạy SQL V1 đến V28 trên DB sạch (không phải Flyway CLI); seed 100, repeat 0/100 new, 500 docs, 500 declarations, 100 profile names và 100 submission names ciphertext, ORM giải mã được; query cùng ngân hàng 100, khác ngân hàng 0; UPDATE filename gốc bị DB từ chối; 500 hash kiểm tra PASS.
- pg_dump custom/pg_restore phục hồi DB recovery 100/500/500, 500 hash PASS trên cùng volume thử nghiệm. Đây là logic restore test, chưa phải TLS/KMS/Hạ tầng thật hoặc RPO/RTO chính thức.
- Native PDF smoke: 50 hồ sơ × 6 giá trị net lương, 300/300 attempted, 300/300 exact with anchors; không phải accuracy 20 fields trên 400 mẫu độc lập. Smoke scan Tesseract eng-only 3 trang sample; kết quả thấp confidence có biến thiên, chưa test vie+eng thực tế hay full runtime.
- Không kết nối DB thật của Tuấn/nhóm; không tự đổi Jira; không có ClamAV/Camunda/Financial Engine chạy cùng BE/FE. Không tuyên bố đạt 90%/95%/98% nghiệm thu thực tế.
