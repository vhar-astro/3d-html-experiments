#!/usr/bin/env node
// fly.mjs - deterministic stepped capture of the scripted tour into the recording layout pack.mjs consumes.
//
//   node tools/fly.mjs --out <recDir> [--html <file>] [--fps 60] [--from 0 --to 60] [--w 2560 --h 1440]
//                      [--jpegq 93] [--lossless auto|none|"a-b,c-d"(seconds)] [--stills <dir>] [--no-tour] [--resume]
//
// recDir/frames/f%05d.jpg    every frame (file number = absolute tour frame index n; tour time = n / fps)
// recDir/lossless/f%05d.png  the frames pack.mjs needs losslessly (tools/packplan.mjs) or the requested ranges
// recDir/meta.json           {fps, from, to, w, h, frameCount, crossings, dims, ...}
// --stills <dir>             also renders the six fixed stills (32 frames stepped, lossless PNG, <i>_<key>.png)
// Frames are captured with canvas.toBlob() in the page (identical to a screenshot of the canvas, verified bit-exact,
// 4x faster than Page.captureScreenshot) and written to disk asynchronously.
// Exit code != 0 on any DG.errors / console error / page error (also recorded in meta.json).
import { mkdir, rm, writeFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { launch, gpuLock, parseArgs, openPage, ROOT, DIM_KEYS } from './lib.mjs';
import { build } from './build.mjs';
import { losslessFrames } from './packplan.mjs';

const A = parseArgs(process.argv.slice(2));
const num = (v, d) => (v === undefined || v === true ? d : Number(v));
if (typeof A.out !== 'string') { console.error('usage: node tools/fly.mjs --out <recDir> [--html f] [--fps 60] [--from 0 --to 60] [--w 2560 --h 1440] [--jpegq 93] [--lossless auto|none|a-b,c-d] [--stills dir] [--no-tour] [--resume]'); process.exit(2); }
const OUT = resolve(A.out);
const FPS = num(A.fps, 60), W = num(A.w, 2560), H = num(A.h, 1440), JQ = num(A.jpegq, 93) / 100;
const FROM = num(A.from, 0), TO = num(A.to, 60);
const LEAD = 30, SEG = 10;
const doTour = !A['no-tour'];
const T0 = Date.now();

// ---------------------------------------------------------------- bundle
let bundleFile, cleanup = async () => {}, bundleInfo = {};
if (typeof A.html === 'string') {
  bundleFile = resolve(A.html);
  bundleInfo = { file: bundleFile, minified: 'unknown (supplied)' };
} else {
  const dir = join(ROOT, 'out', '.tmp', `fly-${process.pid}-${Date.now().toString(36)}`);
  await mkdir(dir, { recursive: true });
  bundleFile = join(dir, 'index.html');
  cleanup = () => rm(dir, { recursive: true, force: true });
  try {
    const r = await build({ min: true, out: bundleFile, quiet: true });
    bundleInfo = { file: 'fresh minified build', minified: true, bytes: r.bytes, gzip: r.gz };
  } catch (e) { console.error(e.message); await cleanup(); process.exit(1); }
}

// ---------------------------------------------------------------- plan
const crossings = DIM_KEYS.map((_, k) => (k + 1) * SEG);
const n0 = Math.round(FROM * FPS), n1 = Math.round(TO * FPS) - 1; // inclusive
const meta = { fps: FPS, from: FROM, to: TO, w: W, h: H, frameCount: n1 - n0 + 1, crossings, dims: DIM_KEYS };
let ll = new Set();
const llArg = A.lossless === undefined ? 'auto' : String(A.lossless);
if (llArg === 'auto') ll = losslessFrames(meta, n0, n1);
else if (llArg !== 'none') {
  for (const r of llArg.split(',')) {
    const [a, b] = r.split('-').map(Number);
    for (let i = Math.round(a * FPS); i < Math.round((b ?? a) * FPS) + (b === undefined ? 1 : 0); i++) if (i >= n0 && i <= n1) ll.add(i);
  }
}
const f5 = (i) => 'f' + String(i).padStart(5, '0');
const framesDir = join(OUT, 'frames'), llDir = join(OUT, 'lossless');

// resume: restart at the first frame whose outputs are incomplete
let start = n0;
if (A.resume && doTour) {
  while (start <= n1 && existsSync(join(framesDir, f5(start) + '.jpg')) && (!ll.has(start) || existsSync(join(llDir, f5(start) + '.png')))) start++;
  if (start > n0) console.log(`resume: frames ${n0}..${start - 1} already present, continuing at ${start}`);
} else if (doTour) {
  await rm(framesDir, { recursive: true, force: true });
  await rm(llDir, { recursive: true, force: true });
}
if (doTour) { await mkdir(framesDir, { recursive: true }); await mkdir(llDir, { recursive: true }); }
await mkdir(OUT, { recursive: true });

// ---------------------------------------------------------------- run
const release = await gpuLock('shared');
const browser = await launch({ w: W, h: H });
const logs = [];
let exitCode = 0;
const writes = new Set();
let saved = 0, savedBytes = 0;
const total = n1 - start + 1;
let nextReport = 0.05;
let tCap0 = 0;
const track = (p) => { writes.add(p); p.finally(() => writes.delete(p)); return p; };
const stillDir = typeof A.stills === 'string' ? resolve(A.stills) : null;
if (stillDir) await mkdir(stillDir, { recursive: true });
const stillsDone = [];
try {
  const { page, ok } = await openPage(browser, `${pathToFileURL(bundleFile).href}?cap&res=${W}x${H}`, { w: W, h: H, onLog: (t, m) => logs.push(`[${t}] ${m}`) });
  const dgErrors = () => page.evaluate(() => DG.errors.map((e) => ({ file: e.file, line: e.line, msg: e.msg })));
  let errs = await dgErrors().catch(() => []);
  if (ok !== true || errs.length) {
    for (const e of errs) console.log(`${e.file}:${e.line}: ${e.msg}`);
    throw new Error(ok !== true ? String(ok) : `${errs.length} shader/engine error(s) after load - recording aborted`);
  }
  meta.chrome = await browser.version();
  meta.bundle = bundleInfo;

  await page.exposeFunction('__save', (kind, n, key, b64) => {
    const buf = Buffer.from(b64, 'base64');
    savedBytes += buf.length;
    let file;
    if (kind === 'jpg') file = join(framesDir, f5(n) + '.jpg');
    else if (kind === 'png') file = join(llDir, f5(n) + '.png');
    else file = join(stillDir, `${n}_${key}.png`);
    track(writeFile(file, buf));
    if (kind === 'jpg') {
      saved++;
      if (saved / total >= nextReport) {
        const el = (Date.now() - tCap0) / 1000;
        console.log(`  ${(100 * saved / total).toFixed(0).padStart(3)}%  frame ${n}  t=${(n / FPS).toFixed(2)}s  ${(saved / el).toFixed(1)} fps  elapsed ${el.toFixed(0)}s  eta ${((total - saved) / (saved / el)).toFixed(0)}s`);
        nextReport += 0.05;
      }
    }
    return writes.size > 48 ? Promise.race(writes).then(() => 0) : 0;
  });

  if (doTour) {
    console.log(`tour capture: frames ${start}..${n1} (${total}) at ${W}x${H}, ${FPS} fps, jpeg q${(JQ * 100) | 0}, ${[...ll].filter((i) => i >= start).length} lossless frames`);
    tCap0 = Date.now();
    const res = await page.evaluate(async (o) => {
      const c = document.querySelector('canvas');
      const dt = 1 / o.fps;
      const ll = new Set(o.ll);
      const blob = (type, q) => new Promise((r) => c.toBlob(r, type, q));
      const b64 = (b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.slice(f.result.indexOf(',') + 1)); f.readAsDataURL(b); });
      DG.resetHistory();
      for (let k = o.lead; k > 0; k--) {           // warm TAA history; not saved. The tour loops: negative times wrap by +60
        const n = o.start - k, t = n / o.fps;
        DG.fly(t < 0 ? t + 60 : t); DG.frame(t, dt);
        if (k % 4 === 0) await DG.flush();
      }
      await DG.flush();
      const pending = [];
      let aborted = null;
      for (let n = o.start; n <= o.end; n++) {
        const t = n / o.fps;
        DG.fly(t); DG.frame(t, dt);
        const jp = blob('image/jpeg', o.q);
        const pn = ll.has(n) ? blob('image/png') : null;
        pending.push((async () => {
          await window.__save('jpg', n, '', await b64(await jp));
          if (pn) await window.__save('png', n, '', await b64(await pn));
        })());
        await jp;                                  // keeps the GPU queue shallow and each frame in its own task
        if (pending.length >= 6) await pending.shift();
        if (n % 120 === 0 && DG.errors.length) { aborted = n; break; }
      }
      await Promise.all(pending);
      return { aborted };
    }, { start, end: n1, fps: FPS, lead: LEAD, q: JQ, ll: [...ll] });
    await Promise.all(writes);
    const el = (Date.now() - tCap0) / 1000;
    console.log(`tour done: ${saved} frames in ${el.toFixed(1)} s (${(saved / el).toFixed(2)} fps), ${(savedBytes / 1e6).toFixed(0)} MB written`);
    meta.captureSeconds = Math.round(el * 10) / 10;
    if (res.aborted !== null) console.log(`aborted at frame ${res.aborted}: engine reported errors`);
  }

  if (stillDir) {
    const ts0 = Date.now();
    await page.evaluate(async (o) => {
      const c = document.querySelector('canvas');
      const dt = 1 / 60;
      const b64 = (b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.slice(f.result.indexOf(',') + 1)); f.readAsDataURL(b); });
      for (let i = 0; i < DG.dims.length; i++) {
        const time = DG.still(i);
        for (let f = 0; f < 32; f++) { DG.frame(time - (31 - f) * dt, dt); if (f % 4 === 3) await DG.flush(); }
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        await window.__save('still', i, DG.dims[i].key, await b64(blob));
      }
    }, {});
    await Promise.all(writes);
    for (let i = 0; i < DIM_KEYS.length; i++) stillsDone.push(`${i}_${DIM_KEYS[i]}.png`);
    console.log(`stills: ${stillsDone.length} PNG in ${((Date.now() - ts0) / 1000).toFixed(1)} s -> ${stillDir}`);
  }

  errs = await dgErrors();
  meta.errors = errs;
  meta.consoleErrors = logs;
  if (errs.length) for (const e of errs) console.log(`DG.errors: ${e.file}:${e.line}: ${e.msg}`);
  if (logs.length) for (const l of logs) console.log(l);
  if (errs.length || logs.length) exitCode = 1;
  if (doTour && saved !== total && exitCode === 0) { console.log(`ERROR: expected ${total} frames, saved ${saved}`); exitCode = 1; }
} catch (e) {
  console.error('ERROR: ' + (e && e.message || e));
  meta.errors = [...(meta.errors || []), { msg: String(e && e.message || e) }];
  meta.consoleErrors = logs;
  for (const l of logs) console.log(l);
  exitCode = 1;
} finally {
  await Promise.allSettled([...writes]);
  try { await browser.close(); } catch { /* ignore */ }
  release();
  await cleanup();
  meta.lossless = llArg === 'none' ? 'none' : `${ll.size} frames (${llArg})`;
  if (doTour || exitCode) await writeFile(join(OUT, 'meta.json'), JSON.stringify(meta, null, 1));
  console.log(`${exitCode ? 'FAILED' : 'ok'} (${((Date.now() - T0) / 1000).toFixed(1)} s total)`);
  process.exit(exitCode);
}
