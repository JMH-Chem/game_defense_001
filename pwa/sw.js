// ─────────────────────────────────────────────────────────────
//  등불 수호자 서비스 워커 — tools/build.js가 버전과 사전 캐시 목록을 채웁니다.
//  · 앱 파일은 설치 시 전부 캐시 → 오프라인에서도 실행
//  · 새 버전은 '대기' 상태로 두고, 플레이어가 업데이트를 누를 때만 교체
//    (전투 도중 갑자기 새로고침되지 않도록)
// ─────────────────────────────────────────────────────────────
'use strict';
const VERSION = '__APP_VERSION__';
const PREFIX = 'lantern-keeper-';
const APP_CACHE = `${PREFIX}app-${VERSION}`;
const FONT_CACHE = `${PREFIX}fonts`;
const PRECACHE = __PRECACHE__;
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(APP_CACHE).then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== APP_CACHE && k !== FONT_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data && event.data.type === 'GET_VERSION' && event.source) event.source.postMessage({ type: 'VERSION', version: VERSION });
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 글꼴: 캐시 먼저 보여주고 뒤에서 갱신 (오프라인이면 캐시, 없으면 시스템 글꼴로 대체됨)
  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith((async () => {
      const cache = await caches.open(FONT_CACHE);
      const hit = await cache.match(req);
      const net = fetch(req).then((res) => { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; }).catch(() => null);
      return hit || (await net) || new Response('', { status: 504, statusText: 'offline' });
    })());
    return;
  }
  if (url.origin !== self.location.origin) return;

  // 페이지 이동: 언제나 캐시된 앱 셸 (쿼리·해시와 무관)
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(APP_CACHE);
      return (await cache.match('./index.html')) || (await cache.match('./')) || fetch(req);
    })());
    return;
  }

  // 그 밖의 같은 출처 파일: 캐시 우선, 없으면 네트워크에서 받아 캐시
  event.respondWith((async () => {
    const cache = await caches.open(APP_CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
    return res;
  })());
});
