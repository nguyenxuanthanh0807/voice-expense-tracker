---
name: sheet-ops
description: Quy trình an toàn khi làm việc với Google Sheet của Voice Expense Tracker — đọc/kiểm tra dữ liệu, công thức, tuần/tháng, backup, sửa giá trị và chạy script ghi Sheet. Dùng bất cứ khi nào task nhắc tới "sheet", "tab", "công thức", "tuần", "tháng", "backup", "audit", "health", "ghi dữ liệu", "THÁNG 12", "Bản sao của THÁNG 12" hoặc cần sửa/xoá/kiểm tra dữ liệu trên Google Sheets, kể cả khi không nói rõ chữ "Sheet".
---

# Sheet Ops — Voice Expense Tracker

Mục tiêu: không làm hỏng dữ liệu thật, không làm gãy công thức, không xoá dòng.
Sheet là nguồn dữ liệu duy nhất của app (không có database).

## 1. Luật bất biến

- **Không xoá dòng** trên Sheet (kể cả dòng trống/rác) — công thức tham chiếu sẽ `#REF!`.
  Muốn bỏ dữ liệu thì xoá **giá trị** các ô.
- **Không ghi vào tab chỉ đọc**: `TỔNG KẾT*`, `Câu trả lời biểu mẫu *`. Chặn ở `src/sheet-tabs.js`, không bỏ chặn.
- **Không ghi thử vào tab thật** `THÁNG 12` (gid `1194278633`). Mọi thử nghiệm dùng
  `Bản sao của THÁNG 12` (gid `470002712`).
- **Không gửi `backgroundColor: {}`** để xoá màu — Sheets hiểu là đen; dùng `NO_FILL_COLOR`.
- **Không đổi định dạng khi chèn dòng**: dùng `insertDimension` + copy format/data validation
  từ dòng mẫu sạch (`src/writer-copy.js`: `findFormatTemplate`, `copyFormatFromRow`).
- **Không sửa trực tiếp bằng MCP/API tay** — dùng script trong `scripts/` (đã có preview + `--yes`, test).
- `THÁNG 12` đã được chủ xác nhận dữ liệu ổn: 2 dòng "Tiền ứng" và các dòng lệch tuần
  chỉ để **tham khảo**, không tự sửa.
- `cache values` 10 giây: sau khi ghi/hoàn tác phải gọi `invalidateValuesCache()`.

## 2. Kiểm tra trước (chỉ đọc, không cần hỏi)

```bash
npm run health             # cấu trúc tất cả tab dữ liệu
npm run check:all          # assets + size + health + audit-formulas + audit:data
npm run check:week-mismatch   # tham khảo: dòng lệch tuần
npm run audit-formulas -- --sheet "THÁNG 12"
npm run audit:data
npm run check -- --sheet "THÁNG 12"   # xem trước dòng sẽ ghi (không ghi)
```

- `health` 0 lỗi/0 cảnh báo, `audit-formulas` 0 ô lỗi, `audit:data` chỉ cảnh báo tham khảo.
- `check:week-mismatch` trên `THÁNG 12` đang có 31 dòng lệch — **đã chấp nhận**, không tự sửa.

## 3. Trước khi ghi/sửa bất kỳ thứ gì

1. Xác nhận rõ tab + vùng ô/dòng sẽ sửa với chủ.
2. Backup:
   ```bash
   npm run backup:tab -- --sheet "<TÊN TAB>" --yes   # tạo tab backup + JSON trong backups/
   npm run backup:all                                 # dump values+formulas tất cả tab (chỉ đọc Sheet)
   ```
3. Chạy thử trên `Bản sao của THÁNG 12` trước nếu là logic mới.
4. Ưu tiên script có chế độ xem trước → chỉ thêm `--yes` sau khi đã đọc kết quả preview.
   Plugin `sheet-guard` sẽ nhắc khi lệnh có `--yes` hoặc tên script ghi Sheet.

## 4. Quy ước tuần/tháng (luật mới)

- Tuần Thứ 2 → Chủ nhật, **thuộc tháng của Chủ nhật** (tuần chứa mùng 1 là Tuần 01 tháng đó).
  Vd `28/12-03/01` là Tuần 01 tháng 1 → ghi vào tab `THÁNG 1-2027`.
- Mỗi tháng 4–5 tuần; bảng thừa để trống / `DỰ PHÒNG`.
- Ngày thiếu năm suy theo tháng của tab (`shared/week.js` → `inferYear`):
  gõ `28/12` trong `THÁNG 1-2027` → `28/12/2026`.
- Tổng tháng tính theo **tháng của tuần**, không theo tên tab.
- Logic ở `shared/week.js`, `src/month-parse.js`, `src/month-tab.js`; chi tiết `docs/MONTH-ROLLOVER.md`.
- Không tự đổi tuần khách đã chọn tay; chỉ nhắc nhở (xem `AGENTS.md`).

## 5. Ghi dữ liệu & hoàn tác

- App ghi 3 cột: NGÀY, Nội dung, Tiền chi (cột khác là công thức của Sheet).
- Chèn dòng mới: copy format + data validation từ dòng mẫu sạch; bỏ highlight thì khôi phục
  màu nền gốc (`rememberTemplateBg` trong `src/format.js`), không ghi trắng.
- Hoàn tác (cả `mode: 'insert'`) chỉ xoá **giá trị ô**, không xoá dòng.
- Đọc lại dòng đích trước khi ghi; chống ghi trùng 2 phút (409); đổi nhóm 1 ô qua `/api/set-category`;
  tích "Ai Chi" 1 ô qua `/api/set-payer`.
- Trang `/stats`, `/api/stats`, `/api/advice` chỉ đọc.

## 6. Checklist kết thúc

- [ ] `npm test` xanh
- [ ] `npm run check:size` + `npm run check:assets` xanh (nếu sửa code client/asset)
- [ ] `npm run check:all` xanh (chỉ đọc)
- [ ] Đã backup tab trước khi sửa; đã thử trên `Bản sao của THÁNG 12` nếu có ghi
- [ ] Không có dòng nào bị xoá; công thức/định dạng còn nguyên
- [ ] Báo cáo rõ tab/dòng đã đụng và kết quả kiểm tra
