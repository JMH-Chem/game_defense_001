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
const FONT_CSS_HOST = 'fonts.googleapis.com';
const FONT_FILE_HOST = 'fonts.gstatic.com';

// 리디렉트를 거친 응답은 페이지 이동에 쓰면 네트워크 오류가 나므로 새 응답으로 감쌈
// (/index.html → / 로 돌려보내는 호스트 대비)
function unredirect(res) {
  if (!res || !res.redirected) return res;
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

// 글꼴 캐시 정리: 캐시된 스타일시트들이 가리키는 글꼴 파일만 남깁니다.
// (개수로 자르면 한 화면에 쓰는 글꼴 조각 수십 개와 스타일시트가 밀려나 오프라인 글꼴이 사라짐)
async function pruneFonts(cache) {
  const keys = await cache.keys();
  const used = new Set();
  for (const k of keys) {
    if (new URL(k.url).hostname !== FONT_CSS_HOST) continue;
    const res = await cache.match(k);
    if (!res || res.type === 'opaque') return; // 내용을 읽을 수 없으면 아무것도 지우지 않음
    const text = await res.text();
    for (const m of text.matchAll(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/g)) used.add(new URL(m[1], k.url).href);
  }
  if (!used.size) return;
  await Promise.all(keys.filter((k) => new URL(k.url).hostname === FONT_FILE_HOST && !used.has(k.url)).map((k) => cache.delete(k)));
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

  // 글꼴 (오프라인이고 캐시에도 없으면 시스템 글꼴로 대체됨)
  //  · 스타일시트: 캐시 먼저 보여주고 뒤에서 갱신한 뒤, 더 이상 안 쓰는 글꼴 파일을 정리
  //  · 글꼴 파일: 주소마다 내용이 바뀌지 않으므로 캐시에 있으면 그대로
  if (url.hostname === FONT_CSS_HOST || url.hostname === FONT_FILE_HOST) {
    const isCss = url.hostname === FONT_CSS_HOST;
    event.respondWith((async () => {
      const cache = await caches.open(FONT_CACHE);
      const hit = await cache.match(req);
      if (hit && !isCss) return hit;
      const refresh = fetch(req).then(async (res) => {
        if (res && res.ok) {
          await cache.put(req, res.clone());
          if (isCss) await pruneFonts(cache);
        }
        return res;
      }).catch(() => null);
      if (hit) { event.waitUntil(refresh); return hit; }
      return (await refresh) || new Response('', { status: 504, statusText: 'offline' });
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
