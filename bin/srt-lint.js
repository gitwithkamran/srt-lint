#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { lint, fix, stringify, DEFAULTS } = require('../lib/srt.js');

const HELP = `srt-lint: check and repair .srt subtitle files

Usage:
  srt-lint <file.srt> [more.srt ...] [options]

Options:
  --fix                 write a repaired copy next to the file (name.fixed.srt)
  --in-place            with --fix, overwrite the original file
  --json                print problems as JSON
  --max-cps <n>         reading speed limit, characters per second (default ${DEFAULTS.maxCps})
  --max-line <n>        characters per line (default ${DEFAULTS.maxLineLength})
  --max-lines <n>       lines per cue (default ${DEFAULTS.maxLines})
  --min-duration <ms>   shortest cue (default ${DEFAULTS.minDuration})
  --max-duration <ms>   longest cue (default ${DEFAULTS.maxDuration})
  --min-gap <ms>        pause between cues (default ${DEFAULTS.minGap})
  -h, --help            show this help

Exit code: 0 no errors, 1 errors found, 2 bad usage or unreadable file.`;

function main(argv) {
  const files = []; const opt = {}; const flags = {};
  const num = { '--max-cps': 'maxCps', '--max-line': 'maxLineLength', '--max-lines': 'maxLines', '--min-duration': 'minDuration', '--max-duration': 'maxDuration', '--min-gap': 'minGap' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { console.log(HELP); return 0; }
    if (a === '--fix' || a === '--json' || a === '--in-place') { flags[a.slice(2)] = true; continue; }
    if (num[a]) {
      const v = Number(argv[++i]);
      if (!Number.isFinite(v) || v <= 0) { console.error(`${a} needs a positive number`); return 2; }
      opt[num[a]] = v; continue;
    }
    if (a.startsWith('-')) { console.error(`Unknown option ${a}\n\n${HELP}`); return 2; }
    files.push(a);
  }
  if (!files.length) { console.error(HELP); return 2; }
  let errors = 0; const report = [];
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch (e) { console.error(`${f}: cannot read (${e.code || e.message})`); return 2; }
    const { cues, problems } = lint(text, opt);
    errors += problems.filter((p) => p.severity === 'error').length;
    let fixedPath = null, left = null;
    if (flags.fix) {
      const out = stringify(fix(cues, opt));
      fixedPath = flags['in-place'] ? f : path.join(path.dirname(f), path.basename(f, path.extname(f)) + '.fixed.srt');
      fs.writeFileSync(fixedPath, out, 'utf8');
      left = lint(out, opt).problems;
    }
    report.push({ file: f, cues: cues.length, problems, fixed: fixedPath, remaining: left });
  }
  if (flags.json) { console.log(JSON.stringify(report, null, 2)); return errors ? 1 : 0; }
  for (const r of report) {
    const count = (s) => r.problems.filter((p) => p.severity === s).length;
    console.log(`${r.file}: ${r.cues} cues, ${count('error')} errors, ${count('warning')} warnings, ${count('info')} notes`);
    for (const p of r.problems) console.log(`  line ${String(p.line).padStart(4)}  cue ${String(p.cue ?? '-').padStart(3)}  ${p.severity.padEnd(7)} ${p.rule.padEnd(17)} ${p.message}`);
    if (r.fixed) console.log(`  -> wrote ${r.fixed}: ${r.remaining.length} problems left (${r.remaining.filter((p) => p.severity === 'error').length} errors)`);
  }
  return errors ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
