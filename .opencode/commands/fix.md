---
description: Tái hiện lỗi bằng test trước, rồi mới sửa
agent: build
---

Quy trình **bắt buộc, đúng thứ tự**:

1. **Tái hiện trước.** Viết (hoặc chỉ ra) một test fail thể hiện đúng lỗi bên dưới,
   chạy `npm test` và trích đoạn fail. Nếu không tái hiện được thì **DỪNG**,
   báo những gì đã thử — không sửa mò.
2. **Nguyên nhân gốc.** Nêu ngắn gọn `file:dòng` và lý do, không chỉ mô tả triệu chứng.
3. **Sửa tối thiểu.** Chỉ đụng phần liên quan; không refactor kèm.
4. **Kiểm chứng.** `npm test` phải xanh, sau đó `npm run check:size`.
5. **Báo cáo.** Nguyên nhân → thay đổi → test đã thêm.

Nếu vùng sửa có rủi ro ghi Sheet (writer, undo, sheets-client, route ghi),
nêu rõ đã giữ nguyên: chỉ xoá giá trị ô khi hoàn tác, không xoá dòng,
`invalidateValuesCache()` sau khi ghi.

Lỗi cần sửa:

$ARGUMENTS
