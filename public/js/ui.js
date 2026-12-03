// =====================================================
// UI HANDLER - Hiển thị parsed data và submit vào sheet
// =====================================================

/**
 * Display parsed voice data in the parsed-result section
 */
function displayParsedData(data) {
  if (!data) return;
  
  document.getElementById('pDate').textContent = data.date || '(hôm nay)';
  document.getElementById('pCategory').textContent = data.category || '-';
  document.getElementById('pAmount').textContent = formatAmount(data.amount);
  document.getElementById('pPayer').textContent = data.payer === 'anh' ? '🧑 Anh' : '👩 Em';
  document.getElementById('pNote').textContent = data.note || '-';
  
  // Show the result section
  document.getElementById('parsedResult').style.display = 'block';
  document.getElementById('submitBtn').style.display = 'block';
}

/**
 * Format number as Vietnamese currency
 */
function formatAmount(amount) {
  if (!amount || amount === 0) return '-';
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND'
  }).format(amount).replace('₫', '').trim();
}

/**
 * Submit parsed data to Google Sheet via API
 */
async function submitToSheet() {
  const btn = document.getElementById('submitBtn');
  btn.textContent = '⏳ Đang gửi...';
  btn.disabled = true;

  try {
    const tab = document.getElementById('sheetTab').value;
    
    const payload = {
      date: parsedData?.date,
      category: parsedData?.category,
      amount: parsedData?.amount,
      payer: parsedData?.payer || 'em',
      note: parsedData?.note,
      tab: tab
    };

    const response = await fetch('/api/submit-expense', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (result.success) {
      showSuccessMessage('✅ Đã ghi nhận thành công!');
      
      // Reset after 2 seconds
      setTimeout(() => {
        resetForm();
        // Reload history
        loadHistory();
      }, 1500);
    } else {
      throw new Error(result.error || result.detail || 'Gửi thất bại');
    }
  } catch (err) {
    console.error('Submit error:', err);
    showError('❌ Lỗi: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '📤 Gửi vào Google Sheet';
  }
}

/**
 * Quick command buttons
 */
function sayQuick(type) {
  if (type === 'income') {
    document.getElementById('sheetTab').value = 'income_tracking';
    alert('📋 Tab Thu nhập đã chọn.\n\nHãy nhấn mic và nói ví dụ:\n"Thu nhập hôm nay sáu trăm năm mươi nghìn"');
    startRecording();
  } else if (type === 'expense') {
    document.getElementById('sheetTab').value = 'expense_detail';
    alert('📋 Tab Chi phí đã chọn.\n\nHãy nhấn mic và nói ví dụ:\n"Mì cay năm mươi nghìn anh trả"');
    startRecording();
  } else if (type === 'fund') {
    document.getElementById('sheetTab').value = 'expense_detail';
    alert('📋 Tab Quỹ.\n\nHãy nhấn mic và nói ví dụ:\n"Xuất quỹ tuần mười hai ba mươi mốt"');
    startRecording();
  }
}

/**
 * Load history from server
 */
async function loadHistory() {
  try {
    const response = await fetch('/api/history/expense_detail');
    const data = await response.json();
    
    // This would update the table but it's simpler to reload page
    location.reload();
  } catch(e) {
    console.log('Could not refresh history:', e);
  }
}

/**
 * Show success notification
 */
function showSuccessMessage(msg) {
  const el = document.getElementById('successMsg');
  el.textContent = msg;
  el.style.display = 'block';
  setTimeout(() => { el.style.display = 'none'; }, 3000);
}

/**
 * Show error notification
 */
function showError(msg) {
  const el = document.getElementById('errorMsg');
  el.textContent = msg;
  el.style.display = 'block';
  setTimeout(() => { el.style.display = 'none'; }, 4000);
}

/**
 * Reset form state
 */
function resetForm() {
  currentTranscript = '';
  parsedData = null;
  document.getElementById('transcriptBox').style.display = 'none';
  document.getElementById('transcriptBox').innerHTML = '';
  document.getElementById('parsedResult').style.display = 'none';
  document.getElementById('submitBtn').style.display = 'none';
  showStatus('Nhấn nút để bắt đầu nói');
}
