// ===== bubbles.wgsl — Dimension 4: BUBBLES =====
// The inside of a sunlit pearl: a boundless luminous haze filled with soap bubbles from pinheads to moons.
// * 5 scales of bubbles in hashed 3D grids that scroll upward (own rotation / offset / speed per scale), walked
//   front-to-back with an exact DDA, one bubble per cell (bounding sphere first, details only on a hit).
// * Life cycle per cell (all continuous in time): grow-in -> drift / sway / wobble -> drain -> pop (hole opening
//   from a point with a bright retracting rim; droplets are dimParticle bursts keyed to the same clock) -> empty.
//   ~16% of mid-scale cells hold a PAIR: approach -> double bubble (exact septum disc on the radical plane) ->
//   septum rupture -> union morph -> single bubble ringing in a decaying l=2 mode -> pop.
// * Film: 8-wavelength Airy thin-film reflectance; thickness = gravity drainage profile of a domain-warped
//   latitude (bands dragged into eddies) + marbling, filtered by the pixel footprint in thickness space;
//   reflects an analytic sky + energy-conserving footprint-sized sun glint; transmission is complementary.
// * Homogeneous infinite haze: the background IS the haze in-scatter, so everything dissolves seamlessly.

// ---------------------------------------------------------------- environment
const SUN_D = vec3f(-0.30018, 0.46027, 0.83549);   // unit
const SUN_C = vec3f(1.00, 0.86, 0.64);
const HAZE: f32 = 0.0022;            // haze extinction (1/m)

// ---- cheap math (the Arc iGPU math box is the bottleneck: keep transcendentals out of hot loops)
// sin approximation (|err| < 0.001), periodic, smooth
fn fsin(x: f32) -> f32 {
  let t = fract(x * 0.15915494 + 0.5) * 2.0 - 1.0;
  let y = 4.0 * t * (1.0 - abs(t));
  return y * (0.775 + 0.225 * abs(y));
}
// float-only cell hash (Xe has no full-rate 32-bit imul; this is ~15 flops). Inputs are integer cell ids.
fn fhash33(c: vec3f) -> vec3f {
  var p = fract(c * vec3f(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// small integer hash -> [0,1)
fn fh3(i: vec3i) -> f32 {
  var h = bitcast<u32>(i.x) * 0x8da6b343u + bitcast<u32>(i.y) * 0xd8163841u + bitcast<u32>(i.z) * 0xcb1ab31fu;
  h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
  h = h ^ (h >> 12u);
  return f32(h >> 8u) * (1.0 / 16777216.0);
}
// value noise in [0,1] (no transcendentals)
fn vn3(p: vec3f) -> f32 {
  let i = vec3i(floor(p));
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(fh3(i), fh3(i + vec3i(1, 0, 0)), u.x), mix(fh3(i + vec3i(0, 1, 0)), fh3(i + vec3i(1, 1, 0)), u.x), u.y);
  let b = mix(mix(fh3(i + vec3i(0, 0, 1)), fh3(i + vec3i(1, 0, 1)), u.x), mix(fh3(i + vec3i(0, 1, 1)), fh3(i + vec3i(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}

// smooth sky (no disc): reflections + haze base
fn skyGrad(d: vec3f) -> vec3f {
  let y = d.y;
  let s = max(dot(d, SUN_D), 0.0);
  let zen = vec3f(0.42, 0.70, 0.86);       // pearl aqua (away from the sun)
  let rose = vec3f(1.02, 0.60, 0.74);      // rose ring around the glow
  let peach = vec3f(1.32, 0.80, 0.50);     // warm peach core around the sun
  let hor = vec3f(0.90, 0.58, 0.80);       // rose-lilac band
  let deep = vec3f(0.19, 0.11, 0.50);      // rich blue violet
  let teal = vec3f(0.01, 0.17, 0.27);      // nadir teal
  let up = mix(mix(zen, rose, smoothstep(0.25, 0.8, s)), peach, smoothstep(0.78, 0.98, s));
  // away from the sun the deep tone climbs above the horizon (more bubbles sit over dark glow)
  let lift = 0.24 * smoothstep(0.97, 0.25, dot(d, SUN_D));
  let ka = smoothstep(lift, 0.6 + lift, y);
  var c = mix(hor, up, ka * (2.0 - ka));
  let low = mix(deep, teal, smoothstep(-0.2, -0.9, y));
  let kb = smoothstep(0.04 + lift, -0.42 + lift, y);
  c = mix(c, low, kb * (2.0 - kb));
  // soft cloud-light: smooth incommensurate waves on the sphere (no noise lookups; reflections need it cheap)
  let cl = fsin(d.x * 3.1 + 1.7 * fsin(d.z * 2.3 + d.y * 1.3)) * fsin(d.z * 2.6 - d.y * 2.2 + 1.2 * fsin(d.x * 1.9));
  let up2 = smoothstep(-0.05, 0.35, y);
  c *= 1.0 + 0.16 * cl * up2 - 0.12 * cl * (1.0 - up2) * smoothstep(0.0, -0.3, y);
  let s2 = s * s; let s4 = s2 * s2; let s16 = s4 * s4 * s4 * s4;
  return c * 0.85 + SUN_C * (0.35 * s4 * s + 0.9 * s16 * s16 * s16);
}

// full background / haze colour for the primary ray: sky + soft sun disc
fn hazeCol(d: vec3f) -> vec3f {
  var c = skyGrad(d);
  c = max(mix(vec3f(luma(c)), c, 1.3) * 0.66, vec3f(0.0));   // backdrop a stop under the reflected sky: films read as light
  let s = dot(d, SUN_D);
  c += SUN_C * (12.0 * smoothstep(0.99935, 0.99975, s) + 2.0 * smoothstep(0.9985, 0.99975, s));
  // faint 22 degree halo (reddish inner edge, bluish outer) and a soft aureole
  let hx = (s - 0.9272) * 260.0;
  c += (vec3f(0.10, 0.06, 0.03) * max(1.0 - abs(hx + 0.6), 0.0) + vec3f(0.03, 0.05, 0.08) * max(1.0 - abs(hx - 0.7), 0.0)) * smoothstep(-0.1, 0.25, d.y);
  return max(c, vec3f(0.0));
}

// colossal far giants (r 380-520 m, 650-1000 m away): only their limbs show, as faint iridescent arcs in the haze
fn farGiant(c: vec3f, R: f32, hue: f32, ro: vec3f, rd: vec3f, tEnd: f32) -> vec3f {
  let oc = ro - c;
  let b = dot(oc, rd);
  let h = b * b - (dot(oc, oc) - R * R);
  if (h <= 0.0 || b > 0.0) { return vec3f(0.0); }
  let sq = sqrt(h);
  let t = -b - sq;
  if (t > tEnd) { return vec3f(0.0); }
  let x = 1.0 - sq / R;                         // 1 - cos(incidence) at the front film
  let x2 = x * x;
  let film = spectrum(hue + x * 1.7 + 0.08 * fsin(dot(rd, vec3f(31.0, 17.0, 23.0))));
  return (film * 0.9 + 0.25) * (0.05 + 0.9 * x2 * x2) * exp(-HAZE * t) * 1.6;
}
fn farGiants(ro: vec3f, rd: vec3f, tEnd: f32) -> vec3f {
  var g = farGiant(vec3f(-760.0, 260.0, 760.0), 420.0, 0.1, ro, rd, tEnd);
  g += farGiant(vec3f(700.0, -230.0, 980.0), 480.0, 0.55, ro, rd, tEnd);
  g += farGiant(vec3f(120.0, 820.0, 1250.0), 520.0, 0.8, ro, rd, tEnd);
  g += farGiant(vec3f(-560.0, -520.0, -380.0), 380.0, 0.3, ro, rd, tEnd);
  return g;
}

// luminous haze banks: big soft glowing volumes at fixed places (real parallax as you fly), integrated
// analytically along the ray (gaussian line integral), only up to tEnd
fn glowBank(c: vec3f, sr: f32, col: vec3f, ro: vec3f, rd: vec3f, tEnd: f32) -> vec3f {
  let oc = c - ro;
  let tc = dot(oc, rd);
  let d2 = max(dot(oc, oc) - tc * tc, 0.0);
  let k = exp(-d2 / (sr * sr)) * smoothstep(-sr, 0.3 * sr, tc) * (1.0 - smoothstep(tEnd - sr, tEnd, tc));
  return col * k;
}
fn glowBanks(ro: vec3f, rd: vec3f, tEnd: f32) -> vec3f {
  let tm = F.time;
  let dr = vec3f(fsin(tm * 0.021), 0.4 * fsin(tm * 0.017 + 1.0), fsin(tm * 0.013 + 2.0)) * 30.0;   // slow drift
  var g = glowBank(vec3f(-110.0, 30.0, 260.0) + dr, 70.0, vec3f(0.10, 0.05, 0.03), ro, rd, tEnd);
  g += glowBank(vec3f(60.0, -30.0, 180.0), 55.0, vec3f(0.01, 0.06, 0.08), ro, rd, tEnd);
  g += glowBank(vec3f(-20.0, 140.0, 420.0) - dr, 90.0, vec3f(0.08, 0.04, 0.06), ro, rd, tEnd);
  g += glowBank(vec3f(-130.0, 60.0, 520.0), 60.0, vec3f(0.02, 0.05, 0.09), ro, rd, tEnd);
  g += glowBank(vec3f(30.0, 40.0, 60.0) + dr.zyx, 45.0, vec3f(0.08, 0.04, 0.06), ro, rd, tEnd);
  g += glowBank(vec3f(-60.0, -40.0, 330.0), 80.0, vec3f(0.04, 0.02, 0.09), ro, rd, tEnd);
  return g;
}

// ---------------------------------------------------------------- thin film (8 wavelengths, Airy)
const LA = vec4f(418.8, 456.3, 493.8, 531.3);
const LB = vec4f(568.8, 606.3, 643.8, 681.3);
const WRA = vec4f(0.0324, 0.0163, -0.1536, -0.2028);
const WRB = vec4f(0.2805, 0.6712, 0.3218, 0.0343);
const WGA = vec4f(-0.0381, -0.0430, 0.1855, 0.5084);
const WGB = vec4f(0.3903, 0.0328, -0.0350, -0.0009);
const WBA = vec4f(0.3035, 0.6534, 0.1688, -0.0409);
const WBB = vec4f(-0.0577, -0.0223, -0.0040, -0.0008);

// reflectance (rgb) of a soap film: cosI incidence cosine, h thickness (nm), dh thickness std over the pixel (nm)
fn filmR(cosI: f32, h: f32, dh: f32) -> vec3f {
  let ct = sqrt(max(1.0 - (1.0 - cosI * cosI) / 1.7689, 0.0));
  let opd = 2.66 * max(h, 0.0) * ct;
  let dop = 2.66 * dh * ct;
  let x = 1.0 - cosI; let x2 = x * x;
  let rs = min(0.02 + 0.98 * x2 * x2 * x, 0.97);
  let fc = 4.0 * rs / ((1.0 - rs) * (1.0 - rs));
  let amp = fc / (1.0 + fc);                       // Airy peak reflectance
  // fringe visibility: spectral band width (37.5 nm per sample) + pixel footprint, at a representative 540 nm
  let k = TAU / 540.0;
  let v = (opd * 37.5 / 540.0) * (opd * 37.5 / 540.0) * (k * k * 0.05) + (dop * k) * (dop * k);
  let att = exp(-0.5 * v);
  let sa = 0.5 - 0.5 * cos(opd * (TAU / LA)) * att;
  let sb = 0.5 - 0.5 * cos(opd * (TAU / LB)) * att;
  return amp * max(vec3f(dot(WRA, sa) + dot(WRB, sb), dot(WGA, sa) + dot(WGB, sb), dot(WBA, sa) + dot(WBB, sb)), vec3f(0.0));
}

// ---------------------------------------------------------------- tour corridor (resampled tour spline, uniform z)
// generated from bubbles.json (centripetal Catmull-Rom, as the engine): x,y of the path at z = PZ0 + i*PDZ
const PZ0: f32 = -90.0; const PDZ: f32 = 24.3750; const PN: i32 = 32;
var<private> PXY: array<vec2f, 33> = array<vec2f, 33>(vec2f(0.00, 0.00), vec2f(0.00, 0.00), vec2f(0.00, 0.00), vec2f(0.00, 0.00), vec2f(-0.03, -0.06), vec2f(-0.27, -0.55), vec2f(-0.10, -0.20), vec2f(1.27, 1.51), vec2f(3.55, 3.99), vec2f(5.47, 7.13), vec2f(6.13, 10.93), vec2f(5.07, 15.49), vec2f(2.96, 20.83), vec2f(0.05, 26.68), vec2f(-3.46, 32.76), vec2f(-7.53, 38.97), vec2f(-12.00, 45.00), vec2f(-17.23, 51.12), vec2f(-23.34, 57.51), vec2f(-29.99, 63.99), vec2f(-36.79, 70.26), vec2f(-43.44, 76.12), vec2f(-49.49, 81.22), vec2f(-55.62, 85.77), vec2f(-61.63, 89.76), vec2f(-66.87, 93.02), vec2f(-70.36, 95.25), vec2f(-70.98, 95.67), vec2f(-70.10, 95.07), vec2f(-70.00, 95.00), vec2f(-70.00, 95.00), vec2f(-70.00, 95.00), vec2f(-70.00, 95.00));

// free distance from the tour corridor at world point p for scale level l (portal zones get the full clearance)
fn pathXY(z: f32) -> vec2f {
  let f = clamp((z - PZ0) / PDZ, 0.0, f32(PN));
  let i = min(i32(floor(f)), PN - 1);
  return mix(PXY[i], PXY[i + 1], f - f32(i));
}
fn corridorFree(p: vec3f, l: i32) -> f32 {
  let f = (p.z - PZ0) / PDZ;
  if (f < 0.0 || f > f32(PN)) { return 1e5; }
  let d = length(p.xy - pathXY(p.z)) * 0.93;
  let oz = F.portal[1].z;
  let inPortal = abs(p.z) < 75.0 || abs(p.z - oz) < 75.0;
  var clear = 26.0;
  if (!inPortal) { clear = 2.5 + 2.5 * f32(min(l, 4)) + select(0.0, 2.0, l >= 3); }
  return d - clear;
}

// ---------------------------------------------------------------- scale levels
// x cell size, y r min, z r max, w max distance
fn lvA(l: i32) -> vec4f {
  switch (l) {
    case 0: { return vec4f(2.6, 0.05, 0.30, 15.0); }
    case 1: { return vec4f(8.5, 0.28, 1.70, 64.0); }
    case 2: { return vec4f(28.0, 1.5, 6.2, 220.0); }
    case 3: { return vec4f(92.0, 6.0, 23.0, 560.0); }
    default: { return vec4f(520.0, 40.0, 185.0, 2800.0); }
  }
}
// x rise speed (m/s), y presence (max), z grid rotation (rad), w seed
fn lvB(l: i32) -> vec4f {
  switch (l) {
    case 0: { return vec4f(0.85, 0.42, 0.31, 11.0); }
    case 1: { return vec4f(0.65, 0.48, 1.43, 23.0); }
    case 2: { return vec4f(0.50, 0.55, 2.21, 37.0); }
    case 3: { return vec4f(0.34, 0.60, 0.97, 51.0); }
    default: { return vec4f(0.20, 0.45, 2.71, 67.0); }
  }
}
// cos/sin of the lvB().z grid rotations (precomputed)
fn lvR(l: i32) -> vec2f {
  switch (l) {
    case 0: { return vec2f(0.952334, 0.305059); }
    case 1: { return vec2f(0.140332, 0.990105); }
    case 2: { return vec2f(-0.596557, 0.802571); }
    case 3: { return vec2f(0.565300, 0.824886); }
    case 4: { return vec2f(-0.908301, 0.418318); }
    default: { return vec2f(1.0, 0.0); }
  }
}
// smooth non-periodic cluster density in cell units (3 incommensurate plane waves), 0..1
fn cluster(c: vec3f, s: f32) -> f32 {
  let w = fsin(dot(c, vec3f(0.31, 0.17, -0.23)) + s) + fsin(dot(c, vec3f(-0.13, 0.29, 0.19)) + s * 1.7);
  return smoothstep(-1.1, 1.3, w);
}
// level frame <-> world (rotation about y + upward scroll)
fn lvOfs(b: vec4f, tm: f32) -> vec3f { return vec3f(b.w * 13.7, b.w * 7.1 - b.x * tm, b.w * 5.3); }
fn toLv(p: vec3f, ca: f32, sa: f32) -> vec3f { return vec3f(ca * p.x - sa * p.z, p.y, sa * p.x + ca * p.z); }
fn fromLv(p: vec3f, ca: f32, sa: f32) -> vec3f { return vec3f(ca * p.x + sa * p.z, p.y, -sa * p.x + ca * p.z); }

// ---------------------------------------------------------------- bubbles
struct Bub {
  c: vec3f,      // centroid (level frame)
  r: f32,        // radius of sphere A (0 = nothing to render)
  sc: vec3f,     // A ellipsoid scales (bubble frame)
  r2: f32,       // radius of sphere B (0 = single bubble)
  hole: vec3f,   // pop-hole direction (bubble frame); for pairs .yz = septum hole centre (fraction of rho)
  hcos: f32,     // cos of the pop-hole angular radius (2 = no hole)
  d: f32,        // A-B centre separation
  sep: f32,      // septum: <0 none, 0 intact, 0..1 rupture progress
  phi: f32,      // bubble frame rotation about y
  age: f32,      // 0..1 drainage
  seed: f32,
  rb: f32,       // bounding radius around c
  u: f32,        // time in the life cycle (s)
  ring: f32,     // time since coalescence (s), <0 none
  popT: f32,     // time since the pop started (s), negative before
  r0: f32,       // nominal radius (kept after the pop, for droplets)
  popDur: f32,
}

struct Pl { d: f32, ra: f32, rb: f32, sep: f32, ring: f32 }
// pair life: approach -> double bubble -> septum rupture -> union morph -> single, ringing
fn pairLife(u: f32, per: f32, r1: f32, r2: f32) -> Pl {
  var o: Pl;
  let R = pow(r1 * r1 * r1 + r2 * r2 * r2, 1.0 / 3.0);
  let dc = sqrt(r1 * r1 + r2 * r2 - r1 * r2);       // 120 degree junction
  let d0 = (r1 + r2) * 1.45;
  let tA = 0.28 * per; let tR = 0.62 * per;
  o.ring = -1.0; o.sep = -1.0;
  if (u < tR + 0.3) {
    o.d = mix(d0, dc, smoothstep(1.0, tA, u));
    o.ra = r1; o.rb = r2;
    o.sep = clamp((u - tR) / 0.3, 0.0, 1.0);
  } else if (u < tR + 1.0) {
    let m = smoothstep(tR + 0.3, tR + 1.0, u);
    o.d = mix(dc, 0.25 * R, m);
    o.ra = mix(r1, 0.95 * R, m); o.rb = mix(r2, 0.95 * R, m);
  } else {
    o.d = 0.0; o.ra = R; o.rb = 0.0; o.ring = u - (tR + 1.0);
  }
  return o;
}
fn pairExt(p: Pl) -> f32 {
  let m1 = p.ra * p.ra * p.ra; let m2 = p.rb * p.rb * p.rb;
  let w = m2 / max(m1 + m2, 1e-9);
  return max(p.d * w + p.ra, p.d * (1.0 - w) + p.rb);
}

// per-cell constants shared by both stages
struct Cell { per: f32, u: f32, popAt: f32, h1: vec3f, r: f32, pair: bool, cyc: f32, hz: f32 }
fn cellLife(l: i32, h0: vec3f, a: vec4f, tm: f32) -> Cell {
  var o: Cell;
  let fl = f32(l);
  o.pair = l >= 1 && l <= 3 && fract(h0.x * 53.13 + h0.z * 7.1) < 0.16;
  o.per = mix(14.0, 30.0, h0.y) * (1.0 + 0.45 * fl) * select(1.0, 1.6, o.pair);
  let lt = tm + h0.z * o.per;
  o.cyc = floor(lt / o.per);
  o.u = lt - o.cyc * o.per;
  o.popAt = o.per - 1.1 - 0.4 * fract(h0.y * 17.31);
  // new life -> new spot in the cell: R3 low-discrepancy step per cycle (no second hash)
  o.h1 = fract(h0.yzx * 97.31 + o.cyc * vec3f(0.8191725, 0.6710436, 0.5497005));
  o.hz = fract(h0.x * 31.7 + o.cyc * 0.7548777);
  o.r = a.y + (a.z - a.y) * o.hz * o.hz * o.hz;
  if (o.pair) { o.r = min(o.r, (0.44 * a.x) / 2.7); }
  return o;
}

// stage 1 (every visited cell, cheap): xyz un-swayed centre, w bounding radius (0 = empty / popped)
fn cellBound(l: i32, cell: vec3f, a: vec4f, b: vec4f, tm: f32) -> vec4f {
  let h0 = fhash33(cell + vec3f(b.w, 17.0, 3.0));
  if (h0.x > b.y) { return vec4f(0.0); }
  if (h0.x > b.y * cluster(cell, b.w)) { return vec4f(0.0); }
  let k = cellLife(l, h0, a, tm);
  if (k.u - k.popAt >= 0.24 + 0.08 * f32(l)) { return vec4f(0.0); }
  let ext = k.r * select(1.2, 2.5, k.pair);
  let room = max(0.44 * a.x - ext, 0.0);
  let grow = smoothstep(0.0, 0.7 + 0.35 * f32(l), k.u);
  return vec4f((cell + 0.5) * a.x + (k.h1 * 2.0 - 1.0) * room, ext * grow + a.x * 0.04);
}

// stage 2 (only when the bounding sphere is hit, and for particles): the full bubble at time tm.
// After the pop r = r2 = 0 but r0 / popT / hole stay valid (droplets).
fn cellFull(l: i32, cell: vec3f, a: vec4f, b: vec4f, tm: f32) -> Bub {
  var o: Bub;
  o.r = 0.0; o.r2 = 0.0; o.r0 = 0.0; o.popT = -1e3;
  let h0 = fhash33(cell + vec3f(b.w, 17.0, 3.0));
  if (h0.x > b.y * cluster(cell, b.w)) { return o; }
  let fl = f32(l);
  let k = cellLife(l, h0, a, tm);
  let h1 = k.h1;
  let h2 = hash33(h1 * 917.0 + vec3f(k.cyc, 1.0, 2.0));
  o.popDur = 0.24 + 0.08 * fl;
  o.u = k.u;
  o.popT = k.u - k.popAt;
  o.age = clamp(k.u / k.popAt, 0.0, 1.0);
  o.seed = h2.y * 97.0;
  o.phi = h1.x * TAU;
  o.sep = -1.0; o.ring = -1.0; o.d = 0.0;
  o.sc = vec3f(1.0);
  let grow = smoothstep(0.0, 0.7 + 0.35 * fl, k.u);
  let ext = k.r * select(1.2, 2.5, k.pair);
  if (k.pair) {
    let r2 = k.r * mix(0.55, 1.0, fract(k.hz * 11.3 + h1.y));
    let pl = pairLife(k.u, k.per, k.r, r2);
    o.d = pl.d * grow; o.r = pl.ra * grow; o.r2 = pl.rb * grow; o.sep = pl.sep; o.ring = pl.ring;
    o.r0 = pl.ra;
  } else {
    o.r = k.r * grow;
    o.r0 = k.r;
  }
  if (o.r2 > 0.0) {
    o.hole = vec3f(0.0, (h2.x - 0.5) * 0.9, (h2.z - 0.5) * 0.9);      // septum rupture point
  } else {
    if (o.ring >= 0.0) {
      // coalesced: decaying l=2 oscillation along the old pair axis (local x)
      let e = 0.075 * exp(-o.ring / 0.9) * cos(o.ring * 7.0 / sqrt(o.r + 0.5));
      o.sc = vec3f(1.0 + e, inverseSqrt(1.0 + e), inverseSqrt(1.0 + e));
    } else {
      // wobble: two incommensurate l=2 modes, frequency ~ r^-1/2 (capillary-ish, slowed for big ones)
      let w = 2.6 / sqrt(o.r + 0.25);
      let amp = 0.035 + 0.025 * h2.x + 0.16 * exp(-o.u / 0.7);
      let e1 = amp * sin(tm * w + h2.y * TAU);
      let e2 = amp * 0.7 * sin(tm * w * 1.37 + h1.z * TAU);
      let sx = 1.0 + e1; let sz = 1.0 + e2;
      o.sc = vec3f(sx, 1.0 / (sx * sz), sz);
    }
    o.hole = normalize(vec3f(h2.x - 0.5, 0.9, h2.z - 0.5) + (h1 - 0.5) * 0.8);
  }
  let cs = a.x;
  let room = max(0.44 * cs - ext, 0.0);
  let ws = 0.35 / sqrt(cs);
  o.c = (cell + 0.5) * cs + (h1 * 2.0 - 1.0) * room
      + vec3f(sin(tm * ws * 1.9 + h2.x * 9.0), 0.6 * sin(tm * ws * 1.3 + h2.z * 7.0), cos(tm * ws * 1.6 + h1.y * 8.0)) * (cs * 0.04);
  o.rb = ext * grow + cs * 0.04;
  let pp = o.popT / o.popDur;
  o.hcos = select(2.0, cos(PI * 1.02 * sqrt(clamp(pp, 0.0, 1.0))), pp > 0.0);
  if (pp >= 1.0) { o.r = 0.0; o.r2 = 0.0; }
  return o;
}

// ---------------------------------------------------------------- hero bubbles (art-directed, world frame)
// x,y,z centre, w radius A ; second vec4: phase, radius B (0 = single), pair period, drift scale
const NH: i32 = 14;
const NHF: i32 = 9;
fn heroA(i: i32) -> vec4f {
  switch (i) {
    case 0: { return vec4f(-45.0, 8.1, 123.2, 2.7); }      // still: hero bubble, right third
    case 1: { return vec4f(-56.5, 6.0, 126.0, 1.7); }      // still: double bubble, lower left
    case 2: { return vec4f(-30.0, -140.0, 330.0, 100.0); } // giant in the depths below the tour
    case 3: { return vec4f(70.0, 58.0, 290.0, 55.0); }     // tour: giant we rise alongside (= still background giant)
    case 4: { return vec4f(-14.0, 24.0, 205.0, 3.0); }     // tour: double bubble mid-merge beside the path
    case 5: { return vec4f(-44.5, 75.0, 395.0, 4.0); }     // late tour: vista cluster (frames the OUT approach)
    case 6: { return vec4f(-27.0, 84.0, 420.0, 5.0); }     //   double bubble right of the path
    case 7: { return vec4f(-69.0, 77.0, 455.0, 8.0); }
    case 8: { return vec4f(-41.0, 106.0, 500.0, 14.0); }
    // staged pops (period > 2, no partner): still slot, then four beside the tour line, each popping ~55 m ahead
    // of the tour camera at fly 2.5 / 4.5 / 6.5 / 8.5 (period 12 s, so every 60 s loop hits them)
    case 9: { return vec4f(-57.5, 12.5, 130.0, 1.25); }
    case 10: { return vec4f(13.0, 23.0, 187.0, 4.6); }
    case 11: { return vec4f(-28.5, 55.0, 320.0, 4.6); }
    case 12: { return vec4f(-40.5, 78.5, 456.0, 3.4); }
    case 13: { return vec4f(-89.5, 112.0, 575.0, 4.0); }
    default: { return vec4f(0.0, -1e4, 0.0, 1.0); }
  }
}
fn heroB(i: i32) -> vec4f {
  switch (i) {
    case 0: { return vec4f(0.30, 0.0, 1.0, 1.0); }
    case 1: { return vec4f(0.4323, 1.25, 26.0, 1.0); }    // septum ruptures at the still's time
    case 2: { return vec4f(0.61, 0.0, 1.0, 0.2); }
    case 3: { return vec4f(0.47, 0.0, 1.0, 0.3); }
    case 4: { return vec4f(0.8, 2.4, 15.0, 0.6); }        // mid-coalescence at t = 42.9 (fly 2.9), loop-locked
    case 5: { return vec4f(0.13, 0.0, 1.0, 1.0); }
    case 6: { return vec4f(0.34, 0.0, 1.0, 0.8); }
    case 7: { return vec4f(0.71, 0.0, 1.0, 0.7); }
    case 8: { return vec4f(0.92, 0.0, 1.0, 0.5); }
    case 9: { return vec4f(0.02143, 0.0, 7.0, 1.0); }
    case 10: { return vec4f(0.29167, 0.0, 12.0, 1.0); }   // pops at t = 42.5 + 12k (fly 2.5), ~55 m ahead
    case 11: { return vec4f(0.125, 0.0, 12.0, 1.0); }     // t = 44.5 (fly 4.5)
    case 12: { return vec4f(0.95833, 0.0, 12.0, 1.0); }   // t = 46.5 (fly 6.5)
    case 13: { return vec4f(0.79167, 0.0, 12.0, 1.0); }   // t = 48.5 (fly 8.5)
    default: { return vec4f(0.0); }
  }
}
// free distance of a random bubble at p (level l) from the hero films: may sit inside or outside a hero but never
// cross its film; the big scales also leave a clearing around the still's hero bubble
fn heroFree(p: vec3f, l: i32) -> f32 {
  var f = 1e5;
  for (var i = 0; i < NHF; i++) {               // staged pops (small, short-lived) are not cleared around
    let h = heroA(i);
    let R = (h.w + heroB(i).y) * 1.3;
    let d = length(p - h.xyz);
    if (R > 20.0) { f = min(f, abs(d - h.w) - 1.0); } else { f = min(f, d - R - 1.0); }
  }
  if (l >= 2) { f = min(f, length(p - heroA(0).xyz) - select(select(45.0, 95.0, l >= 3), 260.0, l >= 4)); }
  return f;
}
// ---------------------------------------------------------------- hero / staged-event life (one code path)
// Hero pairs run approach -> double bubble -> septum rupture -> union -> ringing, then pop and regrow; heroes with
// a period > 2 and no partner are staged pops (grow, wobble, pop at period - 2); the rest never pop.
// Random-cell pops (thousands, see cellLife) happen everywhere at once; these make sure some are big and near.
struct Ev { c: vec3f, r: f32, r2: f32, per: f32, popAt: f32, u: f32, seed: f32, phi: f32, age: f32 }
fn heroEv(i: i32, tm: f32) -> Ev {
  let p = heroA(i);
  let q = heroB(i);
  let ph = q.x;
  var e: Ev;
  e.r = p.w; e.r2 = q.y; e.per = q.z;
  e.c = p.xyz + vec3f(fsin(tm * 0.21 + ph * 5.0), 0.6 * fsin(tm * 0.17 + ph), fsin(tm * 0.19 + ph * 3.0 + 1.5707963)) * (0.04 * p.w * q.w);
  e.u = 100.0; e.popAt = 1e6;
  e.age = 0.55 + 0.1 * fsin(tm * 0.05 + ph * 4.0);
  if (e.per > 2.0) {
    let lt = tm + ph * e.per;
    e.u = lt - floor(lt / e.per) * e.per;
    e.popAt = e.per - select(2.0, 1.2, e.r2 > 0.0);
    if (e.r2 <= 0.0) { e.age = -1.0; }
  }
  e.seed = ph * 31.0 + 5.0;
  e.phi = select(ph * 9.0, 2.322, i == 1);
  return e;
}
fn heroBound(i: i32) -> vec4f { let p = heroA(i); let q = heroB(i); return vec4f(p.xyz, (p.w + q.y) * 1.3 + 0.04 * p.w * q.w + 0.05); }
fn heroHit(j: i32, ro: vec3f, rd: vec3f, tMin: f32) -> u32 {
  let hb = heroBound(j);
  let ob = ro - hb.xyz;
  let bh = dot(ob, rd);
  let dsc = bh * bh - (dot(ob, ob) - hb.w * hb.w);
  let e = tMin + bh;
  return select(0u, 1u << u32(j), dsc > 0.0 && (e < 0.0 || dsc > e * e));
}
fn evBub(e: Ev, tm: f32) -> Bub {
  var o: Bub;
  o.sc = vec3f(1.0); o.sep = -1.0; o.ring = -1.0; o.d = 0.0; o.r2 = 0.0;
  o.u = e.u; o.popDur = 0.5; o.popT = e.u - e.popAt;
  o.seed = e.seed; o.phi = e.phi;
  o.age = select(clamp(e.u / e.popAt, 0.0, 1.0), e.age, e.age >= 0.0);
  let grow = smoothstep(0.0, 1.2, e.u);
  o.r = e.r * grow; o.r0 = e.r;
  if (e.r2 > 0.0) {
    let pl = pairLife(e.u, e.per, e.r, e.r2);
    o.d = pl.d * grow; o.r = pl.ra * grow; o.r2 = pl.rb * grow; o.sep = pl.sep; o.ring = pl.ring; o.r0 = pl.ra;
  }
  let hs = fract(vec3f(0.13, 0.71, 0.37) * e.seed);
  if (o.r2 > 0.0) {
    o.hole = vec3f(0.0, (hs.x - 0.5) * 0.9, (hs.z - 0.5) * 0.9);
  } else {
    if (o.ring >= 0.0) {
      let q = 0.075 * exp(-o.ring / 0.9) * cos(o.ring * 7.0 / sqrt(o.r + 0.5));
      o.sc = vec3f(1.0 + q, inverseSqrt(1.0 + q), inverseSqrt(1.0 + q));
    } else {
      let w = 2.6 / sqrt(o.r + 0.25);
      let amp = 0.03 + 0.16 * exp(-o.u / 0.7);
      let q1 = amp * fsin(tm * w + hs.y * TAU);
      let q2 = amp * 0.7 * fsin(tm * w * 1.37 + hs.z * TAU);
      o.sc = vec3f(1.0 + q1, 1.0 / ((1.0 + q1) * (1.0 + q2)), 1.0 + q2);
    }
    o.hole = normalize(vec3f(hs.x - 0.5, 0.5, hs.z - 0.5));
  }
  o.c = e.c;
  o.rb = (e.r + e.r2) * 1.3 * grow + 0.05;
  let pp = o.popT / o.popDur;
  o.hcos = select(2.0, cos(PI * 1.02 * sqrt(clamp(pp, 0.0, 1.0))), pp > 0.0);
  if (pp >= 1.0) { o.r = 0.0; o.r2 = 0.0; }
  return o;
}

// ---------------------------------------------------------------- film shading
struct Shd { col: vec3f, tr: vec3f }

// rd ray, n world normal, nl bubble-local unit position (drainage uses nl.y), rpx radius in px,
// angPx sphere angle per pixel, rimd distance (sphere angle) to a retracting hole rim (large = none)
fn shadeFilm(rd: vec3f, n: vec3f, nl: vec3f, age: f32, seed: f32, rpx: f32, angPx: f32, rimd: f32, vis: f32, m0: f32) -> Shd {
  let cosI = clamp(abs(dot(n, rd)), 1e-3, 1.0);
  let nf = select(n, -n, dot(n, rd) > 0.0);
  let refl = reflect(rd, nf);
  let apx = angPx / max(cosI, 0.06);            // sphere angle per pixel (foreshortened)
  // thickness: gravity drainage profile of a domain-warped latitude -> iso-thickness bands dragged into eddies;
  // the top drains to a transparent black film as the bubble ages, the bottom stays thick (pastel)
  let tm = F.time;
  var yw = nl.y;
  var grad = 1.0;
  let sw = smoothstep(m0, m0 * 2.4, rpx) * smoothstep(0.22, 0.4, vis);    // marbling only where it can be seen
  var fine = 0.0;
  var blk = 0.0;
  if (sw > 0.0) {
    // rotation + bounded differential shear (an unbounded tm-proportional shear tightens the bands forever)
    let fl = rot2(tm * 0.06 + seed + 0.9 * fsin(tm * 0.07 + nl.y * 1.6 + seed));
    var p = vec3f(fl * nl.xz, nl.y).xzy * 2.0 + vec3f(seed * 0.37, 0.0, seed * 0.71);
    let t1 = tm * 0.05;
    // nested sinusoid warps -> eddies; every step has amplitude x frequency < 1, so the warp never folds
    // (folds were the sawtooth / torn band edges) and the field is smooth everywhere, no lattice
    p += 0.5 * vec3f(fsin(p.y * 1.3 + t1 + 1.7), fsin(p.z * 1.1 - t1 * 0.8), fsin(p.x * 1.2 + t1 * 0.6 + 0.4));
    p += 0.4 * vec3f(fsin(p.z * 1.9 - t1 * 1.1), fsin(p.x * 1.7 + t1 * 0.9 + 2.0), fsin(p.y * 2.1 + 0.9));
    let w1 = 0.5 * fsin(p.x * 0.9 + p.z * 0.6 + t1);
    // plumes of thinner film rising through the bands (phase moves with -t along y)
    let w2 = 0.5 * fsin(p.y * 2.4 + 0.8 * fsin(p.x * 1.4 + p.z) - tm * 0.15);
    let amp = mix(0.3, 0.8, smoothstep(-0.7, 0.8, nl.y));       // calm thick bottom, turbulent thin top
    yw += (w1 * 0.75 + w2 * 0.5) * amp * sw;
    fine = w2 * 1.6 * sw;
    grad += 8.0 * sw;   // the nested warps steepen the field: a tighter bound filters the bands that wrap the limb (were chevrons)
    // black-film patches in the drained cap of big bubbles
    blk = smoothstep(0.05, 0.3, w2 + 0.5 * w1) * smoothstep(0.25, 0.8, nl.y) * smoothstep(30.0, 70.0, rpx);
    let sf = smoothstep(40.0, 90.0, rpx);
    if (sf > 0.0) {
      fine += fsin(p.x * 4.3 + p.y * 3.1 + w2 * 2.0 + tm * 0.1) * fsin(p.z * 3.7 - p.y * 2.3 + 0.7) * 0.5 * sf;
      grad += 6.0 * sf;
    }
  }
  let hTop = mix(260.0, -60.0, pow(age, 0.7));
  let hBot = 1250.0;
  let f = clamp(0.5 - 0.5 * yw, 0.0, 1.0);
  var h = mix(hTop, hBot, pow(f, 1.25)) + fine * 110.0 * smoothstep(-0.2, 0.3, f) - blk * 420.0 * smoothstep(0.15, 0.6, age);
  var dh = 0.29 * 700.0 * grad * apx;            // thickness std over the pixel footprint
  // bubbles of a few pixels: one dominant interference tint each (bands unresolvable -> keep colour, not grey)
  let kr = smoothstep(4.0, 14.0, rpx);
  h = mix(330.0 + 520.0 * fract(seed * 0.6180339), h, kr);
  dh *= kr;
  let R = filmR(cosI, h, dh);
  // energy-conserving glint, never narrower than ~1.5 px
  let gw = max(0.022, 3.0 * apx);
  let a2 = max(2.0 - 2.0 * dot(refl, SUN_D), 0.0);
  let gk = 0.022 / gw;
  let glint = SUN_C * (55.0 * gk * sqrt(gk)) * exp(-a2 / (gw * gw));
  let sky = skyGrad(refl);
  let env = sky + glint;
  // art direction: strong gain at normal incidence (falls to ~1.3 at grazing so rims stay soap, not chrome),
  // saturation boost; transmission takes the complementary colour
  let lr = luma(R);
  let Rs = max(vec3f(lr * 0.6) + (R - vec3f(lr)) * 2.9, vec3f(0.0)) * mix(2.3, 6.0, cosI * cosI);
  var o: Shd;
  // Fresnel limb (both interfaces go mirror-like at grazing) + a crisp white specular of the sun on every wall
  let x = 1.0 - cosI; let x2 = x * x; let fr = x2 * x2 * x * 0.55;
  o.col = env * Rs + sky * fr + glint * 0.5;
  o.tr = clamp((vec3f(1.0) - Rs * 0.5) * (1.0 - fr), vec3f(0.0), vec3f(1.0));
  // bright retracting rim around an opening hole (pop / septum rupture)
  if (rimd < 1.0) {
    // a thin iridescent thread (>= ~1 px), not a hoop
    let rw = max(0.012, 0.8 * apx);
    let rim = exp(-(rimd * rimd) / (rw * rw)) * min(0.012 / rw, 1.0);
    let ic = spectrum(fract(seed * 0.13 + rimd * 9.0 + tm * 0.7));
    o.col += (ic * 2.2 + 0.5) * (rim * 3.0);
    o.tr *= 1.0 - 0.3 * min(rim, 1.0);
  }
  return o;
}

// ---------------------------------------------------------------- dimRender
fn dimRender(ro: vec3f, rd: vec3f, tMin: f32, tMax: f32, pix: vec2f) -> Out {
  // two accumulators: front walls and back walls (each filled small scale -> large scale, i.e. roughly near -> far)
  var CF = vec3f(0.0); var TF = vec3f(1.0);
  var CB = vec3f(0.0); var TB = vec3f(1.0);
  var firstT = FAR;
  let tCap = min(tMax, 8000.0);
  let tm = F.time;
  // heroes: test all bounding spheres once in a tight unrolled loop; the main loop then visits only the hits
  // (written out: a loop over the switch tables does not get unrolled at 14 entries and costs ~8 ms)
  var hmask = heroHit(0, ro, rd, tMin) | heroHit(1, ro, rd, tMin) | heroHit(2, ro, rd, tMin) | heroHit(3, ro, rd, tMin);
  hmask |= heroHit(4, ro, rd, tMin) | heroHit(5, ro, rd, tMin) | heroHit(6, ro, rd, tMin) | heroHit(7, ro, rd, tMin);
  hmask |= heroHit(8, ro, rd, tMin) | heroHit(9, ro, rd, tMin) | heroHit(10, ro, rd, tMin) | heroHit(11, ro, rd, tMin);
  hmask |= heroHit(12, ro, rd, tMin) | heroHit(13, ro, rd, tMin);

  // Inside a portal zone the corridor clears every bubble centre within ~28 m of the path (corridorFree), so the
  // near part of the ray cannot meet a small/mid bubble: find where the ray leaves that tube (per level, shrunk
  // by the level's largest bubble extent) and start the walk there. Big win for the entry / exit views.
  let p0w = ro + rd * tMin;
  let ozz = F.portal[1].z;
  var zc = 1e9;
  if (abs(p0w.z) < 75.0) { zc = 0.0; } else if (abs(p0w.z - ozz) < 75.0) { zc = ozz; }
  var tubeQ = vec2f(0.0); var tubeB = 0.0; var tubeA = 0.0;
  if (zc < 1e8) {
    let cxy = pathXY(zc + select(37.0, -37.0, zc > 1.0));   // the path wanders < 2 m inside a zone (margin below)
    tubeQ = p0w.xy - cxy;
    tubeA = max(dot(rd.xy, rd.xy), 1e-8);
    tubeB = dot(tubeQ, rd.xy);
  }
  let rdz = select(rd.z, 1e-6, abs(rd.z) < 1e-6);

  for (var l = 0; l < 6; l++) {
    let isH = l == 5;                         // level 5 = heroes + staged events (world frame, no DDA)
    let a = select(lvA(l), vec4f(1e4, 1.0, 1.0, 6000.0), isH);
    let b = select(lvB(l), vec4f(0.0), isH);
    let tEnd = min(tCap, a.w);
    if (tEnd <= tMin) { continue; }
    let cs = a.x;
    let cr = lvR(l); let ca = cr.x; let sa = cr.y;
    let lofs = lvOfs(b, tm);
    let rdl = toLv(rd, ca, sa);
    let rol = toLv(ro, ca, sa) + lofs;
    var tS = tMin;
    if (zc < 1e8 && l < 3) {
      // cleared radius / zone half length, shrunk by the level's largest bubble extent + path wander
      let Rt = select(select(6.5, 20.0, l == 1), 25.0, l == 0);
      let H = select(select(62.0, 70.0, l == 1), 74.0, l == 0);
      let qc = dot(tubeQ, tubeQ) - Rt * Rt;
      let tz = (select(zc - H, zc + H, rd.z > 0.0) - p0w.z) / rdz;
      if (qc < 0.0 && abs(p0w.z - zc) < H) {    // start point inside this level's cleared tube
        let tc = (-tubeB + sqrt(tubeB * tubeB - tubeA * qc)) / tubeA;
        tS = tMin + max(min(tc, tz), 0.0);
      }
    }
    if (tS >= tEnd) { continue; }
    let p0 = rol + rdl * tS;
    var cell = floor(p0 / cs);
    let sgn = select(vec3f(-1.0), vec3f(1.0), rdl > vec3f(0.0));
    let ard = max(abs(rdl), vec3f(1e-6));
    let tDel = cs / ard;
    var tNx = tS + ((cell + max(sgn, vec3f(0.0))) * cs - p0) * sgn / ard;
    let fadeA = 0.6 * a.w;
    for (var i = 0; i < 64; i++) {
      var bnd = vec4f(0.0);
      var hi = 0;
      if (isH) {
        if (hmask == 0u) { break; }
        hi = i32(firstTrailingBit(hmask));
        hmask &= hmask - 1u;
        bnd = heroBound(hi);
      } else {
        bnd = cellBound(l, cell, a, b, tm);
      }
      var hitB = false;
      if (bnd.w > 0.0) {
        let ob = rol - bnd.xyz;
        let hb = dot(ob, rdl);
        let cb = dot(ob, ob) - bnd.w * bnd.w;
        let dsc = hb * hb - cb;
        let e = tS + hb;
        hitB = dsc > 0.0 && (e < 0.0 || dsc > e * e);
      }
      if (hitB) {
        var bb: Bub;
        var kc = 1.0;                         // corridor shrink
        if (isH) {
          bb = evBub(heroEv(hi, tm), tm);
        } else {
          bb = cellFull(l, cell, a, b, tm);
          let cw = fromLv(bb.c - lofs, ca, sa);
          let k = clamp(min(corridorFree(cw, l), heroFree(cw, l)) / max(bb.rb, 1e-3), 0.0, 1.0);
          kc = smoothstep(0.5, 1.0, k);
        }
        if (kc > 0.0 && bb.r > 0.0) {
          // bubble frame: origin at the centroid, rotated by phi about y (pair axis = local x)
          let cph = cos(bb.phi); let sph = sin(bb.phi);
          let oq = toLv(rol - bb.c, cph, sph);
          let rq = toLv(rdl, cph, sph);
          let r1 = bb.r * kc; let r2 = bb.r2 * kc; let dd = bb.d * kc;
          let m1 = r1 * r1 * r1; let m2 = r2 * r2 * r2;
          let wA = m2 / max(m1 + m2, 1e-9);
          let cA = vec3f(-dd * wA, 0.0, 0.0);
          let cB = vec3f(dd * (1.0 - wA), 0.0, 0.0);
          // A: ellipsoid
          let qa = (oq - cA) / bb.sc; let ra = rq / bb.sc;
          let A2 = dot(ra, ra); let B1 = dot(qa, ra); let C1 = dot(qa, qa) - r1 * r1;
          let dA = B1 * B1 - A2 * C1;
          var tA = vec2f(-1.0);
          if (dA > 0.0) { let s = sqrt(dA); tA = vec2f(-B1 - s, -B1 + s) / A2; }
          // B: sphere
          var tB = vec2f(-1.0);
          var tS = -1.0;
          var rho = 0.0;
          if (r2 > 0.0) {
            let qb = oq - cB;
            let bq = dot(qb, rq); let cq = dot(qb, qb) - r2 * r2;
            let dq = bq * bq - cq;
            if (dq > 0.0) { let s = sqrt(dq); tB = vec2f(-bq - s, -bq + s); }
            // septum disc on the radical plane
            if (bb.sep >= 0.0 && dd > 1e-4 && abs(rq.x) > 1e-6) {
              let a0 = (dd * dd + r1 * r1 - r2 * r2) / (2.0 * dd);
              rho = sqrt(max(r1 * r1 - a0 * a0, 0.0));
              tS = (cA.x + a0 - oq.x) / rq.x;
            }
          }
          // order: enter A, enter B, septum, exit A, exit B
          for (var c = 0; c < 5; c++) {
            var t = tA.x; var sid = 0;
            if (c == 1) { t = tB.x; sid = 1; }
            else if (c == 2) { t = tS; sid = 2; }
            else if (c == 3) { t = tA.y; }
            else if (c == 4) { t = tB.y; sid = 1; }
            if (t <= tMin || t >= tEnd) { continue; }
            let pq = oq + rq * t;
            var nq: vec3f; var nl: vec3f;
            var rimd = 9.0;
            var rr = r1;
            if (sid == 0) {
              if (r2 > 0.0 && dot(pq - cB, pq - cB) < r2 * r2) { continue; }   // inside the partner: no film
              let pa = pq - cA;
              nl = normalize(pa / bb.sc);
              nq = normalize(pa / (bb.sc * bb.sc));
              if (bb.hcos < 1.5) {
                let ch = dot(nl, bb.hole);
                if (ch >= bb.hcos) { continue; }
                rimd = acos(clamp(ch, -1.0, 1.0)) - acos(clamp(bb.hcos, -1.0, 1.0));
              }
            } else if (sid == 1) {
              let pa = (pq - cA) / bb.sc;
              if (dot(pa, pa) < r1 * r1) { continue; }
              nq = normalize(pq - cB); nl = nq; rr = r2;
            } else {
              let yz = pq.yz / max(rho, 1e-4);
              if (dot(yz, yz) >= 1.0) { continue; }
              if (bb.sep > 0.0) {
                let hd = length(yz - bb.hole.yz) - bb.sep * 2.2;
                if (hd < 0.0) { continue; }
                rimd = hd * rho / r1;
              }
              nq = vec3f(1.0, 0.0, 0.0);
              nl = normalize(vec3f(0.3, yz.x, yz.y));
            }
            let n = fromLv(fromLv(nq, cph, sph), ca, sa);
            let fp = t * F.pxAngle;
            let rpx = rr / fp;
            let cov = smoothstep(0.35, 1.4, rpx) * (1.0 - smoothstep(fadeA, a.w, t));
            if (cov <= 0.0) { continue; }
            let vis = exp(-HAZE * (t - tMin));
            // back walls (seen through the front film) get marbling only on big bubbles
            let s = shadeFilm(rd, n, nl, bb.age, bb.seed + f32(sid) * 13.0, rpx, fp / rr, rimd, vis, select(5.0, 30.0, c >= 2));
            let w = cov * pow(vis, 0.6);            // colour and rim outlast the haze a little
            if (c == 3 && r1 > 25.0) {
              let chord = t - max(tA.x, tMin);
              let milk = (1.0 - exp(-chord * 0.0022)) * (skyGrad(vec3f(rd.x, 0.35, rd.z)) * 0.55 + vec3f(0.06, 0.04, 0.08));
              CB += TB * milk * w;
            }
            if (c < 2) {
              CF += TF * s.col * w; TF *= mix(vec3f(1.0), s.tr, w);
              if (rpx > 2.0 && cov > 0.5) { firstT = min(firstT, t); }
            } else {
              CB += TB * s.col * w; TB *= mix(vec3f(1.0), s.tr, w);
            }
          }
        }
      }
      if (!isH) {
        let tx = min(tNx.x, min(tNx.y, tNx.z));
        if (tx >= tEnd) { break; }
        let m = step(tNx, min(tNx.yzx, tNx.zxy));
        cell += m * sgn;
        tNx += m * tDel;
      }
    }
  }

  let C = CF + TF * CB;
  let Tall = TF * TB;
  var o: Out;
  let hz = hazeCol(rd) + glowBanks(ro, rd, tCap) + farGiants(ro, rd, tCap);
  if (tMax < FAR) {
    let Tf = exp(-HAZE * max(tMax - tMin, 0.0));
    o.col = C + Tall * hz * (1.0 - Tf);
    o.trans = Tf * clamp(luma(Tall), 0.0, 1.0);
    o.dist = tMax;
  } else {
    o.col = C + Tall * hz;
    o.trans = clamp(luma(Tall), 0.0, 1.0);      // lets portal halos shine through the films
    o.dist = firstT;
  }
  return o;
}

// ---------------------------------------------------------------- particles
// ids: [0, ND1) droplets of level-1 pops, [ND1, ND1+ND2) level-2 pops, then champagne streams, then light motes
const ND1: u32 = 2048u;   // 8x8x8 cells x 4
const ND2: u32 = 2592u;   // 6x6x6 cells x 12
const ND3: u32 = 560u;    // heroes x 40 (staged pops / hero-pair pops)
const NST: u32 = 2400u;   // 32 streams x 75

// one pop droplet: bubble bb (world centre cw, level rotation ca/sa), droplet k of per
fn droplet(bb: Bub, cw: vec3f, ca: f32, sa: f32, k: u32, per: u32) -> Particle {
  var p: Particle;
  p.size = 0.0; p.alpha = 0.0; p.vel = vec3f(0.0); p.soft = 0.0; p.col = vec3f(0.0); p.pos = F.cam;
  if (bb.r0 <= 0.0 || bb.popT < 0.0 || bb.popT > bb.popDur + 1.0) { return p; }
  let hd = hash33(vec3f(f32(k % per), bb.seed, 3.7));
  let dl = normalize(hd * 2.0 - 1.0 + 1e-4);                  // bubble-frame direction
  let ang = acos(clamp(dot(dl, bb.hole), -1.0, 1.0)) / (PI * 1.02);
  let tau = bb.popT - bb.popDur * ang * ang;                   // time since the rim passed this spot
  if (tau < 0.0 || tau > 0.45) { return p; }
  let cph = cos(bb.phi); let sph = sin(bb.phi);
  let dW = fromLv(fromLv(dl, cph, sph), ca, sa);
  let hW = fromLv(fromLv(bb.hole, cph, sph), ca, sa);
  let away = normalize(dW - hW * dot(dW, hW) + 1e-4);
  let v = (dW * 0.2 + away * 1.6) * (1.2 + 1.5 * hd.x) * sqrt(bb.r0);   // flung along the film's tangent
  p.pos = cw + dW * bb.r0 + v * tau + vec3f(0.0, -1.6, 0.0) * tau * tau;
  let f = 1.0 - tau / 0.45;
  p.size = 0.012 * sqrt(bb.r0) * (0.6 + 0.8 * hd.y);
  p.col = mix(vec3f(2.0, 1.9, 1.8), spectrum(hd.z) * 2.5 + 0.4, 0.6) * (f * f * 6.0);
  p.vel = v * 0.015;
  p.soft = 0.2;
  return p;
}

fn dimParticle(id: u32) -> Particle {
  var p = dimParticle0(id);
  let d = length(p.pos - F.cam);
  let L = length(p.vel);
  p.vel *= min(1.0, 10.0 * d * F.pxAngle / max(L, 1e-6));
  p.size *= smoothstep(1.2, 2.5, d);
  return p;
}
fn dimParticle0(id: u32) -> Particle {
  var p: Particle;
  p.size = 0.0; p.alpha = 0.0; p.vel = vec3f(0.0); p.soft = 0.0; p.col = vec3f(0.0); p.pos = F.cam;
  let tm = F.time;
  if (id < ND1 + ND2) {
    // ---- pop droplets: same cells / clock as the shader; released where the retracting rim passes
    let l = select(2, 1, id < ND1);
    let k = select(id - ND1, id, id < ND1);
    let per = select(12u, 4u, l == 1);
    let side = select(6u, 8u, l == 1);
    let ci = k / per;
    let a = lvA(l); let b = lvB(l);
    let cr = lvR(l); let ca = cr.x; let sa = cr.y;
    let lofs = lvOfs(b, tm);
    let cc = floor((toLv(F.cam, ca, sa) + lofs) / a.x) - f32(side / 2u - 1u);
    let cell = cc + vec3f(f32(ci % side), f32((ci / side) % side), f32(ci / (side * side)));
    let bb = cellFull(l, cell, a, b, tm);
    let cw = fromLv(bb.c - lofs, ca, sa);
    if (corridorFree(cw, l) < bb.r0 * 1.3) { return p; }
    return droplet(bb, cw, ca, sa, k, per);
  }
  if (id < ND1 + ND2 + ND3) {
    // ---- droplets of the staged events (world frame)
    let k = id - ND1 - ND2;
    let e = heroEv(i32(k / 40u), tm);
    if (e.popAt > 1e5) { return p; }
    return droplet(evBub(e, tm), e.c, 1.0, 0.0, k, 40u);
  }
  if (id < ND1 + ND2 + ND3 + NST) {
    // ---- champagne streams of micro bubbles: wiggling chains rising from nowhere into nowhere
    let k = id - ND1 - ND2 - ND3;
    let s = f32(k / 75u);
    let j = f32(k % 75u);
    let hs = hash33(vec3f(s, 41.0, 9.0));
    let box = 90.0;
    let H = 46.0;
    let sp = 1.6 + 1.4 * hs.y;                                  // rise speed (m/s)
    let ph = fract(j / 75.0 + tm * sp / H + hs.z);
    let y = (ph - 0.5) * H;
    let base = hs * box + vec3f(0.0, 0.25 * tm, 0.0);
    let wig = vec3f(sin(y * 0.9 + s * 3.1 + tm * 0.7), 0.0, cos(y * 0.7 + s * 1.7 - tm * 0.5)) * (0.25 + 0.2 * hs.x);
    var c = wrapNear(base, box);
    var dc = length(c.xz - F.cam.xz);
    var fade = 1.0 - smoothstep(box * 0.3, box * 0.47, dc);
    if (s < 0.5) {                                              // stream 0 is pinned beside the still's heroes
      c = vec3f(-62.0, 8.0, 145.0);
      fade = 1.0 - smoothstep(60.0, 140.0, length(c - F.cam));
    }
    fade *= sin(PI * ph);
    p.pos = c + vec3f(0.0, y, 0.0) + wig;
    let hj = hash11(j + s * 75.0);
    p.size = 0.03 + 0.045 * hj * hj;
    p.col = (vec3f(0.9, 0.95, 1.0) + spectrum(hj + ph * 0.5) * 0.35) * (1.1 * fade);
    p.vel = vec3f(0.0, sp * 0.03, 0.0);
    p.soft = 0.8;
    p.alpha = 0.0;
    return p;
  }
  // ---- light motes: slow warm drifting sparkles
  let h = hash33(vec3f(f32(id), 1.0, 7.0));
  let box = 60.0;
  let drift = vec3f(sin(tm * 0.1 + h.x * 6.0) * 2.0, tm * (0.15 + h.y * 0.35), cos(tm * 0.13 + h.z * 6.0) * 2.0);
  p.pos = wrapNear(h * box + drift, box);
  let fade = 1.0 - smoothstep(box * 0.3, box * 0.47, length(p.pos - F.cam));
  let tw = 0.55 + 0.45 * sin(tm * 1.7 + h.x * 40.0);
  p.size = 0.02 + 0.02 * h.z;
  p.col = vec3f(1.3, 1.1, 0.8) * (fade * tw * 0.8);
  return p;
}
