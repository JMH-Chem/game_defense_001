#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  빌드
//    node tools/build.js             → dist/site/ (설치형 웹 앱) + dist/lantern-keeper.html (단일 파일)
//    node tools/build.js --release   → 위 결과 + dist/release/ (릴리즈 첨부 파일·체크섬)
//    node tools/build.js --fragment out.html
//                                    → <html>/<head>/<body> 없는 본문만 (임베드용, 서비스 워커 없음)
//  버전은 package.json 하나에서만 읽습니다.
// ─────────────────────────────────────────────────────────────
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { zip } = require('./zip');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const VERSION = JSON.parse(read('package.json')).version;

// 웹 앱이 설치 시 미리 받아 두는 파일 (스크린샷은 설치 화면에만 쓰여 제외)
const SITE_ICONS = ['icon.svg', 'icon-192.png', 'icon-512.png', 'maskable-192.png', 'maskable-512.png', 'apple-touch-icon.png', 'favicon-32.png'];
const SCREENSHOTS = ['screenshot-wide.jpg', 'screenshot-stages.jpg', 'screenshot-narrow.jpg'];

// index.html의 CSS·JS를 인라인하고, 빌드 정보(window.LK_BUILD)를 앞에 끼웁니다.
function inline({ pwa }) {
  let html = read('index.html');
  html = html.replace(/<link rel="stylesheet" href="(css\/[^"]+)">/g, (_, href) => `<style>\n${read(href)}\n</style>`);
  const scripts = [];
  html = html.replace(/<script src="(js\/[^"]+)"><\/script>\n?/g, (_, src) => { scripts.push(read(src)); return ''; });
  const build = JSON.stringify({ version: VERSION, pwa });
  // 하나의 스크립트로 합쳐 전역 const 들이 한 범위를 공유하도록.
  // 치환 문자열의 $$·$& 해석을 피하려고 함수 형태로 치환합니다.
  html = html.replace('</body>', () => `<script>window.LK_BUILD=${build};</script>\n<script>\n${scripts.join('\n;\n')}\n</script>\n</body>`);
  return html;
}

function pwaHead() {
  return [
    '<link rel="manifest" href="manifest.webmanifest">',
    '<link rel="icon" href="icons/favicon-32.png" sizes="32x32" type="image/png">',
    '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
    '<meta name="apple-mobile-web-app-title" content="등불 수호자">',
    '<meta name="application-name" content="등불 수호자">',
  ].join('\n');
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? listFiles(p, base) : [path.relative(base, p).split(path.sep).join('/')];
  }).sort();
}

// 캐시 이름에 쓸 빌드 id: 버전 + 사전 캐시 파일들의 내용 해시.
// 버전 번호를 안 올린 배포라도 파일이 바뀌면 sw.js가 달라져 브라우저가 새 버전을 받습니다.
const PRECACHE_FILES = ['index.html', 'manifest.webmanifest', ...SITE_ICONS.map((f) => `icons/${f}`)];
function swBuildId(siteDir) {
  const hash = crypto.createHash('sha256');
  for (const f of PRECACHE_FILES) hash.update(fs.readFileSync(path.join(siteDir, f)));
  return `${VERSION}-${hash.digest('hex').slice(0, 10)}`;
}

// sw.js를 (다시) 씁니다. index.html은 './'로만 캐시합니다 — /index.html을 /로
// 돌려보내는 호스트에서 리디렉트된 응답이 캐시되지 않도록.
function writeServiceWorker(siteDir) {
  const buildId = swBuildId(siteDir);
  const precache = ['./', ...PRECACHE_FILES.filter((f) => f !== 'index.html').map((f) => `./${f}`)];
  const sw = read('pwa/sw.js')
    .replace("'__APP_VERSION__'", () => JSON.stringify(buildId))
    .replace('__PRECACHE__', () => JSON.stringify(precache, null, 2));
  write(path.join(siteDir, 'sw.js'), sw);
  return { buildId, precache };
}

// 릴리즈 zip의 파일 시각. SOURCE_DATE_EPOCH(릴리즈 워크플로가 커밋 시각으로 설정)가 있으면 그것,
// 커밋하지 않은 수정이 없으면 커밋 시각(같은 커밋 → 같은 zip), 그 밖에는 지금 시각.
// (시각이 고정되면 zip으로 직접 올린 서버가 새 sw.js에도 304를 돌려줘 업데이트가 막힘)
function releaseTime() {
  if (process.env.SOURCE_DATE_EPOCH) return new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000);
  try {
    const git = (args) => execFileSync('git', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (!git(['status', '--porcelain'])) return new Date(Number(git(['log', '-1', '--format=%ct'])) * 1000);
  } catch (e) { /* git 저장소가 아님 */ }
  return new Date();
}

// 설치형 웹 앱: dist/site/
function buildSite(out = path.join(DIST, 'site')) {
  fs.rmSync(out, { recursive: true, force: true });
  let html = inline({ pwa: true });
  html = html.replace('<link rel="icon" href="icons/icon.svg" type="image/svg+xml">', () => `<link rel="icon" href="icons/icon.svg" type="image/svg+xml">\n${pwaHead()}`);
  write(path.join(out, 'index.html'), html);
  write(path.join(out, 'manifest.webmanifest'), read('pwa/manifest.webmanifest'));
  fs.mkdirSync(path.join(out, 'icons'), { recursive: true });
  for (const f of SITE_ICONS.concat(SCREENSHOTS)) fs.copyFileSync(path.join(ROOT, 'icons', f), path.join(out, 'icons', f));
  writeServiceWorker(out);
  // GitHub Pages가 _로 시작하는 파일을 무시하지 않도록
  write(path.join(out, '.nojekyll'), '');
  return out;
}

// 어디서든 더블클릭으로 실행되는 단일 HTML (서비스 워커 없음, 아이콘은 data URI)
function buildSingle(out = path.join(DIST, 'lantern-keeper.html')) {
  let html = inline({ pwa: false });
  const favicon = fs.readFileSync(path.join(ROOT, 'icons', 'favicon-32.png')).toString('base64');
  html = html.replace('<link rel="icon" href="icons/icon.svg" type="image/svg+xml">', () => `<link rel="icon" href="data:image/png;base64,${favicon}" type="image/png">`);
  write(out, html);
  return out;
}

// <html>/<head>/<body> 없이 본문만 (Claude 아티팩트 등 임베드용)
function buildFragment(out) {
  const html = inline({ pwa: false });
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1]
    .replace(/<meta charset[^>]*>\s*/, '')
    .replace(/<meta name="viewport"[^>]*>\s*/, '')
    .replace(/<link rel="icon"[^>]*>\s*/, '');
  const body = html.match(/<body>([\s\S]*?)<\/body>/)[1];
  write(out, `${head.trim()}\n${body.trim()}\n`);
  return out;
}

// 릴리즈 첨부 파일: 단일 HTML, 웹 앱 zip, SHA-256 체크섬
function buildRelease(siteDir, singleFile, out = path.join(DIST, 'release')) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const htmlName = `lantern-keeper-v${VERSION}.html`;
  const zipName = `lantern-keeper-v${VERSION}-web.zip`;
  fs.copyFileSync(singleFile, path.join(out, htmlName));
  const entries = listFiles(siteDir).map((f) => ({ name: `lantern-keeper-v${VERSION}/${f}`, data: fs.readFileSync(path.join(siteDir, f)) }));
  write(path.join(out, zipName), zip(entries, { mtime: releaseTime() }));
  const sums = [htmlName, zipName].map((f) => `${crypto.createHash('sha256').update(fs.readFileSync(path.join(out, f))).digest('hex')}  ${f}`).join('\n') + '\n';
  write(path.join(out, 'SHA256SUMS.txt'), sums);
  return out;
}

function buildAll({ release = false } = {}) {
  const site = buildSite();
  const single = buildSingle();
  const result = { version: VERSION, site, single };
  if (release) result.release = buildRelease(site, single);
  return result;
}

module.exports = { VERSION, buildSite, buildSingle, buildFragment, buildRelease, buildAll, listFiles, swBuildId, writeServiceWorker };

if (require.main === module) {
  const args = process.argv.slice(2);
  const rel = (p) => path.relative(process.cwd(), p) || '.';
  if (args.includes('--fragment')) {
    const out = path.resolve(args.find((a) => !a.startsWith('--')) || path.join(DIST, 'lantern-keeper.fragment.html'));
    buildFragment(out);
    console.log(`built ${rel(out)} (v${VERSION})`);
  } else {
    const r = buildAll({ release: args.includes('--release') });
    console.log(`v${VERSION}`);
    console.log(`  web app     ${rel(r.site)}/ (${listFiles(r.site).length} files)`);
    console.log(`  single file ${rel(r.single)} (${(fs.statSync(r.single).size / 1024).toFixed(1)} KB)`);
    if (r.release) for (const f of fs.readdirSync(r.release)) console.log(`  release     ${rel(path.join(r.release, f))} (${(fs.statSync(path.join(r.release, f)).size / 1024).toFixed(1)} KB)`);
  }
}
