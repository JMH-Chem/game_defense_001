#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  앱 아이콘과 설치 화면용 스크린샷 생성 (개발용 도구)
//    node tools/icons.js
//  게임의 캔버스 그리기 함수로 등불 아이콘을 그리고, 실제 게임 화면을 찍어
//  icons/ 에 저장합니다. Playwright(Chromium)가 필요합니다.
// ─────────────────────────────────────────────────────────────
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'icons');
const PAGE = 'file://' + path.join(ROOT, 'index.html');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

// 브라우저 안에서 실행: 512 기준 좌표로 등불 아이콘을 그려 PNG data URL 반환
function renderIcon(size, opts) {
  const { fullBleed, scale } = opts;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.scale(size / 512, size / 512);
  ctx.save();
  rrect(ctx, 0, 0, 512, 512, fullBleed ? 0 : 112);
  ctx.clip();
  ctx.fillStyle = linGrad(ctx, 0, 0, 0, 512, ['#171b40', '#0c0e24', '#06070f']);
  ctx.fillRect(0, 0, 512, 512);
  const stars = [[70, 80, 3], [430, 70, 2.5], [120, 170, 2], [400, 190, 3], [300, 60, 2], [200, 95, 2.2], [460, 300, 2], [50, 320, 2.4]];
  ctx.fillStyle = 'rgba(235,240,255,0.75)';
  for (const [x, y, r] of stars) { circle(ctx, x, y, r); ctx.fill(); }
  ctx.fillStyle = '#0a0b1c';
  ctx.beginPath(); ctx.moveTo(0, 512); ctx.lineTo(0, 430);
  ctx.quadraticCurveTo(256, 360, 512, 430); ctx.lineTo(512, 512); ctx.closePath(); ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  Glow.draw(ctx, 256, 262, 260, '#ffb347', 0.5);
  Glow.draw(ctx, 256, 262, 120, '#ffcf6b', 0.65);
  ctx.globalCompositeOperation = 'source-over';
  ctx.translate(256, 268);
  ctx.scale(scale, scale);
  ctx.strokeStyle = '#2b2e3b'; ctx.lineWidth = 14;
  circle(ctx, 0, -178, 20); ctx.stroke();
  ctx.fillStyle = '#2b2e3b';
  poly(ctx, [-104, -112, 104, -112, 46, -158, -46, -158]); ctx.fill();
  ctx.fillRect(-30, -170, 60, 14);
  ctx.fillStyle = linGrad(ctx, 0, -112, 0, 92, ['#ffe0a0', '#ffc46b', '#e8953a']);
  rrect(ctx, -82, -112, 164, 204, 16); ctx.fill();
  ctx.fillStyle = radGrad(ctx, 0, 10, 4, 110, ['rgba(255,255,240,0.95)', 'rgba(255,220,150,0.35)', 'rgba(255,200,120,0)']);
  rrect(ctx, -82, -112, 164, 204, 16); ctx.fill();
  flameShape(ctx, 0, 52, 30, 118, 0.3, '#fff1c9', '#ffffff');
  ctx.strokeStyle = '#1b1d28'; ctx.lineWidth = 16;
  rrect(ctx, -82, -112, 164, 204, 16); ctx.stroke();
  ctx.lineWidth = 10;
  ctx.beginPath(); ctx.moveTo(0, -112); ctx.lineTo(0, 92); ctx.stroke();
  ctx.fillStyle = '#2b2e3b';
  rrect(ctx, -100, 88, 200, 30, 8); ctx.fill();
  ctx.restore();
  return c.toDataURL('image/png');
}

function writeDataUrl(file, dataUrl) {
  fs.writeFileSync(path.join(OUT, file), Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log('  icons/' + file);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.goto(PAGE);
    await page.waitForTimeout(300);
    const icons = [
      ['icon-512.png', 512, { fullBleed: false, scale: 0.92 }],
      ['icon-192.png', 192, { fullBleed: false, scale: 0.92 }],
      ['maskable-512.png', 512, { fullBleed: true, scale: 0.68 }],
      ['maskable-192.png', 192, { fullBleed: true, scale: 0.68 }],
      ['apple-touch-icon.png', 180, { fullBleed: true, scale: 0.8 }],
      ['favicon-32.png', 32, { fullBleed: false, scale: 1.0 }],
    ];
    for (const [file, size, opts] of icons) {
      writeDataUrl(file, await page.evaluate(`(${renderIcon.toString()})(${size}, ${JSON.stringify(opts)})`));
    }
    await page.close();

    // 설치 화면용 스크린샷
    const shot = async (file, viewport, setup, { isMobile = false, settle = 700, dpr = 1 } = {}) => {
      const p = await browser.newPage({ viewport, deviceScaleFactor: dpr, isMobile, hasTouch: isMobile });
      // 배포판과 같은 화면이 찍히도록 버전을 넣고(‘개발판’ 표시 대신), 설치 버튼은 끕니다.
      await p.addInitScript(`window.LK_BUILD = ${JSON.stringify({ version: VERSION, pwa: false })};`);
      await p.goto(PAGE);
      await p.waitForTimeout(400);
      await p.evaluate(setup);
      await p.waitForTimeout(settle);
      await p.screenshot({ path: path.join(OUT, file), type: 'jpeg', quality: 82 });
      console.log('  icons/' + file);
      await p.close();
    };
    const battle = async () => {
      LK.Save.data.tutorialDone = true;
      LK.Save.data.resCollapsed = true;
      LK.App.start({ stage: 0, hero: 'lyra', difficulty: 'normal' });
      const g = LK.App.game;
      g.gold = 5000;
      [[3, 3, 'archer'], [5, 4, 'cannon'], [8, 7, 'frost'], [10, 4, 'arcane'], [10, 5, 'shrine'], [5, 7, 'barracks'], [13, 4, 'archer'], [15, 8, 'arcane']]
        .forEach(([c, r, t]) => { const res = g.build(t, c, r); if (res.ok) { g.upgrade(res.tower); } });
      g.upgrade(g.towers[0]); g.upgrade(g.towers[0], 0);
      g.wave = 4;
      g.waveInfo = g.buildWave(5);
      g.callWave();
      for (let i = 0; i < 60 * 7; i++) g.update(1 / 60);
      g.gold = 412;
      setTimeout(() => {
        document.getElementById('intro-card').hidden = true;
        document.getElementById('toasts').innerHTML = '';
      }, 2500);
    };
    // 웨이브 배너가 사라질 때까지 기다림
    await shot('screenshot-wide.jpg', { width: 1280, height: 720 }, battle, { settle: 2900 });
    await shot('screenshot-stages.jpg', { width: 1280, height: 720 }, async () => {
      LK.Save.data.unlocked = 6;
      LK.Save.data.stars = { 0: 3, 1: 3, 2: 2, 3: 1 };
      LK.UI.showStages();
    });
    // 휴대폰(가로)으로 하는 전투 — 게임은 가로 화면 전용이라 세로 스크린샷은 쓰지 않습니다
    await shot('screenshot-narrow.jpg', { width: 844, height: 390 }, battle, { isMobile: true, settle: 2900, dpr: 2 });
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
