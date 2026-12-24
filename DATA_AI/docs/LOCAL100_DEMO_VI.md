# Local100 — V28.1 (Flyway vẫn V28)

## 1. Mục đích
100 hồ sơ người đi làm lãnh lương, hoàn toàn tổng hợp. Dùng **chính PostgreSQL local hiện tại** (thường là `income_assistant`, schema `data_ai`) và tenant mô phỏng `DEMO-LOCAL100`. Không tạo database thứ hai trên máy người dùng. Không dùng Neon, không triển khai công khai, không sửa/xóa hồ sơ khác. Tất cả tên là tên tạo bằng thuật toán, địa chỉ/đơn vị hư cấu, liên lạc không có giá trị thật; chứng từ ghi rõ DEMO, không phải tài liệu pháp lý.

## 2. Chạy trên Windows
- Chỉ dùng DB development/test, không chạy trên production. Tạm dừng API và Backend đang ghi dữ liệu, giữ PostgreSQL đang chạy. Cập nhật source vào thư mục DATA_AI hiện tại, giữ nguyên `.env`, `.venv`, `storage/`, `exports/`, PostgreSQL volume, không xóa database. Không dùng `flyway clean`, `repair`, `docker compose down -v` hoặc chạy SQL migration qua pgAdmin để thay Flyway.
- Mở PowerShell đúng thư mục DATA_AI (chứa app, db, scripts). Giữ nguyên cách kết nối hiện có:

```powershell
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m scripts.prepare_local_demo --show-db
```

Nếu kết quả là `localhost:5432/income_assistant; ... Flyway V27` và đã xác nhận là DB test hiện tại:
**Cách A — Flyway CLI có trong PATH:**
```powershell
.\scripts\run_local_demo.ps1 -DatabaseName income_assistant
```
Nếu CLI/pg_dump không ở PATH, chỉ rõ đường dẫn đã cài. Ví dụ (thay vị trí thật):
```powershell
.\scripts\run_local_demo.ps1 -DatabaseName income_assistant -FlywayPath "D:\flyway\flyway.cmd" -PgDumpPath "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe"
```
Script backup database + storage + .env riêng, giữ/khởi tạo key V28, Flyway migrate và validate V28, backfill ciphertext, seed rồi verify 100. Không copy credential từ source hoặc in key. Nếu script báo lỗi, dừng và đọc lỗi; không reset DB.

**Cách B — dùng Docker/Flyway hoặc cơ chế V27 hiện có:**
```powershell
python -m scripts.prepare_local_demo --confirm-local-db income_assistant
```
Script chỉ backup và chuẩn bị key; chưa migrate. Chạy Flyway bằng chính công cụ/config đã lên V27, xác minh đúng DB local/schema data_ai. Nếu **V27 đã dùng PostgreSQL container của chính compose này**, chạy:
```powershell
docker compose run --rm flyway migrate
docker compose run --rm flyway validate
```
Không chạy lệnh Compose nếu PostgreSQL V27 là bản Windows native khác; dùng Flyway CLI trỏ đúng DB đang kết nối, hoặc dùng Cách A. Sau V28:
```powershell
python -m scripts.encrypt_customer_names
python -m scripts.seed_local_demo --confirm-local-db income_assistant
python -m scripts.verify_local_demo --confirm-local-db income_assistant
```
Lệnh seed yêu cầu V28 thành công trong Flyway history, host loopback, DB name khớp, APP_ENV development/test và hai constraint mã hóa đã validated. Nếu DB tên khác, thay `income_assistant` bằng đúng tên output. Không đổi DATABASE_URL để chỉ chạy script. Seed mỗi hồ sơ atomic và lưu chứng từ vào STORAGE_DIR hiện có; chạy lại sẽ skip 100 hồ sơ đã tạo, không nhân đôi. Nếu từng hồ sơ bị thiếu/sửa, script báo lỗi để kiểm tra. Nếu tên đã mã hóa nhưng thiếu key, khôi phục key gốc, không tạo key khác.

Khởi động lại API bằng lệnh đang dùng:
```powershell
uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload
```
Terminal khác:
```powershell
Invoke-RestMethod http://127.0.0.1:8001/ready
python -m scripts.check_database
```
Kỳ vọng latest_version 28. Scanner NOT_CONFIGURED được giữ nguyên nếu chưa cài ClamAV; đây chỉ là môi trường local demo.

Không cần mở cổng DB, không cần GitHub lúc này. Tuỳ chọn smoke đọc API qua TestClient (cần pytest/httpx từ requirements-dev.txt, ghi nonce test, không đổi .env):
```powershell
python -m pip install -r requirements-dev.txt
python -m scripts.smoke_local_demo_api --confirm-local-db income_assistant
```

## 3. Kết quả kiểm thử trên PostgreSQL 16.2 cô lập
| Dữ liệu | Kết quả |
|---|---:|
| Hồ sơ / khách hàng / khoản vay (FK nhất quán) | 100 / 100 / 100 |
| Tên tiếng Việt riêng biệt, mã hóa trong customer_profiles | 100 |
| Chứng từ gốc (4 PDF, 1 CSV/case) | 500 |
| Giấy tờ xác minh SHA-256 | 500/500 |
| Giao dịch CSV chuẩn hóa được đưa vào DB | 30.000 |
| Trường trích xuất từ text layer PDF có nguồn | 7.700 |
| Kỳ lương và kỳ thu nhập quan sát | 600 / 600 |
| Gợi ý khớp lương – giao dịch | 590 |
| Kỳ lệch lương cố ý | 10 |
| Revision khai báo hộ gia đình, việc làm, chi phí, nợ, tài khoản lương | 500 |
| Seed lần hai | created 0 / skipped 100 |
| Regression Python | 366 pass |
| Staff list/detail/transaction, chữ ký, tenant isolation | PASS |
| Tạo customer → application → multipart upload → detail | PASS với/không idempotency key; chữ ký sai bị từ chối |
| PostgreSQL pg_dump/pg_restore --list | PASS |

Đã thực thi SQL V1–V28 trên PostgreSQL cô lập, không khẳng định đã chạy Flyway CLI hay PowerShell trên Windows của người dùng. Các file migration V1–V28 giữ nguyên checksum như V28 source. API smoke dùng một tenant test riêng. Lệnh verify_local_demo chạy đối soát DB/file tại máy người dùng.

**Giới hạn có chủ đích:** Đây là preview dựa trên chứng từ tổng hợp; không giả mạo kết quả ClamAV, consent, Maker/Checker, Financial Engine, Camunda hoặc phê duyệt vay. 500 tài liệu NOT_SCANNED, 30.000 giao dịch NEEDS_REVIEW; không có accepted income. Kết quả trích xuất là native PDF text layer, không phải chất lượng OCR scan thật. `DEMO-LOCAL100` luôn bị chặn handoff tài chính. Dùng bộ `seed_week9` riêng cho benchmark scan/blur/mixed; phải cấu hình scanner và test quy trình thật ở DB test khác. Không seed hồ sơ demo vào ngân hàng thật.

## 4. Frontend/Backend integration
Backend Spring Boot xác thực user, tự xác định vai trò và bank_code, ký request; front không cầm database password, internal token hay HMAC key. Staff có scope DEMO-LOCAL100 sẽ đọc 100 hồ sơ, bank khác không được thấy. Không cấp quyền SYSTEM_ADMIN/bank_code chỉ để vượt rào. Để UI thực tế xem demo, Backend cần cấp tài khoản test có quyền staff và scope demo bằng cơ chế SSO/RBAC của nhóm. Data service không tạo credential đăng nhập thật.

### Read contract bổ sung (giữ API cũ)
| Browser qua Spring Boot (mẫu) | DATA-AI | Dữ liệu |
|---|---|---|
| GET /api/staff/case-summaries?limit=100&offset=0 | GET /api/v1/case-summaries | tên, case ID, customer ID, application ID, số tiền, kỳ hạn, trạng thái, tổng số |
| GET /api/staff/cases/{caseId}/detail | GET /api/v1/cases/{caseId}/detail | customer, address, employment, application, 5 declarations, metadata chứng từ, payroll, ledger, counts, synthetic_demo |
| GET /api/staff/cases/{caseId}/transaction-details?limit=100&offset=0 | GET /api/v1/cases/{caseId}/transaction-details | giao dịch phân trang, số tiền string, source_row, category, review status |

Dùng case_id làm khoá hồ sơ, customer_id làm khoá người, application_id khoá khoản vay. Không dùng tên làm key. Tiền VND string decimal; null là thiếu, 0 là số 0 thực. Account last4 luôn string. Không trả filesystem path trong API detail. UI phải hiển thị nhãn DEMO và các trạng thái review, không biến observed_amount thành accepted_amount. Với chứng từ chưa scan, chỉ hiển thị metadata; không tự phát file chưa được scan cho người khác.

### Normal intake/upload
Backend gọi POST /api/v1/customers, POST /api/v1/customers/{customer_id}/applications (form 1.1), nhận case_id/application_id/customer_id rồi upload POST /api/v1/cases/{case_id}/documents (multipart file). Các API read chỉ lấy data đã lưu, không tự tính lãi/DSR, không duyệt thay Backend. Source app/multipart_auth.py sửa xác thực multipart trước parser, giữ nguyên HMAC kiểm tra bytes. app/idempotency.py sử dụng INSERT RETURNING để xác định chủ reservation trên PostgreSQL; không coi yêu cầu đầu tiên là đang chạy trùng. OpenAPI đã đồng bộ. Mẫu adapter tại examples/backend-spring/DataAiClient.java và examples/frontend/dataAiClient.ts. Không có project Frontend/Backend thực của nhóm nên chưa thể biên dịch/đổi controller/UI thực tế; team cần gắn các route proxy và kiểm thử E2E.

## 5. Backup và GitHub
Backup dùng pg_dump -Fc toàn database, kiểm tra pg_restore --list, copy storage và cấu hình/key riêng cùng thời điểm khi writer đã dừng. Thư mục mặc định ../DATA_AI_local_backups/<timestamp> nằm ngoài source repo. Không commit .env, key mật mã, storage chứa chứng từ, exports, dump hay backup. Giữ hai bản key bảo mật cùng backup; mất key = không đọc được tên đã mã hóa. Thử restore vào DB riêng khi cần; không ghi đè DB hiện tại. Script tiện ích dùng local loopback, không thay thế chính sách backup production.
