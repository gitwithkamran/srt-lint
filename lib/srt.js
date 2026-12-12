'use strict';
// srt-lint core: parse, check and repair SubRip (.srt) subtitles. No dependencies.

const TIME = /^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})(.*)$/;

const DEFAULTS = {
  maxCps: 17,        // characters per second a viewer can read
  maxLineLength: 42, // characters per line
  maxLines: 2,       // lines per cue
  minDuration: 700,  // ms
  maxDuration: 7000, // ms
  minGap: 0,         // ms between two cues (0 = cues may touch)
};

function toMs(h, m, s, ms) {
  return (+h) * 3600000 + (+m) * 60000 + (+s) * 1000 + +String(ms).padEnd(3, '0');
}

function fmt(ms) {
  ms = Math.max(0, Math.round(ms));
  const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000);
  const s = Math.floor(ms % 60000 / 1000), r = ms % 1000;
  const p = (n, w) => String(n).padStart(w, '0');
  return `${p(h, 2)}:${p(m, 2)}:${p(s, 2)},${p(r, 3)}`;
}

// Visible text length: tags like <i> and {\an8} do not count.
function visible(text) {
  return text.replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '');
}

function parse(input) {
  const problems = [];
  const text = String(input).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const cues = [];
  let i = 0;
  while (i < lines.length) {
    while (i < lines.length && lines[i].trim() === '') i++;
    if (i >= lines.length) break;
    const startLine = i + 1;
    let index = null;
    if (/^\d+$/.test(lines[i].trim()) && i + 1 < lines.length && TIME.test(lines[i + 1].trim())) {
      index = +lines[i].trim(); i++;
    }
    const m = TIME.exec(lines[i].trim());
    if (!m) {
      problems.push({ rule: 'parse', severity: 'error', line: i + 1, cue: null, message: `Expected a time line, found "${lines[i].trim().slice(0, 40)}"` });
      while (i < lines.length && lines[i].trim() !== '') i++;
      continue;
    }
    if (index === null) problems.push({ rule: 'missing-index', severity: 'warning', line: startLine, cue: cues.length + 1, message: 'Cue has no number' });
    if (/\./.test(lines[i].replace(/-->.*/, '').slice(-5)) || /\d\.\d/.test(lines[i])) {
      problems.push({ rule: 'time-format', severity: 'warning', line: i + 1, cue: cues.length + 1, message: 'Milliseconds use "." instead of ","' });
    }
    const start = toMs(m[1], m[2], m[3], m[4]), end = toMs(m[5], m[6], m[7], m[8]);
    i++;
    const body = [];
    while (i < lines.length && lines[i].trim() !== '') { body.push(lines[i].replace(/\s+$/, '')); i++; }
    cues.push({ index, start, end, text: body.join('\n'), line: startLine });
  }
  return { cues, problems };
}

function check(cues, options) {
  const o = Object.assign({}, DEFAULTS, options);
  const out = [];
  const add = (rule, severity, c, n, message) => out.push({ rule, severity, line: c.line, cue: n, message });
  cues.forEach((c, k) => {
    const n = k + 1;
    const dur = c.end - c.start;
    const vis = visible(c.text);
    const chars = vis.replace(/\n/g, ' ').trim().length;
    if (c.index !== null && c.index !== n) add('index', 'warning', c, n, `Numbered ${c.index}, expected ${n}`);
    if (dur <= 0) { add('negative-duration', 'error', c, n, `Ends at or before it starts (${fmt(c.start)} --> ${fmt(c.end)})`); }
    else {
      if (dur < o.minDuration) add('too-short', 'warning', c, n, `On screen ${dur} ms (minimum ${o.minDuration})`);
      if (dur > o.maxDuration) add('too-long', 'warning', c, n, `On screen ${(dur / 1000).toFixed(1)} s (maximum ${o.maxDuration / 1000})`);
      const cps = chars / (dur / 1000);
      if (chars > 0 && cps > o.maxCps) add('reading-speed', 'warning', c, n, `${cps.toFixed(1)} characters per second (maximum ${o.maxCps})`);
    }
    if (chars === 0) add('empty', 'error', c, n, 'Cue has no text');
    const ls = vis.split('\n');
    if (ls.length > o.maxLines) add('too-many-lines', 'warning', c, n, `${ls.length} lines (maximum ${o.maxLines})`);
    ls.forEach((l) => { if (l.length > o.maxLineLength) add('line-length', 'warning', c, n, `Line has ${l.length} characters (maximum ${o.maxLineLength})`); });
    if (k > 0) {
      const prev = cues[k - 1];
      if (c.start < prev.start) add('out-of-order', 'error', c, n, `Starts before cue ${k}`);
      else if (c.start < prev.end) add('overlap', 'error', c, n, `Overlaps cue ${k} by ${prev.end - c.start} ms`);
      else if (c.start - prev.end < o.minGap) add('gap', 'info', c, n, `Only ${c.start - prev.end} ms after cue ${k} (minimum ${o.minGap})`);
    }
  });
  return out;
}

// Split one long line at spaces into the fewest lines that fit, choosing the
// breaks that keep the longest line as short as possible. If the words cannot
// fit in maxLines lines, the result still has maxLines lines (some too long).
function wrap(textLine, max, maxLines) {
  if (visible(textLine).length <= max) return [textLine];
  const words = textLine.split(/\s+/).filter(Boolean);
  const len = (i, j) => visible(words.slice(i, j).join(' ')).length;
  const total = len(0, words.length);
  const want = Math.min(maxLines, words.length, Math.max(2, Math.ceil(total / max)));
  // best[k][i]: smallest possible longest-line when words i.. go on k lines
  const best = Array.from({ length: want + 1 }, () => new Array(words.length + 1).fill(Infinity));
  const cut = Array.from({ length: want + 1 }, () => new Array(words.length + 1).fill(-1));
  for (let i = 0; i < words.length; i++) best[1][i] = len(i, words.length);
  for (let k = 2; k <= want; k++) {
    for (let i = 0; i <= words.length - k; i++) {
      for (let j = i + 1; j <= words.length - (k - 1); j++) {
        const v = Math.max(len(i, j), best[k - 1][j]);
        if (v < best[k][i]) { best[k][i] = v; cut[k][i] = j; }
      }
    }
  }
  const lines = []; let i = 0;
  for (let k = want; k > 1; k--) { const j = cut[k][i]; lines.push(words.slice(i, j).join(' ')); i = j; }
  lines.push(words.slice(i).join(' '));
  return lines;
}

// Safe repairs only: order, numbering, overlaps, tiny gaps, zero or negative
// durations, empty cues, trailing spaces, and wrapping of over-long lines.
// It never rewrites words and never moves a cue's start time.
function fix(cues, options) {
  const o = Object.assign({}, DEFAULTS, options);
  let list = cues.filter((c) => visible(c.text).trim() !== '').map((c) => Object.assign({}, c));
  list.sort((a, b) => a.start - b.start || a.end - b.end);
  list.forEach((c, k) => {
    const next = list[k + 1];
    if (c.end <= c.start) c.end = c.start + o.minDuration;
    if (next && c.end > next.start - o.minGap) c.end = Math.max(c.start + 1, next.start - o.minGap);
    const lines = c.text.split('\n').map((l) => l.trim()).filter(Boolean);
    const needsWrap = lines.some((l) => visible(l).length > o.maxLineLength);
    c.text = (needsWrap ? wrap(lines.join(' '), o.maxLineLength, o.maxLines) : lines).join('\n');
    c.index = k + 1;
  });
  return list;
}

function stringify(cues) {
  return cues.map((c, k) => `${c.index ?? k + 1}\n${fmt(c.start)} --> ${fmt(c.end)}\n${c.text}\n`).join('\n');
}

function lint(input, options) {
  const { cues, problems } = parse(input);
  const all = problems.concat(check(cues, options)).sort((a, b) => a.line - b.line);
  return { cues, problems: all };
}

module.exports = { DEFAULTS, parse, check, fix, stringify, lint, fmt, visible, wrap };
