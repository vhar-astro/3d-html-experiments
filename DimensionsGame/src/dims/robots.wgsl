// ===== robots.wgsl — ROBOTS: an endless machine canyon lined with dormant colossi =====
// Cost architecture
//  * analytic: floor plane, the two canyon walls (plane + cornice/ledge boxes), ceiling girders (z-DDA in a thin
//    slab), niche pillars + lintels (per slot boxes), drone bodies.
//  * SDF only inside analytic bounds: the canyon is cut into z-slots (SLOT); even slots hold a seated colossus in
//    a framed niche, odd slots a gear train + piston bank. Per side, the ray's interval inside the wall zone is
//    walked slot by slot and each object's own SDF is sphere-traced only inside its bounding-box interval.
//  * light shafts: a cheap analytic sun-visibility function (canyon rim + ceiling girders) sampled along the ray.
// Local frame of wall-mounted objects: u = distance out of the wall (toward the avenue), v = height above the
// floor, w = z - slot centre. Both sides are mirror images in x.

const FLOOR_Y: f32 = -110.0;
const WALL_X: f32 = 180.0;
const SLOT: f32 = 150.0;
const SLOT_Z0: f32 = 150.0;
const ZONE_U: f32 = 140.0;
const TOP_Y: f32 = 420.0;      // roof plane (sparse openings let the sun in)
const BEAM_Y: f32 = 394.0;
const BEAM_H: f32 = 26.0;
const BEAM_CELL: f32 = 90.0;
const HOLE_C: f32 = 46.0;
const CORNICE_V: f32 = 300.0;
const GEO_FAR: f32 = 2200.0;
const PIL_W: f32 = 100.0;     // pillar centre offset from the robot slot centre (w)

const SUN_COL = vec3f(5.0, 3.0, 1.45);
const SKY_T = vec3f(0.045, 0.080, 0.095);   // cool teal ambient / haze
const GLOW_F = vec3f(0.30, 0.155, 0.055);     // multiply-scattered haze glow down the avenue (sunward, +z)
const GLOW_B = vec3f(0.17, 0.11, 0.065);    // dimmer glow toward -z
const BOUNCE = vec3f(0.08, 0.05, 0.025);    // warm light bounced off the sunlit deck
const AMBER = vec3f(1.0, 0.52, 0.14);

const FOG0: f32 = 0.0013;
const FOG1: f32 = 0.0003;
const FOG_H: f32 = 120.0;
const FOG2: f32 = 0.006;      // smoke collected under the roof: the hall dissolves upward
const FOG_H2: f32 = 70.0;

const GEAR_P: f32 = 8.4;     // circular pitch shared by all wall gears (they mesh)

fn sunL() -> vec3f { return normalize(vec3f(-0.12, 0.45, 0.88)); }

// ---------------- small helpers ----------------
fn safeInv(d: vec3f) -> vec3f { return 1.0 / select(vec3f(1e-9), d, abs(d) > vec3f(1e-9)); }
fn iBox(ro: vec3f, inv: vec3f, bmin: vec3f, bmax: vec3f) -> vec2f {
  let a = (bmin - ro) * inv; let b = (bmax - ro) * inv;
  let tn = min(a, b); let tf = max(a, b);
  return vec2f(max(max(tn.x, tn.y), tn.z), min(min(tf.x, tf.y), tf.z));
}
// normal of the entry face of an axis-aligned box hit at t (ro inside-out safe)
fn boxN(ro: vec3f, inv: vec3f, bmin: vec3f, bmax: vec3f) -> vec3f {
  let a = (bmin - ro) * inv; let b = (bmax - ro) * inv;
  let tn = min(a, b);
  let sg = -sign(inv);
  if (tn.x > tn.y && tn.x > tn.z) { return vec3f(sg.x, 0.0, 0.0); }
  if (tn.y > tn.z) { return vec3f(0.0, sg.y, 0.0); }
  return vec3f(0.0, 0.0, sg.z);
}
fn ext2(d: f32, h: f32) -> f32 { let w = vec2f(d, h); return min(max(w.x, w.y), 0.0) + length(max(w, vec2f(0.0))); }
// box with chamfered corners/edges (c = chamfer size): machined armour look
fn sdCBox(p: vec3f, b: vec3f, c: f32) -> f32 {
  let q = abs(p) - b;
  let d = length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0);
  let a = abs(p);
  let e = max(max(a.x + a.y - b.x - b.y, a.y + a.z - b.y - b.z), a.x + a.z - b.x - b.z) + c;
  return max(d, e * 0.7071);
}
// rounded box oriented along segment a->b (w kept as the second cross axis); hw = half thickness, r = rounding
fn sdSegBox(p: vec3f, a: vec3f, b: vec3f, hw: vec2f, r: f32) -> f32 {
  let ba = b - a; let L = length(ba); let ax = ba / L;
  let s1 = normalize(cross(ax, vec3f(0.0, 0.0, 1.0)));
  let s2 = cross(s1, ax);
  let d = p - (a + b) * 0.5;
  let h = dot(d, ax);
  let taper = 1.0 + 0.12 * h / L;
  return sdRoundBox(vec3f(dot(d, s1), h, dot(d, s2)), vec3f(hw.x * taper, L * 0.5, hw.y * taper), r);
}
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
// box-filtered coverage of the band |x - c| < hw for a footprint fp
fn bandF(x: f32, c: f32, hw: f32, fp: f32) -> f32 {
  let f = max(fp, 1e-4);
  return sat((min(x + 0.5 * f, c + hw) - max(x - 0.5 * f, c - hw)) / f);
}
// box-filtered square wave: average over a window w of [fract(x) < duty]
fn pulseInt(x: f32, duty: f32) -> f32 { return floor(x) * duty + min(fract(x), duty); }
fn pulseF(x: f32, duty: f32, w: f32) -> f32 {
  let ww = max(w, 1e-4);
  return clamp((pulseInt(x + 0.5 * ww, duty) - pulseInt(x - 0.5 * ww, duty)) / ww, 0.0, 1.0);
}

// ---------------- fog ----------------
fn fogDen(y: f32) -> f32 { return FOG0 * exp(-(y - FLOOR_Y) / FOG_H) + FOG1 + FOG2 * exp((min(y, TOP_Y + 40.0) - TOP_Y) / FOG_H2); }
fn fogOD(ro: vec3f, rd: vec3f, t0: f32, t1: f32) -> f32 {
  let k = FOG0 * exp(-(ro.y - FLOOR_Y) / FOG_H);
  let b = rd.y / FOG_H;
  var e = k * (t1 - t0);
  if (abs(b) > 1e-5) { e = k * (exp(-b * t0) - exp(-b * t1)) / b; }
  // roof smoke layer (rising exponential), integrated only up to just above the roof
  var t1c = t1;
  if (rd.y > 1e-4) { t1c = min(t1, max((TOP_Y + 40.0 - ro.y) / rd.y, t0)); }
  let k2 = FOG2 * exp((min(ro.y, TOP_Y + 40.0) - TOP_Y) / FOG_H2);
  let b2 = rd.y / FOG_H2;
  var e2 = k2 * (t1c - t0);
  if (abs(b2) > 1e-5) { e2 = k2 * (exp(b2 * t1c) - exp(b2 * t0)) / b2; }
  return e + e2 + FOG1 * (t1 - t0);
}
// colour of the (non-sun) haze in-scatter seen along direction d
fn hazeAmb(d: vec3f) -> vec3f {
  let hz = (1.0 - 0.75 * smoothstep(0.0, 0.75, abs(d.y))) * (1.0 - 0.6 * smoothstep(0.0, 0.5, -d.y));
  let fz = max(d.z, 0.0); let bz = max(-d.z, 0.0);
  return SKY_T * (0.85 + 0.3 * d.y) + (GLOW_F * fz * fz * fz + GLOW_B * bz * bz * bz) * hz;
}
fn phaseHG(c: f32, g: f32) -> f32 { let g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5)); }
fn sunPhase(c: f32) -> f32 { return 0.7 * phaseHG(c, 0.7) + 0.3 / (4.0 * PI); }

// ---------------- sun visibility (canyon rim + ceiling girders) ----------------
fn crossBeam(c: f32) -> f32 {        // half width of the cross girder in cell c (0 = none)
  let h = hash11(c * 1.37 + 3.0);
  return mix(5.0, 24.0, h * h) * step(0.2, hash11(c + 91.0));
}
fn beamCov(z: f32, x: f32, soft: f32) -> f32 {
  let c = floor(z / BEAM_CELL);
  let dz = abs(z - (c + 0.5) * BEAM_CELL) - crossBeam(c);
  let a = 1.0 - smoothstep(-soft, soft, dz);
  let ax = abs(x);
  let dx = min(abs(ax - 48.0) - 7.0, abs(ax - 128.0) - 10.0);
  let b = 1.0 - smoothstep(-soft, soft, dx);
  return max(a, b);
}
// roof openings: one hashed rectangle in some 46 m cells; returns openness 0..1 (soft edges)
fn roofOpen(xz: vec2f, soft: f32) -> f32 {
  let c = floor(xz / HOLE_C);
  let h = hash33(vec3f(c, 41.0));
  if (abs(xz.x) > WALL_X) { return 0.0; }
  if (h.x > 0.5) { return 0.068 * smoothstep(10.0, 45.0, soft); }
  let ctr = (c + 0.5) * HOLE_C + (h.yz - 0.5) * 8.0;
  // mostly small hatches, some long slots across or along the roof
  let sl = fract(h.x * 7.31);
  var hs = vec2f(mix(4.0, 11.0, h.y), mix(5.0, 12.0, fract(h.z * 9.7)));
  if (sl < 0.25) { hs = vec2f(21.0, 3.0 + 2.0 * h.y); } else if (sl < 0.4) { hs = vec2f(3.0 + 2.0 * h.z, 21.0); }
  let d = abs(xz - ctr) - hs;
  let s = min(soft, 12.0);
  // beyond the hole scale the filtered openness tends to its mean (~7 % of the roof): sparse fixed-offset shaft
  // samples then add smooth haze instead of stamped copies of the hole pattern
  return mix((1.0 - smoothstep(-s, s, d.x)) * (1.0 - smoothstep(-s, s, d.y)), 0.068, smoothstep(10.0, 45.0, soft));
}
fn sunVis(p: vec3f, blur: f32) -> f32 {     // blur: extra edge softness (m) for sparse volumetric samples
  let L = sunL();
  if (p.y > TOP_Y) { return 1.0; }
  let s = (TOP_Y - p.y) / L.y;
  let q = p + L * s;
  let soft = 0.8 + s * 0.008 + blur;
  var v = roofOpen(q.xz, soft);
  if (v > 0.0 && p.y < BEAM_Y) {
    let s1 = (BEAM_Y + BEAM_H * 0.5 - p.y) / L.y;
    let q1 = p + L * s1;
    v *= 1.0 - beamCov(q1.z, q1.x, soft);
  }
  return v;
}

// ---------------- robot SDF (local u,v,w; mirrored in w) ----------------
// prm: x head bow (rad, + = down), y head turn, z arm pose w<0, w arm pose w>0 ; hr = cos/sin of turn, bow
// materials: 1 armour, 9 armour accent, 2 dark mechanics, 3 visor, 4 reactor, 6 cable
const GB: f32 = 3.0;   // group bound: farther than this from a part's box, return the box distance

// spherical armour shell (thickness th) kept above the plane v = cut (in the given frame)
fn shell(p: vec3f, r: f32, th: f32) -> f32 { return abs(length(p) - r) - th; }
fn tilt(p: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(c * p.x - s * p.y, s * p.x + c * p.y); }

// oriented rounded box with a precomputed frame (c centre, ax axis, s1/s2 cross axes, hl half length)
fn segBoxF(p: vec3f, c: vec3f, ax: vec3f, s1: vec3f, s2: vec3f, hl: f32, hw: vec2f, r: f32) -> f32 {
  let d = p - c; let h = dot(d, ax);
  let tp = 1.0 + 0.06 * h / hl;
  return sdRoundBox(vec3f(dot(d, s1), h, dot(d, s2)), vec3f(hw.x * tp, hl, hw.y * tp), r);
}
const HEAD_S: f32 = 1.35;
// robot-local frames used by shading (must match robotSdf)
fn chestFrame(q: vec3f) -> vec3f { return vec3f(rot2(0.2) * (q.xy - vec2f(30.0, 92.0)), q.z); }
fn headFrame(cq: vec3f, hr: vec4f) -> vec3f {
  var h = cq - vec3f(14.0, 58.0, 0.0);
  h = vec3f(hr.x * h.x - hr.y * h.z, h.y, hr.y * h.x + hr.x * h.z);
  return vec3f(hr.z * h.x - hr.w * h.y, hr.w * h.x + hr.z * h.y, h.z) * (1.0 / HEAD_S);
}
fn headToLocal(hq: vec3f, hr: vec4f) -> vec3f {
  let h2 = hq * HEAD_S;
  let h1 = vec3f(hr.z * h2.x + hr.w * h2.y, -hr.w * h2.x + hr.z * h2.y, h2.z);
  let h0 = vec3f(hr.x * h1.x + hr.y * h1.z, h1.y, -hr.y * h1.x + hr.x * h1.z) + vec3f(14.0, 58.0, 0.0);
  return vec3f(vec2f(30.0, 92.0) + rot2(-0.2) * h0.xy, h0.z);
}
fn robotSdf(q: vec3f, prm: vec4f, hr: vec4f, lod: f32) -> vec2f {
  let aw = abs(q.z);
  let lq = vec3f(q.x, q.y, aw);
  // the pedestal itself is analytic; keep it in the SDF only as a contact surface for AO / shadows
  var d = sdBox(q - vec3f(44.0, 24.0, 0.0), vec3f(48.0, 24.0, 64.0));
  var m = 5.0;
  // ---- legs ----
  let gL = sdBox(lq - vec3f(86.0, 42.0, 30.0), vec3f(52.0, 42.0, 20.0));
  if (gL < d && gL > GB) { d = gL; } else if (gL < d) {
    // thigh (tapers toward the knee) + top plate
    let tq = lq - vec3f(76.0, 64.0, 28.0);
    let tk = 1.0 - 0.1 * tq.x / 26.0;
    var e = sdRoundBox(tq, vec3f(26.0, 12.0 * tk, 13.5 * tk), 5.0);
    // shin (flares toward the knee) + foot (sloped instep)
    let sq = lq - vec3f(108.0, 36.0, 30.0);
    e = min(e, sdRoundBox(sq, vec3f(9.5 + 0.07 * sq.y, 25.0, 10.5 + 0.03 * sq.y), 5.0));
    let fq = lq - vec3f(117.0, 6.5, 31.5);
    e = min(e, max(sdRoundBox(fq, vec3f(18.0, 6.5, 12.0), 3.5), (fq.y - 3.0) + 0.42 * (fq.x + 6.0)));
    if (e < d) { d = e; m = 1.0; }
    // knee guard: front half of a spherical shell; shin guard plate; thigh plate
    let kq = lq - vec3f(103.0, 65.0, 29.0);
    var a = sdCBox(vec3f(tilt(kq.xy - vec2f(9.5, 2.0), -0.35), kq.z), vec3f(3.0, 10.0, 10.5), 3.0);
    if (lod < 0.5) {
      let gq = vec3f(tilt(sq.xy - vec2f(10.5, 6.0), 0.07), sq.z);
      a = min(a, sdRoundBox(gq, vec3f(2.2, 19.0, 9.0), 1.2));
      a = min(a, sdRoundBox(tq - vec3f(-2.0, 12.5 * tk, 0.0), vec3f(19.0, 1.8, 11.5), 1.2));
    }
    if (a < d) { d = a; m = 9.0; }
    let j = min(min(sdSphere(lq - vec3f(51.0, 60.0, 26.0), 12.0), sdSphere(lq - vec3f(103.0, 64.0, 29.0), 10.5)),
                sdSphere(lq - vec3f(107.0, 12.0, 31.0), 8.0));
    if (j < d) { d = j; m = 2.0; }
  }
  // ---- pelvis / waist ----
  let gP = sdBox(q - vec3f(38.0, 75.0, 0.0), vec3f(28.0, 29.0, 32.0));
  if (gP < d && gP > GB) { d = gP; } else if (gP < d) {
    var e = sdRoundBox(q - vec3f(38.0, 62.0, 0.0), vec3f(22.0, 12.0, 26.0), 6.0);
    if (lod < 0.5) {
      let fp = vec3f(tilt(q.xy - vec2f(58.0, 60.0), -0.3), q.z);
      e = min(e, sdRoundBox(fp, vec3f(3.0, 11.0, 15.0), 2.0));         // fauld plate
    }
    if (e < d) { d = e; m = 1.0; }
    var a = sdCylinder(q - vec3f(33.0, 84.0, 0.0), 12.0, 14.5);
    if (lod < 0.5) {
      let rv = q.y - 77.0 - clamp(round((q.y - 77.0) / 7.0), 0.0, 2.0) * 7.0;
      a = min(a, sdCylinder(vec3f(q.x - 33.0, rv, q.z), 1.3, 17.0));
    }
    if (a < d) { d = a; m = 2.0; }
  }
  // ---- torso (leaning forward), shoulders, head ----
  let cqx = rot2(0.2) * (q.xy - vec2f(30.0, 92.0));
  let cq = vec3f(cqx, q.z);
  let caw = vec3f(cqx, aw);
  let gU = sdBox(caw - vec3f(17.0, 55.0, 0.0), vec3f(58.0, 66.0, 80.0));   // torso + head
  if (gU < d && gU > GB) { d = gU; } else if (gU < d) {
  let gT = sdBox(caw - vec3f(0.0, 44.0, 0.0), vec3f(40.0, 50.0, 80.0));
  if (gT < d && gT > GB) { d = gT; } else if (gT < d) {
    // V-shaped chest (wider at the top), sternum plate, pectorals, backpack, collar
    let ch = cq - vec3f(2.0, 33.0, 0.0);
    var e = sdRoundBox(ch, vec3f(20.0 - 0.12 * ch.y, 23.0, 27.0 + 0.3 * ch.y), 9.0);
    e = min(e, sdRoundBox(cq - vec3f(-21.0, 36.0, 0.0), vec3f(11.0, 22.0, 24.0), 4.0));
    if (lod < 0.5) {
      let pq = caw - vec3f(17.0, 41.0, 15.0);
      e = min(e, sdRoundBox(vec3f(tilt(pq.xy, 0.25), pq.z), vec3f(5.5, 11.0, 13.0), 3.0));
      e = min(e, sdRoundBox(cq - vec3f(16.0, 11.0, 0.0), vec3f(6.0, 7.0, 15.0), 3.0));
      e = min(e, sdRoundBox(cq - vec3f(-5.0, 57.0, 0.0), vec3f(13.0, 6.0, 21.0), 4.0));
    }
    // reactor socket: the lens sits recessed ~2 m in the sternum
    let rq = cq - vec3f(24.5, 27.0, 0.0);
    e = max(e, -ext2(length(rq.yz) - 6.2, abs(rq.x - 1.0) - 3.2));
    if (e < d) { d = e; m = 1.0; }
    // pauldron: domed shell + two lamellae + a dorsal fin
    let sp = caw - vec3f(0.0, 44.0, 47.0);
    var pa = max(max(shell(vec3f(sp.x, sp.y * 1.3, sp.z), 20.0, 2.6) * 0.77, -(sp.y + 7.0)), -(sp.z + 11.0));
    if (lod < 0.5) {
      let l1 = vec3f(sp.x, sp.y + 11.5, sp.z);
      pa = min(pa, max(max(shell(l1, 21.5, 1.8), abs(l1.y + 1.0) - 3.2), -(l1.z + 2.0)));
      let l2 = vec3f(sp.x, sp.y + 19.0, sp.z);
      pa = min(pa, max(max(shell(l2, 22.5, 1.6), abs(l2.y + 1.0) - 2.8), -(l2.z + 1.0)));
      pa = min(pa, sdRoundBox(sp - vec3f(-1.0, 15.5, 4.0), vec3f(13.0, 4.0, 1.3), 1.0));
    }
    if (pa < d) { d = pa; m = 9.0; }
    // exhaust stacks, reactor ring + core at the sternum
    if (lod < 0.5) {
      var st = min(sdCylinder(caw - vec3f(-21.0, 64.0, 15.0), 13.0, 4.2), sdCylinder(caw - vec3f(-21.0, 76.5, 15.0), 1.2, 5.2));
      st = min(st, sdTorus(vec3f(rq.y, rq.x, rq.z), vec2f(7.5, 2.0)));
      if (st < d) { d = st; m = 2.0; }
    }
    let core = ext2(length(rq.yz) - 6.0, abs(rq.x + 3.0) - 0.8);
    if (core < d) { d = core; m = 4.0; }
    let j = min(sdSphere(caw - vec3f(0.0, 40.0, 43.0), 12.5), sdCapsule(cq, vec3f(4.0, 50.0, 0.0), vec3f(12.0, 61.0, 0.0), 6.5));
    if (j < d) { d = j; m = 2.0; }
  }
    // head: turn (yaw) then bow (pitch) about the neck top
    var hq = cq - vec3f(14.0, 58.0, 0.0);
    hq = vec3f(hr.x * hq.x - hr.y * hq.z, hq.y, hr.y * hq.x + hr.x * hq.z);
    hq = vec3f(hr.z * hq.x - hr.w * hq.y, hr.w * hq.x + hr.z * hq.y, hq.z) * (1.0 / HEAD_S);   // head modelled at 1/HEAD_S
    let gH = sdBox(hq - vec3f(4.0, 14.0, 0.0), vec3f(19.0, 17.0, 15.0)) * HEAD_S;
    if (gH < d && gH > GB) { d = gH; } else if (gH < d) {
      let haw = vec3f(hq.xy, abs(hq.z));
      var hd = sdRoundBox(hq - vec3f(3.0, 12.0, 0.0), vec3f(11.5, 11.5, 10.0), 6.0);                 // helmet
      let bq = hq - vec3f(10.0, 19.5, 0.0);
      hd = min(hd, sdRoundBox(bq, vec3f(10.5, 3.0, 10.5 + 0.18 * bq.x), 1.8));                         // flared brow
      if (lod < 0.5) {
        hd = min(hd, sdRoundBox(hq - vec3f(12.0, 7.0, 0.0), vec3f(5.0, 6.0, 7.5), 2.5));                // mask
        hd = min(hd, sdRoundBox(hq - vec3f(1.0, 24.5, 0.0), vec3f(12.5, 2.4, 1.4), 1.0));               // crest
        hd = min(hd, ext2(length(haw.xy - vec2f(1.0, 12.0)) - 4.6, abs(haw.z - 11.0) - 1.8));           // ear discs
      }
      let slit = sdBox(hq - vec3f(16.5, 13.8, 0.0), vec3f(4.0, 1.45, 8.6));
      hd = max(hd, -slit);
      hd *= HEAD_S;
      if (hd < d) { d = hd; m = 9.0; }
      let vis = sdBox(hq - vec3f(13.6, 13.8, 0.0), vec3f(0.6, 1.45, 8.6)) * HEAD_S;
      if (vis < d) { d = vis; m = 3.0; }
    }
  }
  // ---- arms (pose per side: 0 = hand on the knee, 1 = hand hanging over the pedestal edge) ----
  let gA = sdBox(lq - vec3f(72.0, 92.0, 58.0), vec3f(50.0, 56.0, 24.0));
  if (gA < d && gA > GB) { d = gA; } else if (gA < d) {
    let sw = select(prm.z, prm.w, q.z > 0.0) > 0.5;
    let E = select(vec3f(52.0, 91.0, 60.0), vec3f(42.0, 88.0, 64.0), sw);
    let ua = select(vec3f(0.3603, -0.9128, 0.1922), vec3f(0.1162, -0.9532, 0.2790), sw);
    let u1 = select(vec3f(-0.9302, -0.3672, 0.0), vec3f(-0.9926, -0.1211, 0.0), sw);
    let u2 = select(vec3f(-0.0706, 0.1788, 0.9814), vec3f(-0.0338, 0.2769, 0.9603), sw);
    var e = segBoxF(lq, select(vec3f(44.5, 110.0, 56.0), vec3f(39.5, 108.5, 58.0), sw), ua, u1, u2,
                    select(20.815, 21.506, sw), vec2f(9.0, 9.5), 4.5);
    e = min(e, segBoxF(lq, select(vec3f(74.575, 85.225, 50.025), vec3f(52.5, 70.675, 67.15), sw),
                       select(vec3f(0.8906, -0.2278, -0.3935), vec3f(0.5121, -0.8450, 0.1536), sw),
                       select(vec3f(-0.2478, -0.9688, 0.0), vec3f(-0.8552, -0.5183, 0.0), sw),
                       select(vec3f(0.3813, -0.0975, 0.9193), vec3f(-0.0796, 0.1314, 0.9881), sw),
                       select(22.933, 18.549, sw), vec2f(9.5, 10.5), 4.0));
    let hc = select(vec3f(101.68, 76.791, 38.048), vec3f(65.841, 47.162, 71.152), sw);
    e = min(e, sdRoundBox(lq - hc, vec3f(7.5, 4.5, 7.0), 2.5));
    if (e < d) { d = e; m = 1.0; }
    var jn = sdSphere(lq - E, 10.0);
    if (lod < 0.5) {
      // bicep plate, fingers curling over the knee / pedestal edge
      jn = min(jn, segBoxF(lq, select(vec3f(44.75, 111.9, 61.1), vec3f(40.25, 110.55, 62.9), sw), ua, u1, u2,
                           select(12.489, 12.903, sw), vec2f(7.5, 2.0), 1.0));
      let fc = select(vec3f(107.914, 75.196, 35.294), vec3f(69.426, 41.247, 72.228), sw);
      let fz = lq.z - fc.z;
      let fi = clamp(round(fz / 3.4), -1.0, 1.0);
      let fq = vec3f(lq.x - fc.x, lq.y - fc.y, fz - fi * 3.4);
      jn = min(jn, sdCapsule(fq, vec3f(-1.0, 1.0, 0.0), vec3f(3.5, -7.5, 0.0), 1.5));
    }
    if (jn < d) { d = jn; m = 2.0; }
  }
  return vec2f(d, m);
}

// ---------------- gears + pistons (local u,v,w around a machinery slot) ----------------
struct Mach { g0: vec4f, g1: vec4f, g2: vec4f, g3: vec4f, n: vec4f, u0: vec4f, ph: f32, flip: f32 }   // g[i] = (v, w, angle, R); [0] = big upper gear

fn gear3d(q: vec3f, g: vec4f, N: f32, u0: f32, lod: f32) -> f32 {
  let R = g.w;
  let p2 = vec2f(q.z - g.y, q.y - g.x);
  let r = length(p2);
  let T = 0.1 * R + 1.5;            // half thickness
  let uc = u0 + T;
  let dz = abs(q.x - uc) - T;
  let bound = max(r - R - 4.0, abs(q.x - uc) - 2.4 * T);
  if (bound > 4.0) { return bound; }
  let a = atan2(p2.y, p2.x) - g.z;
  let sec = TAU / N;
  let ai = a - sec * round(a / sec);
  let h = 3.0;
  let tx = r - R;
  let hw = mix(0.30, 0.14, sat((tx + h) / (2.0 * h))) * GEAR_P;
  var dT = max(abs(ai * r) - hw, abs(tx) - h);
  dT = mix(dT, max(tx - 0.2, -h - tx), lod);   // teeth fade to their mean band (an annulus, not a disc) when sub-pixel
  let rimIn = R - h - 0.1 * R - 1.5;
  let rim = max(r - (R - h + 0.6), rimIn - r);
  var d = ext2(min(dT, rim) + 0.8, dz + 0.8) - 0.8;           // bevelled teeth / rim edges
  // spokes (thinner, set back) + hub (proud) + axle cap
  let ns = select(5.0, 6.0, R > 30.0);
  let sa = TAU / ns;
  let as_ = a - sa * round(a / sa);
  let sp = max(abs(r * sin(as_)) - (0.06 * R + 0.8), r * cos(as_) - rimIn - 0.5);
  d = min(d, ext2(sp, abs(q.x - uc + 0.35 * T) - 0.55 * T));
  let hub = r - (0.2 * R + 1.5);
  d = min(d, ext2(hub + 0.6, abs(q.x - uc - 0.4 * T) - 1.3 * T + 0.6) - 0.6);
  d = min(d, ext2(r - 0.09 * R - 0.8, abs(q.x - uc - 1.2 * T) - 1.1 * T));
  return d;
}
// gear i of a machinery object (select chain: dynamic indexing of private arrays spills on the iGPU)
fn gsel(mc: Mach, i: i32) -> vec4f { return select(select(select(mc.g3, mc.g2, i == 2), mc.g1, i == 1), mc.g0, i == 0); }
fn gearN(R: f32) -> f32 { return round(TAU * R / GEAR_P); }

fn pistonSdf(q: vec3f, mc: Mach) -> vec2f {
  // bank of three vertical pistons at w = -24, 0, 24 (axis u = 14): sleeve, polished rod, crosshead, guides
  let idx = clamp(round(q.z / 24.0), -1.0, 1.0);
  let pz = q.z - idx * 24.0;
  let th = F.time * 1.6 + mc.ph + idx * 2.0944;
  let r = 13.0; let l = 40.0;
  let sn = sin(th);
  let s = r * cos(th) + sqrt(l * l - r * r * sn * sn);
  let top = 62.0 + s;                     // 89 .. 115
  let pq = vec3f(q.x - 14.0, q.y, pz);
  var d = sdCylinder(pq - vec3f(0.0, 36.0, 0.0), 24.0, 6.2);                  // sleeve
  d = min(d, sdCylinder(pq - vec3f(0.0, 60.5, 0.0), 1.8, 7.4));               // collar
  d = min(d, sdCylinder(pq - vec3f(0.0, 14.0, 0.0), 1.5, 7.2));
  var m = 2.0;
  let rod = sdCylinder(pq - vec3f(0.0, (58.0 + top) * 0.5, 0.0), (top - 58.0) * 0.5, 3.6);
  if (rod < d) { d = rod; m = 7.0; }
  let ch = sdCBox(pq - vec3f(0.0, top + 3.5, 0.0), vec3f(5.5, 3.5, 9.6), 1.5);  // crosshead
  if (ch < d) { d = ch; m = 1.0; }
  // static guide rails, header beam and base housing
  let gr = sdBox(vec3f(pq.x, pq.y - 94.0, abs(pz) - 10.6), vec3f(2.6, 32.0, 1.0));
  let hdr = sdBox(q - vec3f(14.0, 129.0, 0.0), vec3f(7.0, 3.5, 40.0));
  let base = sdCBox(q - vec3f(12.0, 6.0, 0.0), vec3f(12.0, 6.0, 40.0), 2.0);
  let stc = min(min(gr, hdr), base);
  if (stc < d) { d = stc; m = 5.0; }
  return vec2f(d, m);
}
// gears [g0, g1) (+ piston bank) in local, un-flipped coords
fn machSdf(q0: vec3f, mc: Mach, g0: i32, g1: i32, piston: bool, lod: f32) -> vec2f {
  let q = vec3f(q0.x, q0.y, q0.z * mc.flip);
  var r = vec2f(1e9, 8.0);
  for (var i = g0; i < g1; i++) { r.x = min(r.x, gear3d(q, gsel(mc, i), mc.n[i], mc.u0[i], lod)); }
  if (piston && q.y < 140.0) {
    let ps = pistonSdf(q, mc);
    if (ps.x < r.x) { r = ps; }
  }
  return r;
}
fn machParams(m: f32) -> Mach {
  // layout precomputed offline (pitch 8.4 m; N = 60, 27, 15, 10; links 0.25 / -0.6 rad from vertical)
  var mc: Mach;
  let h = hash22(vec2f(m, 17.0));
  mc.flip = select(-1.0, 1.0, h.x < 0.5);
  let dir = select(-1.0, 1.0, h.y < 0.5);
  let th1 = dir * F.time * 0.11 + h.y * 6.0;
  let th2 = -th1 * 1.8 - 0.7660766;
  let th3 = -th2 * 1.5 - 2.5995574;
  // the big wall gear: slows down and picks up again (smooth)
  let ph = F.time * 0.05 + h.x * 3.0;
  let g0a = -dir * (F.time * 0.035 + 0.5 * sin(ph)) + h.x * 5.0;
  mc.g0 = vec4f(408.0, 0.0, g0a, 80.214091);
  mc.g1 = vec4f(245.0, 0.0, th1, 36.096341);
  mc.g2 = vec4f(190.595699, 13.891699, th2, 20.053523);
  mc.g3 = vec4f(163.010888, -4.980086, th3, 13.369015);
  mc.n = vec4f(60.0, 27.0, 15.0, 10.0);
  mc.u0 = vec4f(14.0, 2.0, 2.0, 2.0);
  mc.ph = h.x * 6.0;
  return mc;
}

// ---------------- object dispatch ----------------

// ---------------- scene intersection ----------------
// mat: 10 floor, 11 wall, 12 ledge, 13 pillar, 14 girder; objects use their own ids with kind 0/1
struct Hit { t: f32, mat: f32, n: vec3f, q: vec3f, side: f32, m: f32, kind: i32, part: i32, h0: f32, lod: f32 }

fn robotPrm(m: f32, side: f32) -> vec4f {
  let h = hash33(vec3f(m, side, 5.0));
  return vec4f(0.28 + 0.3 * h.x, (h.y - 0.5) * 0.5, step(0.6, h.z), step(0.75, fract(h.z * 7.13)));
}
// machinery parts: single gears (0..3) or the piston bank (4)
fn machPart(mc: Mach, part: i32, q: vec3f, lod: f32) -> vec2f {
  if (part == 4) { return machSdf(q, mc, 0, 0, true, lod); }
  return machSdf(q, mc, part, part + 1, false, lod);
}
// bounding boxes (local): robot parts bound only the march (the SDF is the whole robot)
fn robotBox(part: i32, bmin: ptr<function, vec3f>, bmax: ptr<function, vec3f>) {
  if (part == 0) { *bmin = vec3f(-12.0, 86.0, -74.0); *bmax = vec3f(104.0, 216.0, 74.0); }        // torso, head
  else if (part == 1) { *bmin = vec3f(10.0, 36.0, -78.0); *bmax = vec3f(137.0, 100.0, 78.0); }    // pelvis, thighs, arms
  else { *bmin = vec3f(90.0, 0.0, -46.0); *bmax = vec3f(138.0, 54.0, 46.0); }                      // shins, feet
}
fn machBox(mc: Mach, part: i32, bmin: ptr<function, vec3f>, bmax: ptr<function, vec3f>) {
  if (part == 4) { *bmin = vec3f(0.0, 0.0, -42.0); *bmax = vec3f(24.0, 134.0, 42.0); return; }
  let g = gsel(mc, part); let u0 = mc.u0[part];
  let R = g.w + 3.6; let T = 0.1 * g.w + 1.5;
  let wc = g.y * mc.flip;
  *bmin = vec3f(u0 - 0.2, g.x - R, wc - R); *bmax = vec3f(u0 + 3.4 * T, g.x + R, wc + R);
}

fn traceObjects(ro: vec3f, rd: vec3f, tMin: f32, tLim: f32, j: f32, hit: ptr<function, Hit>) {
  var budget = 110;
  for (var si = 0; si < 2; si++) {
    let side = select(-1.0, 1.0, si == 1);
    let lro = vec3f(WALL_X - side * ro.x, ro.y - FLOOR_Y, ro.z);
    let lrd = vec3f(-side * rd.x, rd.y, rd.z);
    let inv = safeInv(lrd);
    let zi = iBox(lro, inv, vec3f(0.0, 0.0, -1e7), vec3f(ZONE_U, 505.0, 1e7));
    let t0 = max(zi.x, tMin);
    let t1 = min(min(zi.y, (*hit).t), tLim);
    if (t1 <= t0) { continue; }
    let z0 = lro.z + lrd.z * t0;
    let dz = select(-1.0, 1.0, lrd.z >= 0.0);
    var m = round((z0 - SLOT_Z0) / SLOT) - dz;
    for (var it = 0; it < 10; it++) {
      let zc = SLOT_Z0 + m * SLOT;
      let tz = ((zc - dz * 110.0) - lro.z) * inv.z;
      if (tz > min((*hit).t, t1)) { break; }
      let isRobot = (i32(m) & 1) == 0;
      let lo = lro - vec3f(0.0, 0.0, zc);
      if (isRobot) {
        // niche frame (two pillars + lintel) and the robot's pedestal: analytic boxes
        for (var k = 0; k < 4; k++) {
          var pmin = vec3f(0.0, 0.0, -PIL_W - 9.0); var pmax = vec3f(20.0, CORNICE_V, -PIL_W + 9.0);
          var mt = 13.0;
          if (k == 1) { pmin.z = PIL_W - 9.0; pmax.z = PIL_W + 9.0; }
          if (k == 2) { pmin = vec3f(0.0, 244.0, -PIL_W); pmax = vec3f(17.0, 262.0, PIL_W); }
          if (k == 3) { pmin = vec3f(-4.0, 0.0, -64.0); pmax = vec3f(92.0, 48.0, 64.0); mt = 15.0; }
          let b = iBox(lo, inv, pmin, pmax);
          if (b.x < b.y && b.x > t0 && b.x < (*hit).t) {
            (*hit).t = b.x; (*hit).mat = mt; (*hit).kind = -1; (*hit).side = side; (*hit).m = m;
            let nl = boxN(lo, inv, pmin, pmax);
            (*hit).n = vec3f(-side * nl.x, nl.y, nl.z);
            (*hit).q = lo + lrd * b.x;
          }
        }
      }
      // quick reject on the whole object box
      let ob = select(vec2f(-86.0, 86.0), vec2f(-78.0, 78.0), isRobot);
      let bo = iBox(lo, inv, vec3f(-12.0, 0.0, ob.x), vec3f(select(50.0, 138.0, isRobot), select(500.0, 216.0, isRobot), ob.y));
      if (bo.x < bo.y && bo.x < (*hit).t && bo.y > t0) {
        // deterministic LOD (no per-pixel noise in what decides the hit): gear teeth blend continuously into their
        // mean band, robots drop sub-pixel detail terms beyond 600 m
        let dl = max(bo.x, t0);
        let lod = select(select(0.0, 1.0, dl > 600.0), smoothstep(320.0, 750.0, dl), !isRobot);
        // two separate march loops (robot / machinery) so each keeps only its own parameters live
        if (isRobot) {
          let prm = robotPrm(m, side);
          let hr = vec4f(cos(prm.y), sin(prm.y), cos(prm.x), sin(prm.x));
          for (var part = 0; part < 3; part++) {
            var bmin: vec3f; var bmax: vec3f;
            robotBox(part, &bmin, &bmax);
            let bi = iBox(lo, inv, bmin, bmax);
            let ta = max(bi.x, t0);
            let tb = min(bi.y, min((*hit).t, t1));
            if (tb <= ta || budget <= 0) { continue; }
            var t = ta;
            for (var i = 0; i < 48; i++) {
              let q = lo + lrd * t;
              let h = robotSdf(q, prm, hr, lod);
              let eps = max(t * F.pxAngle * mix(0.8, 2.2, smoothstep(300.0, 900.0, t)), 0.004);
              if (h.x < eps) {
                (*hit).t = t; (*hit).mat = h.y; (*hit).q = q; (*hit).side = side; (*hit).m = m; (*hit).kind = 0;
                (*hit).part = part; (*hit).h0 = h.x; (*hit).lod = lod;
                break;
              }
              t += h.x;
              budget -= 1;
              if (t > tb || budget <= 0) { break; }
            }
          }
        } else {
          let mc = machParams(m + side * 0.5);
          for (var part = 0; part < 5; part++) {
            var bmin: vec3f; var bmax: vec3f;
            machBox(mc, part, &bmin, &bmax);
            let bi = iBox(lo, inv, bmin, bmax);
            let ta = max(bi.x, t0);
            let tb = min(bi.y, min((*hit).t, t1));
            if (tb <= ta || budget <= 0) { continue; }
            var t = ta;
            for (var i = 0; i < 48; i++) {
              let q = lo + lrd * t;
              let h = machPart(mc, part, q, lod);
              let eps = max(t * F.pxAngle * mix(0.8, 2.2, smoothstep(300.0, 900.0, t)), 0.004);
              if (h.x < eps) {
                (*hit).t = t; (*hit).mat = h.y; (*hit).q = q; (*hit).side = side; (*hit).m = m; (*hit).kind = 1;
                (*hit).part = part; (*hit).h0 = h.x; (*hit).lod = lod;
                break;
              }
              t += h.x * 0.88;
              budget -= 1;
              if (t > tb || budget <= 0) { break; }
            }
          }
        }
      }
      m += dz;
    }
  }
}

// analytic static structure: floor, walls, cornice + ledges, ceiling girders
fn traceStatic(ro: vec3f, rd: vec3f, tMin: f32, hit: ptr<function, Hit>) {
  if (rd.y < 0.0) {
    let t = (FLOOR_Y - ro.y) / rd.y;
    if (t > tMin && t < (*hit).t) { (*hit).t = t; (*hit).mat = 10.0; (*hit).n = vec3f(0.0, 1.0, 0.0); }
  }
  if (abs(rd.x) > 1e-6) {
    let side = sign(rd.x);
    let t = (side * WALL_X - ro.x) / rd.x;
    let y = ro.y + rd.y * t;
    if (t > tMin && t < (*hit).t && y < TOP_Y) { (*hit).t = t; (*hit).mat = 11.0; (*hit).n = vec3f(-side, 0.0, 0.0); (*hit).side = side; }
  }
  let inv = safeInv(rd);
  for (var si = 0; si < 2; si++) {
    let side = select(-1.0, 1.0, si == 1);
    for (var k = 0; k < 3; k++) {
      let v0 = select(select(462.0, 380.0, k == 1), CORNICE_V, k == 0);
      let hgt = select(select(8.0, 9.0, k == 1), 16.0, k == 0);
      let dep = select(select(10.0, 12.0, k == 1), 24.0, k == 0);
      let xa = side * WALL_X; let xb = side * (WALL_X - dep);
      let bmin = vec3f(min(xa, xb), FLOOR_Y + v0, -1e7);
      let bmax = vec3f(max(xa, xb), FLOOR_Y + v0 + hgt, 1e7);
      let b = iBox(ro, inv, bmin, bmax);
      if (b.x < b.y && b.x > tMin && b.x < (*hit).t) {
        (*hit).t = b.x; (*hit).mat = 12.0; (*hit).n = boxN(ro, inv, bmin, bmax); (*hit).side = side;
      }
    }
  }
  // roof plane with openings
  if (rd.y > 0.0) {
    let t = (TOP_Y - ro.y) / rd.y;
    if (t > tMin && t < (*hit).t) {
      let q = ro.xz + rd.xz * t;
      if (roofOpen(q, t * F.pxAngle * 0.5) < 0.5) { (*hit).t = t; (*hit).mat = 14.0; (*hit).n = vec3f(0.0, -1.0, 0.0); }
    }
  }
  // ceiling girders: longitudinal (4) + cross beams (z-DDA in the slab)
  if (rd.y > 0.0 && ro.y < BEAM_Y + BEAM_H) {
    let ta = max((BEAM_Y - ro.y) / rd.y, tMin);
    let tb = (BEAM_Y + BEAM_H - ro.y) / rd.y;
    if (ta < (*hit).t) {
      for (var s = 0; s < 4; s++) {
        let xc = select(48.0, 128.0, s >= 2) * select(-1.0, 1.0, (s & 1) == 1);
        let hw = select(7.0, 10.0, s >= 2);
        let bmin = vec3f(xc - hw, BEAM_Y, -1e7); let bmax = vec3f(xc + hw, BEAM_Y + BEAM_H, 1e7);
        let b = iBox(ro, inv, bmin, bmax);
        if (b.x < b.y && b.x > tMin && b.x < (*hit).t) { (*hit).t = b.x; (*hit).mat = 14.0; (*hit).n = boxN(ro, inv, bmin, bmax); }
      }
      let za = ro.z + rd.z * ta; let zb = ro.z + rd.z * tb;
      var c = floor(za / BEAM_CELL);
      let cend = floor(zb / BEAM_CELL);
      let dc = select(-1.0, 1.0, zb >= za);
      for (var i = 0; i < 12; i++) {
        let hw = crossBeam(c);
        if (hw > 0.0) {
          let zc = (c + 0.5) * BEAM_CELL;
          let bmin = vec3f(-WALL_X, BEAM_Y, zc - hw); let bmax = vec3f(WALL_X, BEAM_Y + BEAM_H, zc + hw);
          let b = iBox(ro, inv, bmin, bmax);
          if (b.x < b.y && b.x > tMin && b.x < (*hit).t) { (*hit).t = b.x; (*hit).mat = 14.0; (*hit).n = boxN(ro, inv, bmin, bmax); }
        }
        if (c == cend) { break; }
        c += dc;
      }
    }
  }
}

// ---------------- drones (closed-form patrols along the avenue, windowed around the camera) ----------------
const BEAM_COL = vec3f(0.62, 0.86, 1.0);
const BEAM_TAN: f32 = 0.075;
const BEAM_LEN: f32 = 330.0;
struct Drone { p: vec3f, d: vec3f, fade: f32, seed: f32 }
// lane l: (x, y, direction, speed); spacing in laneS
fn laneP(l: i32) -> vec4f {
  return select(select(vec4f(-8.0, 140.0, 1.0, 15.0), vec4f(38.0, 98.0, -1.0, 10.0), l == 1), vec4f(-40.0, 70.0, 1.0, 12.5), l == 0);
}
fn laneS(l: i32) -> f32 { return select(select(410.0, 370.0, l == 1), 320.0, l == 0); }
// k = 0..2 : the three drones of lane l around the camera (one behind, two ahead in z)
fn droneZ(l: i32, k: i32) -> f32 {
  let lp = laneP(l); let S = laneS(l);
  let off = f32(l) * 0.37;
  let zs = lp.z * lp.w * F.time;
  return (floor((F.cam.z - zs) / S - off) + f32(k) + off) * S + zs;
}
fn droneAt(l: i32, k: i32) -> Drone {
  let lp = laneP(l); let S = laneS(l);
  let tt = F.time;
  let off = f32(l) * 0.37;
  let zs = lp.z * lp.w * tt;
  let x = (F.cam.z - zs) / S - off;
  let i = floor(x) + f32(k);
  let rel = i - x;                 // position inside the window (-1, 2): fade at both ends so nothing pops
  let z = (i + off) * S + zs;
  var dr: Drone;
  dr.seed = fract(i * 0.6180339 + f32(l) * 0.381966);
  let ph = dr.seed * 6.283;
  dr.p = vec3f(lp.x + 9.0 * sin(0.23 * tt + ph), lp.y + 5.0 * sin(0.31 * tt + ph * 1.7), z);
  dr.d = normalize(vec3f(0.62 * sin(0.42 * tt + ph), -1.0, lp.z * 0.42));
  dr.fade = (1.0 - smoothstep(430.0, 700.0, abs(z - F.cam.z))) * step(0.12, fract(dr.seed * 13.7))
          * smoothstep(-1.0, -0.6, rel) * (1.0 - smoothstep(1.5, 2.0, rel));
  return dr;
}
// drone airframe: dr.p is the searchlight; the body sits above/behind it. Local frame: +z = direction of travel.
fn droneFz(dr: Drone) -> f32 { return select(-1.0, 1.0, dr.d.z >= 0.0); }
fn droneBody(dr: Drone) -> vec3f { return dr.p + vec3f(0.0, 1.9, -1.6 * droneFz(dr)); }
// mats: 20 hull, 21 arms/ducts + rotor hubs, 22 searchlight, 23 thrusters
fn droneSdf(q: vec3f, j: f32) -> vec2f {
  var r = vec2f(sdRoundBox(q - vec3f(0.0, 0.0, 0.3), vec3f(2.5, 1.35, 4.4), 1.0), 20.0);
  let a = vec3f(abs(q.x), q.y, abs(q.z));
  let arm = sdCapsule(a, vec3f(1.6, 0.25, 2.0), vec3f(5.6, 0.5, 5.6), 0.42);
  let rq = a - vec3f(5.9, 0.5, 5.9);
  let rr = length(rq.xz);
  let duct = ext2(abs(rr - 2.95) - 0.28, abs(rq.y) - 0.55) - 0.1;
  let hub = sdCylinder(rq - vec3f(0.0, 0.15, 0.0), 0.35, 0.55);
  let st = min(min(arm, duct), hub);
  if (st < r.x) { r = vec2f(st, 21.0); }
  let lamp = sdSphere(q - vec3f(0.0, -1.9, 1.6), 1.05);
  if (lamp < r.x) { r = vec2f(lamp, 22.0); }
  let th = sdCapsule(vec3f(abs(q.x), q.y, q.z), vec3f(1.4, -0.1, -3.6), vec3f(1.4, -0.1, -5.1), 0.62);
  if (th < r.x) { r = vec2f(th, 23.0); }
  return r;
}
fn droneN(q: vec3f, j: f32) -> vec3f {
  let k = vec2f(1.0, -1.0) * 0.02;
  return normalize(k.xyy * droneSdf(q + k.xyy, j).x + k.yyx * droneSdf(q + k.yyx, j).x
                 + k.yxy * droneSdf(q + k.yxy, j).x + k.xxx * droneSdf(q + k.xxx, j).x);
}
// closed-form in-scatter of a gaussian beam (axis P + sD) along the ray segment [t0, t1]
fn beamScatter(ro: vec3f, rd: vec3f, t0: f32, t1: f32, dr: Drone) -> f32 {
  let w0 = ro - dr.p;
  let b = dot(rd, dr.d); let dd = dot(rd, w0); let e = dot(dr.d, w0);
  let den = max(1.0 - b * b, 1e-5);
  var sc = clamp((e - b * dd) / den, 1.0, BEAM_LEN);
  var tc = dot(dr.p + dr.d * sc - ro, rd);
  tc = clamp(tc, t0, t1);
  sc = clamp(dot(ro + rd * tc - dr.p, dr.d), 1.0, BEAM_LEN);
  let w = 0.7 + sc * BEAM_TAN;
  let dv = ro + rd * tc - dr.p - dr.d * sc;
  if (dot(dv, dv) > 9.0 * w * w) { return 0.0; }
  let sn = sqrt(den);
  let along = min(1.7725 * w / max(sn, 1e-3), 70.0);
  let spread = w / max(sn, 0.05);
  let clip = smoothstep(-spread, spread, t1 - tc) * smoothstep(-spread, spread, tc - t0 + spread * 0.5);
  let fall = 1.0 - smoothstep(BEAM_LEN * 0.6, BEAM_LEN, sc);
  // camera inside / next to the cone: fade (otherwise the whole view is veiled)
  let s0 = clamp(e, 1.0, BEAM_LEN);
  let rc = w0 - dr.d * s0;
  let inside = smoothstep(1.2, 3.0, sqrt(dot(rc, rc)) / (0.7 + s0 * BEAM_TAN));
  // break the cone up: slow drifting streaks of denser smoke along the beam
  let brk = 0.35 + 1.3 * noise2(vec2f(sc * 0.035 + dr.seed * 17.0 - F.time * 0.15, (dv.x - dv.z) / w * 1.1 + dr.seed * 5.0));
  return brk * inside * smoothstep(25.0, 150.0, tc) * exp(-dot(dv, dv) / (w * w)) * along / (w * w) * fall * clip * fogDen(ro.y + rd.y * tc) * exp(-tc * 0.0016) * dr.fade;
}
// irradiance from all searchlights at a surface point
// GGX highlight factor for a small light from direction l (same normalisation as lightPBR)
fn specF(n: vec3f, v: vec3f, l: vec3f, rough: f32, f0: f32) -> f32 {
  let hv = normalize(l + v);
  let ndh = max(dot(n, hv), 0.0);
  let a2 = max(rough * rough * rough * rough, 1e-3);
  let dd = ndh * ndh * (a2 - 1.0) + 1.0;
  let fr = f0 + (1.0 - f0) * pow(1.0 - max(dot(hv, v), 0.0), 5.0);
  return min(a2 / (PI * dd * dd) * fr * 0.25, 30.0);
}
// searchlights: returns diffuse irradiance (rgb); adds the specular radiance to *spec
fn beamLight(p: vec3f, n: vec3f, vw: vec3f, rough: f32, f0: f32, spec: ptr<function, vec3f>) -> vec3f {
  var acc = 0.0; var sp = 0.0;
  for (var l = 0; l < 3; l++) {
    for (var k = 0; k < 3; k++) {
      if (abs(p.z - droneZ(l, k)) > 240.0) { continue; }
      let dr = droneAt(l, k);
      let v = p - dr.p;
      if (dr.fade <= 0.0) { continue; }
      let sc = dot(v, dr.d);
      if (sc > 1.0 && sc < BEAM_LEN) {
        let w = 0.7 + sc * BEAM_TAN;
        let r2 = dot(v, v) - sc * sc;
        let l = -v * inverseSqrt(dot(v, v));
        let lam = max(dot(n, l), 0.0);
        let E = exp(-r2 / (w * w)) / (w * w) * lam * dr.fade * (1.0 - smoothstep(BEAM_LEN * 0.6, BEAM_LEN, sc));
        acc += E; sp += E * specF(n, vw, l, rough, f0);
      }
    }
  }
  *spec += BEAM_COL * sp * 900.0;
  return BEAM_COL * acc * 900.0;
}
// weld site on robot slot m / side: (u, v, w, active) in robot-local coords
fn weldSite(m: f32, side: f32) -> vec4f {
  let h = hash33(vec3f(m, side, 23.0));
  let k = floor(h.y * 3.0);
  let sw = select(-1.0, 1.0, h.z < 0.5);
  var s = vec3f(112.0, 78.0, 30.0 * sw);
  if (k == 1.0) { s = vec3f(40.0, 160.0, 46.0 * sw); }
  if (k == 2.0) { s = vec3f(66.0, 99.0, 52.0 * sw); }
  return vec4f(s, step(h.x, 0.62));
}
// welding duty cycle (period ~9 s, on 70 %): ramps on and off over ~0.5 s so the weld light never switches in a frame
fn weldOn(t: f32, m: f32, side: f32) -> f32 {
  let c = fract(t * 0.11 + hash21(vec2f(m, side + 5.0)));
  return smoothstep(0.3, 0.355, c) * (1.0 - smoothstep(0.945, 1.0, c));
}
fn weldWorld(s: vec4f, m: f32, side: f32) -> vec3f {
  return vec3f(side * (WALL_X - s.x), FLOOR_Y + s.y, SLOT_Z0 + m * SLOT + s.z);
}
// flickering light of the weld on the robot slot nearest to p (same side)
fn weldLight(p: vec3f, n: vec3f, vw: vec3f, rough: f32, f0: f32, spec: ptr<function, vec3f>) -> vec3f {
  let side = select(-1.0, 1.0, p.x > 0.0);
  let m = 2.0 * round((p.z - SLOT_Z0) / (2.0 * SLOT));
  let s = weldSite(m, side);
  if (s.w < 0.5) { return vec3f(0.0); }
  let on = weldOn(F.time, m, side);
  let wp = weldWorld(s, m, side);
  let v = wp - p;
  let d2 = dot(v, v);
  // band-limited flicker (~4 Hz value noise: <= ~10 % of its range per 60 Hz frame)
  let fl = on * (0.65 + 0.35 * noise2(vec2f(F.time * 4.0, m * 3.1 + side)));
  let l = v * inverseSqrt(d2 + 1e-4);
  let E = fl * 2600.0 / (d2 + 60.0);
  let ndl = max(dot(n, l), 0.0);
  *spec += vec3f(1.0, 0.62, 0.3) * (E * ndl * specF(n, vw, l, rough, f0));
  return vec3f(1.0, 0.62, 0.3) * (E * (ndl * 0.85 + 0.15));
}

// electric arcs at the piston banks (odd machinery slots): short blue-white bursts that light the metal around them
fn arcSlotNear(z: f32) -> f32 { return 2.0 * round((z - SLOT_Z0 - SLOT) / (2.0 * SLOT)) + 1.0; }
fn arcWorld(m: f32, side: f32) -> vec3f {
  let w = (floor(hash21(vec2f(m, side + 41.0)) * 3.0) - 1.0) * 24.0;
  return vec3f(side * (WALL_X - 22.5), FLOOR_Y + 13.0, SLOT_Z0 + m * SLOT + w);
}
// burst envelope (0/1) with fast flicker inside a burst
fn arcOn(t: f32, m: f32, side: f32) -> f32 {
  let c = fract(t * 0.29 + hash21(vec2f(m, side + 13.0)));
  return smoothstep(0.0, 0.07, c) * (1.0 - smoothstep(0.09, 0.16, c));   // ~0.55 s burst, ramps of ~0.24 s
}
fn arcFlick(t: f32, m: f32, side: f32) -> f32 {
  return 0.35 + 0.65 * smoothstep(0.2, 0.7, noise2(vec2f(t * 5.0, m * 5.3 + side * 2.0)));   // smooth arc flicker
}
fn arcLight(p: vec3f, n: vec3f, vw: vec3f, rough: f32, f0: f32, spec: ptr<function, vec3f>) -> vec3f {
  let side = select(-1.0, 1.0, p.x > 0.0);
  let m = arcSlotNear(p.z);
  let on = arcOn(F.time, m, side);
  if (on <= 0.0) { return vec3f(0.0); }
  let v = arcWorld(m, side) - p;
  let d2 = dot(v, v);
  let E = on * arcFlick(F.time, m, side) * 3200.0 / (d2 + 30.0);
  let l = v * inverseSqrt(d2 + 1e-4);
  let ndl = max(dot(n, l), 0.0);
  let c = vec3f(0.55, 0.75, 1.0);
  *spec += c * (E * ndl * specF(n, vw, l, rough, f0));
  return c * (E * (ndl * 0.85 + 0.15));
}

// ---------------- shading ----------------
fn ambient(n: vec3f, y: f32) -> vec3f {
  let deep = mix(0.55, 1.0, smoothstep(FLOOR_Y, FLOOR_Y + 450.0, y));
  let f = n.z * 0.5 + 0.5; let b = 1.0 - f;
  return (SKY_T * (0.75 + 0.35 * n.y) + GLOW_F * (0.5 * f * f * f) + GLOW_B * (0.5 * b * b * b)) * deep
       + BOUNCE * max(-n.y, 0.0);
}
fn envRefl(r: vec3f) -> vec3f {
  let L = sunL();
  return hazeAmb(r) * 1.3 + SUN_COL * 0.05 * pow(max(dot(r, L), 0.0), 12.0);
}
fn lightPBR(p: vec3f, n: vec3f, v: vec3f, alb: vec3f, rough: f32, f0: f32, ao: f32, sh: f32) -> vec3f {
  let L = sunL();
  let ndl = max(dot(n, L), 0.0);
  let hv = normalize(L + v);
  let ndh = max(dot(n, hv), 0.0);
  let a2 = max(rough * rough * rough * rough, 2e-4);
  let dd = ndh * ndh * (a2 - 1.0) + 1.0;
  let D = a2 / (PI * dd * dd);
  let ndv = max(dot(n, v), 1e-3);
  let fr = f0 + (1.0 - f0) * pow(1.0 - max(dot(hv, v), 0.0), 5.0);
  let spec = min(D * fr * 0.25 / max(ndl * 0.5 + 0.5, 0.3), 40.0);
  // coloured metals (brass, copper): tint the specular by the normalised albedo as f0 rises
  let tint = mix(vec3f(1.0), alb / max(max(alb.r, alb.g), max(alb.b, 1e-3)), smoothstep(0.5, 0.9, f0));
  var c = alb * (SUN_COL * ndl * sh * 0.7) + SUN_COL * tint * (spec * ndl * sh);
  c += alb * ambient(n, p.y) * ao + alb * portalLight(p, n) * ao;
  let frv = f0 + (1.0 - f0) * pow(1.0 - ndv, 5.0);
  let env = mix(envRefl(reflect(-v, n)), ambient(n, p.y), sat(rough * 1.6 - 0.3));
  c += env * tint * frv * ao;
  return c;
}

fn wallPattern(z: f32, v: f32, fp: f32, side: f32, e: ptr<function, vec3f>) -> vec3f {
  // big plates with seams, rust streaks, rows of small amber windows
  let pc = vec2f(z / 24.0, v / 16.0);
  let cid = floor(pc);
  let hc = hash22(cid + side * 31.0);
  let seam = max(pulseF(pc.x + 0.01, 0.02, fp / 24.0), pulseF(pc.y + 0.015, 0.03, fp / 16.0));
  var alb = vec3f(0.14, 0.15, 0.15) * (0.75 + 0.5 * hc.x);
  let streak = fbm2(vec2f(z * 0.07, v * 0.008), 2);
  alb = mix(alb, vec3f(0.18, 0.10, 0.055), smoothstep(0.55, 0.8, streak) * 0.7);
  alb = mix(alb, vec3f(0.07, 0.13, 0.13), smoothstep(0.6, 0.8, noise2(vec2f(z * 0.02 + 7.0, v * 0.03))) * 0.5);
  alb *= 1.0 - 0.6 * seam;
  // window rows: one row of 1.4 x 0.9 m lights every 16 m band, lit in hashed runs
  let row = floor(v / 16.0);
  let rh = hash21(vec2f(row, side + 3.0));
  if (rh < 0.6) {
    let lx = z / 3.0;
    let run = hash21(vec2f(floor(z / 42.0), row + side * 13.0));
    let on = step(0.45, run) * (0.6 + 0.4 * step(0.3, hash21(vec2f(floor(lx), row))));
    let blink = 0.75 + 0.25 * sin(F.time * (0.5 + 3.0 * run) + floor(lx) * 1.7);
    let cov = pulseF(lx, 0.45, fp / 3.0) * pulseF((v - 7.0) / 16.0, 0.9 / 16.0, fp / 16.0);
    let warm = select(AMBER * 7.0, vec3f(0.35, 1.5, 2.2) * 4.0, fract(run * 17.0) > 0.92);
    *e += warm * cov * on * blink;
  }
  // grouped status consoles: some plates carry a 5 x 3 bank of coloured lamps with slow individual blink cycles
  let ph = hash21(cid + vec2f(side * 7.0 + 50.0, 3.0));
  if (ph < 0.09 && v > 20.0 && v < 290.0) {
    let lc = (pc - cid) * vec2f(24.0, 16.0) - vec2f(6.0, 4.5);
    let inside = bandF(lc.x, 5.0, 5.6, fp) * bandF(lc.y, 3.0, 3.6, fp);
    alb = mix(alb, vec3f(0.025, 0.027, 0.03), inside);
    let li = floor(lc / 2.0);
    if (li.x >= 0.0 && li.x < 5.0 && li.y >= 0.0 && li.y < 3.0) {
      let lh = hash22(li + cid * 13.0 + side);
      let cov = pulseF(lc.x / 2.0 + 0.2, 0.6, fp / 2.0) * pulseF(lc.y / 2.0 + 0.25, 0.45, fp / 2.0);
      let k = floor(lh.x * 5.0);
      let col = select(select(select(select(vec3f(1.0, 0.5, 0.12), vec3f(0.3, 1.0, 0.35), k == 1.0), vec3f(1.0, 0.12, 0.06), k == 2.0),
                              vec3f(0.25, 0.85, 1.0), k == 3.0), vec3f(1.0, 0.95, 0.85), k == 4.0);
      let blink = select(1.0, step(0.0, sin(F.time * (0.4 + 1.6 * lh.y) + lh.x * 40.0)) * 0.85 + 0.15, lh.y > 0.4);
      *e += col * 5.0 * cov * blink;
    }
  }
  return alb;
}

// one loop, one SDF call site: forward-difference normals at pixel scale (3 taps) and at 0.8 m (3 taps, edge
// detector), 3 AO taps, then a soft sun-shadow march (local frame). h0 = SDF at q (from the march).
// returns (normal, ao); writes shadow and edge (0..1)
fn robotSurface(prm: vec4f, hr: vec4f, q: vec3f, h0: f32, lod: f32, ll: vec3f, eps: f32, wantShadow: bool, shadow: ptr<function, f32>, edge: ptr<function, f32>) -> vec4f {
  var nS = vec3f(0.0); var nB = vec3f(0.0); var nrm = vec3f(0.0, 1.0, 0.0);
  var occ = 0.0; var res = 1.0; var ts = 1.0;
  for (var i = 0; i < 12; i++) {
    var pos: vec3f;
    if (i >= 3 && i < 6 && eps > 0.2) { continue; }   // edge wear is faded out at this footprint
    if (i < 6) {
      let k = i % 3;
      let e = vec3f(select(0.0, 1.0, k == 0), select(0.0, 1.0, k == 1), select(0.0, 1.0, k == 2)) * select(eps, 0.8, i >= 3);
      pos = q + e;
    } else {
      if (i == 6) {
        nrm = normalize(nS + vec3f(0.0, 1e-9, 0.0));
        if (eps > 0.2) { occ = 0.4; break; }        // far: no AO / self-shadow probes (fog hides them)
      }
      if (i < 8) { pos = q + nrm * (f32((i - 5) * (i - 5)) * 2.2); }
      else {
        if (!wantShadow || dot(nrm, ll) <= 0.0) { break; }
        pos = q + nrm * 0.4 + ll * ts;
      }
    }
    let h = robotSdf(pos, prm, hr, select(lod, 1.0, i >= 6)).x;
    if (i < 3) { nS[i] = h - h0; }
    else if (i < 6) { nB[i - 3] = h - h0; }
    else if (i < 8) { let hh = f32((i - 5) * (i - 5)) * 2.2; occ += max(hh - h, 0.0) / hh; }
    else {
      res = min(res, 6.0 * h / ts);
      ts += clamp(h, 2.0, 24.0);
      if (res < 0.02 || ts > 150.0) { break; }
    }
  }
  *shadow = sat(res);
  *edge = sat(length(normalize(nB + vec3f(0.0, 1e-9, 0.0)) - nrm) * 2.5);
  return vec4f(nrm, sat(1.0 - occ * 0.62));
}

fn machSurface(mc: Mach, part: i32, q: vec3f, h0: f32, lod: f32, ll: vec3f, eps: f32, wantShadow: bool, shadow: ptr<function, f32>, edge: ptr<function, f32>) -> vec4f {
  var nS = vec3f(0.0); var nB = vec3f(0.0); var nrm = vec3f(0.0, 1.0, 0.0);
  var occ = 0.0; var res = 1.0; var ts = 1.0;
  for (var i = 0; i < 13; i++) {
    var pos: vec3f;
    if (i >= 3 && i < 6 && eps > 0.2) { continue; }   // edge wear is faded out at this footprint
    if (i < 6) {
      let k = i % 3;
      let e = vec3f(select(0.0, 1.0, k == 0), select(0.0, 1.0, k == 1), select(0.0, 1.0, k == 2)) * select(eps, 0.8, i >= 3);
      pos = q + e;
    } else {
      if (i == 6) {
        nrm = normalize(nS + vec3f(0.0, 1e-9, 0.0));
        if (eps > 0.2) { occ = 0.4; break; }        // far: no AO / self-shadow probes (fog hides them)
      }
      if (i < 9) { pos = q + nrm * (f32((i - 5) * (i - 5)) * 1.8); }
      else {
        if (!wantShadow || dot(nrm, ll) <= 0.0) { break; }
        pos = q + nrm * 0.4 + ll * ts;
      }
    }
    let h = machPart(mc, part, pos, lod).x;   // self-occlusion of the hit part only (4x cheaper than the whole bank)
    if (i < 3) { nS[i] = h - h0; }
    else if (i < 6) { nB[i - 3] = h - h0; }
    else if (i < 9) { let hh = f32((i - 5) * (i - 5)) * 1.8; occ += max(hh - h, 0.0) / hh; }
    else {
      res = min(res, 6.0 * h / ts);
      ts += clamp(h, 2.0, 24.0);
      if (res < 0.02 || ts > 150.0) { break; }
    }
  }
  *shadow = sat(res);
  *edge = sat(length(normalize(nB + vec3f(0.0, 1e-9, 0.0)) - nrm) * 2.5);
  return vec4f(nrm, sat(1.0 - occ * 0.45));
}

fn shadeHit(hit: Hit, ro: vec3f, rd: vec3f, j: f32) -> vec3f {
  let p = ro + rd * hit.t;
  let v = -rd;
  var n = hit.n;
  let fp = hit.t * F.pxAngle;
  var e = vec3f(0.0);
  var alb = vec3f(0.2);
  var rough = 0.6; var f0 = 0.04; var ao = 1.0;
  var sh = sunVis(p + n * 0.5, 0.0);
  if (hit.mat == 10.0) {
    let w = fp * (1.0 + length(rd.xz) / max(abs(rd.y), 0.03));
    // heavy deck plates (16 x 24 m) with dark seams, oil/grime, a polished traffic lane and two gantry rails
    let pc = vec2f(p.x / 16.0, p.z / 24.0);
    let seam = max(pulseF(pc.x + 0.012, 0.024, w / 16.0), pulseF(pc.y + 0.008, 0.016, w / 24.0));
    let hc = hash22(floor(pc));
    let gn = fbm2(p.xz * vec2f(0.035, 0.012), 2);
    alb = vec3f(0.075, 0.076, 0.073) * (0.9 + 0.2 * hc.x) * (1.0 - 0.8 * seam);
    alb = mix(alb, vec3f(0.13, 0.075, 0.045), smoothstep(0.55, 0.8, gn) * 0.6);
    alb *= 0.75 + 0.5 * smoothstep(0.2, 0.6, gn);
    let ax = abs(p.x);
    let lane = 1.0 - smoothstep(10.0, 16.0, ax);
    rough = mix(0.62, 0.38, lane) - 0.12 * smoothstep(0.35, 0.15, gn);
    f0 = 0.3;
    let rail = max(bandF(ax, 21.0, 0.45, w), bandF(ax, 25.0, 0.45, w));
    alb = mix(alb, vec3f(0.5, 0.5, 0.52), rail); f0 = mix(f0, 0.9, rail); rough = mix(rough, 0.16, rail);
    let strip = pulseF((ax - 2.0) / 3.0, 0.33, w / 3.0) * step(ax, 6.0);
    let chase = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(p.z * 0.06 - F.time * 3.0), 6.0);
    e += AMBER * 5.0 * strip * mix(chase, 0.45, smoothstep(2.0, 8.0, w));
    ao = mix(1.0, 0.55, smoothstep(40.0, 130.0, ax));
  } else if (hit.mat == 11.0) {
    let wv = p.y - FLOOR_Y;
    let gr = fp / max(abs(rd.x), 0.05);
    alb = wallPattern(p.z, wv, gr, hit.side, &e);
    f0 = 0.25; rough = 0.55;
    ao = mix(0.5, 1.0, smoothstep(0.0, 80.0, wv));
  } else if (hit.mat == 12.0 || hit.mat == 14.0) {
    alb = vec3f(0.12, 0.12, 0.115); f0 = 0.2; rough = 0.6;
  } else if (hit.mat >= 20.0) {
    // drone airframe
    let q = hit.q; let fz = hit.side;
    let nl = droneN(q, j);
    n = vec3f(nl.x * fz, nl.y, nl.z * fz);
    sh = sunVis(p + n * 0.5, 0.0);
    let fpd = max(fp, 0.02);
    if (hit.mat == 20.0) {
      // hull: dark gunmetal, hazard nose band, panel seams, cyan running strip along the flanks
      alb = vec3f(0.055, 0.058, 0.064); f0 = 0.55; rough = 0.32;
      let hz = pulseF((q.x + q.y) / 1.2, 0.5, fpd / 1.2) * bandF(q.z, 4.2, 0.55, fpd);
      alb = mix(alb, mix(vec3f(0.012), vec3f(0.45, 0.3, 0.03), hz), bandF(q.z, 4.2, 0.55, fpd));
      let seam = max(bandF(abs(q.x), 1.0, 0.05, fpd), bandF(q.z, 0.0, 0.05, fpd));
      alb *= 1.0 - 0.6 * seam;
      let strip = bandF(q.y, -0.2, 0.12, fpd) * step(1.5, abs(q.x));
      e += vec3f(0.2, 0.9, 1.0) * 6.0 * strip * (0.55 + 0.45 * sin(F.time * 3.0 + q.z * 0.9));
    } else if (hit.mat == 21.0) {
      alb = vec3f(0.22, 0.22, 0.23); f0 = 0.85; rough = 0.28;
    } else if (hit.mat == 22.0) {
      alb = vec3f(0.04); f0 = 0.7; rough = 0.2;
      let dr = droneAt(i32(hit.m) / 3, i32(hit.m) % 3);
      e += BEAM_COL * 40.0 * smoothstep(0.75, 0.88, dot(n, dr.d));
    } else if (hit.mat == 23.0) {
      alb = vec3f(0.08); f0 = 0.6; rough = 0.35;
      e += vec3f(0.35, 0.75, 1.0) * 10.0 * smoothstep(0.6, 0.85, -nl.z) * (0.85 + 0.15 * sin(F.time * 23.0 + hit.m));
    } else {
      alb = vec3f(0.03); f0 = 0.3; rough = 0.5;
    }
    ao = 0.6 + 0.4 * sat(droneSdf(q + nl * 0.6, j).x / 0.6);
  } else if (hit.mat == 15.0) {
    alb = vec3f(0.10, 0.10, 0.095); f0 = 0.2; rough = 0.7;
    ao = mix(0.6, 1.0, smoothstep(0.0, 30.0, hit.q.y));
  } else if (hit.mat == 13.0) {
    // niche pillars / lintel with vertical light strips (upward chase)
    alb = vec3f(0.12, 0.125, 0.125); f0 = 0.25; rough = 0.55;
    let q = hit.q;
    if (abs(n.x) > 0.5 && q.y < 244.0) {
      let gr = fp / max(abs(rd.x), 0.08);
      let sz = abs(abs(q.z) - PIL_W);
      let strip = bandF(sz, 5.4, 0.45, gr);
      let dash = pulseF(q.y / 3.0, 0.6, gr / 3.0);
      let ch = 0.15 + 0.85 * pow(0.5 + 0.5 * sin(q.y * 0.05 - F.time * 1.6 + hit.m * 1.3), 10.0);
      e += AMBER * 3.0 * strip * dash * mix(ch, 0.25, smoothstep(1.0, 6.0, gr));
    }
  } else {

    let q = hit.q;
    let L = sunL();
    let ll = vec3f(-hit.side * L.x, L.y, L.z);
    var osh = 1.0; var edg = 0.0;
    var sf: vec4f;
    if (hit.kind == 0) {
      let prm = robotPrm(hit.m, hit.side);
      sf = robotSurface(prm, vec4f(cos(prm.y), sin(prm.y), cos(prm.x), sin(prm.x)), q, hit.h0, hit.lod, ll, max(fp * 0.5, 0.01), sh > 0.01, &osh, &edg);
    } else {
      sf = machSurface(machParams(hit.m + hit.side * 0.5), hit.part, q, hit.h0, hit.lod, ll, max(fp * 0.5, 0.01), sh > 0.01, &osh, &edg);
    }
    let wear = smoothstep(0.15, 0.6, edg) * (1.0 - smoothstep(0.15, 0.4, fp));
    n = vec3f(-hit.side * sf.x, sf.y, sf.z);
    ao = sf.w;
    sh = sunVis(p + n * 0.5, 0.0) * osh;
    if (hit.kind == 0) {
      let hr = hash33(vec3f(hit.m, hit.side, 9.0));
      let prm2 = robotPrm(hit.m, hit.side);
      let hrr = vec4f(cos(prm2.y), sin(prm2.y), cos(prm2.x), sin(prm2.x));
      let breathe = 0.3 + 0.7 * pow(0.5 + 0.5 * sin(F.time * 0.55 + hr.z * 6.0), 3.0);
      let visorP = 0.6 + 0.4 * sin(F.time * 0.7 + hr.y * 6.0);
      // light spill of the reactor lens and the visor onto the robot's own plates (local frame)
      let nlo = sf.xyz;
      let lpos = vec3f(vec2f(30.0, 92.0) + rot2(-0.2) * vec2f(22.0, 27.0), 0.0);
      let dl1 = lpos - q; let d1 = dot(dl1, dl1);
      let vpos = headToLocal(vec3f(15.5, 13.8, 0.0), hrr);
      let dl2 = vpos - q; let d2 = dot(dl2, dl2);
      let spill = vec3f(0.35, 0.85, 1.0) * (300.0 * breathe / (d1 + 25.0) * max(dot(nlo, dl1) * inverseSqrt(d1 + 1e-4), 0.0))
                + vec3f(1.0, 0.36, 0.08) * (160.0 * visorP / (d2 + 12.0) * max(dot(nlo, dl2) * inverseSqrt(d2 + 1e-4), 0.0));
      let grime = fbm3(q * vec3f(0.06, 0.02, 0.06) + hr * 10.0, 2);
      let rust = smoothstep(0.55, 0.8, grime);
      if (hit.mat == 1.0 || hit.mat == 9.0) {
        // painted steel armour in panels (some panels stripped to bare steel), accent plates in a per-robot
        // livery (hazard stripes on some), chipped paint, rust drips, oil stains, bright worn edges
        let nl = abs(sf.xyz);
        let fq = max(fp, 0.02);
        let cell = floor(q / vec3f(14.0, 12.0, 15.0) + vec3f(0.2, 0.3, 0.5));
        let chh = hash33(cell + vec3f(hit.m * 7.1, hit.side * 3.3, 0.0));
        let kb = floor(hr.y * 4.0);
        var paint = select(select(select(vec3f(0.075, 0.085, 0.095), vec3f(0.085, 0.088, 0.06), kb == 1.0),
                                  vec3f(0.12, 0.065, 0.045), kb == 2.0), vec3f(0.16, 0.11, 0.05), kb == 3.0);
        if (hit.mat == 9.0) {
          let ka = floor(hr.z * 3.0);
          paint = select(select(vec3f(0.42, 0.28, 0.035), vec3f(0.30, 0.30, 0.28), ka == 1.0), vec3f(0.26, 0.045, 0.03), ka == 2.0);
          if (ka == 0.0 && hr.x < 0.6 && q.y < 110.0) {      // hazard livery on the knee / thigh plates
            let hz = pulseF((q.y + q.x + abs(q.z)) / 5.0, 0.5, fq * 1.7 / 5.0);
            paint = mix(paint, vec3f(0.02), hz);
          }
        }
        paint *= 0.82 + 0.36 * chh.y;
        var chip = 0.0;
        // chipped paint: large low-frequency blobs, only in the band along edges/corners, faded out by footprint
        if (edg > 0.25 && fp < 0.45) {
          chip = smoothstep(0.52, 0.6, noise3(q * 0.22 + hr * 7.0)) * smoothstep(0.25, 0.6, edg) * (1.0 - smoothstep(0.15, 0.45, fp));
        }
        let bare = max(step(chh.x, 0.08) * 0.8, chip);
        alb = mix(paint, vec3f(0.06, 0.062, 0.065), bare);
        f0 = mix(0.06, 0.5, bare); rough = mix(0.42, 0.38 + 0.2 * chh.z, bare);
        // rust: patches from the grime field + vertical drips below them
        let drip = smoothstep(0.55, 0.85, noise2(vec2f(q.z * 0.35 + q.x * 0.35, q.y * 0.025 + hr.x * 9.0))) * smoothstep(0.4, 0.6, grime);
        let rr = max(rust, drip * 0.8);
        alb = mix(alb, vec3f(0.17, 0.075, 0.03) * (0.7 + 0.6 * grime), rr * 0.8);
        f0 = mix(f0, 0.04, rr); rough = mix(rough, 0.8, rr);
        // oil stains low on the legs and pelvis
        let oil = smoothstep(0.36, 0.26, grime) * (1.0 - smoothstep(60.0, 110.0, q.y));
        alb *= 1.0 - 0.75 * oil; rough = mix(rough, 0.18, oil * 0.7);
        alb *= 0.85 + 0.3 * grime;
        // worn edges: bright bare steel
        alb = mix(alb, vec3f(0.22, 0.21, 0.2), wear * 0.75); f0 = mix(f0, 0.85, wear); rough = mix(rough, 0.25, wear);
        let sm = max(max(pulseF(q.y / 12.0 + 0.3, 0.028, fq / 12.0) * (1.0 - nl.y), pulseF(q.z / 15.0 + 0.5, 0.022, fq / 15.0) * (1.0 - nl.z)),
                     pulseF(q.x / 14.0 + 0.2, 0.025, fq / 14.0) * (1.0 - nl.x)) * (1.0 - wear);
        alb *= 1.0 - 0.45 * sm; rough = mix(rough, 0.85, sm); f0 *= 1.0 - 0.6 * sm;
        // ... and sparse tiny status lamps (2D cells in the plane of the surface)
        var lp = q.yz;
        if (nl.y > nl.x && nl.y > nl.z) { lp = q.xz; } else if (nl.z > nl.x) { lp = q.xy; }
        let lc = floor(lp / 4.0);
        let lh = hash33(vec3f(lc, hit.m * 3.0 + hit.side));
        if (lh.x < 0.025) {
          let dl = length(lp - (lc + 0.5) * 4.0);
          let cov = sat((0.45 - dl) / fq + 0.5) * min(1.0, 0.3 / fq);
          let lcol = select(select(vec3f(1.0, 0.5, 0.12), vec3f(1.0, 0.1, 0.05), lh.y > 0.7), vec3f(0.2, 0.9, 1.0), lh.y > 0.88);
          e += lcol * 10.0 * cov * min(1.0, 0.25 / fq) * (0.3 + 0.7 * smoothstep(0.3, 0.7, sin(F.time * (0.6 + lh.z * 2.0) + lh.y * 20.0)));
        }
      } else if (hit.mat == 2.0) {
        alb = vec3f(0.045, 0.045, 0.05); f0 = 0.4; rough = 0.45;
      } else if (hit.mat == 3.0) {
        // visor: louvred slit with a slow scanning glow
        alb = vec3f(0.02); f0 = 0.5; rough = 0.2;
        let hq = headFrame(chestFrame(q), hrr);
        let fqh = max(fp, 0.02) / HEAD_S;
        let louv = 1.0 - 0.7 * pulseF((hq.y - 12.35) / 0.72, 0.3, fqh / 0.72);
        let scan = 0.45 + 1.6 * exp(-pow((hq.z - 7.0 * sin(F.time * 0.35 + hr.y * 5.0)) / 2.2, 2.0));
        e += vec3f(1.0, 0.36, 0.08) * 9.0 * visorP * louv * scan;
      } else if (hit.mat == 4.0) {
        // reactor lens: HDR core, concentric rings (outer one segmented and turning), slow dormant breathing
        alb = vec3f(0.02); f0 = 0.6; rough = 0.15;
        let rq = chestFrame(q) - vec3f(24.5, 27.0, 0.0);
        let r = length(rq.yz);
        let fqr = max(fp, 0.02);
        let ang = atan2(rq.z, rq.y) / TAU;
        let segs = pulseF(ang * 12.0 + F.time * 0.04, 0.72, fqr * 12.0 / (TAU * max(r, 0.5)));
        let rings = bandF(r, 2.9, 0.2, fqr) * 0.8 + bandF(r, 4.5, 0.28, fqr) * segs;
        let lvl = 24.0 * exp(-r * r / 1.8) + 5.0 * rings + 0.9 * exp(-r / 2.0);
        e += vec3f(0.35, 0.85, 1.0) * lvl * breathe + vec3f(0.9, 0.97, 1.0) * 6.0 * exp(-r * r / 0.5) * breathe;
      } else if (hit.mat == 5.0) {
        alb = vec3f(0.10, 0.10, 0.095); f0 = 0.2; rough = 0.7;
      } else {
        alb = vec3f(0.03); rough = 0.4; f0 = 0.3;
      }
      e += alb * spill * ao;
    } else {
      if (hit.mat == 8.0) {
        // gears: per-gear finish (oxide-red paint / brass / blued steel), polished tooth flanks, a painted index
        // spoke and a bolt ring on the hub so rotation and meshing read
        let mc = machParams(hit.m + hit.side * 0.5);
        let g = gsel(mc, hit.part);
        let qz = q.z * mc.flip;
        let p2 = vec2f(qz - g.y, q.y - g.x);
        let r = length(p2);
        let R = g.w;
        let a = atan2(p2.y, p2.x) - g.z;
        let fg = max(fp, 0.02);
        let fin = select(select(select(1.0, 2.0, hit.part == 2), 1.0, hit.part == 1), 0.0, hit.part == 0);
        let hf = hash11(hit.m * 3.1 + hit.side);
        if (fin == 0.0) { alb = select(vec3f(0.15, 0.045, 0.025), vec3f(0.06, 0.075, 0.08), hf > 0.6); f0 = 0.08; rough = 0.5; }
        else if (fin == 1.0) { alb = vec3f(0.56, 0.3, 0.06); f0 = 0.85; rough = 0.28; }
        else { alb = vec3f(0.07, 0.085, 0.11); f0 = 0.45; rough = 0.25; }
        // contact faces of the teeth: oiled bright steel
        let tooth = smoothstep(R - 3.6, R - 2.6, r);
        alb = mix(alb, vec3f(0.42, 0.42, 0.4), tooth * 0.8); f0 = mix(f0, 0.95, tooth); rough = mix(rough, 0.18, tooth);
        // index spoke: yellow/black hazard paint on the spoke at angle 0
        let ar = (a - TAU * round(a / TAU)) * r;
        let spk = bandF(ar, 0.0, 0.06 * R + 0.5, fg) * step(0.24 * R + 1.5, r) * step(r, R - 0.2 * R - 2.0);
        let hzd = pulseF((r - ar) / 3.0, 0.5, fg / 3.0);
        alb = mix(alb, mix(vec3f(0.015), vec3f(0.5, 0.34, 0.03), hzd), spk); f0 = mix(f0, 0.06, spk); rough = mix(rough, 0.45, spk);
        // bolt ring on the hub face
        let nb = 8.0;
        let ab = a * nb / TAU;
        let bp = vec2f((ab - round(ab)) * TAU / nb * r, r - (0.14 * R + 1.0));
        let bolt = sat((0.55 + 0.06 * R * 0.1 - length(bp)) / fg + 0.5);
        alb = mix(alb, vec3f(0.5, 0.5, 0.48), bolt * 0.8); f0 = mix(f0, 0.9, bolt); rough = mix(rough, 0.2, bolt);
        alb = mix(alb, vec3f(0.35, 0.34, 0.32), wear * (1.0 - tooth)); f0 = mix(f0, 0.9, wear);
      }
      else if (hit.mat == 7.0) { alb = vec3f(0.75); f0 = 0.97; rough = 0.08; }
      else if (hit.mat == 1.0) { alb = vec3f(0.18); f0 = 0.5; rough = 0.4; }
      else if (hit.mat == 5.0) { alb = vec3f(0.11, 0.11, 0.105); f0 = 0.2; rough = 0.6; }
      else { alb = vec3f(0.06); f0 = 0.35; rough = 0.45; }
    }
  }
  var loc = vec3f(0.0); var lspec = vec3f(0.0);
  if (hit.t < 800.0) { loc = (beamLight(p, n, v, rough, f0, &lspec) + weldLight(p, n, v, rough, f0, &lspec) + arcLight(p, n, v, rough, f0, &lspec)) * ao; }
  return lightPBR(p, n, v, alb, rough, f0, ao, sh) + alb * loc + lspec * ao + e;
}

fn skyCol(rd: vec3f) -> vec3f {
  let L = sunL();
  let c = max(dot(rd, L), 0.0);
  var s = mix(vec3f(0.95, 0.72, 0.5), vec3f(0.55, 0.6, 0.62), smoothstep(0.2, 1.0, rd.y));
  s += SUN_COL * (0.3 * pow(c, 8.0) + 0.8 * pow(c, 64.0) + 8.0 * smoothstep(0.9993, 0.9997, c));
  return s;
}

fn dimRender(ro: vec3f, rd: vec3f, tMin: f32, tMax: f32, pix: vec2f) -> Out {
  let j = dither(pix);
  var hit: Hit;
  hit.t = FAR; hit.mat = 0.0; hit.kind = -1; hit.side = 1.0; hit.n = vec3f(0.0, 1.0, 0.0); hit.m = 0.0;
  traceStatic(ro, rd, tMin, &hit);
  let tLim = min(min(tMax, GEO_FAR * 0.76), hit.t);
  traceObjects(ro, rd, tMin, tLim, j, &hit);
  if (hit.t > 6000.0 && hit.t < FAR) { hit.t = FAR; }
  // drones: flattened ellipsoid bodies + searchlight in-scatter (beams are clipped by the scene hit only)
  var bIn = 0.0;
  let tB = min(min(hit.t, tMax), 1500.0);
  for (var l = 0; l < 3; l++) {
    for (var k = 0; k < 3; k++) {
      let dr = droneAt(l, k);
      if (dr.fade <= 0.0) { continue; }
      bIn += beamScatter(ro, rd, tMin, tB, dr);
      // airframe: bounding sphere, then a short sphere trace of the local SDF (dithered fade-in at the window ends)
      let oc = ro - droneBody(dr);
      let bb = dot(oc, rd);
      let disc = bb * bb - dot(oc, oc) + 100.0;
      if (disc > 0.0 && dr.fade > j) {
        let sq = sqrt(disc);
        var t = max(-bb - sq, tMin);
        let tx = min(-bb + sq, min(hit.t, tMax));
        let fz = droneFz(dr);
        let lro = vec3f(oc.x * fz, oc.y, oc.z * fz);
        let lrd = vec3f(rd.x * fz, rd.y, rd.z * fz);
        for (var i = 0; i < 40; i++) {
          if (t > tx) { break; }
          let q = lro + lrd * t;
          let h = droneSdf(q, j);
          if (h.x < max(t * F.pxAngle * 0.7, 0.002)) {
            hit.t = t; hit.kind = -1; hit.mat = h.y; hit.q = q; hit.m = f32(l * 3 + k); hit.side = fz;
            break;
          }
          t += h.x;
        }
      }
    }
  }

  let tEnd = min(min(hit.t, tMax), 2e4);
  let T = exp(-fogOD(ro, rd, tMin, tEnd));
  // sun in-scatter with shafts: dithered samples (quadratic spacing) along the near part, average beyond
  let L = sunL();
  let tS = min(tEnd, 1200.0);
  var acc = 0.0; var wsum = 0.0;
  let NS = 7;
  var tau = 0.0; var tp = tMin;
  // pre-filter the shaft edges by the sample spacing (drift of the roof-projected point between samples)
  let blurK = 0.6 * length(rd.xz - L.xz * (rd.y / L.y)) * (tS - tMin) * 2.0 / f32(NS);
  for (var i = 0; i < NS; i++) {
    let f = (f32(i) + 0.5) / f32(NS);     // fixed offsets: per-pixel jitter crawled as a hatch under camera motion
    let t = mix(tMin, tS, f * f);
    let ps = ro + rd * t;
    let sg = fogDen(ps.y);
    tau += sg * (t - tp); tp = t;
    let w = sg * exp(-tau) * (2.0 * f + 0.1);
    acc += w * sunVis(ps, blurK * f); wsum += w;
  }
  let shaftNear = acc / max(wsum, 1e-6);
  let Ts = exp(-fogOD(ro, rd, tMin, tS));
  let ph = sunPhase(dot(rd, L));
  let sunIn = SUN_COL * ph * 2.2 * (shaftNear * (1.0 - Ts) + 0.15 * (Ts - T));
  let bI = bIn * 1600.0;
  let fogIn = hazeAmb(rd) * (1.0 - T) + sunIn + BEAM_COL * (bI / (1.0 + bI * 0.9));

  var o: Out;
  if (hit.t <= tMax && hit.t < FAR) {
    o.col = shadeHit(hit, ro, rd, j) * T + fogIn;
    o.trans = 0.0; o.dist = hit.t;
  } else if (tMax < FAR) {
    o.col = fogIn; o.trans = T; o.dist = tMax;
  } else {
    var bg = hazeAmb(rd) + SUN_COL * ph * 0.45;
    if (rd.y > 0.0) {
      let tt = (TOP_Y - ro.y) / rd.y;
      let px = ro.x + rd.x * tt;
      if (abs(px) < WALL_X) { bg = mix(bg, skyCol(rd), 0.55); }
    }
    o.col = bg * T + fogIn;
    o.trans = 0.0; o.dist = FAR;
  }
  return o;
}

// particles: 0..3199 weld sparks (8 sites x 400), 3200..4799 steam from exhaust stacks (16 vents x 100),
// 4800..4839 drone beacons, lens glows and nav lights, 4840..5639 arc sparks, the rest dust motes lit by the shafts
const N_SPARK: u32 = 3200u;
const N_STEAM: u32 = 1600u;
fn robotSlotNear(k: i32) -> f32 {           // robot slot index (even m) for window entry k (0..3) around the camera
  return 2.0 * (round((F.cam.z - SLOT_Z0) / (2.0 * SLOT)) + f32(k) - 1.0);
}
fn dimParticle(id: u32) -> Particle {
  var p: Particle;
  p.alpha = 0.0; p.vel = vec3f(0.0); p.soft = 0.0; p.size = 0.0; p.col = vec3f(0.0); p.pos = F.cam + F.fwd;
  let tt = F.time;
  if (id < N_SPARK) {
    let si = id / 400u; let k = f32(id % 400u);
    let side = select(-1.0, 1.0, (si & 1u) == 1u);
    let m = robotSlotNear(i32(si >> 1u));
    let ws = weldSite(m, side);
    if (ws.w < 0.5) { return p; }
    let h = hash33(vec3f(k, m, side));
    let h2 = hash33(vec3f(k + 0.5, m, side + 3.0));
    let life = 0.8 + 1.3 * h.x;
    let age = fract(tt / life + h.y) * life;
    if (weldOn(tt - age, m, side) < 0.5) { return p; }
    let site = weldWorld(ws, m, side);
    let dirL = normalize(vec3f(0.45 + 0.7 * h.z, 0.15 + 0.9 * h2.x, (h2.y - 0.5) * 1.8));
    let v0 = vec3f(-side * dirL.x, dirL.y, dirL.z) * (10.0 + 26.0 * h2.z * h2.z);
    let g = vec3f(0.0, -20.0, 0.0);
    p.pos = site + v0 * age + 0.5 * g * age * age;
    let vel = v0 + g * age;
    p.vel = vel * 0.07;
    let a = age / life;
    let temp = vec3f(9.0, 6.0, 3.2) * (1.0 - a) * (1.0 - a) + vec3f(4.0, 1.1, 0.15) * a * (1.0 - a) * 3.0;
    let fade = 1.0 - smoothstep(300.0, 440.0, length(p.pos - F.cam));
    p.col = temp * fade * (1.0 - smoothstep(0.75, 1.0, a));
    p.size = 0.28;
    // the weld core: first few ids sit on the site and flicker
    if (k < 6.0) {
      p.pos = site + (h - 0.5) * 0.8; p.vel = vec3f(0.0);
      p.size = 0.9 + 0.6 * h.x;
      p.col = vec3f(10.0, 8.5, 6.5) * fade * (0.5 + 0.5 * noise2(vec2f(tt * 23.0, k * 7.0 + m)));
    }
    return p;
  }
  if (id < N_SPARK + N_STEAM) {
    let ii = id - N_SPARK;
    let vi = ii / 100u; let k = f32(ii % 100u);
    let side = select(-1.0, 1.0, (vi & 1u) == 1u);
    let stack = select(-1.0, 1.0, (vi & 2u) == 2u);
    let m = robotSlotNear(i32(vi >> 2u));
    let h = hash33(vec3f(k, m + stack * 0.25, side + 11.0));
    let life = 7.0 + 3.0 * h.x;
    let age = fract(tt / life + h.y) * life;
    let a = age / life;
    let vent = vec3f(side * (WALL_X - 24.9), FLOOR_Y + 174.0, SLOT_Z0 + m * SLOT + 15.0 * stack);
    let rise = vec3f(-side * 0.6, 4.0, 1.2) * age + vec3f(sin(age * 0.7 + h.z * 6.0), 0.0, cos(age * 0.5 + h.x * 6.0)) * 2.5 * a;
    p.pos = vent + rise + (h - 0.5) * 2.0;
    p.size = 1.8 + 9.0 * a;
    let fade = (1.0 - smoothstep(300.0, 440.0, length(p.pos - F.cam))) * smoothstep(0.0, 0.08, a) * (1.0 - a);
    let lit = 0.35 + 1.4 * sunVis(p.pos, 0.0);
    p.col = vec3f(0.16, 0.15, 0.14) * lit * fade * 0.5;
    p.alpha = 0.10 * fade;
    p.soft = 0.0;
    return p;
  }
  if (id < N_SPARK + N_STEAM + 40u) {
    let ii = id - N_SPARK - N_STEAM;
    let di = i32(ii % 9u);
    let dr = droneAt(di / 3, di % 3);
    if (ii >= 36u) { p.alpha = 0.0; p.size = 0.0; return p; }
    let fz = droneFz(dr);
    let bc = droneBody(dr);
    if (ii >= 18u) {
      // navigation lights on the outer front ducts: red to port, green to starboard, steady
      let sd = select(-1.0, 1.0, ii < 27u);
      p.pos = bc + vec3f(sd * 9.05 * fz, 0.5, 5.9 * fz);
      p.col = select(vec3f(0.2, 4.0, 0.8), vec3f(5.0, 0.25, 0.1), ii < 27u) * dr.fade;
      p.size = 0.45;
      return p;
    }
    if (ii < 9u) {
      // red beacon on top, blinking
      p.pos = bc + vec3f(0.0, 1.5, -2.5 * fz);
      let blink = smoothstep(0.75, 0.8, fract(tt * 0.8 + dr.seed)) * (1.0 - smoothstep(0.92, 0.97, fract(tt * 0.8 + dr.seed)));
      p.col = vec3f(9.0, 0.5, 0.15) * blink * dr.fade;
      p.size = 0.7;
    } else {
      p.pos = dr.p + dr.d * 1.15;
      p.col = BEAM_COL * 6.0 * dr.fade;
      p.size = 1.3;
    }
    return p;
  }
  if (id < N_SPARK + N_STEAM + 840u) {
    // arc sparks: 4 sites (2 nearest piston banks x 2 sides) x 200, fast blue-white sparks cooling to orange
    let ii = id - N_SPARK - N_STEAM - 40u;
    let si = ii / 200u; let k = f32(ii % 200u);
    let side = select(-1.0, 1.0, (si & 1u) == 1u);
    let m = arcSlotNear(F.cam.z) + 2.0 * f32(si >> 1u) - select(0.0, 2.0, F.cam.z < SLOT_Z0 + arcSlotNear(F.cam.z) * SLOT);
    let h = hash33(vec3f(k, m, side + 71.0));
    let h2 = hash33(vec3f(k + 0.5, m, side + 73.0));
    let life = 0.35 + 0.6 * h.x;
    let age = fract(tt / life + h.y) * life;
    if (arcOn(tt - age, m, side) < 0.5) { return p; }
    let site = arcWorld(m, side);
    let dirL = normalize(vec3f(0.3 + 0.8 * h.z, 0.1 + 1.0 * h2.x, (h2.y - 0.5) * 2.2));
    let v0 = vec3f(-side * dirL.x, dirL.y, dirL.z) * (8.0 + 30.0 * h2.z * h2.z);
    let g = vec3f(0.0, -20.0, 0.0);
    p.pos = site + v0 * age + 0.5 * g * age * age;
    p.vel = (v0 + g * age) * 0.06;
    let a = age / life;
    let fade = 1.0 - smoothstep(180.0, 290.0, length(p.pos - F.cam));   // gone before its camera-relative slot window drops it
    p.col = (vec3f(5.0, 7.0, 10.0) * (1.0 - a) * (1.0 - a) + vec3f(4.0, 1.4, 0.3) * a * (1.0 - a) * 2.5) * fade * (1.0 - smoothstep(0.7, 1.0, a));
    p.size = 0.26;
    if (k < 5.0) {   // the arc itself: a flickering blue-white core
      p.pos = site + (h - 0.5) * 1.2; p.vel = (h2 - 0.5) * 1.5;
      p.size = 1.0 + 0.8 * h.x;
      p.col = vec3f(7.0, 9.0, 14.0) * fade * arcFlick(tt + k * 0.013, m, side);
    }
    return p;
  }
  let h = hash33(vec3f(f32(id), 1.0, 7.0));
  let box = 140.0;
  let drift = vec3f(sin(tt * 0.1 + h.x * 6.0) * 3.0, tt * (0.15 + h.y * 0.3), cos(tt * 0.13 + h.z * 6.0) * 3.0 + tt * 0.9);
  p.pos = wrapNear(h * box + drift, box);
  let fade = 1.0 - smoothstep(box * 0.3, box * 0.47, length(p.pos - F.cam));
  let lit = 0.08 + 1.5 * sunVis(p.pos, 0.0);
  p.size = 0.05 + 0.06 * h.z;
  p.col = vec3f(1.0, 0.72, 0.42) * (fade * lit * 0.9);
  return p;
}
