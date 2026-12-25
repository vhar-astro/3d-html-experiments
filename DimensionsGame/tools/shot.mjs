#!/usr/bin/env node
// Capture / perf tool for dimension authors. Builds a private dev bundle, renders in headless Chrome (WebGPU).
//
//   node tools/shot.mjs --dim crystals --still --out out/crystals.png
//   node tools/shot.mjs --dim 2 --pos 0,5,120 --yaw 10 --pitch -5 [--time 3] --out a.png
//   node tools/shot.mjs --dim robots --fly 4.5 --out a.png          (4.5 s into that dimension's 10 s tour segment)
//   node tools/shot.mjs --tour 9.9,9.98,10,10.02,10.1 --all --out x.png   (global tour times, one continuous run -> x-9.9.png ...)
//   node tools/shot.mjs --dim cells --perf [--all]                  (exclusive GPU lock, 2560x1440, 40+ samples)
// Options: --frames 24 (TAA lead-in frames, stepped by --dt 0.0166) --w 2560 --h 1440 --crop x,y,w,h
//          --all (compile all six dimensions so portals open; default compiles only --dim) --keep (keep temp bundle)
import { launch, buildTemp, gpuLock, parseArgs, dimIndex, openPage, DIM_KEYS } from './lib.mjs';

const A = parseArgs(process.argv.slice(2));
const num = (v, d) => (v === undefined || v === true ? d : Number(v));
const vec = (v) => String(v).split(',').map(Number);
const W = num(A.w, 2560), H = num(A.h, 1440), N = Math.max(1, num(A.frames, 24)), DT = num(A.dt, 1 / 60);
let di = dimIndex(A.dim);
const tours = A.tour !== undefined ? vec(A.tour) : null;
if (tours && di < 0) di = Math.floor((((tours[0] % 60) + 60) % 60) / 10);
if (di < 0 || di >= DIM_KEYS.length) {
  console.error('usage: shot.mjs --dim <' + DIM_KEYS.join('|') + '|0-5> (--still | --pos x,y,z --yaw d --pitch d | --fly s | --tour t[,t..] | --perf) --out file.png');
  process.exit(2);
}
if (!A.perf && !A.out) { console.error('--out file.png is required'); process.exit(2); }
const all = !!A.all || !!tours;

const t0 = Date.now();
// strict for the dimension you asked for (--dim); other authors' broken dimensions are substituted with a warning
const bundle = await buildTemp({ lenient: { strict: A.dim !== undefined ? DIM_KEYS[di] : null, loud: all } })
  .catch((e) => { console.error(e.message); process.exit(1); });
const release = await gpuLock(A.perf ? 'exclusive' : 'shared');
const browser = await launch({ w: W, h: H });
let exitCode = 0;
const logs = [];
try {
  const url = `${bundle.url}?cap&res=${W}x${H}${all ? '' : '&only=' + di}`;
  const { page, ok } = await openPage(browser, url, { w: W, h: H, onLog: (t, m) => logs.push(`[${t}] ${m}`) });
  const errs = await page.evaluate(() => DG.errors);
  for (const e of errs) console.log(`${e.file}:${e.line}: ${e.msg}`);
  if (ok !== true) throw new Error(ok);
  const fmt = (g) => g ? Object.entries(g).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  ') : '(no timestamps)';

  if (A.perf) {
    await perf(page);
  } else if (tours) {
    // one continuous run through all requested global tour times
    const first = tours[0] - (N - 1) * DT;
    let t = first;
    const outs = [];
    for (const target of tours) {
      const steps = [];
      while (t < target - 1e-6) { steps.push(t); t += DT; }
      steps.push(target); t = target + DT;
      await page.evaluate(async (steps, dt, timeArg) => {
        for (const s of steps) { DG.fly(s); DG.frame(timeArg ?? s, dt); }
        await DG.flush();
      }, steps, DT, A.time !== undefined ? num(A.time) : null);
      const file = tours.length > 1 ? A.out.replace(/(\.png)?$/, `-${target}.png`) : A.out;
      await snap(page, file);
      const pose = await page.evaluate(() => DG.pose());
      console.log(`${file}  t=${target}  dim ${pose.dim} pos ${pose.pos.map((v) => v.toFixed(2)).join(',')}  open ${pose.open.map((v) => v.toFixed(2))}  gpu: ${fmt(await page.evaluate(() => DG.gpuTimes()))}`);
      outs.push(file);
    }
  } else {
    let pose, time;
    if (A.still) {
      time = await page.evaluate((i) => DG.still(i), di);
      if (A.time !== undefined) time = num(A.time);
      pose = 'still';
    } else if (A.fly !== undefined) {
      pose = 'fly';
    } else if (A.pos !== undefined) {
      const p = vec(A.pos);
      await page.evaluate((i, p, y, pi) => { DG.setPose({ dim: i, pos: p, yaw: y, pitch: pi }); DG.resetHistory(); }, di, p, num(A.yaw, 0), num(A.pitch, 0));
      time = num(A.time, 0); pose = 'pos';
    } else throw new Error('need one of --still, --pos, --fly, --tour, --perf');

    if (pose === 'fly') {
      const s = Math.min(Math.max(num(A.fly, 0), 0), 10);
      const target = di * 10 + s;
      await page.evaluate(async (target, n, dt, lo, timeArg) => {
        DG.resetHistory();
        for (let f = 0; f < n; f++) {
          const t = Math.max(lo, target - (n - 1 - f) * dt);
          DG.fly(t); DG.frame(timeArg ?? t, dt);
        }
        await DG.flush();
      }, target, N, DT, all ? -1e9 : di * 10, A.time !== undefined ? num(A.time) : null);
    } else {
      await page.evaluate(async (time, n, dt) => {
        for (let f = 0; f < n; f++) DG.frame(time - (n - 1 - f) * dt, dt);
        await DG.flush();
      }, time, N, DT);
    }
    await snap(page, A.out);
    const g = await page.evaluate(() => DG.gpuTimes());
    const p = await page.evaluate(() => DG.pose());
    console.log(`${A.out}  ${DIM_KEYS[p.dim]} pos ${p.pos.map((v) => v.toFixed(1)).join(',')} yaw ${p.yaw.toFixed(1)} pitch ${p.pitch.toFixed(1)}`);
    console.log(`gpu ms (last frame, ${W}x${H}): ${fmt(g)}`);
  }
  const errs2 = await page.evaluate(() => DG.errors);
  if (errs2.length > errs.length) for (const e of errs2.slice(errs.length)) console.log(`${e.file}:${e.line}: ${e.msg}`);
  if (errs2.length) exitCode = 1;
} catch (e) {
  console.error('ERROR: ' + e.message);
  exitCode = 1;
} finally {
  for (const l of logs) if (!/^\[error\] .*:\d+: /.test(l)) console.log(l);
  await browser.close();
  release();
  if (!A.keep) await bundle.cleanup();
  console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  process.exit(exitCode);
}

async function snap(page, file) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const opt = { path: file, type: 'png' };
  if (A.crop) { const [x, y, width, height] = vec(A.crop); opt.clip = { x, y, width, height }; }
  await page.screenshot(opt);
}

async function perf(page) {
  if (W !== 2560 || H !== 1440) console.log(`note: perf at ${W}x${H} (target is 2560x1440)`);
  const pts = [];
  const n = Math.max(40, num(A.samples, 40));
  for (let i = 0; i < n; i++) pts.push({ label: `fly ${((i + 0.5) * 10 / n).toFixed(2)}s`, t: di * 10 + (i + 0.5) * 10 / n });
  pts.push({ label: 'still', still: true });
  const rows = await page.evaluate(async (pts, di) => {
    const res = [];
    for (const p of pts) {
      let time;
      if (p.still) time = DG.still(di); else { DG.fly(p.t); time = p.t; }
      for (let f = 0; f < 3; f++) { if (!p.still) DG.fly(p.t - (2 - f) / 60); DG.frame(time - (2 - f) / 60, 1 / 60); }
      const a = await DG.gpuTimes();
      DG.frame(time, 1 / 60);
      const b = await DG.gpuTimes();
      const m = {};
      for (const k in a) m[k] = (a[k] + b[k]) / 2;
      res.push({ label: p.label, ...m });
    }
    return res;
  }, pts, di);
  if (!rows[0] || rows[0].total === undefined) { console.log('no GPU timestamps available'); return; }
  const agg = (k) => {
    let s = 0, mx = -1, at = '';
    for (const r of rows) { s += r[k]; if (r[k] > mx) { mx = r[k]; at = r.label; } }
    return { avg: s / rows.length, max: mx, at };
  };
  console.log(`perf ${DIM_KEYS[di]}  ${W}x${H}  ${rows.length} samples${all ? '  (all dims compiled)' : ''}`);
  for (const k of ['scene', 'taa', 'particles', 'bloom', 'final', 'total']) {
    const a = agg(k);
    console.log(`  ${k.padEnd(9)} avg ${a.avg.toFixed(2).padStart(7)} ms   max ${a.max.toFixed(2).padStart(7)} ms  @ ${a.at}`);
  }
  if (A.verbose) for (const r of rows) console.log(`  ${r.label.padEnd(12)} scene ${r.scene.toFixed(2)}  total ${r.total.toFixed(2)}`);
}
