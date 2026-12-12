'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync, spawnSync } = require('child_process');
const { parse, check, fix, stringify, lint, fmt, visible, wrap } = require('../lib/srt.js');

const broken = fs.readFileSync(path.join(__dirname, 'sample-broken.srt'), 'utf8');
const rules = (ps) => ps.map((p) => p.rule);
const cue = (start, end, text, index) => ({ index: index ?? null, start, end, text, line: 1 });

test('parses a simple file', () => {
  const { cues, problems } = parse('1\n00:00:01,000 --> 00:00:02,500\nHello\nworld\n\n2\n00:00:03,000 --> 00:00:04,000\nBye\n');
  assert.strictEqual(problems.length, 0);
  assert.strictEqual(cues.length, 2);
  assert.deepStrictEqual([cues[0].start, cues[0].end, cues[0].text], [1000, 2500, 'Hello\nworld']);
});

test('handles BOM, CRLF and extra blank lines', () => {
  const { cues, problems } = parse('﻿1\r\n00:00:01,000 --> 00:00:02,000\r\nHi\r\n\r\n\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nYo\r\n');
  assert.strictEqual(problems.length, 0);
  assert.strictEqual(cues.length, 2);
  assert.strictEqual(cues[1].text, 'Yo');
});

test('a numeric subtitle line is not mistaken for a cue number', () => {
  const { cues } = parse('1\n00:00:01,000 --> 00:00:02,000\n2026\n\n2\n00:00:03,000 --> 00:00:04,000\nNext\n');
  assert.strictEqual(cues.length, 2);
  assert.strictEqual(cues[0].text, '2026');
});

test('reports a broken time line and keeps going', () => {
  const { cues, problems } = parse('1\n00:00:01 -> 00:00:02\nBad\n\n2\n00:00:03,000 --> 00:00:04,000\nGood\n');
  assert.ok(rules(problems).includes('parse'));
  assert.strictEqual(cues.length, 1);
  assert.strictEqual(cues[0].text, 'Good');
});

test('formats times', () => {
  assert.strictEqual(fmt(3723004), '01:02:03,004');
  assert.strictEqual(fmt(-5), '00:00:00,000');
});

test('tags do not count as visible text', () => {
  assert.strictEqual(visible('<i>Hi</i> {\\an8}there'), 'Hi there');
});

test('finds overlap, order, duration and speed problems', () => {
  const r = rules(lint(broken).problems);
  for (const want of ['overlap', 'index', 'time-format', 'too-short', 'reading-speed', 'line-length', 'negative-duration', 'empty', 'out-of-order']) {
    assert.ok(r.includes(want), `expected rule ${want}, got ${r.join(',')}`);
  }
});

test('a clean file has no problems', () => {
  const ok = '1\n00:00:01,000 --> 00:00:03,000\nA short, readable line.\n\n2\n00:00:03,500 --> 00:00:06,000\nAnother line that is fine.\n';
  assert.deepStrictEqual(lint(ok).problems, []);
});

test('limits can be changed', () => {
  const c = [cue(0, 2000, 'This line has thirty characters', 1)];
  assert.deepStrictEqual(rules(check(c)), []);
  assert.deepStrictEqual(rules(check(c, { maxLineLength: 20, maxCps: 10 })), ['reading-speed', 'line-length']);
});

test('fix removes every error from the broken sample', () => {
  const fixed = fix(parse(broken).cues);
  const again = lint(stringify(fixed)).problems;
  assert.deepStrictEqual(again.filter((p) => p.severity === 'error'), []);
  assert.ok(!rules(again).includes('index'));
});

test('wrap cannot fit 80 characters in two 42-character lines, and says so', () => {
  const out = wrap('This one is far too quick to read for anybody watching the video at normal speed.', 42, 2);
  assert.deepStrictEqual(out, ['This one is far too quick to read for', 'anybody watching the video at normal speed.']);
  assert.ok(rules(check([cue(0, 6000, out.join('\n'), 1)])).includes('line-length'));
});

test('fix keeps every word and never moves a start time', () => {
  const before = parse(broken).cues.filter((c) => c.text.trim());
  const after = fix(before);
  const words = (cs) => cs.map((c) => c.text.replace(/\s+/g, ' ').trim()).sort();
  assert.deepStrictEqual(words(after), words(before));
  assert.deepStrictEqual(after.map((c) => c.start).sort((a, b) => a - b), before.map((c) => c.start).sort((a, b) => a - b));
});

test('fix does not change a clean file', () => {
  const ok = '1\n00:00:01,000 --> 00:00:03,000\nA short, readable line.\n\n2\n00:00:03,500 --> 00:00:06,000\nAnother line\nin two parts.\n';
  assert.strictEqual(stringify(fix(parse(ok).cues)), ok);
});

test('wrap balances a long line and keeps tags', () => {
  const out = wrap('<i>This one is far too quick to read for anybody watching the video</i>', 42, 2);
  assert.strictEqual(out.length, 2);
  assert.ok(out.every((l) => visible(l).length <= 42), out.join(' | '));
  assert.strictEqual(out.join(' '), '<i>This one is far too quick to read for anybody watching the video</i>');
});

test('command line: exit codes, --json and --fix', () => {
  const bin = path.join(__dirname, '..', 'bin', 'srt-lint.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srtlint-'));
  const file = path.join(dir, 'a.srt');
  fs.writeFileSync(file, broken);
  const bad = spawnSync(process.execPath, [bin, file, '--json'], { encoding: 'utf8' });
  assert.strictEqual(bad.status, 1);
  assert.ok(JSON.parse(bad.stdout)[0].problems.length > 5);
  const fixed = spawnSync(process.execPath, [bin, file, '--fix'], { encoding: 'utf8' });
  assert.match(fixed.stdout, /wrote .*a\.fixed\.srt/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), broken, 'original must be untouched without --in-place');
  const good = spawnSync(process.execPath, [bin, path.join(dir, 'a.fixed.srt')], { encoding: 'utf8' });
  assert.strictEqual(good.status, 0, good.stdout);
  assert.strictEqual(spawnSync(process.execPath, [bin], { encoding: 'utf8' }).status, 2);
  assert.strictEqual(spawnSync(process.execPath, [bin, path.join(dir, 'missing.srt')], { encoding: 'utf8' }).status, 2);
  assert.match(execFileSync(process.execPath, [bin, '--help'], { encoding: 'utf8' }), /Usage/);
  fs.rmSync(dir, { recursive: true, force: true });
});
