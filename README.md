# srt-lint

Check and repair `.srt` subtitle files from the command line. No dependencies, works offline, Node 18+.

Auto-generated and hand-edited subtitles often overlap, run out of order, flash by too fast to read, or spill over the edge of the screen. `srt-lint` lists every such problem with its line number, and `--fix` writes a repaired copy.

```
$ srt-lint talk.srt
talk.srt: 6 cues, 4 errors, 9 warnings, 0 notes
  line    5  cue   2  warning reading-speed     38.0 characters per second (maximum 17)
  line    5  cue   2  warning line-length       Line has 57 characters (maximum 42)
  line    5  cue   2  error   overlap           Overlaps cue 1 by 500 ms
  line   13  cue   4  error   negative-duration Ends at or before it starts (00:00:09,000 --> 00:00:08,000)
  ...
$ srt-lint talk.srt --fix
  -> wrote talk.fixed.srt: 4 problems left (0 errors)
```

## Install

```
git clone https://github.com/gitwithkamran/srt-lint
cd srt-lint
node bin/srt-lint.js your-file.srt
```

Or link it as a command: `npm link`, then `srt-lint your-file.srt`. It is not published to npm.

## What it checks

| Rule | Level | Meaning |
|---|---|---|
| `parse` | error | A block has no valid time line |
| `overlap` | error | A cue starts before the previous one ends |
| `out-of-order` | error | A cue starts before the previous one starts |
| `negative-duration` | error | A cue ends at or before its start |
| `empty` | error | A cue has no text |
| `reading-speed` | warning | More than 17 characters per second |
| `line-length` | warning | A line longer than 42 characters |
| `too-many-lines` | warning | More than 2 lines |
| `too-short` / `too-long` | warning | On screen under 0.7 s or over 7 s |
| `index` / `missing-index` | warning | Cue numbers missing or not 1, 2, 3… |
| `time-format` | warning | `.` instead of `,` before the milliseconds |
| `gap` | note | Less than `--min-gap` ms after the previous cue (off by default) |

The default limits are common subtitling guidelines, not a standard. Change them with `--max-cps`, `--max-line`, `--max-lines`, `--min-duration`, `--max-duration` and `--min-gap`. Formatting tags such as `<i>` and `{\an8}` are not counted as text.

## What `--fix` does and does not do

It does: sort cues by start time, renumber them, end a cue just before the next one starts when they overlap, give zero-length cues a minimum duration, delete empty cues, strip trailing spaces, write `,` in times, and re-wrap over-long lines at spaces into balanced lines.

It does not: change any words, move any start time, split a cue in two, or slow down a cue that is too fast to read. Those need a person. Problems it cannot repair stay in the report, so run `srt-lint` again on the fixed file.

The original file is never touched unless you add `--in-place`.

## Other options

- `--json` prints the report as JSON for scripts and CI.
- Exit code `0` means no errors, `1` errors found, `2` bad usage or unreadable file. Warnings do not fail the run.

## Use as a library

```js
const { lint, fix, stringify } = require('./lib/srt.js');
const { cues, problems } = lint(text, { maxCps: 20 });
const repaired = stringify(fix(cues));
```

## Tests

`npm test` runs 15 tests with Node's built-in runner: parsing (BOM, CRLF, numeric text lines, broken blocks), every rule, the repair guarantees (no word changed, no start time moved, clean files unchanged) and the command line. It was also run on two real 100+ cue subtitle files. Not tested: files in encodings other than UTF-8, and other subtitle formats (`.vtt`, `.ass`), which are not supported.

## Video

A 5-minute walkthrough on the Explained by Kamran channel (goes public on 14 December 2026): what an `.srt` file is, real runs of the tool on a broken sample and on a real subtitle file, and what `--fix` cannot do.

https://www.youtube.com/watch?v=RAxuHjovTDA

## License

MIT
