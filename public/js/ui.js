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

  // Tự chọn đúng tab theo loại
  if (data.tab) {
    document.getElementById('sheetTab').value = data.tab;
  }

  document.getElementById('parsedResult').style.display = 'block';
  document.getElementById('submitBtn').style.display = 'block';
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
    const tab = document.getElementById('sheetTab').value;
    const payload = {
      date: parsedData.date,
      category: parsedData.category,
      amount: parsedData.amount,
      payer: parsedData.payer,
      note: parsedData.category || parsedData.note,
      tab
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

    showToast('✅ Đã ghi vào Google Sheet!', 'ok');
    setTimeout(() => location.reload(), 1200);
  } catch (err) {
    console.error(err);
    showToast('❌ ' + err.message, 'err');
    btn.disabled = false;
    btn.textContent = '📤 Ghi vào Google Sheet';
  }
}

function quickMode(type) {
  const tab = type === 'income' ? 'income_tracking' : 'expense_detail';
  document.getElementById('sheetTab').value = tab;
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
  el._t = setTimeout(() => { el.style.display = 'none'; }, 3500);
}
