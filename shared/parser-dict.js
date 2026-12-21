// =====================================================
// PARSER-DICT — danh mục + sửa lỗi nhận diện giọng nói hay gặp
// MODULE DÙNG CHUNG: browser window.ParserDict + test Node (require)
// =====================================================
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ParserDict = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CATEGORY_RULES = [
    { re: /mì cay|mi cay|mỳ cay/, name: 'Mì cay' },
    { re: /bánh tiêu|banh tieu/, name: 'Bánh tiêu' },
    { re: /cơm tấm|com tam/, name: 'Cơm tấm' },
    { re: /hủ tíu|hu tieu|hủ tiếu/, name: 'Hủ tiếu' },
    { re: /bánh mì|banh mi/, name: 'Bánh mì' },
    { re: /cà phê|ca phe|coffee|cafe/, name: 'Cà phê' },
    { re: /trà sữa|tra sua/, name: 'Trà sữa' },
    { re: /xăng|đổ xăng|do xang/, name: 'Xăng' },
    { re: /gửi xe|giu xe|trông xe/, name: 'Gửi xe' },
    { re: /sửa xe|sua xe/, name: 'Sửa xe' },
    { re: /tiền ăn|tien an/, name: 'Tiền ăn' },
    { re: /đi chợ|di cho/, name: 'Đi chợ' },
    { re: /quần áo|áo quần|mua áo|uniqlo/, name: 'Quần áo' },
    { re: /triệt lông|triet long/, name: 'Triệt lông' },
    { re: /khách sạn|khach san|\bks\b/, name: 'Khách sạn' },
    { re: /chạy xe|chay xe|ship|chạy ship/, name: 'Chạy xe' },
    { re: /tiền nhà|tiền trọ|tiền phòng/, name: 'Tiền nhà' },
    { re: /tiền điện|tiền nước|điện nước/, name: 'Điện nước' },
    { re: /đưa mẹ|cho mẹ/, name: 'Đưa mẹ' },
    { re: /cắt tóc|cat toc/, name: 'Cắt tóc' },
    { re: /thuốc|thuoc/, name: 'Thuốc' },
    { re: /ăn sáng|an sang/, name: 'Ăn sáng' },
    { re: /ăn trưa|an trua/, name: 'Ăn trưa' },
    { re: /ăn tối|an toi/, name: 'Ăn tối' }
  ];

  // [từ đúng, ...các biến thể hay bị nghe nhầm]
  const CORRECTIONS = [
    ['xăng', 'xang', 'sang', 'săng', 'xàng', 'xắng'],
    ['đổ xăng', 'do xang', 'đổ sang', 'do sang', 'đổ sáng', 'do sáng'],
    ['cơm tấm', 'com tam', 'cơm tâm', 'cơm tám', 'cơm tắm'],
    ['mì cay', 'mi cay', 'mì cai', 'mỳ cay', 'mi cai', 'mì kai'],
    ['bánh mì', 'banh mi', 'bánh mỳ', 'bánh mí', 'banh my'],
    ['bánh tiêu', 'banh tieu', 'bánh tiều'],
    ['cà phê', 'ca phe', 'cà phé', 'cafe', 'cà fê', 'ca fê'],
    ['trà sữa', 'tra sua', 'trà sua', 'trà sửa'],
    ['hủ tiếu', 'hu tiu', 'hủ tíu', 'hũ tiếu', 'hủ tiêu'],
    ['gửi xe', 'gui xe', 'gởi xe', 'gửi se'],
    ['sửa xe', 'sua xe', 'sữa xe'],
    ['tiền ăn', 'tien an'],
    ['đi chợ', 'di cho'],
    ['quần áo', 'quan ao'],
    ['khách sạn', 'khach san'],
    ['tiền nhà', 'tien nha'],
    ['tiền trọ', 'tien tro'],
    ['tiền phòng', 'tien phong'],
    ['tiền điện', 'tien dien'],
    ['cắt tóc', 'cat toc'],
    ['thuốc', 'thuoc'],
    ['ăn sáng', 'an sang'],
    ['ăn trưa', 'an trua'],
    ['ăn tối', 'an toi'],
    ['đưa mẹ', 'dua me'],
    ['triệt lông', 'triet long'],
    ['chạy ship', 'chay ship', 'chạy síp'],
    ['nghìn', 'nghin', 'nghĩn'],
    ['triệu', 'trieu'],
    ['hôm nay', 'hom nay'],
    ['hôm qua', 'hom qua'],
    ['hôm kia', 'hom kia']
  ];

  return { CATEGORY_RULES, CORRECTIONS };
});
