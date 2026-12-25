// Test runner for tools/minify.mjs.
//   node tools/minify-test.mjs          unit tests + GPU semantic tests on tools/testdata
//   node tools/minify-test.mjs --real   additionally minify the engine's real WGSL (see bottom)
// Exit code != 0 on any failure.
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import * as acorn from 'acorn';
import {
  tokenizeWgsl, shortenNumber, minifyWgslSet, minifyWgslSetDetailed, minifyJs, minifyHtml, minifyCss,
} from './minify.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const REAL = process.argv.includes('--real');
let passed = 0;
let failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) passed++;
  else { failed++; console.log(`  FAIL ${name}${detail ? '\n       ' + String(detail).split('\n').join('\n       ') : ''}`); }
};
const eq = (name, got, want) => check(name, got === want, `got:  ${JSON.stringify(got)}\nwant: ${JSON.stringify(want)}`);
const gz = (s) => gzipSync(Buffer.from(s), { level: 9 }).length;
const bytes = (s) => Buffer.byteLength(s);
const ids = (s) => tokenizeWgsl(s).filter((t) => t.k === 'id').map((t) => t.v);
const min1 = (src, opts) => minifyWgslSet({ a: src }, opts).a;

// ============================================================ unit: tokenizer
console.log('unit: tokenizer');
const toks = (s) => tokenizeWgsl(s).map((t) => `${t.k[0]}:${t.v}`).join(' ');
eq('line comment', toks('a // x y\nb'), 'i:a i:b');
eq('block comment', toks('a/**/b'), 'i:a i:b');
eq('nested block comment', toks('a /* x /* y */ z */ b'), 'i:a i:b');
eq('comment-like in line comment', toks('a // /* \n b'), 'i:a i:b');
eq('hex int + suffix', toks('0x1Fu 0xAi'), 'n:0x1Fu n:0xAi');
eq('hex float', toks('0x1.8p3 0x1p-2f'), 'n:0x1.8p3 n:0x1p-2f');
eq('float forms', toks('1.0 .5 1. 1e5 1.5e-3f 2h 3u 4i'), 'n:1.0 n:.5 n:1. n:1e5 n:1.5e-3f n:2h n:3u n:4i');
eq('exponent sign not an operator', toks('1e-5-3'), 'n:1e-5 o:- n:3');
eq('member vs number', toks('a.x.5'), 'i:a o:. i:x n:.5');
eq('shift-assign', toks('a >>= 1; b<<=2'), 'i:a o:>>= n:1 o:; i:b o:<<= n:2');
eq('arrow and inc', toks('-> ++ --'), 'o:-> o:++ o:--');
eq('attribute', toks('@location(0)'), 'o:@ i:location o:( n:0 o:)');
eq('swizzle member', toks('v.xyz'), 'i:v o:. i:xyz');
eq('unicode ident', toks('let é = 1;'), 'i:let i:é o:= n:1 o:;');
eq('CRLF line comment', toks('a // c\r\nb'), 'i:a i:b');
let threw = false;
try { tokenizeWgsl('a /* /* b */'); } catch { threw = true; }
check('unterminated nested comment throws', threw);

// ============================================================ unit: numbers
console.log('unit: number shortening');
const NUM = {
  '0.5': '.5', '1.0': '1.', '10.0': '10.', '1.0e5': '1e5', '0.0': '0.', '.0': '0.', '1.': '1.', '0.10': '.1',
  '100.0': '100.', '2.5e+0': '2.5', '2.5e-02': '2.5e-2', '1.0f': '1f', '0.5h': '.5h', '0.0f': '0f', '1f': '1f',
  '12.340e-1': '12.34e-1', '5.e-0': '5.', '1e5': '1e5', '1e5f': '1e5f',
  '0x1Fu': '0x1Fu', '0xFF': '0xFF', '10u': '10u', '7i': '7i', '0': '0', '100': '100', '0x1.8p3': '0x1.8p3', '0x1p-2': '0x1p-2',
};
for (const [a, b] of Object.entries(NUM)) eq(`num ${a}`, shortenNumber(a), b);
// property: never changes int<->float class, value preserved, never longer
{
  const isFloatLit = (s) => !/^0[xX]/.test(s) && (/[.eE]/.test(s) || /[fh]$/.test(s));
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const dig = (n) => Array.from({ length: n }, () => rnd(10)).join('');
  let bad = 0;
  for (let k = 0; k < 4000; k++) {
    const kind = rnd(5);
    let s;
    if (kind === 0) s = dig(1 + rnd(3)) + '.' + dig(rnd(4));
    else if (kind === 1) s = '.' + dig(1 + rnd(4));
    else if (kind === 2) s = dig(1 + rnd(3)) + '.' + dig(rnd(3)) + 'e' + ['', '+', '-'][rnd(3)] + dig(1 + rnd(2));
    else if (kind === 3) s = dig(1 + rnd(3)) + 'e' + ['', '+', '-'][rnd(3)] + dig(1 + rnd(2));
    else s = dig(1 + rnd(3)) + ['', 'u', 'i', 'f'][rnd(4)];
    if (/^0\d/.test(s)) s = '1' + s; // WGSL has no leading zeros
    if (kind < 4 && rnd(3) === 0) s += 'f';
    const t = tokenizeWgsl(s);
    if (t.length !== 1 || t[0].k !== 'num' || t[0].v !== s) continue; // generator produced a non-literal
    const r = shortenNumber(s);
    const tr = tokenizeWgsl(r);
    const ok = tr.length === 1 && tr[0].k === 'num' && tr[0].v === r && isFloatLit(r) === isFloatLit(s) && r.length <= s.length
      && (/[iu]$/.test(s) ? r === s : true) && (/[fh]$/.test(s) ? r.endsWith(s.slice(-1)) : true)
      && Number(r.replace(/[fhiu]$/, '')) === Number(s.replace(/[fhiu]$/, ''));
    if (!ok) { bad++; if (bad < 5) console.log('   bad literal', s, '->', r); }
  }
  check('4000 random literals: class + value preserved', bad === 0, `${bad} bad`);
}

// ============================================================ unit: whitespace / operators
console.log('unit: whitespace & token gluing');
const SP = [
  ['a - -b', 'a- -b'], ['a - b', 'a-b'], ['a + +b', 'a+ +b'], ['x = - 1.0;', 'x= -1.;'], ['i++ + j', 'i++ +j'],
  ['a < -b', 'a< -b'], ['a / /* c */ b', 'a/b'], ['return a ; // c\n return b;', 'return a;return b;'],
  ['a >>= 1u', 'a>>=1u'], ['array<vec2<f32>, 2>', 'array<vec2<f32>,2>'], ['a[1].x', 'a[1].x'],
  ['f( 1.0 , .50 )', 'f(1.,.5)'], ['a = b == c', 'a=b==c'], ['a = !b', 'a= !b'], ['0x1Fu + 0x10', '0x1Fu+0x10'],
  ['1.0e5f', '1e5f\n'.trim()], ['a / *p', 'a/ *p'], ['a & &b', 'a& &b'], ['a > > b', 'a> >b'], ['a = = b', 'a= =b'],
  ['a ! = b', 'a! =b'], ['a - > b', 'a- >b'], ['a < = b', 'a< =b'], ['x . y', 'x.y'], ['1.0 * 2.0', '1.*2.'],
  ['a * -b', 'a* -b'], ['a%b', 'a%b'], ['a ^ ~b', 'a^ ~b'], ['@ location ( 0 ) x', '@location(0)x'],
  ['fn f() -> f32 { return 1.0; }', null],
];
for (const [i, o] of SP) {
  if (o === null) continue;
  const got = min1(i).replace(/\n$/, '');
  eq(`spacing ${JSON.stringify(i)}`, got, o);
}
eq('trailing newline added when piece ends in a word', min1('a b'), 'a b\n');
check('piece ending in } has no newline', !min1('struct S { a: f32 }').endsWith('\n'));
check('piece ending in ; has no newline', !min1('const a = 1;').endsWith('\n'));

// ============================================================ unit: renaming
console.log('unit: renaming');
{
  const src = `struct S { dist: f32, x: f32 }\nfn f(p: S) -> f32 { let col = p.dist; return col + p.x; }`;
  const { out, map } = minifyWgslSetDetailed({ a: src });
  const o = out.a;
  const idset = new Set(ids(o));
  for (const n of ['S', 'dist', 'f', 'p', 'col']) check(`renamed ${n}`, map.has(n) && map.get(n) !== n, o);
  check('swizzle-like member x untouched', idset.has('x'), o);
  check('keywords/types untouched', ['struct', 'f32', 'fn', 'let', 'return'].every((k) => idset.has(k)), o);
  check('renamed output is shorter', o.length < src.length * 0.7, o);
}
{
  const { out, map } = minifyWgslSetDetailed({
    p: 'fn helper(v: f32) -> f32 { return v * 2.0; }',
    q: 'fn other() -> f32 { return helper(1.0) + helper(2.0); }',
    r: 'struct T { helper: f32 }\nfn t(a: T) -> f32 { return a.helper; }',
  });
  const h = map.get('helper');
  check('global map: helper renamed', !!h);
  for (const k of ['p', 'q', 'r']) check(`global map: ${k} uses the same short name`, ids(out[k]).includes(h), out[k]);
  const vals = [...map.values()];
  check('map is bijective', new Set(vals).size === vals.length);
  const rev = minifyWgslSetDetailed({ r: out.r, q: out.q, p: out.p }); // order independence is tested on originals below
  void rev;
  const o2 = minifyWgslSetDetailed({
    r: 'struct T { helper: f32 }\nfn t(a: T) -> f32 { return a.helper; }',
    q: 'fn other() -> f32 { return helper(1.0) + helper(2.0); }',
    p: 'fn helper(v: f32) -> f32 { return v * 2.0; }',
  });
  eq('deterministic regardless of key order', JSON.stringify([...o2.map]), JSON.stringify([...map]));
  eq('deterministic output', min1('fn zz(a: f32) -> f32 { return a; }'), min1('fn zz(a: f32) -> f32 { return a; }'));
}
{
  const src = 'fn keepme(a: f32) -> f32 { return a; }\nfn other(b: f32) -> f32 { return keepme(b); }';
  const o = minifyWgslSet({ a: src }, { keep: ['keepme'] }).a;
  check('keep respected', ids(o).filter((x) => x === 'keepme').length === 2 && !ids(o).includes('other'), o);
}
{
  const src = '@vertex fn myvs() -> @builtin(position) vec4f { return vec4f(0.); }\n@fragment fn myfs() -> @location(0) vec4f { return vec4f(1.); }\noverride K : f32 = 2.0;\nfn helperfn() -> f32 { return K; }';
  const o = min1(src);
  check('entry points auto-kept', ids(o).includes('myvs') && ids(o).includes('myfs'), o);
  check('override names auto-kept (JS pipeline constants)', ids(o).filter((x) => x === 'K').length === 2, o);
  check('ordinary fn still renamed', !ids(o).includes('helperfn'), o);
}
{
  const src = 'struct O { @builtin(position) position : vec4f, @location(0) @interpolate(flat, center) uv : vec2f }\nvar<private> position : f32;\nfn f(@builtin(vertex_index) vertex_index : u32) -> f32 { return position; }';
  const o = min1(src);
  check('@builtin args untouched', o.includes('@builtin(position)') && o.includes('@builtin(vertex_index)'), o);
  check('@interpolate args untouched', o.includes('@interpolate(flat,center)'), o);
  check('name equal to an enumerant is never renamed', ids(o).filter((x) => x === 'position').length >= 3, o);
}
{
  const src = 'diagnostic(off, derivative_uniformity);\nconst WG = 8u;\n@compute @workgroup_size(WG, WG) fn cs() {}';
  const o = min1(src);
  check('directive args untouched', o.startsWith('diagnostic(off,derivative_uniformity);'), o);
  const m = /@workgroup_size\((\w+),(\w+)\)/.exec(o);
  check('const used in @workgroup_size consistently renamed', m && m[1] === m[2] && m[1] !== 'WG' && o.includes(`const ${m[1]}=8u;`), o);
}
{
  // generated names never collide with surviving identifiers
  let src = 'fn ext() { external_a(); }\n';
  const surviving = ['c', 'd', 'e', 'f', 'h', 'i', 'j', 'k', 'ab', 'cd'];
  src += surviving.map((s) => `fn use_${s}() { ${s}(); }`).join('\n') + '\n';
  for (let i = 0; i < 90; i++) src += `fn fn_${i}(p_${i}: f32) -> f32 { return p_${i} + ${'1.0 + '.repeat(i % 3)}0.0; }\n`;
  const { out, map } = minifyWgslSetDetailed({ a: src });
  const gen = new Set(map.values());
  check('90+ names renamed uniquely', map.size >= 180 && gen.size === map.size);
  check('generated names avoid surviving identifiers (c,d,ab,...)', surviving.every((s) => !gen.has(s)) && !gen.has('external_a'), [...gen].join(' '));
  check('generated names avoid swizzle-like and reserved', [...gen].every((g) => !/^[xyzw]{1,4}$/.test(g) && !/^[rgba]{1,4}$/.test(g) && !['if', 'fn', 'do', 'as', 'of', 'in'].includes(g) || g === 'in'),
    [...gen].filter((g) => /^[xyzw]{1,4}$/.test(g) || /^[rgba]{1,4}$/.test(g)).join(' '));
  const freqOf = (n) => ids(src).filter((x) => x === n).length;
  const names = [...map.keys()].sort((a, b) => freqOf(b) - freqOf(a));
  let mono = true;
  for (let i = 1; i < names.length; i++) if (map.get(names[i]).length < map.get(names[i - 1]).length) mono = false;
  check('more frequent names never get longer names', mono);
  check('output still tokenizes to same token count', tokenizeWgsl(out.a).length === tokenizeWgsl(src).length);
}
{
  let threw2 = false;
  try { minifyWgslSet({ a: 'fn f() { /* oops }' }); } catch { threw2 = true; }
  check('unterminated comment -> throws (never emits broken code)', threw2);
}

// ============================================================ unit: JS / HTML / CSS
console.log('unit: JS, CSS, HTML');
{
  const wgsl = Array.from({ length: 30 }, (_, i) => `// comment ${i}\nfn f${i}(a : f32) -> f32 {\n  return a * 0.5; /* keep ${i} */\n}`).join('\n');
  const js = `'use strict';
// a comment
const SHADER_A = \`${wgsl}\`;
const SHADER_B = ${JSON.stringify(wgsl + '\n</script>\n')};
function unusedHelper() { return 1 + 2; }
class Engine {
  constructor(device) { this.device = device; this.t = 0; }
  frame(dt) {
    const desc = { label: 'x', colorAttachments: [{ loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] };
    this.t += dt * 0.5;
    return this.device.createShaderModule({ code: SHADER_A + SHADER_B, label: desc.label + this.t, desc });
  }
}
window.__engine = new Engine({ createShaderModule: (d) => d });
`;
  const o = await minifyJs(js);
  check('minifyJs shrinks and drops comments', o.length < js.length - 80 && !o.includes('a comment'), `${js.length} -> ${o.length}`);
  check('minifyJs keeps property names', o.includes('createShaderModule') && o.includes('colorAttachments') && o.includes('clearValue') && o.includes('loadOp'));
  check('minifyJs: "</script" escaped inside strings', !/<\/script/i.test(o));
  // WGSL string values survive byte-for-byte
  const values = (code) => {
    const v = [];
    acorn.parse(code, { ecmaVersion: 2022 }); // must be valid
    const walk = (n) => {
      if (!n || typeof n.type !== 'string') return;
      if (n.type === 'Literal' && typeof n.value === 'string') v.push(n.value);
      if (n.type === 'TemplateElement') v.push(n.value.cooked);
      for (const k of Object.keys(n)) { const c = n[k]; if (Array.isArray(c)) c.forEach(walk); else if (c && typeof c.type === 'string') walk(c); }
    };
    walk(acorn.parse(code, { ecmaVersion: 2022 }));
    return v;
  };
  const outBlob = values(o).join('\u0000');
  const want = values(js).filter((s) => s.length > 100);
  check('minifyJs: large WGSL literals byte-identical', want.length === 2 && want.every((w) => outBlob.includes(w)));
  const run = (code) => { const w = {}; new Function('window', code)(w); return w.__engine.frame(2).code.length; };
  eq('minifyJs: behaviour preserved', run(o), run(js));
}
{
  eq('css basics', minifyCss('/* c */ body { margin : 0 ; color: #fff ;}\n a :hover , b>c { x: calc(1px + 2px) ; }'), 'body{margin:0;color:#fff}a :hover,b>c{x:calc(1px + 2px)}');
  eq('css strings/url untouched', minifyCss('a{content:"a  ;  b";background:url( "x y.png" )}'), 'a{content:"a  ;  b";background:url( "x y.png" )}');
  eq('css media', minifyCss('@media (min-width: 10px) and (max-width : 20px) { a { b: c } }'), '@media (min-width:10px) and (max-width :20px){a{b:c}}');
  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" >
    <!-- gone -->
    <style>
      /* c */
      body { margin: 0; background: #000; }
      canvas { display: block; }
    </style>
  </head>
  <body>
    <canvas id="c"   class="x y"></canvas>
    <p>Hello   <b>big</b> <i>world</i>
    </p>
    <pre>  keep
   this </pre>
    <script>
      // comment stays: script untouched
      const a = 1 ;   const b = "<!-- not a comment -->";
    </script>
  </body>
</html>
`;
  const o = minifyHtml(html);
  check('html: comment removed', !o.includes('gone'));
  check('html: inter-tag formatting stripped', !/>\s*\n\s*</.test(o.replace(/<script>[\s\S]*<\/script>/, '').replace(/<pre>[\s\S]*<\/pre>/, '')), o);
  check('html: style minified', o.includes('<style>body{margin:0;background:#000}canvas{display:block}</style>'), o);
  check('html: script byte-identical', o.includes(html.slice(html.indexOf('<script>'), html.indexOf('</script>') + 9)));
  check('html: pre byte-identical', o.includes('<pre>  keep\n   this </pre>'));
  check('html: single-line inline space kept', o.includes('<b>big</b> <i>world</i>'), o);
  check('html: attributes collapsed', o.includes('<canvas id="c" class="x y"></canvas>') && o.includes('<meta charset="utf-8">'), o);
  check('html: doctype kept', o.startsWith('<!doctype html><html>'), o.slice(0, 40));
  check('html: shrinks', o.length < html.length * 0.8);
}

// ============================================================ GPU semantic tests
const readSrc = (dir) => Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.wgsl')).map((f) => [f.replace(/\.wgsl$/, ''), readFileSync(path.join(dir, f), 'utf8')]));

function uniformBytes() {
  const buf = new ArrayBuffer(128);
  const f = new Float32Array(buf);
  const u = new Uint32Array(buf);
  f[0] = 1.25; f[1] = 1.0; u[2] = 2; u[3] = 12345;
  f[4] = 0.3; f[5] = 0.5; f[6] = -2.0; f[7] = 1.2;
  f[8] = 0.9; f[9] = 0.6; f[10] = 0.4; f[11] = 0;
  for (let i = 0; i < 16; i++) f[12 + i] = 0.1 + i * 0.05;
  const c = Math.cos(0.4), s = Math.sin(0.4);
  f[28] = c; f[29] = s; f[30] = -s; f[31] = c;
  return [...new Uint8Array(buf)];
}
function textureBytes() {
  const a = [];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) a.push((x * 17 + y * 3) & 255, (y * 16 + x * 5) & 255, ((x ^ y) * 29) & 255, 255);
  return a;
}
function dataBytes() {
  const f = new Float32Array(64 * 4);
  let s = 7;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < f.length; i++) f[i] = r();
  return [...new Uint8Array(f.buffer)];
}

/* eslint-disable no-undef */ // runs inside the page
async function pageRun(spec) {
  const out = { errors: [], images: [], depth: null };
  if (!window.__dev) {
    const ad = await navigator.gpu.requestAdapter();
    window.__dev = await ad.requestDevice();
    const d = window.__dev;
    window.__uncaptured = [];
    d.addEventListener('uncapturederror', (e) => window.__uncaptured.push(e.error.message));
    window.__uni = d.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    d.queue.writeBuffer(window.__uni, 0, new Uint8Array(spec.uniforms));
    window.__data = d.createBuffer({ size: 1024, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    d.queue.writeBuffer(window.__data, 0, new Uint8Array(spec.dataBuf));
    window.__tex = d.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    d.queue.writeTexture({ texture: window.__tex }, new Uint8Array(spec.texBytes), { bytesPerRow: 64 }, [16, 16]);
    window.__smp = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
    const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT;
    window.__bgl = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: V | F, buffer: { type: 'uniform' } },
      { binding: 1, visibility: V | F, sampler: { type: 'filtering' } },
      { binding: 2, visibility: V | F, texture: { sampleType: 'float' } },
      { binding: 3, visibility: V | F, buffer: { type: 'read-only-storage' } },
    ] });
    window.__bg = d.createBindGroup({ layout: window.__bgl, entries: [
      { binding: 0, resource: { buffer: window.__uni } }, { binding: 1, resource: window.__smp },
      { binding: 2, resource: window.__tex.createView() }, { binding: 3, resource: { buffer: window.__data } },
    ] });
    window.__pl = d.createPipelineLayout({ bindGroupLayouts: [window.__bgl] });
  }
  const d = window.__dev;
  const unc0 = window.__uncaptured.length;
  const mod = d.createShaderModule({ code: spec.code });
  const info = await mod.getCompilationInfo();
  for (const m of info.messages) if (m.type === 'error') out.errors.push(`${m.lineNum}:${m.linePos} ${m.message}`);
  if (out.errors.length) return out;
  if (spec.compute) {
    d.pushErrorScope('validation');
    try { await d.createComputePipelineAsync({ layout: 'auto', compute: { module: mod, entryPoint: spec.compute } }); } catch (e) { out.errors.push(String(e.message)); }
    const er = await d.popErrorScope();
    if (er) out.errors.push(er.message);
    return out;
  }
  const W = 256;
  const nT = spec.targets;
  d.pushErrorScope('validation');
  let pipe;
  try {
    pipe = await d.createRenderPipelineAsync({
      layout: window.__pl,
      vertex: { module: mod, entryPoint: 'vs' },
      fragment: { module: mod, entryPoint: 'fs', targets: Array.from({ length: nT }, () => ({ format: 'rgba8unorm' })) },
      primitive: { topology: spec.topology },
      depthStencil: spec.depth ? { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'always' } : undefined,
    });
  } catch (e) { out.errors.push('pipeline: ' + e.message); }
  const er = await d.popErrorScope();
  if (er) out.errors.push(er.message);
  if (!pipe) return out;
  const targets = Array.from({ length: nT }, () => d.createTexture({ size: [W, W], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }));
  const depthTex = spec.depth ? d.createTexture({ size: [W, W], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }) : null;
  const enc = d.createCommandEncoder();
  const pass = enc.beginRenderPass({
    colorAttachments: targets.map((t) => ({ view: t.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0.1, g: 0.2, b: 0.3, a: 1 } })),
    depthStencilAttachment: depthTex ? { view: depthTex.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } : undefined,
  });
  pass.setPipeline(pipe);
  pass.setBindGroup(0, window.__bg);
  pass.draw(spec.vertices, spec.instances);
  pass.end();
  const bufs = targets.map((t) => {
    const b = d.createBuffer({ size: W * W * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    enc.copyTextureToBuffer({ texture: t }, { buffer: b, bytesPerRow: W * 4 }, [W, W]);
    return b;
  });
  let db = null;
  if (depthTex) {
    db = d.createBuffer({ size: W * W * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    enc.copyTextureToBuffer({ texture: depthTex, aspect: 'depth-only' }, { buffer: db, bytesPerRow: W * 4 }, [W, W]);
  }
  d.queue.submit([enc.finish()]);
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  for (const b of bufs) { await b.mapAsync(GPUMapMode.READ); out.images.push(b64(new Uint8Array(b.getMappedRange()))); b.unmap(); }
  if (db) { await db.mapAsync(GPUMapMode.READ); out.depth = b64(new Uint8Array(db.getMappedRange())); db.unmap(); }
  const unc = window.__uncaptured.slice(unc0);
  if (unc.length) out.errors.push('uncaptured: ' + unc.join(' | '));
  return out;
}

async function launch() {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--ignore-gpu-blocklist', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1'],
  });
  const page = await browser.newPage();
  // WebGPU needs a secure context; about:blank is not one, file:// is.
  mkdirSync(path.join(root, 'out/tools'), { recursive: true });
  const blank = path.join(root, 'out/tools/blank.html');
  writeFileSync(blank, '<!doctype html><title>minify-test</title>');
  await page.goto('file://' + blank);
  const ok = await page.evaluate(async () => !!navigator.gpu && !!(await navigator.gpu.requestAdapter()));
  if (!ok) throw new Error('WebGPU adapter unavailable in headless Chrome');
  return { browser, page };
}

const baseSpec = { uniforms: uniformBytes(), texBytes: textureBytes(), dataBuf: dataBytes() };
async function gpu(page, code, mod) {
  const r = await page.evaluate(pageRun, { ...baseSpec, code, targets: mod.targets || 1, depth: !!mod.depth, vertices: mod.vertices || 3, instances: mod.instances || 1, topology: mod.topology || 'triangle-list', compute: mod.compute || null });
  return { errors: r.errors, images: r.images.map((s) => Buffer.from(s, 'base64')), depth: r.depth ? Buffer.from(r.depth, 'base64') : null };
}

function distinctColors(img) {
  const u = new Uint32Array(img.buffer, img.byteOffset, img.length >> 2);
  return new Set(u).size;
}

/** compile + render original vs minified for each module; returns nothing, records checks */
async function gpuCompare(page, label, srcs, minSrcs, modules) {
  for (const mod of modules) {
    const orig = mod.parts.map((k) => srcs[k]).join('');
    const mini = mod.parts.map((k) => minSrcs[k]).join('');
    const a = await gpu(page, orig, mod);
    const b = await gpu(page, mini, mod);
    const tag = `${label}/${mod.name}`;
    check(`${tag}: original compiles`, a.errors.length === 0, a.errors.join('\n'));
    check(`${tag}: minified compiles`, b.errors.length === 0, b.errors.join('\n') + '\n' + mini.slice(0, 300));
    if (mod.compute) { console.log(`  ${tag.padEnd(26)} compile-only  ${bytes(orig)} -> ${bytes(mini)} B`); continue; }
    if (a.errors.length || b.errors.length) continue;
    let same = a.images.length === b.images.length;
    let info = '';
    a.images.forEach((img, i) => { const ok = img.equals(b.images[i]); same = same && ok; if (!ok) { let n = 0; for (let k = 0; k < img.length; k++) if (img[k] !== b.images[i][k]) n++; info += ` target${i}:${n} bytes differ`; } });
    if (a.depth) { const ok = a.depth.equals(b.depth); same = same && ok; if (!ok) info += ' depth differs'; }
    check(`${tag}: pixels byte-identical`, same, info);
    const dc = a.images.map(distinctColors);
    check(`${tag}: render is non-trivial (>=64 distinct colours in every target)`, dc.every((n) => n >= 64), `distinct: ${dc}`);
    console.log(`  ${tag.padEnd(26)} ${a.images.length} target(s)${a.depth ? '+depth' : ''}  distinct colours ${dc.join('/')}  identical=${same}`);
  }
}

function sizeTable(srcs, mins, title) {
  console.log(`\n${title}\n  ${'piece'.padEnd(12)} ${'raw'.padStart(7)} ${'min'.padStart(7)} ${'raw.gz'.padStart(7)} ${'min.gz'.padStart(7)}  ratio`);
  let tr = 0, tm = 0, tg = 0, tmg = 0;
  for (const k of Object.keys(srcs)) {
    const r = bytes(srcs[k]), m = bytes(mins[k]), rg = gz(srcs[k]), mg = gz(mins[k]);
    tr += r; tm += m; tg += rg; tmg += mg;
    console.log(`  ${k.padEnd(12)} ${String(r).padStart(7)} ${String(m).padStart(7)} ${String(rg).padStart(7)} ${String(mg).padStart(7)}  ${(100 * m / r).toFixed(0)}% / ${(100 * mg / rg).toFixed(0)}%`);
  }
  console.log(`  ${'TOTAL'.padEnd(12)} ${String(tr).padStart(7)} ${String(tm).padStart(7)} ${String(tg).padStart(7)} ${String(tmg).padStart(7)}  ${(100 * tm / tr).toFixed(0)}% / ${(100 * tmg / tg).toFixed(0)}%`);
}

const SAMPLE_MODULES = [
  { name: 'dimA', parts: ['prelude', 'portal', 'dimA', 'dim'] },
  { name: 'dimB', parts: ['prelude', 'portal', 'dimB', 'dim'] },
  { name: 'particlesA', parts: ['prelude', 'portal', 'dimA', 'particles'], vertices: 4, instances: 64, topology: 'triangle-strip' },
  { name: 'particlesB', parts: ['prelude', 'portal', 'dimB', 'particles'], vertices: 4, instances: 64, topology: 'triangle-strip' },
  { name: 'post', parts: ['post'] },
  { name: 'syntax', parts: ['prelude', 'syntax'] },
  { name: 'texops', parts: ['prelude', 'texops'] },
  { name: 'mrt', parts: ['prelude', 'mrt'], targets: 2, depth: true },
  { name: 'literals', parts: ['prelude', 'literals'] },
  { name: 'shadow', parts: ['prelude', 'shadow'] },
  { name: 'compute', parts: ['compute'], compute: 'cs' },
];

let browser;
try {
  const l = await launch();
  browser = l.browser;
  const page = l.page;

  console.log('\nGPU: sample set (original vs minified, concatenated like the engine does)');
  const srcs = readSrc(path.join(here, 'testdata'));
  check('at least 6 sample pieces', Object.keys(srcs).length >= 6, Object.keys(srcs).join());
  const mins = minifyWgslSet(srcs, { keep: ['vs', 'fs', 'cs'] });
  await gpuCompare(page, 'sample', srcs, mins, SAMPLE_MODULES);
  // Same, but WITHOUT keep: entry points must be auto-kept.
  const mins2 = minifyWgslSet(srcs, {});
  const m2 = await gpu(page, ['prelude', 'portal', 'dimB', 'dim'].map((k) => mins2[k]).join(''), SAMPLE_MODULES[1]);
  check('sample: no opts.keep -> entry points still resolvable', m2.errors.length === 0, m2.errors.join('\n'));

  // Negative control: the harness must be able to see a one-literal change.
  {
    const o = SAMPLE_MODULES[5].parts.map((k) => srcs[k]).join('');
    const bad = o.replace('uv) * 0.3;', 'uv) * 0.45;');
    check('negative control: mutation applied', bad !== o);
    const a = await gpu(page, o, SAMPLE_MODULES[5]);
    const b = await gpu(page, bad, SAMPLE_MODULES[5]);
    check('negative control: harness detects a changed literal', a.errors.length === 0 && b.errors.length === 0 && !a.images[0].equals(b.images[0]));
  }
  // Negative control 2: per-piece (non-global) renaming must break runtime concatenation.
  {
    const indep = Object.fromEntries(Object.keys(srcs).map((k) => [k, minifyWgslSet({ [k]: srcs[k] }, { keep: ['vs', 'fs', 'cs'] })[k]]));
    const r = await gpu(page, SAMPLE_MODULES[0].parts.map((k) => indep[k]).join(''), SAMPLE_MODULES[0]);
    check('negative control: independent per-piece renaming is detected as broken', r.errors.length > 0);
  }
  sizeTable(srcs, mins, 'WGSL size, sample set (bytes)');
  {
    const cats = SAMPLE_MODULES.filter((m) => !m.compute).map((m) => [m.name, m.parts.map((k) => srcs[k]).join(''), m.parts.map((k) => mins[k]).join('')]);
    console.log('\n  per concatenated module (what the GPU compiles):');
    for (const [n, o, m] of cats) console.log(`  ${n.padEnd(12)} ${String(bytes(o)).padStart(7)} -> ${String(bytes(m)).padStart(6)} B   gzip ${String(gz(o)).padStart(6)} -> ${String(gz(m)).padStart(5)}`);
  }

  // ---------------------------------------------------------- real engine (optional)
  if (REAL) {
    console.log('\n--real: engine WGSL');
    const have = existsSync(path.join(root, 'src/engine/main.js'));
    if (!have) { console.log('  FAIL no engine found (src/engine/main.js)'); failed++; }
    else await (await import('./minify-real.mjs')).run({ page, check });
  }
} catch (e) {
  failed++;
  console.log('  FAIL harness error:', e && e.stack || e);
} finally {
  if (browser) await browser.close();
}

console.log(`\n${failed === 0 ? 'ALL PASSED' : 'FAILED'}: ${passed} checks passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
