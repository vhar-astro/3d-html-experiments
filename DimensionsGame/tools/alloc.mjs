#!/usr/bin/env node
// alloc.mjs - zero-allocation audit of the LIVE frame loop (normal rAF mode, tour running, no ?cap).
//
//   node tools/alloc.mjs --out <dir> [--html <file>] [--min] [--secs 20] [--warm 8] [--w 1280 --h 720] [--interval 128]
//
// Three measurements, each in its own page:
//   A. V8 sampling heap profiler (CDP HeapProfiler, includes objects collected by minor/major GC) over --secs after --warm
//      seconds of warm-up -> bytes/frame overall and per allocation site (mapped back to src/engine/main.js lines).
//   B. WebGPU call counting (prototype wrappers): how many objects each WebGPU API call returns per frame - this is the
//      evidence for or against "the only per-frame objects are WebGPU handles".
//   C. Chrome trace (v8 GC events: MinorGC/MajorGC with durations) + usedJSHeapSize sawtooth (CDP Runtime.getHeapUsage every 50 ms)
//      over --gc-secs (default 120: allocation is so low that a scavenge may only happen every minute or two).
// Default bundle is a DEV build (readable names / line mapping); --min audits the shipping bundle instead (names are mangled).
// Takes the shared GPU lock (this is not a timing measurement).
import { mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { CHROME, CHROME_ARGS, gpuLock, parseArgs, ROOT } from './lib.mjs';
import { build } from './build.mjs';

const A = parseArgs(process.argv.slice(2));
const num = (v, d) => (v === undefined || v === true ? d : Number(v));
if (typeof A.out !== 'string') { console.error('usage: node tools/alloc.mjs --out <dir> [--html f] [--min] [--secs 20] [--warm 8] [--w 1280 --h 720] [--interval 128] [--gc-secs 120]'); process.exit(2); }
const OUT = resolve(A.out);
const SECS = Math.max(20, num(A.secs, 20)), WARM = num(A.warm, 8), W = num(A.w, 1280), H = num(A.h, 720), INTERVAL = num(A.interval, 128), GCSECS = Math.max(SECS, num(A['gc-secs'], 120));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();

let bundleFile, cleanup = async () => {}, bundleDesc;
if (typeof A.html === 'string') { bundleFile = resolve(A.html); bundleDesc = `supplied ${bundleFile}`; }
else {
  const dir = join(ROOT, 'out', '.tmp', `alloc-${process.pid}-${Date.now().toString(36)}`);
  await mkdir(dir, { recursive: true });
  bundleFile = join(dir, 'index.html');
  cleanup = () => rm(dir, { recursive: true, force: true });
  try { const r = await build({ min: !!A.min, out: bundleFile, quiet: true }); bundleDesc = `fresh ${A.min ? 'minified' : 'dev'} build (${r.bytes} bytes)`; } catch (e) { console.error(e.message); await cleanup(); process.exit(1); }
}
await mkdir(OUT, { recursive: true });
const html = await readFile(bundleFile, 'utf8');
const htmlLines = html.split('\n');
const mainSrc = (await readFile(join(ROOT, 'src/engine/main.js'), 'utf8')).split('\n');
// line mapping dev bundle -> src/engine/main.js: locate main.js line 3 (the first comment line) inside the bundle
const anchor = mainSrc.findIndex((l) => l.startsWith('// DimensionsGame engine'));
const anchorHtml = anchor >= 0 ? htmlLines.findIndex((l) => l.startsWith('// DimensionsGame engine')) : -1;
const mapLine = (ln0) => (anchorHtml >= 0 ? ln0 - anchorHtml + anchor + 1 : null); // ln0 is 0-based in the document

const release = await gpuLock('shared');
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true, args: [...CHROME_ARGS, '--enable-precise-memory-info'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 }, protocolTimeout: 600000,
});
const url = `${pathToFileURL(bundleFile).href}?res=${W}x${H}`;
let exitCode = 0;
const result = {};
const logs = [];

async function openLive(patch) {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
  page.on('pageerror', (e) => logs.push(e.message));
  if (patch) await page.evaluateOnNewDocument(patch);
  await page.goto(url, { waitUntil: 'load' });
  const ok = await page.evaluate(() => DG.ready.then(() => true, (e) => 'init failed: ' + e.message));
  if (ok !== true) throw new Error(ok);
  const errs = await page.evaluate(() => DG.errors.map((e) => `${e.file}:${e.line}: ${e.msg}`));
  if (errs.length) throw new Error('engine errors: ' + errs.join('; '));
  await sleep(WARM * 1000);
  return page;
}

const COUNT_PATCH = `(() => {
  const api = window.__api = {};
  for (const cn of ['GPU','GPUAdapter','GPUDevice','GPUQueue','GPUCommandEncoder','GPURenderPassEncoder','GPUComputePassEncoder','GPUTexture','GPUBuffer','GPUCanvasContext','GPUQuerySet','GPUBindGroup','GPUShaderModule','GPUTextureView','GPUSampler']) {
    const C = self[cn]; if (!C) continue;
    const proto = C.prototype;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, name);
      if (!d || typeof d.value !== 'function' || name === 'constructor') continue;
      const orig = d.value, rec = api[cn + '.' + name] = { calls: 0, objs: 0 };
      proto[name] = function (...a) { rec.calls++; const r = orig.apply(this, a); if (r !== undefined && r !== null && typeof r === 'object') rec.objs++; return r; };
    }
  }
})();`;

try {
  result.chrome = await browser.version();

  // ---------------------------------------------------------------- A. sampling heap profiler
  {
    const page = await openLive();
    const cdp = await page.createCDPSession();
    await cdp.send('HeapProfiler.enable');
    const f0 = await page.evaluate(() => DG.frames());
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: INTERVAL, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    const t0 = Date.now();
    await sleep(SECS * 1000);
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    const f1 = await page.evaluate(() => DG.frames());
    const dur = (Date.now() - t0) / 1000;
    const frames = f1 - f0;
    const sites = new Map();
    let total = 0;
    const visit = (nd) => {
      const cf = nd.callFrame;
      if (nd.selfSize > 0) {
        const isBundle = cf.url.startsWith(pathToFileURL(bundleFile).href);
        const src = isBundle ? mapLine(cf.lineNumber) : null;
        const key = `${cf.functionName || '(anonymous)'} @ ${isBundle ? (src ? `src/engine/main.js:${src}` : `bundle:${cf.lineNumber + 1}`) : (cf.url ? cf.url.split('/').pop() : '(native)')}`;
        const s = sites.get(key) || { bytes: 0, fn: cf.functionName, src, isBundle };
        s.bytes += nd.selfSize; sites.set(key, s);
        total += nd.selfSize;
      }
      for (const c of nd.children || []) visit(c);
    };
    visit(profile.head);
    const list = [...sites.entries()].map(([k, v]) => ({ site: k, ...v })).sort((a, b) => b.bytes - a.bytes);
    result.sampling = { seconds: dur, frames, fps: frames / dur, totalBytes: total, bytesPerFrame: total / Math.max(1, frames), interval: INTERVAL, sites: list.slice(0, 25).map((s) => ({ ...s, bytesPerFrame: s.bytes / Math.max(1, frames), code: s.src ? (mainSrc[s.src - 1] || '').trim() : '' })) };
    // allocations whose stack contains render() etc. are attributed to the leaf only; report share by leaf site
    await cdp.send('HeapProfiler.disable');
    await page.close();
  }

  // ---------------------------------------------------------------- B. WebGPU call counting
  {
    const page = await openLive(COUNT_PATCH);
    const snap = () => page.evaluate(() => ({ f: DG.frames(), api: JSON.parse(JSON.stringify(window.__api)) }));
    const a = await snap();
    await sleep(6000);
    const b = await snap();
    const frames = b.f - a.f;
    const rows = [];
    for (const k of Object.keys(b.api)) {
      const calls = b.api[k].calls - (a.api[k]?.calls || 0), objs = b.api[k].objs - (a.api[k]?.objs || 0);
      if (calls > 0) rows.push({ api: k, callsPerFrame: calls / frames, objectsPerFrame: objs / frames });
    }
    rows.sort((x, y) => y.objectsPerFrame - x.objectsPerFrame || y.callsPerFrame - x.callsPerFrame);
    result.api = { frames, rows };
    await page.close();
  }

  // ---------------------------------------------------------------- C. GC trace + heap sawtooth
  {
    const page = await openLive();
    const cdp = await page.createCDPSession();
    const f0 = await page.evaluate(() => DG.frames());
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,v8', transferMode: 'ReturnAsStream' });
    const w0 = Date.now();
    const series = [];
    while ((Date.now() - w0) / 1000 < GCSECS) {
      const h = await cdp.send('Runtime.getHeapUsage');
      series.push([Date.now() - w0, h.usedSize]);
      await sleep(50);
    }
    const w1 = Date.now();
    const f1 = await page.evaluate(() => DG.frames());
    const frames = f1 - f0;
    const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
    await cdp.send('Tracing.end');
    const { stream } = await done;
    let txt = '';
    for (;;) { const c = await cdp.send('IO.read', { handle: stream }); txt += c.data; if (c.eof) break; }
    const tev = JSON.parse(txt);
    const evs = tev.traceEvents || tev;
    const mains = new Set(evs.filter((e) => e.ph === 'M' && e.name === 'thread_name' && e.args && e.args.name === 'CrRendererMain').map((e) => e.pid + ':' + e.tid));
    const gc = evs.filter((e) => (e.name === 'MinorGC' || e.name === 'MajorGC') && mains.has(e.pid + ':' + e.tid)).map((e) => ({ kind: e.name === 'MinorGC' ? 'minor' : 'major', pauseMs: (e.dur || 0) / 1000, before: e.args && e.args.usedHeapSizeBefore, after: e.args && e.args.usedHeapSizeAfter, reason: e.args && e.args.type }));
    // sawtooth: segment at drops > 32 KB
    const segs = [];
    let cur = [series[0]];
    for (let i = 1; i < series.length; i++) {
      if (series[i][1] < series[i - 1][1] - 32768) { segs.push(cur); cur = []; }
      cur.push(series[i]);
    }
    segs.push(cur);
    const slope = (pts) => { const n = pts.length; if (n < 3) return NaN; const mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n; let sxy = 0, sxx = 0; for (const p of pts) { sxy += (p[0] - mx) * (p[1] - my); sxx += (p[0] - mx) ** 2; } return sxx ? 1000 * sxy / sxx : NaN; }; // bytes/s
    const rises = series.reduce((s, p, i) => (i && p[1] > series[i - 1][1] ? s + p[1] - series[i - 1][1] : s), 0);
    const pauses = gc.map((g) => g.pauseMs);
    result.heap = {
      seconds: (w1 - w0) / 1000, frames, samples: series.length, startBytes: series[0][1], endBytes: series[series.length - 1][1], minBytes: Math.min(...series.map((p) => p[1])), maxBytes: Math.max(...series.map((p) => p[1])),
      overallSlopeBytesPerSec: slope(series), meanSegmentSlopeBytesPerSec: (() => { const v = segs.map(slope).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; })(),
      risesBytesPerFrame: rises / Math.max(1, frames), heapDropsDetected: segs.length - 1,
      gcEvents: { minor: gc.filter((e) => e.kind === 'minor').length, major: gc.filter((e) => e.kind === 'major').length, maxPauseMs: pauses.length ? Math.max(...pauses) : null, totalPauseMs: pauses.reduce((a, b) => a + b, 0), list: gc.slice(0, 12) },
      rendererMainThreads: mains.size,
    };
    await page.close();
  }
  if (logs.length) { result.consoleErrors = logs; exitCode = 1; }
} catch (e) {
  console.error('ERROR: ' + (e && e.message || e));
  result.error = String(e && e.message || e);
  exitCode = 1;
} finally {
  try { await browser.close(); } catch { /* ignore */ }
  release();
  await cleanup();
}

// ------------------------------------------------------------------ report
const kb = (v) => (Number.isFinite(v) ? (v / 1024).toFixed(1) + ' KiB' : 'n/a');
const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : 'n/a');
const EXPECT = { 'GPUDevice.createCommandEncoder': 1, 'GPUCommandEncoder.beginRenderPass': 4, 'GPUCommandEncoder.beginComputePass': 1, 'GPUCommandEncoder.finish': 1, 'GPUCanvasContext.getCurrentTexture': 1, 'GPUTexture.createView': 1 };
let md = `# Frame-loop allocation audit\n\nBundle: ${bundleDesc}. Chrome: ${result.chrome}. Live rAF loop (tour running), ${W}x${H}, warm-up ${WARM} s.\n`;
if (result.sampling) {
  const s = result.sampling;
  md += `\n## A. V8 sampling heap profiler (interval ${s.interval} B, includes objects freed by minor/major GC)\n\n`;
  md += `- window: ${fmt(s.seconds)} s, ${s.frames} frames (${fmt(s.fps)} fps)\n- sampled JS-heap allocation: **${fmt(s.bytesPerFrame, 0)} bytes/frame** (${fmt(s.totalBytes / s.seconds / 1024)} KiB/s)\n\n`;
  md += `| rank | bytes/frame | share | allocation site | code |\n| --- | --- | --- | --- | --- |\n`;
  s.sites.slice(0, 15).forEach((x, i) => { md += `| ${i + 1} | ${fmt(x.bytesPerFrame, 0)} | ${fmt(100 * x.bytes / s.totalBytes, 0)}% | ${x.site} | ${x.code ? '`' + x.code.slice(0, 90).replace(/\|/g, '\\|') + '`' : ''} |\n`; });
}
if (result.api) {
  const a = result.api;
  md += `\n## B. Objects returned by WebGPU API calls per frame (${a.frames} frames)\n\n| API call | calls/frame | objects returned/frame | expected |\n| --- | --- | --- | --- |\n`;
  for (const r of a.rows.filter((r) => r.objectsPerFrame > 0.001 || EXPECT[r.api])) md += `| ${r.api} | ${fmt(r.callsPerFrame, 2)} | ${fmt(r.objectsPerFrame, 2)} | ${EXPECT[r.api] ?? '-'} |\n`;
  const objTotal = a.rows.reduce((s, r) => s + r.objectsPerFrame, 0);
  const unexpected = a.rows.filter((r) => r.objectsPerFrame > 0.001 && !EXPECT[r.api]);
  const mismatch = Object.entries(EXPECT).filter(([k, v]) => Math.abs((a.rows.find((r) => r.api === k)?.objectsPerFrame ?? 0) - v) > 0.05);
  md += `\nTotal objects returned by WebGPU calls per frame: **${fmt(objTotal, 2)}** (claimed: 9 = encoder + 4 render passes + 1 compute pass + command buffer + canvas texture + view).\n`;
  md += unexpected.length ? `\nUnexpected object-returning calls: ${unexpected.map((r) => `${r.api} (${fmt(r.objectsPerFrame, 2)}/frame)`).join(', ')}\n` : '\nNo other WebGPU call returns an object in the steady-state frame.\n';
  if (result.sampling && objTotal > 0) {
    const sm = result.sampling, inRender = sm.sites.filter((x) => x.fn === 'render').reduce((t, x) => t + x.bytes, 0);
    const other = sm.sites.filter((x) => x.fn !== 'render' && !/^\(/.test(x.fn || '(')).map((x) => `${x.fn} ${fmt(x.bytesPerFrame, 0)} B/frame`);
    md += `\nVerdict: sampled heap allocation is ${fmt(sm.bytesPerFrame, 0)} B/frame = about ${fmt(sm.bytesPerFrame / objTotal, 0)} B per WebGPU handle wrapper; ${fmt(100 * inRender / sm.totalBytes, 0)}% of it is attributed to render() (where the handles are created). Other JS sites: ${other.length ? other.join(', ') : 'none'}. (IDLE_EXTERNAL and similar are Chrome-internal, not engine JS.) ${unexpected.length || mismatch.length ? 'The per-frame objects do NOT match the claim exactly (see above).' : 'The per-frame JS objects match the claim: only WebGPU handles, nothing else.'}\n`;
  }
  if (mismatch.length) md += `\nCounts that differ from the claim: ${mismatch.map(([k, v]) => `${k} expected ${v}`).join(', ')}\n`;
}
if (result.heap) {
  const h = result.heap;
  md += `\n## C. Heap sawtooth and GC (${fmt(h.seconds)} s, ${h.frames} frames, no heap profiler attached, trace running)\n\n`;
  md += `- usedJSHeapSize: start ${kb(h.startBytes)}, end ${kb(h.endBytes)}, min ${kb(h.minBytes)}, max ${kb(h.maxBytes)}\n`;
  md += `- slope of used heap: ${fmt(h.overallSlopeBytesPerSec / 1024)} KiB/s overall; mean per-GC-cycle slope ${fmt(h.meanSegmentSlopeBytesPerSec / 1024)} KiB/s; positive heap growth between 50 ms samples = ${fmt(h.risesBytesPerFrame, 0)} bytes/frame (a lower bound: allocation inside a GC cycle is hidden)\n`;
  md += `- heap drops detected (>32 KiB): ${h.heapDropsDetected}\n`;
  md += `- GC events on the renderer main thread (Chrome trace, v8 MinorGC/MajorGC): **${h.gcEvents.minor} minor (scavenge), ${h.gcEvents.major} major** in ${fmt(h.seconds)} s; max pause ${h.gcEvents.maxPauseMs === null ? 'n/a (no GC happened)' : fmt(h.gcEvents.maxPauseMs, 2) + ' ms'}, total pause ${fmt(h.gcEvents.totalPauseMs, 2)} ms\n`;
  if (h.gcEvents.list.length) md += '\n| kind | pause ms | heap before | heap after | reason |\n| --- | --- | --- | --- | --- |\n' + h.gcEvents.list.map((g) => `| ${g.kind} | ${fmt(g.pauseMs, 2)} | ${kb(g.before)} | ${kb(g.after)} | ${g.reason ?? ''} |`).join('\n') + '\n';
}
if (result.consoleErrors) md += `\n## Console errors\n\n${result.consoleErrors.map((l) => '- ' + l).join('\n')}\n`;
if (result.error) md += `\n## ERROR\n\n${result.error}\n`;
await writeFile(join(OUT, 'alloc.md'), md);
await writeFile(join(OUT, 'alloc.json'), JSON.stringify(result, null, 1));
console.log(md.split('\n').slice(0, 40).join('\n'));
console.log(`\nwrote ${OUT}/alloc.md (${((Date.now() - T0) / 1000).toFixed(0)} s)`);
process.exit(exitCode);
