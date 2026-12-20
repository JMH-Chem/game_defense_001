// 빌드 도구 테스트: 서비스 워커 빌드 id, 사전 캐시 목록, 릴리즈 zip, 릴리즈 노트
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { VERSION, buildSite, swBuildId, writeServiceWorker } = require('../tools/build');
const { zip, dosDateTime } = require('../tools/zip');
const { notesFor } = require('../tools/changelog');

const made = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-build-')); made.push(d); return d; };
test.after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

test('서비스 워커 빌드 id: 같은 파일이면 같고, index.html이 바뀌면 달라짐', () => {
  const a = buildSite(path.join(tmp(), 'site'));
  const b = buildSite(path.join(tmp(), 'site'));
  const id = swBuildId(a);
  assert.match(id, new RegExp(`^${VERSION.replace(/\./g, '\\.')}-[0-9a-f]{10}$`));
  assert.strictEqual(swBuildId(b), id, '같은 소스로 두 번 빌드하면 같은 id');
  assert.ok(fs.readFileSync(path.join(a, 'sw.js'), 'utf8').includes(JSON.stringify(id)), 'sw.js에 빌드 id가 들어감');

  fs.appendFileSync(path.join(b, 'index.html'), '\n<!-- changed -->');
  const { buildId } = writeServiceWorker(b);
  assert.notStrictEqual(buildId, id, '내용이 바뀌면 id도 바뀜');
  assert.ok(fs.readFileSync(path.join(b, 'sw.js'), 'utf8').includes(JSON.stringify(buildId)));
});

test('사전 캐시: ./ 로만 페이지를 캐시하고, 목록의 파일이 모두 있음', () => {
  const site = buildSite(path.join(tmp(), 'site'));
  const { precache } = writeServiceWorker(site);
  assert.strictEqual(precache[0], './');
  assert.ok(!precache.includes('./index.html'), '/index.html → / 리디렉트를 캐시하지 않도록 제외');
  for (const p of precache.slice(1)) assert.ok(fs.existsSync(path.join(site, p)), `${p} 없음`);
  const sw = fs.readFileSync(path.join(site, 'sw.js'), 'utf8');
  assert.ok(!sw.includes('__PRECACHE__') && !sw.includes('__APP_VERSION__'), '자리표시자가 남음');
});

test('zip: 파일 시각을 지정하면 같은 입력은 같은 바이트', () => {
  const entries = [{ name: 'a/한글.txt', data: Buffer.from('등불 '.repeat(50)) }, { name: 'a/b.bin', data: Buffer.from([1, 2, 3]) }];
  const t = new Date(Date.UTC(2026, 11, 20, 13, 45, 30));
  assert.ok(zip(entries, { mtime: t }).equals(zip(entries, { mtime: t })));
  assert.ok(!zip(entries, { mtime: t }).equals(zip(entries, { mtime: new Date(Date.UTC(2026, 11, 21)) })));
  const { date, time } = dosDateTime(t);
  assert.deepStrictEqual([(date >> 9) + 1980, (date >> 5) & 15, date & 31], [2026, 12, 20]);
  assert.deepStrictEqual([time >> 11, (time >> 5) & 63, (time & 31) * 2], [13, 45, 30]);
});

test('릴리즈 노트: CHANGELOG에 현재 버전 항목이 있음', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  const notes = notesFor(VERSION, text);
  assert.ok(notes && notes.trim().length > 40, `CHANGELOG.md에 [${VERSION}] 항목이 없음`);
  assert.strictEqual(notesFor('0.0.0-none', text), null);
});
