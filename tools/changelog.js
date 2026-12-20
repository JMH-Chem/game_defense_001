#!/usr/bin/env node
// CHANGELOG.md에서 한 버전의 내용만 뽑아 출력합니다 (릴리즈 노트용).
//   node tools/changelog.js 1.0.0
'use strict';
const fs = require('fs');
const path = require('path');

function notesFor(version, text) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^## /.test(l) && l.includes(`[${version}]`));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim() + '\n';
}

module.exports = { notesFor };

if (require.main === module) {
  const version = process.argv[2] || JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version;
  const notes = notesFor(version, fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8'));
  if (!notes) { console.error(`CHANGELOG.md에 [${version}] 항목이 없습니다`); process.exit(1); }
  process.stdout.write(notes);
}
