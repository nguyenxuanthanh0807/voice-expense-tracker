# Bug Report Template - Booking.com / Charles Proxy Cycle

> Copy thư mục này thành `bug-XX-<short-name>/` rồi điền.
> Nhớ xoá dòng hướng dẫn khi submit.

## Issue Title

```
Windows 11 - <Area> - <Issue Description>
```
_(PC: `Windows 11` · Mobile: `iPhone 15`) — **≤ 50 ký tự**, đếm lại sau khi điền_

## Form Fields

| Field | Value |
|-------|-------|
| **Issue Title** | `<điền>` |
| **Type** | Functional / Visual / Content / Performance / Crash |
| **Frequency** | Every Time / Occasionally / Hardly Ever / Once |
| **Priority** | Critical / High / Medium / Low |
| **Source** | Structured / Exploratory |
| **My Environments** | Windows 11 Home - Chrome (hoặc environment đã claim) |

## Body

```
Environment: Windows 11 Home - Chrome - https://www.booking.com/ (website)
Site language: English (US)

Steps to Reproduce:
1. Open https://www.booking.com/
2. <bước 2 - tên nút chính xác như trên màn hình>
3. <bước 3>
4. <bước 4>

Expected Result:
<Hành vi đúng - 1-2 câu>

Actual Result:
<Sự thật quan sát được - 2-4 câu, không suy đoán nguyên nhân>

Reproducibility: Reproduced X/3 attempts.

Attachments:
- Screenshot (.png) - defect highlighted with a red rectangle
- Screen recording (.mp4) - full repro, no background noise
- Charles Proxy session (.chls) - decrypted, contains www.booking.com traffic
```

## Attachments

| File | Status | Notes |
|------|--------|-------|
| Screenshot (.png) | ⬜ | Khoanh đỏ vùng lỗi, PII đã blur |
| Screen recording (.mp4) | ⬜ | Mic OFF, không tạp âm, PII đã blur |
| Charles log (.chls) | ⬜ | Decrypt, có `www.booking.com`, không lẫn traffic riêng tư |

## Pre-submit Checklist

- [ ] Title đúng format `OS/Device - Area - Issue` và **≤ 50 ký tự**
- [ ] Type đúng
- [ ] Frequency khớp tỉ lệ repro thật (Every Time = 3/3)
- [ ] Priority phù hợp
- [ ] Source đúng (Structured = tìm ra khi chạy test case)
- [ ] My Environments chỉ chọn environment đã claim
- [ ] Đủ 3 file, đúng định dạng
- [ ] PII đã blur ở cả 3 file
- [ ] Charles log đã decrypt, có traffic booking.com
- [ ] Không lộ từ "tester" / "test" / "qa"
- [ ] Reproduce được ≥ 3 lần
- [ ] Không phải field validation / accessibility / usability / security
- [ ] Chưa vượt 3 bug trong cycle
- [ ] Lỗi **user thường nhìn thấy được** (không phải lỗi chỉ có trong log)

---

**Status:** Draft
**Created:** 2026-11-23
**Cycle:** Charles Proxy Testing - uTest Academy
