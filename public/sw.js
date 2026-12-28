// =====================================================
// Service Worker — cache giao diện để mở nhanh / cài như app
// API luôn gọi mạng (không cache) để dữ liệu không bị cũ.
//
// Chỉ cache response OK (không cache trang/asset lỗi).
// Bản mới chờ người dùng bấm "Tải lại" (tránh trộn JS cũ/mới).
// =====================================================

// Khi sửa JS/CSS: tăng số này VÀ `?v=` trong views/*.ejs để tránh cache cũ.
// Kiểm tra tự động: npm run check:assets
const CACHE = 'vet-v76';
const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/shared/week.js?v=1',
  '/shared/format.js?v=1',
  '/shared/net.js?v=1',
  '/shared/parser-dict.js?v=1',
  '/shared/parser-amount.js?v=1',
  '/js/parser.js?v=32',
  '/js/audio-process.js?v=1',
  '/js/recognition.js?v=31',
  '/js/recognition-server.js?v=5',
  '/js/ui-draft.js?v=1',
  '/js/ui-table.js?v=3',
  '/js/ui-form.js?v=11',
  '/js/ui-history-filter.js?v=1',
  '/js/ui-category.js?v=2',
  '/js/ui-history.js?v=7',
  '/js/ui-edit.js?v=3',
  '/js/ui-clear.js?v=1',
  '/js/ui-share.js?v=1',
  '/js/ui-help.js?v=2',
  '/js/ui-submit.js?v=6',
  '/js/ui.js?v=43',
  '/js/stats-core.js?v=4',
  '/js/stats-render.js?v=3',
  '/js/stats-goals.js?v=1',
  '/js/stats-goal-form.js?v=1',
  '/js/stats-goal-popups.js?v=1',
  '/js/stats-main.js?v=2',
  '/js/nav.js?v=1',
  '/js/sheets.js?v=5',
  '/js/sw-register.js?v=1',
  '/vendor/chart.umd.min.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(PRECACHE))
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // API: luôn online

  // Trang HTML: ưu tiên mạng, mất mạng thì lấy bản cache
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req)
          .then(r => r || caches.match('/dashboard') || caches.match('/'))
          .then(r => r || new Response('Mất kết nối mạng.', {
            status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          })))
    );
    return;
  }

  // Tài nguyên tĩnh: cache trước, cập nhật ngầm (chỉ cache response OK)
  event.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached || new Response('', { status: 504, statusText: 'Offline' }));
      return cached || network;
    })
  );
});
