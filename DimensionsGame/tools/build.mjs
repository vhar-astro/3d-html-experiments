#!/usr/bin/env node
// Bundles src/ into ONE self-contained index.html.
//   node tools/build.mjs                 dev build (unminified, WGSL error lines map back to source files)
//   node tools/build.mjs --min           minified (needs tools/minify.mjs, owned by the tools engineer)
//   node tools/build.mjs --out path      output path (default ./index.html)
// The CLI build is always strict. Tool builds (tools/lib.mjs buildTemp) pass `lenient` so that one author's
// broken dimension cannot stop another author's captures: see build({ lenient }).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DIM_KEYS = ['crystals', 'robots', 'cells', 'houses', 'bubbles', 'bridges'];
export const ENTRY_POINTS = ['vsMain', 'fsMain', 'vsPart', 'fsPart', 'vsFull', 'fsTaa', 'csDown0', 'csDown', 'csUp', 'fsFinal'];

const rd = (p) => readFile(join(ROOT, p), 'utf8');

// layout rules every dimension JSON must satisfy (see src/dims/GUIDE.md)
export function validateDim(key, c) {
  const e = [];
  if (!c || typeof c !== 'object' || Array.isArray(c)) return ['config must be a JSON object'];
  const v3 = (x) => Array.isArray(x) && x.length === 3 && x.every((n) => typeof n === 'number' && Number.isFinite(n));
  if (typeof c.name !== 'string' || !c.name) e.push('name must be a non-empty string');
  if (!v3(c.color) || c.color.some((n) => n < 0)) e.push('color must be [r,g,b] >= 0');
  if (!v3(c.out)) e.push('out must be [x,y,z]');
  else {
    if (Math.hypot(...c.out) < 350) e.push(`|out| = ${Math.hypot(...c.out).toFixed(1)} < 350 m`);
    if (c.out[2] < 300) e.push(`out.z = ${c.out[2]} < 300`);
  }
  if (!Array.isArray(c.path) || !c.path.every(v3)) e.push('path must be an array of [x,y,z]');
  const s = c.still;
  if (!s || !v3(s.pos) || typeof s.yaw !== 'number' || typeof s.pitch !== 'number' || typeof (s.time ?? 0) !== 'number') e.push('still must be {pos:[x,y,z], yaw, pitch, time}');
  if (!c.bounds || !v3(c.bounds.min) || !v3(c.bounds.max)) e.push('bounds must be {min:[x,y,z], max:[x,y,z]}');
  if (!Number.isInteger(c.particles) || c.particles < 0 || c.particles > 60000) e.push('particles must be an integer 0..60000');
  if (e.length) return e;
  const inside = (p, m = 0) => p.every((x, i) => x >= c.bounds.min[i] - m && x <= c.bounds.max[i] + m);
  const need = [[[0, 0, 0], 'IN portal'], [c.out, 'OUT portal'], [s.pos, 'still.pos'], ...c.path.map((p, i) => [p, 'path[' + i + ']'])];
  for (const [p, what] of need) if (!inside(p)) e.push(`${what} ${JSON.stringify(p)} is outside bounds`);
  for (const p of c.path) {
    if (p[2] <= 60 || p[2] >= c.out[2] - 60) e.push(`path point ${JSON.stringify(p)} must have 60 < z < out.z-60 (portal approach is straight along +Z)`);
  }
  // tour time warp needs L > 150 m; the tour flies 10 s per dimension and enters/leaves at 45 m/s
  let L = 0, prev = [0, 0, 0];
  for (const p of [[0, 0, 60], ...c.path, [c.out[0], c.out[1], c.out[2] - 60], c.out]) { L += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]); prev = p; }
  if (L > 1350) e.push(`tour path length ~${L.toFixed(0)} m is too long for 10 s (max ~1350 m)`);
  return e;
}

// layout used in place of a broken dimension's JSON in lenient tool builds (satisfies validateDim)
const SAFE_CFG = (key) => ({
  name: key + ' (placeholder: broken config)', color: [0.6, 0.1, 0.5], out: [0, 0, 400], path: [[0, 0, 200]],
  still: { pos: [0, 2, 150], yaw: 0, pitch: 0, time: 0 }, bounds: { min: [-150, -20, -150], max: [150, 120, 550] }, particles: 0,
});

// lenient: false (strict: any problem throws)  |  { strict: <dim key> | null, loud: bool, warn: (line) => void }
//   Problems in any dimension other than `strict` are reported through `warn` (one line each) and that dimension gets
//   SAFE_CFG (if its JSON is broken) and/or src/engine/fallback.wgsl (if its WGSL is unreadable or lacks the contract).
//   Problems in the `strict` dimension still throw.
export async function build({ min = false, out = join(ROOT, 'index.html'), quiet = false, lenient = false } = {}) {
  const shell = await rd('src/shell.html');
  const wgsl = {
    prelude: await rd('src/engine/prelude.wgsl'), portal: await rd('src/engine/portal.wgsl'),
    dim: await rd('src/engine/dim.wgsl'), particles: await rd('src/engine/particles.wgsl'), post: await rd('src/engine/post.wgsl'),
    fallback: await rd('src/engine/fallback.wgsl'),
  };
  const dims = [], dimSrc = [], problems = [];
  const warn = (lenient && lenient.warn) || ((m) => process.stderr.write(m + '\n'));
  for (const key of DIM_KEYS) {
    const forgive = !!lenient && lenient.strict !== key;
    const cfgProblems = [], srcProblems = [];
    let cfg = null, src = null;
    try { cfg = JSON.parse(await rd(`src/dims/${key}.json`)); } catch (e) { cfgProblems.push(`src/dims/${key}.json: ${e.message}`); }
    if (cfg !== null || !cfgProblems.length) for (const m of validateDim(key, cfg)) cfgProblems.push(`src/dims/${key}.json: ${m}`);
    try { src = await rd(`src/dims/${key}.wgsl`); } catch (e) { srcProblems.push(`src/dims/${key}.wgsl: ${e.message}`); }
    if (src !== null) {
      if (!/\bfn\s+dimRender\s*\(/.test(src)) srcProblems.push(`src/dims/${key}.wgsl: missing fn dimRender`);
      if (!/\bfn\s+dimParticle\s*\(/.test(src)) srcProblems.push(`src/dims/${key}.wgsl: missing fn dimParticle`);
    }
    let file = `src/dims/${key}.wgsl`;
    if (forgive && (cfgProblems.length || srcProblems.length)) {
      const tag = lenient.loud ? 'WARNING (all dimensions are rendered in this run):' : 'warning:';
      for (const m of cfgProblems) warn(`${tag} ${m}  -> ${key} uses a placeholder layout`);
      for (const m of srcProblems) warn(`${tag} ${m}  -> ${key} renders the magenta fallback`);
      if (cfgProblems.length) cfg = SAFE_CFG(key);
      if (srcProblems.length) { src = wgsl.fallback; file = 'src/engine/fallback.wgsl'; }
    } else problems.push(...cfgProblems, ...srcProblems);
    if (cfgProblems.length && !forgive) continue;
    dims.push({ key, file, name: cfg.name, color: cfg.color, out: cfg.out, path: cfg.path, still: cfg.still, bounds: cfg.bounds, particles: cfg.particles });
    dimSrc.push(src);
  }
  if (problems.length) {
    const err = new Error('layout validation failed:\n  ' + problems.join('\n  '));
    err.problems = problems;
    throw err;
  }
  let js = await rd('src/engine/main.js');
  let W = { ...wgsl, dims: dimSrc };
  let minify = null;
  if (min) {
    try { minify = await import(pathToFileURL(join(ROOT, 'tools/minify.mjs')).href); } catch (e) {
      throw new Error(`--min needs tools/minify.mjs (owned by the tools engineer): ${e.code === 'ERR_MODULE_NOT_FOUND' ? 'not found yet' : e.message}`);
    }
    const set = { prelude: W.prelude, portal: W.portal, dim: W.dim, particles: W.particles, post: W.post, fallback: W.fallback };
    DIM_KEYS.forEach((k, i) => { set['dims/' + k] = dimSrc[i]; });
    const m = await minify.minifyWgslSet(set, { keep: ENTRY_POINTS });
    W = { prelude: m.prelude, portal: m.portal, dim: m.dim, particles: m.particles, post: m.post, fallback: m.fallback, dims: DIM_KEYS.map((k) => m['dims/' + k]) };
    for (const d of dims) delete d.file;
  }
  const esc = (o) => JSON.stringify(o).replace(/<\//g, '<\\/');
  let code = `const WGSL=${esc(W)};\nconst DIMS=${esc(dims)};\nconst DEV=${!min};\n${js}`;
  if (min) code = await minify.minifyJs(code);
  if (!shell.includes('<!--SCRIPT-->')) throw new Error('src/shell.html lacks the <!--SCRIPT--> marker');
  let html = shell.replace('<!--SCRIPT-->', () => `<script>\n${code}\n</script>`);
  if (min) html = await minify.minifyHtml(html);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, html);
  const bytes = Buffer.byteLength(html), gz = gzipSync(html, { level: 9 }).length;
  if (!quiet) console.log(`${out}: ${bytes} bytes raw, ${gz} bytes gzip (${min ? 'min' : 'dev'})`);
  return { out, bytes, gz };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const oi = a.indexOf('--out');
  build({ min: a.includes('--min'), out: oi >= 0 ? resolve(a[oi + 1]) : join(ROOT, 'index.html') })
    .catch((e) => { console.error(e.message); process.exit(1); });
}
