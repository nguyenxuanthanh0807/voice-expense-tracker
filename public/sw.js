// =====================================================
// Service Worker — cache giao diện để mở nhanh / cài như app
// API luôn gọi mạng (không cache) để dữ liệu không bị cũ
// =====================================================

// Khi sửa JS/CSS: tăng số này VÀ `?v=` trong views/*.ejs để tránh cache cũ.
const CACHE = 'vet-v59';
const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/shared/week.js?v=1',
  '/shared/format.js?v=1',
  '/js/parser.js?v=30',
  '/js/recognition.js?v=28',
  '/js/recognition-server.js?v=1',
  '/js/ui-table.js?v=2',
  '/js/ui-form.js?v=2',
  '/js/ui-history.js?v=2',
  '/js/ui-submit.js?v=1',
  '/js/ui.js?v=41',
  '/js/stats-core.js?v=2',
  '/js/stats-render.js?v=1',
  '/js/stats-goals.js?v=1',
  '/js/stats-goal-form.js?v=1',
  '/js/stats-goal-popups.js?v=1',
  '/js/stats-main.js?v=1',
  '/js/nav.js?v=1',
  '/js/sheets.js?v=2',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(PRECACHE).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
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
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then(r => r || caches.match('/dashboard')))
    );
    return;
  }

  // Tài nguyên tĩnh: cache trước, cập nhật ngầm
  event.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
