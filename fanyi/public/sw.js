const SHELL_CACHE = 'fanyi-shell-v2';
const TESSERACT_CACHE = 'fanyi-tesseract-v1';

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.json',
  '/apple-touch-icon.png',
  '/icons/icon.svg',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

const TESSERACT_LANG_ASSETS = [
  'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
  'https://cdn.jsdelivr.net/npm/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz',
  'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
];

function isTesseractAsset(url) {
  if (url.hostname !== 'cdn.jsdelivr.net') return false;
  return (
    url.pathname.includes('tesseract.js') ||
    url.pathname.includes('@tesseract.js-data') ||
    url.pathname.endsWith('.traineddata.gz')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([SHELL_CACHE, TESSERACT_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !validCaches.has(key)).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CACHE_TESSERACT_LANGS') {
    event.waitUntil(
      caches.open(TESSERACT_CACHE).then((cache) =>
        Promise.all(
          TESSERACT_LANG_ASSETS.map(async (assetUrl) => {
            const existing = await cache.match(assetUrl);
            if (existing) return;
            try {
              const res = await fetch(assetUrl, { mode: 'cors' });
              if (res.ok) {
                await cache.put(assetUrl, res);
              }
            } catch {
              // 网络不可用时忽略，等待下次联网补齐
            }
          })
        )
      )
    );
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // 非 GET 请求与翻译 API 请求绝不走缓存
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/api/') || url.pathname === '/sw.js')
  ) {
    return;
  }

  // Tesseract 脚本、WASM 核心与语言包：Cache-First
  if (isTesseractAsset(url)) {
    event.respondWith(
      caches.open(TESSERACT_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;

        const response = await fetch(request);
        if (response && response.ok) {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })
    );
    return;
  }

  // 页面外壳：Cache-First + 后台静默更新，二次打开秒开
  if (url.origin === self.location.origin) {
    const networkPromise = fetch(request)
      .then(async (response) => {
        if (response && response.ok) {
          const cache = await caches.open(SHELL_CACHE);
          await cache.put(request, response.clone());
        }
        return response;
      })
      .catch(() => null);

    event.waitUntil(networkPromise);

    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) {
          return cached;
        }

        const networkResponse = await networkPromise;
        if (networkResponse) return networkResponse;

        if (request.mode === 'navigate') {
          const fallback = await cache.match('/index.html');
          if (fallback) return fallback;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      })
    );
  }
});
