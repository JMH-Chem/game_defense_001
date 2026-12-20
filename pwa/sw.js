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

// 스타일시트의 @font-face 목록: 자리(글꼴·굵기·모양·글자 범위)와 파일 주소
function fontFaces(css, base) {
  const out = [];
  for (const m of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const body = m[1];
    const prop = (name) => ((body.match(new RegExp(`${name}\\s*:\\s*([^;]+)`)) || [])[1] || '').trim();
    const u = body.match(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/);
    if (u) out.push({ key: [prop('font-family'), prop('font-weight'), prop('font-style'), prop('unicode-range')].join('|'), url: new URL(u[1], base).href });
  }
  return out;
}

// 스타일시트 갱신. 글꼴 판이 바뀌었으면(파일 주소가 달라짐) 지금 캐시해 둔 글꼴과 같은 자리의
// 새 파일을 먼저 모두 받아 두고 나서 스타일시트를 바꿉니다. 하나라도 못 받으면 옛 스타일시트를
// 그대로 둬, 캐시 안의 스타일시트와 글꼴 파일이 늘 짝이 맞게 합니다 (오프라인 대비).
async function refreshFontCss(cache, req) {
  const res = await fetch(req);
  if (!res || !res.ok) return res;
  const text = await res.clone().text();
  const old = await cache.match(req);
  const oldText = old && old.type !== 'opaque' ? await old.text() : null;
  if (oldText !== null && oldText !== text) {
    const cached = new Set((await cache.keys()).map((k) => k.url));
    const oldByKey = new Map(fontFaces(oldText, req.url).map((f) => [f.key, f.url]));
    const need = fontFaces(text, req.url).filter((f) => cached.has(oldByKey.get(f.key)) && !cached.has(f.url)).map((f) => f.url);
    try {
      await Promise.all(need.map(async (u) => {
        const r = await fetch(u, { mode: 'cors' });
        if (!r.ok) throw new Error(`${u} ${r.status}`);
        await cache.put(u, r);
      }));
    } catch (e) {
      return res; // 다음 실행 때 다시 시도
    }
  }
  await cache.put(req, res.clone());
  await pruneFonts(cache);
  return res;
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
      const refresh = (isCss ? refreshFontCss(cache, req) : fetch(req).then(async (res) => {
        if (res && res.ok) await cache.put(req, res.clone());
        return res;
      })).catch(() => null);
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
