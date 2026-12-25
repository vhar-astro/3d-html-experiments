#!/usr/bin/env node
// pack.mjs - turn a recorded fly-through + stills into a folder of still-image evidence
// for a reviewer that cannot play video.
//
//   node tools/pack.mjs --rec <recDir> --stills <stillsDir> --out <packDir> [--bursts "3,6.5,13"] [--keep-tmp]
//
// recDir:   frames/f%05d.jpg (all frames), lossless/f%05d.png (some ranges), meta.json
//           (file number = absolute tour frame index; tour time = index / fps)
// stillsDir: 0_crystals.png ... 5_bridges.png
// Needs ffmpeg + ImageMagick (`magick`). Deterministic; the pack folder is rebuilt on every run.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultBurstTimes, burstStart, crossingPair } from './packplan.mjs';

const T0 = Date.now();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CPUS = Math.max(2, os.cpus().length);

// ------------------------------------------------------------------ args
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const k = a.slice(2);
    const nxt = process.argv[i + 1];
    if (nxt === undefined || nxt.startsWith('--')) args[k] = true; else { args[k] = nxt; i++; }
  }
}
for (const k of ['rec', 'stills', 'out']) if (typeof args[k] !== 'string') { console.error('usage: node tools/pack.mjs --rec <recDir> --stills <stillsDir> --out <packDir> [--bursts "3,6.5,..."]'); process.exit(2); }
const REC = path.resolve(args.rec);
const STILLS = path.resolve(args.stills);
const OUT = path.resolve(args.out);

// ------------------------------------------------------------------ helpers
const run = (cmd, a, opts = {}) => new Promise((res, rej) => {
  const p = spawn(cmd, a, { stdio: ['pipe', 'pipe', 'pipe'] });
  const so = [], se = [];
  p.stdout.on('data', (d) => so.push(d));
  p.stderr.on('data', (d) => { se.push(d); });
  p.on('error', rej);
  p.on('close', (code) => {
    if (code) rej(new Error(`${cmd} ${a.join(' ').slice(0, 400)}\n${Buffer.concat(se).toString().slice(-1000)}`));
    else res(Buffer.concat(so));
  });
  p.stdin.on('error', () => {});
  p.stdin.end(opts.input);
});
// reproducible outputs: no timestamps in PNG metadata
const mg = (...a) => { const o = a.pop(); return run('magick', [...a, '+set', 'date:create', '+set', 'date:modify', '-define', 'png:exclude-chunk=tIME,tEXt,zTXt,iTXt', o]); };
async function pool(tasks, n = CPUS - 2) {
  let next = 0;
  const worker = async () => { while (next < tasks.length) { const t = tasks[next++]; await t(); } };
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, worker));
}
const pad = (n, w) => String(n).padStart(w, '0');
const f5 = (i) => 'f' + pad(i, 5);
const tfmt = (t, dec) => { const s = t.toFixed(dec); const [a, b] = s.split('.'); return pad(a, 2) + (b !== undefined ? '.' + b : ''); };
const ensure = (d) => fs.mkdirSync(d, { recursive: true });
const FONT = ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf', '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'].find((f) => fs.existsSync(f));
const fontArgs = FONT ? ['-font', FONT] : [];
const timings = {};
const timed = async (name, fn) => { const t = Date.now(); const r = await fn(); timings[name] = (Date.now() - t) / 1000; return r; };

// ------------------------------------------------------------------ inputs
const meta = JSON.parse(fs.readFileSync(path.join(REC, 'meta.json'), 'utf8'));
const FPS = meta.fps;
const FR_DIR = path.join(REC, 'frames');
const LL_DIR = path.join(REC, 'lossless');
const jpgNums = fs.readdirSync(FR_DIR).map((f) => /^f(\d+)\.jpg$/.exec(f)).filter(Boolean).map((m) => +m[1]).sort((a, b) => a - b);
if (!jpgNums.length) throw new Error('no frames/f*.jpg found');
const FIRST = jpgNums[0];
const LAST = jpgNums[jpgNums.length - 1];
if (LAST - FIRST + 1 !== jpgNums.length) throw new Error(`frames are not contiguous (${jpgNums.length} files for range ${FIRST}..${LAST})`);
const llSet = new Set(fs.existsSync(LL_DIR) ? fs.readdirSync(LL_DIR).map((f) => /^f(\d+)\.png$/.exec(f)).filter(Boolean).map((m) => +m[1]) : []);
const jpgPath = (i) => path.join(FR_DIR, f5(i) + '.jpg');
const pngPath = (i) => path.join(LL_DIR, f5(i) + '.png');
const clampIdx = (i) => Math.min(LAST, Math.max(FIRST, i));
const timeOf = (i) => i / FPS;
const idxOf = (t) => clampIdx(Math.round(t * FPS));
const DIMS = meta.dims || [];
const CROSS = meta.crossings || [];
// dimension k spans [start_k, end_k): crossings[k] is the end of dimension k
const dimStart = (k) => (k === 0 ? 0 : CROSS[k - 1]);
const dimEnd = (k) => CROSS[k];
const dimAt = (t) => { for (let k = 0; k < DIMS.length; k++) if (t < dimEnd(k)) return k; return DIMS.length - 1; };
const dimName = (k) => DIMS[k] ?? `dim${k}`;
const W = meta.w;
const H = meta.h;
const HW = Math.floor(W / 2);
const HH = Math.floor(H / 2);
const CW = 1280;
const CH = 720;
const cropX = Math.max(0, Math.floor((W - CW) / 2));
const cropY = Math.max(0, Math.floor((H - CH) / 2));
const notes = []; // fallbacks etc., reported in README

// ------------------------------------------------------------------ output layout
for (const d of ['stills', 'stills_tiles', 'tour']) fs.rmSync(path.join(OUT, d), { recursive: true, force: true });
fs.rmSync(path.join(OUT, 'README.txt'), { force: true });
for (const d of ['stills', 'stills_tiles', 'tour/overview', 'tour/sheets', 'tour/bursts', 'tour/crossings', 'tour/pops']) ensure(path.join(OUT, d));
const TMP = path.join(root, 'out/tools', 'pack-tmp-' + process.pid);
fs.rmSync(TMP, { recursive: true, force: true });
ensure(TMP);

// frame source honouring lossless availability
const best = (i) => (llSet.has(i) ? { p: pngPath(i), lossless: true } : { p: jpgPath(i), lossless: false });

// ------------------------------------------------------------------ 1. stills + tiles
const stillFiles = fs.readdirSync(STILLS).filter((f) => /^\d+_.*\.png$/.test(f)).sort();
async function doStills() {
  const tasks = [];
  for (const f of stillFiles) {
    fs.copyFileSync(path.join(STILLS, f), path.join(OUT, 'stills', f));
    const base = f.replace(/\.png$/, '');
    tasks.push(async () => {
      const tmpPat = path.join(TMP, `${base}_%d.png`);
      await mg(path.join(STILLS, f), '-crop', `${HW}x${HH}`, '+repage', tmpPat);
      ['tl', 'tr', 'bl', 'br'].forEach((s, n) => fs.renameSync(path.join(TMP, `${base}_${n}.png`), path.join(OUT, 'stills_tiles', `${base}_${s}.png`)));
    });
  }
  await pool(tasks);
}

// ------------------------------------------------------------------ 2. tour.mp4
async function doMp4() {
  // encode N independent segments in parallel (each starts with a keyframe), then join them without re-encoding
  const total = LAST - FIRST + 1;
  const segs = Math.max(1, Math.min(6, Math.floor(total / 120)));
  const per = Math.ceil(total / segs);
  const parts = [];
  await pool(Array.from({ length: segs }, (_, g) => async () => {
    const s0 = g * per, n = Math.min(per, total - s0);
    if (n <= 0) return;
    const f = path.join(TMP, `seg${g}.mp4`);
    parts[g] = f;
    await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(FPS), '-start_number', String(FIRST + s0), '-i', path.join(FR_DIR, 'f%05d.jpg'), '-frames:v', String(n), '-filter_threads', '1',
      '-vf', 'scale=in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-r', String(FPS), '-threads', '4', f]);
  }), segs);
  const list = path.join(TMP, 'segs.txt');
  fs.writeFileSync(list, parts.filter(Boolean).map((f) => `file '${f}'`).join('\n') + '\n');
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', path.join(OUT, 'tour/tour.mp4')]);
}

// ------------------------------------------------------------------ 3. overview + sheets
const durationEnd = LAST / FPS;
async function doOverview() {
  const tasks = [];
  for (let t = 0; idxOf(t) <= LAST && Math.round(t * FPS) <= LAST; t += 0.5) {
    const i = idxOf(t);
    tasks.push(() => mg(jpgPath(i), '-filter', 'Lanczos', '-resize', `${CW}x${CH}!`, '-quality', '92', path.join(OUT, 'tour/overview', `t${tfmt(t, 1)}.jpg`)));
  }
  await pool(tasks);
  return tasks.length;
}
async function doSheets() {
  const tasks = [];
  const sheets = [];
  for (let k = 0; k < DIMS.length; k++) {
    const times = [];
    for (let j = 0; j < 20; j++) { const t = dimStart(k) + 0.5 * j; if (t < dimEnd(k) && Math.round(t * FPS) <= LAST) times.push(t); }
    const thumbs = times.map((t, j) => path.join(TMP, `th_${k}_${pad(j, 2)}.png`));
    times.forEach((t, j) => tasks.push(() => mg(jpgPath(idxOf(t)), '-filter', 'Lanczos', '-resize', '512x288!', ...fontArgs, '-pointsize', '13', '-gravity', 'SouthEast',
      '-fill', 'white', '-undercolor', '#000000b0', '-annotate', '+3+3', ` ${t.toFixed(1)} s `, thumbs[j])));
    sheets.push({ k, thumbs });
  }
  await pool(tasks);
  await pool(sheets.filter((x) => x.thumbs.length).map(({ k, thumbs }) => () => mg('montage', ...thumbs, '-tile', '5x4', '-geometry', '512x288+0+0', '-background', 'black', '-quality', '90',
    path.join(OUT, 'tour/sheets', `sheet_${dimName(k)}.jpg`))));
}

// ------------------------------------------------------------------ 4. bursts
const burstTimesAll = typeof args.bursts === 'string' ? args.bursts.split(',').map(Number).filter((x) => Number.isFinite(x)) : defaultBurstTimes({ fps: FPS, crossings: CROSS, dims: DIMS });
// partial recordings: only bursts / crossings that lie inside the recorded frames
const burstTimes = burstTimesAll.filter((bt) => Math.round(bt * FPS) >= FIRST && Math.round(bt * FPS) <= LAST - 3);
if (burstTimes.length < burstTimesAll.length) notes.push(`${burstTimesAll.length - burstTimes.length} burst time(s) lie outside the recorded part of the tour and were skipped`);

async function gray(src, w, h) { // raw 8-bit gray, area-scaled
  const buf = await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', src, '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  return buf;
}
/** window of size (sw x sh) at full-res with the highest local gradient energy; searched on a /4 grid */
async function contrastRegion(src, sw, sh) {
  const s = 4;
  const gw = Math.floor(W / s), gh = Math.floor(H / s);
  const g = await gray(src, gw, gh);
  const ww = Math.floor(sw / s), wh = Math.floor(sh / s);
  // integral image of gradient magnitude
  const I = new Float64Array((gw + 1) * (gh + 1));
  for (let y = 0; y < gh; y++) {
    let row = 0;
    for (let x = 0; x < gw; x++) {
      const v = g[y * gw + x];
      const dx = x + 1 < gw ? Math.abs(g[y * gw + x + 1] - v) : 0;
      const dy = y + 1 < gh ? Math.abs(g[(y + 1) * gw + x] - v) : 0;
      row += dx + dy;
      I[(y + 1) * (gw + 1) + x + 1] = I[y * (gw + 1) + x + 1] + row;
    }
  }
  let bestE = -1, bx = 0, by = 0;
  for (let y = 0; y + wh <= gh; y += 2) {
    for (let x = 0; x + ww <= gw; x += 2) {
      const e = I[(y + wh) * (gw + 1) + x + ww] - I[y * (gw + 1) + x + ww] - I[(y + wh) * (gw + 1) + x] + I[y * (gw + 1) + x];
      if (e > bestE) { bestE = e; bx = x; by = y; }
    }
  }
  return { x: bx * s, y: by * s };
}

const burstReport = [];
async function doBursts() {
  const tasks = [];
  burstTimes.forEach((bt, n) => {
    const kk = pad(n, 2);
    const i0 = burstStart(bt, FPS, FIRST, LAST);
    const frames = [0, 1, 2, 3].map((o) => best(i0 + o));
    const fallback = frames.map((f, o) => (f.lossless ? null : o)).filter((o) => o !== null);
    burstReport.push({ kk, t: timeOf(i0), i0, dim: dimAt(timeOf(i0)), fallback });
    if (fallback.length) notes.push(`burst b${kk}: frame(s) f${fallback.join(',f')} are JPEG-compressed (no lossless frame was available)`);
    tasks.push(async () => {
      const base = `b${kk}_t${tfmt(timeOf(i0), 2)}`;
      const crops = frames.map((f, o) => path.join(OUT, 'tour/bursts', `${base}_f${o}.png`));
      await Promise.all(frames.map((f, o) => mg(f.p, '-crop', `${CW}x${CH}+${cropX}+${cropY}`, '+repage', '-depth', '8', crops[o])));
      for (let o = 0; o < 3; o++) {
        await mg(crops[o], crops[o + 1], '-compose', 'Difference', '-composite', '-evaluate', 'Multiply', '8', '-depth', '8', path.join(OUT, 'tour/bursts', `b${kk}_diff${o}${o + 1}.png`));
      }
      const r = await contrastRegion(frames[0].p, 320, 180);
      const parts = [];
      for (const f of frames) parts.push('(', f.p, '-crop', `320x180+${r.x}+${r.y}`, '+repage', '-filter', 'point', '-resize', '400%', ')');
      await mg(...parts, '+append', '-depth', '8', path.join(OUT, 'tour/bursts', `b${kk}_strip.png`));
      burstReport.find((b) => b.kk === kk).region = r;
    });
  });
  await pool(tasks, Math.max(2, Math.floor(CPUS / 3)));
}

// ------------------------------------------------------------------ 5. crossings
const crossReport = [];
async function doCrossings() {
  const tasks = [];
  CROSS.forEach((ct, k) => {
    const c = Math.round(ct * FPS);
    if (c < FIRST + 1 || c > LAST + 1) return; // crossing not inside a partial recording
    const ci = clampIdx(c);
    let start = ci - 6;
    start = Math.max(FIRST, Math.min(start, LAST - 12)); // keep 13 distinct frames inside the recording
    const labels = [...[6, 5, 4, 3, 2, 1].map((n) => 'm' + n), '00', ...[1, 2, 3, 4, 5, 6].map((n) => 'p' + n)];
    const truncated = start !== ci - 6;
    // the window is nominally centred on the crossing frame; when truncated the label still maps to window position
    const cr = { k, t: ct, truncated };
    crossReport.push(cr);
    if (truncated) notes.push(`crossing c${k} (t=${ct}s) lies at the edge of the recording; its 13-frame window is shifted to stay inside the recorded frames`);
    labels.forEach((lb, j) => tasks.push(() => mg(jpgPath(start + j), '-filter', 'Lanczos', '-resize', `${CW}x${CH}!`, '-quality', '92',
      path.join(OUT, 'tour/crossings', `c${k}_t${pad(Math.round(ct), 2)}_${lb}.jpg`))));
    // approach strip: frames 60, 48, 36, 24, 18, 12 before the crossing frame (the rift fills the view before the nominal time)
    for (const o of [60, 48, 36, 24, 18, 12]) {
      const fi = c - o;
      if (fi < FIRST || fi > LAST) { notes.push(`crossing c${k}: approach frame m${o} lies outside the recorded part of the tour and was skipped`); continue; }
      tasks.push(() => mg(jpgPath(fi), '-filter', 'Lanczos', '-resize', `${CW}x${CH}!`, '-quality', '92', path.join(OUT, 'tour/crossings', `c${k}_approach_m${o}.jpg`)));
    }
    const { before, after } = crossingPair(ct, FPS, FIRST, LAST);
    tasks.push(async () => {
      const fb = best(before), fa = best(after);
      if (!fb.lossless || !fa.lossless) notes.push(`crossing c${k} pair: ${!fb.lossless ? 'before ' : ''}${!fa.lossless ? 'after ' : ''}frame is JPEG-compressed (no lossless frame was available)`);
      const pb = path.join(OUT, 'tour/crossings', `c${k}_pair_before.png`);
      const pa = path.join(OUT, 'tour/crossings', `c${k}_pair_after.png`);
      await Promise.all([fb, fa].map((f, n) => mg(f.p, '-crop', `${CW}x${CH}+${cropX}+${cropY}`, '+repage', '-depth', '8', n ? pa : pb)));
      await mg(pb, pa, '-compose', 'Difference', '-composite', '-evaluate', 'Multiply', '8', '-depth', '8', path.join(OUT, 'tour/crossings', `c${k}_pair_diff.png`));
      cr.before = before; cr.after = after;
    });
  });
  await pool(tasks);
}

// ------------------------------------------------------------------ 6. popscan
const FLOOR = 0.75; // absolute floor on the mean abs difference (0..255 scale)
const RATIO = 3;
async function doPopscan() {
  const N = LAST - FIRST + 1;
  const GW = 160, GH = 90, FS = GW * GH;
  const chunks = Math.min(CPUS - 2, Math.max(1, Math.ceil(N / 60)));
  const per = Math.ceil(N / chunks);
  const all = Buffer.alloc(N * FS);
  const jobs = [];
  for (let c = 0; c < chunks; c++) {
    const s = c * per, n = Math.min(per, N - s);
    if (n <= 0) continue;
    jobs.push(async () => {
      const buf = await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-lowres', '3', '-start_number', String(FIRST + s), '-i', path.join(FR_DIR, 'f%05d.jpg'), '-frames:v', String(n), '-filter_threads', '1',
        '-vf', `scale=${GW}:${GH}:flags=area,format=gray`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
      if (buf.length !== n * FS) throw new Error(`popscan chunk ${c}: got ${buf.length} bytes, want ${n * FS}`);
      buf.copy(all, s * FS);
    });
  }
  await pool(jobs, chunks);
  const mad = new Float64Array(N); // mad[j] = change from frame FIRST+j-1 to FIRST+j ; mad[0] = 0 (unused)
  for (let j = 1; j < N; j++) {
    let sum = 0;
    const a = j * FS, b = (j - 1) * FS;
    for (let p = 0; p < FS; p++) sum += Math.abs(all[a + p] - all[b + p]);
    mad[j] = sum / FS;
  }
  const med = new Float64Array(N);
  const win = [];
  for (let j = 1; j < N; j++) {
    win.length = 0;
    for (let q = Math.max(1, j - 20); q <= Math.min(N - 1, j + 20); q++) win.push(mad[q]);
    win.sort((x, y) => x - y);
    med[j] = win[win.length >> 1];
  }
  const flags = [];
  for (let j = 1; j < N; j++) if (mad[j] > RATIO * med[j] && mad[j] > FLOOR) flags.push(j);
  // csv
  let csv = 'frame,t_s,dimension,mean_abs_diff,local_median,flag\n';
  for (let j = 1; j < N; j++) {
    const i = FIRST + j;
    csv += `${i},${timeOf(i).toFixed(4)},${dimName(dimAt(timeOf(i)))},${mad[j].toFixed(4)},${med[j].toFixed(4)},${flags.includes(j) ? 1 : 0}\n`;
  }
  fs.writeFileSync(path.join(OUT, 'tour/popscan.csv'), csv);
  const nearCross = (i) => { const k = CROSS.findIndex((ct) => Math.abs(i - ct * FPS) <= 1.5); return k; };
  const ranked = flags.slice().sort((a, b) => (mad[b] - med[b]) - (mad[a] - med[a]) || a - b);
  let txt = `Frame-to-frame change over the whole tour (mean absolute difference of consecutive frames, 160x90 grayscale, 0..255 scale).\n`;
  txt += `A frame is flagged when its value is more than ${RATIO}x the median over the surrounding +-20 frames and above ${FLOOR}.\n`;
  txt += `Value at frame N compares frame N-1 with frame N. A single odd frame shows up as two consecutive flags (into it, out of it).\n`;
  txt += `Frames: ${FIRST}..${LAST}   fps ${FPS}   flagged: ${flags.length}\n\n`;
  txt += 'frame   time(s)  dimension   value   local_median  ratio  note\n';
  for (const j of flags) {
    const i = FIRST + j;
    const k = nearCross(i);
    txt += `${String(i).padStart(5)}  ${timeOf(i).toFixed(3).padStart(7)}  ${dimName(dimAt(timeOf(i))).padEnd(10)} ${mad[j].toFixed(2).padStart(6)}  ${med[j].toFixed(2).padStart(12)}  ${(mad[j] / Math.max(med[j], 1e-6)).toFixed(1).padStart(5)}  ${k >= 0 ? `within 1.5 frames of portal crossing at t=${CROSS[k]}s` : ''}\n`;
  }
  if (!flags.length) txt += '(no frames flagged)\n';
  txt += `\nWorst spikes (rank by value minus local median), written to pops/:\n`;
  const worst = ranked.slice(0, 12);
  worst.forEach((j, r) => { const i = FIRST + j; txt += `  p${pad(r + 1, 2)}  frame ${i - 1} -> ${i}  t=${timeOf(i).toFixed(3)}s  ${dimName(dimAt(timeOf(i)))}  value ${mad[j].toFixed(2)}\n`; });
  fs.writeFileSync(path.join(OUT, 'tour/popscan.txt'), txt);

  // plot
  const PW = 1800, PH = 420, L = 60, R = 10, T = 30, B = 40;
  const img = Buffer.alloc(PW * PH * 3, 255);
  const px = (x, y, c) => { if (x >= 0 && x < PW && y >= 0 && y < PH) { const o = (y * PW + x) * 3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; } };
  const sorted = Array.from(mad.slice(1)).sort((a, b) => a - b);
  const ymax = Math.max(1, sorted[sorted.length - 1]);
  const X = (j) => L + Math.round((j / (N - 1)) * (PW - L - R));
  const Y = (v) => PH - B - Math.round((v / ymax) * (PH - T - B));
  CROSS.forEach((ct) => { const j = ct * FPS - FIRST; if (j < 0 || j > N - 1) return; const x = X(j); for (let y = T; y < PH - B; y++) if ((y >> 2) % 2 === 0) px(x, y, [120, 120, 120]); });
  for (let y = T; y < PH - B; y++) { px(L - 1, y, [0, 0, 0]); }
  for (let x = L; x < PW - R; x++) px(x, PH - B, [0, 0, 0]);
  const flagSet = new Set(flags);
  for (let j = 1; j < N; j++) { const x = X(j); const y0 = PH - B, y1 = Y(mad[j]); const col = flagSet.has(j) ? [220, 20, 20] : [40, 90, 200]; for (let y = y1; y <= y0; y++) { px(x, y, col); if (flagSet.has(j)) { px(x - 1, y, col); px(x + 1, y, col); } } }
  await run('magick', ['-size', `${PW}x${PH}`, '-depth', '8', 'rgb:-', ...fontArgs, '-pointsize', '14', '-fill', 'black',
    '-annotate', '+8+20', `frame-to-frame change (mean abs diff, 0-255)  max ${ymax.toFixed(2)}   red = flagged   dashed = portal crossings`,
    '-annotate', `+${L - 6}+${PH - 8}`, `t=${timeOf(FIRST).toFixed(0)}s`, '-gravity', 'SouthEast', '-annotate', `+${R}+8`, `t=${timeOf(LAST).toFixed(1)}s`, '+set', 'date:create', '+set', 'date:modify', '-define', 'png:exclude-chunk=tIME,tEXt,zTXt,iTXt', path.join(OUT, 'tour/popscan.png')], { input: img });
  // pops
  const tasks = [];
  worst.forEach((j, r) => {
    const i = FIRST + j;
    for (const [lab, fi] of [['a', i - 1], ['b', i]]) tasks.push(() => mg(jpgPath(fi), '-filter', 'Lanczos', '-resize', `${CW}x${CH}!`, '-quality', '92', path.join(OUT, 'tour/pops', `p${pad(r + 1, 2)}_t${tfmt(timeOf(i), 2)}_${lab}.jpg`)));
  });
  await pool(tasks);
  return { flags: flags.map((j) => FIRST + j), worst: worst.map((j) => FIRST + j), mad: (j) => mad[j - FIRST] };
}

// ------------------------------------------------------------------ run
let pops;
let overviewCount = 0;
const mp4Promise = timed('tour.mp4', doMp4);
await Promise.all([
  timed('stills+tiles', doStills),
  timed('overview', async () => { overviewCount = await doOverview(); }),
  timed('sheets', doSheets),
  timed('bursts', doBursts),
  timed('crossings', doCrossings),
  timed('popscan', async () => { pops = await doPopscan(); }),
  mp4Promise,
]);

// ------------------------------------------------------------------ README
const dimLines = DIMS.map((d, k) => `  ${k}  ${d.padEnd(10)} tour seconds ${dimStart(k)} to ${dimEnd(k)}`).join('\n');
const crossLines = CROSS.map((c, k) => `  c${k}: tour second ${c}  (frame ${Math.round(c * FPS)})`).join('\n');
const burstLines = burstReport.sort((a, b) => a.kk.localeCompare(b.kk)).map((b) => `  b${b.kk}: tour second ${b.t.toFixed(3)} (frames ${b.i0}-${b.i0 + 3}), dimension ${b.dim} ${dimName(b.dim)}; detail strip region at pixel x=${b.region.x} y=${b.region.y}, 320x180`).join('\n');
const readme = `Review pack: six-dimension fly-through, ${W}x${H}, ${FPS} frames per second.

TIME AND FRAMES
  The tour lasts ${(LAST + 1) / FPS} seconds. Frame number N is shown at tour time N / ${FPS} seconds (frame 0 = 0.000 s).
  File names carry the tour time in seconds wherever a single moment is meant (t<seconds>).

DIMENSIONS (each in its own time span)
${dimLines}

PORTAL CROSSINGS (the camera passes through a portal at these tour times; the dimension changes here)
${crossLines}

FOLDERS
  stills/                  One full-resolution lossless image (${W}x${H}) per dimension: <index>_<name>.png
  stills_tiles/            The same stills cut into four ${HW}x${HH} quadrants at 1:1 pixels: <index>_<name>_{tl,tr,bl,br}.png
                           (tl top-left, tr top-right, bl bottom-left, br bottom-right)
  tour/tour.mp4            The whole tour, ${FPS} fps, H.264, near-lossless.
  tour/overview/           One frame every 0.5 s of tour time, scaled to ${CW}x${CH}: t<seconds>.jpg
  tour/sheets/             sheet_<dimension>.jpg: contact sheet of that dimension, 5 columns x 4 rows, one thumbnail (512x288) every 0.5 s,
                           in time order left-to-right then top-to-bottom, time in seconds printed in the corner.
  tour/bursts/             Four CONSECUTIVE frames (1 frame = ${(1000 / FPS).toFixed(2)} ms) cropped 1:1 from the image centre (${CW}x${CH}) for judging flicker and shimmer:
                             b<NN>_t<seconds>_f0.png .. _f3.png   the four frames in order
                             b<NN>_diff01.png, _diff12.png, _diff23.png   absolute difference of neighbouring frames, multiplied by 8 (black = identical)
                             b<NN>_strip.png   a 320x180 detail region (taken from the full frame at the place with the most local contrast)
                                               enlarged 4x with nearest-neighbour, the four frames side by side in order
${burstLines}
  tour/crossings/          For each portal crossing c<k> (see above), 13 consecutive frames scaled to ${CW}x${CH}:
                           c<k>_t<seconds>_m6 .. m1 (six frames before), _00 (the crossing frame), p1 .. p6 (six frames after).
                           c<k>_approach_m60, m48, m36, m24, m18, m12 (.jpg, ${CW}x${CH}): frames 60, 48, 36, 24, 18 and 12 frames BEFORE the crossing frame, to see the portal opening up as the camera approaches.
                           c<k>_pair_before.png and c<k>_pair_after.png: the two consecutive frames straddling the crossing, 1:1 centre crop ${CW}x${CH}.
                           c<k>_pair_diff.png: their absolute difference multiplied by 8.
  tour/popscan.csv         For every frame: mean absolute difference to the previous frame (160x90 grayscale, 0..255), local median, flag.
  tour/popscan.txt         Frames whose change is unusually high compared with their neighbours, with tour time and dimension.
  tour/popscan.png         Plot of the same values over the whole tour; red = flagged; dashed vertical lines = portal crossings.
  tour/pops/               The ${pops.worst.length} strongest flagged spikes: p<rank>_t<seconds>_a.jpg (previous frame) and _b.jpg (the frame itself), ${CW}x${CH}.
${notes.length ? '\nNOTES\n' + notes.map((n) => '  - ' + n).join('\n') + '\n' : ''}`;
fs.writeFileSync(path.join(OUT, 'README.txt'), readme);

if (!args['keep-tmp']) fs.rmSync(TMP, { recursive: true, force: true });

// ------------------------------------------------------------------ summary
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(OUT);
const bytes = files.reduce((s, f) => s + fs.statSync(f).size, 0);
const cnt = (sub) => files.filter((f) => f.includes(path.sep + sub + path.sep)).length;
console.log(`pack: ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB -> ${OUT}`);
console.log(`  stills ${cnt('stills')}, tiles ${cnt('stills_tiles')}, overview ${cnt('overview')}, sheets ${cnt('sheets')}, bursts ${cnt('bursts')}, crossings ${cnt('crossings')}, pops ${cnt('pops')}, mp4 ${(fs.statSync(path.join(OUT, 'tour/tour.mp4')).size / 1e6).toFixed(1)} MB`);
console.log(`  popscan: ${pops.flags.length} flagged frame(s)${pops.flags.length ? ': ' + pops.flags.slice(0, 16).map((i) => `${i} (t=${timeOf(i).toFixed(2)}s, ${pops.mad(i).toFixed(1)})`).join(', ') : ''}`);
if (notes.length) console.log('  notes: ' + notes.join('; '));
console.log('  timings (s): ' + Object.entries(timings).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ') + `, total ${((Date.now() - T0) / 1000).toFixed(1)}`);
