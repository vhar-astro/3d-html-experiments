// Safe, aggressive minifier for the DimensionsGame bundle: WGSL (token based, global
// bijective rename map), JS (terser) and HTML (+ inline CSS).
//
//   minifyWgslSet(sources, {keep}) -> {key: minified}
//   minifyJs(code)                 -> Promise<string>
//   minifyHtml(html)               -> string
//
// Extra exports used by the tests: tokenizeWgsl, shortenNumber, minifyWgslSetDetailed, minifyCss.
//
// Design rule for WGSL: when unsure, do not rename / keep the space.
import { minify as terserMinify } from 'terser';

// ------------------------------------------------------------------ WGSL vocab
const words = (s) => s.split(/\s+/).filter(Boolean);

const KEYWORDS = words(`alias break case const const_assert continue continuing default diagnostic
  discard else enable false fn for if let loop override requires return struct switch true var while`);

const RESERVED = words(`NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await
  become binding_array cast catch class co_await co_return co_yield coherent column_major common compile
  compile_fragment concept const_cast consteval constexpr constinit crate debugger decltype delete demote
  demote_to_helper do dynamic_cast enum explicit export extends extern external fallthrough filter final finally
  friend from fxgroup get goto groupshared highp impl implements import inline instanceof interface layout lowp
  macro macro_rules match mediump meta mod module move mut mutable namespace new nil noexcept noinline
  nointerpolation noperspective null nullptr of operator package packoffset partition pass patch pixelfragment
  precise precision premerge priv protected pub public readonly ref regardless register reinterpret_cast require
  resource restrict self set shared sizeof smooth snorm static static_assert static_cast std subroutine super
  target template this thread_local throw trait try type typedef typeid typename typeof union unless unorm unsafe
  unsized use using varying virtual volatile wgsl where with writeonly yield _`);

const TYPES = [
  ...words(`bool f16 f32 i32 u32 i8 u8 i16 u16 i64 u64 f64 array atomic ptr sampler sampler_comparison
    texture_1d texture_2d texture_2d_array texture_3d texture_cube texture_cube_array texture_multisampled_2d
    texture_depth_multisampled_2d texture_external texture_storage_1d texture_storage_2d texture_storage_2d_array
    texture_storage_3d texture_depth_2d texture_depth_2d_array texture_depth_cube texture_depth_cube_array
    texel_buffer atomic_compare_exchange_result vec mat`),
  ...['2', '3', '4'].flatMap((n) => ['', 'i', 'u', 'f', 'h'].map((s) => 'vec' + n + s)),
  ...['2', '3', '4'].flatMap((c) => ['2', '3', '4'].flatMap((r) => ['', 'f', 'h'].map((s) => `mat${c}x${r}${s}`))),
  ...['f32', 'f16', 'i32', 'u32'].flatMap((t) => [`__frexp_result_${t}`, `__modf_result_${t}`]),
  ...['2', '3', '4'].flatMap((n) => ['f32', 'f16', 'abstract'].flatMap((t) => [`__frexp_result_vec${n}_${t}`, `__modf_result_vec${n}_${t}`])),
];

const BUILTIN_FNS = words(`all any select arrayLength abs acos acosh asin asinh atan atanh atan2 ceil clamp cos cosh
  countLeadingZeros countOneBits countTrailingZeros cross degrees determinant distance dot dot4U8Packed
  dot4I8Packed exp exp2 extractBits faceForward firstLeadingBit firstTrailingBit floor fma fract frexp insertBits
  inverseSqrt ldexp length log log2 max min mix modf normalize pow quantizeToF16 radians reflect refract
  reverseBits round saturate sign sin sinh smoothstep sqrt step tan tanh transpose trunc
  dpdx dpdxCoarse dpdxFine dpdy dpdyCoarse dpdyFine fwidth fwidthCoarse fwidthFine
  textureDimensions textureGather textureGatherCompare textureLoad textureNumLayers textureNumLevels
  textureNumSamples textureSample textureSampleBias textureSampleCompare textureSampleCompareLevel
  textureSampleGrad textureSampleLevel textureSampleBaseClampToEdge textureStore
  atomicLoad atomicStore atomicAdd atomicSub atomicMax atomicMin atomicAnd atomicOr atomicXor atomicExchange
  atomicCompareExchangeWeak pack4x8snorm pack4x8unorm pack4xI8 pack4xU8 pack4xI8Clamp pack4xU8Clamp
  pack2x16snorm pack2x16unorm pack2x16float unpack4x8snorm unpack4x8unorm unpack4xI8 unpack4xU8
  unpack2x16snorm unpack2x16unorm unpack2x16float storageBarrier textureBarrier workgroupBarrier
  workgroupUniformLoad bitcast subgroupAdd subgroupExclusiveAdd subgroupInclusiveAdd subgroupAll subgroupAnd
  subgroupAny subgroupBallot subgroupBroadcast subgroupBroadcastFirst subgroupElect subgroupMax subgroupMin
  subgroupMul subgroupExclusiveMul subgroupInclusiveMul subgroupOr subgroupShuffle subgroupShuffleDown
  subgroupShuffleUp subgroupShuffleXor subgroupXor quadBroadcast quadSwapDiagonal quadSwapX quadSwapY
  subgroupBarrier // struct results of frexp / modf / atomicCompareExchangeWeak
  whole significand exponent old_value exchanged`.replace(/\/\/[^\n]*/g, ''));

const ENUMERANTS = [
  // builtin values
  ...words(`vertex_index instance_index position front_facing frag_depth sample_index sample_mask
    local_invocation_id local_invocation_index global_invocation_id workgroup_id num_workgroups
    subgroup_invocation_id subgroup_size num_subgroups subgroup_id clip_distances primitive_index`),
  // interpolation
  ...words('perspective linear flat center centroid sample first either'),
  // address spaces / access modes
  ...words('function private workgroup uniform storage handle push_constant read write read_write'),
  // attributes
  ...words(`align binding builtin compute const diagnostic fragment group id interpolate invariant location
    must_use size vertex workgroup_size blend_src`),
  // diagnostics
  ...words('derivative_uniformity subgroup_uniformity off error warning info'),
  // language / feature names that may follow enable/requires
  ...words('readonly_and_readwrite_storage_textures packed_4x8_integer_dot_product unrestricted_pointer_parameters pointer_composite_access subgroups chromium_experimental_subgroups'),
  // texel formats
  ...words(`r8unorm r8snorm r8uint r8sint rg8unorm rg8snorm rg8uint rg8sint rgba8unorm rgba8unorm_srgb rgba8snorm
    rgba8uint rgba8sint bgra8unorm bgra8unorm_srgb r16unorm r16snorm r16uint r16sint r16float rg16unorm rg16snorm
    rg16uint rg16sint rg16float rgba16unorm rgba16snorm rgba16uint rgba16sint rgba16float r32uint r32sint r32float
    rg32uint rg32sint rg32float rgba32uint rgba32sint rgba32float rgb10a2uint rgb10a2unorm rg11b10ufloat`),
];

// Never renamed and never produced as a generated name.
const RESERVED_SET = new Set([...KEYWORDS, ...RESERVED, ...TYPES, ...BUILTIN_FNS, ...ENUMERANTS]);
const ENTRY_ATTRS = new Set(['vertex', 'fragment', 'compute']);
// Attributes whose parenthesised arguments are enumerants only.
const PROTECT_ATTR_ARGS = new Set(['builtin', 'interpolate', 'diagnostic']);
const DIRECTIVES = new Set(['enable', 'requires', 'diagnostic']);

const isSwizzleLike = (s) => /^[xyzw]{1,4}$/.test(s) || /^[rgba]{1,4}$/.test(s);

// ------------------------------------------------------------------ tokenizer
const RE_ID = /[\p{XID_Start}_][\p{XID_Continue}]*/uy;
const RE_HEX = /0[xX](?:[0-9a-fA-F]*\.[0-9a-fA-F]+|[0-9a-fA-F]+\.?)(?:[pP][+-]?\d+)?[fhiu]?/y;
const RE_DEC = /(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?[fh]?|\d+[eE][+-]?\d+[fh]?|\d+[fhiu]?/y;
const OPS3 = new Set(['<<=', '>>=']);
const OPS2 = new Set(['&&', '||', '==', '!=', '<=', '>=', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '++', '--', '->']);
const LINE_BREAKS = '\n\v\f\r' + String.fromCharCode(0x85, 0x2028, 0x2029);
const BLANK = new RegExp('[\\s' + String.fromCharCode(0x85, 0x200e, 0x200f, 0x2028, 0x2029) + ']');

/** @returns {{k:'id'|'num'|'op', v:string}[]} comments and whitespace dropped */
export function tokenizeWgsl(src) {
  const toks = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const c = src[i];
    if (BLANK.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && !LINE_BREAKS.includes(src[i])) i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (src[i] === '/' && src[i + 1] === '*') { depth++; i += 2; }
        else if (src[i] === '*' && src[i + 1] === '/') { depth--; i += 2; }
        else i++;
      }
      if (depth > 0) throw new Error('WGSL: unterminated block comment');
      continue;
    }
    const isDigit = c >= '0' && c <= '9';
    if (isDigit || (c === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      let m = null;
      if (c === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X')) {
        RE_HEX.lastIndex = i;
        m = RE_HEX.exec(src);
      }
      if (!m) { RE_DEC.lastIndex = i; m = RE_DEC.exec(src); }
      toks.push({ k: 'num', v: m[0] });
      i += m[0].length;
      continue;
    }
    RE_ID.lastIndex = i;
    const mi = RE_ID.exec(src);
    if (mi) { toks.push({ k: 'id', v: mi[0] }); i += mi[0].length; continue; }
    const s3 = src.substr(i, 3);
    if (OPS3.has(s3)) { toks.push({ k: 'op', v: s3 }); i += 3; continue; }
    const s2 = src.substr(i, 2);
    if (OPS2.has(s2)) { toks.push({ k: 'op', v: s2 }); i += 2; continue; }
    // Any other char (including astral code points / unknown symbols): single token, kept verbatim.
    const cp = String.fromCodePoint(src.codePointAt(i));
    toks.push({ k: 'op', v: cp });
    i += cp.length;
  }
  return toks;
}

// ------------------------------------------------------------------ numbers
/** Shorten a WGSL numeric literal without changing its type or value. */
export function shortenNumber(s) {
  if (/^0[xX]/.test(s)) return s; // hex ints and hex floats untouched
  const m = /^(\d*)(?:(\.)(\d*))?(?:[eE]([+-]?)(\d+))?([fhiu]?)$/.exec(s);
  if (!m) return s;
  const [, ip0, dot, fp0 = '', esign, edigits, suffix] = m;
  const hasExp = edigits !== undefined;
  if (!dot && !hasExp) return s; // integer, or `1f` / `1h` (already minimal)
  if (suffix === 'i' || suffix === 'u') return s; // not a valid float form; leave alone
  let ip = ip0.replace(/^0+$/, ''); // all-zero integer part drops out only if a fraction remains
  const fp = fp0.replace(/0+$/, '');
  let exp = '';
  if (hasExp) {
    const d = edigits.replace(/^0+/, '');
    if (d) exp = 'e' + (esign === '-' ? '-' : '') + d;
  }
  if (fp === '') {
    // value is an integer-valued float
    if (/^0*$/.test(ip0)) return suffix ? '0' + suffix : '0.'; // zero (exponent irrelevant)
    if (exp) return ip + exp + suffix; // `1e5` is still a float literal
    return ip + (suffix ? '' : '.') + suffix; // `1.` or `1f`
  }
  if (ip0 !== '' && /^0+$/.test(ip0)) ip = '';
  return ip + '.' + fp + exp + suffix;
}

// ------------------------------------------------------------------ analysis
function matching(toks, open, openChar, closeChar) {
  let d = 0;
  for (let j = open; j < toks.length; j++) {
    const t = toks[j];
    if (t.k !== 'op') continue;
    if (t.v === openChar) d++;
    else if (t.v === closeChar && --d === 0) return j;
  }
  return toks.length - 1; // unbalanced: treat the rest as inside
}

function analyze(toks, acc) {
  const n = toks.length;
  const isOp = (j, v) => j >= 0 && j < n && toks[j].k === 'op' && toks[j].v === v;
  let pendingEntry = false;
  const declare = (t, over) => {
    if (!t || t.k !== 'id') return;
    acc.declared.add(t.v);
    if (over) acc.keep.add(t.v);
  };
  for (let i = 0; i < n; i++) {
    const t = toks[i];
    if (t.k === 'op' && t.v === '@') {
      const a = toks[i + 1];
      if (a && a.k === 'id') {
        a.prot = true;
        if (ENTRY_ATTRS.has(a.v)) pendingEntry = true;
        if (PROTECT_ATTR_ARGS.has(a.v) && isOp(i + 2, '(')) {
          const e = matching(toks, i + 2, '(', ')');
          for (let j = i + 3; j < e; j++) toks[j].prot = true;
        }
      }
      continue;
    }
    if (t.k !== 'id' || t.prot) continue;
    const v = t.v;
    if (DIRECTIVES.has(v) && (i === 0 || isOp(i - 1, ';') || isOp(i - 1, '}'))) {
      for (let j = i; j < n && !isOp(j, ';'); j++) toks[j].prot = true;
      continue;
    }
    if (v === 'fn') {
      const name = toks[i + 1];
      declare(name);
      if (pendingEntry && name && name.k === 'id') acc.keep.add(name.v);
      pendingEntry = false;
      if (isOp(i + 2, '(')) {
        const e = matching(toks, i + 2, '(', ')');
        let d = 0;
        for (let j = i + 2; j < e; j++) {
          const q = toks[j];
          if (q.k === 'op' && q.v === '(') d++;
          else if (q.k === 'op' && q.v === ')') d--;
          else if (d === 1 && q.k === 'id' && isOp(j + 1, ':')) declare(q);
        }
      }
    } else if (v === 'struct') {
      declare(toks[i + 1]);
      if (isOp(i + 2, '{')) {
        const e = matching(toks, i + 2, '{', '}');
        let d = 0;
        for (let j = i + 3; j < e; j++) {
          const q = toks[j];
          if (q.k === 'op' && q.v === '(') d++;
          else if (q.k === 'op' && q.v === ')') d--;
          else if (d === 0 && q.k === 'id' && isOp(j + 1, ':')) declare(q);
        }
      }
    } else if (v === 'let' || v === 'const' || v === 'override' || v === 'var') {
      let k = i + 1;
      if (v === 'var' && isOp(k, '<')) { while (k < n && !isOp(k, '>')) k++; k++; }
      declare(toks[k], v === 'override');
    } else if (v === 'alias') {
      declare(toks[i + 1]);
    }
  }
}

// ------------------------------------------------------------------ name generation
const FIRST = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const REST = FIRST + '0123456789';
function* nameStream() {
  for (let len = 1; ; len++) {
    const counters = new Array(len).fill(0);
    for (;;) {
      let s = FIRST[counters[0]];
      for (let j = 1; j < len; j++) s += REST[counters[j]];
      yield s;
      let p = len - 1;
      while (p >= 0) {
        const lim = p === 0 ? FIRST.length : REST.length;
        if (++counters[p] < lim) break;
        counters[p] = 0;
        p--;
      }
      if (p < 0) break;
    }
  }
}

// ------------------------------------------------------------------ emission
const OPCH = '+-*/%&|^<>=!~';
const wordlike = (t) => t.k === 'id' || t.k === 'num';

function needsSpace(prev, prevText, next, nextText) {
  if (wordlike(prev) && wordlike(next)) return true;
  const a = prevText[prevText.length - 1];
  const b = nextText[0];
  if (OPCH.includes(a) && OPCH.includes(b)) return true;
  if (prev.k === 'num' && b === '.') return true;
  if (prev.k === 'op' && prevText === '.' && next.k === 'num') return true;
  if (prev.k === 'num' && /\.$/.test(prevText) && b === '.') return true;
  // `-`/`+` etc. stuck to a number that starts with a dot are fine; `.` + `.` never merges thanks to OPCH rule above not covering it:
  if (a === '.' && b === '.') return true;
  return false;
}

/** Full analysis + minification; returns {out, map} (map: original name -> short name). */
export function minifyWgslSetDetailed(sources, opts = {}) {
  const keys = Object.keys(sources);
  const tokSets = {};
  const acc = { declared: new Set(), keep: new Set(opts.keep || []) };
  for (const key of keys) {
    tokSets[key] = tokenizeWgsl(sources[key]);
    analyze(tokSets[key], acc);
  }
  // Names that occur in protected positions are never renamed (fail-safe against enumerant clashes).
  const protTexts = new Set();
  for (const key of keys) for (const t of tokSets[key]) if (t.k === 'id' && t.prot) protTexts.add(t.v);
  const renameable = new Set();
  for (const name of acc.declared) {
    if (acc.keep.has(name) || RESERVED_SET.has(name) || isSwizzleLike(name) || protTexts.has(name)) continue;
    if (name.startsWith('__')) continue;
    renameable.add(name);
  }
  // Frequency over the whole set; identifiers that will survive unchanged are off-limits as new names.
  const freq = new Map();
  const avoid = new Set(RESERVED_SET);
  for (const k of acc.keep) avoid.add(k);
  for (const key of keys) {
    for (const t of tokSets[key]) {
      if (t.k !== 'id') continue;
      if (!t.prot && renameable.has(t.v)) freq.set(t.v, (freq.get(t.v) || 0) + 1);
      else avoid.add(t.v);
    }
  }
  const order = [...freq.keys()].sort((a, b) => freq.get(b) - freq.get(a) || (a < b ? -1 : a > b ? 1 : 0));
  const map = new Map();
  const stream = nameStream();
  for (const name of order) {
    let cand;
    do { cand = stream.next().value; } while (avoid.has(cand) || isSwizzleLike(cand));
    map.set(name, cand);
  }
  const out = {};
  for (const key of keys) {
    const toks = tokSets[key];
    let s = '';
    let prev = null;
    let prevText = '';
    for (const t of toks) {
      let text = t.v;
      if (t.k === 'id') { if (!t.prot && map.has(text)) text = map.get(text); }
      else if (t.k === 'num') text = shortenNumber(text);
      if (prev && needsSpace(prev, prevText, t, text)) s += ' ';
      s += text;
      prev = t;
      prevText = text;
    }
    // Pieces get concatenated at runtime: make sure the join point can never glue tokens.
    if (s && !';}'.includes(s[s.length - 1])) s += '\n';
    out[key] = s;
  }
  return { out, map };
}

export function minifyWgslSet(sources, opts = {}) {
  return minifyWgslSetDetailed(sources, opts).out;
}

// ------------------------------------------------------------------ JS
export async function minifyJs(code) {
  const r = await terserMinify(code, {
    ecma: 2022,
    module: false,
    toplevel: true,
    compress: { passes: 3, ecma: 2022, toplevel: true, unsafe: false, unsafe_math: false, unsafe_comps: false },
    mangle: { toplevel: true, properties: false },
    format: { comments: false, ecma: 2022, inline_script: true },
  });
  if (r.code === undefined) throw new Error('terser produced no output');
  return r.code;
}

// ------------------------------------------------------------------ CSS / HTML
export function minifyCss(css) {
  let out = '';
  let pending = false;
  let noSpace = true; // suppress whitespace at start / after punctuation
  let depth = 0;
  const n = css.length;
  const emit = (s) => { if (pending && !noSpace) out += ' '; pending = false; noSpace = false; out += s; };
  for (let i = 0; i < n; ) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const e = css.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
      pending = true;
      continue;
    }
    if (/\s/.test(c)) { pending = true; i++; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && css[j] !== c) j += css[j] === '\\' ? 2 : 1;
      emit(css.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if ((c === 'u' || c === 'U') && /^url\(/i.test(css.slice(i, i + 4))) {
      let j = i + 4;
      let q = null;
      while (j < n && /\s/.test(css[j])) j++;
      if (css[j] === '"' || css[j] === "'") q = css[j];
      if (q) { j++; while (j < n && css[j] !== q) j += css[j] === '\\' ? 2 : 1; }
      while (j < n && css[j] !== ')') j++;
      emit(css.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if (c === '}') {
      if (out.endsWith(';')) out = out.slice(0, -1);
      pending = false;
      depth = Math.max(0, depth - 1);
      out += c; noSpace = true; i++;
      continue;
    }
    if (c === ':') {
      // `a :hover` (descendant + pseudo) must keep its space; `margin : 0` in a declaration need not.
      if (pending && depth > 0) {
        let j = i + 1;
        while (j < n && css[j] !== '{' && css[j] !== ';' && css[j] !== '}') j++;
        if (j >= n || css[j] !== '{') pending = false;
      }
      emit(c); noSpace = true; i++; continue;
    }
    if (c === '{' || c === ';' || c === ',') {
      pending = false;
      if (c === ';' && (out.endsWith(';') || out.endsWith('{') || out === '')) { i++; continue; }
      if (c === '{') depth++;
      out += c; noSpace = true; i++;
      continue;
    }
    if (c === ')') { pending = false; out += c; noSpace = false; i++; continue; }
    if (c === '(') { emit(c); noSpace = true; i++; continue; }
    emit(c);
    i++;
  }
  return out;
}

const RAW_TAGS = new Set(['script', 'style', 'pre', 'textarea']);

export function minifyHtml(html) {
  let out = '';
  const n = html.length;
  let i = 0;
  const scanTag = (start) => { // returns index just past '>' honouring quotes
    let j = start + 1;
    let q = null;
    while (j < n) {
      const c = html[j];
      if (q) { if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '>') return j + 1;
      j++;
    }
    return n;
  };
  const collapseTag = (tag) => { // whitespace outside quotes -> single space (none before > or />)
    let r = '';
    let q = null;
    let sp = false;
    for (let k = 0; k < tag.length; k++) {
      const c = tag[k];
      if (q) { r += c; if (c === q) q = null; continue; }
      if (/\s/.test(c)) { sp = true; continue; }
      if (sp && c !== '>' && !(c === '/' && tag[k + 1] === '>')) r += ' ';
      sp = false;
      if (c === '"' || c === "'") q = c;
      r += c;
    }
    return r;
  };
  while (i < n) {
    if (html[i] !== '<') {
      let j = html.indexOf('<', i);
      if (j < 0) j = n;
      let text = html.slice(i, j);
      if (/^\s+$/.test(text)) {
        // whitespace-only run between tags: formatting (has a newline) -> drop, otherwise keep one space
        text = /[\r\n]/.test(text) ? '' : ' ';
      } else {
        text = text.replace(/\s+/g, ' ');
        if (/^\s/.test(text) && /[\r\n]/.test(html.slice(i, j).match(/^\s*/)[0]) && out.endsWith('>')) text = text.replace(/^ /, '');
        if (/\s$/.test(text) && /[\r\n]/.test(html.slice(i, j).match(/\s*$/)[0]) && html[j] === '<') text = text.replace(/ $/, '');
      }
      out += text;
      i = j;
      continue;
    }
    if (html.startsWith('<!--', i)) {
      const e = html.indexOf('-->', i + 4);
      i = e < 0 ? n : e + 3;
      continue;
    }
    const m = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(i, i + 40));
    const name = m ? m[1].toLowerCase() : '';
    const end = scanTag(i);
    const startTag = html.slice(i, end);
    if (RAW_TAGS.has(name) && !/\/\s*>$/.test(startTag)) {
      const closeRe = new RegExp('</' + name + '[\\s>/]', 'ig');
      closeRe.lastIndex = end;
      const cm = closeRe.exec(html);
      const bodyEnd = cm ? cm.index : n;
      let body = html.slice(end, bodyEnd);
      if (name === 'style') body = minifyCss(body);
      out += collapseTag(startTag) + body;
      i = bodyEnd;
      continue;
    }
    out += collapseTag(startTag);
    i = end;
  }
  return out;
}
