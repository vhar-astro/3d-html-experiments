// `node tools/minify-test.mjs --real`: checks the minifier against the REAL engine sources, exactly the way tools/build.mjs uses it.
//  1. minify the real WGSL set (same keys + keep list as build.mjs)
//  2. compile-check every module the engine builds (see compileAll() in src/engine/main.js), dev vs minified
//  3. render all six stills from a dev bundle and from the shipping (minified) bundle, compare the pixels
//  4. size breakdown of the shipping bundle (per WGSL piece, JS, HTML; raw + gzip + marginal gzip)
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, ENTRY_POINTS, DIM_KEYS, ROOT } from './build.mjs';
import { minifyWgslSet } from './minify.mjs';
import { launch, gpuLock, openPage } from './lib.mjs';

const gz = (s) => gzipSync(Buffer.from(s), { level: 9 }).length;
const bytes = (s) => Buffer.byteLength(s);
const rd = (p) => readFile(path.join(ROOT, p), 'utf8');

export async function run({ page, check }) {
  // ------------------------------------------------------------ 1. minify exactly like build.mjs
  const pieces = { prelude: await rd('src/engine/prelude.wgsl'), portal: await rd('src/engine/portal.wgsl'), dim: await rd('src/engine/dim.wgsl'),
    particles: await rd('src/engine/particles.wgsl'), post: await rd('src/engine/post.wgsl'), fallback: await rd('src/engine/fallback.wgsl') };
  for (const k of DIM_KEYS) pieces['dims/' + k] = await rd(`src/dims/${k}.wgsl`);
  const t0 = Date.now();
  const mins = minifyWgslSet(pieces, { keep: ENTRY_POINTS });
  console.log(`  minified ${Object.keys(pieces).length} real WGSL pieces in ${Date.now() - t0} ms`);

  // ------------------------------------------------------------ 2. compile-check every module the engine builds (joined with '\n')
  const mods = [];
  const head = ['prelude', 'portal'], tail = ['dim', 'particles'];
  for (const k of DIM_KEYS) mods.push({ name: 'dim:' + k, parts: [...head, 'dims/' + k, ...tail] });
  mods.push({ name: 'fallback', parts: [...head, 'fallback', ...tail] });
  mods.push({ name: 'post', parts: ['prelude', 'post'] });
  const compile = (code) => page.evaluate(async (code) => {
    if (!window.__dev) { const ad = await navigator.gpu.requestAdapter(); window.__dev = await ad.requestDevice(); }
    const m = window.__dev.createShaderModule({ code });
    const info = await m.getCompilationInfo();
    return info.messages.filter((x) => x.type === 'error').map((x) => `${x.lineNum}:${x.linePos} ${x.message}`);
  }, code);
  console.log('  module compile check (dev -> minified):');
  for (const m of mods) {
    const dev = m.parts.map((k) => pieces[k]).join('\n');
    const min = m.parts.map((k) => mins[k]).join('\n');
    const a = await compile(dev), b = await compile(min);
    check(`real/${m.name}: dev compiles`, a.length === 0, a.slice(0, 3).join('\n'));
    check(`real/${m.name}: minified compiles`, b.length === 0, b.slice(0, 3).join('\n') + '\n' + min.slice(0, 200));
    console.log(`    ${m.name.padEnd(16)} ${String(bytes(dev)).padStart(6)} -> ${String(bytes(min)).padStart(6)} B   dev errors ${a.length}, min errors ${b.length}`);
  }

  // ------------------------------------------------------------ 3. render dev vs min, six stills
  const tmp = path.join(ROOT, 'out', 'tools', 'real');
  await mkdir(tmp, { recursive: true });
  const devFile = path.join(tmp, 'dev.html'), minFile = path.join(tmp, 'min.html');
  await build({ out: devFile, quiet: true });
  const minInfo = await build({ min: true, out: minFile, quiet: true });
  const W = 2560, H = 1440;
  const release = await gpuLock('shared');
  const browser = await launch({ w: W, h: H });
  const shots = {};
  try {
    for (const [tag, file] of [['dev', devFile], ['min', minFile]]) {
      const logs = [];
      const { page: pg, ok } = await openPage(browser, `${pathToFileURL(file).href}?cap&res=${W}x${H}`, { w: W, h: H, onLog: (t, m) => logs.push(`[${t}] ${m}`) });
      const errs = await pg.evaluate(() => DG.errors.map((e) => `${e.file}:${e.line}: ${e.msg}`));
      check(`real/${tag} bundle loads, no engine errors`, ok === true && errs.length === 0 && logs.length === 0, [String(ok), ...errs, ...logs].join('\n'));
      for (let i = 0; i < DIM_KEYS.length; i++) {
        const b64 = await pg.evaluate(async (i) => {
          const c = document.querySelector('canvas');
          const t = DG.still(i);
          for (let f = 0; f < 32; f++) { DG.frame(t - (31 - f) / 60, 1 / 60); if (f % 4 === 3) await DG.flush(); }
          const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
          const ab = new Uint8Array(await blob.arrayBuffer());
          let s = '';
          for (let k = 0; k < ab.length; k += 0x8000) s += String.fromCharCode.apply(null, ab.subarray(k, k + 0x8000));
          return btoa(s);
        }, i);
        const f = path.join(tmp, `${tag}_${i}_${DIM_KEYS[i]}.png`);
        await writeFile(f, Buffer.from(b64, 'base64'));
        shots[`${tag}${i}`] = f;
      }
      await pg.close();
    }
  } finally { await browser.close(); release(); }
  console.log('  render compare, dev bundle vs shipping bundle (2560x1440, 32 TAA frames, final 8-bit output):');
  for (let i = 0; i < DIM_KEYS.length; i++) {
    const out = execFileSync('magick', [shots['dev' + i], shots['min' + i], '-compose', 'difference', '-composite', '-colorspace', 'sRGB', '-format', '%[fx:maxima.r*255] %[fx:maxima.g*255] %[fx:maxima.b*255] %[fx:mean*255]', 'info:'], { encoding: 'utf8' }).trim().split(' ').map(Number);
    const maxd = Math.round(Math.max(out[0], out[1], out[2])), mean = out[3];
    const cnt = Number(execFileSync('magick', [shots['dev' + i], shots['min' + i], '-compose', 'difference', '-composite', '-threshold', '0', '-format', '%[fx:mean*w*h]', 'info:'], { encoding: 'utf8' }));
    // "dither level": at most +-3 of 255 per channel and a negligible mean
    check(`real/still ${DIM_KEYS[i]}: dev vs min within dither level`, maxd <= 3 && mean < 0.1, `max channel diff ${maxd}/255, mean ${mean.toFixed(4)}`);
    console.log(`    ${DIM_KEYS[i].padEnd(9)} max channel diff ${maxd}/255, mean abs diff ${mean.toFixed(4)}/255, differing pixels ~${Math.round(cnt)}`);
  }

  // ------------------------------------------------------------ 4. size breakdown of the shipping bundle
  const html = await readFile(minFile, 'utf8');
  const esc = (o) => JSON.stringify(o).replace(/<\//g, '<\\/');
  const total = bytes(html), totalGz = gz(html);
  console.log(`\n  shipping bundle (${minFile}): ${total} B raw, ${totalGz} B gzip`);
  console.log(`  ${'WGSL piece'.padEnd(18)} ${'src'.padStart(7)} ${'min'.padStart(7)} ${'src.gz'.padStart(7)} ${'min.gz'.padStart(7)} ${'marginal gz in bundle'.padStart(22)}`);
  let sumMin = 0, sumSrc = 0;
  for (const k of Object.keys(pieces)) {
    const lit = esc(mins[k]).slice(1, -1); // as embedded in a JS string; terser's escaping may differ slightly
    const marginal = html.includes(lit) ? totalGz - gz(html.replace(lit, '')) : null;
    sumMin += bytes(mins[k]); sumSrc += bytes(pieces[k]);
    console.log(`  ${k.padEnd(18)} ${String(bytes(pieces[k])).padStart(7)} ${String(bytes(mins[k])).padStart(7)} ${String(gz(pieces[k])).padStart(7)} ${String(gz(mins[k])).padStart(7)} ${marginal === null ? '(escaped differently; n/a)'.padStart(22) : String(marginal).padStart(22)}`);
  }
  console.log(`  ${'WGSL total'.padEnd(18)} ${String(sumSrc).padStart(7)} ${String(sumMin).padStart(7)}`);
  const shellMin = html.replace(/<script>[\s\S]*<\/script>/, '');
  const scriptBytes = bytes(html) - bytes(shellMin);
  const dimsMeta = bytes(esc(JSON.parse(await (async () => { const d = []; for (const k of DIM_KEYS) { const c = JSON.parse(await rd(`src/dims/${k}.json`)); d.push({ key: k, name: c.name, color: c.color, out: c.out, path: c.path, still: c.still, bounds: c.bounds, particles: c.particles }); } return JSON.stringify(d); })())));
  const jsOnly = scriptBytes - sumMin - dimsMeta - 40;
  console.log(`  HTML shell (markup + CSS, minified): ${bytes(shellMin)} B, gzip ${gz(shellMin)}`);
  console.log(`  <script> total: ${scriptBytes} B = WGSL strings ~${sumMin} + dimension metadata ~${dimsMeta} + engine JS (minified, derived by subtraction) ~${jsOnly}`);
  console.log(`  engine JS source src/engine/main.js: ${bytes(await rd('src/engine/main.js'))} B raw, ${gz(await rd('src/engine/main.js'))} gzip`);
  check('real: shipping bundle built', minInfo.bytes === total && total > 0);
}
