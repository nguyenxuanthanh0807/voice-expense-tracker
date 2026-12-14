---
description: Chạy toàn bộ kiểm tra trước khi commit (test + size + check)
agent: build
---

Chạy lần lượt, **dừng ở lỗi đầu tiên**:

1. `npm test`
2. `npm run check:size`
3. `npm run check` (chỉ đọc Sheet, không ghi gì)

Nếu tất cả xanh, trả lời đúng một dòng: `✅ verify OK`.

Nếu có lỗi: nêu tên lệnh, `file:dòng` và nguyên nhân gốc, kèm cách sửa ngắn gọn.
Không sửa file, không commit, không push trong command này.

$ARGUMENTS
