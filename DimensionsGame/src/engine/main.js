'use strict';
/* global WGSL, DIMS, DEV */
// DimensionsGame engine — raw WebGPU, six ray-marched dimensions joined by rift portals.
// Frame loop rule: ZERO JS allocations. All per-frame state lives in typed arrays; doubles never go into
// closure variables or non-inlined call arguments. The only per-frame objects are the ones WebGPU forces:
// command encoder, render pass encoders, command buffer, current canvas texture and its view.

const NDIM = 6;
const TANF = Math.tan(Math.PI / 6);          // vertical FOV 60 deg
const OPEN_NEAR = 50, OPEN_FAR = 170, FAR_FADE0 = 170, FAR_FADE1 = 250;        // portal openness ramp (m); |out| >= 350 => at most one open
const RIFT_HH = 17, RIFT_R = 20.5555556, RIFT_D = 11.5555556;
const RIFT_FLOOR = 0.2, FLOOR_RAMP = 0.05;   // rift veil code: open in [0, FLOOR] = translucent veil, above = iris (= RIFT_FLOOR in portal.wgsl)
const LENS_D0 = 50, LENS_K = 0.03, LENS_L = 10;  // far-window lens: virtual eye distance (m), far slope, knee (m)
const CROSS_IN = -1.5, CROSS_RIM = 1.0;     // clean sdf at the crossing point: < CROSS_IN crosses, < CROSS_RIM bounces
const V0 = 45, SEG = 10, TOUR = 60, LOOK = 1.2;
const BASE_SPEED = 25, BOOST = 5, WALL_K = 4;  // m/s, x, 1/s (bounds soft-wall approach rate)
const EXPOSURE = 1.4, SHARPEN = 0.25, BLOOM = 0.06;
const LUT_N = 1024, TS_N = 10;
const UF = 44, PF = 32;                      // floats in Frame / Post uniforms

// ---------- URL options (init only) ----------
const Q = new URLSearchParams(location.search);
const CAP = Q.has('cap');
const BENCH = Q.has('bench');
const ONLY = Q.has('only') ? (Q.get('only') | 0) : -1;
let FIX_W = 0, FIX_H = 0;
{
  const m = /^(\d+)x(\d+)$/.exec(Q.get('res') || '');
  if (m) { FIX_W = +m[1]; FIX_H = +m[2]; } else if (BENCH) { FIX_W = 2560; FIX_H = 1440; }
}

// ---------- per-frame state (typed arrays only) ----------
const S = new Float64Array(48);
const T_ANIM = 0, T_DT = 1, YAW = 2, PITCH = 3, TOUR_T = 4, LAST_TS = 5, B_T0 = 6, B_SECS = 7, EV_T = 8, EV_U = 9,
  MDX = 10, MDY = 11, OPEN0 = 12, OPEN1 = 13, SDF = 14, LDX = 15, LDY = 16, LDZ = 17, LDT = 18, TX = 19, TY = 20, TZ = 21, OA0 = 22, OA1 = 23, NOW = 24, RAMP0 = 25, RAMP1 = 26;
const cam = new Float64Array(3), prevCam = new Float64Array(3), vel = new Float64Array(3);
const basis = new Float64Array(9), prevBasis = new Float64Array(9);   // right, up, fwd
const tmp = new Float64Array(40);
const sc = new Int32Array(4);                 // scissor of the secondary draw
const keys = new Uint8Array(8);               // held keys by physical position (KeyboardEvent.code), see keySlot()
const K_W = 0, K_A = 1, K_S = 2, K_D = 3, K_Q = 4, K_E = 5, K_SL = 6, K_SR = 7;
const uA = new Float32Array(UF), uB = new Float32Array(UF), uP = new Float32Array(PF);
const HALTON = new Float32Array(32);
let dim = 0, frameNo = 0, touring = 1, resetHist = 1, par = 0, win = -1, dst = 0, drawB = 0;
let W = 0, H = 0, pendW = 0, pendH = 0;
let benchRec = 0, benchN = 0, benchCap = 0, benchEnd = 0, warming = 0;

// ---------- dimension data ----------
const outs = new Float64Array(NDIM * 3), cols = new Float32Array(NDIM * 3);
const bmin = new Float64Array(NDIM * 3), bmax = new Float64Array(NDIM * 3), ppos = new Float64Array(NDIM * 6);
const nPart = new Int32Array(NDIM), compiled = new Uint8Array(NDIM);
const ctrl = [], knots = [], nseg = new Int32Array(NDIM), segLen = new Float64Array(NDIM), kWarp = new Float64Array(NDIM);
const lut = new Float64Array(NDIM * (LUT_N + 1));
for (let d = 0; d < NDIM; d++) {
  const c = DIMS[d];
  for (let k = 0; k < 3; k++) {
    outs[d * 3 + k] = c.out[k]; cols[d * 3 + k] = c.color[k]; ppos[d * 6 + 3 + k] = c.out[k];
    bmin[d * 3 + k] = c.bounds.min[k]; bmax[d * 3 + k] = c.bounds.max[k];
  }
  nPart[d] = Math.max(0, Math.min(60000, c.particles | 0));
}
for (let i = 0; i < 16; i++) {
  HALTON[i * 2] = halton(i + 1, 2) - 0.5; HALTON[i * 2 + 1] = halton(i + 1, 3) - 0.5;
}
function halton(i, b) { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }

// ---------- tour: centripetal Catmull-Rom + arc-length LUT ----------
for (let d = 0; d < NDIM; d++) {
  const o = DIMS[d].out, pts = [[0, 0, -60], [0, 0, 0], [0, 0, 60]];
  for (const p of DIMS[d].path) pts.push(p);
  pts.push([o[0], o[1], o[2] - 60], [o[0], o[1], o[2]], [o[0], o[1], o[2] + 60]);
  const P = new Float64Array(pts.length * 3);
  pts.forEach((p, i) => { P[i * 3] = p[0]; P[i * 3 + 1] = p[1]; P[i * 3 + 2] = p[2]; });
  const ns = pts.length - 3, K = new Float64Array(ns * 4);
  for (let s = 0; s < ns; s++) {
    let t = 0; K[s * 4] = 0;
    for (let k = 1; k < 4; k++) {
      const a = (s + k - 1) * 3, b = (s + k) * 3;
      t += Math.max(Math.sqrt(Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2])), 1e-3);
      K[s * 4 + k] = t;
    }
  }
  ctrl.push(P); knots.push(K); nseg[d] = ns;
  let len = 0;
  S[EV_U] = 0; splinePoint(d, 0);
  for (let i = 0; i <= LUT_N; i++) {
    S[EV_U] = i / LUT_N * ns; splinePoint(d, 3);
    if (i > 0) len += Math.hypot(tmp[3] - tmp[0], tmp[4] - tmp[1], tmp[5] - tmp[2]);
    lut[d * (LUT_N + 1) + i] = len;
    tmp[0] = tmp[3]; tmp[1] = tmp[4]; tmp[2] = tmp[5];
  }
  segLen[d] = len;
  kWarp[d] = Math.min(2.5, V0 * SEG / len);
}
// point on the spline of dimension d at parameter S[EV_U] (0..nseg) -> tmp[oi..oi+2]
function splinePoint(d, oi) {
  const P = ctrl[d], K = knots[d], ns = nseg[d];
  const u = Math.max(S[EV_U], 0);
  let s = u | 0;
  if (s > ns - 1) s = ns - 1;
  const f = Math.min(Math.max(u - s, 0), 1);
  const t0 = K[s * 4], t1 = K[s * 4 + 1], t2 = K[s * 4 + 2], t3 = K[s * 4 + 3];
  const t = t1 + f * (t2 - t1);
  const b = s * 3;
  for (let c = 0; c < 3; c++) {
    const p0 = P[b + c], p1 = P[b + 3 + c], p2 = P[b + 6 + c], p3 = P[b + 9 + c];
    const a1 = ((t1 - t) * p0 + (t - t0) * p1) / (t1 - t0);
    const a2 = ((t2 - t) * p1 + (t - t1) * p2) / (t2 - t1);
    const a3 = ((t3 - t) * p2 + (t - t2) * p3) / (t3 - t2);
    const b1 = ((t2 - t) * a1 + (t - t0) * a2) / (t2 - t0);
    const b2 = ((t3 - t) * a2 + (t - t1) * a3) / (t3 - t1);
    tmp[oi + c] = ((t2 - t) * b1 + (t - t1) * b2) / (t2 - t1);
  }
}
// tour time S[EV_T] -> position in tmp[oi..], returns the dimension index
function tourEval(oi) {
  let tt = S[EV_T] % TOUR; if (tt < 0) tt += TOUR;
  let d = (tt / SEG) | 0; if (d > NDIM - 1) d = NDIM - 1;
  const tau = (tt - d * SEG) / SEG, k = kWarp[d];
  const a = (k * tau + (1 - k) * tau * tau * (3 - 2 * tau)) * segLen[d];
  const base = d * (LUT_N + 1);
  let lo = 0, hi = LUT_N;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (lut[base + m] <= a) lo = m; else hi = m; }
  const s0 = lut[base + lo], s1 = lut[base + hi];
  S[EV_U] = (lo + Math.min(Math.max((a - s0) / Math.max(s1 - s0, 1e-9), 0), 1)) * nseg[d] / LUT_N;
  splinePoint(d, oi);
  return d;
}
// camera pose from the tour clock S[TOUR_T]
function tourPose() {
  S[EV_T] = S[TOUR_T];
  const d = tourEval(0);
  S[EV_T] = S[TOUR_T] + LOOK;
  const d2 = tourEval(3);
  if (d2 !== d) { tmp[3] += outs[d * 3]; tmp[4] += outs[d * 3 + 1]; tmp[5] += outs[d * 3 + 2]; }   // unrolled look-at
  const fx = tmp[3] - tmp[0], fy = tmp[4] - tmp[1], fz = tmp[5] - tmp[2];
  const l = Math.sqrt(fx * fx + fy * fy + fz * fz) + 1e-9;
  S[YAW] = Math.atan2(fx, fz);
  S[PITCH] = Math.asin(Math.min(Math.max(fy / l, -1), 1));
  switchDim(d);
  cam[0] = tmp[0]; cam[1] = tmp[1]; cam[2] = tmp[2];
}
// change the current dimension keeping prevCam continuous for TAA when it is a ring neighbour
function switchDim(nd) {
  if (nd === dim) return;
  if (nd === (dim + 1) % NDIM) {
    prevCam[0] -= outs[dim * 3]; prevCam[1] -= outs[dim * 3 + 1]; prevCam[2] -= outs[dim * 3 + 2];
  } else if (nd === (dim + NDIM - 1) % NDIM) {
    prevCam[0] += outs[nd * 3]; prevCam[1] += outs[nd * 3 + 1]; prevCam[2] += outs[nd * 3 + 2];
  } else resetHist = 1;
  dim = nd;
  onDimChange();
}
function computeBasis() {
  const cy = Math.cos(S[YAW]), sy = Math.sin(S[YAW]), cp = Math.cos(S[PITCH]), sp = Math.sin(S[PITCH]);
  basis[0] = cy; basis[1] = 0; basis[2] = -sy;                         // right
  basis[6] = sy * cp; basis[7] = sp; basis[8] = cy * cp;               // fwd
  basis[3] = basis[7] * basis[2] - basis[8] * basis[1];                // up = fwd x right
  basis[4] = basis[8] * basis[0] - basis[6] * basis[2];
  basis[5] = basis[6] * basis[1] - basis[7] * basis[0];
}
// clean vesica SDF (mirrors riftSdf0 in portal.wgsl); input tmp[20], tmp[21] -> S[SDF]
function riftSdf0() {
  const x = Math.abs(tmp[20]), y = Math.abs(tmp[21]);
  if ((y - RIFT_HH) * RIFT_D > x * RIFT_HH) S[SDF] = Math.sqrt(x * x + (y - RIFT_HH) * (y - RIFT_HH));
  else S[SDF] = Math.sqrt((x + RIFT_D) * (x + RIFT_D) + y * y) - RIFT_R;
}

// ---------- free flight ----------
function freeUpdate() {
  const dt = S[T_DT];
  S[YAW] += S[MDX] * 0.0022; S[PITCH] -= S[MDY] * 0.0022; S[MDX] = 0; S[MDY] = 0;
  S[PITCH] = Math.min(Math.max(S[PITCH], -1.5), 1.5);
  computeBasis();
  const f = keys[K_W] - keys[K_S], r = keys[K_D] - keys[K_A], u = keys[K_E] - keys[K_Q];
  let dx = basis[6] * f + basis[0] * r, dy = basis[7] * f + basis[1] * r + u, dz = basis[8] * f + basis[2] * r;
  const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (l > 1) { dx /= l; dy /= l; dz /= l; }
  const sp = BASE_SPEED * ((keys[K_SL] | keys[K_SR]) ? BOOST : 1), a = 1 - Math.exp(-dt * 5);
  vel[0] += (dx * sp - vel[0]) * a; vel[1] += (dy * sp - vel[1]) * a; vel[2] += (dz * sp - vel[2]) * a;
  // soft wall at the dimension bounds: per axis, the velocity towards a face is limited so that this frame covers at
  // most the fraction (1 - e^(-WALL_K*dt)) of the remaining distance -> exponential approach, the face is never
  // crossed at any speed or dt. Outside the box (portal translation, tour hand-over) the same limits become a
  // minimum inward velocity: the camera glides back in exponentially. Velocity away from a face is never limited.
  const wdt = Math.max(dt, 1e-6), wf = (1 - Math.exp(-WALL_K * wdt)) / wdt;
  for (let c = 0; c < 3; c++) {
    const i = dim * 3 + c;
    vel[c] = Math.min(Math.max(vel[c], (bmin[i] - cam[c]) * wf), (bmax[i] - cam[c]) * wf);
  }
  // new position in tmp[16..18] (typed array, not loop-carried locals: keeps Maglev from boxing)
  tmp[16] = cam[0] + vel[0] * dt; tmp[17] = cam[1] + vel[1] * dt; tmp[18] = cam[2] + vel[2] * dt;
  // portal seams: crossing through the aperture continues in the neighbour dimension; the rim is solid
  for (let j = 0; j < 2; j++) {
    const pi = dim * 6 + j * 3, pz = ppos[pi + 2];
    const a0 = cam[2] - pz, a1 = tmp[18] - pz;
    if ((a0 < 0) === (a1 < 0)) continue;
    const s = a0 / (a0 - a1);
    tmp[20] = cam[0] + (tmp[16] - cam[0]) * s - ppos[pi]; tmp[21] = cam[1] + (tmp[17] - cam[1]) * s - ppos[pi + 1];
    riftSdf0();
    if (S[SDF] < CROSS_IN) {
      const nd = j ? (dim + 1) % NDIM : (dim + NDIM - 1) % NDIM;
      const o = j ? dim * 3 : nd * 3, sg = j ? -1 : 1;
      tmp[16] += sg * outs[o]; tmp[17] += sg * outs[o + 1]; tmp[18] += sg * outs[o + 2];
      switchDim(nd);                                       // also translates prevCam (TAA continuity)
      break;
    } else if (S[SDF] < CROSS_RIM) {
      tmp[18] = cam[2]; vel[2] *= -0.3;
    }
  }
  cam[0] = tmp[16]; cam[1] = tmp[17]; cam[2] = tmp[18];
}

// ---------- WebGPU ----------
let device = null, ctx = null, canvasFmt = 'bgra8unorm', hasTS = false, adapterInfo = null;
let ubufA, ubufB, ubufP, qset = null, tsResolve = null, tsRead = null, benchBuf = null, benchRead = null;
let sampler, layScene, layPart, layTaa, layDown, layUp, layFinal;
const scenePipe = [], partPipe = [];
let taaPipe, down0Pipe, downPipe, upPipe, finalPipe, bloomPD = null, fbScene = null, fbPart = null;
let bgSceneA, bgSceneB, bgPartA, bgPartB, finalBG;
const taaBG = [null, null], downBG = [], upBG = [];
let sceneTex, distTex, depthTex, postTex, bloomD, bloomU, histTex = [null, null], nMips = 0;
const bloomWG = new Int32Array(24);         // workgroup counts: down i -> [2i, 2i+1], up i -> [12+2i, 13+2i]
const submitArr = [null];
const errors = [];
let canvas, nameEl, hintEl, loadEl;

// preallocated pass descriptors (only .view of the final attachment changes per frame)
const black = { r: 0, g: 0, b: 0, a: 1 }, zero4 = { r: 0, g: 0, b: 0, a: 0 }, farD = { r: 6e4, g: 0, b: 0, a: 0 };
const tsw = (b, e) => (b < 0 && e < 0) ? undefined : Object.assign({ querySet: null },
  b >= 0 ? { beginningOfPassWriteIndex: b } : {}, e >= 0 ? { endOfPassWriteIndex: e } : {});
const scenePD = {
  colorAttachments: [
    { view: null, clearValue: black, loadOp: 'clear', storeOp: 'store' },
    { view: null, clearValue: farD, loadOp: 'clear', storeOp: 'store' }],
  depthStencilAttachment: { view: null, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  timestampWrites: tsw(0, 1),
};
const taaPD = [0, 1].map(() => ({
  colorAttachments: [
    { view: null, clearValue: zero4, loadOp: 'clear', storeOp: 'store' },
    { view: null, clearValue: zero4, loadOp: 'clear', storeOp: 'store' }],
  timestampWrites: tsw(2, 3),
}));
const partPD = { colorAttachments: [{ view: null, loadOp: 'load', storeOp: 'store' }], timestampWrites: tsw(4, 5) };
const finalCA = { view: null, clearValue: black, loadOp: 'clear', storeOp: 'store' };
const finalPD = { colorAttachments: [finalCA], timestampWrites: tsw(8, 9) };

function pushErr(file, line, msg) {
  errors.push({ file, line, msg });
  console.error((file || '?') + ':' + line + ': ' + msg);
}

async function init() {
  canvas = document.getElementById('c');
  nameEl = document.getElementById('name'); hintEl = document.getElementById('hint'); loadEl = document.getElementById('load');
  if (CAP) { nameEl.style.display = 'none'; hintEl.style.display = 'none'; }
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter.');
  adapterInfo = adapter.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description } : null;
  const feats = [];
  hasTS = adapter.features.has('timestamp-query');
  if (hasTS) feats.push('timestamp-query');
  device = await adapter.requestDevice({ requiredFeatures: feats });
  device.addEventListener('uncapturederror', (e) => pushErr('webgpu', 0, e.error.message));
  device.lost.then((i) => { if (i.reason !== 'destroyed') showMsg('GPU device lost: ' + i.message); });
  canvasFmt = navigator.gpu.getPreferredCanvasFormat();
  ctx = canvas.getContext('webgpu');
  ctx.configure({ device, format: canvasFmt, alphaMode: 'opaque' });

  const U = GPUBufferUsage;
  ubufA = device.createBuffer({ size: UF * 4, usage: U.UNIFORM | U.COPY_DST });
  ubufB = device.createBuffer({ size: UF * 4, usage: U.UNIFORM | U.COPY_DST });
  ubufP = device.createBuffer({ size: PF * 4, usage: U.UNIFORM | U.COPY_DST });
  if (hasTS) {
    qset = device.createQuerySet({ type: 'timestamp', count: TS_N });
    tsResolve = device.createBuffer({ size: 256, usage: U.QUERY_RESOLVE | U.COPY_SRC });
    tsRead = device.createBuffer({ size: 256, usage: U.MAP_READ | U.COPY_DST });
  }
  for (const d of [scenePD, partPD, finalPD, taaPD[0], taaPD[1]]) if (d.timestampWrites) {
    if (hasTS) d.timestampWrites.querySet = qset; else delete d.timestampWrites;
  }
  sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });

  const VS = GPUShaderStage.VERTEX, FS = GPUShaderStage.FRAGMENT;
  const ub = (b, v) => ({ binding: b, visibility: v, buffer: { type: 'uniform' } });
  const tx = (b, t) => ({ binding: b, visibility: FS, texture: { sampleType: t } });
  const sm = (b) => ({ binding: b, visibility: FS, sampler: { type: 'filtering' } });
  layScene = device.createBindGroupLayout({ entries: [ub(0, VS | FS)] });
  layPart = device.createBindGroupLayout({ entries: [ub(0, VS | FS), tx(1, 'unfilterable-float')] });
  layTaa = device.createBindGroupLayout({ entries: [ub(0, FS), tx(1, 'unfilterable-float'), tx(2, 'unfilterable-float'), tx(3, 'float'), sm(4)] });
  const CS = GPUShaderStage.COMPUTE;
  const st = { binding: 8, visibility: CS, storageTexture: { access: 'write-only', format: 'rgba16float' } };
  layDown = device.createBindGroupLayout({ entries: [
    { binding: 4, visibility: CS, sampler: { type: 'filtering' } }, { binding: 5, visibility: CS, texture: { sampleType: 'float' } }, st] });
  layUp = device.createBindGroupLayout({ entries: [
    { binding: 4, visibility: CS, sampler: { type: 'filtering' } }, { binding: 5, visibility: CS, texture: { sampleType: 'float' } }, st,
    { binding: 9, visibility: CS, texture: { sampleType: 'unfilterable-float' } }] });
  bloomPD = hasTS ? { timestampWrites: { querySet: qset, beginningOfPassWriteIndex: 6, endOfPassWriteIndex: 7 } } : {};
  layFinal = device.createBindGroupLayout({ entries: [ub(0, FS), sm(4), tx(6, 'unfilterable-float'), tx(7, 'float')] });
  bgSceneA = device.createBindGroup({ layout: layScene, entries: [{ binding: 0, resource: { buffer: ubufA } }] });
  bgSceneB = device.createBindGroup({ layout: layScene, entries: [{ binding: 0, resource: { buffer: ubufB } }] });

  await compileAll();
  if (FIX_W) { pendW = FIX_W; pendH = FIX_H; fitCanvas(); addEventListener('resize', fitCanvas); }
  else {
    const ro = new ResizeObserver((en) => {
      const e = en[0];
      if (e.devicePixelContentBoxSize) { pendW = e.devicePixelContentBoxSize[0].inlineSize; pendH = e.devicePixelContentBoxSize[0].blockSize; }
      else { pendW = Math.round(e.contentRect.width * devicePixelRatio); pendH = Math.round(e.contentRect.height * devicePixelRatio); }
    });
    try { ro.observe(canvas, { box: 'device-pixel-content-box' }); } catch (_) { ro.observe(canvas); }
    pendW = Math.max(1, Math.round(canvas.clientWidth * devicePixelRatio)); pendH = Math.max(1, Math.round(canvas.clientHeight * devicePixelRatio));
  }
  checkResize();
  warmJit();
  await warmup();
  loadEl.style.display = 'none';
  if (!CAP) installControls();
}

function fitCanvas() {
  const s = Math.min(innerWidth / FIX_W, innerHeight / FIX_H);
  const w = Math.floor(FIX_W * s), h = Math.floor(FIX_H * s);
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  canvas.style.left = ((innerWidth - w) >> 1) + 'px'; canvas.style.top = ((innerHeight - h) >> 1) + 'px';
}

// ---------- shaders ----------
async function makeModule(parts, label) {
  const code = parts.map((p) => p[1]).join('\n');
  const mod = device.createShaderModule({ code, label });
  const info = await mod.getCompilationInfo();
  let ok = true;
  for (const m of info.messages) {
    if (m.type !== 'error') continue;
    ok = false;
    let line = m.lineNum, file = label;
    for (const p of parts) {
      const n = p[1].split('\n').length;
      if (line <= n) { file = p[0]; break; }
      line -= n;
    }
    pushErr(file, DEV ? line : 0, m.message);
  }
  return ok ? mod : null;
}
function scenePipeDesc(mod, label) {
  return {
    label, layout: device.createPipelineLayout({ bindGroupLayouts: [layScene] }),
    vertex: { module: mod, entryPoint: 'vsMain' },
    fragment: {
      module: mod, entryPoint: 'fsMain', targets: [
        { format: 'rgba16float', blend: { color: { srcFactor: 'dst-alpha', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'zero', operation: 'add' } } },
        { format: 'r16float' }],
    },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
  };
}
function partPipeDesc(mod, label) {
  const pm = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
  return {
    label, layout: device.createPipelineLayout({ bindGroupLayouts: [layPart] }),
    vertex: { module: mod, entryPoint: 'vsPart' },
    fragment: { module: mod, entryPoint: 'fsPart', targets: [{ format: 'rgba16float', blend: { color: pm, alpha: pm } }] },
    primitive: { topology: 'triangle-strip' },
  };
}
function postPipeDesc(mod, fs, lay, targets) {
  return {
    label: fs, layout: device.createPipelineLayout({ bindGroupLayouts: [lay] }),
    vertex: { module: mod, entryPoint: 'vsFull' }, fragment: { module: mod, entryPoint: fs, targets },
    primitive: { topology: 'triangle-list' },
  };
}
async function compileAll() {
  const E = 'src/engine/';
  const head = [[E + 'prelude.wgsl', WGSL.prelude], [E + 'portal.wgsl', WGSL.portal]];
  const tail = [[E + 'dim.wgsl', WGSL.dim], [E + 'particles.wgsl', WGSL.particles]];
  let done = 0, total = 0;
  const tick = () => { done++; loadEl.textContent = 'compiling shaders ' + done + ' / ' + total; };
  const pipe = (desc) => { total++; return device.createRenderPipelineAsync(desc).then((p) => { tick(); return p; }); };
  const cpipe = (mod, ep, lay) => { total++; return device.createComputePipelineAsync({ label: ep, layout: device.createPipelineLayout({ bindGroupLayouts: [lay] }), compute: { module: mod, entryPoint: ep } }).then((p) => { tick(); return p; }); };
  const jobs = [];
  const dimJob = async (i) => {
    const file = DIMS[i].file || ('src/dims/' + DIMS[i].key + '.wgsl');
    const mod = await makeModule(head.concat([[file, WGSL.dims[i]]], tail), file);
    if (!mod) return;
    try {
      const r = await Promise.all([pipe(scenePipeDesc(mod, file + ' scene')), pipe(partPipeDesc(mod, file + ' particles'))]);
      scenePipe[i] = r[0]; partPipe[i] = r[1]; compiled[i] = 1;
    } catch (e) { pushErr(file, 0, 'pipeline: ' + e.message); }
  };
  for (let i = 0; i < NDIM; i++) if (ONLY < 0 || ONLY === i) jobs.push(dimJob(i));
  jobs.push((async () => {
    const mod = await makeModule(head.concat([[E + 'fallback.wgsl', WGSL.fallback]], tail), E + 'fallback.wgsl');
    if (!mod) throw new Error('engine fallback shader failed to compile (engine bug): ' + JSON.stringify(errors));
    const r = await Promise.all([pipe(scenePipeDesc(mod, 'fallback scene')), pipe(partPipeDesc(mod, 'fallback particles'))]);
    fbScene = r[0]; fbPart = r[1];
  })());
  jobs.push((async () => {
    const mod = await makeModule([[E + 'prelude.wgsl', WGSL.prelude], [E + 'post.wgsl', WGSL.post]], E + 'post.wgsl');
    if (!mod) throw new Error('post.wgsl failed to compile: ' + JSON.stringify(errors));
    const r = await Promise.all([
      pipe(postPipeDesc(mod, 'fsTaa', layTaa, [{ format: 'rgba16float' }, { format: 'rgba16float' }])),
      cpipe(mod, 'csDown0', layDown), cpipe(mod, 'csDown', layDown), cpipe(mod, 'csUp', layUp),
      pipe(postPipeDesc(mod, 'fsFinal', layFinal, [{ format: canvasFmt }])),
    ]);
    taaPipe = r[0]; down0Pipe = r[1]; downPipe = r[2]; upPipe = r[3]; finalPipe = r[4];
  })());
  await Promise.all(jobs);
  for (let i = 0; i < NDIM; i++) if (!compiled[i]) { scenePipe[i] = fbScene; partPipe[i] = fbPart; }
}

// ---------- render targets (resize only) ----------
function checkResize() {
  if (pendW === W && pendH === H) return;
  W = Math.max(1, pendW | 0); H = Math.max(1, pendH | 0);
  canvas.width = W; canvas.height = H;
  for (const t of [sceneTex, distTex, depthTex, postTex, bloomD, bloomU, histTex[0], histTex[1]]) if (t) t.destroy();
  const RA = GPUTextureUsage.RENDER_ATTACHMENT, TB = GPUTextureUsage.TEXTURE_BINDING;
  const tex = (format, usage, w, h, mips) => device.createTexture({ size: [w, h], format, usage, mipLevelCount: mips || 1 });
  sceneTex = tex('rgba16float', RA | TB, W, H);
  distTex = tex('r16float', RA | TB, W, H);
  depthTex = tex('depth24plus', RA, W, H);
  postTex = tex('rgba16float', RA | TB, W, H);
  histTex = [tex('rgba16float', RA | TB, W, H), tex('rgba16float', RA | TB, W, H)];
  const bw = Math.max(1, W >> 1), bh = Math.max(1, H >> 1);
  nMips = Math.min(6, 1 + Math.floor(Math.log2(Math.max(1, Math.min(bw, bh)))));
  const SB = GPUTextureUsage.STORAGE_BINDING;
  bloomD = tex('rgba16float', TB | SB, bw, bh, nMips);
  bloomU = tex('rgba16float', TB | SB, bw, bh, Math.max(1, nMips - 1));
  const sceneV = sceneTex.createView(), distV = distTex.createView(), postV = postTex.createView();
  const histV = [histTex[0].createView(), histTex[1].createView()];
  const mipV = [];
  const upV = [];
  for (let i = 0; i < nMips; i++) mipV.push(bloomD.createView({ baseMipLevel: i, mipLevelCount: 1 }));
  for (let i = 0; i < nMips - 1; i++) upV.push(bloomU.createView({ baseMipLevel: i, mipLevelCount: 1 }));
  scenePD.colorAttachments[0].view = sceneV; scenePD.colorAttachments[1].view = distV;
  scenePD.depthStencilAttachment.view = depthTex.createView();
  for (let p = 0; p < 2; p++) {
    taaPD[p].colorAttachments[0].view = histV[1 - p]; taaPD[p].colorAttachments[1].view = postV;
    taaBG[p] = device.createBindGroup({ layout: layTaa, entries: [
      { binding: 0, resource: { buffer: ubufP } }, { binding: 1, resource: sceneV }, { binding: 2, resource: distV },
      { binding: 3, resource: histV[p] }, { binding: 4, resource: sampler }] });
  }
  partPD.colorAttachments[0].view = postV;
  bgPartA = device.createBindGroup({ layout: layPart, entries: [{ binding: 0, resource: { buffer: ubufA } }, { binding: 1, resource: distV }] });
  bgPartB = device.createBindGroup({ layout: layPart, entries: [{ binding: 0, resource: { buffer: ubufB } }, { binding: 1, resource: distV }] });
  downBG.length = 0; upBG.length = 0;
  for (let i = 0; i < nMips; i++) {
    downBG.push(device.createBindGroup({ layout: layDown, entries: [{ binding: 4, resource: sampler }, { binding: 5, resource: i ? mipV[i - 1] : postV }, { binding: 8, resource: mipV[i] }] }));
    bloomWG[2 * i] = Math.ceil(Math.max(1, bw >> i) / 8); bloomWG[2 * i + 1] = Math.ceil(Math.max(1, bh >> i) / 8);
  }
  for (let i = 0; i < nMips - 1; i++) {
    upBG.push(device.createBindGroup({ layout: layUp, entries: [{ binding: 4, resource: sampler },
      { binding: 5, resource: i === nMips - 2 ? mipV[i + 1] : upV[i + 1] }, { binding: 8, resource: upV[i] }, { binding: 9, resource: mipV[i] }] }));
    bloomWG[12 + 2 * i] = bloomWG[2 * i]; bloomWG[13 + 2 * i] = bloomWG[2 * i + 1];
  }
  finalBG = device.createBindGroup({ layout: layFinal, entries: [
    { binding: 0, resource: { buffer: ubufP } }, { binding: 4, resource: sampler },
    { binding: 6, resource: postV }, { binding: 7, resource: nMips > 1 ? upV[0] : mipV[0] }] });
  resetHist = 1;
}

// ---------- uniforms ----------
// Frame uniform for dimension d seen with camera cam + (S[TX],S[TY],S[TZ]); o0/o1 = openness in S[OPEN0..1]
function fillFrame(u, d, mode, w) {
  u[0] = cam[0] + S[TX]; u[1] = cam[1] + S[TY]; u[2] = cam[2] + S[TZ]; u[3] = S[T_ANIM];
  u[4] = basis[0]; u[5] = basis[1]; u[6] = basis[2]; u[7] = TANF;
  u[8] = basis[3]; u[9] = basis[4]; u[10] = basis[5]; u[11] = W / H;
  u[12] = basis[6]; u[13] = basis[7]; u[14] = basis[8]; u[15] = 2 * TANF / H;
  u[16] = W; u[17] = H; u[18] = HALTON[(frameNo & 15) * 2]; u[19] = HALTON[(frameNo & 15) * 2 + 1];
  u[20] = frameNo & 4095; u[21] = S[T_DT]; u[22] = mode; u[23] = w;
  u[24] = 1; u[25] = d; u[26] = S[OPEN0]; u[27] = S[OPEN1];      // _p0/_p1 = rift veil/iris code (portal.wgsl riftOpen)
  const p = (d + NDIM - 1) % NDIM, n = (d + 1) % NDIM;
  u[28] = 0; u[29] = 0; u[30] = 0; u[31] = S[RAMP0];
  u[32] = outs[d * 3]; u[33] = outs[d * 3 + 1]; u[34] = outs[d * 3 + 2]; u[35] = S[RAMP1];
  u[36] = cols[p * 3]; u[37] = cols[p * 3 + 1]; u[38] = cols[p * 3 + 2]; u[39] = p + 1;    // seed = edge id + 1
  u[40] = cols[n * 3]; u[41] = cols[n * 3 + 1]; u[42] = cols[n * 3 + 2]; u[43] = d + 1;
}
function smooth01(e0, e1, i) {                       // smoothstep of tmp[i] written back to tmp[i]
  const t = Math.min(Math.max((tmp[i] - e0) / (e1 - e0), 0), 1); tmp[i] = t * t * (3 - 2 * t);
}

// ---------- one frame ----------
// prepare(): all per-frame math (openness, uniforms, scissor) — pure typed-array work, JIT-warmed at load
function prepare() {
  computeBasis();
  // portal openness: a pure, continuous function of the camera pose (no state).
  //   ramp_j  = 1 - smoothstep(50, 170, dist_j): the iris ramp; also F.portal[j].w (portalLight, author-visible), unchanged.
  //   floor_j = FLOOR * face_j * far_j: a rift you face from afar is already a translucent veil.
  //     face_j = smoothstep(0.1, 0.5, c_j) * smoothstep(0, 0.15, c_j - c_other), c = cos(angle between forward and rift)
  //     far_j  = smoothstep(170, 250, dist_other)
  //   open_j  = max(floor_j, FLOOR * min(1, ramp_j / FLOOR_RAMP) + (1 - FLOOR) * ramp_j)  -> F._p0/_p1 (rift shading)
  // At most one open_j > 0: the floors exclude each other (c_j > c_other); ramp_j > 0 needs dist_j < 170, hence
  // dist_other > 180 (|out| >= 350): ramp_other = 0 and floor_other = 0 (its far factor is 0). With continuity, any
  // IN/OUT hand-over passes through open = 0. (The lead's draft max(floor, FLOOR + (1-FLOOR)*ramp) jumped to FLOOR at
  // 170 m when not facing; FLOOR * min(1, ramp / FLOOR_RAMP) makes it continuous; iris code = ramp for ramp >= 0.05.)
  for (let j = 0; j < 2; j++) {
    const pi = dim * 6 + j * 3;
    const dx = ppos[pi] - cam[0], dy = ppos[pi + 1] - cam[1], dz = ppos[pi + 2] - cam[2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    tmp[10 + j] = d; tmp[24 + j] = d;
    tmp[26 + j] = (dx * basis[6] + dy * basis[7] + dz * basis[8]) / Math.max(d, 1e-3);
    smooth01(OPEN_NEAR, OPEN_FAR, 10 + j);                // tmp[10+j] = 1 - ramp_j
  }
  // behind_j = portal j is out of view behind the camera (c < -0.2) and past 90 m: it may hand the window over.
  //   the ramp feeding its open code (not F.portal[j].w) is cut by (1 - smoothstep(0, 0.5, behind_j)) and the other's far factor gets smoothstep(0.5, 1, behind_j),
  //   so the two never overlap (the hand-over still passes through open = 0). Within 60 m behind_j = 0 (crossings unchanged).
  for (let j = 0; j < 2; j++) {
    tmp[34 + j] = tmp[26 + j]; smooth01(-0.2, 0.2, 34 + j);
    tmp[36 + j] = tmp[24 + j]; smooth01(60, 90, 36 + j);
    tmp[34 + j] = (1 - tmp[34 + j]) * tmp[36 + j];
    tmp[36 + j] = tmp[34 + j]; smooth01(0, 0.5, 36 + j);
    tmp[38 + j] = tmp[34 + j]; smooth01(0.5, 1, 38 + j);
  }
  for (let j = 0; j < 2; j++) {
    tmp[28 + j] = tmp[26 + j]; smooth01(0.1, 0.5, 28 + j);
    tmp[30 + j] = tmp[26 + j] - tmp[27 - j]; smooth01(0, 0.15, 30 + j);
    tmp[32 + j] = tmp[25 - j]; smooth01(FAR_FADE0, FAR_FADE1, 32 + j);
    tmp[32 + j] = Math.max(tmp[32 + j], tmp[39 - j]);
  }
  for (let j = 0; j < 2; j++) {
    const nd = j ? (dim + 1) % NDIM : (dim + NDIM - 1) % NDIM;
    const ramp = (1 - tmp[10 + j]) * (1 - tmp[36 + j]), fl = RIFT_FLOOR * tmp[28 + j] * tmp[30 + j] * tmp[32 + j];
    const h = RIFT_FLOOR * Math.min(1, ramp / FLOOR_RAMP) + (1 - RIFT_FLOOR) * ramp;
    S[RAMP0 + j] = compiled[nd] * (1 - tmp[10 + j]);       // F.portal[j].w: the plain ramp, never cut by the hand-over
    S[OPEN0 + j] = compiled[nd] * Math.max(fl, h);
  }
  win = -1;
  // (ramps are not zeroed here: without the hand-over both are never > 0 at once; with it the behind one keeps its light)
  if (S[OPEN0] > 0 && S[OPEN0] >= S[OPEN1]) { win = 0; S[OPEN1] = 0; } else if (S[OPEN1] > 0) { win = 1; S[OPEN0] = 0; }
  S[OA0] = S[OPEN0]; S[OA1] = S[OPEN1];
  S[TX] = 0; S[TY] = 0; S[TZ] = 0;
  fillFrame(uA, dim, 0, win);
  drawB = 0;
  if (win >= 0) {
    // destination camera = cam translated into the neighbour's space; its window = the portal we look through
    const ow = S[OPEN0 + win], rw = S[RAMP0 + win];
    if (win === 1) { dst = (dim + 1) % NDIM; S[TX] = -outs[dim * 3]; S[TY] = -outs[dim * 3 + 1]; S[TZ] = -outs[dim * 3 + 2]; }
    else { dst = (dim + NDIM - 1) % NDIM; S[TX] = outs[dst * 3]; S[TY] = outs[dst * 3 + 1]; S[TZ] = outs[dst * 3 + 2]; }
    S[OPEN0] = ow * win; S[OPEN1] = ow * (1 - win); S[RAMP0] = rw * win; S[RAMP1] = rw * (1 - win);
    fillFrame(uB, dst, 1, 1 - win);
    // far-window lens (portal.wgsl riftLens): beyond LENS_D0 the destination is seen from a virtual eye on the line
    // window centre -> camera at Dv = D0 + K x + (1 - K) L (1 - e^(-x/L)), x = dist - D0 (C1 at D0, ~K x far out).
    // F.cam = eye, F.pxAngle *= dist / Dv. Within D0 (all crossing frames) uB is exactly the unlensed one.
    const dw = tmp[24 + win];
    if (dw > LENS_D0) {
      const x = dw - LENS_D0;
      const s = dw / (LENS_D0 + LENS_K * x + (1 - LENS_K) * LENS_L * (1 - Math.exp(-x / LENS_L)));
      if (s > 1 + 1e-5) {
        // eye angle off the window axis (z) = camera angle / s: from afar the window looks along its axis
        // (dim.wgsl sceneRay inverts this from F.cam and s to find the real camera)
        const cx = win ? 0 : outs[dst * 3], cy = win ? 0 : outs[dst * 3 + 1], cz = win ? 0 : outs[dst * 3 + 2];
        const ex = cam[0] + S[TX] - cx, ey = cam[1] + S[TY] - cy, ez = cam[2] + S[TZ] - cz;
        const rho = Math.sqrt(ex * ex + ey * ey), th = Math.atan2(rho, Math.abs(ez)) / s, dv = dw / s;
        const sr = rho > 1e-9 ? Math.sin(th) * dv / rho : 0;
        uB[0] = cx + ex * sr; uB[1] = cy + ey * sr; uB[2] = cz + (ez < 0 ? -1 : 1) * Math.cos(th) * dv;
        uB[15] = 2 * TANF / H * s;
      }
    }
    portalScissor();
    drawB = sc[2] > 0 && sc[3] > 0 ? 1 : 0;
  }
  // post uniform: current + previous basis, camera delta (continuous across crossings), jitter
  for (let k = 0; k < 3; k++) {
    uP[k] = basis[k]; uP[4 + k] = basis[3 + k]; uP[8 + k] = basis[6 + k];
    uP[12 + k] = prevBasis[k]; uP[16 + k] = prevBasis[3 + k]; uP[20 + k] = prevBasis[6 + k];
    uP[24 + k] = cam[k] - prevCam[k];
  }
  S[LDX] = cam[0] - prevCam[0]; S[LDY] = cam[1] - prevCam[1]; S[LDZ] = cam[2] - prevCam[2]; S[LDT] = S[T_DT];
  uP[3] = TANF; uP[7] = W / H; uP[11] = resetHist; uP[15] = frameNo & 4095; uP[19] = SHARPEN; uP[23] = BLOOM; uP[27] = EXPOSURE;
  uP[28] = W; uP[29] = H; uP[30] = HALTON[(frameNo & 15) * 2]; uP[31] = HALTON[(frameNo & 15) * 2 + 1];
}
// render(): prepare + encode/submit. Only integers and preallocated objects cross into WebGPU.
function render() {
  checkResize();
  prepare();
  const q = device.queue;
  q.writeBuffer(ubufA, 0, uA);
  if (win >= 0) q.writeBuffer(ubufB, 0, uB);
  q.writeBuffer(ubufP, 0, uP);
  const enc = device.createCommandEncoder();
  let pass = enc.beginRenderPass(scenePD);
  pass.setPipeline(scenePipe[dim]); pass.setBindGroup(0, bgSceneA); pass.draw(3);
  if (drawB) {
    pass.setScissorRect(sc[0], sc[1], sc[2], sc[3]);
    pass.setPipeline(scenePipe[dst]); pass.setBindGroup(0, bgSceneB); pass.draw(3);
  }
  pass.end();
  pass = enc.beginRenderPass(taaPD[par]);
  pass.setPipeline(taaPipe); pass.setBindGroup(0, taaBG[par]); pass.draw(3);
  pass.end();
  pass = enc.beginRenderPass(partPD);
  if (compiled[dim] && nPart[dim] > 0) { pass.setPipeline(partPipe[dim]); pass.setBindGroup(0, bgPartA); pass.draw(4, nPart[dim]); }
  if (drawB && compiled[dst] && nPart[dst] > 0) { pass.setPipeline(partPipe[dst]); pass.setBindGroup(0, bgPartB); pass.draw(4, nPart[dst]); }
  pass.end();
  const cp = enc.beginComputePass(bloomPD);
  for (let i = 0; i < nMips; i++) {
    cp.setPipeline(i === 0 ? down0Pipe : downPipe); cp.setBindGroup(0, downBG[i]); cp.dispatchWorkgroups(bloomWG[2 * i], bloomWG[2 * i + 1]);
  }
  for (let i = nMips - 2; i >= 0; i--) {
    cp.setPipeline(upPipe); cp.setBindGroup(0, upBG[i]); cp.dispatchWorkgroups(bloomWG[12 + 2 * i], bloomWG[13 + 2 * i]);
  }
  cp.end();
  finalCA.view = ctx.getCurrentTexture().createView();
  pass = enc.beginRenderPass(finalPD);
  pass.setPipeline(finalPipe); pass.setBindGroup(0, finalBG); pass.draw(3);
  pass.end();
  finalCA.view = null;
  if (benchRec && hasTS && benchN < benchCap) enc.resolveQuerySet(qset, 0, TS_N, benchBuf, benchN * 256);
  submitArr[0] = enc.finish();
  q.submit(submitArr);
  submitArr[0] = null;
  endFrame();
}
function endFrame() {
  prevCam[0] = cam[0]; prevCam[1] = cam[1]; prevCam[2] = cam[2];
  for (let k = 0; k < 9; k++) prevBasis[k] = basis[k];
  frameNo++; par ^= 1; resetHist = 0;
}
// screen bounds of the window portal (A's camera); full screen when any corner is near/behind the camera
function portalScissor() {
  const pi = dim * 6 + win * 3, ax = W / H;
  let full = 0;
  tmp[12] = 1e9; tmp[13] = 1e9; tmp[14] = -1e9; tmp[15] = -1e9;
  for (let c = 0; c < 4; c++) {
    const vx = ppos[pi] + ((c & 1) * 20 - 10) - cam[0], vy = ppos[pi + 1] + ((c & 2) * 18 - 18) - cam[1], vz = ppos[pi + 2] - cam[2];
    const z = vx * basis[6] + vy * basis[7] + vz * basis[8];
    if (z < 0.5) { full = 1; break; }
    const sx = (0.5 + 0.5 * (vx * basis[0] + vy * basis[1] + vz * basis[2]) / (z * TANF * ax)) * W;
    const sy = (0.5 - 0.5 * (vx * basis[3] + vy * basis[4] + vz * basis[5]) / (z * TANF)) * H;
    tmp[12] = Math.min(tmp[12], sx); tmp[14] = Math.max(tmp[14], sx);
    tmp[13] = Math.min(tmp[13], sy); tmp[15] = Math.max(tmp[15], sy);
  }
  if (full) { sc[0] = 0; sc[1] = 0; sc[2] = W; sc[3] = H; return; }
  const x0 = Math.min(Math.max(tmp[12] - 2, 0), W) | 0, y0 = Math.min(Math.max(tmp[13] - 2, 0), H) | 0;
  const x1 = Math.min(Math.max(tmp[14] + 3, 0), W) | 0, y1 = Math.min(Math.max(tmp[15] + 3, 0), H) | 0;
  sc[0] = x0; sc[1] = y0; sc[2] = x1 - x0; sc[3] = y1 - y0;
}

// ---------- main loop ----------
function tick(ts) {
  S[NOW] = ts;
  advance();
  render();                                   // resolves this frame's timestamps at slot benchN
  if (benchRec) {
    benchN++;
    if (benchEnd) benchStop();
  }
  requestAnimationFrame(tick);
}
// advance(): clocks + camera for the rAF timestamp in S[NOW] (pure typed-array math, JIT-warmed at load)
function advance() {
  const ts = S[NOW];
  const dt = Math.min(Math.max((ts - S[LAST_TS]) * 0.001, 0), 0.1);
  if (benchRec) {
    if (S[B_T0] < 0) S[B_T0] = ts;
    S[TOUR_T] = (ts - S[B_T0]) * 0.001; S[T_ANIM] = S[TOUR_T];
    if (benchN < benchCap) { rafMs[benchN] = ts - S[LAST_TS]; tourS[benchN] = S[TOUR_T]; }
    benchEnd = (benchN + 1 >= benchCap || ts - S[B_T0] >= S[B_SECS] * 1000) ? 1 : 0;
  } else {
    S[T_ANIM] += dt;
    if (touring) S[TOUR_T] += dt;
  }
  S[LAST_TS] = ts;
  S[T_DT] = dt;
  if (touring) tourPose(); else freeUpdate();
}

// ---------- JIT warm-up: run the frame math until V8 optimises it (no per-frame boxing afterwards) ----------
function warmJit() {
  const sv = { S: S.slice(), cam: cam.slice(), prevCam: prevCam.slice(), vel: vel.slice(), basis: basis.slice(), prevBasis: prevBasis.slice(),
    dim, frameNo, touring, resetHist, par, benchRec, benchN, benchCap, rafMs, tourS };
  warming = 1;
  rafMs = new Float32Array(2); tourS = new Float32Array(2); benchCap = 2;
  for (let it = 0; it < 3000; it++) {
    // tour sweep through all six dimensions and every portal (incl. bench clock path)
    benchRec = it & 1; benchN = 0; S[B_T0] = benchRec ? 0 : -1; S[B_SECS] = 1e9;
    touring = 1; S[NOW] = it * 21.1; S[LAST_TS] = S[NOW] - 16.7;
    advance(); prepare(); endFrame();
    // free flight: crossing, rim bounce, passing beside, bounds clamp
    touring = 0; benchRec = 0;
    const d = it % NDIM, k = (it >> 3) % 4;
    dim = d; S[MDX] = (it % 7) - 3; S[MDY] = (it % 5) - 2;
    keys[K_W] = 1; keys[K_SL] = it & 2 ? 1 : 0; keys[K_A] = it & 4 ? 1 : 0;
    const j = it & 8 ? 1 : 0;
    cam[0] = (j ? outs[d * 3] : 0) + (k === 0 ? 0 : k === 1 ? 8.8 : k === 2 ? 30 : 900);
    cam[1] = j ? outs[d * 3 + 1] : 0; cam[2] = (j ? outs[d * 3 + 2] : 0) - 0.5;
    vel[0] = 0; vel[1] = 0; vel[2] = 60; S[YAW] = 0; S[PITCH] = 0;
    S[NOW] += 16.7;
    advance(); prepare(); endFrame();
  }
  keys.fill(0);
  S.set(sv.S); cam.set(sv.cam); prevCam.set(sv.prevCam); vel.set(sv.vel); basis.set(sv.basis); prevBasis.set(sv.prevBasis);
  dim = sv.dim; frameNo = sv.frameNo; touring = sv.touring; resetHist = sv.resetHist; par = sv.par;
  benchRec = sv.benchRec; benchN = sv.benchN; benchCap = sv.benchCap; rafMs = sv.rafMs; tourS = sv.tourS;
  warming = 0;
}

// ---------- events (allocation allowed: not the frame loop) ----------
function onDimChange() {
  if (nameEl && !CAP && !warming) nameEl.textContent = DIMS[dim].name;
}
function updateHint() {
  hintEl.textContent = touring
    ? 'tour  -  click to fly'
    : 'WASD move  -  mouse look  -  Q/E down/up  -  Shift boost  -  T tour  -  Esc release';
}
function installControls() {
  canvas.addEventListener('click', () => { if (!benchRec) canvas.requestPointerLock(); });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas && touring) {
      touring = 0;
      const dt = Math.max(S[LDT], 1e-3);
      vel[0] = S[LDX] / dt; vel[1] = S[LDY] / dt; vel[2] = S[LDZ] / dt;
      updateHint();
    }
  });
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas) { S[MDX] += e.movementX; S[MDY] += e.movementY; }
  });
  // physical key positions (e.code): WASD/QE work on any keyboard layout (AZERTY, Dvorak, Cyrillic ...)
  addEventListener('keydown', (e) => {
    const k = keySlot(e.code);
    if (k >= 0) keys[k] = 1;
    if (e.code === 'KeyT' && !touring) { touring = 1; resetHist = 1; updateHint(); }
    if ((k >= 0 || e.code === 'KeyT') && document.pointerLockElement === canvas) e.preventDefault();
  });
  addEventListener('keyup', (e) => {
    const k = keySlot(e.code);
    if (k >= 0) keys[k] = 0;
    if ((k >= 0 || e.code === 'KeyT') && document.pointerLockElement === canvas) e.preventDefault();
  });
  addEventListener('blur', () => keys.fill(0));
  onDimChange(); updateHint();
}
function keySlot(code) {
  switch (code) {
    case 'KeyW': return K_W; case 'KeyA': return K_A; case 'KeyS': return K_S; case 'KeyD': return K_D;
    case 'KeyQ': return K_Q; case 'KeyE': return K_E; case 'ShiftLeft': return K_SL; case 'ShiftRight': return K_SR;
  }
  return -1;
}
function showMsg(t) { loadEl.style.display = 'block'; loadEl.textContent = t; }

// ---------- warm-up: draw every pipeline once so nothing compiles later ----------
async function warmup() {
  const sv = dim;
  for (let d = 0; d < NDIM; d++) {
    // stand 40 m in front of the OUT portal: both scene pipelines, both particle pipelines, full post chain
    dim = d; touring = 0;
    cam[0] = outs[d * 3]; cam[1] = outs[d * 3 + 1] + 2; cam[2] = outs[d * 3 + 2] - 40;
    S[YAW] = 0; S[PITCH] = 0; S[T_DT] = 1 / 60;
    render();
  }
  await device.queue.onSubmittedWorkDone();
  dim = sv; touring = 1; S[TOUR_T] = 0; tourPose(); prevCam.set(cam); resetHist = 1;
}

// ---------- GPU timing ----------
let tsChain = Promise.resolve();
function tsToMs(a, o) {
  const t = (i) => Number(a[o + i] - a[o]) / 1e6;
  return { scene: t(1) - t(0), taa: t(3) - t(2), particles: t(5) - t(4), bloom: t(7) - t(6), final: t(9) - t(8), total: t(9) };
}
function gpuTimes() {
  if (!hasTS) return Promise.resolve(null);
  tsChain = tsChain.then(async () => {
    const enc = device.createCommandEncoder();
    enc.resolveQuerySet(qset, 0, TS_N, tsResolve, 0);
    enc.copyBufferToBuffer(tsResolve, 0, tsRead, 0, TS_N * 8);
    device.queue.submit([enc.finish()]);
    await tsRead.mapAsync(GPUMapMode.READ);
    const a = new BigUint64Array(tsRead.getMappedRange().slice(0, TS_N * 8));
    tsRead.unmap();
    return tsToMs(a, 0);
  });
  return tsChain;
}

// ---------- bench ----------
let rafMs = null, tourS = null, benchResolve = null;
function benchStart(secs) {
  if (benchRec) return Promise.reject(new Error('bench already running'));
  if (!hasTS) pushErr('bench', 0, 'timestamp-query unavailable: GPU times will be missing');
  benchCap = Math.ceil(secs * 400) + 16;
  rafMs = new Float32Array(benchCap); tourS = new Float32Array(benchCap);
  if (hasTS) {
    if (benchBuf) { benchBuf.destroy(); benchRead.destroy(); }
    benchBuf = device.createBuffer({ size: benchCap * 256, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    benchRead = device.createBuffer({ size: benchCap * 256, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  }
  S[B_SECS] = secs; S[B_T0] = -1; benchN = 0;
  touring = 1; resetHist = 1;
  if (document.pointerLockElement) document.exitPointerLock();
  const p = new Promise((r) => { benchResolve = r; });
  benchRec = 1;
  if (CAP && !loopOn) { loopOn = 1; S[LAST_TS] = performance.now(); requestAnimationFrame(tick); }
  return p;
}
function stats(arr, n) {
  const s = Array.from(arr.subarray(0, n)).sort((a, b) => a - b);
  let sum = 0; for (const v of s) sum += v;
  const r = (x) => Math.round(x * 1000) / 1000;
  return { avg: r(sum / Math.max(1, n)), p99: r(s[Math.min(n - 1, Math.floor(n * 0.99))] || 0), max: r(s[n - 1] || 0) };
}
async function benchStop() {
  benchRec = 0;
  const n = Math.min(benchN, benchCap);
  await device.queue.onSubmittedWorkDone();
  const gpu = new Float32Array(n), pass = { scene: 0, taa: 0, particles: 0, bloom: 0, final: 0 };
  const per = { scene: new Float32Array(n), taa: new Float32Array(n), particles: new Float32Array(n), bloom: new Float32Array(n), final: new Float32Array(n) };
  if (hasTS) {
    const enc = device.createCommandEncoder();
    enc.copyBufferToBuffer(benchBuf, 0, benchRead, 0, n * 256);
    device.queue.submit([enc.finish()]);
    await benchRead.mapAsync(GPUMapMode.READ, 0, n * 256);
    const a = new BigUint64Array(benchRead.getMappedRange(0, n * 256).slice(0));
    benchRead.unmap();
    for (let i = 0; i < n; i++) {
      const m = tsToMs(a, i * 32);
      gpu[i] = m.total;
      for (const k in pass) { pass[k] += m[k]; per[k][i] = m[k]; }
    }
    for (const k in pass) pass[k] = Math.round(pass[k] / Math.max(1, n) * 1000) / 1000;
  }
  const report = {
    frames: n, seconds: S[B_SECS], resolution: W + 'x' + H, adapter: adapterInfo, timestamps: hasTS,
    gpuMs: stats(gpu, n), rafMs: stats(rafMs, n), passAvgMs: pass,
    over16_7ms: Array.from(gpu.subarray(0, n)).filter((v) => v > 16.7).length,
  };
  // raw, one entry per frame: tourS = global tour time of the frame (dimension = floor((tourS % 60) / 10), crossings at
  // multiples of 10 s); per-pass arrays are 0 when timestamps are unavailable
  const arr = (a) => Array.from(a.subarray(0, n));
  window.__bench = Object.assign({}, report, { raw: {
    tourS: arr(tourS), gpuMs: arr(gpu), rafMs: arr(rafMs),
    sceneMs: arr(per.scene), taaMs: arr(per.taa), particlesMs: arr(per.particles), bloomMs: arr(per.bloom), finalMs: arr(per.final),
  } });
  showBench(report);
  if (benchResolve) { benchResolve(window.__bench); benchResolve = null; }
}
// frame log as CSV, one row per benched frame (built only on demand, never during the run)
function benchCsv(B) {
  const R = B.raw, n = R.gpuMs.length, f = (v) => (+v).toFixed(3);
  const rows = ['frame,tour_s,dimension,raf_ms,gpu_ms,scene_ms,taa_ms,particles_ms,bloom_ms,final_ms'];
  for (let i = 0; i < n; i++) {
    const t = R.tourS[i], d = Math.min(NDIM - 1, Math.max(0, Math.floor((((t % TOUR) + TOUR) % TOUR) / SEG)));
    rows.push(i + ',' + f(t) + ',' + DIMS[d].key + ',' + f(R.rafMs[i]) + ',' + f(R.gpuMs[i]) + ',' + f(R.sceneMs[i]) + ',' +
      f(R.taaMs[i]) + ',' + f(R.particlesMs[i]) + ',' + f(R.bloomMs[i]) + ',' + f(R.finalMs[i]));
  }
  return rows.join('\n') + '\n';
}
function benchGate(r) {
  if (!r.timestamps) return 'GATE: n/a (no timestamp-query)';
  return 'GATE avg <= 11 ms: ' + (r.gpuMs.avg <= 11 ? 'PASS' : 'FAIL') + '   max <= 16.7 ms: ' + (r.gpuMs.max <= 16.7 ? 'PASS' : 'FAIL');
}
function saveFile(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function showBench(r) {
  let el = document.getElementById('bench');
  if (!el) { el = document.createElement('div'); el.id = 'bench'; document.body.appendChild(el); }
  el.innerHTML = '';
  el.style.background = '#0b0e16'; el.style.color = '#e6ebf5';     // opaque: readable over any dimension
  const ai = r.adapter || {};
  const pre = document.createElement('pre');
  pre.textContent = 'BENCH ' + r.frames + ' frames  ' + r.resolution + '\n' +
    'adapter  ' + ([ai.description, ai.vendor, ai.architecture].filter((s) => s).join(' / ') || 'unknown') + '\n' +
    benchGate(r) + '\n' +
    'GPU ms   avg ' + r.gpuMs.avg + '  p99 ' + r.gpuMs.p99 + '  max ' + r.gpuMs.max + '  (>16.7: ' + r.over16_7ms + ')\n' +
    'rAF ms   avg ' + r.rafMs.avg + '  p99 ' + r.rafMs.p99 + '  max ' + r.rafMs.max + '\n' +
    'passes   ' + Object.entries(r.passAvgMs).map((e) => e[0] + ' ' + e[1]).join('  ');
  const ta = document.createElement('textarea');
  ta.readOnly = true; ta.value = JSON.stringify(r, null, 1);
  const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; b.style.marginRight = '8px'; return b; };
  el.append(pre, ta,
    btn('save frame log (CSV)', () => saveFile('dimensions-bench.csv', 'text/csv', benchCsv(window.__bench))),
    btn('save report (JSON)', () => saveFile('dimensions-bench.json', 'application/json', JSON.stringify(window.__bench))),
    btn('close', () => el.remove()));
}

// ---------- automation API ----------
let loopOn = 0;
const deg = Math.PI / 180;
window.DG = {
  ready: null,
  errors,
  dims: DIMS,
  setPose(p) {
    touring = 0;
    if (p.dim !== undefined) { const d = typeof p.dim === 'string' ? DIMS.findIndex((x) => x.key === p.dim || x.name === p.dim) : p.dim | 0; if (d !== dim) { dim = d; resetHist = 1; onDimChange(); } }
    if (p.pos) { cam[0] = p.pos[0]; cam[1] = p.pos[1]; cam[2] = p.pos[2]; }
    if (p.yaw !== undefined) S[YAW] = p.yaw * deg;
    if (p.pitch !== undefined) S[PITCH] = p.pitch * deg;
    vel.fill(0);
  },
  still(i) {
    const s = DIMS[i].still;
    this.setPose({ dim: i, pos: s.pos, yaw: s.yaw, pitch: s.pitch });
    resetHist = 1;
    return s.time || 0;
  },
  fly(t) { touring = 1; S[TOUR_T] = t; tourPose(); return { dim, pos: Array.from(cam), yaw: S[YAW] / deg, pitch: S[PITCH] / deg }; },
  frame(time, dt) { S[T_ANIM] = time; S[T_DT] = dt === undefined ? 1 / 60 : dt; render(); },
  flush() { return device.queue.onSubmittedWorkDone(); },
  resetHistory() { resetHist = 1; },
  gpuTimes,
  bench(secs) { return benchStart(secs || 60); },
  frames() { return frameNo; },
  pose() { return { dim, pos: Array.from(cam), yaw: S[YAW] / deg, pitch: S[PITCH] / deg, open: [S[OA0], S[OA1]], win }; },
};
window.DG.ready = init().then(() => {
  if (!CAP) {
    loopOn = 1; S[LAST_TS] = performance.now();
    requestAnimationFrame(tick);
    if (BENCH) {
      const s = parseFloat(Q.get('bench')) || 60;
      setTimeout(() => benchStart(s), 500);
    }
  }
  return true;
}).catch((e) => { pushErr('init', 0, e.message); showMsg(e.message); throw e; });
