# Mục tiêu chi tiêu (4 loại)

Trang `/stats` có card **“🎯 Mục tiêu của bạn”**. Khách có thể tự thêm/sửa/xoá
mục tiêu ngay trong app — **chưa khóa quyền** để dễ test.

## 4 loại mục tiêu

| Loại | Câu hỏi | Cách tính |
|---|---|---|
| `tiet_kiem` | Tháng này để dành bao nhiêu? | Thu nhập − Chi tiêu |
| `chi_tieu` | Tháng này chi tối đa bao nhiêu? | Chi tiêu |
| `thu_nhap` | Tháng này kiếm bao nhiêu? | Thu nhập |
| `nhom` | Nhóm này chi tối đa bao nhiêu? | Chi tiêu khớp nhóm |

- Mỗi tháng có thể có **nhiều mục tiêu**.
- Mỗi mục tiêu chọn **cả tháng** hoặc **khoảng ngày A–B** trong tháng.
- Tháng chưa có mục tiêu → hiện “Chưa có mục tiêu cho tháng này.”

## Lưu ở đâu?

Tab `MỤC TIÊU` (app tự tạo lần đầu lưu):

```
ID | Loại | Kỳ | Từ ngày | Đến ngày | Đích | Nhóm | Ghi chú | Cập nhật lúc | Người cập nhật
```

- Tab này là **chỉ đọc** với luồng ghi chi tiêu (không bị nhận diện thành bảng chi).
- Xoá mục tiêu = **xoá mềm** (xoá giá trị B–J, giữ dòng + ID), không xoá dòng.
- Không đụng `THÁNG 12` hay bất kỳ bảng dữ liệu nào.

## Nhóm chi tiêu

Mục tiêu `nhom` chọn từ nhóm gợi ý:

- Ăn uống, Xăng xe, Mua sắm, Nhà cửa, Sức khoẻ, Giải trí.
- Hoặc nhập tên nhóm riêng.

Cách khớp: bỏ dấu, so khớp **theo từ** với cột `Nội dung` (tránh “an” khớp trong “xang”).

## Thu nhập

Mục tiêu `tiet_kiem` và `thu_nhap` cần bảng thu nhập trong tab
(`TỔNG THU CHẠY SHIP`). Nếu tab chưa có bảng thu nhập, app ghi chú
“chưa có dữ liệu thu nhập”.

Nếu **chi > thu**, mục tiêu tiết kiệm sẽ **âm**: app hiển thị
“Tháng này đang âm … (thu … − chi …)” và số tiền cần thêm để đạt mục tiêu.
Thanh tiến độ đứng ở 0 vì chưa để dành được đồng nào.

## Phân quyền

- `GOALS_EDIT_OPEN=true` (mặc định): mọi người đã đăng nhập đều sửa được (để test).
- `GOALS_EDIT_OPEN=false`: chỉ `owner` hoặc role `admin` được sửa.
- Khi khách feedback OK: set `GOALS_EDIT_OPEN=false` trong Vercel rồi redeploy.
- Thành viên khác vẫn xem được mục tiêu, chỉ ẩn nút Sửa/Xoá/Thêm.

## Sự cố đã gặp

- Google Sheets `values.append` có thể ghi lệch sang cột **I–R** nếu tab có
  dòng trống giữa header và dữ liệu. `saveGoal` đã chuyển sang `values.update`
  đúng dòng A–J để tránh lỗi này.
- Nếu dữ liệu cũ bị lệch: `npm run fix:goals` (xem trước) rồi
  `npm run fix:goals -- --yes` để chuẩn hoá về A–J.

## Kiểm tra

```bash
npm test
npm run check:size
```

Test liên quan: `test/goals.test.js`, `test/routes-api.test.js`.
