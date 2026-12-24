# Nhập 100 hồ sơ từ hồ sơ khách hàng.docx — V28.1
## Mục tiêu
Thêm bộ Word vào chính PostgreSQL local `data_unit_v27` đã nâng Flyway V28. Không xóa, sửa hoặc ghi đè bộ `DEMO-LOCAL100`. 100 hồ sơ Word nằm trong tenant local riêng `DEMO-WORD100`. Tên khách chính mã hóa theo V28; mã CCCD chỉ giữ bốn số cuối. Không lưu thông tin định danh/người liên hệ của vợ/chồng hay người tham chiếu. Giữ thông tin thu nhập vợ/chồng dưới dạng khoản kê khai, không chấp nhận như thu nhập bên vay. Giữ file Word chính chủ tại máy người dùng; source SHA-256 và mã hồ sơ trong file được lưu theo từng snapshot. Không gắn file Word chứa 100 người vào từng hồ sơ; tránh lộ hồ sơ người khác.

**Chỉ nhập nếu được phép sử dụng hồ sơ cho kiểm thử local.** File có thông tin giống thông tin cá nhân và không phải chứng từ xác minh, ngay cả khi tên miền email ghi demo. Không liên hệ các số điện thoại/email trong file, không upload file Word, database, backup hoặc chìa khóa vào GitHub. Patch không chứa dữ liệu cá nhân từ file Word.

## Cách chạy
1. Dừng API/Backend đang ghi, giữ PostgreSQL chạy. Giải nén patch trực tiếp vào thư mục DATA_AI hiện tại (chứa app, scripts). File patch chỉ thêm file mới; giữ nguyên .env, .venv, storage, exports, source hiện có. Không mở/đổi migration V28.
2. Mở PowerShell tại DATA_AI:
```powershell
.\.venv\Scripts\Activate.ps1
python -m pip install python-docx
python -m scripts.apply_word_intake_patch
python -m scripts.prepare_local_demo --show-db
```
Bản patch cập nhật đúng đoạn API đã biết, backup code gốc ra thư mục ../DATA_AI_word_patch_backups, không ghi database. Nếu báo context mismatch, dừng; không copy đè app/main.py.
3. Backup DB hiện tại (sau nạp 100 Local100):
```powershell
python -m scripts.prepare_local_demo --confirm-local-db data_unit_v27 --pg-dump "D:\PostgreSQL_05\05\bin\pg_dump.exe"
```
Script sẽ báo đã chuẩn bị khóa; không cần chạy Flyway lại nếu đang ở V28.
4. Đặt biến đường dẫn file Word đúng vị trí (ví dụ Downloads, thay đường dẫn nếu cần):
```powershell
$word = "$env:USERPROFILE\Downloads\hồ sơ khách hàng.docx"
Test-Path $word
python -m scripts.import_word_customer_profiles --file "$word" --preview
```
Preview chỉ đọc file, không kết nối database, chỉ báo số lượng và phân loại. Phải là 100 hồ sơ và 76 kỳ hạn ngoài MVP.
5. Khi xác nhận được quyền dùng dữ liệu kiểm thử local:
```powershell
python -m scripts.import_word_customer_profiles --file "$word" --import-local --confirm-local-db data_unit_v27 --authorized-test-data
```
Batch atomic, xác minh luôn 100 hồ sơ. Chạy lại cùng file sẽ bỏ qua hồ sơ đã nhập; nếu nguồn khác/partial sẽ báo lỗi, không tự ghi đè.
6. Xem lại:
```powershell
python -m scripts.import_word_customer_profiles --file "$word" --verify --confirm-local-db data_unit_v27 --authorized-test-data
python -m scripts.verify_local_demo --confirm-local-db data_unit_v27
uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
```

## Kết quả mong đợi
| Nhóm dữ liệu | Số lượng/ghi chú |
| --- | --- |
| Hồ sơ, khách hàng mới | 100 mỗi loại |
| Phiếu khai báo Word | 100 snapshot WORD-INTAKE-1 |
| Đối chiếu bộ demo cũ | 100 giữ nguyên |
| Vay mua nhà/đất | 20 |
| Vay mua ô tô | 23 |
| Vay du học | 28 |
| Chứng minh tài chính | 29 |
| Kỳ hạn trên 36 tháng | 76 |
| Hộ có thông tin thu nhập vợ/chồng | 47 |
| Thông tin tài sản bảo đảm thực tế | 0 |
| Khoản vay chính thức mới | 0 (out-of-scope intake) |
| Chứng từ, sao kê, giao dịch/OCR mới | 0 (không có trong Word) |

**Phạm vi dự án hiện tại không hỗ trợ các sản phẩm trong file** (MVP vay tín chấp hưởng lương, 6–36 tháng). Giữ số tiền, kỳ hạn và sản phẩm gốc trong applicant_submissions.form_data thay vì thêm loan_applications vi phạm constraint hoặc ép loại sản phẩm. 24 kỳ hạn trong 6–36 cũng không mặc nhiên là đúng sản phẩm MVP.
Không tự động khẳng định NET/GROSS hoặc cộng thu nhập vợ/chồng vào income accepted, không fake consent/check/approval. Không khai báo tài sản, chi phí, dư nợ hoặc tài khoản nhận lương khi file không có. Case trạng thái DRAFT. Bộ Word luôn bị chặn khỏi Financial Engine qua readiness. Không cần V29.

## PgAdmin
```sql
SELECT bank_id, count(*) AS case_count
FROM data_ai.cases
WHERE bank_id IN ('DEMO-LOCAL100', 'DEMO-WORD100')
GROUP BY bank_id
ORDER BY bank_id;
```
100 mỗi group. Không bao gồm các hồ sơ legacy/khác nếu đã có.

```sql
SELECT c.external_case_id, c.customer_id, c.status,
       s.form_data->>'product_label' AS product_label,
       s.form_data->>'requested_amount' AS requested_amount,
       s.form_data->>'requested_term_months' AS requested_term_months
FROM data_ai.cases c
JOIN data_ai.applicant_submissions s ON s.case_id = c.id
WHERE c.bank_id = 'DEMO-WORD100'
  AND s.form_version = 'WORD-INTAKE-1'
ORDER BY c.external_case_id;
```
Tên khách hàng trong DB là ciphertext; staff API giải mã đúng quyền.

## FE/BE
GET /api/v1/case-summaries và GET /api/v1/cases/{case_id}/detail bổ sung `local_word_import`, `intake_preview`. Dữ liệu `intake_preview.requested_amount` và `requested_term_months` là số tiền, kỳ hạn khai báo gốc (không phải canonical application); `application_id` và `application` vẫn null. Frontend cần hiển thị DRAFT_UNVERIFIED, OUTSIDE_MVP_REVIEW_REQUIRED và không gửi Financial Engine.
Backend phải xác định scope staff `DEMO-WORD100` từ đăng nhập/cơ chế nhóm. Không lấy scope tự do từ browser. Staff scope Local100 không đọc được Word100 và ngược lại. Đã cập nhật TypeScript example nếu tồn tại; Backend/UI thực tế nhóm chưa có trong patch.

## Kiểm chứng
Đã parse chính file Word, import vào PostgreSQL 16.2 cô lập, đối chiếu 100 snapshot/số tiền/kỳ hạn/CCCD last4 và tên mã hóa, không thay đổi 100 demo có sẵn. Chạy lại created 0 skipped 100. API list/detail signed request pass, cross-tenant 404, Customer role 403. Readiness chặn đúng tenant Word, audit hash chain hợp lệ. 366 regression tests pass. Windows PostgreSQL 19 của Tuấn chưa được thao tác trực tiếp; cần chạy lệnh import và verify trên máy.
