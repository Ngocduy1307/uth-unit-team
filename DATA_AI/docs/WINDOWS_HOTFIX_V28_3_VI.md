# V28.3 — Windows compatibility hotfix (schema Flyway V28)

Bản vá dành cho DATA_AI_V28_2_FINAL_REVIEW trên máy Windows của Tuấn. Sau khi chạy V28.2, log từ Tuấn cho thấy 385 passed, 9 failed. Verify Local100 và signed API smoke đều PASS. Không migration, không nạp lại hồ sơ, không cần sửa .env, không xóa database hoặc chứng từ. Không chạy apply_word_intake_patch.

## Chẩn đoán và thay đổi

| Nhóm lỗi | Số test lỗi | Sửa |
|---|---:|---|
| UnicodeDecodeError trên Windows code page | 4 | Mọi read_text() mặc định trong test được chuyển sang UTF-8 rõ ràng; không sửa bytes của migration |
| OpenAPI artifact stale | 1 | Pin FastAPI/Starlette/Pydantic và schema typing dependencies đúng version đã tạo contract V28.2 (Pydantic 2.13.4). Bản nguồn Windows có Pydantic 2.14.4; chênh lệch dependency là nguyên nhân khả dĩ. Không sửa test equality, không tự sinh đè contract: scripts/check_openapi_contract.py so sánh chính xác và báo khác biệt nếu có. |
| Production permission 0700 | 1 | Windows không có POSIX chmod/mode bits tương đương. Production/staging native Windows bị chặn vì chưa kiểm chứng ACL Windows. Production vẫn yêu cầu Linux/POSIX (Docker Linux phù hợp); development vẫn hoạt động. Test kiểm tra đúng chính sách theo OS, không giả vờ ACL đã đạt. |
| WinError 5 — file copy OCR read-only | 1 | remove_processing_copy() thử unlink, chỉ trên Windows, khi PermissionError, xác nhận file thường không reparse/link rồi gỡ cờ read-only của bản sao tạm và xóa. Bản gốc không bị chỉnh. Dùng cleanup thật ở OCR, idempotent replay và exception path. |
| WinError 1314 — symlink privilege | 2 | Hai test symlink thật chỉ SKIP khi Windows thực sự từ chối quyền tạo symlink với WinError 1314. Bổ sung test mô phỏng link/reparse chạy trên cả hai OS, scanner và OCR từ chối chúng. Scanner dùng descriptor binary, O_NOFOLLOW khi có, kiểm tra regular file / identity trước-sau. |

## Kết quả sandbox

- Linux Python 3.12: 402 passed (394 test V28.2 + 8 regression mới).
- Test customer contract chạy 16/16 với locale ASCII và UTF-8 mode bị tắt, chứng minh không dựa vào encoding mặc định.
- Checked-in OpenAPI: khớp chính xác runtime với dependencies đã pin.
- 28 SQL migration byte-for-byte không đổi; nội dung OpenAPI artifact cũ cũng không đổi.
- Test Windows gốc không được chạy trực tiếp trong sandbox. Khi chạy bản vá trên Windows, kỳ vọng 399 passed + 3 skipped nếu vẫn thiếu quyền symlink (2 skip symlink và 1 test mode bit POSIX); nếu có quyền tạo symlink, kỳ vọng 401 passed + 1 skipped. Đây là kỳ vọng, cần dựa trên log thực chạy. Không làm giả passed hoặc bỏ qua test OpenAPI.
- Không cần chạy PowerShell Administrator hoặc bật Developer Mode riêng để test local. Không bỏ scanner, hash gate, auth, freeze hoặc integrity checks. NOT_SCANNED vẫn là không được tin cậy.
- Các kiểm tra link/reparse và identity cho môi trường Windows development không thay thế ACL/volume security được nghiệm thu trong production. Linux Docker đã là môi trường triển khai đích trong Dockerfile.

## Cập nhật trên Windows

Giải nén ZIP hotfix vào thư mục tạm riêng và chạy installer Python từ project hiện tại `DATA_AI`. Installer xác minh source V28.2 theo hash nội dung UTF-8 (chuẩn hóa CRLF/BOM), backup các file sẽ thay trong thư mục cạnh project, sau đó chỉ cập nhật file có trong manifest. Nếu user đã chỉnh khác base và khác bản vá, script dừng trước ghi. Không truy cập .env, .venv, storage, PostgreSQL hoặc file Word.

```powershell
$fix = Join-Path $env:TEMP ("DATA_AI_V28_3_" + [guid]::NewGuid().ToString("N"))
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\DATA_AI_V28_3_WINDOWS_FIX.zip" -DestinationPath $fix

.\.venv\Scripts\python.exe "$fix\apply_v28_3_windows_fix.py" --project (Get-Location).Path
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m scripts.check_openapi_contract
.\.venv\Scripts\python.exe -m pytest -q -rs
```

Nếu OpenAPI vẫn sai sau pin, gửi output của check_openapi_contract. Không tự ghi đè contract để test xanh; script chỉ có thể tạo candidate riêng khi yêu cầu bằng --candidate. Không rerun seed, Word import hay Flyway migration. Nếu tiện, chạy lại verify_local_demo và smoke_local_demo_api để xác nhận hai test đã PASS trên DB local vẫn đạt.

## Ranh giới

Đây là một bản vá tương thích Windows của DATA–AI code, không phải migration V29. Database `data_unit_v27` vẫn giữ schema V28. Source không tự động cập nhật số liệu AI thực tế, không nghiệm thu production, không chỉnh hồ sơ DEMO-LOCAL100/DEMO-WORD100.
