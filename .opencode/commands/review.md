---
description: Review diff hiện tại bằng subagent read-only
agent: reviewer
subagent: true
---

Review các thay đổi bên dưới. Trả lời bằng tiếng Việt, sắp theo mức nghiêm trọng
(chặn merge → nên sửa → góp ý), mỗi mục có `file:dòng` và cách sửa cụ thể.
Chỉ báo lỗi thật; bỏ qua góp ý style nếu không vi phạm quy ước repo.

Ưu tiên các lỗi đặc thù repo này:

- ghi nhầm vào tab thật `THÁNG 12` thay vì tab `Bản sao`
- xoá dòng trong Sheet (làm công thức `#REF!`) thay vì xoá giá trị ô
- gửi `backgroundColor: {}` (Sheets hiểu là đen) thay vì `NO_FILL_COLOR`
- quên `invalidateValuesCache()` sau khi ghi/hoàn tác
- đọc/ghi vào tab chỉ đọc (`TỔNG KẾT`, `Câu trả lời biểu mẫu *`)
- dùng `new Date()` thay vì `src/time.js`
- hàm thuần mới không có test
- file vượt 350 dòng

Thống kê thay đổi:

!`git diff --stat HEAD`

Diff đầy đủ:

!`git diff HEAD`
