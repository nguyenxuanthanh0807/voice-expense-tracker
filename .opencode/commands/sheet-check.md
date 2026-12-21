---
description: Kiểm tra Sheet chỉ đọc (check:all + week-mismatch tham khảo)
agent: build
---

Chạy lần lượt, **chỉ đọc — không sửa file, không ghi Sheet, không commit/push**:

1. `npm run check:all`
2. `npm run check:week-mismatch`

Lưu ý: `THÁNG 12` đã được chủ xác nhận là dữ liệu ổn (2 dòng "Tiền ứng" và các dòng lệch tuần
chỉ để tham khảo) — **không tự sửa** Sheet.

Trả lời ngắn gọn:
- Kết quả từng bước (đạt/lỗi), nêu `file:dòng` + nguyên nhân gốc nếu lỗi.
- Nêu cảnh báo `audit:data` / `check:week-mismatch` dạng tham khảo.
- Nếu `check:all` đạt: `✅ sheet-check OK`.

$ARGUMENTS
