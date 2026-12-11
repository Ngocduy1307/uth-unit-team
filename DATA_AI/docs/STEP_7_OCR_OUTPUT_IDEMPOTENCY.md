# Bước 7 - Kiểm soát dữ liệu đầu ra OCR khi chạy lại

## Mục tiêu

Giữ nguyên kết quả đã ghi nhận khi pipeline OCR được gọi lại sau lỗi hoặc do request được gửi lặp. Bước này chỉ gia cố ba nhóm dữ liệu đầu ra hiện có, không thêm bảng nghiệp vụ mới.

## Thay đổi

- `ExtractedField`: thêm `output_key` (SHA-256) để nhận diện ổn định từng đầu ra OCR theo tài liệu, phiên bản pipeline và nội dung trích xuất. Ứng dụng kiểm tra khóa trước khi INSERT; PostgreSQL có unique index bảo vệ ở tầng database.
- `ProcessingResult`: chỉ tạo một kết quả cho mỗi `document_id` + `pipeline_version`.
- `PayrollEvidence`: chỉ tạo một ứng viên OCR cho mỗi tài liệu có `document_id`.
- `process_document`: vẫn giữ row lock trên `documents` và transaction hiện có. Các bản ghi đầu ra, trạng thái pipeline và kết quả được commit cùng transaction. Nếu transaction lỗi, các đầu ra của transaction đó rollback cùng nhau.
- Các hàng `ExtractedField` cũ có `output_key = NULL` vẫn được giữ nguyên để tương thích.

## Migration

Migration mới: `db/migration/V19__ocr_output_idempotency.sql`.

Trước khi chạy trên PostgreSQL:
1. Sao lưu database.
2. Kiểm tra database đang ở phiên bản migration V18.
3. Chạy `flyway migrate` theo cấu hình hiện tại của dự án.

Migration kiểm tra dữ liệu trùng trước khi tạo unique index. Nếu phát hiện nhiều `ProcessingResult` cùng tài liệu/phiên bản hoặc nhiều `PayrollEvidence` cùng tài liệu, migration sẽ dừng với thông báo rõ ràng; không tự xóa hoặc gộp dữ liệu. Cần rà soát thủ công trước khi chạy lại.

## Kiểm thử

- Thêm `tests/test_v19_ocr_output_idempotency.py`.
- Kiểm tra khóa đầu ra ổn định, thay đổi khi payload thay đổi, các unique index ORM và tính additive của migration.
- Kết quả chạy toàn bộ bộ test trong môi trường hiện tại: **250 passed**.

Lưu ý: bộ test tự động không thay thế việc chạy migration thử trên một database PostgreSQL staging trước khi áp dụng vào database đang sử dụng.
