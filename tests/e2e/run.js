#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  브라우저 e2e 테스트 (Playwright · Chromium)
//    npm run e2e
//  빌드한 웹 앱을 GitHub Pages처럼 하위 경로(/lantern-keeper/)로 띄우고
//  설치 가능 여부, 오프라인 실행, 업데이트 흐름, 실제 플레이를 확인합니다.
// ─────────────────────────────────────────────────────────────
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { buildAll, VERSION, swBuildId, writeServiceWorker } = require('../../tools/build');

const BASE_PATH = '/lantern-keeper/';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain',
};

const results = [];
async function check(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ok    ${name} (${Date.now() - t0}ms)`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`  FAIL  ${name}\n        ${String(e && e.stack || e).split('\n').slice(0, 4).join('\n        ')}`);
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// 정적 서버: root를 바꿔 끼워 '새 배포'를 흉내낼 수 있게
function startServer() {
  const state = { root: null, lastSw: 0 };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith(BASE_PATH)) { res.writeHead(404); res.end('not found'); return; }
    let rel = decodeURIComponent(url.pathname.slice(BASE_PATH.length));
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    if (rel === 'sw.js') state.lastSw = Date.now();
    const file = path.join(state.root, rel);
    if (!file.startsWith(state.root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, state, port: server.address().port })));
}

// 어떤 단계가 멈춰도 테스트 전체가 끝없이 기다리지 않도록
function within(ms, promise, what) {
  let timer;
  return Promise.race([promise, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`${what}: ${ms}ms 안에 끝나지 않음`)), ms); })])
    .finally(() => clearTimeout(timer));
}

// 가짜 Google Fonts: 네트워크와 상관없이 같은 결과가 나오도록 스타일시트와 글꼴 파일을 흉내냅니다.
// 실제처럼 글꼴 조각이 많게(60개) 만들어, 캐시 정리가 쓰는 글꼴까지 지우지 않는지 확인합니다.
const FAKE_FONT_FILES = 60;
// rev: 스타일시트가 가리키는 글꼴 판, fail: 받지 못하게 할 판, offline: 오프라인 흉내 (가짜 응답도 끊음)
const fontState = { rev: 'v1', fail: null, offline: false };
const fontUrl = (rev, i) => `https://fonts.gstatic.com/s/e2e/${rev}/${i}.woff2`;
function fakeFontCss(rev) {
  let css = '';
  for (let i = 0; i < FAKE_FONT_FILES; i++) {
    // 사용하지 않는 사설 영역 글자만 지정해, 브라우저가 스스로 내려받지는 않게 함
    css += `@font-face { font-family: 'E2E Font'; src: url(${fontUrl(rev, i)}) format('woff2'); unicode-range: U+${(0xE000 + i).toString(16).toUpperCase()}; }\n`;
  }
  return css;
}
async function routeFakeFonts(ctx) {
  const cors = { 'Access-Control-Allow-Origin': '*' };
  await ctx.route('https://fonts.googleapis.com/**', (route) => {
    if (fontState.offline) return route.abort('internetdisconnected');
    return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'text/css; charset=utf-8' }, body: fakeFontCss(fontState.rev) });
  });
  await ctx.route('https://fonts.gstatic.com/**', (route) => {
    if (fontState.offline) return route.abort('internetdisconnected');
    if (fontState.fail && route.request().url().includes(`/e2e/${fontState.fail}/`)) return route.fulfill({ status: 503, headers: cors, body: '' });
    return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'font/woff2' }, body: 'x' });
  });
}
const fontCacheUrls = (page) => page.evaluate(async () => {
  const name = (await caches.keys()).find((k) => k.startsWith('lantern-keeper-') && k.endsWith('-fonts'));
  return name ? (await (await caches.open(name)).keys()).map((r) => r.url) : [];
});
// 캐시된 스타일시트가 가리키는 글꼴 판 (v1/v2)
const cachedCssRev = (page) => page.evaluate(async () => {
  const name = (await caches.keys()).find((k) => k.startsWith('lantern-keeper-') && k.endsWith('-fonts'));
  if (!name) return null;
  const cache = await caches.open(name);
  const key = (await cache.keys()).find((r) => r.url.startsWith('https://fonts.googleapis.com/'));
  const m = key && (await (await cache.match(key)).text()).match(/\/e2e\/(v\d)\//);
  return m ? m[1] : null;
});
const countRev = (urls, rev) => urls.filter((u) => u.includes(`/e2e/${rev}/`)).length;
async function waitFor(fn, ms = 10000) {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v || Date.now() - t0 > ms) return v; await new Promise((r) => setTimeout(r, 200)); }
}

function pngSize(buf) { return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }; }

// 브라우저 설치 창(설치 버튼)이 뜨기 위한 매니페스트 조건.
// 최신 Chrome은 어떤 사이트든 '바로가기'로 설치할 수 있어서 CDP의
// getInstallabilityErrors가 항상 빈 목록을 돌려주므로, 조건을 직접 검사합니다.
const INSTALLABLE_DISPLAY = ['fullscreen', 'standalone', 'minimal-ui', 'window-controls-overlay'];
function installProblems(m, manifestUrl) {
  const out = [];
  if (!m.name && !m.short_name) out.push('name/short_name 없음');
  const displays = [m.display, ...(m.display_override || [])];
  if (!displays.some((d) => INSTALLABLE_DISPLAY.includes(d))) out.push(`설치형 표시 모드가 아님 (${displays.join(',')})`);
  const start = new URL(m.start_url || '.', manifestUrl);
  const scope = new URL(m.scope || '.', start);
  if (start.origin !== new URL(manifestUrl).origin) out.push('start_url이 다른 출처');
  if (!start.href.startsWith(scope.href)) out.push('start_url이 scope 밖');
  const anyPng = (m.icons || []).filter((i) => i.type === 'image/png' && (i.purpose || 'any').split(' ').includes('any'));
  for (const size of ['192x192', '512x512']) if (!anyPng.some((i) => i.sizes.split(' ').includes(size))) out.push(`${size} 일반 PNG 아이콘 없음`);
  if (!(m.icons || []).some((i) => (i.purpose || '').split(' ').includes('maskable'))) out.push('마스크형 아이콘 없음');
  if (!m.background_color || !m.theme_color) out.push('background_color/theme_color 없음');
  return out;
}

// 폰트 CDN을 못 쓰는 환경(오프라인 단계 등)의 글꼴 오류는 게임 결함이 아니므로 제외
function watchErrors(page, bag) {
  page.on('pageerror', (e) => bag.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const loc = (m.location() && m.location().url) || '';
    if (/fonts\.(googleapis|gstatic)\.com/.test(loc) || /fonts\.(googleapis|gstatic)\.com/.test(m.text())) return;
    bag.push(`console: ${m.text()} @ ${loc}`);
  });
}

async function startBattle(page) {
  await page.click('#btn-play');
  await page.waitForSelector('#scr-stages:not([hidden])');
  await page.click('#btn-start');
  await page.waitForSelector('#scr-game:not([hidden])');
  await page.evaluate(() => { LK.UI.endCoach(); });
  await page.keyboard.press('1');
  const box = await page.$eval('#game-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await page.mouse.click(box.x + (3.5 / 20) * box.w, box.y + (3.5 / 12) * box.h);
  await page.keyboard.press('n');
  await page.waitForTimeout(1200);
  return page.evaluate(() => ({ towers: LK.App.game.towers.length, wave: LK.App.game.wave, state: LK.App.game.state }));
}

(async () => {
  console.log(`e2e — 등불 수호자 v${VERSION}`);
  let built;
  await check('빌드: 웹 앱·단일 파일·릴리즈 첨부 파일', async () => {
    built = buildAll({ release: true });
    for (const f of ['index.html', 'manifest.webmanifest', 'sw.js', 'icons/icon-512.png', 'icons/maskable-512.png']) assert(fs.existsSync(path.join(built.site, f)), `dist/site/${f} 없음`);
    const rel = fs.readdirSync(built.release);
    for (const f of [`lantern-keeper-v${VERSION}.html`, `lantern-keeper-v${VERSION}-web.zip`, 'SHA256SUMS.txt']) assert(rel.includes(f), `릴리즈 파일 ${f} 없음`);
    try {
      const listing = execFileSync('unzip', ['-l', path.join(built.release, `lantern-keeper-v${VERSION}-web.zip`)]).toString();
      assert(listing.includes(`lantern-keeper-v${VERSION}/sw.js`) && listing.includes(`lantern-keeper-v${VERSION}/index.html`), 'zip 안에 웹 앱 파일이 없음');
      execFileSync('unzip', ['-tq', path.join(built.release, `lantern-keeper-v${VERSION}-web.zip`)]);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e; // unzip이 없는 환경이면 건너뜀
    }
  });
  if (!built) { process.exitCode = 1; return; }
  const precache = JSON.parse(fs.readFileSync(path.join(built.site, 'sw.js'), 'utf8').match(/const PRECACHE = (\[[\s\S]*?\]);/)[1]);

  const { server, state, port } = await startServer();
  try {

  state.root = built.site;
  const base = `http://localhost:${port}${BASE_PATH}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-e2e-'));
  // 영구 프로필: 시크릿 창에서는 설치 가능 판정이 'in-incognito' 오류를 내므로
  const ctx = await chromium.launchPersistentContext(profile, { viewport: { width: 1366, height: 768 } });
  const page = ctx.pages()[0] || await ctx.newPage();
  const errors = [];
  watchErrors(page, errors);
  const cdp = await ctx.newCDPSession(page);
  await routeFakeFonts(ctx);

  try {
    await check('하위 경로에서 첫 실행 · 버전 표시', async () => {
      await page.goto(base);
      await page.waitForSelector('#btn-play');
      const v = await page.textContent('#app-version');
      assert(v.trim() === `v${VERSION}`, `버전 표시가 '${v}'`);
      assert(await page.evaluate(() => PWA.enabled), 'PWA가 켜지지 않음');
    });

    await check('매니페스트: 파싱 오류 없음 · 설치 조건 · 아이콘 실제 크기', async () => {
      const { errors: mErr, data, manifest: computed } = await cdp.send('Page.getAppManifest');
      assert(!mErr.length, `매니페스트 오류: ${JSON.stringify(mErr)}`);
      const m = JSON.parse(data);
      for (const k of ['name', 'short_name', 'start_url', 'display', 'icons', 'theme_color', 'background_color']) assert(m[k], `${k} 없음`);
      for (const icon of m.icons.filter((i) => i.type === 'image/png')) {
        const res = await page.request.get(new URL(icon.src, base).href);
        assert(res.ok(), `${icon.src} ${res.status()}`);
        const { w, h } = pngSize(await res.body());
        assert(`${w}x${h}` === icon.sizes, `${icon.src} 실제 ${w}x${h}, 선언 ${icon.sizes}`);
      }
      const problems = installProblems(m, new URL('manifest.webmanifest', base).href);
      assert(!problems.length, `설치 조건 미충족: ${problems.join(', ')}`);
      // 앱 id가 배포 경로(start_url)여야 같은 도메인의 다른 배포와 섞이지 않음
      // ("id": "./"는 도메인 루트로 계산되어 충돌)
      const appId = computed && computed.id;
      assert(appId === base, `앱 id가 ${appId} (기대: ${base})`);
    });

    await check('서비스 워커가 페이지를 제어하고 앱 파일을 캐시', async () => {
      await within(20000, page.evaluate(() => navigator.serviceWorker.ready.then(() => true)), '서비스 워커 준비');
      await page.reload();
      await page.waitForSelector('#btn-play');
      assert(await page.evaluate(() => !!navigator.serviceWorker.controller), '서비스 워커가 페이지를 제어하지 않음');
      const c = await page.evaluate(async () => {
        const keys = await caches.keys();
        const app = keys.find((k) => k.startsWith('lantern-keeper-') && k.includes('-app-'));
        const urls = app ? (await (await caches.open(app)).keys()).map((r) => r.url) : [];
        return { keys, app, urls };
      });
      // 캐시 이름에 배포 경로가 들어가, 같은 도메인의 다른 배포와 캐시를 지우지 않음
      assert(c.app && c.app.includes(BASE_PATH), `앱 캐시 이름 ${JSON.stringify(c.keys)}`);
      for (const p of precache) assert(c.urls.includes(new URL(p, base).href), `${p}가 캐시되지 않음`);
      assert(!c.urls.includes(new URL('index.html', base).href), 'index.html이 따로 캐시됨');
    });

    await check('글꼴 캐시: 쓰는 글꼴은 모두 남기고, 안 쓰게 된 글꼴만 정리', async () => {
      // 이 페이지가 글꼴 파일을 모두 요청한 것처럼 (서비스 워커를 거쳐) 받아 둠
      await page.evaluate(async (urls) => { await Promise.all(urls.map((u) => fetch(u, { mode: 'cors' }))); }, Array.from({ length: FAKE_FONT_FILES }, (_, i) => fontUrl('v1', i)));
      for (let i = 0; i < 2; i++) { await page.reload(); await page.waitForSelector('#btn-play'); }
      await page.waitForTimeout(500);
      let urls = await fontCacheUrls(page);
      assert(urls.some((u) => u.startsWith('https://fonts.googleapis.com/')), '스타일시트가 글꼴 캐시에 없음');
      const v1 = urls.filter((u) => u.includes('/e2e/v1/')).length;
      assert(v1 === FAKE_FONT_FILES, `글꼴 파일 ${v1}/${FAKE_FONT_FILES}개만 캐시됨`);
      // 글꼴 판이 v2로 바뀌었는데 새 파일을 받지 못하면: 옛 스타일시트와 옛 파일을 그대로 둠
      fontState.rev = 'v2';
      fontState.fail = 'v2';
      await page.reload();
      await page.waitForSelector('#btn-play');
      await page.waitForTimeout(1500);
      urls = await fontCacheUrls(page);
      assert(await cachedCssRev(page) === 'v1' && countRev(urls, 'v1') === FAKE_FONT_FILES, `새 판을 못 받았는데 캐시가 바뀜 (스타일시트 ${await cachedCssRev(page)}, v1 파일 ${countRev(urls, 'v1')}개)`);
      // 받을 수 있게 되면: 같은 자리의 새 파일을 모두 받은 뒤 스타일시트를 바꾸고, 옛 파일은 정리
      fontState.fail = null;
      await page.reload();
      await page.waitForSelector('#btn-play');
      await waitFor(async () => (await cachedCssRev(page)) === 'v2' && countRev(await fontCacheUrls(page), 'v1') === 0);
      urls = await fontCacheUrls(page);
      assert(await cachedCssRev(page) === 'v2', '새 판 스타일시트로 바뀌지 않음');
      assert(countRev(urls, 'v2') === FAKE_FONT_FILES, `새 판 글꼴 파일 ${countRev(urls, 'v2')}/${FAKE_FONT_FILES}개만 캐시됨 (다음 오프라인 실행에서 글꼴이 빠짐)`);
      assert(countRev(urls, 'v1') === 0, '안 쓰는 옛 글꼴 파일이 남음');
    });

    await check('오프라인에서 실행하고 전투 시작', async () => {
      await ctx.setOffline(true);
      fontState.offline = true; // 가짜 글꼴 응답도 끊어, 캐시에서만 읽히는지 확인
      try {
        await page.reload();
        await page.waitForSelector('#btn-play');
        // 글꼴 스타일시트도 캐시에서 읽힘 (오프라인에서도 같은 글꼴)
        const fontsCss = await page.evaluate(() => [...document.styleSheets].some((s) => {
          try { return s.href && s.href.startsWith('https://fonts.googleapis.com/') && s.cssRules.length > 0; } catch (e) { return false; }
        }));
        assert(fontsCss, '오프라인에서 글꼴 스타일시트를 불러오지 못함');
        const r = await startBattle(page);
        assert(r.towers >= 1 && r.wave >= 1 && r.state === 'running', `오프라인 전투 상태 ${JSON.stringify(r)}`);
      } finally {
        fontState.offline = false;
        await ctx.setOffline(false);
      }
    });

    await check('새 배포 → 업데이트 배너 → 누르면 새 버전으로 전환 (다른 창은 알림만)', async () => {
      await page.goto(base);
      await page.waitForSelector('#btn-play');
      // 같은 앱을 연 두 번째 창
      const other = await ctx.newPage();
      watchErrors(other, errors);
      await other.goto(base);
      await other.waitForSelector('#btn-play');
      const isNew = (p) => p.evaluate(() => !!document.querySelector('meta[name="e2e-build"]'));
      // 크롬은 페이지 이동 2~3초 뒤 스스로 sw.js를 다시 확인합니다. 그런 확인이 모두 '새 배포' 전에
      // 끝나도록(마지막 이동과 마지막 sw.js 요청 뒤 4초간 조용할 때까지) 기다려야, 아래에서 새 버전을
      // 찾는 것이 앱 자신의 확인(창으로 돌아올 때)임을 보장할 수 있음
      const navDone = Date.now();
      while (Date.now() - Math.max(navDone, state.lastSw) < 4000 && Date.now() - navDone < 20000) await page.waitForTimeout(100);
      try {
        // dist/site를 복사해 index.html만 바꾼 '새 배포'를 만든다. 빌드 도구로 sw.js를 다시 써서
        // 버전 번호를 안 올려도 내용 해시로 새 서비스 워커가 되는지까지 확인
        const next = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-next-'));
        fs.cpSync(built.site, next, { recursive: true });
        const html = fs.readFileSync(path.join(next, 'index.html'), 'utf8').replace('<head>', '<head>\n<meta name="e2e-build" content="next">');
        fs.writeFileSync(path.join(next, 'index.html'), html);
        const { buildId } = writeServiceWorker(next);
        assert(buildId !== swBuildId(built.site), '내용이 바뀌었는데 빌드 id가 그대로');
        state.root = next;
        // 앱으로 돌아온 것처럼 (앱이 실제로 새 버전을 확인하는 방식)
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await page.waitForSelector('#update-bar:not([hidden])', { timeout: 15000 });
        await Promise.all([page.waitForEvent('load', { timeout: 15000 }), page.click('#btn-update')]);
        await page.waitForSelector('#btn-play');
        assert(await isNew(page), '새로고침 후에도 이전 버전');
        assert(await page.isHidden('#update-bar'), '업데이트 후에도 배너가 보임');
        // 두 번째 창: 저절로 새로고침되지 않고(플레이가 끊기지 않게) 배너만 뜬 뒤, 누르면 새 버전
        await other.waitForFunction(() => PWA.needsReload, null, { timeout: 15000 });
        assert(!(await isNew(other)), '다른 창이 저절로 새로고침됨');
        assert(await other.isVisible('#update-bar'), '다른 창에 업데이트 배너가 없음');
        await Promise.all([other.waitForEvent('load', { timeout: 15000 }), other.click('#btn-update')]);
        await other.waitForSelector('#btn-play');
        assert(await isNew(other), '다른 창이 새 버전으로 바뀌지 않음');
      } finally {
        await other.close();
        state.root = built.site;
      }
    });

    await check('휴대폰 화면: 가로 넘침 없음', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(base);
      await page.waitForSelector('#btn-play');
      for (const step of ['title', 'stages']) {
        if (step === 'stages') { await page.click('#btn-play'); await page.waitForSelector('#scr-stages:not([hidden])'); }
        const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        assert(!over, `${step} 화면이 가로로 넘침`);
      }
      await page.setViewportSize({ width: 1366, height: 768 });
    });

    await check('페이지 오류 없음', async () => {
      assert(!errors.length, errors.slice(0, 5).join('\n'));
    });
  } finally {
    await ctx.close();
  }

  await check('iPhone: 설치 버튼 → 홈 화면 추가 안내', async () => {
    const browser = await chromium.launch();
    try {
      const ios = await browser.newContext({
        viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      });
      const p = await ios.newPage();
      const errs = [];
      watchErrors(p, errs);
      await p.goto(base);
      await p.waitForSelector('#btn-install:not([hidden])');
      await p.tap('#btn-install');
      await p.waitForSelector('.install-steps');
      const guide = await p.textContent('.modal');
      assert(guide.includes('Safari') && guide.includes('홈 화면에 추가'), 'Safari 안내가 아님');
      assert(!guide.includes('앱 설치'), 'iPhone에 크롬용 안내가 보임');
      assert(!errs.length, errs.join('\n'));
    } finally {
      await browser.close();
    }
  });

  await check('원정지 선택: 스크롤 없이 시작 버튼이 보이고, 잠긴 원정지는 이유를 알려줌', async () => {
    const browser = await chromium.launch();
    try {
      // 브라우저 창 안쪽 크기: 1080p 최대화 / 125% 배율 노트북 / 휴대폰 가로·세로
      for (const [vw, vh, mobile] of [[1920, 960, false], [1366, 657, false], [844, 390, true], [390, 844, true]]) {
        const p = await browser.newPage({ viewport: { width: vw, height: vh }, isMobile: mobile, hasTouch: mobile });
        const errs = [];
        watchErrors(p, errs);
        await p.goto('file://' + built.single);
        await p.waitForSelector('#btn-play');
        await p.click('#btn-play');
        await p.waitForSelector('#scr-stages:not([hidden])');
        const startOk = await p.evaluate(() => {
          const b = document.getElementById('btn-start').getBoundingClientRect();
          const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return b.top >= 0 && b.bottom <= innerHeight && document.getElementById('btn-start').contains(top);
        });
        assert(startOk, `${vw}x${vh}: 전투 개시 버튼이 스크롤 없이 보이지 않음`);
        const summary = await p.textContent('#start-summary');
        assert(summary.includes('속삭이는 숲'), `${vw}x${vh}: 출발 막대 요약 '${summary}'`);
        // 처음에는 2번부터 잠겨 있음: 누르면 이유가 보여야 함
        await p.click('.stage-card:nth-child(2)');
        await p.waitForSelector('#toasts-global .toast', { timeout: 3000 });
        const msg = await p.textContent('#toasts-global .toast');
        assert(msg.includes('속삭이는 숲') && msg.includes('클리어하면 열립니다'), `잠긴 원정지 안내 '${msg}'`);
        if (!mobile) {
          // PC: 열린 원정지를 더블클릭하면 바로 출발
          await p.dblclick('.stage-card:nth-child(1)');
          await p.waitForSelector('#scr-game:not([hidden])', { timeout: 5000 });
        }
        assert(!errs.length, errs.join('\n'));
        await p.close();
      }
    } finally {
      await browser.close();
    }
  });

  await check('단일 HTML 파일: file://에서 실행, 서비스 워커 없음', async () => {
    const browser = await chromium.launch();
    try {
      const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      const errs = [];
      watchErrors(p, errs);
      await p.goto('file://' + built.single);
      await p.waitForSelector('#btn-play');
      assert(await p.evaluate(() => window.LK_BUILD.pwa === false && PWA.enabled === false), '단일 파일에서 PWA가 켜짐');
      assert(await p.isHidden('#btn-install'), '단일 파일에 설치 버튼이 보임');
      const r = await startBattle(p);
      assert(r.towers >= 1 && r.wave >= 1, `전투 상태 ${JSON.stringify(r)}`);
      assert(!errs.length, errs.join('\n'));
    } finally {
      await browser.close();
    }
  });

  } finally {
    server.closeAllConnections();
    server.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
