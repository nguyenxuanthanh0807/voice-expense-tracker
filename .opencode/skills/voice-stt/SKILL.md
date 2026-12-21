---
name: voice-stt
description: Quy trình nhận diện giọng nói tiếng Việt của Voice Expense Tracker — Web Speech, Cloudflare Whisper turbo, tiền xử lý âm thanh (lọc ù, cắt lặng, chuẩn hoá), prompt, sửa lỗi ASR và parser tiền/danh mục/ngày. Dùng bất cứ khi nào task nhắc tới "giọng nói", "voice", "mic", "ghi âm", "nhận diện", "STT", "Whisper", "Web Speech", "parser", "audio", "ồn", "transcript" hoặc cần sửa cách app nghe và điền câu nói vào Sheet.
---

# Voice STT — Voice Expense Tracker

Mục tiêu: câu nói 3–8 giây tiếng Việt được nhận đúng, kể cả khi có quạt/TV/ồn nhẹ,
rồi parse đúng ngày, số tiền, danh mục, người trả để điền form trước khi ghi Sheet.

## 1. Kiến trúc hiện tại

- **Mặc định**: MediaRecorder (`public/js/recognition-server.js`) → `blobToWav16k` →
  `POST /api/transcribe` → `src/stt.js` gọi Cloudflare Workers AI
  `@cf/openai/whisper-large-v3-turbo` (env `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`).
- **Fallback**: Web Speech API (`public/js/recognition.js`) khi server STT tắt/lỗi cố định.
- **Giới hạn**: 8 giây/lần (`SERVER_RECORD_MS`), 30 lần/giờ/người (`TRANSCRIBE_LIMIT`),
  timeout server 15s (`STT_TIMEOUT_MS`), client chờ 20s.
- **Không thêm nhà cung cấp STT mới** cho nhu cầu cá nhân hiện tại (chi phí ~$0.02/tháng).

## 2. Tiền xử lý âm thanh (`public/js/audio-process.js`)

Thứ tự trong `blobToWav16k`:
1. Decode blob bằng `AudioContext`.
2. Render mono 16kHz qua `BiquadFilter` **highpass 80Hz** (bỏ ù/rumble).
3. `trimSilence(data, 16000)` — cắt lặng đầu/cuối, giữ đệm 150ms; ngưỡng tự ước lượng
   từ 10% frame nhỏ nhất + 8 dB (kẹp -50 dB và peak-10 dB).
4. `hasSpeech(data, 16000)` — false nếu < 200ms, RMS < -50 dB hoặc peak < 0.01 →
   trả `null`, báo "Không nghe thấy giọng nói", **không gọi API**.
5. `normalizePeak(data)` — đưa đỉnh về 0.89, gain tối đa 4x.
6. `encodeWav` → WAV 16-bit mono 16kHz.

`getUserMedia` bật `echoCancellation`, `noiseSuppression`, `autoGainControl`,
`channelCount: { ideal: 1 }`. Khi ghi hiện đếm ngược (`#recordingTimer`, `aria-hidden`).

## 3. Server STT (`src/stt.js`)

- Ép `language: 'vi'`, `task: 'transcribe'`, `vad_filter: true`,
  `condition_on_previous_text: false`, `no_speech_threshold: 0.6`,
  `hallucination_silence_threshold: 1.5`, `initial_prompt` tiếng Việt có từ vựng chi tiêu
  (nghìn/ngàn/triệu/rưỡi, "anh trả/em trả", hôm nay/hôm qua/hôm kia).
- Model legacy `@cf/openai/whisper` gửi binary, không có `language`.
- Lỗi dịch sang tiếng Việt ở `sttErrorMessage`; lỗi mạng/chậm là tạm thời, hết quota thì
  chuyển fallback Web Speech (`serverSttBroken`).

## 4. Parser (`public/js/parser.js` + `shared/parser-dict.js` + `shared/parser-amount.js`)

- Từ điển `CATEGORY_RULES` + `CORRECTIONS` ở `shared/parser-dict.js`; parse số tiền ở
  `shared/parser-amount.js` (sửa ở đó, không nhồi lại parser).
- `correctText` sửa lỗi ASR theo cụm (ưu tiên cụm dài); `stripFillers` bỏ từ đệm
  ("ừ, ờ, à, thì, nha, nhé" — **không** bỏ "anh"/"em").
- `parse` trả `{ date, amount, payer, category, note, type, typeSource, tab }`;
  `note` giữ câu đã sửa lỗi (kể cả từ đệm) để hiển thị.
- Ngày dùng `shared/week.js` (`inferYear`, `defaultEntryDate`) theo luật tuần/tháng mới;
  không tự đổi tuần khách đã chọn tay.
- Tiền hỗ trợ số + đơn vị, chữ tiếng Việt, lóng (xị/củ/trẹo/lít), rưỡi/nửa, số rút gọn.

## 5. UI/UX liên quan

- Nút mic: `aria-label` đổi "Bắt đầu/Dừng ghi âm", `aria-pressed` true/false,
  disable khi `transcribing`; lớp `.listening` + pulse (tôn trọng reduced-motion).
- `#statusText` (`role=status`) báo trạng thái; `#confidenceWarn` cảnh báo confidence thấp
  (Web Speech); `#parsedResult` hiện sau khi parse và cuộn vào tầm nhìn (`block: 'nearest'`,
  tôn trọng reduced-motion), không auto-focus để khỏi bật bàn phím.
- Toast lỗi dùng `role=alert` / `aria-live=assertive`.

## 6. Kiểm thử

Chạy tối thiểu:
```bash
node --test test/audio-process.test.js test/parser.test.js test/parser-golden.test.js test/transcribe.test.js test/recognition-stt.test.js test/ui-a11y.test.js
npm test
npm run check:size
npm run check:assets
```
Khi sửa JS/CSS/template phải tăng `?v=` trong `views/dashboard.ejs` và `CACHE` + `PRECACHE`
trong `public/sw.js` (`npm run check:assets` kiểm tra).

**Checklist test tay (trên staging):**
- Nói trong phòng có quạt/TV: "mì cay 50 nghìn anh trả", "ừ thì cà phê 30 nghìn em trả nha".
- Bấm mic rồi im lặng → báo "Không nghe thấy giọng nói", không gọi `/api/transcribe`.
- Nói quá 8 giây → thấy đếm ngược và tự dừng.
- Tắt STT server (`/api/stt-status` enabled=false) → Web Speech vẫn chạy.
- Không ghi test vào tab thật; dùng `Bản sao của THÁNG 12`.
