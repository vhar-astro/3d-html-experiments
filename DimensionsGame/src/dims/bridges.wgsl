// ===== bridges.wgsl — INFINITE BRIDGES (ring index 5) =====
// Stone viaducts over a bottomless misty abyss. Two kinds of lanes, all intersected ANALYTICALLY (no sphere
// tracing): five rotated infinite "families" (hashed lattices of lanes; per family a column DDA because lanes are
// infinite along the family x axis, per column a short walk over the levels the ray can touch), plus a few
// hand-placed "hero" lanes that frame the still and the tour. A lane = arcade wall (slab with tombstone tunnels,
// exact exit), deck/cornice, parapets, lantern posts. Gravity is per lane: upright below, increasingly inverted
// above, a sideways family and a stairway family. Shadows are any-hit rays through the same structure.
// Frames: lane coords X along, Y up (local gravity), Z across, origin on the deck-top centre line.

// ---------------- palette / atmosphere ----------------
const SUN = vec3f(-0.42, 0.55, 0.72);                  // normalised in sunL()
const SUN_C = vec3f(4.7, 3.35, 1.95);                 // warm key
const MIST_HI = vec3f(0.80, 0.82, 0.87);              // pearly above
const MIST_MID = vec3f(0.23, 0.30, 0.43);             // horizon
const MIST_LO = vec3f(0.14, 0.19, 0.30);           // slate abyss
const SIG: f32 = 0.0034;                              // mist extinction (1/m)
const FOG_R: f32 = 55.0;                              // near-clear radius of the distance fog
const DMAX: f32 = 1100.0;                             // march limit (T there ~5e-3)
const LANT_C = vec3f(1.0, 0.50, 0.16);
const HERO0: i32 = 100;                               // SHit.f >= HERO0 -> hero lane

// ---------------- hashing ----------------
fn hu(x: u32) -> u32 {
  var h = x * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  return (h >> 22u) ^ h;
}
fn uf(h: u32) -> f32 { return f32(h >> 8u) * (1.0 / 16777216.0); }
// float-only hash (Hoskins) — integer multiplies are slow on the dev iGPU; inputs are small integers
fn hh4(q: vec4f) -> vec4f {
  var p4 = fract(q * vec4f(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}

// ---------------- lanes ----------------
// wh half width of the arcade wall, P arch period, ph phase, a tunnel half width (0 = solid), ys springing line,
// ybot pier end (<0), x0/x1 extent along the lane, stair = sin(pitch) of a stairway deck (0 = flat deck),
// gs/ga/gb: parapet gap on side gs (+-1, 0 = none) over x in [ga, gb] (where a stairway joins)
struct Lane { wh: f32, P: f32, ph: f32, a: f32, ys: f32, ybot: f32, x0: f32, x1: f32, stair: f32, gs: f32, ga: f32, gb: f32 }
struct Hero { B: mat3x3f, org: vec3f, L: Lane, landed: f32, tint: f32 }
const DECK_B: f32 = -1.3;
const PAR_H: f32 = 1.15;
const POST_H: f32 = 2.45;
const LANT_Y: f32 = 0.38;     // flame height above the post top (inside the cage)

// ---------------- families ----------------
// B columns = family axes in world (X along, Y up, Z across); fam coords = transpose(B) * world + off
struct Fam { B: mat3x3f, off: vec3f, hc: f32, wc: f32, dens: f32, flipP: f32 }
const NF: i32 = 5;
struct KO { gone: bool, lim: f32 }
// <gen> (out/bridges/gen.py + layout.json: family bases, keep-out capsules in family (y,z), hero lanes)
const OUTP = vec3f(50.0, -20.0, 560.0);
fn fam(f: i32) -> Fam {
  switch f {
    case 0: { return Fam(mat3x3f(1.000000,0.000000,0.000000,-0.000000,1.000000,0.000000,0.000000,0.000000,1.000000), vec3f(13.0, 21.0, 17.0), 54.0, 84.0, 0.190, 0.00); }
    case 1: { return Fam(mat3x3f(0.000000,0.000000,1.000000,-0.000000,1.000000,0.000000,-1.000000,0.000000,0.000000), vec3f(-7.0, 2.0, 31.0), 62.0, 100.0, 0.150, 0.00); }
    case 2: { return Fam(mat3x3f(0.808028,0.000000,0.589145,-0.000000,1.000000,0.000000,-0.589145,0.000000,0.808028), vec3f(5.0, 37.0, -11.0), 66.0, 104.0, 0.170, 0.00); }
    case 3: { return Fam(mat3x3f(0.613746,0.000000,-0.789504,0.789504,0.000000,0.613746,0.000000,-1.000000,0.000000), vec3f(3.0, 9.0, 23.0), 78.0, 100.0, 0.100, 0.50); }
    default: { return Fam(mat3x3f(-0.546074,0.452886,0.704767,0.277387,0.891568,-0.357998,-0.790480,-0.000000,-0.612488), vec3f(-19.0, 45.0, 7.0), 60.0, 116.0, 0.120, 0.00); }
  }
}
const NK: i32 = 19;
const KO_R = array<f32, 19>(30.0, 30.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 22.0, 120.0);
const KO_YZ = array<vec4f, 95>(
  vec4f(21.00, -68.00, 21.00, 102.00),
  vec4f(1.00, 492.00, 1.00, 662.00),
  vec4f(21.00, 17.00, 20.88, 57.46),
  vec4f(20.88, 57.46, 21.64, 98.28),
  vec4f(21.64, 98.28, 23.04, 139.27),
  vec4f(23.04, 139.27, 22.31, 179.32),
  vec4f(22.31, 179.32, 20.14, 218.38),
  vec4f(20.14, 218.38, 15.29, 257.99),
  vec4f(15.29, 257.99, 7.10, 297.03),
  vec4f(7.10, 297.03, -3.63, 334.96),
  vec4f(-3.63, 334.96, -20.03, 371.50),
  vec4f(-20.03, 371.50, -30.97, 410.88),
  vec4f(-30.97, 410.88, -22.47, 451.41),
  vec4f(-22.47, 451.41, -7.11, 489.50),
  vec4f(-7.11, 489.50, 2.20, 528.54),
  vec4f(2.20, 528.54, 1.17, 568.72),
  vec4f(1.17, 568.72, 1.00, 577.00),
  vec4f(61.00, 297.00, 41.00, 367.00),
  vec4f(100000.00, 100000.00, 100000.00, 100000.00),
  vec4f(2.00, 31.00, 2.00, 31.00),
  vec4f(-18.00, -19.00, -18.00, -19.00),
  vec4f(2.00, 31.00, 1.88, 31.37),
  vec4f(1.88, 31.37, 2.64, 30.08),
  vec4f(2.64, 30.08, 4.04, 26.75),
  vec4f(4.04, 26.75, 3.31, 19.73),
  vec4f(3.31, 19.73, 1.14, 10.20),
  vec4f(1.14, 10.20, -3.71, 0.28),
  vec4f(-3.71, 0.28, -11.90, -9.94),
  vec4f(-11.90, -9.94, -22.63, -18.70),
  vec4f(-22.63, -18.70, -39.03, -26.43),
  vec4f(-39.03, -26.43, -49.97, -30.97),
  vec4f(-49.97, -30.97, -41.47, -28.03),
  vec4f(-41.47, -28.03, -26.11, -22.13),
  vec4f(-26.11, -22.13, -16.80, -18.55),
  vec4f(-16.80, -18.55, -17.83, -18.94),
  vec4f(-17.83, -18.94, -18.00, -19.00),
  vec4f(42.00, 111.00, 22.00, 93.00),
  vec4f(100000.00, 100000.00, 100000.00, 100000.00),
  vec4f(37.00, -79.68, 37.00, 57.68),
  vec4f(17.00, 343.36, 17.00, 480.72),
  vec4f(37.00, -11.00, 36.88, 21.92),
  vec4f(36.88, 21.92, 37.64, 54.13),
  vec4f(37.64, 54.13, 39.04, 85.30),
  vec4f(39.04, 85.30, 38.31, 113.52),
  vec4f(38.31, 113.52, 36.14, 139.46),
  vec4f(36.14, 139.46, 31.29, 165.62),
  vec4f(31.29, 165.62, 23.10, 191.15),
  vec4f(23.10, 191.15, 12.37, 216.64),
  vec4f(12.37, 216.64, -4.03, 241.61),
  vec4f(-4.03, 241.61, -14.97, 270.75),
  vec4f(-14.97, 270.75, -6.47, 305.24),
  vec4f(-6.47, 305.24, 8.89, 339.49),
  vec4f(8.89, 339.49, 18.20, 373.14),
  vec4f(18.20, 373.14, 17.17, 405.39),
  vec4f(17.17, 405.39, 17.00, 412.04),
  vec4f(77.00, 262.38, 57.00, 308.34),
  vec4f(100000.00, 100000.00, 100000.00, 100000.00),
  vec4f(-43.17, 23.00, 61.17, 23.00),
  vec4f(340.00, 43.00, 444.34, 43.00),
  vec4f(9.00, 23.00, 33.54, 23.12),
  vec4f(33.54, 23.12, 59.61, 22.36),
  vec4f(59.61, 22.36, 87.40, 20.96),
  vec4f(87.40, 20.96, 117.52, 21.69),
  vec4f(117.52, 21.69, 149.02, 23.86),
  vec4f(149.02, 23.86, 181.16, 28.71),
  vec4f(181.16, 28.71, 213.19, 36.90),
  vec4f(213.19, 36.90, 243.38, 47.63),
  vec4f(243.38, 47.63, 271.91, 64.03),
  vec4f(271.91, 64.03, 299.67, 74.97),
  vec4f(299.67, 74.97, 322.23, 66.47),
  vec4f(322.23, 66.47, 340.94, 51.11),
  vec4f(340.94, 51.11, 362.07, 41.80),
  vec4f(362.07, 41.80, 387.04, 42.83),
  vec4f(387.04, 42.83, 392.17, 43.00),
  vec4f(117.69, -17.00, 174.86, 3.00),
  vec4f(22.08, -37.00, 412.34, 183.00),
  vec4f(75.43, 59.06, 14.57, -45.06),
  vec4f(-129.01, -323.46, -189.87, -427.58),
  vec4f(45.00, 7.00, 30.30, -17.49),
  vec4f(30.30, -17.49, 16.73, -43.51),
  vec4f(16.73, -43.51, 4.22, -71.25),
  vec4f(4.22, -71.25, -8.82, -101.33),
  vec4f(-8.82, -101.33, -22.09, -132.79),
  vec4f(-22.09, -132.79, -37.84, -164.88),
  vec4f(-37.84, -164.88, -56.28, -196.87),
  vec4f(-56.28, -196.87, -77.01, -227.03),
  vec4f(-77.01, -227.03, -102.56, -255.52),
  vec4f(-102.56, -255.52, -125.15, -283.23),
  vec4f(-125.15, -283.23, -132.90, -305.74),
  vec4f(-132.90, -305.74, -134.47, -324.39),
  vec4f(-134.47, -324.39, -141.14, -345.48),
  vec4f(-141.14, -345.48, -156.35, -370.40),
  vec4f(-156.35, -370.40, -159.44, -375.52),
  vec4f(-41.77, -101.26, -79.67, -158.36),
  vec4f(100000.00, 100000.00, 100000.00, 100000.00));
const KO_BOX = array<vec4f, 5>(vec4f(-46.0, -98.0, 83.0, 692.0), vec4f(-65.0, -49.0, 64.0, 133.0), vec4f(-30.0, -109.7, 99.0, 510.7), vec4f(-97.9, -157.0, 532.3, 303.0), vec4f(-219.9, -457.6, 105.4, 89.1));
const NH: i32 = 9;
const NHU: u32 = 9u;
fn hero(i: i32) -> Hero {
  switch i {
    case 0: { return Hero(mat3x3f(1.000000,0.000000,0.000000,-0.000000,1.000000,0.000000,0.000000,0.000000,1.000000), vec3f(0.00, 30.00, 135.00), Lane(6.50, 34.00, 6.001, 11.560, -16.000, -150.00, -1000000.0, 1000000.0, 0.0000, 0.0, 0.00, 0.00), 0.0, 0.30); }
    case 1: { return Hero(mat3x3f(0.819152,0.000000,0.573576,-0.000000,-1.000000,0.000000,0.573576,-0.000000,-0.819152), vec3f(28.00, 13.00, 230.00), Lane(5.00, 22.00, 0.000, 7.480, -11.200, -120.00, -1000000.0, 1000000.0, 0.0000, 0.0, 0.00, 0.00), 0.0, 0.70); }
    case 2: { return Hero(mat3x3f(0.469472,0.000000,0.882948,-0.000000,1.000000,0.000000,-0.882948,0.000000,0.469472), vec3f(45.00, -42.00, 310.00), Lane(5.50, 26.00, 0.000, 8.840, -12.800, -160.00, -1000000.0, 1000000.0, 0.0000, 0.0, 0.00, 0.00), 0.0, 0.50); }
    case 3: { return Hero(mat3x3f(0.173648,0.000000,0.984808,-0.984808,0.000000,0.173648,-0.000000,-1.000000,0.000000), vec3f(112.00, -40.00, 350.00), Lane(5.00, 20.00, 0.000, 6.800, -10.400, -16.00, -1000000.0, 1000000.0, 0.0000, 0.0, 0.00, 0.00), 0.0, 0.20); }
    case 4: { return Hero(mat3x3f(0.258819,0.000000,0.965926,-0.000000,1.000000,0.000000,-0.965926,0.000000,0.258819), vec3f(-90.60, 31.00, 282.80), Lane(5.00, 24.00, 0.000, 8.160, -12.000, -140.00, -1000000.0, 1000000.0, 0.0000, -1.0, 51.99, 59.39), 0.0, 0.60); }
    case 5: { return Hero(mat3x3f(0.642788,0.000000,-0.766044,0.000000,1.000000,0.000000,0.766044,0.000000,0.642788), vec3f(-56.70, 6.00, 366.90), Lane(6.00, 30.00, 22.716, 10.200, -14.400, -170.00, -1000000.0, 1000000.0, 0.0000, -1.0, 44.18, 57.08), 0.0, 0.40); }
    case 6: { return Hero(mat3x3f(-0.836516,0.500000,0.224144,0.482963,0.866025,-0.129410,-0.258819,0.000000,-0.965926), vec3f(-29.10, 6.00, 323.97), Lane(3.20, 9.00, 0.000, 0.000, -2.940, -3.60, -6.7, 50.4, 0.5000, 0.0, 0.00, 0.00), 1.0, 0.80); }
    case 7: { return Hero(mat3x3f(-0.500000,0.000000,0.866025,-0.000000,-1.000000,-0.000000,0.866025,-0.000000,0.500000), vec3f(-42.50, 52.00, 342.40), Lane(5.00, 20.00, 0.000, 6.800, -10.400, -110.00, -1000000.0, 1000000.0, 0.0000, 0.0, 0.00, 0.00), 0.0, 0.50); }
    default: { return Hero(mat3x3f(0.087156,0.000000,0.996195,0.996195,0.000000,-0.087156,-0.000000,1.000000,0.000000), vec3f(-122.00, 20.00, 340.00), Lane(4.50, 18.00, 0.000, 6.120, -9.600, -55.00, -1000000.0, 1000000.0, 0.0000, 0.0, 0.00, 0.00), 0.0, 0.45); }
  }
}
// hero 0 gate: path crossing lane-local (6.0, -28.0, 0.0), tunnel top -4.4, half width 11.6
// hero 1 inverted: path crossing lane-local (0.0, 17.0, 0.0), tunnel top -3.7, half width 7.5
// hero 2 low: path crossing lane-local (10.7, 16.8, 0.0), tunnel top -4.0, half width 8.8
// hero 3 sideways: path crossing lane-local (-7.4, 54.5, 0.0), tunnel top -3.6, half width 6.8
// hero 4 s_frame: path crossing lane-local None, tunnel top -3.8, half width 8.2
// hero 5 s_cross: path crossing lane-local (142.7, -14.8, 0.0), tunnel top -4.2, half width 10.2
// hero 6 s_stair: path crossing lane-local (-81.0, 16.5, 0.0), tunnel top -2.9, half width 0.0
// hero 7 s_inv: path crossing lane-local (-137.7, 55.1, -0.0), tunnel top -3.6, half width 6.8
// hero 8 s_side: path crossing lane-local None, tunnel top -3.5, half width 6.1
// path length 581 m, 19 keep-out capsules
// </gen>

// per column parameters (stage A is enough for the band test)
struct Col { zc: f32, wh: f32, dens: f32, P: f32, ph: f32, yoff: f32, s: f32, sd: vec2f, tint: f32 }
fn colA(f: i32, fm: Fam, iz: i32) -> Col {
  var c: Col;
  c.sd = vec2f(f32(iz) + 0.37, f32(f) * 7.31 + 0.11);
  let h = hh4(vec4f(c.sd, 1.7, 3.3));
  c.wh = 3.4 + 2.2 * h.y;
  let jit = 0.5 * fm.wc - c.wh - 18.0;
  c.zc = (f32(iz) + 0.5) * fm.wc + (h.x * 2.0 - 1.0) * jit;
  c.dens = select(select(0.6, 1.0, h.z > 0.55), 0.0, h.z < 0.25);
  c.tint = h.w;
  return c;
}
fn colB(fm: Fam, c0: Col) -> Col {
  var c = c0;
  let h2 = hh4(vec4f(c.sd, 5.9, 8.1));
  c.P = 15.0 + 10.0 * h2.x;
  c.ph = h2.y * c.P;
  c.yoff = h2.z * fm.hc;
  c.s = h2.w;
  return c;
}
fn colP(f: i32, fm: Fam, iz: i32) -> Col { return colB(fm, colA(f, fm, iz)); }
// level presence: groups of 4 levels hold one run of 0..2 decks (multi-tier stacks stay short)
fn present(c: Col, iy: i32, fd: f32) -> bool {
  let g = hh4(vec4f(c.sd, f32(iy >> 2u) + 0.5, 4.7));
  let r = iy & 3;
  let st = i32(g.x * 3.999);
  let dd = fd * c.dens;
  let len = select(select(0, 1, g.y < dd * 2.6), 2, g.y < dd * 0.9);
  return r >= st && r < st + len;
}
fn levH(c: Col, iy: i32) -> vec4f { return hh4(vec4f(c.sd, f32(iy) + 0.5, 9.2)); }
// per level gravity: upright below, increasingly inverted above (Escher); the sideways family is mixed
fn levS(c: Col, iy: i32, f: i32, fm: Fam) -> f32 {
  let yw = c.yoff + f32(iy) * fm.hc - fm.off.y;
  var pf = fm.flipP;
  if (f < 3) { pf = 0.06 + 0.82 * smoothstep(-20.0, 140.0, yw); }
  return select(1.0, -1.0, levH(c, iy).w < pf);
}
// per level arch period: some tiers carry a double arcade, piers stay aligned
fn levP(c: Col, iy: i32) -> f32 { return c.P * select(1.0, 0.5, levH(c, iy).y < 0.3); }
fn laneGeo(c: Col, iy: i32, ybot: f32, f: i32) -> Lane {
  var L: Lane;
  L.wh = c.wh; L.P = levP(c, iy); L.ph = c.ph;
  L.a = select(0.34 * L.P, 0.0, f == 4);
  L.ys = -1.3 - (1.1 + 0.06 * L.P) - L.a;
  L.ybot = ybot;
  L.x0 = -1e7; L.x1 = 1e7;
  L.stair = select(0.0, 0.4529, f == 4);
  L.gs = 0.0; L.ga = 0.0; L.gb = 0.0;
  return L;
}

// ---------------- keep-out helpers ----------------
fn segPt(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a; let h = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  return length(p - a - ab * h);
}
// distance between a capsule axis (a,b) and the vertical lane segment z = zc, y in [y0, y1]  (vec2 = (y,z))
fn segVert(a: vec2f, b: vec2f, zc: f32, y0: f32, y1: f32) -> f32 {
  if ((a.y - zc) * (b.y - zc) <= 0.0 && abs(b.y - a.y) > 1e-6) {
    let yc = a.x + (b.x - a.x) * (zc - a.y) / (b.y - a.y);
    if (yc >= y0 && yc <= y1) { return 0.0; }
  }
  let d0 = min(segPt(vec2f(y0, zc), a, b), segPt(vec2f(y1, zc), a, b));
  let ya = clamp(a.x, y0, y1); let yb = clamp(b.x, y0, y1);
  return min(d0, min(length(a - vec2f(ya, zc)), length(b - vec2f(yb, zc))));
}
// lane (centre z = zc, half width wz) with deck zone [yd0,yd1] and pier zone [yp0,yp1] in family y:
// a capsule touching the deck zone removes the lane, one touching the pier zone pulls the pier end back
fn keepOut(f: i32, zc: f32, wz: f32, yd0: f32, yd1: f32, yp0: f32, yp1: f32, s: f32) -> KO {
  var r = KO(false, select(-1e9, 1e9, s < 0.0));
  let ylo = min(yd0, yp0); let yhi = max(yd1, yp1);
  let bx = KO_BOX[f];
  if (zc + wz < bx.y || zc - wz > bx.w || ylo > bx.z || yhi < bx.x) { return r; }
  for (var i = 0; i < NK; i++) {
    let k = KO_YZ[f * NK + i];
    let R = KO_R[i];
    let rad = R + wz;
    if (zc + rad < min(k.y, k.w) || zc - rad > max(k.y, k.w)) { continue; }
    if (ylo - R > max(k.x, k.z) || yhi + R < min(k.x, k.z)) { continue; }
    if (segVert(k.xy, k.zw, zc, yd0, yd1) < rad) { r.gone = true; return r; }
    if (segVert(k.xy, k.zw, zc, yp0, yp1) < rad) {
      if (s > 0.0) { r.lim = max(r.lim, max(k.x, k.z) + R + 24.0); }
      else { r.lim = min(r.lim, min(k.x, k.z) - R - 24.0); }
    }
  }
  return r;
}

// ---------------- analytic primitives (lane coords) ----------------
fn slab(o: f32, d: f32, lo: f32, hi: f32) -> vec2f {
  let inv = 1.0 / select(d, 1e-9, abs(d) < 1e-9);
  let a = (lo - o) * inv; let b = (hi - o) * inv;
  return vec2f(min(a, b), max(a, b));
}
struct LH { t: f32, n: vec3f, part: f32 }
// box infinite along X (sx = (-inf, inf)) or clipped by the lane extent sx
fn boxL(o: vec3f, d: vec3f, sx: vec2f, y0: f32, y1: f32, z0: f32, z1: f32, tlo: f32, h: ptr<function, LH>, part: f32) {
  let sy = slab(o.y, d.y, y0, y1); let sz = slab(o.z, d.z, z0, z1);
  let te = max(max(sy.x, sz.x), sx.x); let tx = min(min(sy.y, sz.y), sx.y);
  if (te < tx && tx > tlo && te < (*h).t) {
    var n = vec3f(-sign(d.x), 0.0, 0.0);
    if (sy.x >= te) { n = vec3f(0.0, -sign(d.y), 0.0); }
    if (sz.x >= te) { n = vec3f(0.0, 0.0, -sign(d.z)); }
    if (te < tlo) { n = -d; }
    *h = LH(max(te, tlo), n, part);
  }
}
fn box3(o: vec3f, d: vec3f, c: vec3f, e: vec3f, tlo: f32, h: ptr<function, LH>, part: f32) {
  boxL(o, d, slab(o.x, d.x, c.x - e.x, c.x + e.x), c.y - e.y, c.y + e.y, c.z - e.z, c.z + e.z, tlo, h, part);
}
// box sheared along X by k per unit Y (world-vertical posts on pitched stair lanes; k = 0 elsewhere)
fn boxS(o: vec3f, d: vec3f, c: vec3f, e: vec3f, k: f32, tlo: f32, h: ptr<function, LH>, part: f32) {
  let sx = slab(o.x - k * o.y, d.x - k * d.y, c.x - e.x, c.x + e.x);
  let sy = slab(o.y, d.y, c.y - e.y, c.y + e.y); let sz = slab(o.z, d.z, c.z - e.z, c.z + e.z);
  let te = max(max(sy.x, sz.x), sx.x); let tx = min(min(sy.y, sz.y), sx.y);
  if (te < tx && tx > tlo && te < (*h).t) {
    var n = normalize(vec3f(-sign(d.x - k * d.y), k * sign(d.x - k * d.y), 0.0));
    if (sy.x >= te) { n = vec3f(0.0, -sign(d.y), 0.0); }
    if (sz.x >= te) { n = vec3f(0.0, 0.0, -sign(d.z)); }
    if (te < tlo) { n = -d; }
    *h = LH(max(te, tlo), n, part);
  }
}
fn postK(L: Lane) -> f32 { return L.stair * inverseSqrt(max(1.0 - L.stair * L.stair, 0.01)); }

// stairway deck: exact treads/risers below the nosing plane (lane Y = 0) via a short DDA over the steps,
// in world-aligned stair coords X' = X c - Y s (run), Y' = X s + Y c (rise). Sub-pixel steps fall back to the ramp.
const STEP_R: f32 = 0.3;
fn hitStairs(o: vec3f, d: vec3f, L: Lane, sx: vec2f, tlo: f32, h: ptr<function, LH>) {
  let sy = slab(o.y, d.y, DECK_B, 0.0); let sz = slab(o.z, d.z, -L.wh - 0.45, L.wh + 0.45);
  let te = max(max(sy.x, sz.x), sx.x); let t1 = min(min(sy.y, sz.y), sx.y);
  let t0 = max(te, tlo);
  if (t0 >= t1 || t0 >= (*h).t) { return; }
  let sn = L.stair; let cs = sqrt(1.0 - sn * sn);
  let g = STEP_R * cs / sn;
  if (g < 2.5 * t0 * F.pxAngle) { boxL(o, d, sx, DECK_B, 0.0, -L.wh - 0.45, L.wh + 0.45, tlo, h, 2.0); return; }
  let ox = o.x * cs - o.y * sn; let oy = o.x * sn + o.y * cs;
  let dx = d.x * cs - d.y * sn; let dy = d.x * sn + d.y * cs;
  var t = t0;
  var k = floor((ox + dx * t) / g);
  if (oy + dy * t <= k * STEP_R) {
    // entered straight into solid stone (side, bottom or end face)
    var n = vec3f(-sign(d.x), 0.0, 0.0);
    if (sy.x >= te) { n = vec3f(0.0, -sign(d.y), 0.0); }
    if (sz.x >= te) { n = vec3f(0.0, 0.0, -sign(d.z)); }
    if (te < tlo) { n = -d; }
    *h = LH(t, n, 5.0);
    return;
  }
  for (var i = 0; i < 24; i++) {
    let x = ox + dx * t; let y = oy + dy * t;
    let top = k * STEP_R;
    var tt = 1e9;
    if (dy < 0.0) { tt = t + (top - y) / dy; }
    var tb = 1e9;
    if (abs(dx) > 1e-7) { tb = t + (select(k, k + 1.0, dx > 0.0) * g - x) / dx; }
    if (tt <= tb) {
      if (tt < t1 && tt < (*h).t) { *h = LH(tt, vec3f(sn, cs, 0.0), 5.0); }
      return;
    }
    if (tb >= t1) { return; }
    if (dx > 0.0) {
      k += 1.0;
      if (y + dy * (tb - t) < k * STEP_R) {
        if (tb < (*h).t) { *h = LH(tb, vec3f(-cs, sn, 0.0), 5.0); }
        return;
      }
    } else { k -= 1.0; }
    t = tb;
  }
}

// exact hit of one lane (lane coords) — parts: 1 wall/arcade, 2 deck+cornice, 3 parapet, 4 post, 5 stairs
fn hitLane(o: vec3f, d: vec3f, L: Lane, tlo: f32, h: ptr<function, LH>) {
  let sx = slab(o.x, d.x, L.x0, L.x1);
  if (L.a > 0.0) {
    // arcade wall: slab with tombstone tunnels open at the bottom (infinite lanes only)
    let sy = slab(o.y, d.y, L.ybot, DECK_B); let sz = slab(o.z, d.z, -L.wh, L.wh);
    let t0 = max(max(sy.x, sz.x), tlo); let t1 = min(sy.y, sz.y);
    if (t0 < t1 && t0 < (*h).t) {
      let p0 = o + d * t0;
      let k = round((p0.x - L.ph) / L.P);
      let u = p0.x - L.ph - k * L.P;
      let dy0 = p0.y - L.ys;
      let inT = abs(u) < L.a && (dy0 < 0.0 || u * u + dy0 * dy0 < L.a * L.a);
      if (!inT) {
        var n = vec3f(0.0, 0.0, -sign(d.z));
        if (sy.x > sz.x) { n = vec3f(0.0, -sign(d.y), 0.0); }
        if (t0 <= tlo) { n = -d; }
        *h = LH(t0, n, 1.0);
      } else {
        var s = 1e9; var n = vec3f(0.0);
        if (abs(d.x) > 1e-7) {
          let ss = (sign(d.x) * L.a - u) / d.x;
          if (dy0 + d.y * ss < 0.0) { s = ss; n = vec3f(-sign(d.x), 0.0, 0.0); }
        }
        if (s > 1e8) {
          let A = d.x * d.x + d.y * d.y;
          if (A > 1e-10) {
            let B = u * d.x + dy0 * d.y; let C = u * u + dy0 * dy0 - L.a * L.a;
            let sc = (-B + sqrt(max(B * B - A * C, 0.0))) / A;
            let q = vec2f(u + d.x * sc, dy0 + d.y * sc);
            if (q.y > -0.01) { s = sc; n = vec3f(-q.x / L.a, -q.y / L.a, 0.0); }
          }
        }
        let th = t0 + s;
        if (th < t1 && th < (*h).t) { *h = LH(th, n, 1.0); }
      }
    }
    // pilasters on the two piers nearest the ray, and a string course on both faces
    let szp = slab(o.z, d.z, -L.wh - 0.3, L.wh + 0.3);
    let tp = max(max(szp.x, sx.x), tlo);
    if (tp < min(szp.y, sx.y) && tp < (*h).t) {
      let kp = round((o.x + d.x * tp - L.ph) / L.P - 0.5);
      let stp = select(-1.0, 1.0, d.x > 0.0);
      for (var m = 0.0; m < 2.0; m += 1.0) {
        let xc = L.ph + (kp + 0.5 + m * stp) * L.P;
        boxL(o, d, slab(o.x, d.x, xc - 0.8, xc + 0.8), L.ybot, DECK_B - 0.8, -L.wh - 0.28, L.wh + 0.28, tlo, h, 8.0);
      }
      boxL(o, d, sx, DECK_B - 1.1, DECK_B - 0.8, L.wh - 0.1, L.wh + 0.24, tlo, h, 2.0);
      boxL(o, d, sx, DECK_B - 1.1, DECK_B - 0.8, -L.wh - 0.24, -L.wh + 0.1, tlo, h, 2.0);
    }
  } else {
    boxL(o, d, sx, L.ybot, DECK_B, -L.wh, L.wh, tlo, h, 1.0);
  }
  // deck + cornice (or stairway)
  if (L.stair > 0.0) { hitStairs(o, d, L, sx, tlo, h); }
  else { boxL(o, d, sx, DECK_B, 0.0, -L.wh - 0.45, L.wh + 0.45, tlo, h, 2.0); }
  // parapets (+ posts above every pier, only tested when the ray crosses the post band)
  let zi = L.wh - 0.15; let zo = L.wh + 0.35;
  let sy = slab(o.y, d.y, 0.0, POST_H + 0.8);
  for (var sd = -1.0; sd < 2.0; sd += 2.0) {
    let za = select(zi, -zo, sd < 0.0); let zb = select(zo, -zi, sd < 0.0);
    let sz = slab(o.z, d.z, za, zb);
    let te = max(max(max(sy.x, sz.x), sx.x), tlo); let tx = min(min(sy.y, sz.y), sx.y);
    if (te < tx && te < (*h).t) {
      if (L.gs == sd) {
        boxL(o, d, slab(o.x, d.x, L.x0, L.ga), 0.0, PAR_H, za, zb, tlo, h, 3.0);
        boxL(o, d, slab(o.x, d.x, L.gb, L.x1), 0.0, PAR_H, za, zb, tlo, h, 3.0);
      } else { boxL(o, d, sx, 0.0, PAR_H, za, zb, tlo, h, 3.0); }
      let pk = postK(L);
      let xe = o.x + d.x * te - pk * (o.y + d.y * te);
      let k = round((xe - L.ph) / L.P - 0.5);
      let st = select(-1.0, 1.0, d.x > 0.0);
      let zc = sd * (L.wh + 0.1);
      for (var m = 0.0; m < 2.0; m += 1.0) {
        let xc = L.ph + (k + 0.5 + m * st) * L.P;
        if (xc > L.x0 + 0.4 && xc < L.x1 - 0.4 && !(L.gs == sd && xc > L.ga - 0.4 && xc < L.gb + 0.4)) {
          boxS(o, d, vec3f(xc, 0.5 * (PAR_H + POST_H), zc), vec3f(0.3, 0.5 * (POST_H - PAR_H), 0.3), pk, tlo, h, 4.0);
          boxS(o, d, vec3f(xc, POST_H + 0.74, zc), vec3f(0.26, 0.05, 0.26), pk, tlo, h, 6.0);
          boxS(o, d, vec3f(xc, POST_H + 0.35, zc), vec3f(0.15, 0.34, 0.15), pk, tlo, h, 7.0);
        }
      }
    }
  }
}

// ---------------- scene trace ----------------
struct SHit { t: f32, n: vec3f, part: f32, f: i32, iz: i32, iy: i32, ybot: f32, landed: f32, s: f32 }
var<private> gH: SHit;

// pier depth below the deck at level iy: lands on the next deck (same gravity) or ends in mist
fn pierDepth(c: Col, iy: i32, s: f32, f: i32, fm: Fam) -> vec2f {
  if (f == 4) { return vec2f(3.6, 1.0); }
  let st = -i32(s);
  let hc = fm.hc;
  if (present(c, iy + st, fm.dens) && levS(c, iy + st, f, fm) == s) { return vec2f(hc, 1.0); }
  let depth = hc * (0.85 + 1.25 * levH(c, iy).x);
  if (depth > 2.0 * hc && present(c, iy + 2 * st, fm.dens) && levS(c, iy + 2 * st, f, fm) == s) { return vec2f(2.0 * hc, 1.0); }
  return vec2f(depth, 0.0);
}

fn traceFam(f: i32, ro: vec3f, rd: vec3f, tMin: f32, shadow: bool) {
  let fm = fam(f);
  let o = transpose(fm.B) * ro + fm.off;
  let d = transpose(fm.B) * rd;
  let wc = fm.wc; let hc = fm.hc;
  let dmaxdepth = 2.1 * hc;
  var iz = i32(floor((o.z + d.z * tMin) / wc));
  let stp = select(-1, 1, d.z > 0.0);
  let invz = 1.0 / select(d.z, 1e-9, abs(d.z) < 1e-9);
  var tc0 = tMin;
  for (var ci = 0; ci < 24; ci++) {
    let zb = (f32(iz) + select(0.0, 1.0, d.z > 0.0)) * wc;
    let tc1 = min((zb - o.z) * invz, DMAX);
    let tEnd = min(tc1, gH.t);
    let ca = colA(f, fm, iz);
    if (ca.dens > 0.0) {
      let sb = slab(o.z, d.z, ca.zc - ca.wh - 0.5, ca.zc + ca.wh + 0.5);
      let ta = max(sb.x, tc0); let tb = min(sb.y, tEnd);
      if (ta < tb) {
        let c = colB(fm, ca);
        let ya = o.y + d.y * ta; let yb = o.y + d.y * tb;
        let ylo = min(ya, yb) - dmaxdepth; let yhi = max(ya, yb) + dmaxdepth;
        let i0 = i32(ceil((ylo - c.yoff) / hc)); let i1 = i32(floor((yhi - c.yoff) / hc));
        let up = d.y > 0.0;
        let n = min(i1 - i0, 11);
        for (var k = 0; k <= n; k++) {
          let iy = select(i1 - k, i0 + k, up);
          if (!present(c, iy, fm.dens)) { continue; }
          let yd = c.yoff + f32(iy) * hc;
          let ls = levS(c, iy, f, fm);
          // cheap pre-test with the maximal extent
          var ym0 = yd - dmaxdepth; var ym1 = yd + POST_H + 0.8;
          if (ls < 0.0) { ym0 = yd - POST_H - 0.8; ym1 = yd + dmaxdepth; }
          let bym = slab(o.y, d.y, ym0, ym1);
          if (max(max(bym.x, sb.x), tMin) >= min(min(bym.y, sb.y), gH.t)) { continue; }
          let pd = pierDepth(c, iy, ls, f, fm);
          let depth = pd.x; var landed = pd.y;
          var yl0 = yd - depth; var yl1 = yd + POST_H + 0.8;
          if (ls < 0.0) { yl0 = yd - POST_H - 0.8; yl1 = yd + depth; }
          let by = slab(o.y, d.y, yl0, yl1);
          let bt0 = max(max(by.x, sb.x), tMin); let bt1 = min(by.y, sb.y);
          if (bt0 >= bt1 || bt0 >= gH.t) { continue; }
          let crown = 1.3 + 1.1 + 0.4 * c.P;
          var ko: KO;
          if (ls > 0.0) { ko = keepOut(f, c.zc, c.wh + 0.5, yd - crown, yd + POST_H, yd - depth, yd - crown, 1.0); }
          else { ko = keepOut(f, c.zc, c.wh + 0.5, yd - POST_H, yd + crown, yd + crown, yd + depth, -1.0); }
          if (ko.gone) { continue; }
          var ybot = -depth;
          if (ls > 0.0) { if (ko.lim > yd - depth) { ybot = ko.lim - yd; landed = 0.0; } }
          else { if (ko.lim < yd + depth) { ybot = yd - ko.lim; landed = 0.0; } }
          let lo = vec3f(o.x, ls * (o.y - yd), ls * (o.z - c.zc));
          let ld = vec3f(d.x, ls * d.y, ls * d.z);
          var lh = LH(gH.t, vec3f(0.0), 0.0);
          hitLane(lo, ld, laneGeo(c, iy, ybot, f), tMin, &lh);
          if (lh.part > 0.0) {
            gH = SHit(lh.t, lh.n, lh.part, f, iz, iy, ybot, landed, ls);
            if (shadow) { return; }
          }
        }
      }
    }
    if (tc1 >= gH.t || tc1 >= DMAX) { break; }
    tc0 = tc1;
    iz += stp;
  }
}

fn traceHeroes(ro: vec3f, rd: vec3f, tMin: f32, shadow: bool) {
  for (var i = 0; i < NH; i++) {
    let hr = hero(i);
    let o = transpose(hr.B) * (ro - hr.org);
    let d = transpose(hr.B) * rd;
    let by = slab(o.y, d.y, hr.L.ybot, POST_H + 0.8);
    let bz = slab(o.z, d.z, -hr.L.wh - 0.5, hr.L.wh + 0.5);
    let bx = slab(o.x, d.x, hr.L.x0, hr.L.x1);
    if (max(max(max(by.x, bz.x), bx.x), tMin) >= min(min(min(by.y, bz.y), bx.y), gH.t)) { continue; }
    var lh = LH(gH.t, vec3f(0.0), 0.0);
    hitLane(o, d, hr.L, tMin, &lh);
    if (lh.part > 0.0) {
      gH = SHit(lh.t, lh.n, lh.part, HERO0 + i, 0, 0, hr.L.ybot, hr.landed, 1.0);
      if (shadow) { return; }
    }
  }
}

// lane frame of a hit: world -> lane = transpose(B) * (p - org)
struct LRef { B: mat3x3f, org: vec3f, L: Lane, landed: f32, tint: f32, seed: f32 }
fn laneRef(h: SHit) -> LRef {
  if (h.f >= HERO0) {
    let hr = hero(h.f - HERO0);
    return LRef(hr.B, hr.org, hr.L, hr.landed, hr.tint, f32(h.f) * 3.7);
  }
  let fm = fam(h.f);
  let c = colP(h.f, fm, h.iz);
  let yd = c.yoff + f32(h.iy) * fm.hc;
  let Bl = mat3x3f(fm.B[0], fm.B[1] * h.s, fm.B[2] * h.s);
  let org = fm.B * (vec3f(0.0, yd, c.zc) - fm.off);
  return LRef(Bl, org, laneGeo(c, h.iy, h.ybot, h.f), h.landed, c.tint, c.sd.x * 1.3 + f32(h.iy) * 0.37 + f32(h.f));
}

// ---------------- atmosphere ----------------
fn sunL() -> vec3f { return normalize(SUN); }
fn mistCol(rd: vec3f) -> vec3f {
  let y = rd.y;
  var c = mix(MIST_MID, MIST_HI, pow(smoothstep(-0.05, 1.0, y), 0.75));
  c = mix(c, MIST_LO, pow(smoothstep(0.03, -0.4, y), 0.75));
  c = mix(c, vec3f(0.05, 0.08, 0.17), smoothstep(-0.6, -1.0, y));   // only straight down turns deep slate
  let s = max(dot(rd, sunL()), 0.0);
  c += vec3f(1.0, 0.74, 0.45) * (0.2 * pow(s, 4.0) + 0.4 * pow(s, 12.0) + 0.6 * pow(s, 90.0));
  return c;
}
// distance fog: near-clear within ~FOG_R, then SIG, thickening past 260 m so the march limit is invisible
fn fogG(t: f32) -> f32 { let e = max(t - 750.0, 0.0); return t - FOG_R * (1.0 - exp(-t / FOG_R)) + 0.0069 * e * e; }
fn fogT(t0: f32, t1: f32) -> f32 { return exp(-SIG * max(fogG(t1) - fogG(t0), 0.0)); }
fn erfA(x: f32) -> f32 { let x2 = x * x; return sign(x) * sqrt(1.0 - exp(-x2 * (1.2732 + 0.147 * x2) / (1.0 + 0.147 * x2))); }
// horizontal mist decks (gaussian in world y, patchy flowing coverage): returns (optical depth, brightness)
const NMD: i32 = 3;
fn mistDeck(i: i32) -> vec4f {        // y centre, half thickness, peak density, coverage seed
  switch i {
    case 0: { return vec4f(-95.0, 12.0, 0.012, 1.0); }
    case 1: { return vec4f(-170.0, 16.0, 0.02, 2.0); }
    default: { return vec4f(104.0, 10.0, 0.014, 3.0); }
  }
}
fn deckOD(ro: vec3f, rd: vec3f, t0: f32, t1: f32) -> vec2f {
  var od = 0.0; var lit = 0.0;
  for (var i = 0; i < NMD; i++) {
    let m = mistDeck(i);
    let u0 = (ro.y + rd.y * t0 - m.x) / m.y; let u1 = (ro.y + rd.y * t1 - m.x) / m.y;
    if (min(u0, u1) > 3.0 || max(u0, u1) < -3.0) { continue; }
    var g: f32;
    if (abs(u1 - u0) < 1e-3) { g = exp(-u0 * u0) * (t1 - t0); }
    else { g = 0.886227 * m.y * (erfA(u1) - erfA(u0)) / (rd.y + select(-1e-7, 1e-7, rd.y >= 0.0)); }
    // coverage sampled at the density-weighted centroid of the ray segment (continuous in every direction)
    let Lc = min(t1, t0 + 400.0) - t0;
    let kc = rd.y / m.y;
    let uL = u0 + kc * Lc;
    var sc = 0.5 * Lc;
    if (abs(kc * Lc) > 0.02) {
      let den = erfA(uL) - erfA(u0);
      if (abs(den) > 1e-6) { sc = ((exp(-u0 * u0) - exp(-uL * uL)) / (1.772454 * den) - u0) / kc; }
    }
    let tc = t0 + clamp(sc, 0.0, Lc);
    let q = (ro + rd * tc).xz * 0.0085 + vec2f(m.w * 7.3 + F.time * 0.006, m.w * 3.1 - F.time * 0.004);
    let cv = smoothstep(0.42, 0.78, noise2(q) * 0.6 + noise2(q * 2.9 + 5.0) * 0.4);
    let o = max(g, 0.0) * m.z * (0.08 + 0.92 * cv);
    od += o;
    lit += o * select(0.75, 1.15, ro.y > m.x);     // seen from above: the sunlit top of the deck
  }
  return vec2f(od, lit / max(od, 1e-6));
}
// abyss haze: exponential in depth below y=-70, constant under YM, so deep layers converge to mist (not to shadow)
fn hfogOD(ro: vec3f, rd: vec3f, t0: f32, t1: f32) -> f32 {
  let A = 0.0018; let H = 60.0; let Y0 = -70.0; let YM = -220.0;
  if (abs(rd.y) < 1e-4) { return A * exp(-(max(ro.y + rd.y * t0, YM) - Y0) / H) * (t1 - t0); }
  let tc = clamp((YM - ro.y) / rd.y, t0, t1);
  let ta0 = select(t0, tc, rd.y > 0.0); let ta1 = select(tc, t1, rd.y > 0.0);
  let ea = exp(-(max(ro.y + rd.y * ta0, YM) - Y0) / H); let eb = exp(-(max(ro.y + rd.y * ta1, YM) - Y0) / H);
  return max(A * H * (ea - eb) / rd.y, 0.0) + A * exp(-(YM - Y0) / H) * ((t1 - t0) - (ta1 - ta0));
}
// combined medium over [t0, t1]: x = transmittance, yzw = in-scatter
fn medium(ro: vec3f, rd: vec3f, t0: f32, t1: f32) -> vec4f {
  let odf = SIG * max(fogG(t1) - fogG(t0), 0.0) + hfogOD(ro, rd, t0, t1);
  let md = deckOD(ro, rd, t0, t1);
  let tot = odf + md.x;
  let T = exp(-tot);
  let mc = mistCol(rd);
  let dc = mix(MIST_MID * 1.1, vec3f(0.92, 0.88, 0.84), 0.45) * md.y + mc * 0.2;
  let col = (mc * odf + dc * md.x) / max(tot, 1e-6) * (1.0 - T);
  return vec4f(T, col);
}

// ---------------- shading ----------------
fn ambient(n: vec3f) -> vec3f {
  let up = vec3f(0.42, 0.48, 0.60); let side = vec3f(0.14, 0.19, 0.30); let dn = vec3f(0.03, 0.045, 0.09);
  return mix(mix(dn, side, smoothstep(-1.0, 0.0, n.y)), up, smoothstep(0.0, 1.0, n.y));
}
// box-filtered periodic line coverage: lines of width lw (fraction) at integer u; w = footprint in u units
fn lineCov(u: f32, w: f32, lw: f32) -> f32 {
  let a = u + 0.5 * w; let b = u - 0.5 * w;
  let i = (floor(a) + min(fract(a) / lw, 1.0) - floor(b) - min(fract(b) / lw, 1.0)) * lw / max(w, 1e-5);
  return clamp(mix(i, lw, smoothstep(0.35, 1.0, w)), 0.0, 1.0);
}
// any-hit shadow ray through all lanes; returns the occluder distance (1e9 = lit)
fn shadowDist(p: vec3f, l: vec3f, tmax: f32) -> f32 {
  let keep = gH;
  var ts = 1e9;
  gH = SHit(tmax, vec3f(0.0), 0.0, 0, 0, 0, 0.0, 0.0, 1.0);
  traceHeroes(p, l, 0.0, true);
  if (gH.part > 0.0) { ts = gH.t; }
  for (var f = 0; f < NF; f++) {
    if (ts < 1e8) { break; }
    gH = SHit(tmax, vec3f(0.0), 0.0, 0, 0, 0, 0.0, 0.0, 1.0);
    traceFam(f, p, l, 0.0, true);
    if (gH.part > 0.0) { ts = gH.t; }
  }
  gH = keep;
  return ts;
}

fn shadeHit(ro: vec3f, rd: vec3f, pix: vec2f) -> vec3f {
  let h = gH;
  let R = laneRef(h);
  let L = R.L;
  let pw = ro + rd * h.t;
  let lp = transpose(R.B) * (pw - R.org);
  var nl = h.n;
  let fp = h.t * F.pxAngle;
  let ndv = max(abs(dot(R.B * nl, rd)), 0.12);
  let fpf = fp / ndv;

  // lantern glass: warm emissive, brighter towards the flame
  if (h.part == 7.0) {
    let g = 1.0 - smoothstep(0.0, 0.34, abs(lp.y - POST_H - LANT_Y));
    return LANT_C * (2.5 + 9.0 * g * g);
  }
  // ---- albedo: warm limestone, per-lane tint, coursing, weathering ----
  var alb = mix(vec3f(0.78, 0.70, 0.58), vec3f(0.72, 0.68, 0.62), R.tint);
  if (h.part == 6.0) { alb = vec3f(0.07, 0.06, 0.05); }
  var cu = 0.0;
  let ch = 0.74;
  if (h.part == 5.0) {
    // exact steps: risers a little darker, worn nosings
    let rs = select(0.0, 1.0, nl.x < -0.5);
    alb *= 1.0 - 0.18 * rs;
    cu = lineCov(lp.z / 1.1, fpf / 1.1, 0.05) * 0.5;
  } else if (abs(nl.y) < 0.5) {
    // ashlar: courses of varying height (monotone warp), random stagger and block length per course
    let along = select(lp.z, lp.x, abs(nl.z) > 0.5);
    let yc = lp.y / ch + R.seed;
    let yw = yc + 0.17 * sin(yc * 2.0944) + 0.08 * sin(yc * 0.7854 + 1.3);
    let row = floor(yw);
    let hr = hh4(vec4f(row, R.seed, 0.7, 2.9));
    let bl = 1.1 + 1.0 * hr.x;
    let jx = along / bl + hr.y;
    let lod = 1.0 - smoothstep(0.08, 0.3, fpf);
    cu = max(lineCov(yw, fpf / ch, 0.06), lineCov(jx, fpf / bl, 0.045)) * 0.75;
    let bt = hh4(vec4f(row, floor(jx), R.seed, 1.0));
    alb *= (1.0 + (bt.x - 0.5) * 0.22 * lod) * mix(vec3f(1.0), vec3f(1.04, 1.0, 0.94), (bt.y - 0.5) * lod);
    alb *= 1.0 - 0.12 * smoothstep(0.55, 1.0, fract(yw)) * bt.z * lod;   // soiled lower lip of each block
    // archivolt: a ring of voussoirs (radial joints) framing every arch on the spandrel faces
    if (L.a > 0.0 && abs(nl.z) > 0.5) {
      let ka = round((lp.x - L.ph) / L.P);
      let ua = lp.x - L.ph - ka * L.P; let va = lp.y - L.ys;
      let ra = length(vec2f(ua, va));
      let rw = 0.9 + 0.03 * L.a;
      if (abs(ua) < 0.6 && va > 0.0 && ra > L.a - 0.05 && ra < L.a + rw + 0.6) {
        // keystone: taller, paler block at the crown
        let kh = rw + 0.6;
        cu = max(lineCov(ua / 1.2 + 0.5, fpf / 1.2, 0.05), lineCov((ra - L.a) / kh, fpf / kh, 0.04)) * 0.8;
        alb = mix(vec3f(0.78, 0.70, 0.58), vec3f(0.72, 0.68, 0.62), R.tint) * 1.14;
      } else if (va > -0.3 && ra < L.a + rw + 0.1) {
        let ang = atan2(ua, max(va, 0.0)) * (L.a + 0.5 * rw);
        let vw = 0.75;
        cu = max(lineCov(ang / vw + 0.5, fpf / vw, 0.07), lineCov((ra - L.a) / rw, fpf / rw, 0.06)) * 0.8;
        let vt = hh4(vec4f(ka, floor(ang / vw + 0.5), R.seed, 7.0));
        alb = mix(vec3f(0.78, 0.70, 0.58), vec3f(0.72, 0.68, 0.62), R.tint) * (1.06 + (vt.x - 0.5) * 0.14 * lod);
      } else if (va > 0.0) {
        // weathering streak below the scupper over each crown
        let sn = noise2(vec2f(ua * 2.3 + ka * 7.1, lp.y * 0.35));
        alb *= 1.0 - 0.26 * exp(-ua * ua / 0.3) * (0.5 + 0.5 * sn) * smoothstep(L.ys + L.a + rw, DECK_B - 0.8, lp.y + 1.5);
      }
    }
  } else if (L.stair > 0.0 && h.part == 2.0 && nl.y > 0.5) {
    // far stairway ramp: treads + risers faked by a normal blend with the filtered riser coverage
    let cp = sqrt(1.0 - L.stair * L.stair);
    let sl = STEP_R / L.stair;
    let rc = lineCov(lp.x / sl, fpf / sl, 0.45);
    nl = normalize(mix(vec3f(L.stair, cp, 0.0), vec3f(-cp, L.stair, 0.0), rc));
    alb *= 1.0 - 0.25 * rc;
  } else {
    // flagstones: rows across the deck, random length and stagger per row, per-slab tone, worn centre line
    let zr = lp.z / 1.3 + R.seed * 0.37;
    let row = floor(zr);
    let hr = hh4(vec4f(row, R.seed, 3.3, 0.9));
    let sl = 1.2 + 1.3 * hr.x;
    let jx = lp.x / sl + hr.y;
    let lod = 1.0 - smoothstep(0.08, 0.3, fpf);
    cu = max(lineCov(zr, fpf / 1.3, 0.04), lineCov(jx, fpf / sl, 0.03)) * 0.6;
    let bt = hh4(vec4f(row, floor(jx), R.seed, 5.0));
    alb *= (1.0 + (bt.x - 0.5) * 0.16 * lod) * mix(vec3f(1.0), vec3f(1.03, 1.0, 0.95), (bt.y - 0.5) * lod);
    if (nl.y > 0.5) {
      alb *= 1.0 + 0.07 * exp(-lp.z * lp.z / (0.18 * L.wh * L.wh));
      alb *= 1.0 - 0.1 * smoothstep(L.wh - 1.2, L.wh - 0.2, abs(lp.z));
    }
  }
  alb *= 1.0 - 0.3 * cu;
  // mottled weathering: broad stains + fine grain (fine octave fades with the footprint)
  let pj = select(vec2f(lp.x + lp.z, lp.y), lp.xz, abs(nl.y) > 0.5) + R.seed * 1.7;
  let mo = (noise2(pj * 0.42) - 0.5) * 0.16 + (noise2(pj * 2.1) - 0.5) * 0.1 * (1.0 - smoothstep(0.05, 0.25, fpf));
  alb *= 1.0 + mo;
  let nw = R.B * nl;
  let wfade = 1.0 - smoothstep(0.5, 3.0, fpf);
  let streak = noise2(vec2f((lp.x + lp.z) * 0.8, lp.y * 0.05 + R.seed));
  alb *= 1.0 - 0.25 * smoothstep(0.5, 0.85, streak) * wfade;
  let dmp = smoothstep(-3.0, -22.0, lp.y) * (0.55 + 0.45 * noise2(lp.xz * 0.12 + lp.y * 0.07));
  alb = mix(alb, alb * vec3f(0.62, 0.66, 0.62), dmp);
  if (R.landed > 0.5 && L.ybot < -10.0) {
    let mb = smoothstep(L.ybot + 7.0, L.ybot + 0.5, lp.y) * (0.6 + 0.4 * noise2(vec2f(lp.x + lp.z, lp.y) * 0.5));
    alb = mix(alb, alb * vec3f(0.5, 0.6, 0.42), mb);
  }

  // ---- lighting ----
  let sl = sunL();
  var dif = max(dot(nw, sl), 0.0);
  // faces seen edge-on become 1-3 px bright strips that crawl: pull them toward the shade value
  dif *= mix(0.4, 1.0, smoothstep(0.03, 0.2, abs(dot(nw, rd)))) * mix(1.0, 0.6, smoothstep(150.0, 450.0, h.t));
  if (dif > 0.0) {
    // cast shadows from every lane; far occluders are softened by the mist, far receivers get the mean
    let far = smoothstep(240.0, 320.0, h.t);
    var sh = 0.62;
    if (far < 1.0) { sh = mix(smoothstep(45.0, 100.0, shadowDist(pw + nw * 0.04, sl, 100.0)), 0.62, far); }
    dif *= sh;
  }
  var ao = 1.0;
  var bounce = 0.0;
  var sunc = SUN_C;
  if (h.part == 1.0 && abs(nl.z) < 0.5) {
    sunc = mix(SUN_C, vec3f(3.2, 3.15, 3.1), 0.55);   // light reaching the jambs is scattered: less saturated
    // barrel-vault intrados: light only creeps in near the faces, darkest deep inside, at the crown and springing
    let dz = smoothstep(0.0, 0.6 * L.wh, L.wh - abs(lp.z));
    dif *= mix(0.3, 0.05, dz);
    let va = clamp((lp.y - L.ys) / max(L.a, 1.0), 0.0, 1.0);
    ao = mix(0.75, 0.32, dz) * (1.0 - 0.3 * smoothstep(0.75, 1.0, va)) * (0.8 + 0.2 * smoothstep(0.0, 0.25, va));
    bounce = max(-nl.y, 0.0) * 0.5 + 0.25;
  }
  if (abs(nl.z) > 0.5 && lp.y < DECK_B) { ao *= mix(0.7, 1.0, smoothstep(-0.2, -2.0, lp.y - DECK_B)); }
  if (h.part == 2.0 && nl.y > 0.5) { ao *= mix(0.7, 1.0, smoothstep(0.0, 1.0, L.wh - 0.15 - abs(lp.z))); }
  let amb = ambient(nw) * ao;
  var col = alb * (sunc * dif + amb + portalLight(pw, nw) * ao + vec3f(0.16, 0.12, 0.08) * bounce * ao);
  // lantern pools: nearest posts on each side (invisible beyond ~180 m)
  for (var sd = -1.0; sd < select(2.0, -2.0, h.t > 180.0); sd += 2.0) {
    let k = round((lp.x - L.ph) / L.P - 0.5);
    for (var m = -1.0; m < 1.5; m += 1.0) {
      let lpos = vec3f(L.ph + (k + 0.5 + m) * L.P + postK(L) * (POST_H + LANT_Y), POST_H + LANT_Y, sd * (L.wh + 0.1));
      let dv = lpos - lp;
      let r2 = dot(dv, dv);
      col += alb * LANT_C * (6.0 * max(dot(nl, dv * inverseSqrt(r2 + 1e-4)), 0.0) / (r2 + 2.0));
    }
  }
  // analytic edge AA on the spandrel faces: blend the last pixel before an arch opening toward what lies
  // past the edge (the shaded intrados if the ray runs into the wall, else the mist beyond)
  if (L.a > 0.0 && abs(nl.z) > 0.5 && lp.y < DECK_B - 0.05) {
    let ka = round((lp.x - L.ph) / L.P);
    let ua = lp.x - L.ph - ka * L.P; let va = lp.y - L.ys;
    var sd = abs(ua) - L.a; var g = vec2f(sign(ua), 0.0);
    if (va > 0.0) { let ra = length(vec2f(ua, va)); sd = ra - L.a; g = vec2f(ua, va) / max(ra, 1e-4); }
    let cov = clamp(0.5 + sd / fpf, 0.5, 1.0);
    if (cov < 1.0) {
      let rl = transpose(R.B) * rd;
      var behind = mistCol(rd);
      if (dot(rl.xy, g) > 0.0) { behind = alb * (ambient(R.B * vec3f(-g, 0.0)) * 0.55 + SUN_C * 0.03); }
      col = mix(behind, col, cov);
    }
  }
  // dissolving pier ends (mist swallows them)
  let dlen = min(0.3 * abs(L.ybot), 30.0);
  if (R.landed < 0.5 && lp.y < L.ybot + 2.3 * dlen) {
    let wisp = fbm3(pw * 0.06 + vec3f(F.time * 0.05, -F.time * 0.03, 0.0), 3) - 0.5;
    let dl = smoothstep(L.ybot, L.ybot + dlen, lp.y + wisp * dlen * 0.7);
    // fade to what the empty abyss shows along this ray (mist + decks behind), not to the bare sky colour
    let mb = medium(ro, rd, h.t, DMAX);
    col = mix(mistCol(rd) * mb.x + mb.yzw, col, dl * dl);
  }
  return col;
}

// ---------------- dimRender ----------------
fn dimRender(ro: vec3f, rd: vec3f, tMin: f32, tMax: f32, pix: vec2f) -> Out {
  gH = SHit(min(tMax, DMAX), vec3f(0.0), 0.0, 0, 0, 0, 0.0, 0.0, 1.0);
  traceHeroes(ro, rd, tMin, false);
  for (var f = 0; f < NF; f++) { traceFam(f, ro, rd, tMin, false); }
  var o: Out;
  let hit = gH.part > 0.0;
  let tEnd = select(min(tMax, DMAX), gH.t, hit);
  let md = medium(ro, rd, tMin, tEnd);
  let T = md.x;
  let fogIn = md.yzw;
  if (hit) {
    o.col = shadeHit(ro, rd, pix) * T + fogIn;
    o.trans = 0.0; o.dist = gH.t;
  } else if (tMax < FAR) {
    o.col = fogIn; o.trans = T; o.dist = tMax;
  } else {
    o.col = mistCol(rd) * T + fogIn; o.trans = 0.0; o.dist = FAR;
  }
  return o;
}

// ---------------- particles ----------------
// id ranges: family lanterns | hero lanterns | walkers | waterfalls | birds | sky-lanterns | motes
const LC: u32 = 9u;      // columns
const LL: u32 = 11u;     // levels
const LK: u32 = 20u;     // lanterns along the lane (per side)
const NLANT: u32 = 5u * LC * LL * LK * 2u * 2u;   // x2 sides, x2 core + mist halo
const HLK: u32 = 40u;    // hero lanterns per side
const NHL: u32 = NHU * HLK * 2u * 2u;
const WK: u32 = 10u;     // walker slots per lane and direction
const NWL: u32 = 5u * 3u * 5u + NHU;               // lanes that carry walkers / waterfalls
const WS: u32 = 24u;     // streaks per waterfall
const NWF: u32 = NWL * 3u * WS;                   // 3 blocks per lane
const NBIRD: u32 = 16u * 32u * 2u;
const NSKY: u32 = 320u * 2u;
const P0: u32 = NLANT + NHL;
const P1: u32 = P0 + NWL * 2u * WK * 2u;
const P2: u32 = P1 + NWF;
const P3: u32 = P2 + NBIRD;
const P4: u32 = P3 + NSKY;

// sub-pixel sprites keep their energy but the engine does not thin their alpha: do it here
fn pxCov(p: vec3f, size: f32) -> f32 {
  let z = max(dot(p - F.cam, F.fwd), 0.05);
  let r = size / (z * F.pxAngle) / 1.3;
  return min(r * r, 1.0);
}

// the engine divides col (not alpha) by the streak's capsule area: undo it for occluding streaks
fn streakK(p: vec3f, size: f32, vel: vec3f) -> f32 {
  let fp = max(dot(p - F.cam, F.fwd), 0.05) * F.pxAngle;
  let r = max(size, 1.3 * fp);
  let L = length(vec2f(dot(vel, F.right), dot(vel, F.up)));
  return 1.0 + 1.674 * 0.5 * L / r;
}

// lantern flame (small hot core) or its glow sphere in the mist (large, faint); flicker is slow and smooth
fn lanternSprite(wp: vec3f, seed: u32, halo: bool) -> Particle {
  var p: Particle;
  let dist = length(wp - F.cam);
  let fade = 1.0 - smoothstep(200.0, 270.0, dist);
  let lh = hu(seed);
  let ph = uf(lh) * 30.0; let fr = 1.3 + 1.7 * uf(hu(lh));
  let fl = 0.86 + 0.08 * sin(F.time * fr + ph) + 0.06 * sin(F.time * fr * 2.37 + ph * 1.7);
  let on = select(1.0, 0.0, uf(hu(lh + 7u)) < 0.08);
  let e = fl * on * fade * fogT(0.0, dist);
  p.pos = wp;
  if (halo) {
    p.size = 2.2;
    p.col = vec3f(1.0, 0.62, 0.32) * (0.3 * e);
  } else {
    p.size = 0.16;
    p.col = LANT_C * (14.0 * e);
  }
  p.alpha = 0.0; p.vel = vec3f(0.0); p.soft = 0.0;
  return p;
}

// a lane near the camera in its own frame (gravity folded into B): family lanes or heroes
struct PL { B: mat3x3f, org: vec3f, ph: f32, P: f32, wh: f32, x0: f32, x1: f32, cx: f32, seed: f32, ok: bool }
fn pLane(li: u32) -> PL {
  var q: PL; q.ok = false;
  if (li >= 75u) {
    let i = i32(li - 75u);
    if (i >= NH) { return q; }
    let hr = hero(i);
    if (hr.L.stair > 0.0) { return q; }
    q.B = hr.B; q.org = hr.org; q.ph = hr.L.ph; q.P = hr.L.P; q.wh = hr.L.wh; q.x0 = hr.L.x0; q.x1 = hr.L.x1;
    q.seed = f32(i) * 3.7 + 100.0;
  } else {
    var r = li;
    let dl = i32(r % 5u) - 2; r /= 5u;
    let dc = i32(r % 3u) - 1; r /= 3u;
    let f = i32(r);
    let fm = fam(f);
    let cf = transpose(fm.B) * F.cam + fm.off;
    let iz = i32(floor(cf.z / fm.wc)) + dc;
    let c = colP(f, fm, iz);
    if (c.dens <= 0.0) { return q; }
    let iy = i32(round((cf.y - c.yoff) / fm.hc)) + dl;
    if (!present(c, iy, fm.dens)) { return q; }
    let yd = c.yoff + f32(iy) * fm.hc;
    let crown = 1.3 + 1.1 + 0.4 * c.P;
    let ls = levS(c, iy, f, fm);
    var ko: KO;
    if (ls > 0.0) { ko = keepOut(f, c.zc, c.wh + 0.5, yd - crown, yd + POST_H, yd - 1.0, yd - crown, 1.0); }
    else { ko = keepOut(f, c.zc, c.wh + 0.5, yd - POST_H, yd + crown, yd + crown, yd + 1.0, -1.0); }
    if (ko.gone) { return q; }
    q.B = mat3x3f(fm.B[0], fm.B[1] * ls, fm.B[2] * ls);
    q.org = fm.B * (vec3f(0.0, yd, c.zc) - fm.off);
    q.ph = c.ph; q.P = levP(c, iy); q.wh = c.wh; q.x0 = -1e6; q.x1 = 1e6;
    q.seed = levH(c, iy).z * 977.0 + f32(f);
  }
  q.cx = dot(F.cam - q.org, q.B[0]);
  q.ok = true;
  return q;
}

fn dimParticle(id: u32) -> Particle {
  var p: Particle;
  p.size = 0.0; p.col = vec3f(0.0); p.alpha = 0.0; p.vel = vec3f(0.0); p.soft = 0.0; p.pos = F.cam;
  if (id < NLANT) {
    var r = id;
    let halo = (r & 1u) == 1u; r /= 2u;
    let side = f32(r % 2u) * 2.0 - 1.0; r /= 2u;
    let dk = i32(r % LK) - i32(LK / 2u); r /= LK;
    let dl = i32(r % LL) - i32(LL / 2u); r /= LL;
    let dc = i32(r % LC) - i32(LC / 2u); r /= LC;
    let f = i32(r);
    let fm = fam(f);
    let cf = transpose(fm.B) * F.cam + fm.off;
    let iz = i32(floor(cf.z / fm.wc)) + dc;
    let c = colP(f, fm, iz);
    if (c.dens <= 0.0) { return p; }
    let iy = i32(round((cf.y - c.yoff) / fm.hc)) + dl;
    if (!present(c, iy, fm.dens)) { return p; }
    let yd = c.yoff + f32(iy) * fm.hc;
    let crown = 1.3 + 1.1 + 0.4 * c.P;
    let ls = levS(c, iy, f, fm);
    var ko: KO;
    if (ls > 0.0) { ko = keepOut(f, c.zc, c.wh + 0.5, yd - crown, yd + POST_H, yd - 1.0, yd - crown, 1.0); }
    else { ko = keepOut(f, c.zc, c.wh + 0.5, yd - POST_H, yd + crown, yd + crown, yd + 1.0, -1.0); }
    if (ko.gone) { return p; }
    let lP = levP(c, iy);
    let k = round((cf.x - c.ph) / lP - 0.5) + f32(dk);
    let lx = c.ph + (k + 0.5) * lP + select(0.0, 0.508 * (POST_H + LANT_Y), f == 4);
    let lpos = vec3f(lx, ls * (POST_H + LANT_Y), ls * side * (c.wh + 0.1)) + vec3f(0.0, yd, c.zc);
    return lanternSprite(fm.B * (lpos - fm.off), u32(levH(c, iy).z * 16777216.0) ^ (u32(k + 4096.0) * 0x9E3779B9u) ^ u32(side + 2.0), halo);
  }
  if (id < P0) {
    var r = id - NLANT;
    let halo = (r & 1u) == 1u; r /= 2u;
    let side = f32(r % 2u) * 2.0 - 1.0; r /= 2u;
    let dk = i32(r % HLK) - i32(HLK / 2u); r /= HLK;
    let i = i32(r);
    if (i >= NH) { return p; }
    let hr = hero(i);
    let cl = transpose(hr.B) * (F.cam - hr.org);
    let k = round((cl.x - hr.L.ph) / hr.L.P - 0.5) + f32(dk);
    let lx = hr.L.ph + (k + 0.5) * hr.L.P;
    if (lx < hr.L.x0 + 0.4 || lx > hr.L.x1 - 0.4) { return p; }
    let wp = hr.org + hr.B * vec3f(lx + postK(hr.L) * (POST_H + LANT_Y), POST_H + LANT_Y, side * (hr.L.wh + 0.1));
    return lanternSprite(wp, u32(i * 977 + 13) ^ (u32(k + 4096.0) * 0x9E3779B9u) ^ u32(side + 2.0), halo);
  }
  if (id < P1) {
    // walkers: small carried lights strolling along the decks, both directions, on every gravity
    var r = id - P0;
    let refl = (r & 1u) == 1u; r = r >> 1u;
    let dk = f32(r % WK) - f32(WK / 2u); r /= WK;
    let dir = f32(r % 2u) * 2.0 - 1.0; r /= 2u;
    let q = pLane(r);
    if (!q.ok) { return p; }
    let hs = hh4(vec4f(q.seed, dir, 2.3, 7.7));
    let v = dir * (1.0 + 0.5 * hs.x);
    let S = 26.0 + 20.0 * hs.y;
    let xm = q.cx - v * F.time;
    let k = floor(xm / S) + dk;
    let hk = hh4(vec4f(k, q.seed, dir, 1.9));
    if (hk.x > 0.42) { return p; }
    let x = (k + 0.2 + 0.6 * hk.y) * S + v * F.time;
    if (x < q.x0 + 1.0 || x > q.x1 - 1.0) { return p; }
    let bob = 0.04 * sin(F.time * 7.0 * (1.0 + 0.1 * hk.z) + hk.w * 6.0);
    let lz = dir * (0.25 + 0.45 * hk.z) * q.wh;
    let wp = q.org + q.B * vec3f(x, 1.05 + bob, lz);
    let dist = length(wp - F.cam);
    let fade = 1.0 - smoothstep(130.0, 200.0, dist);
    let e = fade * fogT(0.0, dist);
    if (refl) {
      // warm glint on the flagstones under the lamp, stretched toward the viewer
      let cl = (F.cam - q.org) * q.B;
      var dv = vec2f(cl.x - x, cl.z - lz);
      dv = dv * inverseSqrt(max(dot(dv, dv), 1e-4));
      p.pos = q.org + q.B * vec3f(x + dv.x * 0.45, 0.03, lz + dv.y * 0.45);
      p.size = 0.12;
      p.vel = q.B * vec3f(dv.x, 0.0, dv.y) * 0.9;
      p.col = vec3f(1.0, 0.6, 0.3) * (3.0 * e);
    } else {
      p.pos = wp; p.size = 0.13;
      p.col = vec3f(1.0, 0.70, 0.40) * (17.0 * e);
    }
    return p;
  }
  if (id < P2) {
    // waterfalls: thin sheets spilling from scuppers under the cornice, falling along local gravity
    var r = id - P1;
    let j = r % WS; r /= WS;
    let db = f32(r % 3u) - 1.0; r /= 3u;
    let q = pLane(r);
    if (!q.ok) { return p; }
    let hero = r >= 75u;
    let nb = select(7.0, 3.0, hero);
    let BL = nb * q.P;
    let b = floor(q.cx / BL) + db;
    let hb = hh4(vec4f(b, q.seed, 4.1, 0.3));
    if (hb.x > select(0.55, 1.0, hero)) { return p; }
    let x = q.ph + (round((b * BL - q.ph) / q.P) + floor(hb.y * (nb - 0.01))) * q.P;
    if (x < q.x0 + 2.0 || x > q.x1 - 2.0) { return p; }
    var side = select(-1.0, 1.0, hb.z > 0.5);
    if (hero) { side = select(-1.0, 1.0, fract(b * 0.5) > 0.25); }
    // 4 threads across the sheet, 6 evenly phased streaks each: continuous near the spout, breaking into spray
    let rib = j < 6u;
    let jj = max(j, 6u) - 6u;
    let col = f32(jj % 5u); let sj = f32(jj / 5u);
    let hj = hh4(vec4f(f32(j), b, q.seed, 2.2));
    let Tf = 3.6;
    var tau = fract(F.time / Tf + (sj + 0.4 * hj.x) / 4.0 + col * 0.37) * Tf;
    if (rib) { tau = 0.2 + 0.26 * f32(j); }
    let d = 4.9 * tau * tau;
    let vs = 9.8 * tau;
    let wsh = 0.45 + 0.5 * hb.w;
    var ox = ((col - 2.0) / 2.0 + 0.4 * (hj.y - 0.5)) * wsh * 1.6 * (1.0 + 0.05 * d);
    if (rib) { ox = 0.0; }
    let oz = side * (q.wh + 0.7 + 0.8 * tau + 0.1 * d * (hj.z - 0.3));
    let wp = q.org + q.B * vec3f(x + ox, -0.75 - d, oz);
    let dist = length(wp - F.cam);
    let u = tau / Tf;
    let fade = (1.0 - smoothstep(140.0, 200.0, dist)) * (1.0 - smoothstep(0.55, 1.0, u)) * smoothstep(0.0, 0.05, u);
    p.pos = wp;
    p.size = 0.2 + 2.2 * u * u;
    p.vel = q.B * vec3f(0.0, -(1.0 + 1.0 * vs), side * 0.8) * (0.5 - 0.4 * u);   // streaks round off into mist puffs
    let lit = vec3f(0.78, 0.82, 0.88) + SUN_C * 0.12;
    var a = (0.12 + 0.1 * hj.w - 0.1 * u) * fade;
    if (rib) {
      p.size = wsh * 1.7 + 0.1 * f32(j);   // one wide sheet that covers the threads
      p.vel = q.B * vec3f(0.0, -(0.6 + 3.2 * tau), side * 0.5);
      a = (0.21 - 0.028 * f32(j)) * fade;
    }
    // never thinner than ~2.4 px: a distant fall widens into a faint veil (same energy) instead of a scratch
    let fpx = max(dot(wp - F.cam, F.fwd), 0.05) * F.pxAngle;
    let s0 = p.size;
    p.size = max(s0, 1.2 * fpx);
    a *= s0 / p.size;
    p.alpha = a * pxCov(wp, p.size);   // the engine already thins col by the same factor
    p.col = mix(mistCol(normalize(wp - F.cam)), lit, fogT(0.0, dist)) * (a * streakK(wp, p.size, p.vel));
    return p;
  }
  if (id < P3) {
    // birds: slow flocks of dark swifts, two flapping wing streaks each
    var r = id - P2;
    let wing = f32(r & 1u) * 2.0 - 1.0; r /= 2u;
    let bi = r % 32u; let fi = r / 32u;
    let hf = hash33(vec3f(f32(fi), 11.0, 5.0));
    let ang = hf.x * 6.2832;
    let fdir = vec3f(cos(ang), 0.05 * sin(F.time * 0.2 + hf.y * 6.0), sin(ang));
    let box = 380.0;
    var ctr = wrapNear(hf * box + fdir * (7.0 * F.time), box);
    var fd = fdir;
    if (fi == 0u) {
      // one resident flock wheels slowly over the stairway junction (always somewhere near the still view)
      let w = F.time * 0.3;
      ctr = vec3f(-30.0, 41.0, 350.0) + vec3f(22.0 * cos(w), 2.5 * sin(w * 1.7), 14.0 * sin(w));
      fd = normalize(vec3f(-sin(w) * 22.0, 0.0, cos(w) * 14.0));
    }
    let hb = hash33(vec3f(f32(bi), f32(fi), 17.0));
    let sw = F.time * (0.1 + 0.05 * hb.x) + hb.y * 6.2832;
    let off = vec3f((hb.x - 0.5) * 34.0 + 5.0 * sin(sw), (hb.y - 0.5) * 9.0 + 2.0 * sin(sw * 1.3), (hb.z - 0.5) * 34.0 + 5.0 * cos(sw));
    let body = ctr + off;
    let rt = normalize(vec3f(-fd.z, 0.0, fd.x));
    let glide = smoothstep(0.2, 0.6, sin(F.time * 0.35 + hb.z * 6.0));
    let flap = sin(F.time * 13.0 + hb.x * 40.0) * (1.0 - glide) + 0.25 * glide;
    let wv = rt * (wing * 0.5) + vec3f(0.0, 0.34 * flap, 0.0) - fd * 0.1;
    let wp = body + 0.5 * wv;
    let dist = length(wp - F.cam);
    let fade = 1.0 - smoothstep(120.0, 185.0, dist);
    p.pos = wp; p.vel = wv; p.size = 0.1;
    let a = 0.9 * fade;
    p.alpha = a * pxCov(wp, 0.1);
    p.col = mix(mistCol(normalize(wp - F.cam)), vec3f(0.07, 0.07, 0.08), fogT(0.0, dist)) * (a * streakK(wp, 0.1, wv));
    return p;
  }
  if (id < P4) {
    // sky-lanterns: paper lanterns rising slowly through the mist (warm body + soft glow)
    var r = id - P3;
    let halo = (r & 1u) == 1u; r /= 2u;
    let h = hash33(vec3f(f32(r), 23.0, 9.0));
    let box = 420.0;
    let rise = vec3f(1.5 * sin(F.time * 0.21 + h.x * 6.0), (1.1 + 0.6 * h.y) * F.time, 1.5 * cos(F.time * 0.17 + h.z * 6.0));
    let wp = wrapNear(h * box + rise + vec3f(F.time * 0.6, 0.0, 0.0), box);
    let dist = length(wp - F.cam);
    let fade = (1.0 - smoothstep(box * 0.3, box * 0.47, dist)) * fogT(0.0, dist);
    let fl = 0.85 + 0.15 * sin(F.time * (2.0 + h.y) + h.z * 20.0);
    p.pos = wp;
    if (halo) { p.size = 2.6; p.col = vec3f(1.0, 0.5, 0.2) * (0.35 * fade * fl); }
    else { p.size = 0.32; p.col = vec3f(1.0, 0.45, 0.14) * (7.0 * fade * fl); p.soft = 0.6; }
    return p;
  }
  // motes
  let h = hash33(vec3f(f32(id), 3.0, 1.0));
  let box = 70.0;
  let drift = vec3f(sin(F.time * 0.11 + h.x * 6.0) * 3.0, F.time * (0.15 + h.y * 0.25), cos(F.time * 0.09 + h.z * 6.0) * 3.0);
  p.pos = wrapNear(h * box + drift, box);
  let fade = 1.0 - smoothstep(box * 0.3, box * 0.48, length(p.pos - F.cam));
  p.size = 0.025;
  p.col = vec3f(0.55, 0.6, 0.65) * (0.6 * fade);
  return p;
}
