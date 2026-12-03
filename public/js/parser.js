// =====================================================
// VOICE PARSER - Chuyển lệnh tiếng Việt → Structured Data
// =====================================================

const Parser = {
  /**
   * Parse câu thoại tiếng Việt thành đối tượng data để điền sheet
   * @param {string} transcript - Text thu được từ Speech Recognition
   * @returns {object} parsedData
   */
  parse(transcript) {
    const text = transcript.toLowerCase().trim();
    
    // Reset parsed data
    const data = {
      date: this._extractDate(text),
      category: '',
      amount: null,
      payer: 'em',           // default em
      note: '',
      type: 'expense'        // expense | income
    };

    // Xác định loại: thu nhập hay chi phí
    if (text.includes('thu nhập') || text.includes('thu nhập') || 
        text.includes('nhận được') || text.includes('lương') || 
        text.includes('tiền về') || text.includes('收入')) {
      data.type = 'income';
    }

    // Nếu là income tracking thì dùng tab Nhân bản
    if (data.type === 'income') {
      document.getElementById('sheetTab').value = 'income_tracking';
    } else {
      document.getElementById('sheetTab').value = 'expense_detail';
    }

    // Extract số tiền - nhiều cách diễn đạt khác nhau
    data.amount = this._extractAmount(text);

    // Xác định người trả: anh hoặc em
    if (text.includes('anh') && !text.includes('em')) {
      data.payer = 'anh';
    } else if (text.includes('em')) {
      data.payer = 'em';
    }

    // Extract danh mục / ghi chú
    data.category = this._extractCategory(text);
    data.note = this._extractNote(text);

    return data;
  },

  _extractAmount(text) {
    const vietnameseNumbers = {
      'không': 0, 'o': 0, 'ô': 0, 'Ơ': 0,
      'một': 1, 'mốt': 1, 'mo': 1, 'Môt': 1, 'mot': 1, 'môt': 1,
      'hai': 2, 'hai': 2, ' Hai': 2,
      'ba': 3, 'Ba': 3,
      'bốn': 4, 'bon': 4, 'tư': 4, 'tằm': 4, 'bon': 4,
      'năm': 5, 'năm': 5, 'nam': 5,
      'sáu': 6, 'sau': 6, 'Sáu': 6,
      'bảy': 7, 'bẩy': 7, 'bay': 7, 'Bảy': 7,
      'tám': 8, 'tam': 8, 'Tám': 8,
      'chín': 9, 'chin': 9, 'Chín': 9, 'ci:n': 9
    };

    // 1. Kiểm tra số tiếng Việt trước đơn vị
    for (const [word, num] of Object.entries(vietnameseNumbers)) {
      if (num > 0 && (text.includes(word + ' nghìn') || text.includes(word + 'k'))) {
        return num * 1000;
      }
      if (num > 0 && (text.includes(word + ' triệu') || text.includes(word + 'tr'))) {
        return num * 1000000;
      }
    }

    // 2. Lấy tất cả số trong text (ví dụ: "50", "95000")
    const numMatches = text.match(/(\d[\d.]*)/g);
    if (numMatches && numMatches.length > 0) {
      // Lấy số lớn nhất hợp lý (thường là số tiền)
      const nums = numMatches.map(n => parseFloat(n.replace(',', '')));
      
      // Tìm số trong khoảng hợp lý (1000 đến 10.000.000)
      const validNums = nums.filter(n => n >= 1000 && n <= 50000000);
      if (validNums.length > 0) {
        // Ưu tiên số tiền trong range phù hợp
        const best = validNums.find(n => n >= 5000);
        return best || Math.max(...nums);
      }
    }

    // 3. Xử lý "năm mươi" (50), "sáu trăm" (600)
    const tensWords = {
      'năm': 5, 'sáu': 6, 'bảy': 7, 'tám': 8, 'chín': 9,
      'hai': 2, 'ba': 3, 'tư': 4
    };
    const hundredsWords = { 'nghìn': 1000, 'triệu': 1000000, 'trăm': 100, 'tr': 100 };
    
    // Check pattern like "sáu trăm năm mươi nghìn"
    let compositeAmount = 0;
    let hasComposite = true;

    // "sáu trăm" or "sáu trăm năm mươi"
    for (const [hWord, hVal] of Object.entries(hundredsWords)) {
      if (text.includes(hWord)) {
        const idx = text.indexOf(hWord);
        const beforeText = text.substring(0, idx).trim();
        
        // Count numbers in the part before "trăm/nghìn/triệu"
        const smallNums = beforeText.match(/(hai|ba|bốn|năm|sáu|bảy|tám|chín|một|hai|ba|bon|nam|tau|bay|tam)/gi);
        if (smallNums) {
          let mult = 1;
          smallNums.forEach(w => {
            const wLower = w.toLowerCase();
            if (wLower.startsWith('sáu')) mult += 5;
            else if (wLower.startsWith('năm')) mult += 5;
            else if (wLower.startsWith('bảy')) mult += 7;
            else if (wLower.startsWith('tám')) mult += 8;
            else if (wLower.startsWith('chín')) mult += 9;
            else if (wLower.startsWith('hai')) mult += 2;
            else if (wLower.startsWith('ba')) mult += 3;
            else if (wLower.startsWith('bốn') || wLower.startsWith('bon')) mult += 4;
            else if (wLower.startsWith('mốt') || wLower.startsWith('mo')) mult += 1;
          });
          
          if (hVal === 1000000) return mult * hVal;
          if (hVal === 100) return mult * 100;
          if (hVal === 1000) return mult * 1000;
        }
      }
    }

    // "năm mươi nghìn" -> 50000
    for (const [tenWord, tenNum] of Object.entries(tensWords)) {
      if (text.includes(tenWord + ' mươi')) {
        const unitMatch = text.match(/mươi\s*(\d)?/);
        let base = tenNum * 10;
        if (unitMatch && unitMatch[1]) base += parseInt(unitMatch[1]);
        
        if (text.includes('nghìn')) return base * 1000;
        return base;
      }
    }

    return null;
  },

  _extractDate(text) {
    const today = new Date();
    const d = today.getDate();
    const m = today.getMonth() + 1;
    const vnToday = `${d}/${m}`;

    const datePatterns = {
      'hôm nay': vnToday,
      'nay': vnToday,
      'today': vnToday,
      'hôm qua': ` yesterday `,
    };

    for (const [pattern, value] of Object.entries(datePatterns)) {
      if (text.includes(pattern)) return value;
    }

    // Try to extract VN date format DD/MM
    const dateMatch = text.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/);
    if (dateMatch) {
      return `${parseInt(dateMatch[1])}/${parseInt(dateMatch[2])}`;
    }

    // Week patterns: "tuần 12 13"
    const weekMatch = text.match(/tuần\s*(\d+)\s*[-—\s]+\s*(\d+)/i);
    if (weekMatch) {
      return `${weekMatch[1]}-${weekMatch[2]}/12`;
    }

    // Month pattern: "tháng mười hai"
    const monthMap = {
      'mười một': 11, '11': 11, 'mười': 10, '10': 10,
      'chín': 9, '9': 9, 'tám': 8, '8': 8, 'bảy': 7, '7': 7,
      'sáu': 6, '6': 6, 'năm': 5, '5': 5, 'bốn': 4, '4': 4,
      'ba': 3, '3': 3, 'hai': 2, '2': 2, 'một': 1, '1': 1
    };
    const monthMatch = text.match(/tháng\s+(\w+)/);
    if (monthMatch && monthMap[monthMatch[1]]) {
      return `*/${monthMap[monthMatch[1]]}`;
    }

    return '';
  },

  _extractCategory(text) {
    const categories = {
      'mì': 'Mì cay', 'mie': 'Mì cay', 'mio': 'Mì cay',
      'bánh tiêu': 'Bánh tiêu', 'banh tieu': 'Bánh tiêu', 'banh': 'Bánh',
      'cơm tấm': 'Cơm tấm', 'com tam': 'Cơm tấm', 'com': 'Cơm',
      'hủ tíu': 'Hủ tiếu', 'hu tieu': 'Hủ tiếu',
      'xăng': 'Xăng', 'ga': 'Xăng', 'do': 'Xăng',
      'xiên': 'Xiên',
      'áo': 'Quần áo', 'quần': 'Quần áo',
      'triệt lông': 'Triệt lông', 'lông': 'Triệt lông',
      'sửa xe': 'Sửa xe', 'sua xe': 'Sửa xe',
      'tiền ăn': 'Tiền ăn', 'tien an': 'Tiền ăn',
      'ăn': 'Ăn', 'an': 'Ăn', 'eat': 'Ăn',
      'food': 'Ăn', 'bếp': 'Bếp', 'ks': 'Khách sạn',
      'mua áo': 'Mua áo',
      'uniqlo': 'Uniqlo', 'uniqlo cho em': 'Uniqlo cho em',
      'cho em triệt lông': 'Cho em triệt lông',
      'trả quỹ': 'Trả quỹ',
      'tiền chạy xe': 'Tiền chạy xe', 'ship': 'Ship',
      'tiền đưa mẹ': 'Đưa mẹ',
    };

    for (const [keyword, cat] of Object.entries(categories)) {
      if (text.includes(keyword)) return cat;
    }

    // Remove common words to get remaining as category
    const stopWords = ['đi', 'trả', 'anh', 'em', 'tiền', 'quỹ', 'hôm', 'nay', 'qna', 'vana', 'k', 'nghìn'];
    let cleaned = text;
    stopWords.forEach(w => cleaned = cleaned.replace(new RegExp(w, 'gi'), '').trim());
    if (cleaned.length > 0) return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);

    return '';
  },

  _extractNote(text) {
    // Keep it simple - use the same as category or empty
    return this._extractCategory(text);
  }
};

// Export for browser
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Parser;
}
