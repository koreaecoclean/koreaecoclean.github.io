/*
   1번 사이트(견적서 · 계약서) service worker — v2.27.0
   이 폴더 안의 화면(quote/)만 다룹니다. 코드·사진은 /app/ 에서 그때그때 받아 옵니다.
   HTML · JS · CSS 는 network first — 배포가 바로 닿게. 사진·아이콘만 cache first.
*/
const CACHE_VERSION = 'v2.27.0-quote';
const CACHE_NAME = `kec-quote-${CACHE_VERSION}`;
const PRECACHE = ['./', './index.html', './quote.js', './quote.css', './manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => null)),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith('kec-quote-') && key !== CACHE_NAME).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

const NETWORK_FIRST_EXT = /\.(?:html?|js|mjs|css|json|webmanifest)$/i;
function isAppCode(request) {
  if (request.mode === 'navigate') return true;
  const url = new URL(request.url);
  if (url.pathname.endsWith('/')) return true;
  return NETWORK_FIRST_EXT.test(url.pathname);
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response && response.ok && request.url.startsWith(self.location.origin)) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      return new Response('<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;padding:24px">오프라인입니다. 연결 후 다시 시도해 주세요.</p>', {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok && request.url.startsWith(self.location.origin)) cache.put(request, response.clone());
    return response;
  } catch (error) {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(isAppCode(request) ? networkFirst(request) : cacheFirst(request));
});
