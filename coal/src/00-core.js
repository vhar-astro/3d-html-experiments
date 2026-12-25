// ===================================================================
// Units, mine dimensions, small maths helpers
// World frame: metres, y up, shaft centre at x=0 z=0, yard level y=0.
// +x runs from the headgear to the winding engine house, +z faces the
// viewer of the reference photo.
// ===================================================================
const YD = 0.9144, FT = 0.3048, IN = 0.0254;

const SHAFT_R = 2.44;                                   // 16 ft diameter shaft
const LEVEL_Y = [0, -100 * YD, -200 * YD, -300 * YD];   // bank, 100 yd, 200 yd, 300 yd
const SUMP_Y = LEVEL_Y[3] - 9.5;                        // shaft bottom
const CAGE_Z = 0.82;                                    // the two cages hang at z = +/- this

const FACE_LEN = 200 * YD;                              // two hundred yards      = 182.88 m
const FACE_H = 3 * FT + 6 * IN;                         // three feet, six inches = 1.0668 m
const FACE_X = 104;                                     // coal wall (face advances toward +x)
const GATE_W = 2.15;                                    // gate road half width
const FACE_Z0 = -GATE_W;                                // main-gate end of the face
const FACE_Z1 = FACE_Z0 - FACE_LEN;                     // tail-gate end
const FACE_Y = LEVEL_Y[3] + 0.45;                       // floor of the seam
const TAIL_Z = FACE_Z1 - GATE_W;                        // tail gate centre line

const PI = Math.PI, TAU = PI * 2;
const { sin, cos, tan, atan2, abs, min, max, sqrt, floor, ceil, round, hypot, sign, exp, pow } = Math;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const mix = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => mix(b, a, exp(-k * dt));

// deterministic random numbers, so every load builds the same mine
function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.pick = (arr) => arr[floor(f() * arr.length)];
  return f;
}

// 3D value noise in [-1, 1]
const _perm = (() => { const r = rng(77), p = new Uint8Array(512), v = new Float32Array(256); const a = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = floor(r() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; } for (let i = 0; i < 512; i++) p[i] = a[i & 255]; for (let i = 0; i < 256; i++) v[i] = r() * 2 - 1; return { p, v }; })();
function noise3(x, y, z) {
  const { p, v } = _perm;
  const xi = floor(x), yi = floor(y), zi = floor(z);
  let u = x - xi, w = y - yi, t = z - zi;
  u = u * u * (3 - 2 * u); w = w * w * (3 - 2 * w); t = t * t * (3 - 2 * t);
  const X = xi & 255, Y = yi & 255, Z = zi & 255;
  const A = p[X] + Y, B = p[X + 1 & 255] + Y;
  const AA = p[A & 255] + Z, AB = p[A + 1 & 255] + Z, BA = p[B & 255] + Z, BB = p[B + 1 & 255] + Z;
  const a = v[p[AA & 255]], b = v[p[BA & 255]], c = v[p[AB & 255]], d = v[p[BB & 255]];
  const e = v[p[AA + 1 & 255]], f = v[p[BA + 1 & 255]], g = v[p[AB + 1 & 255]], h = v[p[BB + 1 & 255]];
  const l1 = a + (b - a) * u, l2 = c + (d - c) * u, l3 = e + (f - e) * u, l4 = g + (h - g) * u;
  const m1 = l1 + (l2 - l1) * w, m2 = l3 + (l4 - l3) * w;
  return m1 + (m2 - m1) * t;
}
const fbm3 = (x, y, z, o = 3) => { let a = 0.5, s = 0, n = 0; for (let i = 0; i < o; i++) { s += a * noise3(x, y, z); n += a; a *= 0.5; x = x * 2.03 + 11.3; y = y * 2.03 + 5.1; z = z * 2.03 + 7.7; } return s / n; };

// tiny vec3 helpers on arrays (used while building only)
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  mix: (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)],
};

// ---- surface layers of the texture array: name -> [index, tile size in metres]
const LAYER = {
  brick: [0, 1.8], stone: [1, 2.0], paint: [2, 2.0], rust: [3, 1.0], timber: [4, 1.2], roof: [5, 2.0],
  dirt: [6, 3.0], turf: [7, 4.0], shale: [8, 4.0], coal: [9, 2.0], floor: [10, 3.0], slab: [11, 4.0],
  belt: [12, 1.0], lumps: [13, 1.5], tile: [14, 1.2], checker: [15, 0.6],
};
const LAYER_COUNT = 16;

// ===================================================================
// Mesher: collects triangles with position, normal, uv, tint, layer and
// surface state, then bakes them into one BufferGeometry.
// aux = [sky visibility / ambient occlusion, dirt or rust, lime wash, emissive]
// ===================================================================
class Mesher {
  constructor() {
    this.pos = []; this.nrm = []; this.uv = []; this.col = []; this.aux = []; this.idx = [];
    this.M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]; this.stack = []; this.world = true;
    this.set({ layer: 'stone', tint: [1, 1, 1], sky: 1, dirt: 0, lime: 0, glow: 0 });
  }
  get count() { return this.pos.length / 3; }
  set(o) {
    if (o.layer !== undefined) { this.L = LAYER[o.layer][0]; this.S = 1 / LAYER[o.layer][1]; }
    if (o.tint) this.T = o.tint;
    if (o.sky !== undefined) this.sky = o.sky;
    if (o.dirt !== undefined) this.dirt = o.dirt;
    if (o.lime !== undefined) this.lime = o.lime;
    if (o.glow !== undefined) this.glow = o.glow;
    return this;
  }
  // ---- transform stack (3x4, row major)
  push() { this.stack.push(this.M.slice()); return this; }
  pop() { this.M = this.stack.pop(); return this; }
  mulM(b) {
    const a = this.M, r = new Array(12);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) r[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j === 3 ? a[i * 4 + 3] : 0);
    this.M = r; return this;
  }
  move(x, y, z) { return this.mulM([1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]); }
  scale(x, y = x, z = x) { return this.mulM([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0]); }
  rotX(a) { const c = cos(a), s = sin(a); return this.mulM([1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]); }
  rotY(a) { const c = cos(a), s = sin(a); return this.mulM([c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]); }
  rotZ(a) { const c = cos(a), s = sin(a); return this.mulM([c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]); }
  basis(o, x, y, z) { return this.mulM([x[0], y[0], z[0], o[0], x[1], y[1], z[1], o[1], x[2], y[2], z[2], o[2]]); }
  // ---- raw output
  vert(x, y, z, nx, ny, nz, u, v) {
    const m = this.M;
    this.pos.push(m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]);
    let a = m[0] * nx + m[1] * ny + m[2] * nz, b = m[4] * nx + m[5] * ny + m[6] * nz, c = m[8] * nx + m[9] * ny + m[10] * nz;
    const l = hypot(a, b, c) || 1; this.nrm.push(a / l, b / l, c / l);
    this.uv.push(u * this.S, v * this.S);
    this.col.push(this.T[0], this.T[1], this.T[2], this.L);
    this.aux.push(this.sky, this.dirt, this.lime, this.glow);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  // quad a,b,c,d counter-clockwise seen from outside, uv in metres
  quad(a, b, c, d, uvs) {
    const n = V.norm(V.cross(V.sub(b, a), V.sub(d, a)));
    if (!uvs) { const w = V.len(V.sub(b, a)), h = V.len(V.sub(d, a)); uvs = [0, 0, w, 0, w, h, 0, h]; }
    const i = this.vert(...a, ...n, uvs[0], uvs[1]); this.vert(...b, ...n, uvs[2], uvs[3]); this.vert(...c, ...n, uvs[4], uvs[5]); this.vert(...d, ...n, uvs[6], uvs[7]);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3); return this;
  }
  // planar uv by face axis so brick courses line up between neighbouring pieces
  face(ax, s, c, a0, a1, b0, b1) {
    let p, uv;
    if (ax === 0) { p = s > 0 ? [[c, b0, a1], [c, b0, a0], [c, b1, a0], [c, b1, a1]] : [[c, b0, a0], [c, b0, a1], [c, b1, a1], [c, b1, a0]]; uv = p.map(q => [s > 0 ? -q[2] : q[2], q[1]]); }
    else if (ax === 1) { p = s > 0 ? [[a0, c, b1], [a1, c, b1], [a1, c, b0], [a0, c, b0]] : [[a0, c, b0], [a1, c, b0], [a1, c, b1], [a0, c, b1]]; uv = p.map(q => [q[0], q[2]]); }
    else { p = s > 0 ? [[a0, b0, c], [a1, b0, c], [a1, b1, c], [a0, b1, c]] : [[a1, b0, c], [a0, b0, c], [a0, b1, c], [a1, b1, c]]; uv = p.map(q => [s > 0 ? q[0] : -q[0], q[1]]); }
    const n = [0, 0, 0]; n[ax] = s;
    const i = this.pos.length / 3;
    for (let k = 0; k < 4; k++) this.vert(...p[k], ...n, uv[k][0], uv[k][1]);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  // axis aligned box in the current frame; skip = string of faces to omit: 'x X y Y z Z' (capital = positive side)
  box(x0, y0, z0, x1, y1, z1, skip = '') {
    if (!skip.includes('x')) this.face(0, -1, x0, z0, z1, y0, y1);
    if (!skip.includes('X')) this.face(0, 1, x1, z0, z1, y0, y1);
    if (!skip.includes('y')) this.face(1, -1, y0, x0, x1, z0, z1);
    if (!skip.includes('Y')) this.face(1, 1, y1, x0, x1, z0, z1);
    if (!skip.includes('z')) this.face(2, -1, z0, x0, x1, y0, y1);
    if (!skip.includes('Z')) this.face(2, 1, z1, x0, x1, y0, y1);
    return this;
  }
  // centred box with chamfered edges, for machinery that should catch the light
  cbox(cx, cy, cz, sx, sy, sz, b = 0.012) {
    const X = sx / 2, Y = sy / 2, Z = sz / 2; b = min(b, X * 0.49, Y * 0.49, Z * 0.49);
    this.push().move(cx, cy, cz);
    this.face(0, 1, X, -Z + b, Z - b, -Y + b, Y - b); this.face(0, -1, -X, -Z + b, Z - b, -Y + b, Y - b);
    this.face(1, 1, Y, -X + b, X - b, -Z + b, Z - b); this.face(1, -1, -Y, -X + b, X - b, -Z + b, Z - b);
    this.face(2, 1, Z, -X + b, X - b, -Y + b, Y - b); this.face(2, -1, -Z, -X + b, X - b, -Y + b, Y - b);
    const q = (a, b2, c, d) => { const n = V.cross(V.sub(b2, a), V.sub(d, a)); const m = V.mul(V.add(a, c), 0.5); V.dot(n, m) > 0 ? this.quad(a, b2, c, d) : this.quad(d, c, b2, a); };
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      q([i * (X - b), j * Y, -Z + b], [i * X, j * (Y - b), -Z + b], [i * X, j * (Y - b), Z - b], [i * (X - b), j * Y, Z - b]);
      q([i * (X - b), -Y + b, j * Z], [i * X, -Y + b, j * (Z - b)], [i * X, Y - b, j * (Z - b)], [i * (X - b), Y - b, j * Z]);
      q([-X + b, i * (Y - b), j * Z], [-X + b, i * Y, j * (Z - b)], [X - b, i * Y, j * (Z - b)], [X - b, i * (Y - b), j * Z]);
      for (const k of [-1, 1]) {
        const A = [i * (X - b), j * (Y - b), k * Z], B = [i * X, j * (Y - b), k * (Z - b)], C = [i * (X - b), j * Y, k * (Z - b)];
        const n = V.norm([i, j, k]); const flip = i * j * k < 0;
        const a = this.vert(...A, ...n, 0, 0), e = this.vert(...B, ...n, b, 0), f = this.vert(...C, ...n, 0, b);
        flip ? this.tri(a, f, e) : this.tri(a, e, f);
      }
    }
    return this.pop();
  }
  // frame with z along a->b
  along(a, b, up = [0, 1, 0]) {
    const z = V.norm(V.sub(b, a)); if (abs(V.dot(z, up)) > 0.995) up = abs(z[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
    const x = V.norm(V.cross(up, z)), y = V.cross(z, x);
    return this.basis(a, x, y, z);
  }
  // cylinder / cone between two points
  cyl(a, b, r0, r1 = r0, seg = 12, caps = 3) {
    const L = V.len(V.sub(b, a)); this.push().along(a, b);
    const s = this.pos.length / 3, sl = (r0 - r1) / L;
    for (let i = 0; i <= seg; i++) { const t = i / seg * TAU, c = cos(t), n = sin(t), u = t * max(r0, r1); this.vert(c * r0, n * r0, 0, c, n, sl, u, 0); this.vert(c * r1, n * r1, L, c, n, sl, u, L); }
    for (let i = 0; i < seg; i++) { const k = s + i * 2; this.idx.push(k, k + 2, k + 3, k, k + 3, k + 1); }
    if (caps & 1) this.disc(0, r0, seg, -1); if (caps & 2) this.disc(L, r1, seg, 1);
    return this.pop();
  }
  disc(z, r, seg, s, r0 = 0) {
    const c = this.pos.length / 3;
    if (r0 === 0) { this.vert(0, 0, z, 0, 0, s, 0, 0); for (let i = 0; i <= seg; i++) { const t = i / seg * TAU; this.vert(cos(t) * r, sin(t) * r, z, 0, 0, s, cos(t) * r, sin(t) * r); } for (let i = 1; i <= seg; i++) s > 0 ? this.tri(c, c + i, c + i + 1) : this.tri(c, c + i + 1, c + i); }
    else { for (let i = 0; i <= seg; i++) { const t = i / seg * TAU; this.vert(cos(t) * r0, sin(t) * r0, z, 0, 0, s, cos(t) * r0, sin(t) * r0); this.vert(cos(t) * r, sin(t) * r, z, 0, 0, s, cos(t) * r, sin(t) * r); } for (let i = 0; i < seg; i++) { const k = c + i * 2; s > 0 ? this.idx.push(k, k + 1, k + 3, k, k + 3, k + 2) : this.idx.push(k, k + 3, k + 1, k, k + 2, k + 3); } }
  }
  // surface of revolution about z (current frame); prof = [[r, z], ...]; flat = hard edges between rings
  lathe(prof, seg = 24, flat = true, a0 = 0, a1 = TAU) {
    let v = 0;
    for (let k = 0; k < prof.length - 1; k++) {
      const [r0, z0] = prof[k], [r1, z1] = prof[k + 1], dl = hypot(r1 - r0, z1 - z0); if (dl < 1e-6) continue;
      const nr = (z1 - z0) / dl, nz = -(r1 - r0) / dl, s = this.pos.length / 3;
      for (let i = 0; i <= seg; i++) { const t = a0 + (a1 - a0) * i / seg, c = cos(t), n = sin(t); this.vert(c * r0, n * r0, z0, c * nr, n * nr, nz, t * max(r0, r1), v); this.vert(c * r1, n * r1, z1, c * nr, n * nr, nz, t * max(r0, r1), v + dl); }
      for (let i = 0; i < seg; i++) { const q = s + i * 2; this.idx.push(q, q + 2, q + 3, q, q + 3, q + 1); }
      v += dl;
    }
    return this;
  }
  // tube along a list of points
  tube(pts, r, seg = 8, caps = false) {
    const n = pts.length; let up = [0, 1, 0], base = this.pos.length / 3, len = 0; let X, Y;
    for (let i = 0; i < n; i++) {
      const d = V.norm(V.sub(pts[min(n - 1, i + 1)], pts[max(0, i - 1)]));
      if (!X) { if (abs(d[1]) > 0.95) up = [0, 0, 1]; X = V.norm(V.cross(up, d)); } else X = V.norm(V.sub(X, V.mul(d, V.dot(X, d))));
      Y = V.cross(d, X); if (i) len += V.len(V.sub(pts[i], pts[i - 1]));
      for (let j = 0; j <= seg; j++) { const t = j / seg * TAU, c = cos(t), s = sin(t), q = [X[0] * c + Y[0] * s, X[1] * c + Y[1] * s, X[2] * c + Y[2] * s]; this.vert(pts[i][0] + q[0] * r, pts[i][1] + q[1] * r, pts[i][2] + q[2] * r, ...q, t * r, len); }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) { const a = base + i * (seg + 1) + j, b = a + seg + 1; this.idx.push(a, a + 1, b + 1, a, b + 1, b); }
    if (caps) { this.cyl(pts[0], V.mad(pts[0], V.norm(V.sub(pts[0], pts[1])), 0.001), r, r, seg, 2); this.cyl(pts[n - 1], V.mad(pts[n - 1], V.norm(V.sub(pts[n - 1], pts[n - 2])), 0.001), r, r, seg, 2); }
    return this;
  }
  // straight extrusion of a closed 2D outline (counter-clockwise, x right y up) from a to b, flat sides
  extrude(outline, a, b, up, caps = true) {
    const L = V.len(V.sub(b, a)); this.push().along(a, b, up);
    let u = 0; const n = outline.length;
    for (let i = 0; i < n; i++) {
      const p = outline[i], q = outline[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], l = hypot(dx, dy); if (l < 1e-6) continue;
      const nx = dy / l, ny = -dx / l, s = this.pos.length / 3;
      // timber and steel grain runs along the member: u = length
      this.vert(p[0], p[1], 0, nx, ny, 0, 0, u); this.vert(q[0], q[1], 0, nx, ny, 0, 0, u + l); this.vert(q[0], q[1], L, nx, ny, 0, L, u + l); this.vert(p[0], p[1], L, nx, ny, 0, L, u);
      this.idx.push(s, s + 1, s + 2, s, s + 2, s + 3); u += l;
    }
    if (caps) { const tris = earcut2(outline); for (const [z, sgn] of [[0, -1], [L, 1]]) { const s = this.pos.length / 3; for (const p of outline) this.vert(p[0], p[1], z, 0, 0, sgn, p[0], p[1]); for (const t of tris) sgn > 0 ? this.tri(s + t[0], s + t[1], s + t[2]) : this.tri(s + t[0], s + t[2], s + t[1]); } }
    return this.pop();
  }
  // steel sections, centred on the line a-b
  I(a, b, h, w, up, t = 0.016) { const H = h / 2, W = w / 2, k = max(0.008, t * 0.8) / 2; return this.extrude([[-W, -H], [W, -H], [W, -H + t], [k, -H + t], [k, H - t], [W, H - t], [W, H], [-W, H], [-W, H - t], [-k, H - t], [-k, -H + t], [-W, -H + t]], a, b, up); }
  angle(a, b, s, t = 0.012, up) { const H = s / 2; return this.extrude([[-H, -H], [H, -H], [H, -H + t], [-H + t, -H + t], [-H + t, H], [-H, H]], a, b, up); }
  bar(a, b, w, h, up) { const W = w / 2, H = h / 2; return this.extrude([[-W, -H], [W, -H], [W, H], [-W, H]], a, b, up); }
  // I-section swept along a planar path given as points + outward normals (roadway arches)
  sweepI(path, normals, side, h, w, t = 0.014) {
    const H = h / 2, W = w / 2, k = t * 0.45, o = [[-W, -H], [W, -H], [W, -H + t], [k, -H + t], [k, H - t], [W, H - t], [W, H], [-W, H], [-W, H - t], [-k, H - t], [-k, -H + t], [-W, -H + t]];
    const n = o.length, m = path.length; let len = [0]; for (let i = 1; i < m; i++) len[i] = len[i - 1] + V.len(V.sub(path[i], path[i - 1]));
    let u = 0;
    for (let e = 0; e < n; e++) {
      const p = o[e], q = o[(e + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], l = hypot(dx, dy), nx = dy / l, ny = -dx / l, s = this.pos.length / 3;
      for (let i = 0; i < m; i++) { const N = normals[i], P = path[i]; const nn = V.add(V.mul(side, nx), V.mul(N, ny)); for (const c of [p, q]) this.vert(...V.add(P, V.add(V.mul(side, c[0]), V.mul(N, c[1]))), ...nn, len[i], c === p ? u : u + l); }
      for (let i = 0; i < m - 1; i++) { const a = s + i * 2; this.idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      u += l;
    }
    return this;
  }
  // parametric patch: fn(i/nx, j/ny) -> [x,y,z, u,v]; normals from neighbours; flip reverses winding
  patch(nx, ny, fn, flip = false) {
    const P = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) P.push(fn(i / nx, j / ny, i, j));
    const at = (i, j) => P[clamp(j, 0, ny) * (nx + 1) + clamp(i, 0, nx)], s = this.pos.length / 3;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const p = at(i, j), du = V.sub(at(i + 1, j), at(i - 1, j)), dv = V.sub(at(i, j + 1), at(i, j - 1)); let n = V.norm(V.cross(du, dv)); if (flip) n = V.mul(n, -1); this.vert(p[0], p[1], p[2], ...n, p[3] ?? p[0], p[4] ?? p[2]); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = s + j * (nx + 1) + i, b = a + 1, c = b + nx + 1, d = a + nx + 1; flip ? this.idx.push(a, d, c, a, c, b) : this.idx.push(a, b, c, a, c, d); }
    return this;
  }
  mark() { return { i: this.idx.length, v: this.count }; }
  // cut away every triangle part (added since mark) where sdf < 0
  clip(mark, sdf) {
    const src = this.idx.splice(mark.i), dcache = new Map();
    const D = (i) => { let d = dcache.get(i); if (d === undefined) dcache.set(i, d = sdf(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])); return d; };
    const cut = (a, b) => {   // vertex on a(d>=0) -> b(d<0) at sdf = 0
      let lo = 0, hi = 1; const pa = this.pos.slice(a * 3, a * 3 + 3), pb = this.pos.slice(b * 3, b * 3 + 3);
      for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; sdf(mix(pa[0], pb[0], m), mix(pa[1], pb[1], m), mix(pa[2], pb[2], m)) >= 0 ? lo = m : hi = m; }
      const t = lo, i = this.count, L = (arr, n) => { for (let k = 0; k < n; k++) arr.push(mix(arr[a * n + k], arr[b * n + k], t)); };
      L(this.pos, 3); L(this.nrm, 3); L(this.uv, 2); this.col.push(...this.col.slice(a * 4, a * 4 + 4)); L(this.aux, 4); return i;
    };
    for (let k = 0; k < src.length; k += 3) {
      const t = [src[k], src[k + 1], src[k + 2]], d = t.map(D), neg = d.filter(x => x < 0).length;
      if (neg === 0) this.idx.push(...t);
      else if (neg < 3) { const poly = []; for (let e = 0; e < 3; e++) { const a = t[e], b = t[(e + 1) % 3], da = d[e], db = d[(e + 1) % 3]; if (da >= 0) poly.push(a); if ((da >= 0) !== (db >= 0)) poly.push(da >= 0 ? cut(a, b) : cut(b, a)); } for (let e = 1; e < poly.length - 1; e++) this.idx.push(poly[0], poly[e], poly[e + 1]); }
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry(), n = this.count;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    const nr = new Int8Array(n * 4), c = new Uint8Array(n * 4), a = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) nr[i * 4 + k] = round(this.nrm[i * 3 + k] * 127);
    for (let i = 0; i < n * 4; i++) { c[i] = i % 4 === 3 ? this.col[i] : clamp(round(sqrt(max(0, this.col[i]) / 1.5) * 255), 0, 255); a[i] = clamp(round(this.aux[i] * 255), 0, 255); }
    g.setAttribute('normal', new THREE.BufferAttribute(nr, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aCol', new THREE.BufferAttribute(c, 4, true));
    g.setAttribute('aAux', new THREE.BufferAttribute(a, 4, true));
    g.setIndex(n > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1) : new THREE.BufferAttribute(new Uint16Array(this.idx), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ear clipping for small outlines (steel sections, sign shapes)
function earcut2(p) {
  const n = p.length, ix = [...Array(n).keys()], out = []; let guard = 0;
  const area = (a, b, c) => (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]);
  while (ix.length > 3 && guard++ < 500) {
    let cut = false;
    for (let i = 0; i < ix.length; i++) {
      const a = ix[(i + ix.length - 1) % ix.length], b = ix[i], c = ix[(i + 1) % ix.length];
      if (area(a, b, c) <= 1e-12) continue;
      let ok = true; for (const q of ix) if (q !== a && q !== b && q !== c && area(a, b, q) >= -1e-12 && area(b, c, q) >= -1e-12 && area(c, a, q) >= -1e-12) { ok = false; break; }
      if (ok) { out.push([a, b, c]); ix.splice(i, 1); cut = true; break; }
    }
    if (!cut) { ix.splice(0, 1); }
  }
  if (ix.length === 3) out.push([ix[0], ix[1], ix[2]]);
  return out;
}
