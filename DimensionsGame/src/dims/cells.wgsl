// ===== cells.wgsl — CELL VOID (ring index 2) =====
// Fully analytic (no sphere tracing): three rotated, jittered grid DDAs at incommensurate scales plus a few
// hand-placed hero cells collect candidate cells along the ray; candidates are sorted front-to-back and each is
// shaded from exact ray / sphere-union chords: double membrane shell, cytoplasm, nuclei with envelope, nucleoli,
// gaussian organelle blobs and an exterior halo. Mitosis = a 2-lobe union driven by a per-cell clock.

const FOG_K: f32 = 1.0 / 330.0;          // void extinction (1/m)
const KEY_L = vec3f(0.40, 0.80, 0.45);   // soft key direction (normalised in use)
const MAXC: i32 = 7;                     // max candidates per ray

// grid levels: world->grid rotation, cell size, far limit
const M0 = mat3x3f(0.876035, 0.242450, -0.416871, 0.011534, 0.853651, 0.520717, 0.482110, -0.460974, 0.745032);
const M1 = mat3x3f(0.658121, 0.376815, 0.651834, -0.723601, 0.077340, 0.685872, 0.208034, -0.923054, 0.323563);
const M2 = mat3x3f(0.324024, -0.354299, -0.877201, 0.473917, 0.863284, -0.173620, 0.818786, -0.359463, 0.447633);

var<private> cT0: array<f32, 7>;          // bound entry t (sort key)
var<private> cK: array<u32, 7>;           // packed key: 10-bit x/y/z grid cell (+512), 2-bit level (3 = hero)
var<private> nC: i32;

fn lvRot(lv: i32) -> mat3x3f {
  if (lv == 0) { return M0; }
  if (lv == 1) { return M1; }
  return M2;
}
fn lvG(lv: i32) -> f32 { return select(select(22.0, 78.0, lv == 1), 280.0, lv == 0); }
fn lvOff(lv: i32) -> vec3f { return vec3f(0.37, 0.11, 0.73) * f32(lv + 1); }
fn lvPres(lv: i32) -> f32 { return select(select(0.52, 0.50, lv == 1), 0.48, lv == 0); }
fn lvFar(lv: i32) -> f32 { return select(select(172.0, 690.0, lv == 1), 1610.0, lv == 0); }
// (ranges sit where void fog x aerial perspective leave < ~2 % of a cell's light)
fn lvFade(lv: i32, t: f32) -> f32 {
  if (lv == 2) { return 1.0 - smoothstep(110.0, 170.0, t); }
  if (lv == 1) { return 1.0 - smoothstep(480.0, 680.0, t); }
  return 1.0 - smoothstep(1250.0, 1600.0, t);
}

// slow, bounded global current (per level, so layers drift with a little parallax)
fn flow(lv: i32, t: f32) -> vec3f {
  let k = f32(lv) * 1.7;
  return vec3f(sin(t * 0.021 + k), sin(t * 0.017 + 1.3 + k) * 0.6, sin(t * 0.013 + 2.1 - k)) * 7.0;
}

// ---------------- tour / portal keep-out (mirrors cells.json) ----------------
const NPATH: i32 = 8;
fn pathPt(i: i32) -> vec3f {
  let o = F.portal[1].xyz;
  switch (i) {
    case 0: { return vec3f(0.0, 0.0, -80.0); }
    case 1: { return vec3f(0.0, 0.0, 60.0); }
    case 2: { return vec3f(14.0, -4.0, 170.0); }
    case 3: { return vec3f(8.0, -2.0, 300.0); }
    case 4: { return vec3f(12.0, 6.0, 420.0); }
    case 5: { return vec3f(30.0, 18.0, 540.0); }
    case 6: { return o - vec3f(0.0, 0.0, 60.0); }
    default: { return o + vec3f(0.0, 0.0, 80.0); }
  }
}
fn segDist(p: vec3f, a: vec3f, b: vec3f) -> f32 {
  let pa = p - a; let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0));
}

// ---------------- hero cells (hand placed) ----------------
const NHERO: i32 = 13;
const NKEEP: i32 = 7;   // heroes 7.. form one colony with a single keep-out sphere
const CLU = vec3f(10.0, -30.0, 450.0);
// xyz centre, w radius
fn heroA(i: i32) -> vec4f {
  switch (i) {
    case 0: { return vec4f(-84.0, 16.0, 98.0, 50.0); }     // colossal cell looming by the IN portal
    case 1: { return vec4f(68.0, -14.0, 236.0, 38.0); }    // giant the tour glides past
    case 2: { return vec4f(42.0, 0.0, 402.0, 20.0); }      // hero mitosis
    case 4: { return vec4f(-20.0, 6.0, 125.0, 8.0); }      // tour dividers at staggered stages
    case 5: { return vec4f(-18.0, -2.0, 290.0, 11.0); }
    case 6: { return vec4f(-12.0, 32.0, 505.0, 10.0); }
    case 3: { return vec4f(82.0, -8.0, 350.0, 27.0); }     // foreground framing for the still
    // morula-like colony: a tight clump below the path, behind/right of the hero in the still
    case 7: { return vec4f(CLU + vec3f(0.0, 0.0, 0.0), 7.0); }
    case 8: { return vec4f(CLU + vec3f(9.5, 3.0, -4.0), 6.0); }
    case 9: { return vec4f(CLU + vec3f(-6.0, 8.0, 5.0), 5.5); }
    case 10: { return vec4f(CLU + vec3f(-3.0, -7.5, -7.0), 6.0); }
    case 11: { return vec4f(CLU + vec3f(4.0, -4.0, 9.5), 5.0); }
    default: { return vec4f(CLU + vec3f(-9.0, 1.0, -3.0), 4.5); }
  }
}
// x species, y divider (0/1), z clock phase, w hash seed
fn heroB(i: i32) -> vec4f {
  switch (i) {
    case 0: { return vec4f(0.0, 0.0, 0.0, 11.0); }
    case 1: { return vec4f(1.0, 0.0, 0.0, 23.0); }
    case 2: { return vec4f(0.0, 1.0, 0.21, 37.0); }
    case 4: { return vec4f(1.0, 1.0, 0.192, 61.0); }
    case 5: { return vec4f(0.0, 1.0, 0.175, 73.0); }
    case 6: { return vec4f(1.0, 1.0, 0.275, 89.0); }
    case 8: { return vec4f(1.0, 0.0, 0.0, 103.0); }
    case 9: { return vec4f(0.0, 0.0, 0.0, 117.0); }
    case 10: { return vec4f(1.0, 0.0, 0.0, 131.0); }
    case 11: { return vec4f(0.0, 0.0, 0.0, 149.0); }
    case 12: { return vec4f(0.0, 0.0, 0.0, 163.0); }
    case 7: { return vec4f(0.0, 0.0, 0.0, 97.0); }
    default: { return vec4f(0.0, 0.0, 0.0, 51.0); }
  }
}

// orientation quaternion (x, y, z, w); hero 2's division axis is near vertical so it reads side-on
fn heroQ(i: i32) -> vec4f {
  switch (i) {
    case 2: { return vec4f(0.5320, 0.5555, 0.4663, 0.4382); }   // axis vertical and side-on to the still camera
    case 4: { return vec4f(0.1, -0.05, 0.62, 0.78); }
    case 5: { return vec4f(-0.08, 0.12, 0.6, 0.79); }
    case 6: { return vec4f(0.05, 0.2, 0.58, 0.79); }
    case 1: { return vec4f(0.3, 0.5, -0.2, 0.8); }
    default: { return vec4f(0.1, 0.2, 0.3, 0.9); }
  }
}

// static (time independent) keep-out test for a sphere: portals, approach tubes, tour path, heroes
fn keepOut(c: vec3f, r: f32, skipHero: bool) -> bool {
  // tight box around every keep-out volume (portals/tubes/path/heroes), grown by r
  if (c.x < -230.0 - r || c.x > 140.0 + r || c.y < -66.0 - r || c.y > 82.0 + r || c.z < -108.0 - r || c.z > 748.0 + r) { return false; }  // (x lower bound covers the review-pose sightline cone)
  if (segDist(c, vec3f(0.0, 0.0, -80.0), vec3f(0.0, 0.0, 80.0)) < r + 26.0) { return true; }
  let o = F.portal[1].xyz;
  if (segDist(c, o - vec3f(0.0, 0.0, 80.0), o + vec3f(0.0, 0.0, 80.0)) < r + 26.0) { return true; }
  for (var i = 1; i < NPATH - 2; i++) {
    if (segDist(c, pathPt(i), pathPt(i + 1)) < r + 14.0) { return true; }
  }
  // clear sightline from the review pose to the hero mitosis
  {
    let ax = normalize(vec3f(-76.0, -4.0, 14.0));
    let v = c - vec3f(118.0, 4.0, 388.0);
    let sc = clamp(dot(v, ax), 0.0, 330.0);
    if (length(v - ax * sc) < r + (4.0 + 0.24 * sc) * mix(0.45, 1.15, hk13(floor(c * 0.37)))) { return true; }
  }
  if (!skipHero) {
    if (length(c - CLU) < r + 24.0) { return true; }
    for (var i = 0; i < NKEEP; i++) {
      let h = heroA(i);
      let ext = h.w * select(1.25, 2.1, heroB(i).y > 0.5);
      if (length(c - h.xyz) < r + ext) { return true; }
    }
  }
  return false;
}

// ---------------- per-cell core parameters ----------------
struct Core {
  c: vec3f,        // centre (world, animated)
  R: f32,          // base radius (m)
  bnd: f32,        // bound radius incl. halo (m)
  div: f32,        // 1 = this cell runs the mitosis clock
  h: vec3f,        // hash seeds
  h2: vec3f,
  anchor: vec3f,   // static world anchor (for keep-out)
  ok: bool,
  sp: f32,         // species 0 teal .. 1 violet
  ph0: f32,        // mitosis clock phase offset
  per: f32,        // mitosis period (s)
  q: vec4f,        // orientation quaternion (local x = division axis)
}
const EXT_DIV: f32 = 2.02;   // body extent of a divider in units of R
const EXT_REST: f32 = 1.20;
const HALO_X: f32 = 0.24;    // halo reach beyond the membrane in units of lobe radius

// multiply-free float hashes (integer multiplies are slow on the dev iGPU); inputs are small integer-valued floats
fn hk33(p: vec3f) -> vec3f {
  var p3 = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}
fn hk13(p: vec3f) -> f32 {
  var p3 = fract(p * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
// static (time independent) part of a grid cell, all in grid units; cheap enough for every DDA step
struct GStat { ok: bool, h: vec3f, h2: vec3f, ag: vec3f, Rg: f32, ext: f32 }
const DRIFT: f32 = 0.03;     // per-cell Lissajous drift amplitude (grid units)
fn gridStatic(lv: i32, cell: vec3f) -> GStat {
  var g: GStat;
  g.h = hk33(cell + vec3f(f32(lv) * 173.0 + 0.5, 0.25, 0.75));
  g.ok = g.h.x < lvPres(lv);
  if (!g.ok) { return g; }
  let h = g.h;
  g.h2 = fract(h.zxy * vec3f(31.37, 17.11, 23.93) + h.yzx * vec3f(13.71, 29.17, 7.33));
  let dv = h.y < 0.42;
  let s = fract(h.z * 7.13 + g.h2.y);
  g.Rg = select(mix(0.05, 0.27, s * s * s), mix(0.05, 0.19, s * s), dv);
  g.ext = select(EXT_REST, EXT_DIV, dv);
  let jr = max(0.5 - DRIFT - g.Rg * (g.ext + HALO_X) * 1.04, 0.0);
  g.ag = cell + 0.5 + (g.h2 * 2.0 - 1.0) * jr;
  return g;
}

fn gridCore(lv: i32, cell: vec3f, t: f32) -> Core {
  var k: Core;
  let G = lvG(lv);
  let g = gridStatic(lv, cell);
  let h = g.h; let h2 = g.h2;
  k.h = h; k.h2 = h2;
  k.ok = g.ok;
  k.div = select(0.0, 1.0, g.ext > 1.5);
  let w = vec3f(0.050, 0.041, 0.063) * (0.7 + 0.6 * h.zxy);
  let dl = vec3f(sin(t * w.x + h.y * 40.0), sin(t * w.y + h2.z * 40.0), sin(t * w.z + h2.x * 40.0)) * DRIFT;
  let Mt = transpose(lvRot(lv));
  k.anchor = Mt * ((g.ag - lvOff(lv)) * G);
  k.c = Mt * ((g.ag + dl - lvOff(lv)) * G) + flow(lv, t);
  k.R = g.Rg * G;
  k.bnd = k.R * (g.ext + HALO_X) * 1.04;
  k.sp = step(0.64, h2.z);
  k.ph0 = fract(h.z * 3.7 + h2.x * 1.3);
  k.per = 46.0 + 24.0 * h2.y;
  k.q = vec4f(h2 * 2.0 - 1.0, fract(h.y * 7.77 + h.z) * 2.0 - 1.0);
  return k;
}

// hero centre + bound radius only (no hashing): cheap enough for every pixel
fn heroBound(i: i32, t: f32) -> vec4f {
  let A = heroA(i); let B = heroB(i);
  let sw = select(2.5, 0.6, i >= NKEEP);   // colony members barely drift (they touch)
  return vec4f(A.xyz + vec3f(sin(t * 0.05 + B.w), sin(t * 0.043 + B.w * 2.0) * 0.6, sin(t * 0.037 + B.w * 3.0)) * sw,
               A.w * (select(EXT_REST, EXT_DIV, B.y > 0.5) + HALO_X) * 1.04);
}
fn heroCore(i: i32, t: f32) -> Core {
  var k: Core;
  let A = heroA(i); let B = heroB(i);
  k.h = hash33(vec3f(B.w, 3.0, 9.0));
  k.h2 = hash33(vec3f(B.w, 17.0, 1.0));
  k.div = B.y;
  k.R = A.w;
  k.anchor = A.xyz;
  let hb = heroBound(i, t);
  k.c = hb.xyz;
  k.bnd = hb.w;
  k.ok = true;
  k.sp = B.x;
  k.ph0 = B.z;
  k.per = 60.0;
  k.q = heroQ(i);
  return k;
}

fn coreOf(lv: i32, id: vec3f, t: f32) -> Core {
  if (lv >= 3) { return heroCore(i32(id.x), t); }
  return gridCore(lv, id, t);
}

// smooth pseudo-random field in [0,1] from a few sines (no hashing); fine for large-scale masks
fn sfield(q: vec3f) -> f32 {
  return 0.5 + 0.5 * sin(dot(q, vec3f(2.3, 0.9, -1.4)) + 1.3 * sin(dot(q, vec3f(-0.7, 1.9, 1.1)) + 0.7))
                     * sin(dot(q, vec3f(1.1, -1.7, 2.2)) + 1.1 * sin(dot(q, vec3f(1.6, 0.4, 1.3)) + 2.0));
}
// full validity of a grid cell (keep-out + no overlap with the containing bigger-level cells); static
fn cellValid(lv: i32, g: GStat) -> bool {
  let G = lvG(lv);
  let aw = transpose(lvRot(lv)) * ((g.ag - lvOff(lv)) * G);
  let rb = g.Rg * G * g.ext;
  {
    // colonies separated by empty void (cheap sine fields, two scales): small cells live almost only inside
    // colonies, giants are thinned less
    let dens = smoothstep(0.42, 0.72, sfield(aw * (1.0 / 420.0) + vec3f(3.1, 7.7, 1.9)))
             * smoothstep(0.22, 0.60, sfield(aw * (1.0 / 125.0) + vec3f(5.3, 1.1, 8.2)));
    // keep a few mid-size cells drifting beside the last stretch before the OUT rift (keep-out still applies)
    let late = select(0.0, 0.55 * smoothstep(500.0, 560.0, aw.z) * (1.0 - smoothstep(680.0, 740.0, aw.z)), lv == 1);
    if (fract(g.h.x * 37.31 + g.h.z) > select(max(dens, late), mix(0.30, 1.0, dens), lv == 0)) { return false; }
  }
  if (keepOut(aw, rb + DRIFT * G * 1.8 + 12.0, false)) { return false; }
  for (var b = 0; b < lv; b++) {
    let Gb = lvG(b);
    let gb = gridStatic(b, floor(lvRot(b) * aw / Gb + lvOff(b)));
    if (gb.ok) {
      let awb = transpose(lvRot(b)) * ((gb.ag - lvOff(b)) * Gb);
      let rbb = gb.Rg * Gb * gb.ext;
      if (length(awb - aw) < rb + rbb + 2.0 * DRIFT * Gb + 2.0) { return false; }
    }
  }
  return true;
}

fn pushCand(t0: f32, t1: f32, lv: i32, id: vec3f) {
  var i = nC;
  if (i >= MAXC) {
    if (t0 >= cT0[MAXC - 1]) { return; }
    i = MAXC - 1;
  } else {
    nC = nC + 1;
  }
  for (var n = 0; n < MAXC; n++) {
    if (i == 0) { break; }
    if (cT0[i - 1] <= t0) { break; }
    cT0[i] = cT0[i - 1]; cK[i] = cK[i - 1];
    i -= 1;
  }
  let c = bitcast<vec3u>(vec3i(id) + 512) & vec3u(1023u);
  cT0[i] = t0; cK[i] = c.x | (c.y << 10u) | (c.z << 20u) | (u32(lv) << 30u);
}

// ray vs sphere -> (t0, t1), empty when t0 > t1
fn sphIv(ro: vec3f, rd: vec3f, c: vec3f, r: f32) -> vec2f {
  let oc = ro - c;
  let b = dot(oc, rd);
  let q = dot(oc, oc) - r * r;
  let disc = b * b - q;
  if (disc <= 0.0) { return vec2f(1.0, -1.0); }
  let s = sqrt(disc);
  return vec2f(-b - s, -b + s);
}

// all three grid levels in ONE loop nest (keeps the shader small: a single inlined copy)
fn gatherGrid(ro: vec3f, rd: vec3f, tLo: f32, tHi0: f32, t: f32) {
 for (var lv = 0; lv < 3; lv++) {
  let tHi = min(tHi0, lvFar(lv));
  if (tHi <= tLo) { continue; }
  let G = lvG(lv);
  let M = lvRot(lv);
  let fl = flow(lv, t);
  let o = M * (ro - fl) / G + lvOff(lv);
  var d = M * rd / G;
  d = select(d, select(vec3f(-1e-7), vec3f(1e-7), d >= vec3f(0.0)), abs(d) < vec3f(1e-7));
  let inv = 1.0 / d;
  let st = sign(d);
  var cell = floor(o + d * tLo);
  var tm = (cell + max(st, vec3f(0.0)) - o) * inv;
  let tdl = abs(inv);
  let id2 = 1.0 / dot(d, d);
  for (var i = 0; i < 40; i++) {
    let g = gridStatic(lv, cell);
    if (g.ok) {
      // bound test in grid space (|d| = 1/G, so t stays in metres)
      let oc = o - g.ag;
      var ex = g.ext;
      if (ex > 1.5) {    // divider: bound by the current mitosis extent, not the worst case
        let dc = divClock(fract(t / (46.0 + 24.0 * g.h2.y) + fract(g.h.z * 3.7 + g.h2.x * 1.3)));
        ex = max(abs(dc.pa) + dc.ra, abs(dc.pb) + dc.rb) * 1.11;
      }
      let rb = g.Rg * (ex + HALO_X) * 1.04 + DRIFT;
      let b = dot(oc, d) * id2;
      let disc = b * b - (dot(oc, oc) - rb * rb) * id2;
      if (disc > 0.0) {
        let sq = sqrt(disc);
        let t0 = -b - sq; let t1 = -b + sq;
        if (t1 > tLo && t0 < tHi && (nC < MAXC || t0 < cT0[MAXC - 1])) {
          if (all(abs(cell) < vec3f(500.0)) && cellValid(lv, g)) { pushCand(t0, t1, lv, cell); }
        }
      }
    }
    let tn = min(tm.x, min(tm.y, tm.z));
    if (tn > tHi) { break; }
    if (nC >= MAXC && tn > cT0[MAXC - 1]) { break; }
    if (tm.x <= tm.y && tm.x <= tm.z) { cell.x += st.x; tm.x += tdl.x; }
    else if (tm.y <= tm.z) { cell.y += st.y; tm.y += tdl.y; }
    else { cell.z += st.z; tm.z += tdl.z; }
  }
 }
}

// ---------------- cell shading ----------------
// quaternion orientation * slow spin about the division axis (local x) * gentle precession
fn cellRot(q0: vec4f, h: vec3f, t: f32) -> mat3x3f {
  let q = normalize(q0 + vec4f(1e-4, 0.0, 0.0, 0.0));
  let x = q.x; let y = q.y; let z = q.z; let w = q.w;
  let Q = mat3x3f(1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y + w * z), 2.0 * (x * z - w * y),
                  2.0 * (x * y - w * z), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z + w * x),
                  2.0 * (x * z + w * y), 2.0 * (y * z - w * x), 1.0 - 2.0 * (x * x + y * y));
  let a = t * (0.010 + 0.02 * h.z) + h.x * 6.0;
  let b = 0.30 * sin(t * 0.017 + h.y * 20.0);
  let ca = cos(a); let sa = sin(a); let cb = cos(b); let sb = sin(b);
  let Rz = mat3x3f(cb, sb, 0.0, -sb, cb, 0.0, 0.0, 0.0, 1.0);
  let Rx = mat3x3f(1.0, 0.0, 0.0, 0.0, ca, sa, 0.0, -sa, ca);
  return Q * Rz * Rx;
}
// low-order membrane wobble, |w| <= ~1
fn wob(u: vec3f, t: f32, s: vec3f) -> f32 {
  return 0.55 * sin(dot(u, vec3f(2.1, 0.7, -1.3)) + t * 0.47 + s.x)
       + 0.30 * sin(dot(u, vec3f(-0.9, 2.6, 1.4)) + t * 0.36 + s.y)
       + 0.20 * sin(dot(u, vec3f(2.4, -1.8, 4.5)) - t * 0.58 + s.z);
}
// cheap 3D value noise in [0,1] (integer hash), for small-scale textures in cell-local space
fn vnoise(p: vec3f) -> f32 {
  let i = floor(p); let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  let x0 = mix(hk13(i), hk13(i + vec3f(1.0, 0.0, 0.0)), u.x);
  let x1 = mix(hk13(i + vec3f(0.0, 1.0, 0.0)), hk13(i + vec3f(1.0, 1.0, 0.0)), u.x);
  let x2 = mix(hk13(i + vec3f(0.0, 0.0, 1.0)), hk13(i + vec3f(1.0, 0.0, 1.0)), u.x);
  let x3 = mix(hk13(i + vec3f(0.0, 1.0, 1.0)), hk13(i + vec3f(1.0, 1.0, 1.0)), u.x);
  return mix(mix(x0, x1, u.y), mix(x2, x3, u.y), u.z);
}
// union length of two (clipped) intervals
fn ulen(e0: f32, x0: f32, e1: f32, x1: f32) -> f32 {
  return max(x0 - e0, 0.0) + max(x1 - e1, 0.0) - max(min(x0, x1) - max(e0, e1), 0.0);
}

// union length of three (clipped) intervals (inclusion-exclusion)
fn ulen3(a: vec2f, b: vec2f, c: vec2f) -> f32 {
  let la = max(a.y - a.x, 0.0); let lb = max(b.y - b.x, 0.0); let lc = max(c.y - c.x, 0.0);
  let ab = max(min(a.y, b.y) - max(a.x, b.x), 0.0);
  let ac = max(min(a.y, c.y) - max(a.x, c.x), 0.0);
  let bc = max(min(b.y, c.y) - max(b.x, c.x), 0.0);
  let abc = max(min(min(a.y, b.y), c.y) - max(max(a.x, b.x), c.x), 0.0);
  return la + lb + lc - ab - ac - bc + abc;
}
// clipped ray interval through the neck ellipsoid (semi axes ax along x, ar across), shrunk by dd
fn neckIv(lo: vec3f, ld: vec3f, ax: f32, ar: f32, dd: f32, tl: f32, th: f32) -> vec2f {
  let ex = ax - dd; let er = ar - dd;
  if (er <= 0.0 || ex <= 0.0) { return vec2f(1.0, 0.0); }
  let s = vec3f(1.0 / ex, 1.0 / er, 1.0 / er);
  let o = lo * s; let d = ld * s;
  let ia = 1.0 / max(dot(d, d), 1e-12);
  let tc = -dot(o, d) * ia;
  let q = o + d * tc;
  let w = sqrt(max(1.0 - dot(q, q), 0.0) * ia);
  return vec2f(max(tc - w, tl), min(tc + w, th));
}
fn lobeIv(L: Lobe, f: f32, ia: f32, tl: f32, th: f32) -> vec2f {
  let r = L.r * f;
  let w = sqrt(max(r * r - L.b2, 0.0) * ia);
  return vec2f(max(L.tc - w, tl), min(L.tc + w, th));
}

struct Div { pa: f32, ra: f32, pb: f32, rb: f32, act: f32, nr: f32 }
// mitosis clock. Lobe A sits at x = pa, lobe B at x = pb (cell local, units of R); B is inside A while resting.
fn divClock(ph: f32) -> Div {
  var d: Div;
  if (ph < 0.30) {
    d.pa = 0.0; d.pb = 0.0; d.ra = 1.0; d.rb = smoothstep(0.02, 0.28, ph); d.act = 0.0; d.nr = 0.0;
  } else if (ph < 0.80) {
    let u = (ph - 0.30) / 0.50;
    let w = smoothstep(0.0, 1.0, u);
    let h = 0.80 * (w + 0.11 * sin(TAU * w));   // ends with the daughters just touching
    let r = mix(1.0, 0.80, smoothstep(0.0, 0.75, u));
    d.pa = -h; d.pb = h; d.ra = r; d.rb = r; d.act = sin(PI * u);
    // neck: oblate fill of the cleavage furrow, thinning into a midbody bridge, then gone
    let yc = sqrt(max(r * r - h * h, 0.0));
    d.nr = clamp(yc + 0.14 * r, 0.07 * r, 0.86 * r) * smoothstep(0.0, 0.1, u) * (1.0 - smoothstep(0.8, 0.98, u));
  } else {
    let e = smoothstep(0.0, 1.0, (ph - 0.80) / 0.20);
    d.pa = -0.80 * (1.0 - e); d.ra = mix(0.80, 1.0, e);
    d.pb = 0.80 + 0.70 * e; d.rb = 0.80 * (1.0 - e); d.act = 0.0; d.nr = 0.0;
  }
  return d;
}

struct Shd { e: vec3f, tau: f32, tr: f32 }

// gaussian blob of a point p (cell-local units) seen along the local ray o + d t; ia = 1/|d|^2
fn blob(p: vec3f, o: vec3f, d: vec3f, ia: f32, s2: f32) -> f32 {
  let w = p - o;
  let wd = dot(w, d);
  let b2 = max(dot(w, w) - wd * wd * ia, 0.0);
  return exp(-b2 / s2);
}

// per-lobe ray data: closest-approach parameter, squared impact parameter, (wobbled) radius
struct Lobe { tc: f32, b2: f32, r: f32 }
fn lobeOf(c: vec3f, r0: f32, lo: vec3f, ld: vec3f, ia: f32, t: f32, ws: vec3f, amp: f32) -> Lobe {
  let oc = lo - c;
  let tc = -dot(oc, ld) * ia;
  let q = oc + ld * tc;
  let b2 = dot(q, q);
  let b = sqrt(b2);
  let r = r0 * (1.0 + amp * wob(q / max(b, 1e-6), t, ws) * smoothstep(0.0, 0.55 * max(r0, 1e-3), b));
  return Lobe(tc, b2, r);
}
fn sphLobe(c: vec3f, r0: f32, lo: vec3f, ld: vec3f, ia: f32) -> Lobe {
  let oc = lo - c;
  let tc = -dot(oc, ld) * ia;
  let q = oc + ld * tc;
  return Lobe(tc, dot(q, q), r0);
}
// union chord length (world m) through two lobes scaled by f, clipped to [lo, hi]
fn uchord(A: Lobe, B: Lobe, f: f32, ia: f32, lo: f32, hi: f32) -> f32 {
  let ra = A.r * f; let rb = B.r * f;
  let wa = sqrt(max(ra * ra - A.b2, 0.0) * ia);
  let wb = sqrt(max(rb * rb - B.b2, 0.0) * ia);
  return ulen(max(A.tc - wa, lo), min(A.tc + wa, hi), max(B.tc - wb, lo), min(B.tc + wb, hi));
}

// omnidirectional rift irradiance (same falloff as portalLight, no cosine): wrap + forward scatter for translucent cells
fn riftGlow(p: vec3f) -> vec3f {
  var c = vec3f(0.0);
  for (var j = 0; j < 2; j++) {
    let d = F.portal[j].xyz - p;
    c += F.portalCol[j].rgb * ((0.55 + 0.45 * F.portal[j].w) * 500.0 / (dot(d, d) + 150.0));
  }
  return c;
}
const NUC_C = vec3f(1.0, 0.24, 0.52);
const NOL_C = vec3f(1.0, 0.62, 0.78);

// aerial perspective on top of the void fog: mid = softer/dimmer, far = faint desaturated glow
fn aerial(e: vec3f, tc: f32) -> vec3f {
  let ap = smoothstep(50.0, 650.0, tc);
  return mix(e, vec3f(luma(e)) * vec3f(0.7, 0.9, 1.3), 0.55 * ap) * (1.0 - 0.45 * ap);
}
fn memCol(k: Core) -> vec3f { return mix(vec3f(0.22, 1.0, 0.82), vec3f(0.52, 0.50, 1.0), k.sp) * mix(0.85, 1.15, k.h.x); }
// cells smaller than ~12 px: a soft bokeh-like glow with a brighter nuclear core (no occlusion, never a dark disc)
fn bokehShd(lv: i32, k: Core, ro: vec3f, rd: vec3f, tc: f32) -> Shd {
  var o: Shd;
  let q = k.c - ro - rd * tc;
  let fp = max(tc, 0.5) * F.pxAngle;
  let r0 = k.R * 0.95;
  let sg = max(r0, 1.4 * fp);
  let x2 = dot(q, q) / (sg * sg);
  let nrm = (r0 * r0) / (sg * sg);
  let gain = lvFade(lv, tc) * mix(0.4, 1.45, k.h2.x * k.h2.x);
  let rim = smoothstep(0.25, 0.9, x2) * (1.0 - smoothstep(0.85, 1.25, x2));
  o.e = aerial((memCol(k) * (0.10 * exp(-1.4 * x2) + 0.12 * rim * smoothstep(3.0, 9.0, r0 / fp))
               + NUC_C * (0.24 * exp(-7.0 * x2))) * (nrm * gain), tc);
  o.tau = 0.0;
  o.tr = tc;
  return o;
}

fn shadeCell(lv: i32, id: vec3f, ro: vec3f, rd: vec3f, tLo: f32, tHi: f32) -> Shd {
  let t = F.time;
  let k = coreOf(lv, id, t);
  var o: Shd; o.e = vec3f(0.0); o.tau = 0.0;
  let tcw = clamp(dot(k.c - ro, rd), tLo + 0.01, tHi);
  let pxW = k.R / (max(tcw, 0.5) * F.pxAngle);
  if (pxW < 10.0) { return bokehShd(lv, k, ro, rd, tcw); }
  let h = k.h; let h2 = k.h2;
  let dv = k.div > 0.5;
  var ph = 0.30;
  if (dv) { ph = fract(t / k.per + k.ph0); }
  if (dv && lv < 3 && fract(h2.y * 7.1) < 0.22) { ph = 0.64 + 0.04 * sin(t * 0.2 + h.x * 9.0); }   // diplo-form: a pinched pair that stays joined
  let dc = divClock(ph);
  let br = sin(t * (0.45 + 0.3 * h2.z) + h.y * 30.0);
  let R = k.R * (1.0 + 0.035 * br);   // breathing
  let gp = 1.0 + 0.22 * br;           // glow pulses with the breath
  // frame (axis x = division axis), mild anisotropy
  let rot = cellRot(k.q, h, t);
  // shape variety: amoeboid wobble, flattened and rod-like bodies (all scale factors <= 1: bounds hold)
  let hv = fract(h.y * 13.7 + h2.z * 3.1);
  let amp = select(select(0.09 + 0.09 * hv, 0.085, lv == 3), 0.075, dv);
  var S = vec3f(1.0, mix(0.78, 1.0, h.z), mix(0.80, 1.0, h2.x));
  if (lv == 3) { S = vec3f(1.0, mix(0.9, 1.0, h.z), mix(0.9, 1.0, h2.x)); }
  else if (dv) { S = vec3f(1.0, mix(0.88, 1.0, h.z), mix(0.88, 1.0, h2.x)); }
  else if (fract(hv * 7.3) < 0.16) { S = vec3f(1.0, 0.56, 0.62); }
  let iS = 1.0 / (S * R);
  let lo = ((ro - k.c) * rot) * iS;          // rot^T * (ro - c), scaled
  let ld = (rd * rot) * iS;
  let ia = 1.0 / max(dot(ld, ld), 1e-12);
  let cA = vec3f(dc.pa, 0.0, 0.0); let cB = vec3f(dc.pb, 0.0, 0.0);
  let A = lobeOf(cA, dc.ra, lo, ld, ia, t, h * 40.0, amp);
  var B = A;
  if (dv) { B = lobeOf(cB, dc.rb, lo, ld, ia, t, h * 40.0, amp); }
  let tcm = clamp(min(A.tc, B.tc), tLo, tHi);
  o.tr = max(tcm, tLo + 0.01);
  let fade = lvFade(lv, tcm);
  if (fade <= 0.0) { return o; }
  let fpl = max(tcm, 0.5) * F.pxAngle / R;   // pixel footprint in local units
  let pxR = 1.0 / fpl;                        // cell radius in pixels
  // 1 = small on screen or deep in the void: rim melts into a soft, defocused body glow
  let dd = smoothstep(200.0, 1300.0, tcm);
  let far = max(smoothstep(46.0, 6.0, pxR), dd);
  let wD = smoothstep(10.0, 16.0, pxR) * (1.0 - smoothstep(0.5, 0.62, dd));   // detail LOD weight (crossfaded)
  let detail = wD > 0.0;
  let memC = memCol(k);
  let gain = fade * mix(0.4, 1.45, h2.x * h2.x);
  // halo (outside the membrane, compact support)
  let xA = max(sqrt(A.b2) - A.r, 0.0) / (HALO_X * max(dc.ra, 1e-3));
  let xB = max(sqrt(B.b2) - B.r, 0.0) / (HALO_X * max(dc.rb, 1e-3));
  // only where the closest approach lies ahead of the ray start: with the camera inside a bound sphere the
  // line's closest approach can be behind the eye, and the halo would then project through the camera
  let hl = max(pow(max(1.0 - xA, 0.0), 3.0) * smoothstep(tLo, tLo + 0.3 * R, A.tc),
               pow(max(1.0 - xB, 0.0), 3.0) * smoothstep(0.0, 0.3, dc.rb) * smoothstep(tLo, tLo + 0.3 * R, B.tc));
  o.e = memC * ((0.045 + 0.05 * far) * hl * gain * gp);
  // body chord (union of lobes + furrow neck)
  let IA = lobeIv(A, 1.0, ia, tLo, tHi);
  let IB = lobeIv(B, 1.0, ia, tLo, tHi);
  let hasNeck = dc.nr > 0.0;
  // neck reaches well into both lobes so its outline meets theirs at a shallow angle: a smooth concave waist
  let nax = max(0.5 * (dc.pb - dc.pa) + 0.3 * dc.ra, 0.05);
  var IN = vec2f(1.0, 0.0);
  if (hasNeck) { IN = neckIv(lo, ld, nax, dc.nr, 0.0, tLo, tHi); }
  let Lc = ulen3(IA, IB, IN);
  if (Lc <= 0.0) { return o; }
  let inA = IA.y > IA.x; let inB = IB.y > IB.x; let inN = IN.y > IN.x;
  let tF = min(min(select(1e9, IA.x, inA), select(1e9, IB.x, inB)), select(1e9, IN.x, inN));
  o.tr = 0.5 * (tF + max(max(select(-1e9, IA.y, inA), select(-1e9, IB.y, inB)), select(-1e9, IN.y, inN)));
  let tau = mix(0.40, 0.62, smoothstep(24.0, 40.0, R)) * Lc / R;   // giants: denser interior, what is behind reads as behind
  let Tc = exp(-tau);
  let Th = exp(-0.5 * tau);
  // distant / tiny cells barely occlude: they read as glows, never as dark holes in the haze
  let occ = fade * (1.0 - 0.85 * smoothstep(80.0, 600.0, tcm)) * (1.0 - 0.6 * far);
  o.tau = tau * occ;
  // --- membrane: double shell (exact for the union), >= ~1.3 px wide, softened with distance
  // cleavage furrow: the membrane softens and widens where it pinches in (no drawn hoop, no hard seam)
  let pe = lo + ld * tF;
  let wz = pe.x / (0.32 * dc.ra);
  let wst = select(0.0, exp(-wz * wz) * smoothstep(0.0, 0.25, dc.act + 0.1), hasNeck);
  let dm = clamp(max(0.016, 1.3 * fpl) * (1.0 + tcm / 1000.0) * (1.0 + 2.5 * wst), 0.0, 0.22);
  var mem = Lc - ulen3(lobeIv(A, 1.0 - dm, ia, tLo, tHi), lobeIv(B, 1.0 - dm, ia, tLo, tHi),
                       select(vec2f(1.0, 0.0), neckIv(lo, ld, nax, dc.nr, dm * 0.85, tLo, tHi), hasNeck));
  if (detail) {
    mem += 0.45 * wD * (ulen3(lobeIv(A, 1.0 - 2.5 * dm, ia, tLo, tHi), lobeIv(B, 1.0 - 2.5 * dm, ia, tLo, tHi),
                         select(vec2f(1.0, 0.0), neckIv(lo, ld, nax, dc.nr, dm * 2.1, tLo, tHi), hasNeck))
                 - ulen3(lobeIv(A, 1.0 - 3.5 * dm, ia, tLo, tHi), lobeIv(B, 1.0 - 3.5 * dm, ia, tLo, tHi),
                         select(vec2f(1.0, 0.0), neckIv(lo, ld, nax, dc.nr, dm * 2.95, tLo, tHi), hasNeck)));
  }
  mem = max(mem, 0.0) / (dm * R);
  // front surface normal (local)
  var nl = normalize(pe - select(cB, cA, inA && (!inB || IA.x <= IB.x)));
  if (inN && IN.x <= tF + 1e-4) { nl = normalize(pe / vec3f(nax * nax, dc.nr * dc.nr, dc.nr * dc.nr)); }
  let Ll = normalize((normalize(KEY_L) * rot) / S);   // key light, local frame
  var tex = 1.0;
  if (detail) {
    let ft = vec3f(t * 0.05, -t * 0.035, t * 0.04);
    let rg = 1.0 - abs(2.0 * noise3(pe * 4.0 + ft + h * 9.0) - 1.0);          // ridged: fine flowing filaments
    tex = 1.0 + wD * ((1.0 - smoothstep(0.08, 0.35, fpl * 9.0)) * (rg * rg * rg - 0.25) * 1.6
              + (1.0 - smoothstep(0.12, 0.45, fpl * 14.0)) * (vnoise(pe * 14.0 - ft * 2.0 + h2 * 9.0) - 0.5) * 0.5);
  }
  let pulse = 0.8 + 0.6 * smoothstep(0.5, 1.0, sin(dot(nl, vec3f(0.6, 0.8, 0.0)) * 3.0 - t * 0.6 + h.x * 20.0));
  o.e += memC * (0.075 * mem * max(tex, 0.2) * pulse * (1.0 + 0.9 * wst) * (0.75 + 0.45 * dot(nl, Ll)) * (1.0 - 0.5 * smoothstep(46.0, 6.0, pxR))
                 * (0.55 + 0.45 * Tc) * gain);
  // rift light: two-sided wrap + forward scatter through the membrane, so cells glow in the rift's colour
  let pg = riftGlow(ro + rd * o.tr);
  o.e += pg * mix(memC, vec3f(1.0), 0.35) * ((0.03 + 0.05 * mem) * fade);
  // --- cytoplasm: emission ~ (1 - T), granular, brighter toward the key light (transmitted)
  let pm = lo + ld * o.tr - cA;
  let bq = dot(pm, Ll);
  let tL = -bq + sqrt(max(bq * bq - dot(pm, pm) + dc.ra * dc.ra, 0.0));
  var gran = 1.0;
  if (detail) {
    let pg = pm * 8.0 + vec3f(0.0, t * 0.06, 0.0) + h2 * 5.0;
    let c1 = vnoise(pg);
    let a1 = 1.0 - smoothstep(0.12, 0.45, fpl * 8.0);
    let rr = 1.0 - abs(2.0 * c1 - 1.0);   // giants: the same noise, ridged, reads as an internal reticulum
    let rg = smoothstep(20.0, 30.0, R);
    gran = 1.0 + wD * (a1 * mix((c1 - 0.5) * 1.1, pow(rr, 8.0) * 2.4 - 0.3, rg)
                     + (1.0 - smoothstep(0.10, 0.40, fpl * 26.0)) * (vnoise(pg * 3.3 + 7.1) - 0.5) * 0.9);
  }
  let cytC = mix(vec3f(0.035, 0.44, 0.40), vec3f(0.15, 0.13, 0.50), k.sp);
  // limb-weighted body: darker centre, brighter edge-on rim at every distance
  var bn2 = A.b2 / max(A.r * A.r, 1e-6);
  if (dv) { bn2 = min(bn2, B.b2 / max(B.r * B.r, 1e-6)); }
  let limb = 0.45 + 0.75 * clamp(bn2, 0.0, 1.0) * clamp(bn2, 0.0, 1.0);
  // vacuole cells: a large clear sap vacuole pushes the nucleus aside
  let vac = false;
  let nDir = normalize(h2 - 0.5 + vec3f(1e-3, 0.0, 0.0));
  var vacF = 0.0;
  if (vac) {
    // projected disc of the vacuole (impact parameter only): clear interior + thin tonoplast rim
    let wv = cA - nDir * 0.55 - lo;
    let wvd = dot(wv, ld);
    let bv = sqrt(max(dot(wv, wv) - wvd * wvd * ia, 0.0));
    let ww = max(dm * 1.4, 0.012);
    vacF = 1.0 - smoothstep(0.30 - ww, 0.30, bv);
    let dr = (bv - 0.30) / ww;
    o.e += memC * (0.05 * exp(-dr * dr) * (1.0 - 0.5 * far) * gain);
  }
  o.e += cytC * ((1.0 - Tc) * gran * (0.5 + exp(-1.7 * tL)) * (1.0 + 0.5 * far) * limb * (1.0 - 0.85 * vacF) * gain * gp);
  o.e += pg * cytC * ((1.0 - Tc) * 0.6 * fade);
  let pnA = pm + cA - (cA + (h2 - 0.5) * 0.36 * dc.ra);
  o.e += NUC_C * ((1.0 - Tc) * (0.10 + 0.14 * far) * exp(-2.5 * dot(pnA, pnA)) * gain * gp);
  // --- nuclei (one per lobe; they separate ahead of the lobes), envelope, chromatin, nucleolus
  let act = dc.act;
  let nOff = (h2 - 0.5) * 0.36;
  let nA = cA + (nOff - vec3f(0.22 * act, 0.0, 0.0)) * dc.ra;
  let nB = cB + (nOff + vec3f(0.22 * act, 0.0, 0.0)) * dc.rb;
  let rnA = dc.ra * (mix(0.32, 0.46, h.z) - 0.07 * act);
  let rnB = dc.rb * (mix(0.32, 0.46, h.z) - 0.07 * act);
  let NA = sphLobe(nA, rnA, lo, ld, ia);
  var NB = NA;
  if (dv) { NB = sphLobe(nB, rnB, lo, ld, ia); }
  let N0 = uchord(NA, NB, 1.0, ia, tLo, tHi);
  let nk = Th * (1.0 - 0.5 * dd) * gain * (0.8 + 0.4 * (0.5 + 0.5 * sin(t * 0.42 + h.z * 31.0)));   // nuclei breathe
  if (N0 > 0.0) {
    let dn = clamp(max(0.012, 1.3 * fpl) * (1.0 + tcm / 700.0), 0.0, 0.1) / 0.4;
    let env = (N0 - uchord(NA, NB, 1.0 - dn, ia, tLo, tHi)) / (dn * 0.4 * R);
    let tauN = 0.6 * N0 / R;
    o.tau += tauN * occ;
    var chrom = 1.0;
    if (detail) {
      let tn = clamp(select(NB.tc, NA.tc, NA.b2 * rnB * rnB <= NB.b2 * rnA * rnA), tLo, tHi);
      let pn = (lo + ld * tn) * 11.0 + vec3f(t * 0.05, 0.0, -t * 0.04) + h * 3.0;
      let c1 = vnoise(pn);
      let c2 = vnoise(pn * 2.7 + 5.3);
      let cn = (c1 - 0.5) * (1.0 - smoothstep(0.12, 0.45, fpl * 11.0)) + (c2 - 0.5) * 0.7 * (1.0 - smoothstep(0.12, 0.45, fpl * 30.0));
      chrom = 1.0 + wD * cn * (2.0 + 1.8 * act);
    }
    o.e += NUC_C * ((0.6 * (1.0 - exp(-tauN)) * max(chrom, 0.08) + 0.05 * env * (1.0 - 0.6 * far)) * nk);
  }
  // nucleoli
  let s0 = 0.085 * dc.ra;
  let sn = max(s0, 1.2 * fpl);
  let nd = normalize(h - 0.5 + 1e-3) * 0.12;
  var nol = blob(nA + nd * dc.ra, lo, ld, ia, sn * sn);
  if (dv) { nol += blob(nB + nd * dc.rb, lo, ld, ia, sn * sn) * smoothstep(0.2, 0.6, dc.rb); }
  o.e += NOL_C * (3.2 * nol * (s0 * s0) / (sn * sn) * (1.0 - 0.7 * act) * (1.0 - 0.6 * far) * nk);
  // organelles (streaming bright specks), only when the cell is big on screen
  if (pxR > 30.0) {
    let so = 0.009 * min(1.0, 18.0 / R);
    let sz2 = max(so, 1.3 * fpl) * max(so, 1.3 * fpl);
    let ok = (so * so) / sz2 * 9.0 * smoothstep(30.0, 50.0, pxR) * nk;
    for (var j = 0; j < 8; j++) {
      let hj = fract(vec3f(0.6180, 0.4142, 0.7321) * (f32(j) + 1.0) * 7.0 + h * vec3f(13.1, 17.3, 11.7));
      let lb = j < 4 || !dv;
      let r = select(dc.rb, dc.ra, lb);
      let a1 = t * (0.06 + 0.12 * hj.y) + hj.x * 6.28;
      let a2 = hj.z * 6.28 + 0.4 * sin(t * 0.07 + hj.y * 9.0);
      let pp = select(cB, cA, lb) + r * (0.45 + 0.42 * hj.x) * vec3f(cos(a1), sin(a1) * cos(a2), sin(a1) * sin(a2));
      o.e += select(vec3f(1.0, 0.60, 0.15), vec3f(0.5, 1.0, 0.28), hj.z > 0.62) * (blob(pp, lo, ld, ia, sz2) * r * ok);
    }
  }
  o.e = aerial(o.e, tcm);
  let wB = smoothstep(14.0, 10.0, pxW);
  if (wB > 0.0) {
    let bb = bokehShd(lv, k, ro, rd, tcw);
    o.e = mix(o.e, bb.e, wB); o.tau = o.tau * (1.0 - wB);
  }
  return o;
}

// ---------------- void ----------------
fn voidCol(rd: vec3f) -> vec3f {
  let tt = F.time * 0.004;
  let a = sin(dot(rd, vec3f(1.7, 0.6, -1.1)) + tt) * sin(dot(rd, vec3f(-0.5, 1.9, 0.8)) + 1.3);
  let b = sin(dot(rd, vec3f(0.9, -1.4, 2.1)) * 1.3 + 2.0 - tt);
  var c = vec3f(0.0035, 0.0068, 0.0150);
  c = mix(c, vec3f(0.0020, 0.0115, 0.0130), smoothstep(-0.4, 0.6, a));
  c = mix(c, vec3f(0.0090, 0.0045, 0.0160), smoothstep(0.0, 0.9, b) * 0.7);
  return c * (0.9 + 0.2 * b);
}

// faint bioluminescent haze in three depth shells (distance from tMin): [0,120) teal, [120,400) violet, [400,inf) blue
const HZ0 = vec3f(0.20, 0.85, 0.75);
const HZ1 = vec3f(0.50, 0.40, 1.00);
const HZ2 = vec3f(0.18, 0.40, 1.00);
const F120: f32 = 0.695144;   // exp(-120 * FOG_K)
const F400: f32 = 0.297565;   // exp(-400 * FOG_K)
var<private> hzA: vec3f;
// cumulative in-scatter of void + haze from tMin to tMin + x (x >= 0), unattenuated by cells
fn cumScat(vc: vec3f, x: f32) -> vec3f {
  let f = exp(-x * FOG_K);
  return vc * (1.0 - f)
       + HZ0 * (hzA.x * (1.0 - max(f, F120)))
       + HZ1 * (hzA.y * (F120 - clamp(f, F400, F120)))
       + HZ2 * (hzA.z * (F400 - min(f, F400)));
}
fn hazeAmp(p: vec3f, s: f32) -> f32 {
  // both sine factors are phase-warped (sfield), so cloud edges curve instead of running straight
  let m = smoothstep(0.50, 0.92, sfield(p * s));
  return m * m;
}

fn dimRender(ro: vec3f, rd: vec3f, tMin: f32, tMax: f32, pix: vec2f) -> Out {
  let t = F.time;
  nC = 0;
  let tHi = min(tMax, 4000.0);
  gatherGrid(ro, rd, tMin, tHi, t);
  for (var i = 0; i < NHERO; i++) {
    let k = heroBound(i, t);
    let iv = sphIv(ro, rd, k.xyz, k.w);
    if (iv.y > tMin && iv.x < tHi && iv.x < iv.y) { pushCand(iv.x, iv.y, 3, vec3f(f32(i), 0.0, 0.0)); }
  }
  let vc = voidCol(rd);
  let tw = vec3f(0.0, 1.7, 3.1) + t * vec3f(0.011, -0.007, 0.009);
  hzA = vec3f(0.030 * hazeAmp(ro + rd * 70.0, 1.0 / 90.0),
              0.060 * hazeAmp(ro + rd * 240.0 + tw * 20.0, 1.0 / 210.0),
              0.066 * hazeAmp(ro + rd * 800.0 - tw * 40.0, 1.0 / 520.0));
  var T = 1.0;
  var col = vec3f(0.0);
  var fPrev = 1.0;
  var xPrev = 0.0;
  var cPrev = vec3f(0.0);
  var wS = 0.0; var wI = 0.0;
  for (var i = 0; i < MAXC; i++) {
    if (i >= nC || T < 0.01) { break; }
    let key = cK[i];
    let s = shadeCell(i32(key >> 30u), vec3f(vec3i(vec3u(key, key >> 10u, key >> 20u) & vec3u(1023u)) - 512), ro, rd, tMin, tMax);
    xPrev = max(s.tr - tMin, xPrev);
    let fT = exp(-xPrev * FOG_K);
    let cs = cumScat(vc, xPrev);
    col += (cs - cPrev) * T;
    cPrev = cs;
    fPrev = fT;
    let c = s.e * (fT * T);
    col += c;
    let wl = luma(c);
    wS += wl * wl; wI += wl * wl / max(s.tr, 0.1);
    T *= exp(-s.tau);
  }
  var res: Out;
  if (tMax < FAR) {
    let xE = max(tMax - tMin, xPrev);
    col += (cumScat(vc, xE) - cPrev) * T;
    res.col = col; res.trans = T * exp(-xE * FOG_K); res.dist = tMax;
  } else {
    let bg = (cumScat(vc, 1e9) - cPrev) * T;
    col += bg;
    let wb = luma(bg);
    wS += wb * wb; wI += wb * wb / FAR;
    res.col = col;
    res.trans = T;   // lets the rift halo shine through translucent cells (GUIDE: translucent scenes)
    res.dist = clamp(wS / max(wI, 1e-30), tMin, FAR);
  }
  return res;
}

// ---------------- particles: plankton / vesicle motes at three depths ----------------
fn dimParticle(id: u32) -> Particle {
  var p: Particle;
  let fid = f32(id);
  let h = hash33(vec3f(fid, 3.0, 1.0));
  let g = hash33(vec3f(fid, 9.0, 4.0));
  let grp = select(select(2u, 1u, id % 10u < 9u), 0u, id % 10u < 6u);
  let box = select(select(380.0, 130.0, grp == 1u), 40.0, grp == 0u);
  let t = F.time;
  let wander = vec3f(sin(t * (0.11 + 0.1 * g.x) + h.y * 30.0), sin(t * (0.09 + 0.1 * g.y) + h.z * 30.0),
                     sin(t * (0.10 + 0.1 * g.z) + h.x * 30.0)) * (0.6 + 1.5 * f32(grp));
  let cur = vec3f(0.12, 0.05, 0.08) * t * (1.0 + f32(grp));
  p.pos = wrapNear(h * box + wander + cur, box);
  let d = length(p.pos - F.cam);
  let fadeB = 1.0 - smoothstep(box * 0.30, box * 0.47, d);
  let sz = select(select(mix(0.45, 1.1, g.y), mix(0.06, 0.16, g.y), grp == 1u), mix(0.012, 0.03, g.y), grp == 0u);
  // near fade tied to on-screen size (radius as a fraction of frame height), so a sprite fades over many
  // frames while it swells instead of blinking out as it passes the camera; groups 0/1 fade while still small
  let rh = sz / (max(d, 1e-3) * 2.0 * F.tanFov);
  // groups 0/1 also vanish over the last metres: at tour speed (~1.07 m/frame) a mote closer than ~4 m sweeps
  // tens of pixels per frame and would read as a one-frame flash, so it is already invisible by then
  let fadeN = select((1.0 - smoothstep(0.006, 0.012, rh)) * smoothstep(3.0, 8.0, d), 1.0 - smoothstep(0.018, 0.10, rh), grp == 2u);
  let tw = 0.55 + 0.45 * sin(t * (0.5 + g.x) + g.y * 40.0);
  var c = mix(vec3f(0.35, 0.95, 0.85), vec3f(0.6, 0.62, 1.0), step(0.7, g.z));
  c = select(c, vec3f(1.0, 0.65, 0.25), g.x > 0.88);
  let lum = select(select(0.25, 0.9, grp == 1u), 2.2, grp == 0u);
  p.size = sz;
  p.col = c * (lum * fadeB * fadeN * tw);
  p.alpha = 0.0;
  p.vel = vec3f(0.0);
  p.soft = 0.0;
  return p;
}
