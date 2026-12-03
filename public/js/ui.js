// =====================================================
// UI — hiển thị kết quả parse & gửi vào Google Sheet
// =====================================================

function renderParsed(data) {
  if (!data) return;

  document.getElementById('pDate').textContent = data.date || '-';
  document.getElementById('pCategory').textContent = data.category || '(từ câu nói)';
  document.getElementById('pAmount').textContent = formatVND(data.amount);
  document.getElementById('pPayer').textContent = data.payer === 'anh' ? '🧑 Anh' : '👩 Em';
  document.getElementById('pNote').textContent = data.note || '-';

  // Tự chọn bảng phù hợp (Thu nhập / Chi phí)
  autoSelectTable(data.type);

  document.getElementById('parsedResult').style.display = 'block';
  document.getElementById('submitBtn').style.display = 'block';
}

/** Chọn bảng có nhãn khớp với loại dữ liệu */
function autoSelectTable(type) {
  const sel = document.getElementById('tableSelect');
  if (!sel || sel.disabled) return;
  const want = type === 'income' ? 'thu nhập' : 'chi phí';
  const opt = Array.from(sel.options).find(o => o.textContent.toLowerCase().includes(want));
  if (opt) sel.value = opt.value;
}

function formatVND(n) {
  if (!n || n === 0) return '(chưa nhận ra số tiền)';
  return new Intl.NumberFormat('vi-VN').format(n) + ' đ';
}

async function submitToSheet() {
  if (!parsedData) {
    showToast('Chưa có dữ liệu để gửi', 'err');
    return;
  }

  const btn = document.getElementById('submitBtn');
  btn.disabled = true;
  btn.textContent = '⏳ Đang ghi...';

  try {
    const tableSelect = document.getElementById('tableSelect');
    const sheetSelect = document.getElementById('sheetSelect');

    const payload = {
      date: parsedData.date,
      category: parsedData.category,
      amount: parsedData.amount,
      payer: parsedData.payer,
      note: parsedData.category || parsedData.note,
      tableKey: tableSelect ? tableSelect.value : '',
      sheetId: sheetSelect ? sheetSelect.value : ''
    };

    const res = await fetch('/api/submit-expense', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const result = await res.json();
    if (!res.ok || !result.success) {
      throw new Error(result.detail || result.error || 'Gửi thất bại');
    }

    showToast(`✅ Đã ghi vào "${result.label || 'Sheet'}" — dòng ${result.insertedRow}`, 'ok');
    setTimeout(() => location.reload(), 1400);
  } catch (err) {
    console.error(err);
    showToast('❌ ' + err.message, 'err');
    btn.disabled = false;
    btn.textContent = '📤 Ghi vào Google Sheet';
  }
}

/** Gõ tay câu nói (dùng khi không có micro / mở qua HTTP) */
function parseManual() {
  const input = document.getElementById('manualInput');
  const text = (input.value || '').trim();
  if (!text) {
    showToast('Nhập câu nói trước đã', 'err');
    return;
  }

  currentTranscript = text;
  const box = document.getElementById('transcriptBox');
  box.style.display = 'block';
  box.innerHTML = '<strong>Bạn nhập:</strong> ' + escapeHtml(text);

  parsedData = Parser.parse(text);
  renderParsed(parsedData);
  setStatus('Đã phân tích câu gõ tay. Kiểm tra rồi bấm "Ghi vào Google Sheet".');
}

function quickMode(type) {
  const examples = {
    expense: 'Ví dụ: "cơm tấm chín lăm k em trả"',
    income: 'Ví dụ: "thu nhập hôm nay sáu trăm năm mươi nghìn"'
  };
  setStatus('🎙️ ' + examples[type]);
  startRecording();
}

function showToast(msg, kind) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast ' + (kind === 'ok' ? 'ok' : 'err');
  el.style.display = 'block';
  el.style.animation = 'slideIn .3s ease';
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.style.display = 'none'; }, 4000);
}

/** Chuyển sang tab (sheet) khác trong cùng Google Doc */
function switchSheet(gid) {
  if (!gid) return;
  location.href = '/dashboard?sheetId=' + encodeURIComponent(gid);
}

/** Chuyển sang bảng khác trong cùng sheet */
function switchTable(key) {
  if (key == null || key === '') return;
  const gid = window.CURRENT_SHEET_ID || '';
  location.href = '/dashboard?sheetId=' + encodeURIComponent(gid) +
    '&tableKey=' + encodeURIComponent(key);
}
