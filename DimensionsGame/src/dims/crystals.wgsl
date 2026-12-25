// ===== crystals.wgsl — CRYSTALS: a geode the size of a mountain range =====
// Analytic renderer: black mirror lake (plane), druzy/agate vault (heightfield, short Lipschitz march),
// 2D DDA over 80 m xz cells holding hashed clusters of hexagonal quartz crystals (exact convex-polyhedron
// clipping: 3 side slabs + 6 tip planes + base), hand-placed hero beams / levitating shards.
// Crystals: Fresnel reflection of a high-contrast environment, refraction through the exact chord,
// Beer-Lambert tint, analytic core glow + travelling pulses, dispersion of bright sources, ONE secondary
// traversal behind refractive crystals and in the lake. Mist: height fog with analytic ellipsoid halos.

const LAKE_Y: f32 = -38.0;
const DBG = array<f32, 5>(1.0, 1.0, 1.0, 1.0, 1.0);   // debug weights: refl, sheen, interior, transmit, edge
const CS: f32 = 100.0;           // cluster cell size (m)
const NCELL: i32 = 36;           // max DDA cells (primary)
const NCELL2: i32 = 9;          // max DDA cells (secondary rays)

const C_AME = vec3f(0.78, 0.30, 1.00);
const C_MAG = vec3f(1.00, 0.28, 0.72);
const C_AQU = vec3f(0.18, 0.86, 0.95);
const C_CIT = vec3f(1.00, 0.66, 0.20);
const C_ICE = vec3f(0.82, 0.90, 1.00);

const MIST = vec3f(0.020, 0.011, 0.040);
const FOG_K0: f32 = 0.0068;
const FOG_HS: f32 = 60.0;
const FOG_KMIN: f32 = 0.0015;
const FOG_FAR: f32 = 0.005;          // extra haze beyond 900 m (no visible far limit)

// tour path as a uniform-z table (z = -80 .. 720 step 20) of (x, y), sampled from the engine's spline
const ZTAB = array<vec2f, 41>(vec2f(0.0, 0.0), vec2f(0.0, 0.0), vec2f(0.0, 0.0), vec2f(0.0, 0.0), vec2f(0.0, 0.0), vec2f(0.5, 0.3), vec2f(1.1, 0.6), vec2f(0.0, 0.0), vec2f(-3.4, -1.9), vec2f(-8.3, -4.6), vec2f(-13.5, -7.6), vec2f(-18.2, -10.6), vec2f(-21.7, -13.5), vec2f(-25.2, -16.7), vec2f(-28.4, -20.0), vec2f(-30.5, -23.1), vec2f(-30.8, -25.3), vec2f(-28.4, -26.4), vec2f(-22.8, -26.8), vec2f(-15.1, -26.2), vec2f(-6.4, -24.4), vec2f(2.2, -21.0), vec2f(12.5, -15.4), vec2f(24.0, -8.2), vec2f(34.0, -0.1), vec2f(40.0, 8.0), vec2f(40.8, 16.5), vec2f(38.1, 25.6), vec2f(33.9, 34.5), vec2f(30.0, 42.0), vec2f(26.5, 47.8), vec2f(22.7, 52.1), vec2f(20.0, 55.0), vec2f(19.3, 55.9), vec2f(19.6, 55.5), vec2f(20.0, 55.0), vec2f(20.0, 55.0), vec2f(20.0, 55.0), vec2f(20.0, 55.0), vec2f(20.0, 55.0), vec2f(20.0, 55.0));

const HXD = array<vec2f, 6>(vec2f(1.0, 0.0), vec2f(0.5, 0.8660254), vec2f(-0.5, 0.8660254),
                            vec2f(-1.0, 0.0), vec2f(-0.5, -0.8660254), vec2f(0.5, -0.8660254));

struct Cry { b: vec3f, r: f32, a: vec3f, H: f32, u: vec3f, ht: f32, col: vec3f, glow: f32, seed: f32, dbl: f32 }
struct Clu { c: vec2f, R: f32, H: f32, r: f32, ht: f32, base: f32, dir: f32, n: i32, col: vec3f, glow: f32,
             seed: f32, Rh: f32, ylo: f32, yhi: f32 }
struct CH { tn: f32, tf: f32, nn: vec3f, nf: vec3f }
struct Hit { t: f32, kind: i32, cell: vec2f, sub: i32, glow: vec3f }

// ---------------------------------------------------------------- utilities
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn fogOD(ro: vec3f, rd: vec3f, t0: f32, t1: f32) -> f32 {
  let k = FOG_K0 * exp(clamp(-(ro.y - LAKE_Y) / FOG_HS, -60.0, 60.0));
  let b = rd.y / FOG_HS;
  var h = k * (t1 - t0);
  if (abs(b) > 1e-6) { h = k * (exp(clamp(-b * t0, -60.0, 60.0)) - exp(clamp(-b * t1, -60.0, 60.0))) / b; }
  return max(h, 0.0) + FOG_KMIN * (t1 - t0) + FOG_FAR * (max(t1 - 900.0, 0.0) - max(t0 - 900.0, 0.0));
}
// path clearance: x = approx. xz distance to the tour path (incl. both portal tubes), y = path height there
fn pathNear(q: vec2f) -> vec2f {
  let u = (q.y + 80.0) / 20.0;
  if (u < -2.0 || u > 42.0) { return vec2f(1e9, 0.0); }
  let i = clamp(i32(floor(u)), 0, 39);
  let f = clamp(u - f32(i), 0.0, 1.0);
  let a = ZTAB[i]; let b = ZTAB[i + 1];
  let s = (b.x - a.x) / 20.0;
  let dz = max(max(-80.0 - q.y, q.y - 720.0), 0.0);
  let dx = abs(q.x - mix(a.x, b.x, f)) * inverseSqrt(1.0 + s * s);
  return vec2f(sqrt(dx * dx + dz * dz), mix(a.y, b.y, f));
}

// ---------------------------------------------------------------- vault (heightfield ceiling)
fn hallness(q: vec2f) -> f32 { return smoothstep(90.0, 520.0, q.y - 0.25 * q.x); }
fn ceilBase(q: vec2f) -> f32 { return 132.0 + 180.0 * hallness(q); }
fn ceilAmp(q: vec2f) -> f32 { return 26.0 + 34.0 * hallness(q); }
fn ceilH(q: vec2f) -> f32 {
  // domes + ribs from warped sine products (cheap, smooth, incommensurate -> no visible period)
  let p1 = q * 0.0042;
  let a = sin(p1.x + 1.7 + 0.9 * sin(p1.y * 0.83 + 0.4)) * sin(p1.y * 1.13 + 0.3 + 0.7 * sin(p1.x * 0.71));
  let p2 = q * 0.0135;
  let b = sin(p2.x * 0.9 + p2.y * 0.45 + 2.0 * sin(p2.y * 0.37 + 1.1)) * sin(p2.y * 1.05 - p2.x * 0.3 + 1.3);
  return ceilBase(q) + ceilAmp(q) * a + 22.0 * b;
}
fn vaultMarch(ro: vec3f, rd: vec3f, t0: f32, t1: f32, nstep: i32) -> f32 {
  // only rays that climb above the lowest possible vault can hit it
  var ts = t1;
  let yLow = 70.0;
  if (ro.y + rd.y * t0 >= yLow) { ts = t0; }
  else if (rd.y > 1e-5) { ts = (yLow - ro.y) / rd.y; }
  ts = max(ts, t0);
  if (ts >= t1) { return FAR; }
  let lxz = length(rd.xz);
  var t = ts; var tp = ts; var fq = 0.0;
  for (var i = 0; i < nstep; i++) {
    let p = ro + rd * t;
    let f = ceilH(p.xz) - p.y;
    if (f < 0.0) {
      var a = tp; var b = t;
      for (var k = 0; k < 6; k++) {
        let m = 0.5 * (a + b); let pm = ro + rd * m;
        if (ceilH(pm.xz) - pm.y < 0.0) { b = m; } else { a = m; }
      }
      return b;
    }
    let G = 1.5;
    // Lipschitz-safe step, accelerated by a secant estimate on smooth stretches (capped at 3x)
    let lip = max(f / (G * lxz + max(rd.y, 0.0) + 1e-3) * 0.95, 0.4 + 0.003 * t);
    var st = lip;
    if (i > 0) {
      let sl = (f - fq) / max(t - tp, 1e-3);
      if (sl < 0.0) { st = clamp(-0.9 * f / sl, lip, 3.0 * lip); }
    }
    fq = f; tp = t; t += st;
    if (t > t1) { break; }
  }
  if (fq < 6.0 && tp < t1) { return tp; }
  return FAR;
}
fn vaultNormal(p: vec3f, e: f32) -> vec3f {
  let h0 = ceilH(p.xz);
  let hx = ceilH(p.xz + vec2f(e, 0.0)); let hz = ceilH(p.xz + vec2f(0.0, e));
  return normalize(vec3f(hx - h0, -e, hz - h0));
}

// ---------------------------------------------------------------- crystals: geometry
// family colour from a low-frequency mineral field + per-cluster hash
fn famCol(q: vec2f, h: f32, h2: f32) -> vec3f {
  let f = sin(q.x * 0.0041 + 1.3 + 0.8 * sin(q.y * 0.0023)) * sin(q.y * 0.0033 + 0.4);
  var c = mix(C_AME, C_MAG, smoothstep(0.35, 0.75, h2) * 0.6);
  if (f > 0.35 && h < 0.8) { c = C_AQU; }
  if (h > 0.955) { c = C_CIT; }
  if (h < 0.09) { c = C_ICE; }
  return c;
}
fn floorClu(ci: vec2f) -> Clu {
  var cl: Clu; cl.n = 0;
  // hand-tuned hero clusters: the still's amethyst giant, and three gate spires around the OUT portal
  var hc = vec4f(0.0); var hr = vec4f(0.0); var hcol = C_AME;
  if (ci.x == 0.0 && ci.y == 2.0) { hc = vec4f(50.0, 262.0, 235.0, 17.0); hr = vec4f(40.0, 27.0, 5.0, 41.0); }
  else if (ci.x == -1.0 && ci.y == 6.0) { hc = vec4f(-52.0, 652.0, 330.0, 23.0); hr = vec4f(40.0, 34.0, 2.5, 43.0); hcol = C_AQU; }
  else if (ci.x == 1.0 && ci.y == 6.0) { hc = vec4f(142.0, 648.0, 300.0, 21.0); hr = vec4f(40.0, 30.0, 5.0, 47.0); hcol = C_MAG; }
  else if (ci.x == 0.0 && ci.y == 8.0) { hc = vec4f(48.0, 852.0, 340.0, 25.0); hr = vec4f(40.0, 36.0, 3.0, 53.0); hcol = C_ICE; }
  if (hc.z > 0.0) {
    cl.c = hc.xy; cl.H = hc.z; cl.r = hc.w; cl.R = hr.x; cl.ht = hr.y; cl.n = 7;
    cl.col = hcol; cl.glow = hr.z; cl.Rh = 36.0; cl.seed = hr.w; cl.base = LAKE_Y - 12.0; cl.dir = 1.0;
    cl.ylo = cl.base; cl.yhi = cl.base + cl.H + cl.ht;
    return cl;
  }
  let h1 = hash33(vec3f(ci, 1.0));
  let cc = (ci + 0.5) * CS;
  // groves and open water: low-frequency presence field
  let dens = 0.36 + 0.26 * sin(cc.x * 0.0061 + 1.0) * sin(cc.y * 0.0047 + 2.0 + 0.5 * sin(cc.x * 0.003));
  if (h1.x > dens) { return cl; }
  let h2 = hash33(vec3f(ci, 2.0));
  let hall = hallness(cc);
  let s = h1.y;
  var H = 22.0 + 150.0 * s * s * s;
  if (h2.z > 0.86) { H = 150.0 + (90.0 + 200.0 * hall) * (h2.z - 0.86) / 0.14 + 40.0 * s; }
  H = min(H, ceilBase(cc) - ceilAmp(cc) - 26.0 - LAKE_Y - 30.0);
  var r = H * (0.05 + 0.04 * h1.z) + 2.0;
  let R = min(46.0, r * 1.25 + max(12.0, 0.24 * H));
  let off = (h2.xy - 0.5) * 2.0 * max(CS * 0.5 - 3.0 - R, 0.0);
  cl.c = cc + off;
  // keep the tour corridor clear: shrink clusters under the path, drop those beside it
  let pn = pathNear(cl.c);
  if (pn.x < R + 30.0) {
    let k = (pn.y - 26.0 - LAKE_Y) / (H + 12.0);
    if (k < 0.12) { return cl; }
    if (k < 1.0) { H = H * k; r = min(r, H * 0.12 + 1.5); }
  }
  if (H < 12.0) { return cl; }
  cl.H = H + 12.0; cl.r = r; cl.R = R;
  cl.ht = r * (1.2 + 0.9 * h2.z);
  cl.base = LAKE_Y - 12.0; cl.dir = 1.0;
  cl.n = 2 + i32(h1.z * 3.99) + select(0, 1, H > 100.0);
  cl.seed = h1.x * 97.0 + h1.y * 13.0 + h2.x;
  cl.col = famCol(cl.c, h2.y, h1.z);
  let g = hash11(cl.seed + 4.0);
  cl.glow = select(0.15 + 0.35 * g, 4.0 + 8.0 * (g - 0.68) / 0.32, g > 0.68);
  cl.Rh = min(CS * 0.5 - max(abs(off.x), abs(off.y)) - 1.0, r * 2.2 + 10.0);
  cl.ylo = cl.base; cl.yhi = cl.base + cl.H + cl.ht;
  return cl;
}
fn ceilClu(ci: vec2f) -> Clu {
  var cl: Clu; cl.n = 0;
  let h1 = hash33(vec3f(ci, 3.0));
  let cc = (ci + 0.5) * CS;
  if (h1.x > 0.26 - 0.13 * hallness(cc)) { return cl; }
  let h2 = hash33(vec3f(ci, 4.0));
  let off = (h2.xy - 0.5) * 2.0 * 12.0;
  cl.c = cc + off;
  let ch = ceilH(cl.c);
  let s = h1.y;
  var hang = 22.0 + 150.0 * s * s;
  hang = min(hang, 0.42 * (ch - LAKE_Y));
  let pn = pathNear(cl.c);
  if (pn.x < 70.0) { hang = min(hang, ch - pn.y - 34.0); }
  if (hang < 8.0) { return cl; }
  let r = hang * (0.085 + 0.05 * h1.z) + 3.0;
  cl.R = min(38.0, r * 1.25 + max(8.0, 0.25 * hang));
  cl.base = ch + 26.0 + 0.9 * cl.R; cl.dir = -1.0;
  cl.H = cl.base - (ch - hang); cl.r = r;
  cl.ht = r * (1.2 + 0.9 * h2.z);
  cl.n = 1 + i32(h1.z * 3.99);
  cl.seed = h1.x * 91.0 + h1.y * 17.0 + h2.x + 500.0;
  cl.col = famCol(cl.c + 333.0, h2.y, h1.z);
  let g = hash11(cl.seed + 4.0);
  cl.glow = select(0.15 + 0.35 * g, 3.0 + 6.0 * (g - 0.55) / 0.45, g > 0.55);
  cl.Rh = min(CS * 0.5 - max(abs(off.x), abs(off.y)) - 1.0, r * 2.6 + 12.0);
  cl.yhi = cl.base; cl.ylo = cl.base - cl.H - cl.ht;
  return cl;
}
fn perp(a: vec3f, ang: f32) -> vec3f {
  let h = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), abs(a.z) > 0.8);
  let u = normalize(cross(h, a));
  return u * cos(ang) + cross(a, u) * sin(ang);
}
fn cluCry(cl: Clu, i: i32) -> Cry {
  var c: Cry;
  let hh = hash33(vec3f(cl.seed, f32(i), 5.0));
  c.dbl = 0.0;
  c.col = cl.col; c.seed = cl.seed + f32(i) * 7.3;
  if (i == 0) {
    let lean = 0.05 * hh.x * min(1.0, 400.0 / cl.H);
    let az = hh.y * TAU;
    let ls = min(sin(lean), max(cl.R - cl.r * 1.2, 0.0) / cl.H);
    c.a = normalize(vec3f(ls * cos(az), cl.dir * sqrt(1.0 - ls * ls), ls * sin(az)));
    c.b = vec3f(cl.c.x, cl.base, cl.c.y);
    c.r = cl.r; c.H = cl.H; c.ht = cl.ht;
    c.glow = cl.glow;
  } else {
    let th = hh.x * TAU + f32(i) * 2.4;
    let Hs = select(cl.H * (0.18 + 0.42 * hh.y), (cl.H - 26.0 - 0.9 * cl.R) * (0.3 + 0.45 * hh.y) + 26.0 + 0.9 * cl.R, cl.dir < 0.0);
    let rs = max(1.2, min(Hs * (0.075 + 0.03 * hh.z) + 0.8, cl.r * 0.8));
    let d = cl.r * 0.8 + rs * 0.5;
    let ls = clamp((cl.R - d - 1.25 * rs) / Hs, 0.0, 0.55) * (0.45 + 0.55 * hh.z);
    let dirh = vec2f(cos(th), sin(th));
    c.a = normalize(vec3f(dirh.x * ls, cl.dir * sqrt(1.0 - ls * ls), dirh.y * ls));
    c.b = vec3f(cl.c.x + dirh.x * d, cl.base, cl.c.y + dirh.y * d);
    c.r = rs; c.H = Hs; c.ht = rs * (1.3 + 0.8 * hh.y);
    c.glow = cl.glow * (0.25 + 0.6 * hh.z);
  }
  c.u = perp(c.a, hh.z * 6.0);
  return c;
}

// exact convex clipping of a ray against a hexagonal crystal (local frame: y = axis)
fn cryClip(c: Cry, ro: vec3f, rd: vec3f) -> CH {
  let w = cross(c.a, c.u);
  let o = ro - c.b;
  let lo = vec3f(dot(o, c.u), dot(o, c.a), dot(o, w));
  let ld = vec3f(dot(rd, c.u), dot(rd, c.a), dot(rd, w));
  var tn = -1e9; var tf = 1e9;
  var nn = vec3f(0.0, -1.0, 0.0); var nf = vec3f(0.0, 1.0, 0.0);
  // 3 side slabs
  for (var k = 0; k < 3; k++) {
    let m = HXD[k];
    let po = dot(m, lo.xz); let pd = dot(m, ld.xz);
    let ip = 1.0 / select(pd, 1e-12, abs(pd) < 1e-12);
    let t1 = (-c.r - po) * ip; let t2 = (c.r - po) * ip;
    let sg = select(-1.0, 1.0, pd < 0.0);
    if (min(t1, t2) > tn) { tn = min(t1, t2); nn = vec3f(m.x, 0.0, m.y) * sg; }
    if (max(t1, t2) < tf) { tf = max(t1, t2); nf = -vec3f(m.x, 0.0, m.y) * sg; }
  }
  // tips (6 planes through the apex), optional second tip at the base (double-terminated)
  let L = inverseSqrt(c.ht * c.ht + c.r * c.r);
  for (var k = 0; k < 6; k++) {
    let m = HXD[k];
    for (var s = 0; s < 2; s++) {
      if (s == 1 && c.dbl < 0.5) { break; }
      let sy = select(1.0, -1.0, s == 1);
      let n = vec3f(m.x * c.ht, c.r * sy, m.y * c.ht) * L;
      let dist = select(c.r * c.H * L, 0.0, s == 1);
      let dn = dot(n, ld); let sd = dist - dot(n, lo);
      let t = sd / select(dn, 1e-12, abs(dn) < 1e-12);
      if (dn < 0.0) { if (t > tn) { tn = t; nn = n; } } else { if (t < tf) { tf = t; nf = n; } }
    }
  }
  if (c.dbl < 0.5) {
    let dn = -ld.y; let sd = lo.y;
    let t = sd / select(dn, 1e-12, abs(dn) < 1e-12);
    if (dn < 0.0) { if (t > tn) { tn = t; nn = vec3f(0.0, -1.0, 0.0); } } else { if (t < tf) { tf = t; nf = vec3f(0.0, -1.0, 0.0); } }
  }
  var o2: CH;
  o2.tn = tn; o2.tf = tf;
  o2.nn = nn.x * c.u + nn.y * c.a + nn.z * w;
  o2.nf = nf.x * c.u + nf.y * c.a + nf.z * w;
  return o2;
}
// distance (m) from a surface point to the nearest crystal edge (second-closest face plane)
fn cryEdge(c: Cry, p: vec3f) -> f32 {
  let w = cross(c.a, c.u);
  let o = p - c.b;
  let lo = vec3f(dot(o, c.u), dot(o, c.a), dot(o, w));
  var d1 = -1e9; var d2 = -1e9;
  for (var k = 0; k < 6; k++) {
    let m = HXD[k];
    let sd = dot(m, lo.xz) - c.r;
    if (sd > d1) { d2 = d1; d1 = sd; } else if (sd > d2) { d2 = sd; }
  }
  let L = inverseSqrt(c.ht * c.ht + c.r * c.r);
  for (var k = 0; k < 6; k++) {
    let m = HXD[k];
    let sd = (m.x * c.ht * lo.x + c.r * lo.y + m.y * c.ht * lo.z) * L - c.r * c.H * L;
    if (sd > d1) { d2 = d1; d1 = sd; } else if (sd > d2) { d2 = sd; }
    if (c.dbl > 0.5) {
      let sb = (m.x * c.ht * lo.x - c.r * lo.y + m.y * c.ht * lo.z) * L;
      if (sb > d1) { d2 = d1; d1 = sb; } else if (sb > d2) { d2 = sb; }
    }
  }
  return -d2;
}

// ellipsoid halo: integral over t in [ta, tb] of (1 - q^2)^2, q = |(p - cen) / rad|  (metres)
fn haloInt(ro: vec3f, rd: vec3f, cen: vec3f, rad: vec3f, ta: f32, tb: f32) -> vec2f {
  let o = (ro - cen) / rad; let d = rd / rad;
  let dd = dot(d, d); let od = dot(o, d); let oo = dot(o, o);
  let tc = -od / dd;
  let a = 1.0 - (oo - od * od / dd);
  if (a <= 0.0 || tb <= ta) { return vec2f(0.0, tc); }
  let h = sqrt(a); let sd = sqrt(dd);
  let s0 = clamp((ta - tc) * sd, -h, h); let s1 = clamp((tb - tc) * sd, -h, h);
  let g0 = s0 * (a * a - s0 * s0 * (2.0 * a / 3.0 - s0 * s0 * 0.2));
  let g1 = s1 * (a * a - s1 * s1 * (2.0 * a / 3.0 - s1 * s1 * 0.2));
  return vec2f((g1 - g0) / sd, tc);
}
fn breathe(seed: f32) -> f32 { return 0.72 + 0.28 * sin(F.time * (0.35 + 0.25 * fract(seed * 7.13)) + seed * 3.7); }
fn cluHalo(cl: Clu, ro: vec3f, rd: vec3f, t0: f32, t1: f32, k: f32, bf: f32) -> vec3f {
  if (cl.glow < 1.0) { return vec3f(0.0); }
  let hy = cl.H * 0.5 * cl.dir;
  let cen = vec3f(cl.c.x, cl.base + hy, cl.c.y);
  let rad = vec3f(cl.Rh, max(abs(hy), 12.0) + cl.Rh * 0.5, cl.Rh);
  let hi = haloInt(ro, rd, cen, rad, t0, t1);
  if (hi.x <= 0.0) { return vec3f(0.0); }
  let T = fogTk(k, bf, t0, max(hi.y, t0));
  return cl.col * (cl.glow * breathe(cl.seed) * hi.x * 0.006 * T);
}

// ---------------------------------------------------------------- giant cracked geodes standing in the lake
// (centre, outer radius); shell = ball(R) minus ball(0.84 R), cut open by the half-space dot(p - C, m) > 0.25 R
const NGEO: i32 = 3;
const GEO = array<vec4f, 3>(vec4f(72.0, -16.0, 150.0, 34.0), vec4f(-122.0, -12.0, 330.0, 40.0), vec4f(74.0, -8.0, -122.0, 44.0));
const GEON = array<vec3f, 3>(vec3f(-0.8018, 0.2673, -0.5345), vec3f(0.8018, 0.2673, -0.5345), vec3f(-0.4472, 0.2236, 0.8660));
fn sphIv(ro: vec3f, rd: vec3f, c: vec3f, r: f32) -> vec2f {
  let oc = ro - c; let b = dot(oc, rd);
  let h = b * b - dot(oc, oc) + r * r;
  if (h < 0.0) { return vec2f(1e9, -1e9); }
  let q = sqrt(h);
  return vec2f(-b - q, -b + q);
}
// nearest entry into geode k after t0: (t, part) with part 0 = outer rock, 1 = cut rim, 2 = inner druzy; t = 1e9 if none
fn geoHit(k: i32, ro: vec3f, rd: vec3f, t0: f32) -> vec2f {
  let g = GEO[k]; let m = GEON[k];
  var res = vec2f(1e9, 0.0);
  let A = sphIv(ro, rd, g.xyz, g.w);
  if (A.x > A.y || A.y < t0) { return res; }
  let B = sphIv(ro, rd, g.xyz, g.w * 0.84);
  let pm = dot(ro - g.xyz, m) - 0.25 * g.w; let dm = dot(rd, m);
  var h0 = -1e9; var h1 = 1e9;
  if (abs(dm) < 1e-6) { if (pm > 0.0) { return res; } }
  else { let th = -pm / dm; if (dm > 0.0) { h1 = th; } else { h0 = th; } }
  let inner = B.x < B.y && B.x < A.y;
  // segment 1: outer entry .. inner entry (or outer exit)
  let e1 = max(A.x, h0); let x1 = min(select(A.y, B.x, inner), h1);
  if (e1 < x1 && e1 > t0) { res = vec2f(e1, select(0.0, 1.0, h0 > A.x)); }
  // segment 2: inner exit .. outer exit
  if (inner) {
    let e2 = max(B.y, h0); let x2 = min(A.y, h1);
    if (e2 < x2 && e2 > t0 && e2 < res.x) { res = vec2f(e2, select(2.0, 1.0, h0 > B.y)); }
  }
  return res;
}

// ---------------------------------------------------------------- scene traversal
// ---------------------------------------------------------------- hero layer (hand-placed)
const NHERO: i32 = 7;
// bounding spheres (centre, radius) for the cheap pre-test
const HB = array<vec4f, 7>(
  vec4f(-52.5, -5.0, 326.0, 130.0), vec4f(-71.0, 6.0, 261.0, 82.0), vec4f(108.0, 210.0, 445.0, 270.0),
  vec4f(-5.0, 30.0, 290.0, 22.0), vec4f(80.0, 62.0, 395.0, 24.0), vec4f(-62.0, 8.0, 112.0, 18.0), vec4f(78.0, 72.0, 560.0, 19.0));
// shafts of white light: fissure point -> target (the prism shard)
const SHA0 = vec3f(-24.0, 175.0, 262.0); const SHA1 = vec3f(-5.0, 30.0, 290.0);
const SHB0 = vec3f(104.0, 250.0, 360.0); const SHB1 = vec3f(80.0, 62.0, 395.0);

fn mkCry(b: vec3f, tip: vec3f, r: f32, ht: f32, col: vec3f, glow: f32, spin: f32, seed: f32) -> Cry {
  var c: Cry;
  let d = tip - b;
  c.H = length(d); c.a = d / c.H; c.b = b; c.r = r; c.ht = ht; c.col = col; c.glow = glow; c.seed = seed; c.dbl = 0.0;
  c.u = perp(c.a, spin);
  return c;
}
// levitating double-terminated shard, slowly precessing, spinning and bobbing
fn shard(cen: vec3f, hl: f32, r: f32, tilt: f32, w: f32, ph: f32, col: vec3f, glow: f32, seed: f32) -> Cry {
  let t = F.time;
  let az = t * w + ph;
  let a = normalize(vec3f(cos(az) * sin(tilt), cos(tilt), sin(az) * sin(tilt)));
  let c0 = cen + vec3f(0.0, 1.5 * sin(t * 0.4 + ph), 0.0);
  var c = mkCry(c0 - a * hl, c0 + a * hl, r, r * 1.7, col, glow, t * w * 1.7 + ph, seed);
  c.dbl = 1.0;
  return c;
}
fn heroCry(i: i32) -> Cry {
  switch i {
    case 0: { return mkCry(vec3f(-175.0, -55.0, 300.0), vec3f(70.0, 45.0, 352.0), 10.0, 16.0, C_ICE, 0.55, 0.3, 301.0); }
    case 1: { return mkCry(vec3f(-112.0, -50.0, 222.0), vec3f(-30.0, 62.0, 300.0), 6.5, 11.0, C_AME, 1.6, 1.1, 302.0); }
    case 2: { return mkCry(vec3f(108.0, -50.0, 445.0), vec3f(108.0, 470.0, 445.0), 24.0, 30.0, C_AQU, 1.0, 0.2, 303.0); }
    case 3: { return shard(SHA1, 14.0, 4.5, 0.5, 0.12, 0.0, C_ICE, 0.5, 304.0); }
    case 4: { return shard(SHB1, 16.0, 5.0, 0.4, -0.10, 2.0, C_ICE, 0.5, 305.0); }
    case 5: { return shard(vec3f(-62.0, 8.0, 112.0), 11.0, 3.6, 0.7, 0.15, 4.0, C_MAG, 6.0, 306.0); }
    default: { return shard(vec3f(78.0, 72.0, 560.0), 12.0, 4.0, 0.6, -0.13, 1.0, C_CIT, 6.0, 307.0); }
  }
}
// gaussian light beam from a to b (radius growing from w0 to w1): in-scatter integral along the ray, (value, t*)
// fog transmittance from t0 to t with precomputed k = local density, bf = rd.y / FOG_HS
fn fogTk(k: f32, bf: f32, t0: f32, t: f32) -> f32 {
  var h = k * (t - t0);
  if (abs(bf) > 1e-6) { h = k * (exp(clamp(-bf * t0, -60.0, 60.0)) - exp(clamp(-bf * t, -60.0, 60.0))) / bf; }
  return exp(-max(h, 0.0) - FOG_KMIN * (t - t0) - FOG_FAR * (max(t - 900.0, 0.0) - max(t0 - 900.0, 0.0)));
}
// gaussian light shaft a->b (width w0 -> w1): returns (q^2/w^2, path length * end fades, t of closest approach)
fn beamInt(ro: vec3f, rd: vec3f, a: vec3f, b: vec3f, w0: f32, w1: f32, t0: f32, t1: f32) -> vec3f {
  let ab = b - a; let L = length(ab); let u = ab / L;
  let o = ro - a;
  let bb = dot(rd, u); let d = dot(rd, o); let e = dot(u, o);
  let den = max(1.0 - bb * bb, 1e-4);
  let s = clamp((e - bb * d) / den, 0.0, L);
  let tr = clamp(dot(a + u * s - ro, rd), t0, t1);
  let q = ro + rd * tr - (a + u * s);
  let w = mix(w0, w1, s / L);
  let len = min(w * 1.77 / sqrt(den), L);
  let fade = smoothstep(0.0, 0.15 * L, s) * smoothstep(L + w, L - w, s);
  return vec3f(dot(q, q) / (w * w), len * fade, tr);
}
// spectral fan sheet from O along u, spread along v (half angle al): in-scatter integral (rgb)
fn fanInt(ro: vec3f, rd: vec3f, O: vec3f, u: vec3f, v: vec3f, al: f32, Lf: f32, t0: f32, t1: f32, k: f32, bf: f32) -> vec3f {
  let n = cross(u, v);
  let dn = dot(rd, n);
  let tp = dot(O - ro, n) / select(dn, 1e-6, abs(dn) < 1e-6);
  if (tp < max(t0, 25.0) || tp > t1) { return vec3f(0.0); }
  let q = ro + rd * tp - O;
  let x = dot(q, u); let y = dot(q, v);
  if (x <= 1.0 || abs(y) > x * al * 1.1) { return vec3f(0.0); }
  let a = atan2(y, x) / al;
  let th = 0.8 + 0.045 * x;
  // fade near the camera and when the camera sits close to the sheet (grazing wash)
  let path = min(th * 1.77 / max(abs(dn), 0.02), 40.0) * smoothstep(25.0, 110.0, tp)
           * smoothstep(3.0, 30.0, abs(dot(ro - O, n)));
  let edge = (1.0 - smoothstep(0.15, 1.0, abs(a))) * (0.6 + 0.4 * sin(a * 23.0 + 1.3) * sin(a * 9.0 - 0.4))
           * smoothstep(0.0, 22.0, ro.y + rd.y * tp - LAKE_Y);
  let fall = exp(-x / Lf) * smoothstep(3.0, 40.0, x);
  return spectrum(0.04 + 0.66 * (a * 0.5 + 0.5)) * (edge * fall * path * fogTk(k, bf, t0, tp));
}
// soft rainbow light pool where a fan sheet meets the water (no outline: gaussian across the sheet, soft sides)
fn fanPool(p: vec3f, O: vec3f, u: vec3f, v: vec3f, al: f32, Lf: f32) -> vec3f {
  let n = cross(u, v);
  let q = p - O;
  let dp = dot(q, n);
  let x = dot(q, u); let y = dot(q, v);
  let wd = 7.0 + 0.05 * x;
  if (x <= 2.0 || abs(dp) > wd * 3.0) { return vec3f(0.0); }
  let a = atan2(y, x) / al;
  let w = 1.0 - smoothstep(0.1, 1.15, abs(a));
  return spectrum(0.04 + 0.66 * clamp(a * 0.5 + 0.5, 0.0, 1.0)) * (w * exp(-x / Lf) * exp(-dp * dp / (wd * wd)));
}
// white shafts: (start, end) pairs + (w0, w1, gain)
const BEAM = array<vec3f, 15>(
  vec3f(-24.0, 175.0, 262.0), vec3f(-5.0, 30.0, 290.0), vec3f(1.8, 3.4, 0.10),
  vec3f(104.0, 250.0, 360.0), vec3f(80.0, 62.0, 395.0), vec3f(2.2, 4.0, 0.10),
  vec3f(-150.0, 160.0, 60.0), vec3f(-170.0, -38.0, 95.0), vec3f(2.5, 7.0, 0.05),
  vec3f(-60.0, 300.0, 640.0), vec3f(-95.0, -38.0, 700.0), vec3f(3.0, 9.0, 0.05),
  vec3f(190.0, 290.0, 540.0), vec3f(230.0, -38.0, 560.0), vec3f(3.0, 9.0, 0.05));
fn lightVol(ro: vec3f, rd: vec3f, t0: f32, t1: f32) -> vec3f {
  var c = vec3f(0.0);
  let k = FOG_K0 * exp(clamp(-(ro.y - LAKE_Y) / FOG_HS, -60.0, 60.0));
  let bf = rd.y / FOG_HS;
  for (var i = 0; i < 5; i++) {
    let g = BEAM[i * 3 + 2];
    let r = beamInt(ro, rd, BEAM[i * 3], BEAM[i * 3 + 1], g.x, g.y, t0, t1);
    if (r.x < 12.0 && r.y > 0.0) { c += vec3f(1.0, 0.95, 0.88) * (exp(-r.x) * r.y * g.z * fogTk(k, bf, t0, r.z)); }
  }
  c += fanInt(ro, rd, SHA1, vec3f(0.4867, -0.5354, 0.6907), vec3f(0.8174, 0.0, -0.5760), 0.22, 160.0, t0, t1, k, bf) * 0.045;
  c += fanInt(ro, rd, SHB1, vec3f(-0.7682, -0.3585, 0.5300), vec3f(0.5679, 0.0, 0.8231), 0.20, 170.0, t0, t1, k, bf) * 0.03;
  return c;
}

// nearest crystal of a cluster in (t0, tBest): returns (t, index) with index -1 when none
fn testClu(cl: Clu, ro: vec3f, rd: vec3f, t0: f32, tBest: f32, nmax: i32) -> vec2f {
  var res = vec2f(tBest, -1.0);
  // vertical bounding cylinder (xz circle) + y range
  let oc = ro.xz - cl.c;
  let a = dot(rd.xz, rd.xz);
  let b = dot(oc, rd.xz);
  let c2 = dot(oc, oc) - cl.R * cl.R;
  var ta = t0; var tb = tBest;
  if (a > 1e-10) {
    let disc = b * b - a * c2;
    if (disc <= 0.0) { return res; }
    let sq = sqrt(disc);
    ta = max(ta, (-b - sq) / a); tb = min(tb, (-b + sq) / a);
  } else if (c2 > 0.0) { return res; }
  if (tb <= ta) { return res; }
  let y0 = ro.y + rd.y * ta; let y1 = ro.y + rd.y * tb;
  if (min(y0, y1) > cl.yhi || max(y0, y1) < cl.ylo) { return res; }
  let n = min(cl.n, nmax);
  for (var i = 0; i < n; i++) {
    let c = cluCry(cl, i);
    let cx = cross(rd, c.a);
    let lc = dot(cx, cx);
    if (lc > 1e-6 && abs(dot(ro - c.b, cx)) > (c.r * 1.16) * sqrt(lc)) { continue; }
    let h = cryClip(c, ro, rd);
    if (h.tn < h.tf && h.tn > t0 && h.tn < res.x) { res = vec2f(h.tn, f32(i)); }
  }
  return res;
}
fn hitCry(h: Hit) -> Cry {
  if (h.kind == 4) { return heroCry(h.sub); }
  var cl: Clu;
  if (h.sub >= 8) { cl = ceilClu(h.cell); } else { cl = floorClu(h.cell); }
  return cluCry(cl, h.sub & 7);
}

fn trace(ro: vec3f, rd: vec3f, t0: f32, t1: f32, mode: i32) -> Hit {
  let prim = mode == 0;
  var hit: Hit;
  hit.t = t1; hit.kind = 0; hit.glow = vec3f(0.0); hit.cell = vec2f(0.0); hit.sub = 0;
  if (rd.y < 0.0) {
    let tl = (LAKE_Y - ro.y) / rd.y;
    if (tl > t0 && tl < hit.t) { hit.t = tl; hit.kind = 1; }
  }
  if (mode != 2) {
    let tv = vaultMarch(ro, rd, t0, hit.t, select(select(12, 22, mode == 1), 40, prim));
    if (tv < hit.t) { hit.t = tv; hit.kind = 2; }
  }
  // hero crystals
  for (var k = 0; k < NHERO; k++) {
    let sb = HB[k];
    let oc = ro - sb.xyz;
    let bq = dot(oc, rd);
    if (bq * bq - dot(oc, oc) + sb.w * sb.w < 0.0) { continue; }
    let c = heroCry(k);
    let cx = cross(rd, c.a); let lc = dot(cx, cx);
    if (lc > 1e-6 && abs(dot(oc + sb.xyz - c.b, cx)) > c.r * 1.16 * sqrt(lc)) { continue; }
    let h = cryClip(c, ro, rd);
    if (h.tn < h.tf && h.tn > t0 && h.tn < hit.t) { hit.t = h.tn; hit.kind = 4; hit.sub = k; }
  }
  for (var k = 0; k < NGEO; k++) {
    let gh = geoHit(k, ro, rd, t0);
    if (gh.x < hit.t) { hit.t = gh.x; hit.kind = 2; hit.sub = k + 1; hit.cell = vec2f(gh.y, 0.0); }
  }

  // 2D DDA over cluster cells
  let st = vec2f(select(-1.0, 1.0, rd.x >= 0.0), select(-1.0, 1.0, rd.z >= 0.0));
  let inv = 1.0 / max(abs(rd.xz), vec2f(1e-8));
  let p0 = ro.xz + rd.xz * t0;
  var ci = floor(p0 / CS);
  var tn = ((ci + max(st, vec2f(0.0))) * CS - ro.xz) * st * inv;
  let td = CS * inv;
  var tc = t0;
  let fk = FOG_K0 * exp(clamp(-(ro.y - LAKE_Y) / FOG_HS, -60.0, 60.0));
  let fb = rd.y / FOG_HS;
  let ncell = select(5, NCELL, prim);
  let nmax = select(select(3, 2, mode == 2), 7, prim);
  for (var i = 0; i < ncell; i++) {
    let tx = min(tn.x, tn.y);
    let tEnd = select(min(tx, hit.t), tx, mode == 2);
    // ray y-range inside this cell
    let ya = ro.y + rd.y * tc; let yb = ro.y + rd.y * tEnd;
    let ylo = min(ya, yb); let yhi = max(ya, yb);
    let fl = floorClu(ci);
    if (fl.n > 0 && ylo < fl.yhi) {
      let r = testClu(fl, ro, rd, t0, hit.t, select(nmax, 2, tc > 700.0));
      if (r.y >= 0.0) { hit.t = r.x; hit.kind = 3; hit.cell = ci; hit.sub = i32(r.y); }
    }
    var cl: Clu; cl.n = 0;
    if (yhi > 40.0) {
      cl = ceilClu(ci);
      if (cl.n > 0 && yhi > cl.ylo) {
        let r = testClu(cl, ro, rd, t0, hit.t, select(nmax, 2, tc > 700.0));
        if (r.y >= 0.0) { hit.t = r.x; hit.kind = 3; hit.cell = ci; hit.sub = i32(r.y) + 8; }
      }
    }
    // halos of the glowing clusters of this cell, clipped to the (possibly just found) hit
    if (mode != 1) {
      if (fl.n > 0) { hit.glow += cluHalo(fl, ro, rd, t0, select(hit.t, t1, mode == 2), fk, fb); }
      if (cl.n > 0) { hit.glow += cluHalo(cl, ro, rd, t0, select(hit.t, t1, mode == 2), fk, fb); }
    }
    if (hit.t <= tx && mode != 2) { break; }
    tc = tx;
    if (tn.x < tn.y) { ci.x += st.x; tn.x += td.x; } else { ci.y += st.y; tn.y += td.y; }
    if ((i % 3) == 2 && fogTk(fk, fb, t0, tc) < 0.011) { hit.t = min(hit.t, tc); if (hit.kind != 3) { hit.kind = 0; } break; }
  }
  return hit;
}

// ---------------------------------------------------------------- environment (for reflections / refraction)
fn mistSky(d0: vec3f) -> vec3f {
  // below the horizon the black lake mirrors the hall (dimmer), so no direction is pure black
  let lo = d0.y < 0.0;
  let d = vec3f(d0.x, abs(d0.y), d0.z);
  let y = d.y;
  let hor = vec3f(0.09, 0.045, 0.16);
  let zen = vec3f(0.035, 0.018, 0.065);
  var c = mix(hor, zen, smoothstep(0.0, 0.5, y));
  // the glowing hall around the horizon: uneven, coloured, so each facet mirrors something different
  let az = atan2(d.z, d.x);
  let band = exp(-abs(y - 0.04) * 7.0) * pow(0.5 + 0.5 * sin(az * 3.0 + 1.0) * sin(az * 5.0 + 2.0 + y * 4.0), 2.0);
  c += band * mix(C_AME, C_AQU, 0.5 + 0.5 * sin(az * 2.0 + 0.7)) * 0.55;
  return c * select(1.0, 0.4 + 0.3 * smoothstep(0.3, 0.0, y), lo);
}
// distant spires silhouetted in the haze (azimuth bins, soft edges); mirrored dimly by the lake below the horizon
fn skyline(d0: vec3f) -> vec3f {
  let y = abs(d0.y);
  let az = atan2(d0.z, d0.x);
  let ab = az * (46.0 / TAU); let ai = floor(ab); let af = fract(ab);
  let sh = fract(sin(vec2f(ai * 12.9898 + 3.1, ai * 78.233 + 1.7)) * 43758.547);
  let top = 0.04 + 0.42 * sh.x * sh.x;
  let wdt = 0.18 + 0.22 * sh.y;
  let sp = smoothstep(wdt, wdt * 0.6, abs(af - 0.5)) * smoothstep(top, top - 0.05, y) * step(0.3, sh.y);
  let scol = select(select(C_AME, C_AQU, sh.y > 0.62), C_MAG, sh.y > 0.88);
  return scol * (sp * (0.30 + 0.5 * smoothstep(top, 0.0, y)) * select(1.0, 0.4, d0.y < 0.0));
}
// bright sources: shafts from vault fissures + soft coloured glows of the hall
const SPOTS = array<vec3f, 7>(vec3f(0.9541, 0.0500, 0.2952), vec3f(0.3535, 0.2452, 0.9027), vec3f(-0.4968, 0.1252, 0.8588), vec3f(-0.9377, 0.3177, 0.1406), vec3f(-0.7177, 0.1997, -0.6671), vec3f(0.0753, 0.0787, -0.9940), vec3f(0.7953, 0.2730, -0.5413));
// white sources (fissure light): these are what dispersion splits into fringes
fn brightW(d: vec3f) -> vec3f {
  let a1 = sat(dot(d, vec3f(0.2307, 0.9231, 0.3077)) * 60.0 - 59.0);
  let a2 = sat(dot(d, vec3f(-0.5883, 0.7845, -0.1961)) * 70.0 - 69.0);
  return vec3f(9.0, 8.8, 8.4) * (a1 * a1 * (3.0 - 2.0 * a1)) + vec3f(5.0, 5.2, 5.6) * (a2 * a2 * (3.0 - 2.0 * a2));
}
fn bright(d: vec3f) -> vec3f {
  var c = brightW(d);
  c += C_AME * 1.4 * smoothstep(0.70, 0.97, dot(d, vec3f(0.9029, 0.1505, 0.4013)));
  c += C_AQU * 1.0 * smoothstep(0.75, 0.98, dot(d, vec3f(-0.7950, 0.0994, 0.5963)));
  c += C_MAG * 0.9 * smoothstep(0.75, 0.97, dot(d, vec3f(0.0958, 0.2394, -0.9662)));
  // small glowing points of the hall (other crystals): faces flash when they mirror one
  for (var k = 0; k < 7; k++) {
    let w = sat(dot(d, SPOTS[k]) * 90.0 - 89.0);
    c += mix(C_AME, select(C_AQU, C_CIT, k == 3), f32(k % 2)) * (3.5 * w * w);
  }
  return c;
}
fn env(d: vec3f) -> vec3f { return mistSky(d) + bright(vec3f(d.x, abs(d.y), d.z)) * select(1.0, 0.35, d.y < 0.0); }
const KEY_D = vec3f(0.3714, 0.7428, -0.5571);
fn faceLight(n: vec3f) -> vec3f {
  let k = sat(dot(n, KEY_D));
  return vec3f(0.55, 0.58, 0.70) * (k * k) + vec3f(0.10, 0.04, 0.18) * sat(-n.y * 0.7 + 0.3) + vec3f(0.02, 0.012, 0.035);
}

// ---------------------------------------------------------------- shading helpers
fn bandCol(p: vec3f, fp: f32, steep: f32, wy: f32) -> vec3f {
  // agate strata: periodic bands in height, warped; harmonics filtered by the footprint (fp in metres)
  // folded strata: the warp also varies with height, so walls show agate-like contours, not straight lines
  let fw = noise2(vec2f(p.x * 0.007 - p.z * 0.005, p.y * 0.011) + 11.0);
  let w = wy * (0.75 + 0.5 * fw) + 9.0 * (noise2(p.xz * 0.011) - 0.5) + 16.0 * (fw - 0.5)
        + 2.5 * (noise2(p.xz * 0.045 + vec2f(3.0, p.y * 0.03)) - 0.5);
  let f1 = 1.0 / 11.0; let f2 = 1.0 / 3.1; let f3 = 1.0 / 0.9;
  let a1 = exp(-pow(fp * f1 * 2.0, 2.0)); let a2 = exp(-pow(fp * f2 * 2.0, 2.0)); let a3 = exp(-pow(fp * f3 * 2.0, 2.0));
  let b1 = cos(TAU * w * f1); let b2 = cos(TAU * w * f2 + 1.3); let b3 = cos(TAU * w * f3 + 0.4);
  let k = 0.18 + 0.82 * steep;
  let lf = noise2(p.xz * 0.006 + 7.0);
  var c = vec3f(0.11, 0.085, 0.15) * (0.6 + 0.8 * lf);
  c += vec3f(0.10, 0.05, 0.13) * b1 * a1 * k;
  c += vec3f(0.08, 0.07, 0.09) * b2 * a2 * k;

  // thin pale chalcedony lines
  let ln = pow(0.5 + 0.5 * cos(TAU * w * f2 * 0.5 + 2.0), 12.0) * a2;
  c += vec3f(0.25, 0.22, 0.30) * ln * k;
  return max(c, vec3f(0.0));
}
// light from the glowing hanging clusters of the 3x3 neighbourhood (compact support -> seamless)
fn vaultLight(p: vec3f, n: vec3f) -> vec3f {
  var L = vec3f(0.0);
  let c0 = floor(p.xz / CS - 0.5);
  for (var k = 0; k < 4; k++) {
    let cl = ceilClu(c0 + vec2f(f32(k & 1), f32(k >> 1)));
    if (cl.n > 0 && cl.glow >= 1.0) {
      let lp = vec3f(cl.c.x, cl.ylo + 12.0, cl.c.y);
      let d = lp - p;
      let r2 = dot(d, d);
      let w = sat(1.0 - r2 * (4.0 / (CS * CS)));
      L += cl.col * (cl.glow * breathe(cl.seed) * w * w * (max(dot(n, d) * inverseSqrt(r2 + 1e-3), 0.0) * 0.8 + 0.2) * 4500.0 / (r2 + 300.0));
    }
  }
  return L;
}
fn tbasis(n: vec3f) -> mat3x3f {
  let h = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(n.y) > 0.9);
  let t = normalize(cross(h, n));
  return mat3x3f(t, cross(n, t), n);
}
// vault (gk = 0) or geode gk-1 (part 0 outer rock, 1 agate rim, 2 druzy lining)
// t: footprint distance for strata / normals; tcl: footprint distance for the druzy cells (refraction: kept sharper)
fn shadeVault(p: vec3f, rd: vec3f, t: f32, tcl: f32, full: bool, gk: i32, part: f32) -> vec3f {
  var n0: vec3f; var alb: vec3f; var sc = 4.0; var emit = vec3f(0.0); var lin = 0.0;
  if (gk == 0) {
    n0 = vaultNormal(p, max(0.6, t * F.pxAngle * 2.0));
    let fpv = t * F.pxAngle / max(abs(dot(n0, rd)), 0.05);
    alb = bandCol(p, fpv, sat(1.0 - abs(n0.y) * 1.15), p.y);
  } else {
    let g = GEO[gk - 1]; let o = p - g.xyz; let r = max(length(o), 1e-3);
    n0 = select(select(o / r, GEON[gk - 1], part > 0.5), -o / r, part > 1.5);
    let fpg = t * F.pxAngle / max(abs(dot(n0, rd)), 0.05);
    if (part < 0.5) {
      alb = vec3f(0.06, 0.045, 0.075) * (0.6 + 0.8 * noise2(vec2f(p.x + p.z, p.y) * 0.08));
      sc = 6.0;
    } else if (part < 1.5) {
      // polished slice: concentric agate rings, translucent and faintly lit from the glowing lining
      let w = (g.w - r) + 0.6 * (noise2(vec2f(p.x - p.z, p.y) * 0.15) - 0.5);
      let x = w / (0.16 * g.w);                                   // 0 = outer rind .. 1 = crystal lining
      let b1 = cos(TAU * w / 1.6) * exp(-pow(fpg * 2.0 / 1.6, 2.0));
      let b2 = cos(TAU * w / 0.5 + 1.0) * exp(-pow(fpg * 2.0 / 0.5, 2.0));
      alb = vec3f(0.20, 0.16, 0.30) + vec3f(0.16, 0.13, 0.18) * b1 + vec3f(0.07, 0.08, 0.10) * b2;
      alb = mix(vec3f(0.05, 0.04, 0.06), alb, smoothstep(0.04, 0.14, x));
      alb = mix(alb, C_AME * 0.35, smoothstep(0.78, 0.92, x));
      emit = mix(C_AME, vec3f(0.7, 0.75, 1.0), 0.4) * (0.035 * (0.6 + 0.4 * b1) * smoothstep(0.1, 0.9, x));
      sc = 1e3;
    } else {
      let dpt = sat(dot(n0, GEON[gk - 1]) * 0.7 + 0.3);
      lin = 0.1 + 1.4 * dpt * dpt;                    // brightest deep in the cavity
      alb = mix(vec3f(0.30, 0.27, 0.36), C_AME * 0.32, smoothstep(0.2, 0.7, dpt));   // pale chalcedony -> amethyst
      sc = 3.2;
      emit = C_AME * (0.09 * dpt * dpt * dpt * breathe(f32(gk) * 13.0));
    }
  }
  let fp = tcl * F.pxAngle / max(abs(dot(n0, rd)), 0.05);
  var n = n0;
  var spark = 0.0;
  let pool = noise2(vec2f(p.x * 0.006 + p.z * 0.004, p.y * 0.008 - p.z * 0.003) + 5.0);
  // lit from below by the crystal hall (regionally tinted), plus the rifts
  let hall = mix(vec3f(0.62, 0.34, 0.95), famCol(p.xz, 0.5, 0.5), 0.3);
  var lit = hall * ((0.4 + 0.75 * sat(-n0.y)) * (0.35 + 1.3 * pool * pool)) + portalLight(p, n0) + C_AME * (1.4 * lin);
  if (full) {
    // druzy crust: every cell is a small pointed crystal (5 flat micro-faces around a tip), faded to the
    // flat mean as the cells approach the pixel size; point glints at the tips
    let an = abs(n0);
    var uv = p.xz;
    if (an.y < 0.6) { uv = select(p.xy, p.zy, an.x > an.z); }
    let dz = druzyCell(uv / sc);
    let k = 1.0 - smoothstep(0.05, 0.25, fp / sc);
    let q = dz.xy;
    let sec = floor((atan2(q.y, q.x) + PI) * (5.0 / TAU) + dz.w * 5.0);
    let th = (sec + 0.5) * (TAU / 5.0) - dz.w * TAU - PI;
    let hh = hash22(vec2f(dz.w * 917.0, 3.0)) - 0.5;
    let tb = tbasis(n0);
    let tilt = (vec2f(cos(th), sin(th)) * 0.85 + hh * 0.7) * k;
    n = normalize(tb * vec3f(tilt, 1.0));
    let crev = mix(1.0, smoothstep(0.0, 0.12, dz.z), k);
    let ld = select(vec3f(0.3, -0.906, 0.3), normalize(n0 + vec3f(0.0, 0.6, 0.0)), gk > 0);
    let hl = sat(dot(n, ld));
    alb *= (0.4 + 0.6 * crev) * mix(1.0, 0.2 + 1.6 * hl * hl, k);
    // tip glints: >= 1.5 px, energy-conserving, twinkling with time and view
    let rg = max(0.07, 1.5 * fp / sc);
    let tw = pow(sat(sin(F.time * (1.3 + 2.0 * fract(dz.w * 7.1)) + dz.w * 50.0 + dot(rd, vec3f(9.0, 7.0, 5.0))) ), 6.0);
    spark = exp(-dot(q, q) / (rg * rg)) * (0.07 / rg) * (0.07 / rg) * step(0.78, fract(dz.w * 13.7)) * tw * k * (1.6 + 1.4 * min(lin, 1.0));
    if (gk == 0) { lit += vaultLight(p, n); }
  }
  return alb * lit + emit + (vec3f(1.0, 0.85, 1.0) * 6.0 + C_AME * 2.0) * spark;
}
// cellular helper: xy = offset from the nearest feature point, z = F2 - F1, w = cell hash
fn druzyCell(x: vec2f) -> vec4f {
  let c = floor(x); let f = x - c;
  var d1 = 8.0; var d2 = 8.0; var o1 = vec2f(0.0); var id = 0.0;
  for (var j = 0; j < 9; j++) {
    let g = vec2f(f32(j % 3 - 1), f32(j / 3 - 1));
    let h = hash22(c + g);
    let r = f - (g + 0.15 + 0.7 * h);
    let d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; o1 = r; id = h.x; } else if (d < d2) { d2 = d; }
  }
  return vec4f(o1, sqrt(d2) - sqrt(d1), id);
}
fn lakeNormal(p: vec3f, fp: f32) -> vec3f {
  // irregular multi-octave ripples: domain-warped wave trains (no regular spacing), slowly drifting,
  // each octave faded as its wavelength approaches the footprint; calmer near the viewer
  let t = F.time;
  let dc = length(p.xz - F.cam.xz);
  let calm = 0.35 + 0.65 * smoothstep(12.0, 140.0, dc);
  // slow irregular swell: a low-frequency tilt field whose amplitude grows with distance from the viewer, so
  // reflections wander by centimetres near and metres far and no reflected edge stays straight
  let f2 = 0.6 * exp(-pow(fp * 0.35, 2.0));
  let sw = vec2f(noise2(p.xz * 0.045 + vec2f(t * 0.05, 3.1)) + f2 * noise2(p.xz * 0.16 + vec2f(-t * 0.08, 7.7)),
                 noise2(p.xz * 0.045 + vec2f(5.3, -t * 0.04)) + f2 * noise2(p.xz * 0.16 + vec2f(1.9, t * 0.07))) - vec2f(0.5 + 0.5 * f2);
  let q = p.xz + vec2f(7.0 * (noise2(p.xz * 0.021 + vec2f(t * 0.03, 0.0)) - 0.5), 4.0 * sin(p.x * 0.013 + p.z * 0.019 + t * 0.05));
  var g = vec2f(0.0);
  let d1 = vec2f(0.8, 0.6); let d2 = vec2f(-0.45, 0.89); let d3 = vec2f(0.96, -0.28); let d4 = vec2f(-0.7, -0.71); let d5 = vec2f(0.17, 0.98);
  g += d1 * (0.007 * cos(dot(q, d1) * 0.17 + t * 0.4)) * exp(-pow(fp * 0.17, 2.0));
  g += d2 * (0.006 * cos(dot(q, d2) * 0.33 + t * 0.9 + 1.7)) * exp(-pow(fp * 0.33, 2.0));
  g += d3 * (0.005 * cos(dot(q, d3) * 0.61 + t * 1.4 + 3.4)) * exp(-pow(fp * 0.61, 2.0));
  g += d4 * (0.004 * cos(dot(q, d4) * 1.13 + t * 1.9 + 5.1)) * exp(-pow(fp * 1.13, 2.0));
  g += d5 * (0.003 * cos(dot(q, d5) * 2.05 + t * 2.4 + 6.8)) * exp(-pow(fp * 2.05, 2.0));
  g = g * calm + sw * mix(0.012, 0.032, smoothstep(5.0, 150.0, dc));
  return normalize(vec3f(-g.x, 1.0, -g.y));
}
fn coreGlow(c: Cry, p: vec3f, d: vec3f, L: f32) -> vec3f {
  let o = p - c.b;
  let ax = c.a;
  let rp = o - ax * dot(o, ax);
  let dp = d - ax * dot(d, ax);
  let dd = max(dot(dp, dp), 1e-6);
  let s = clamp(-dot(rp, dp) / dd, 0.0, L);
  let q = rp + dp * s;
  let wr = c.r * 0.3;
  let along = dot(o + d * s, ax);
  let pulse = 0.5 + 2.2 * pow(sat(sin(along * (6.0 / max(c.H, 20.0)) * 6.2832 * 0.25 - F.time * 1.1 + c.seed) * 0.5 + 0.5), 8.0);
  let core = exp(-dot(q, q) / (wr * wr)) * min(L, wr * 1.8 / sqrt(dd));
  return c.col * (c.glow * breathe(c.seed) * (core * pulse * 0.22 + L * 0.0015));
}
// full interior: hexagonal core with travelling pulses, a phantom growth shell, an iridescent fracture veil
fn cryInterior(c: Cry, p: vec3f, d: vec3f, L: f32) -> vec3f {
  let w = cross(c.a, c.u);
  let o = p - c.b;
  let lo = vec3f(dot(o, c.u), dot(o, c.a), dot(o, w));
  let ld = vec3f(dot(d, c.u), dot(d, c.a), dot(d, w));
  let br = c.glow * breathe(c.seed);
  // core: closest approach of the chord to the axis, measured in hexagonal distance
  let dd = max(dot(ld.xz, ld.xz), 1e-6);
  let s = clamp(-dot(lo.xz, ld.xz) / dd, 0.0, L);
  let q = lo + ld * s;
  let hx = max(max(abs(q.x), abs(0.5 * q.x + 0.8660254 * q.z)), abs(-0.5 * q.x + 0.8660254 * q.z)) / c.r;
  let pulse = 0.45 + 2.4 * pow(sat(sin(q.y * (TAU * 1.5 / max(c.H, 20.0)) - F.time * 1.1 + c.seed) * 0.5 + 0.5), 8.0);
  let wr = min(0.17, (1.4 + 0.04 * c.r) / c.r);
  let core = exp(-hx * hx / (wr * wr)) * min(L, c.r * wr * 1.8 / sqrt(dd));
  let ax = sat(q.y / max(c.H, 1.0));
  let grad = 0.12 + 1.5 * (1.0 - smoothstep(0.0, 0.38, ax));   // core concentrated in the lower third, clear above
  var e = c.col * (br * grad * core * pulse * 0.40) + c.col * c.col * (br * grad * min(L, 14.0) * 0.0025);
  // phantom shell (apothem 0.62 r): thin bright sheets where the chord crosses it
  let kr = 0.62 * c.r;
  var tn = -1e9; var tf = 1e9; var cn = 1.0; var cf = 1.0;
  for (var k = 0; k < 3; k++) {
    let m = HXD[k];
    let po = dot(m, lo.xz); let pd = dot(m, ld.xz);
    let ip = 1.0 / select(pd, 1e-6, abs(pd) < 1e-6);
    let t1 = (-kr - po) * ip; let t2 = (kr - po) * ip;
    if (min(t1, t2) > tn) { tn = min(t1, t2); cn = abs(pd); }
    if (max(t1, t2) < tf) { tf = max(t1, t2); cf = abs(pd); }
  }
  let ytop = c.H - c.ht * 1.25;
  var sh = 0.0;
  if (tn < tf) {
    if (tn > 0.0 && tn < L && lo.y + ld.y * tn < ytop) { sh += pow(min(1.0 / max(cn, 0.02), 10.0), 1.5); }
    if (tf > 0.0 && tf < L && lo.y + ld.y * tf < ytop) { sh += pow(min(1.0 / max(cf, 0.02), 10.0), 1.5); }
  }
  e += mix(c.col, vec3f(1.0), 0.3) * (sh * (0.006 + 0.01 * br));
  // fracture / feather veils (2-3 inside larger spires): ray-plane hits inside the prism, feathered noise opacity,
  // milky where they face the viewer, thin-film colours toward grazing -> parallax inside the crystal
  for (var k = 0; k < 3; k++) {
    if (k > 0 && c.r < 2.5) { break; }
    let kf = f32(k);
    let hv = hash33(vec3f(c.seed, 2.0 + kf * 5.0, 9.0)) - 0.5;
    let nv = normalize(hv + vec3f(0.0, 0.0, 1e-3));
    let cv = vec3f(hv.y * 0.5 * c.r, c.H * (0.22 + 0.2 * kf + 0.12 * hv.x), hv.z * 0.5 * c.r);
    let dv = dot(ld, nv);
    let tv = dot(cv - lo, nv) / select(dv, 1e-6, abs(dv) < 1e-6);
    if (tv > 0.0 && tv < L) {
      let pv = lo + ld * tv - cv;
      let qv = lo + ld * tv;
      let hxv = max(max(abs(qv.x), abs(0.5 * qv.x + 0.8660254 * qv.z)), abs(-0.5 * qv.x + 0.8660254 * qv.z)) / c.r;
      let m = sat(1.0 - dot(pv, pv) / (c.r * c.r * 1.2 + min(c.H * c.H * 0.015, c.r * c.r * 2.0))) * (1.0 - smoothstep(0.5, 0.85, hxv));
      let t1 = normalize(cross(nv, vec3f(0.0, 1.0, 0.0)) + vec3f(1e-4, 0.0, 0.0));
      let uv = vec2f(dot(pv, t1), dot(pv, cross(nv, t1))) / c.r;
      let fz = noise2(uv * 1.3 + vec2f(c.seed + kf * 3.7, kf));
      let fe = 0.5 + 0.5 * sin(uv.x * 9.0 + uv.y * 3.0 + fz * 6.0);
      let op = m * m * smoothstep(0.3, 0.7, fz) * (0.45 + 0.55 * fe);
      let av = abs(dv);
      let film = thinFilm(av, 260.0 + 420.0 * fz);
      e += (mix(film, vec3f(0.8), 0.35) * (min(0.9 / max(av, 0.3), 3.0) * 0.4) + mix(c.col, vec3f(1.0), 0.65) * (0.25 + 0.9 * av * av)) * (op * (0.32 + 0.18 * br));
    }
  }
  return e;
}
fn shadeCrySimple(c: Cry, ro: vec3f, rd: vec3f, t: f32, n: vec3f, cov0: f32) -> vec3f {
  let cosi = sat(-dot(n, rd));
  // grazing rims capped: secondary hits are not anti-aliased by TAA in the rippled lake
  let fr = (0.05 + 0.45 * pow(1.0 - cosi, 5.0)) * smoothstep(0.0, 0.3, cosi);
  let h = cryClip(c, ro, rd);
  let L = max(h.tf - h.tn, 0.0);
  let em = coreGlow(c, ro + rd * t, rd, L);
  // body: the hall glow behind (not traced) tinted by the crystal, plus a soft sheen so faces never go black
  let body = mistSky(rd) * 1.4 * mix(vec3f(1.0), c.col, 0.7) * exp(-max(L, c.r) * 0.02) + c.col * (faceLight(n) * 0.2 + 0.05 * c.glow * breathe(c.seed));
  let cov = cov0 * smoothstep(0.0, 0.3 + t * 0.05, L);
  return mix(MIST, env(reflect(rd, n)) * fr + (1.0 - fr) * (em + body), cov);
}

// ---------------------------------------------------------------- lake reflection of the crystals
// additive soft glow columns: no facets, no occlusion; every term is a smooth function of the reflected ray
// (closest approach to the crystal axis), widening and fading with the height above the water
// glow pool on the water around a base (direct, not mirrored): hides the straight waterline cut
fn basePool(c: Cry, p: vec3f) -> vec3f {
  let pb = c.b + c.a * ((LAKE_Y - c.b.y) / max(c.a.y, 0.2));
  let dx = max(length(p.xz - pb.xz) - c.r, 0.0);
  return c.col * ((0.05 + 0.07 * c.glow * breathe(c.seed)) * exp(-dx / (2.5 + 0.3 * c.r)));
}
fn colGlow(c: Cry, ro: vec3f, rd: vec3f) -> vec3f {
  let w0 = ro - c.b;
  let b = dot(rd, c.a);
  let dd = dot(rd, w0); let e = dot(c.a, w0);
  let den = max(1.0 - b * b, 1e-3);
  let s = (b * e - dd) / den;             // ray parameter of the closest approach
  let ta = (e - b * dd) / den;            // axial coordinate there
  let q = w0 + rd * s - c.a * ta;
  let hp = max(ro.y + rd.y * s - LAKE_Y, 0.0);
  let sig = c.r * 0.45 + hp * 0.09;
  let w = exp(-dot(q, q) / (sig * sig)) * exp(-hp / 12.0)
        * smoothstep(0.0, c.r, s) * (1.0 - smoothstep(150.0, 260.0, s))
        * smoothstep(-c.r, c.r, ta) * (1.0 - smoothstep(c.H - c.r, c.H + c.r, ta));
  let ax = sat(ta / max(c.H, 1.0));
  return mix(c.col, vec3f(0.8, 0.8, 1.0), 0.15) * (w * (0.45 + 0.22 * c.glow * breathe(c.seed)) * (1.3 - 0.9 * ax));
}
struct LG { r: vec3f, p: vec3f }
fn lakeGlow(ro: vec3f, rd: vec3f, t1: f32) -> LG {
  var g = vec3f(0.0); var pl = vec3f(0.0);
  for (var k = 0; k < NHERO; k++) {
    let sb = HB[k];
    let oc = ro - sb.xyz;
    let bq = dot(oc, rd);
    if (bq * bq - dot(oc, oc) + sb.w * sb.w * 1.7 < 0.0) { continue; }
    let c = heroCry(k);
    g += colGlow(c, ro, rd);
    if (c.a.y > 0.5) { pl += basePool(c, ro); }
  }
  for (var k = 0; k < NGEO; k++) {
    let G = GEO[k];
    let s = max(dot(G.xyz - ro, rd), 0.0);
    let q = ro + rd * s - G.xyz;
    g += C_AME * (0.06 * exp(-dot(q, q) / (G.w * G.w * 1.4)) * exp(-max(ro.y + rd.y * s - LAKE_Y, 0.0) / 20.0));
  }
  // floor clusters along the reflected ray (the ceiling ones are out of reach of the 45 m segment)
  let st = vec2f(select(-1.0, 1.0, rd.x >= 0.0), select(-1.0, 1.0, rd.z >= 0.0));
  let inv = 1.0 / max(abs(rd.xz), vec2f(1e-8));
  var ci = floor(ro.xz / CS);
  var tn = ((ci + max(st, vec2f(0.0))) * CS - ro.xz) * st * inv;
  let td = CS * inv;
  for (var i = 0; i < 4; i++) {
    let cl = floorClu(ci);
    let n = min(cl.n, 3);
    for (var j = 0; j < n; j++) { let c = cluCry(cl, j); g += colGlow(c, ro, rd); if (i == 0) { pl += basePool(c, ro); } }
    if (min(tn.x, tn.y) > t1) { break; }
    if (tn.x < tn.y) { ci.x += st.x; tn.x += td.x; } else { ci.y += st.y; tn.y += td.y; }
  }
  var o: LG; o.r = g; o.p = pl;
  return o;
}

// ---------------------------------------------------------------- wandering light wisps (shared by sprites + lighting)
const NWISP: i32 = 6;
fn wispPos(k: i32, t: f32) -> vec3f {
  let kf = f32(k);
  let i = 9 + k * 5;                       // anchored beside the tour path at z = 100, 200, ... 600
  let a = ZTAB[i];
  let side = select(-1.0, 1.0, (k & 1) == 0);
  let c = vec3f(a.x + side * 36.0, a.y + 3.0, -80.0 + 20.0 * f32(i));
  return c + vec3f(sin(t * 0.23 + kf * 1.7) * 13.0, sin(t * 0.37 + kf * 2.9) * 7.0, sin(t * 0.19 + kf * 0.8) * 18.0);
}
fn wispCol(k: i32) -> vec3f {
  switch (k % 4) {
    case 0: { return C_AQU; }
    case 1: { return mix(C_AME, vec3f(1.0), 0.25); }
    case 2: { return C_MAG; }
    default: { return C_CIT; }
  }
}
// diffuse-ish light of the wisps on a surface (compact support 80 m)
fn wispLight(p: vec3f, n: vec3f) -> vec3f {
  // wisps sit at z = 100 + 100 k (+-18 m) and light 80 m: only the two bracketing ones can reach p
  var L = vec3f(0.0);
  let k0 = i32(floor((p.z - 100.0) / 100.0));
  for (var j = 0; j < 2; j++) {
    let k = k0 + j;
    if (k < 0 || k >= NWISP) { continue; }
    let d = wispPos(k, F.time) - p;
    let r2 = dot(d, d);
    if (r2 < 6400.0) {
      let w = 1.0 - r2 / 6400.0;
      L += wispCol(k) * ((max(dot(n, d), 0.0) * inverseSqrt(r2 + 1e-3) * 0.8 + 0.2) * w * w * 260.0 / (r2 + 40.0));
    }
  }
  return L;
}
// the two rifts as seen by secondary rays (the engine draws them only for primary rays): a glowing lens
// in its z-plane, so refraction / reflection show the rift bent and doubled
fn riftSeen(ro: vec3f, rd: vec3f, t1: f32) -> vec3f {
  var c = vec3f(0.0);
  for (var k = 0; k < 2; k++) {
    let P = select(vec3f(0.0), vec3f(20.0, 55.0, 620.0), k == 1);
    let tz = (P.z - ro.z) / select(rd.z, 1e-6, abs(rd.z) < 1e-6);
    if (tz > 0.0 && tz < t1) {
      let q = (ro.xy + rd.xy * tz - P.xy) / vec2f(9.0, 17.0);
      let r = length(q);
      let sw = 0.5 + 0.5 * sin(atan2(q.y, q.x) * 3.0 + r * 9.0 - F.time * 1.5);
      let col = mix(vec3f(0.75, 0.95, 0.9), vec3f(1.0, 0.85, 0.55), sw);
      c += col * (smoothstep(1.0, 0.92, r) * (0.9 + 0.6 * sw) + exp(-pow((r - 1.0) * 14.0, 2.0)) * 3.0) * exp(-fogOD(ro, rd, 0.0, tz));
    }
  }
  return c;
}

// ---------------------------------------------------------------- the contract
fn dimRender(ro: vec3f, rd: vec3f, tMin: f32, tMax: f32, pix: vec2f) -> Out {
  var o: Out;
  o.trans = 0.0;
  var acc = vec3f(0.0);
  var thr = vec3f(1.0);
  var r0 = ro; var d0 = rd; var ta = tMin; var tb = min(tMax, 4000.0); var mode = 0;
  // light-shaft volumes are integrated after the loop (keeps register pressure out of trace/shading)
  var vP = vec2f(tMin, tMin); var vT = vP; var lake2 = false; var miss = false; var rc = 1.0; var lw = vec2f(0.0);
  for (var b = 0; b < 2; b++) {
    let h = trace(r0, d0, ta, tb, mode);
    let cut = b == 0 && h.kind == 0 && tMax < FAR;
    let te = select(h.t, tMax, cut);
    let T = exp(-fogOD(r0, d0, ta, te));
    if (b == 0) { vP = vec2f(ta, te); } else { vT = vec2f(ta, te); lake2 = true; }
    if (b == 0 && h.kind == 0) {
      // miss; when cut by a portal: in-scatter of [tMin, tMax] only
      if (cut) { acc = MIST * (1.0 - T) + h.glow; o.trans = T; o.dist = tMax; }
      else { acc = MIST + h.glow; o.dist = FAR; }
      miss = true;
      break;
    }
    acc += thr * (MIST * (1.0 - T) + h.glow);
    if (b == 0) { o.dist = h.t; }
    if (h.kind == 0) {
      // refraction rays end at 320 m: what lies beyond is the glowing hall, not black
      acc += thr * T * select(MIST, (mistSky(d0) + skyline(d0)) * 1.2 + bright(d0) * 0.3, mode == 1);
      break;
    }
    let p = r0 + d0 * h.t;
    var go = false;
    var loc = vec3f(0.0);
    if (h.kind == 1) {
      // black mirror lake
      let fp = h.t * F.pxAngle;
      var n = select(vec3f(0.0, 1.0, 0.0), lakeNormal(p, min(fp / max(abs(d0.y), 0.02), fp * 30.0)), b == 0);
      var rr = reflect(d0, n);
      rr = normalize(vec3f(rr.x, max(rr.y, 0.003), rr.z));
      let fr = 0.02 + 0.98 * pow(1.0 - sat(dot(rr, n)), 5.0);
      if (b == 0) {
        // the reflection is integrated analytically after the loop (soft crystal glow columns + light volumes)
        lw = vec2f(T * (1.0 - fr), T);
        thr *= T * fr * vec3f(0.80, 0.78, 0.88);
        r0 = p + vec3f(0.0, 0.02, 0.0); d0 = rr; mode = 2;
        vT = vec2f(0.0, 280.0); lake2 = true;
        break;
      } else {
        loc = env(rr) * max(fr, 0.12) * 0.7;
      }
    } else if (h.kind == 2) {
      loc = shadeVault(p, d0, select(h.t, (h.t + vP.y) * 1.15, mode == 1), h.t, b == 0 || mode == 1, h.sub, h.cell.x);
    } else {
      let c = hitCry(h);  // grid (3) or hero (4) crystal
      let n = cryClip(c, r0, d0).nn;
      if (b == 0) {
        let cosi = sat(-dot(n, d0));
        let fr = 0.045 + 0.955 * pow(1.0 - cosi, 5.0);
        // horizontal growth striations on the prism faces (footprint-filtered)
        let fp0 = h.t * F.pxAngle / max(cosi, 0.2);
        let ya = dot(p - c.b, c.a);
        let side = 1.0 - smoothstep(0.05, 0.2, abs(dot(n, c.a)));
        let stri = 1.0 + side * 0.24 * (noise2(vec2f(ya * 1.3, c.seed * 7.0)) - 0.5) * exp(-pow(fp0 * 3.0, 2.0));
        let rf = reflect(d0, n);
        loc = (env(rf) + skyline(rf)) * (fr * stri * DBG[0]);
        // world-anchored micro glints (inclusions / micro-facets) that switch on as the view direction sweeps
        let tg = normalize(cross(c.a, n) + vec3f(1e-4, 0.0, 0.0));
        let sg = 0.9;
        let ug = vec2f(dot(p - c.b, tg), ya) / sg;
        let gc = floor(ug);
        let gh = hash22(gc + vec2f(c.seed, c.seed * 0.37));
        let gd = ug - gc - (0.2 + 0.6 * gh);
        let rg = max(0.07, 1.5 * fp0 / sg);
        let gph = fract(gh.y * 7.0 + dot(d0, vec3f(2.3, 3.1, 1.7)) * 0.3 + F.time * 0.04);
        let gon = smoothstep(0.07, 0.0, abs(gph - 0.5)) * step(0.8, gh.x) * (1.0 - smoothstep(0.15, 0.45, fp0 / sg));
        loc += (vec3f(0.65) + 0.35 * spectrum(gh.x * 3.0)) * (34.0 * gon * exp(-dot(gd, gd) / (rg * rg)) * (0.07 / rg) * (0.07 / rg));
        // body sheen: key light from the fissures above + violet up-fill from the lake -> faces separate in value
        loc += c.col * faceLight(n) * (0.07 * (1.0 - fr) * DBG[1]);
        loc += mix(c.col, vec3f(1.0), 0.4) * wispLight(p, n) * (0.35 * (1.0 - fr));
        let ior = 1.55;
        var din = refract(d0, n, 1.0 / ior);
        if (dot(din, din) < 0.5) { din = d0; }
        let ex = cryClip(c, p, din);
        let L = max(ex.tf, 0.0);
        let pe = p + din * L;
        let em = cryInterior(c, p, din, L);
        let nl = vec3f(dot(n, c.u), dot(n, c.a), dot(n, cross(c.a, c.u)));
        let fid = round(atan2(nl.z, nl.x) * 0.9549297) + select(0.0, 7.0, nl.y > 0.3);
        let ft = 0.8 + 0.4 * hash11(c.seed * 3.1 + fid);
        let absorb = exp(-((vec3f(1.0) - c.col) * 0.07 + 0.002) * min(L, 2.5 * c.r + 4.0)) * ft;   // long axial chords: saturated, never black
        loc += (1.0 - fr) * em * (ft * mix(0.1, 0.55, smoothstep(100.0, 400.0, h.t)) * DBG[2]);
        // art-directed exit: every entry facet shifts (6-13 deg, alternating sign) and slightly compresses the view
        // behind, so the ceiling cells / spires / rift stay recognisable through the body but jump at each facet edge
        let tf = normalize(cross(c.a, n) + vec3f(1e-4, 0.0, 0.0));
        let hf = hash22(vec2f(c.seed * 1.37, fid * 3.1 + 0.7));
        let sx = select(-1.0, 1.0, (i32(fid) & 1) == 0) * (0.10 + 0.12 * hf.x);
        let sy = (hf.y - 0.5) * 0.2;
        let dg = normalize(d0 + tf * (sx - 0.15 * dot(p - c.b, tf) / c.r) + c.a * sy);
        let bw = brightW(dg);
        let fringe = vec3f(brightW(normalize(dg - tf * 0.03)).r - bw.r, 0.0, brightW(normalize(dg + tf * 0.03)).b - bw.b) * 0.5;
        loc += (1.0 - fr) * absorb * fringe * DBG[3];
        if (h.t < 420.0) {
          go = true;
          r0 = pe + dg * 0.02; d0 = dg; ta = 0.0; tb = 1400.0; mode = 1;
        } else {
          loc += (1.0 - fr) * absorb * (mistSky(dg) * 0.8 + bright(dg)) * DBG[3];
        }
        // crisp bevel highlights along the edges, coverage-faded with the footprint
        let fp = h.t * F.pxAngle;
        let e = cryEdge(c, p);
        // thin bright Fresnel/TIR line: narrow core + faint skirt, strongest on near/mid spires
        let ew = max(0.05, fp * 1.4);
        let ek = 1.0 - smoothstep(0.0, ew, e);
        let edge = (ek * ek * 1.6 + (1.0 - smoothstep(0.0, ew * 2.5, e)) * 0.25) * min(1.0, 0.07 / max(fp, 1e-4)) * smoothstep(0.5, 4.0, p.y - LAKE_Y);
        loc += edge * DBG[4] * (mistSky(reflect(rd, normalize(n + rd * 0.6))) * 2.0 + brightW(reflect(rd, n)) * 0.5 + vec3f(0.22, 0.2, 0.26) + c.col * (0.35 + 0.45 * c.glow));
        // star glints sitting on the edges: world-anchored (edge cell along the axis), flashing smoothly with view angle
        let ec = ya / 3.0; let ei = floor(ec);
        let eh = hash22(vec2f(ei + fid * 17.0, c.seed));
        let eo = (ec - ei - 0.25 - 0.5 * eh.x) * 3.0;
        let er = max(0.12, 1.5 * fp);
        let eon = smoothstep(0.09, 0.0, abs(fract(eh.y * 5.0 + dot(d0, vec3f(1.7, 2.9, 2.3)) * 0.35) - 0.5)) * step(0.45, eh.y);
        loc += vec3f(1.0, 0.95, 1.0) * (28.0 * eon * exp(-(eo * eo + e * e) / (er * er)) * (0.12 / er) * (0.12 / er) * (1.0 - smoothstep(0.25, 0.6, fp)));
        let wl = p.y - LAKE_Y;
        // waterline: the base dissolves into a low glow + mist instead of a straight dark cut
        loc += (MIST * 1.5 + c.col * (0.06 + 0.12 * c.glow * breathe(c.seed))) * (0.8 * exp(-max(wl, 0.0) / max(3.0, fp * 3.0)));
        acc += thr * T * loc;
        loc = vec3f(0.0);
        thr *= T * (1.0 - fr) * absorb * (2.1 * DBG[3]);   // the refracted background dominates the clear body
      } else {
        // analytic blur of the lake reflection: coverage from how deep the reflected ray passes inside the prism
        // (closest approach to the axis here, chord length in shadeCrySimple) against a blur radius growing with the
        // reflected distance -> soft, no hard silhouette
        loc = shadeCrySimple(c, r0, d0, h.t, n, 1.0);
      }
    }
    var lc = loc;
    if (b == 1 && mode == 1) {
      let hm = thr / max(max(thr.r, thr.g), max(thr.b, 1e-6));
      let h2 = hm * sqrt(hm);
      let lwt = vec3f(0.2126, 0.7152, 0.0722);
      lc = min(mix(lc, h2 * (dot(lc, lwt) / max(dot(h2, lwt), 0.05)), 0.45), vec3f(0.9));   // gained refraction: no blown spots
    }
    acc += thr * T * lc;
    if (!go) { break; }
  }
  if (lw.y > 0.0) {
    // deep violet water body (dominant looking steeply down) + the rainbow fans' soft light pools, broken by ripples
    let p = r0;
    let n = normalize(d0 - rd);
    let rip = sat(0.55 + 45.0 * (n.x - n.z) + 0.8 * (noise2(p.xz * 0.3 + vec2f(F.time * 0.15, 0.0)) - 0.5));
    let pool = fanPool(p, SHA1, vec3f(0.4867, -0.5354, 0.6907), vec3f(0.8174, 0.0, -0.5760), 0.22, 160.0) * 0.16
             + fanPool(p, SHB1, vec3f(-0.7682, -0.3585, 0.5300), vec3f(0.5679, 0.0, 0.8231), 0.20, 170.0) * 0.11;
    acc += lw.x * vec3f(0.020, 0.007, 0.046) + lw.y * pool * rip;
    let gl = lakeGlow(r0, d0, vT.y);
    acc += thr * (MIST + vec3f(1.0) - exp(-gl.r)) + lw.y * gl.p;
  }
  // shafts + fans for the primary segment and (if any) the lake-reflection segment
  for (var k = 0; k < 2; k++) {
    let s = k == 1;
    if (s && (miss || !lake2)) { break; }
    // thr / r0 / d0 still hold the secondary (lake reflection or refraction) segment after the loop
    let lo = select(ro, r0, s); let ld = select(rd, d0, s); let lt = select(vP, vec2f(vT.x, mix(max(tb, vT.y), vT.y, rc)), s);
    var v = lightVol(lo, ld, lt.x, lt.y);
    if (s) { v += riftSeen(lo, ld, lt.y); }
    acc += select(vec3f(1.0), thr, s) * v;
  }
  o.col = acc;
  return o;
}

// ---------------------------------------------------------------- particles: luminous motes with prismatic twinkle
fn dimParticle(id: u32) -> Particle {
  var p: Particle;
  p.alpha = 0.0; p.vel = vec3f(0.0); p.soft = 0.0;
  let t = F.time;
  if (id < u32(NWISP * 24)) {
    // wisp: a bright core with a trail of sparks along its recent path
    let k = i32(id / 24u); let j = f32(id % 24u);
    let h = hash33(vec3f(f32(id), 7.0, 1.0)) - 0.5;
    let wc = wispCol(k);
    if (j == 0.0) {
      p.pos = wispPos(k, t);
      p.size = 1.1;
      p.col = mix(wc, vec3f(1.0), 0.12) * 11.0;
    } else {
      let lag = j * 0.16;
      p.pos = wispPos(k, t - lag) + h * (0.6 + 0.25 * j);
      let f = 1.0 - j / 24.0;
      let tw = 0.4 + 0.6 * pow(0.5 + 0.5 * sin(t * 9.0 + j * 2.3 + h.x * 20.0), 2.0);
      p.size = 0.12 + 0.12 * f;
      p.col = wc * (2.8 * f * f * tw);
      p.soft = 0.0;
    }
    // near fade by on-screen size (radius as a fraction of frame height): head never a frame-filling glow, sparks small
    let rh = p.size / (max(length(p.pos - F.cam), 1e-3) * 2.0 * F.tanFov);
    p.col *= 1.0 - select(smoothstep(0.012, 0.03, rh), smoothstep(0.035, 0.10, rh), j == 0.0);
    return p;
  }
  let h = hash33(vec3f(f32(id), 3.0, 9.0));
  let h2 = hash33(vec3f(f32(id), 5.0, 1.0));
  let box = 110.0;
  let drift = vec3f(sin(t * 0.07 + h.x * 6.0) * 4.0, t * (0.15 + h.y * 0.35), cos(t * 0.09 + h.z * 6.0) * 4.0);
  p.pos = wrapNear(h * box + drift, box);
  let dc = length(p.pos - F.cam);
  let big = h2.x > 0.985;                                   // ~1.5%: large soft out-of-focus motes
  let s3 = h2.y * h2.y * h2.y;
  p.size = select(0.025 + 0.11 * s3, 0.35 + 0.3 * h2.y, big);
  // big motes fade by on-screen size (radius / frame height), small ones by distance
  let near = select(smoothstep(6.0, 22.0, dc), 1.0 - smoothstep(0.012, 0.05, p.size / (max(dc, 1e-3) * 2.0 * F.tanFov)), big);
  let fade = (1.0 - smoothstep(box * 0.3, box * 0.48, dc)) * near;
  let tw = pow(0.5 + 0.5 * sin(t * (1.5 + 2.0 * h.y) + h.x * 40.0), 3.0);
  let tint = mix(famCol(p.pos.xz, 0.5, h2.z), spectrum(h.z + t * 0.05), 0.25);
  p.col = mix(vec3f(1.0), tint, 0.75) * (fade * select((0.25 + 2.2 * tw) * (0.4 + 1.2 * s3), 0.12, big));
  p.soft = 0.0;
  return p;
}
