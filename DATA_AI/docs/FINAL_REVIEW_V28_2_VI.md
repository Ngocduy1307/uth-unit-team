# Rà soát cuối DATA–AI — V28.2 (25/12/2026)

**Phạm Anh Tuấn — Data & AI Engineer**  
**Schema PostgreSQL: Flyway V28 (không phát sinh V29) | API: /api/v1**  
Phạm vi: source DATA_AI(2).zip của Tuấn, nội dung họp tuần 9, RFP, workflow và 5 issue AI trong ảnh Jira. V28.2 là bản phát hành code, không phải số migration. Đây là bản sẵn sàng bàn giao **kiểm thử tích hợp**, chưa phải hệ thống production đã nghiệm thu.

## 1. Đánh giá kiến trúc và công nghệ

| Mảng | Công nghệ/chức năng thực có | Vị trí kiểm chứng |
|---|---|---|
| CSDL | PostgreSQL duy nhất, schema data_ai, khóa chính UUID, FK cùng case/customer/bank, constraint và index; NUMERIC(24,6) cho VND | db/migration/V1–V28, app/models.py |
| Migration | Flyway, 28 migration liên tiếp, không sửa lịch sử/checksum | db/migration/ |
| Data API | Python, FastAPI, Pydantic, Uvicorn, SQLAlchemy 2, psycopg 3, OpenAPI | app/main.py, app/schemas.py, app/database.py, contracts/ |
| Quản lý dữ liệu | Customer profile, hồ sơ vay, khai báo, chứng từ, OCR, transactions, payroll, ledger, review/version, audit, outbox/inbox, retention; FK customer UUID/case UUID/bank | app/models.py, app/data_handoff.py, app/repository.py |
| Bảo mật | RBAC, internal service token, signed actor/bank assertions, replay protection, idempotency, Maker/Checker, freeze, integrity SHA-256, Fernet cho tên khách/tên chủ tài khoản, fail-closed scanner | app/security.py, app/pii.py, app/governance.py, app/service.py, app/malware_scanner.py |
| OCR | PyMuPDF cho PDF có text layer, Pillow tiền xử lý ảnh và Tesseract OCR cho scan/ảnh; CSV adapter riêng | app/ocr.py, app/service.py |
| AI/rules | Phân loại chứng từ heuristic có abstain, 20 field candidates + 2 anchor kỳ lương, trích xuất raw/normalized/confidence/page/bbox/line, 7 nhóm credit, ghép payroll–bank, quality alerts | app/document_intelligence.py, app/classifier.py, app/ledger.py |
| AI giám sát | Shadow quality theo định dạng, field/low-confidence, Maker correction history, correction burden; evaluator với independent truth | app/main.py, scripts/evaluate_shadow_ocr.py, templates/ |
| AI giải thích | Giải thích xác định (deterministic), dựa trên output Financial Engine đã bind hash, scenario và evidence IDs; không dùng LLM và không tự tính/chấm/duyệt vay | app/ai_explanation.py |
| Workflow | Mô hình BPMN/DMN Camunda và hợp đồng inbox/outbox; BE/FE examples Spring Boot, TypeScript | camunda/, app/workflow_integration.py, examples/, contracts/ |
| Export & recovery | openpyxl Excel, ZIP kèm source evidence/hash; pg_dump/pg_restore và bundle DB + evidence | app/export_service.py, docs/WEEK9_BACKUP_RESTORE.md, scripts/backup_week9_bundle.sh |

**Nhận xét:** mô hình công nghệ phù hợp scope Data–AI. Không thêm Neon, database thứ hai, vector DB, framework ML/LLM hoặc model dự báo không cần thiết. Financial Engine/BE chịu trách nhiệm I/E/D/P, DSR, stress, policy, approval. FE chỉ gọi BE; BE gọi internal DATA–AI bằng thông tin actor do BE xác thực. Không thể coi 66 bảng vật lý là 66 chức năng riêng: có bảng lịch sử, RBAC, audit, tích hợp và chứng từ. Trên PostgreSQL 16.2 cô lập chạy trực tiếp 28 SQL migration, count schema data_ai = 66 bảng nghiệp vụ/kỹ thuật; Flyway thực tế thêm bảng lịch sử (dự kiến 67 nếu không có bảng khác). Không tự ý drop bảng ở kỳ tổng kết.

## 2. Những vấn đề phát hiện và đã sửa

| Vấn đề | Thay đổi V28.2 | File |
|---|---|---|
| Chuỗi tiền malformed có thể được ghép thành một số sai | Kiểm tra nhóm hàng nghìn, decimal, ký hiệu tiền tệ chỉ ở rìa, từ chối format nhập nhằng/foreign currency/overflow; không chuyển float, không âm hóa hai lần | app/normalizer.py |
| Tên file và keyword có dấu/không dấu có thể làm điểm phân loại cao giả tạo hoặc bỏ sót chứng từ tiếng Việt | Fold Unicode cho matching keyword, không sửa raw text; tính mỗi tín hiệu duy nhất, word boundaries; tên file không tự đủ chứng minh loại tài liệu. Giữ abstain nếu tín hiệu yếu/mơ hồ. | app/document_intelligence.py |
| Chuyển tiền lương có thể bị hiểu thành chuyển khoản thông thường | Ưu tiên reversal/borrowing/transfer nội bộ/reimbursement/variable pay trước salary; generic transfer sau salary; từ khóa theo biên từ | app/classifier.py |
| Ghép payroll với mọi credit cùng số tiền/ngày có thể nhận nhầm giải ngân/chuyển khoản hoặc giao dịch trùng | Chỉ gợi ý credit lương dương, không DUPLICATE/MAKER_REJECTED/UNABLE_TO_VERIFY, tài liệu không SUPERSEDED/deleted; old matches vẫn giữ lịch sử, readiness/Maker confirm không chấp nhận liên kết không hợp lệ; chống thay duplicate status qua input review thông thường. Ledger loại các nguồn đó và cập nhật hash snapshot sau review. | app/ledger.py, app/data_handoff.py, app/main.py |
| Endpoint danh sách trả raw ORM metadata có thể lộ storage path; Decimal có thể bị JSON encode thành float | Allowlist + kiểu StaffDocumentOut/StaffTransactionOut; tiền là decimal string/null; OpenAPI regenerate. Legacy transactions vẫn là array; dùng endpoint phân trang transaction-details nếu dữ liệu lớn. | app/main.py, app/schemas.py, contracts/data-ai-openapi.json |
| OCR evaluator có thể tính cặp rỗng là “đúng” và làm tròn trước khi so target | Attempt không đọc được/không có gold value không được tính đúng, ratio so bằng giá trị chưa làm tròn, item_id chống đếm trùng, gate per-case và numeric targets; báo cáo không tự đánh dấu nghiệm thu | scripts/evaluate_shadow_ocr.py, templates/shadow_gold_labels_template.csv |
| Receipt Financial Engine có thể nhận chi phí, nợ, payment âm hoặc lịch tháng đứt đoạn | Chặn receipt mới bất hợp lệ, giữ residual có thể âm, không tự tính hoặc thay đổi output lịch sử | app/ai_explanation.py |
| Windows thiếu httpx/python-docx/tzdata, cảnh báo fitz | Dependencies dev đầy đủ; explicit tzdata; PyMuPDF import hiện đại | requirements*.txt, app/ocr.py, scripts/seed_week9.py |
| Rủi ro đưa nhầm dump, backup, secret lên GitHub | Bổ sung gitignore backup; ZIP phát hành chỉ chứa source, không chứa .env thật, .venv, storage, exports, dump, hồ sơ Word | .gitignore, release ZIP |

**Quyết định có chủ đích:** giữ nguyên toàn bộ 28 migration theo byte; không reset database, không sửa snapshot hay tài liệu đã đóng băng, không tự tái xử lý 200 hồ sơ local. Giữ pipeline idempotency version 0.6.0 nhằm không tạo trùng field/token cho chứng từ đã hoàn tất; kết quả mới ghi quality_rule_revision=V28.2. Nếu cần chạy lại chứng từ cũ theo rule mới, test trên bản sao hoặc dùng quy trình replacement/review hợp lệ, không xóa các record lịch sử.

Giới hạn của điều chỉnh matching: phương án bảo thủ có thể bỏ sót giao dịch lương nếu description không rõ (unknown). Source hiện chưa có một UI/luồng đầy đủ để Maker gán lại category của mọi giao dịch; cần PO/BE/FE thống nhất cách override category có lý do và audit hoặc yêu cầu bổ sung bằng chứng. Không bypass để nâng recall hoặc ép eligibility. Heuristic confidence không phải xác suất calibration.

## 3. Đối chiếu nội dung họp tuần 9, workflow và Jira

| Hạng mục | Đã có / kiểm chứng | Phần cần hoàn tất bằng dữ liệu và người phụ trách |
|---|---|---|
| MVP, salary bank transfer, VND, 6–36 tháng | Scope/readiness và data contracts, case/loan liên kết, unverified/out-of-scope bị chặn | Bank/PO xác nhận scope thật và 6 bank layout + CSV mappings |
| 20 field quan trọng | Catalogue 20 core + 2 kỳ lương, raw, normalized, confidence basis, page/bbox/line, version | Gold fields và layout chính thức; coverage/accuracy thật chưa đo |
| Bảy loại incoming credit | Rule suggestions; không auto is_income_eligible | Corpus đa dạng, label và đánh giá false positive/recall |
| Thiếu tháng, pay date khác earning period | Ledger giữ NULL/missing, không suy diễn bình quân; payroll có period riêng; explicit amount precision/VN Unicode/date | Mẫu 13th month, cross-month, nhiều ngân hàng |
| Chứng từ an toàn, idempotency, version | Hash, scan, immutable source, evidence replacement, duplicate review, signed upload; Maker/Checker guard | ClamAV thật, concurrent/replacement end-to-end, BE/FE |
| Financial Engine | Versioned bundle + receipt; hash/evidence scope, output explanation | Engine thực, actual schedule và three scenarios, PO policy, không tự quyết định khoản vay |
| Export & backup | Package lineage, SHA-256, Excel và ZIP; pg_dump + evidence | Staging restore, retention/KMS, RPO/RTO, ngân hàng |
| KAN-437 | Pipeline runs, quality findings, /shadow-quality | Shadow thực; monitor/triage với Tester |
| KAN-466 | 20 field monitoring/payroll match, evaluator; match false-positive regression | 400 trường hợp gán nhãn độc lập; precision/recall và accuracy thật |
| KAN-467 | POST/GET /cases/{case_id}/fields/{field_id}/corrections, append-only old/new/actor/reason/time, burden | Maker thực chỉnh; FE history, đo burden; không train từ corrections |
| KAN-468 | source_format PDF digital/scanned/mixed, ảnh, CSV; quality metrics theo format | Phân loại lỗi trên scan mờ, mẫu bảng lương mới, CSV ngân hàng thật |
| KAN-469 | Low-confidence/abstention warnings, source anchor, threshold | Đo warning đúng/sai trên mẫu thật; calibrate/PO sign-off |

Có thể ghi Jira “implemented / ready for Shadow test”; **không đánh Done cho toàn bộ validation thực tế** chỉ vì code đã có và fixture pass. Workflow có mapping và logic DATA–AI, nhưng Camunda runtime CAT 01–06, BE/FE/SSO, Financial Engine và môi trường dùng chung vẫn là trách nhiệm test tích hợp của các bên. Xem WORKFLOW_API_TRACEABILITY*.md và WEEK9_V28_HANDOFF_VI.md.

### Điều kiện nghiệm thu định lượng còn thiếu

- 400 hồ sơ thật được gán nhãn độc lập (200 full-supported, 200 unresolved/out-of-scope); không dùng 100 hồ sơ mô phỏng hay 100 intake Word để thay thế.
- Document classification macro-F1 ≥ 0,90.
- Field accuracy trên attempted ≥ 95%, coverage trên readable in-scope ≥ 80%; theo cuộc họp còn theo dõi ≥ 80% case đạt mục tiêu.
- Payroll match precision ≥ 98%, recall ≥ 80%; theo cuộc họp theo dõi ≥ 80% case đạt mục tiêu.
- 50 hồ sơ (10 trang, 300 giao dịch/hồ sơ): ít nhất 48/50 xử lý trong 5 phút theo định nghĩa RFP; đánh giá bằng scripts/evaluate_shadow_throughput.py. Benchmark phải có scanner và OCR đã cấu hình đúng; không lấy số thời gian seed.
- Evaluator: thêm item_id ổn định (ví dụ document UUID + page + field hoặc payroll UUID + transaction UUID). Không dùng điểm OCR tự dự đoán làm truth; giữ gold CSV riêng tư, label trước và xác minh độc lập. numeric_targets_gate chỉ là gate số liệu; PO/bank/tester vẫn phải sign-off tập mẫu, layout và kết quả.

## 4. Test đã chạy trong lượt rà soát này

- Baseline source gốc: **366 passed**.
- Source V28.2: **394 passed**, gồm thêm 28 trường hợp regression về tiền, phân loại, scoring, API, gold metrics, receipt. Chạy pytest -q; OpenAPI static artifact đồng bộ.
- PostgreSQL 16.2 cô lập: thực thi V1–V28 trực tiếp bằng psql trên DB sạch, thành công; so byte migration với ZIP gốc: 28/28 không đổi. Không chạy Flyway CLI ở sandbox; Flyway 13.15 và PostgreSQL 19 trên máy Tuấn trước đó đã migrate V28 thành công theo terminal log. Cảnh báo PG19 mới hơn version đã verify của Flyway cần ghi nhận; không tự hạ cấp DB.
- Seed 100 synthetic case + verify: 100 customers, 100 applications, 500 docs (500/500 file hash đúng), 30.000 transactions, 7.700 fields fixture, 600 payroll, 600 ledger, 590 matches, 500 declarations, 100 encrypted names/100 distinct names. 500 NOT_SCANNED, 30.000 chưa được review; readiness không cho bàn giao Business Engine. Đây là tính đúng dữ liệu fixture, không phải số liệu accuracy của OCR.
- Signed HTTP smoke: case summaries/list, detail, legacy document + transaction list, paginated transaction details, precision string, case/customer/application FK, cross-bank 404, customer role 403, no auth 401.
- Signed HTTP intake smoke: create customer -> application -> multipart upload có/không idempotency key, sửa body bị từ chối, SHA-256 đúng, staff detail trả dữ liệu liên kết. Chứng từ mới vẫn NOT_SCANNED, không giả CLEAN.
- PostgreSQL regression thật (rollback): chèn cùng số tiền/ngày credit lương, borrowing, transfer, duplicate, rejected, unverifiable; chỉ salary hợp lệ tạo suggestion; observed ledger không cộng các dòng loại trừ.
- Native PDF extraction/anchor test có trong suite. Sandbox chỉ có Tesseract eng + osd, **chưa có vie**; chưa thực nghiệm full Vietnamese scanned OCR, 400 gold cases hay 50-case scanner latency trong lượt này.
- Dữ liệu Word trên máy Tuấn đã import 100 DRAFT_UNVERIFIED theo log; không import lại Word vào DB test lượt này. Không thể truy cập trực tiếp PostgreSQL Windows của Tuấn.

## 5. Hai bộ dữ liệu của Tuấn

| Dataset | Theo log trên máy Tuấn | Dùng để |
|---|---|---|
| DEMO-LOCAL100 | 100 synthetic case, 100 loan applications, 500 docs, 30.000 transactions, 590 matches, 100 mã hóa tên | Test list/detail/relations, document preview, OCR/AI workflow sau khi scanner thật; không phải gold labels |
| DEMO-WORD100 | 100 draft case/customer/intake; 28 du học, 23 ô tô, 29 chứng minh tài chính, 20 nhà/đất; 76 term ngoài 6–36; 47 có khai vợ/chồng; 0 canonical loan/documents | Test intake/out-of-scope, không được giả tạo hồ sơ vay và chứng từ chưa có |

Kết quả “200 hồ sơ” là hai batch khác nhau, không phải tổng toàn DB (có thể có legacy rows). Staff chỉ thấy case trong bank scope được cấp. GitHub chỉ sync code/migration, **không sync PostgreSQL và file chứng từ**. Muốn mọi tester thấy cùng dữ liệu: triển khai một PostgreSQL chung + DATA–AI/BE dùng cùng protected storage và đúng RBAC/tenant; không gửi password DB/key cho trình duyệt, không bật cổng DB public.

## 6. Triển khai bản cập nhật trên máy Tuấn

1. Dừng API/BE/worker đang ghi. Giữ nguyên thư mục hiện tại, sao lưu thêm database và storage. Có thể dùng lệnh cũ (đã chạy được) trên PowerShell:
   ```powershell
   .\.venv\Scripts\python.exe -m scripts.prepare_local_demo --confirm-local-db data_unit_v27 --pg-dump "D:\PostgreSQL_05\05\bin\pg_dump.exe"
   ```
   Sao lưu evidence/secret key riêng. Không chạy reset, Flyway clean, seed hoặc import lại. Tiếp tục dùng DB tên data_unit_v27 dù schema đã V28.
2. Giải nén ZIP vào thư mục tạm; copy phần source đã rà soát lên project hiện tại (không xóa thư mục cũ, không thay .env, .venv, storage, exports hoặc khóa CUSTOMER_NAME_KEYS). Nếu có commit mới ngoài ZIP này, merge/diff thay vì copy đè. Không chạy lại apply_word_intake_patch vì bản source đã tích hợp Word intake.
3. Tại root DATA_AI:
   ```powershell
   .\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
   .\.venv\Scripts\python.exe -m scripts.prepare_local_demo --show-db
   .\.venv\Scripts\python.exe -m pytest -q
   .\.venv\Scripts\python.exe -m scripts.verify_local_demo --confirm-local-db data_unit_v27
   .\.venv\Scripts\python.exe -m scripts.smoke_local_demo_api --confirm-local-db data_unit_v27
   ```
   Mong đợi Flyway V28, 394 tests (môi trường tương thích), 100 Local100. Smoke API chạy app in-process với credentials tạm; không phải BE/FE thật.
4. Start API bằng Python trong venv theo README; đối chiếu /ready, /docs, contract OpenAPI, case-summaries/detail/transaction-details. Test FE thông qua BE. Nếu client legacy dùng amount_vnd là number, sửa sang string/null; không dùng Number cho phép tính tài chính. Không rely vào trường path nội bộ cũ.

## 7. Backup, GitHub và bảo mật

- PostgreSQL logical backup: pg_dump -Fc + pg_restore, cùng version client tương thích server 19; không dump password/keys vào Git. Bảo vệ backup chứa PII, không public.
- Backup database **và storage/evidence** tại cùng thời điểm nhất quán (pause writes, kiểm tra checksum). Giữ key encryption version đúng trong vault/manager riêng; restore database mà thiếu key/ảnh gốc sẽ không tái tạo evidence hoàn chỉnh.
- Môi trường production: pgBackRest hoặc giải pháp physical base backup + WAL archive/PITR; yêu cầu hạ tầng thử restore staging và đo RPO ≤24 giờ/RTO ≤8 giờ theo RFP; hiện chưa nghiệm thu. Có docs/WEEK9_BACKUP_RESTORE.md.
- Mã hóa tên cấp trường không đồng nghĩa tất cả PII được mã hóa. OCR raw text, lịch sử JSON, tài liệu gốc, audit evidence vẫn phải bảo vệ bằng ACL, encryption at rest, TLS, retention và log sanitization. Không ghi raw name/CCCD/amount/doc text vào log thông thường/Camunda; cần kiểm tra BE, FE, reverse proxy, worker thực tế.
- ZIP Tuấn tải lên có .env và dữ liệu runtime. Bản phát hành này loại chúng. Chỉ push bản source sạch; nếu secret đã từng push lên GitHub, rotate/revoke và xử lý Git history. Không push customer Word, dump, backups, storage, credentials, fixture với thông tin thật.

## 8. Kết luận dùng để viết tổng kết

Data: hoàn thiện được nền tảng schema, migration, integrity, relationships, API, security, evidence/versioning/review, export/backup và demo/test. AI: triển khai OCR + extraction rules + classification + matching + warning + quality monitoring + evaluation + deterministic explanation. Sẵn sàng giao BE/FE/Tester thực hiện test tích hợp theo workflow; không gán phần trăm hoàn thành tùy ý hoặc tuyên bố accuracy/precision/recall của tập thật khi chưa đo. Ba ưu tiên cuối: (1) scanner + Vietnamese OCR + bank layouts, (2) independent gold corpus và benchmark, (3) BE/FE/Camunda/Financial Engine end-to-end, security/restore sign-off. Không cần tăng thêm migration hay thêm công nghệ chỉ để báo cáo trông “đầy đủ”.

Tài liệu này cập nhật kết quả cho bản V28.2; các con số test ở tài liệu phiên bản cũ là lịch sử.
