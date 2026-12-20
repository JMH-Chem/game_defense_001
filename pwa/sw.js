// ─────────────────────────────────────────────────────────────
//  등불 수호자 서비스 워커 — tools/build.js가 버전과 사전 캐시 목록을 채웁니다.
//  · 앱 파일은 설치 시 전부 캐시 → 오프라인에서도 실행
//  · 새 버전은 '대기' 상태로 두고, 플레이어가 업데이트를 누를 때만 교체
//    (전투 도중 갑자기 새로고침되지 않도록)
// ─────────────────────────────────────────────────────────────
'use strict';
const VERSION = '__APP_VERSION__';
// 같은 도메인에 다른 배포가 있어도 서로의 캐시를 지우지 않도록 범위 경로를 이름에 넣음
const PREFIX = `lantern-keeper-${new URL(self.registration.scope).pathname}-`;
const APP_CACHE = `${PREFIX}app-${VERSION}`;
const FONT_CACHE = `${PREFIX}fonts`;
const PRECACHE = __PRECACHE__;
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const FONT_CACHE_MAX = 40;

// 리디렉트를 거친 응답은 페이지 이동에 쓰면 네트워크 오류가 나므로 새 응답으로 감쌈
// (/index.html → / 로 돌려보내는 호스트 대비)
function unredirect(res) {
  if (!res || !res.redirected) return res;
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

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
      const net = fetch(req).then(async (res) => {
        if (res && res.ok) {
          await cache.put(req, res.clone());
          const keys = await cache.keys();
          for (const k of keys.slice(0, Math.max(0, keys.length - FONT_CACHE_MAX))) await cache.delete(k);
        }
        return res;
      }).catch(() => null);
      return hit || (await net) || new Response('', { status: 504, statusText: 'offline' });
    })());
    return;
  }
  if (url.origin !== self.location.origin) return;

  // 페이지 이동: 언제나 캐시된 앱 셸 (쿼리·해시와 무관)
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(APP_CACHE);
      const hit = await cache.match('./');
      if (hit) return unredirect(hit);
      const res = await fetch(req);
      if (res && res.ok) cache.put('./', unredirect(res.clone()));
      return res;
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
