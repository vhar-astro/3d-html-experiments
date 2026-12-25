#!/usr/bin/env node
// bench.mjs - the performance gate: real-time `?bench` run of the scripted tour with GPU timestamp queries.
//
//   node tools/bench.mjs --out <dir> [--html <file>] [--secs 60] [--w 2560 --h 1440] [--scale 6.8,9.4]
//
// Takes the EXCLUSIVE GPU lock. Writes <dir>/report.json (summary + raw per-frame arrays), frames.csv, report.md.
// --scale a,b adds a clearly labelled ESTIMATE table (measured ms / factor) for hardware faster than this machine.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, gpuLock, parseArgs, openPage, ROOT, DIM_KEYS } from './lib.mjs';
import { build } from './build.mjs';

const A = parseArgs(process.argv.slice(2));
const num = (v, d) => (v === undefined || v === true ? d : Number(v));
if (typeof A.out !== 'string') { console.error('usage: node tools/bench.mjs --out <dir> [--html f] [--secs 60] [--w 2560 --h 1440] [--scale 6.8,9.4]'); process.exit(2); }
const OUT = resolve(A.out);
const SECS = num(A.secs, 60), W = num(A.w, 2560), H = num(A.h, 1440);
const SCALES = typeof A.scale === 'string' ? A.scale.split(',').map(Number).filter((x) => x > 0) : [];
const T0 = Date.now();

let bundleFile, cleanup = async () => {}, bundleDesc;
if (typeof A.html === 'string') { bundleFile = resolve(A.html); bundleDesc = `supplied file ${bundleFile}`; }
else {
  const dir = join(ROOT, 'out', '.tmp', `bench-${process.pid}-${Date.now().toString(36)}`);
  await mkdir(dir, { recursive: true });
  bundleFile = join(dir, 'index.html');
  cleanup = () => rm(dir, { recursive: true, force: true });
  try { const r = await build({ min: true, out: bundleFile, quiet: true }); bundleDesc = `fresh minified build, ${r.bytes} bytes (${r.gz} gzip)`; } catch (e) { console.error(e.message); await cleanup(); process.exit(1); }
}
await mkdir(OUT, { recursive: true });

const release = await gpuLock('exclusive');
const browser = await launch({ w: W, h: H });
const logs = [];
let exitCode = 0;
let rep = null, chrome = '';
try {
  chrome = await browser.version();
  const url = `${pathToFileURL(bundleFile).href}?bench=${SECS}&res=${W}x${H}`;
  const { page, ok } = await openPage(browser, url, { w: W, h: H, onLog: (t, m) => logs.push(`[${t}] ${m}`) });
  const errs = await page.evaluate(() => DG.errors.map((e) => `${e.file}:${e.line}: ${e.msg}`)).catch(() => []);
  if (ok !== true || errs.length) { for (const e of errs) console.log(e); throw new Error(ok !== true ? String(ok) : 'engine/shader errors after load'); }
  console.log(`bench: ${SECS} s at ${W}x${H} (exclusive GPU lock held)...`);
  await page.waitForFunction(() => !!window.__bench, { timeout: (SECS + 180) * 1000, polling: 500 });
  rep = await page.evaluate(() => window.__bench);
  const errs2 = await page.evaluate(() => DG.errors.map((e) => `${e.file}:${e.line}: ${e.msg}`));
  if (errs2.length) { for (const e of errs2) console.log('DG.errors: ' + e); exitCode = 1; }
} catch (e) {
  console.error('ERROR: ' + (e && e.message || e));
  exitCode = 1;
} finally {
  for (const l of logs) console.log(l);
  if (logs.length) exitCode = 1;
  try { await browser.close(); } catch { /* ignore */ }
  release();
  await cleanup();
}
if (!rep) process.exit(exitCode || 1);

// ------------------------------------------------------------------ analysis
const raw = rep.raw;
const n = rep.frames;
const has = (k) => Array.isArray(raw[k]) && raw[k].length === n;
const tour = has('tourS') ? raw.tourS : (() => { let t = 0; return raw.rafMs.map((v, i) => (i ? (t += v / 1000) : 0)); })(); // fallback: integrate rAF intervals
const tourNote = has('tourS') ? '' : ' (tour time reconstructed by integrating rAF intervals: engine did not supply tourS)';
const dimOf = (t) => DIM_KEYS[Math.min(DIM_KEYS.length - 1, Math.floor((((t % 60) + 60) % 60) / 10))];
const crossK = (t) => { const k = Math.round(t / 10); return k >= 1 && Math.abs(t - 10 * k) <= 1 ? k : 0; };
const pass = { scene: 'sceneMs', taa: 'taaMs', particles: 'particlesMs', bloom: 'bloomMs', final: 'finalMs' };
const hasPass = Object.values(pass).every(has);
const gpu = raw.gpuMs, raf = raw.rafMs;
const sortedAsc = (a) => Float64Array.from(a).sort();
const pct = (s, p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))] ?? 0;
const sumv = (a) => a.reduce((x, y) => x + y, 0);
const stat = (arr) => {
  if (!arr.length) return { n: 0, avg: NaN, p50: NaN, p95: NaN, p99: NaN, max: NaN };
  const s = sortedAsc(arr);
  return { n: arr.length, avg: sumv(arr) / arr.length, p50: pct(s, 0.5), p95: pct(s, 0.95), p99: pct(s, 0.99), max: s[s.length - 1] };
};
const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : 'n/a');

const frames = [];
for (let i = 0; i < n; i++) frames.push({ i, t: tour[i], dim: dimOf(tour[i]), cross: crossK(tour[i]), raf: raf[i], gpu: gpu[i], p: Object.fromEntries(Object.entries(pass).map(([k, a]) => [k, has(a) ? raw[a][i] : NaN])) });
// the first frame's rAF interval is the gap since page start, not a frame time
const framesRaf = frames.filter((x) => x.i > 0);
const gStat = stat(gpu), rStat = stat(framesRaf.map((x) => x.raf));
const over = gpu.filter((v) => v > 16.7).length, overRaf = framesRaf.filter((x) => x.raf > 20).length;
const perDim = DIM_KEYS.map((k) => { const a = frames.filter((x) => x.dim === k).map((x) => x.gpu); return { dim: k, ...stat(a) }; });
const crossWin = [1, 2, 3, 4, 5, 6].map((k) => { const a = frames.filter((x) => x.cross === k).map((x) => x.gpu); return { k, t: k * 10, ...stat(a) }; });
const crossAll = stat(frames.filter((x) => x.cross).map((x) => x.gpu));
const passAvg = hasPass ? Object.fromEntries(Object.keys(pass).map((k) => [k, sumv(frames.map((x) => x.p[k])) / n])) : rep.passAvgMs;
const worst = frames.slice().sort((a, b) => b.gpu - a.gpu).slice(0, 10);

// timestamp quantisation: values that are all multiples of 0.1 ms (Chrome's default 100 us) would be suspicious
const quant = (() => {
  const a = Array.from(raw.sceneMs ?? gpu).filter((v) => v > 0);
  if (!a.length) return 'unknown (no timestamps)';
  const onGrid = (step) => a.filter((v) => Math.abs(v / step - Math.round(v / step)) < 1e-3).length / a.length;
  const g100 = onGrid(0.1);
  return g100 > 0.95 ? `YES, values sit on a 0.1 ms grid (${(100 * g100).toFixed(0)} % of scene-pass samples): timestamps look quantised` : `no, values are not on a 0.1 ms grid (${(100 * g100).toFixed(0)} % of scene-pass samples); run used --enable-webgpu-developer-features`;
})();
const adapterStr = rep.adapter ? [rep.adapter.vendor, rep.adapter.architecture, rep.adapter.description].filter(Boolean).join(' / ') : '(adapter info unavailable)';

// ------------------------------------------------------------------ outputs
const summary = {
  generated: new Date().toISOString(), chrome, adapter: rep.adapter, adapterString: adapterStr, resolution: rep.resolution, seconds: rep.seconds, frames: n,
  bundle: bundleDesc, timestamps: rep.timestamps, timestampQuantisation: quant,
  gpuMs: gStat, rafMs: rStat, over16_7ms_gpu: over, over16_7ms_raf: overRaf, passAvgMs: passAvg,
  perDimension: perDim, crossingWindows: crossWin, crossingAll: crossAll,
  worstFrames: worst.map((x) => ({ frame: x.i, tourS: x.t, dimension: x.dim, gpuMs: x.gpu, rafMs: x.raf })),
  projection: SCALES.length ? { note: 'ESTIMATE: measured ms divided by an assumed speed factor; not a measurement', factors: SCALES, gpuMs: SCALES.map((s) => ({ factor: s, avg: gStat.avg / s, p99: gStat.p99 / s, max: gStat.max / s })) } : null,
};
await writeFile(join(OUT, 'report.json'), JSON.stringify({ summary, raw: rep.raw }));
let csv = 'frame,tour_s,dimension,crossing_window,raf_ms,gpu_ms,scene_ms,taa_ms,particles_ms,bloom_ms,final_ms\n';
for (const x of frames) csv += [x.i, x.t.toFixed(4), x.dim, x.cross ? 1 : 0, x.raf.toFixed(3), x.gpu.toFixed(3), ...Object.keys(pass).map((k) => (Number.isFinite(x.p[k]) ? x.p[k].toFixed(3) : ''))].join(',') + '\n';
await writeFile(join(OUT, 'frames.csv'), csv);

const row = (cells) => '| ' + cells.join(' | ') + ' |';
const tbl = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');
const sRow = (label, s) => [label, s.n, f(s.avg), f(s.p50), f(s.p95), f(s.p99), f(s.max)];
let md = `# Performance report

**Measured on the development machine, not on the target hardware.**

- Adapter: ${adapterStr}
- Browser: ${chrome}
- Resolution: ${rep.resolution}, real-time requestAnimationFrame loop, scripted tour (${rep.seconds} s requested)
- Frames recorded: ${n}${tourNote}
- Bundle: ${bundleDesc}
- GPU timestamps: ${rep.timestamps ? 'available' : '**NOT available - GPU numbers below are zero**'}; quantised: ${quant}
- GPU frame time = first to last timestamp of the frame's passes (scene, TAA, particles, bloom, final).

## GPU frame time (ms)
${tbl(['', 'frames', 'avg', 'p50', 'p95', 'p99', 'max'], [sRow('GPU total', gStat), sRow('rAF interval', rStat)])}

- Frames with GPU time > 16.7 ms: **${over}** of ${n}
- Frames with rAF interval > 20 ms (a missed 60 Hz vsync; headless Chrome paces rAF at 60 Hz, so this is not a 180 Hz display measurement): ${overRaf} of ${framesRaf.length} (first frame excluded)

## Per-pass averages (ms)
${tbl(Object.keys(passAvg), [Object.values(passAvg).map((v) => f(v, 3))])}

## Per dimension (GPU total, ms)
${tbl(['dimension', 'frames', 'avg', 'p50', 'p95', 'p99', 'max'], perDim.map((d) => sRow(d.dim, d)))}

## Portal crossing windows (+-1 s around each crossing; GPU total, ms)
${tbl(['crossing', 'frames', 'avg', 'p50', 'p95', 'p99', 'max'], [...crossWin.map((c) => sRow(`c${c.k - 1} @ ${c.t} s`, c)), sRow('all windows', crossAll)])}

## 10 worst frames (GPU total)
${tbl(['rank', 'frame', 'tour s', 'dimension', 'GPU ms', 'rAF ms'], worst.map((x, r) => [r + 1, x.i, f(x.t, 3), x.dim, f(x.gpu), f(x.raf)]))}
`;
if (SCALES.length) {
  md += `
## Projection to target hardware (ESTIMATE: measured ms / factor)

**This is an estimate, not a measurement.** The target GPU was not available; each figure is the measured value above divided by an assumed speed ratio between the target GPU and this one. The real factor depends on the shader mix (bandwidth vs ALU bound) and has not been verified.

${tbl(['assumed factor', 'avg ms', 'p99 ms', 'max ms', 'goal'], gStat.n ? SCALES.map((s) => [`${s}x`, f(gStat.avg / s), f(gStat.p99 / s), f(gStat.max / s), `avg <= 11 ${gStat.avg / s <= 11 ? 'met' : 'NOT met'}; max <= 16.7 ${gStat.max / s <= 16.7 ? 'met' : 'NOT met'}`]) : [])}
`;
}
await writeFile(join(OUT, 'report.md'), md);
console.log(md.split('\n').filter((l) => /^- |^\| (GPU|rAF)/.test(l)).slice(0, 12).join('\n'));
console.log(`GPU ms avg ${f(gStat.avg)} p99 ${f(gStat.p99)} max ${f(gStat.max)}; >16.7 ms: ${over}/${n}`);
console.log(`wrote ${OUT}/{report.md,report.json,frames.csv} (${((Date.now() - T0) / 1000).toFixed(0)} s)`);
process.exit(exitCode);
