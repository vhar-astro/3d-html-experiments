// ===== houses.wgsl — "Endless Houses" (ring 3) =====
// One identical gabled house repeated on an exact lot lattice to the horizon, at a surreal blue hour.
// Near field: 2D DDA over lots, exact ray / convex-polyhedron intersection (body + gable, two roof slabs,
// chimney, lollipop tree, back hedge), interior-mapped windows, moon shadow DDA, window/porch spill.
// Far field: an analytic, anisotropically box-filtered "shadow impostor" of the lattice (per-axis swept
// gable profile coverage) cross-faded by ray footprint, then exponential mist + haze into the dusk sky.

// ---------------- layout ----------------
const GY: f32 = -42.0;          // ground plane (world y)
const CXS: f32 = 26.0;          // lot width along x (columns mirror -> period 52, houses face the street)
const CZS: f32 = 20.0;          // lot depth along z
const XO: f32 = 26.0;           // lattice x offset: street centre at world x = 0
const PX: f32 = 52.0;
// house in lot-local coords (x towards the street, y up from the ground, z along the street)
const HX0: f32 = -6.5;
const HX1: f32 = 2.5;
const HXC: f32 = -2.0;          // ridge line
const HHW: f32 = 4.5;           // half width of the body
const HZ: f32 = 6.5;            // half length of the body
const HWALL: f32 = 6.3;         // eave height
const RISE: f32 = 5.0;
const YR: f32 = 11.3;           // ridge height
const RS: f32 = 1.1111111;      // roof slope RISE / HHW
const RTH: f32 = 0.32;          // roof shell vertical thickness
const ROX: f32 = 5.1;           // roof half span incl. overhang
const ROZ: f32 = 6.95;          // roof half length incl. overhang
const SLABTOP: f32 = 12.6;      // everything lives in y in [0, SLABTOP] (local)
const TRX: f32 = 5.3;           // tree position (front lawn, in the side gap)
const TRZ: f32 = 7.6;
const TRR: f32 = 2.0;           // crown radius
const TRY: f32 = 4.05;          // crown centre height
const CHX0: f32 = -4.2;         // chimney (on the back slope, near the back gable), relative to the ridge + 2
const CHX1: f32 = -3.3;
const CHZ0: f32 = -4.5;
const CHZ1: f32 = -3.6;
const CHY1: f32 = 12.35;

// ---------------- look ----------------
const ML: vec3f = vec3f(-0.3993, 0.1908, 0.8968);   // moon light direction (az -24 deg, el 11 deg)
const MV: vec3f = vec3f(-0.4043, 0.1097, 0.9080);    // visible moon disc (same azimuth, lower: its limb sinks into the haze)
const MOON_R: f32 = 0.130;                           // visible angular radius (rad) - impossibly large (~15 deg across)
const LIGHT_R: f32 = 0.05;                           // angular radius used for the soft shadows
const MOONC: vec3f = vec3f(0.20, 0.235, 0.33);        // moon key irradiance
const WARM: vec3f = vec3f(1.0, 0.64, 0.33);          // window lamp colour
const WIN_I: f32 = 6.0;                              // interior lamp radiance scale
const PORCH: vec3f = vec3f(1.0, 0.70, 0.40);
// street lamps: one identical globe lamp per lot at the kerb, receding forever down every street
const LPX: f32 = 9.3;            // globe (hangs from the arm, over the kerb)
const LPZ: f32 = 3.5;
const LPY: f32 = 4.75;
const LPOST: f32 = 8.15;         // post on the pavement
const LGR: f32 = 0.22;
const LAMP: vec3f = vec3f(1.0, 0.80, 0.56);
const LAMP_I: f32 = 32.0;
const LAMP_E: f32 = 9.0;
// fog: ground mist (amber, low) + haze (blue, high)
const MIST_A: f32 = 0.030;
const MIST_H: f32 = 1.7;
const HAZE_A: f32 = 0.0006;
const HAZE_H: f32 = 80.0;
const MIST_C: vec3f = vec3f(0.44, 0.32, 0.27);

fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
// box filtered band |x| < h, filter width w (energy conserving for thin lines)
fn fband(x: f32, h: f32, w: f32) -> f32 {
  let ww = max(w, 1e-4);
  return max(0.0, min(x + 0.5 * ww, h) - max(x - 0.5 * ww, -h)) / ww;
}
// box filtered step at e
fn fstep(e: f32, x: f32, w: f32) -> f32 { return sat((x - e) / max(w, 1e-4) + 0.5); }

// ---------------- sky ----------------
fn skyGrad(rd: vec3f) -> vec3f {
  let h = max(rd.y, 0.0);
  let az = dot(normalize(rd.xz + vec2f(0.0, 1e-4)), normalize(MV.xz));   // 1 toward the moon side
  let zen = vec3f(0.022, 0.045, 0.130);
  let mid = vec3f(0.085, 0.140, 0.300);
  let rose = vec3f(0.52, 0.36, 0.48);
  let peach = mix(vec3f(0.80, 0.52, 0.46), vec3f(1.15, 0.66, 0.42), 0.5 + 0.5 * az);
  var c = mix(mid, zen, smoothstep(0.05, 0.95, sqrt(h)));
  c = mix(rose, c, smoothstep(0.015, 0.30, h));
  c = mix(peach, c, smoothstep(0.0, 0.10, h));
  return c;
}
fn aureole(rd: vec3f) -> vec3f {
  let md = max(dot(rd, MV), 0.0);
  return vec3f(0.55, 0.62, 0.85) * (0.10 * pow(md, 6.0) + 0.30 * pow(md, 40.0) + 0.6 * pow(md, 400.0));
}
fn skyBase(rd: vec3f) -> vec3f { return skyGrad(rd) + aureole(rd); }
// cheap sky for reflections (no stars / clouds)
fn skyRefl(rd: vec3f) -> vec3f { return skyBase(vec3f(rd.x, max(rd.y, 0.0), rd.z)); }

fn stars(rd: vec3f) -> vec3f {
  let k = 70.0;
  let q = rd * k;
  let c = floor(q);
  let h = hash33(c);
  let sp = c + 0.2 + 0.6 * h;                       // star stays inside its cell
  let sd = normalize(sp);
  let d = length(rd - sd);                           // angular distance (rad)
  let r = max(1.6 * F.pxAngle, 0.0009);
  let present = step(0.78, h.z);
  let mag = pow(fract(h.z * 17.3 + h.x), 6.0);
  let tw = 0.75 + 0.25 * sin(F.time * (1.5 + 3.0 * h.y) + h.x * 40.0);
  let g = exp(-d * d / (r * r)) * (0.0009 / r) * (0.0009 / r);
  let tint = mix(vec3f(0.8, 0.88, 1.0), vec3f(1.0, 0.85, 0.7), h.y);
  return tint * (present * (0.25 + 5.0 * mag) * tw * g) * smoothstep(0.12, 0.55, rd.y);
}

fn moonDisc(rd: vec3f) -> vec3f {
  let md = dot(rd, MV);
  let ang = acos(clamp(md, -1.0, 1.0));
  let w = max(F.pxAngle * 1.2, 1e-4);
  // soft corona just outside the limb
  let corona = vec3f(0.55, 0.60, 0.75) * (0.22 * exp(-max(ang - MOON_R, 0.0) / 0.015) + 0.05 * exp(-max(ang - MOON_R, 0.0) / 0.08));
  let disc = sat((MOON_R - ang) / w + 0.5);
  if (disc <= 0.0) { return corona; }
  let up0 = normalize(vec3f(0.0, 1.0, 0.0) - MV * MV.y);
  let rt = cross(up0, MV);
  let q = vec2f(dot(rd, rt), dot(rd, up0)) / MOON_R;
  let r2 = min(dot(q, q), 1.0);
  let mu = sqrt(1.0 - r2);
  let limb = 0.50 + 0.50 * pow(mu, 0.6);
  // maria: large soft domain-warped blotches + finer mottling, terminator-free full moon
  let wq = q * 1.6 + 0.35 * vec2f(noise2(q * 2.0 + 7.0), noise2(q * 2.0 - 3.0));
  let mar = smoothstep(0.50, 0.66, fbm2(wq + vec2f(1.3, 4.7), 4));
  let mott = fbm2(q * 7.0 + 11.0, 3);
  let crater = smoothstep(0.80, 0.92, noise2(q * 4.0 + vec2f(2.0, 9.0)));
  var alb = 1.0 - 0.45 * mar - 0.14 * (mott - 0.5) + 0.12 * crater;
  let base = mix(vec3f(0.92, 0.94, 1.0), vec3f(1.0, 0.95, 0.86), 0.6) * (alb * limb);
  return mix(corona, base * 1.7, disc);
}

// drifting stratus bands, lit by the moon (silver edges) and from below by the town glow
fn clouds(rd: vec3f, bg: vec3f) -> vec3f {
  if (rd.y < 0.015) { return bg; }
  let inv = 1.0 / (rd.y + 0.05);
  let uv = rd.xz * inv;
  let t = F.time;
  let wd = normalize(vec2f(0.85, 0.35));
  let pq = vec2f(dot(uv, wd), dot(uv, vec2f(-wd.y, wd.x)));
  // elongated along the wind, slow drift
  let p = vec2f(pq.x * 0.45 - t * 0.012, pq.y * 1.25);
  let fpw = F.pxAngle * inv * inv * 2.0;
  let oct = select(5, 3, fpw > 0.04);
  let warp = vec2f(noise2(p * 0.5 + 3.1), noise2(p * 0.5 - 1.7)) - 0.5;
  let n = fbm2(p + warp * 0.8, oct);
  let bands = 0.5 + 0.5 * sin(pq.y * 0.9 + 2.0 * warp.x + 0.6);
  var dens = smoothstep(0.46, 0.74, n * 0.8 + bands * 0.28);
  dens *= smoothstep(0.03, 0.24, rd.y) * (1.0 - smoothstep(0.6, 0.95, rd.y));
  // thin streaks low in the sky (they cross the lower half of the moon)
  let az2 = atan2(rd.x, rd.z);
  let sq = vec2f(az2 * 7.0 - t * 0.004, rd.y * 70.0);
  let sn = fbm2(vec2f(sq.x, sq.y + 0.8 * noise2(sq * vec2f(0.6, 0.3))), select(4, 2, fpw > 0.04));
  let streak = smoothstep(0.52, 0.72, sn) * smoothstep(0.035, 0.07, rd.y) * (1.0 - smoothstep(0.14, 0.2, rd.y));
  dens = max(dens, streak * 0.75);
  let md = max(dot(rd, MV), 0.0);
  // low clouds take on the glow of the horizon band instead of reading as dark smudges against it
  let under = mix(bg * 0.92, vec3f(0.16, 0.17, 0.25) + vec3f(0.16, 0.11, 0.09) * (1.0 - smoothstep(0.0, 0.35, rd.y)), smoothstep(0.06, 0.3, rd.y));
  let lit = under + MOONC * (3.5 * pow(md, 30.0) * (1.0 - 0.6 * dens) + 0.4 * pow(md, 5.0));
  return mix(bg, lit, dens * 0.8);
}

fn skyFull(rd: vec3f) -> vec3f {
  var c = skyBase(rd) + stars(rd);
  c += moonDisc(rd);
  c = clouds(rd, c);
  return c;
}

// ---------------- fog ----------------
// optical depths (mist, haze) of ray ro + rd t, t in [t0, t1]
fn fogOD(ro: vec3f, rd: vec3f, t0: f32, t1: f32) -> vec2f {
  let y0 = ro.y - GY;
  let ta = min(t1, 1e7);
  let dt = max(ta - t0, 0.0);
  let bm = rd.y / MIST_H;
  let bh = rd.y / HAZE_H;
  var om: f32; var oh: f32;
  let km = MIST_A * exp(-max(y0 + rd.y * t0, -5.0) / MIST_H);
  let kh = HAZE_A * exp(-max(y0 + rd.y * t0, -5.0) / HAZE_H);
  if (abs(bm * dt) < 1e-3) { om = km * dt; } else { om = km * (1.0 - exp(min(-bm * dt, 60.0))) / bm; }
  if (abs(bh * dt) < 1e-3) { oh = kh * dt; } else { oh = kh * (1.0 - exp(min(-bh * dt, 60.0))) / bh; }
  return vec2f(om, oh);
}
fn hazeCol(rd: vec3f) -> vec3f {
  let hor = skyGrad(vec3f(rd.x, 0.0, rd.z));
  let c = select(mix(hor, vec3f(0.13, 0.12, 0.17), smoothstep(0.0, 0.3, -rd.y)), skyGrad(rd), rd.y >= 0.0);
  return c + aureole(rd);
}
struct Fog { T: f32, ins: vec3f }
// mm = (mist density scale, mist glow) from mistMod over the near part of the segment
fn fogSeg(ro: vec3f, rd: vec3f, t0: f32, t1: f32, mm: vec2f) -> Fog {
  var od = fogOD(ro, rd, t0, t1);
  od.x *= mm.x;
  // distant horizon veil: extra extinction only for long, grazing paths, so ground and sky meet without a line
  let L = max(min(t1, 3000.0) - max(t0, 150.0), 0.0);
  let gz = exp(-abs(rd.y) * 45.0);
  let oz = 0.0030 * L * gz;
  let tot = od.x + od.y + oz;
  let T = exp(-tot);
  let hc = hazeCol(rd);
  let hor = skyGrad(vec3f(rd.x, 0.0, rd.z));
  let mc = mix(MIST_C * (1.0 + mm.y), hor * 0.97 + WARM * 0.035, 1.0 - exp(-0.6 * od.x));
  // the veil glows: horizon colour warmed by the merged light of a million windows
  let zc = hor + aureole(rd) + WARM * (0.10 * gz);
  let c0 = (mc * od.x + hc * od.y + zc * oz) / max(tot, 1e-6);
  // grazing rays accumulate the longest paths: converge to the horizon colour so there is never a horizon line
  let c = mix(c0, zc, exp(-abs(rd.y) * 35.0));
  return Fog(T, c * (1.0 - T));
}

// flowing ground mist: a few jittered samples where the ray is low and near -> (density scale, warm glow)
fn mistMod(ro: vec3f, rd: vec3f, t0: f32, t1: f32, j: f32) -> vec2f {
  let yl = ro.y - GY;
  let YM = 7.0;
  var a = t0; var b = min(t1, t0 + 260.0);
  if (rd.y < -1e-5) { a = max(a, (yl - YM) / -rd.y); b = min(b, yl / -rd.y); }
  else if (rd.y > 1e-5) { b = min(b, (YM - yl) / rd.y); }
  else if (yl > YM) { b = -1.0; }
  if (b <= a) { return vec2f(1.0, 0.0); }
  var ws = 0.0; var ds = 0.0; var gs = 0.0;
  let tt = F.time;
  for (var k = 0; k < 5; k++) {
    let t = a + (b - a) * (f32(k) + j) / 5.0;
    let p = ro + rd * t;
    let w = exp(-max(p.y - GY, 0.0) / MIST_H) + 1e-3;
    let q = p.xz * 0.035 + vec2f(tt * 0.045, tt * 0.018);
    let n = noise2(q + 0.6 * vec2f(noise2(q * 0.7 + 3.0), noise2(q * 0.7 - 5.0))) * 0.65 + noise2(p.xz * 0.11 - vec2f(tt * 0.09, -tt * 0.05)) * 0.35;
    let d = 0.15 + 1.9 * smoothstep(0.30, 0.78, n);
    // warm pools around porch lamps and lit facades
    let c = cellOf(p);
    let lp = toLocal(p, c);
    let pd = lp - vec3f(HX1 + 0.6, 2.4, 0.0);
    let lw = litFrac(p.xz);
    let ld = lp - vec3f(LPX, LPY, LPZ + 20.0 * round((lp.z - LPZ) / 20.0));
    let g = 2.2 * exp(-dot(pd, pd) * 0.06) + 3.0 * exp(-dot(ld, ld) * 0.07) + (0.35 + 0.6 * lw.x * lw.y) * exp(-max(abs(lp.x - HXC) - HHW, 0.0) * 0.45) * (1.0 - smoothstep(HZ - 1.0, HZ + 3.0, abs(lp.z)));
    ws += w; ds += w * d; gs += w * d * g;
  }
  return vec2f(ds / ws, gs / max(ds, 1e-4));
}

// ---------------- lattice ----------------
struct Cell { ix: f32, iz: f32, s: f32 }     // s = +1 / -1 mirror of local x
fn cellOf(p: vec3f) -> Cell {
  let ix = floor((p.x + XO) / CXS);
  let iz = floor(p.z / CZS);
  let s = select(-1.0, 1.0, (ix - 2.0 * floor(ix * 0.5)) < 0.5);
  return Cell(ix, iz, s);
}
fn toLocal(p: vec3f, c: Cell) -> vec3f {
  return vec3f(c.s * (p.x + XO - c.ix * CXS - 13.0), p.y - GY, p.z - c.iz * CZS - 10.0);
}

// ---------------- the light wave ----------------
// x = fraction of windows lit, y = lamp brightness; a bright ring travels outward across the whole suburb
fn litFrac(p: vec2f) -> vec2f {
  let t = F.time;
  let r = length(p - vec2f(-2600.0, 4200.0));
  let c = pow(0.5 + 0.5 * cos(TAU * (r / 700.0 - t * 0.055)), 5.0);
  let w2 = 0.5 + 0.5 * sin(dot(p, vec2f(0.8, -0.6)) * (TAU / 1500.0) - t * 0.15);
  return vec2f(0.42 + 0.20 * w2 + 0.38 * c, 0.62 + 1.8 * c);
}

// ---------------- intersection ----------------
struct Hit { t: f32, n: vec3f, mat: i32 }
// ray vs convex polyhedron given by half-spaces n.p <= d; updates hit if nearer
fn hitAABB(ro: vec3f, rd: vec3f, inv: vec3f, bmin: vec3f, bmax: vec3f) -> vec2f {
  let a = (bmin - ro) * inv;
  let b = (bmax - ro) * inv;
  let lo = min(a, b);
  let hi = max(a, b);
  return vec2f(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}
fn boxN(ro: vec3f, rd: vec3f, inv: vec3f, bmin: vec3f, bmax: vec3f, t: f32) -> vec3f {
  let a = (bmin - ro) * inv;
  let b = (bmax - ro) * inv;
  let lo = min(a, b);
  if (lo.x >= lo.y && lo.x >= lo.z) { return vec3f(-sign(rd.x), 0.0, 0.0); }
  if (lo.y >= lo.z) { return vec3f(0.0, -sign(rd.y), 0.0); }
  return vec3f(0.0, 0.0, -sign(rd.z));
}
// slab of the roof plane pair: returns (tNear, tFar) of {n.p <= d} clipped
fn clipPlane(ro: vec3f, rd: vec3f, n: vec3f, d: f32, tn: ptr<function, vec2f>, nn: ptr<function, vec3f>) {
  let den = dot(n, rd);
  let num = d - dot(n, ro);
  if (abs(den) < 1e-7) {
    if (num < 0.0) { (*tn).x = 1e30; }
    return;
  }
  let t = num / den;
  if (den < 0.0) {
    if (t > (*tn).x) { (*tn).x = t; *nn = n; }
  } else {
    (*tn).y = min((*tn).y, t);
  }
}

// house body (box with gable top), two roof slabs, chimney, tree, hedge. lro/lrd local.
fn hitLot(lro: vec3f, lrd: vec3f, tmin: f32, best: ptr<function, Hit>) {
  let inv = 1.0 / select(lrd, vec3f(1e-7), abs(lrd) < vec3f(1e-7));
  // whole house bounds
  let hb = hitAABB(lro, lrd, inv, vec3f(HXC - ROX - 0.2, 0.0, -ROZ), vec3f(HX1 + 1.1, CHY1, ROZ));
  if (hb.x <= hb.y && hb.y > tmin && hb.x < (*best).t) {
    // body
    {
      let b = hitAABB(lro, lrd, inv, vec3f(HX0, -1.0, -HZ), vec3f(HX1, YR, HZ));
      var tn = vec2f(b.x, b.y);
      var nn = boxN(lro, lrd, inv, vec3f(HX0, -1.0, -HZ), vec3f(HX1, YR, HZ), b.x);
      let A = YR - RTH;
      clipPlane(lro, lrd, vec3f(RS, 1.0, 0.0), A + RS * HXC, &tn, &nn);
      clipPlane(lro, lrd, vec3f(-RS, 1.0, 0.0), A - RS * HXC, &tn, &nn);
      if (tn.x <= tn.y && tn.x > tmin && tn.x < (*best).t) { *best = Hit(tn.x, normalize(nn), 1); }
      // free camera inside a house: a dim warm interior instead of seeing through the walls
      else if (tn.x <= tmin && tn.y > tmin && tmin < 0.05) { *best = Hit(max(tmin, 0.0) + 0.02, -lrd, 7); }
    }
    // roof slabs
    for (var k = 0; k < 2; k++) {
      let sg = select(-1.0, 1.0, k == 0);     // +1: front slope (x > HXC)
      let x0 = select(HXC - ROX, HXC, k == 0);
      let x1 = select(HXC, HXC + ROX, k == 0);
      let b = hitAABB(lro, lrd, inv, vec3f(x0, HWALL - 1.0, -ROZ), vec3f(x1, YR + 0.01, ROZ));
      var tn = vec2f(b.x, b.y);
      var nn = boxN(lro, lrd, inv, vec3f(x0, HWALL - 1.0, -ROZ), vec3f(x1, YR + 0.01, ROZ), b.x);
      // top: y <= YR - sg*RS*(x - HXC)
      clipPlane(lro, lrd, vec3f(sg * RS, 1.0, 0.0), YR + sg * RS * HXC, &tn, &nn);
      // bottom: y >= YR - RTH - sg*RS*(x - HXC)
      clipPlane(lro, lrd, vec3f(-sg * RS, -1.0, 0.0), -(YR - RTH) - sg * RS * HXC, &tn, &nn);
      if (tn.x <= tn.y && tn.x > tmin && tn.x < (*best).t) { *best = Hit(tn.x, normalize(nn), 2); }
    }
    // porch canopy, front step, downpipes (painted / stone boxes)
    for (var k = 0; k < 4; k++) {
      var bmin = vec3f(HX1, 2.62, -1.0); var bmax = vec3f(HX1 + 1.0, 2.76, 1.0); var m = 11;
      if (k == 1) { bmin = vec3f(HX1, 0.0, -0.85); bmax = vec3f(HX1 + 0.75, 0.2, 0.85); m = 12; }
      if (k == 2) { bmin = vec3f(HX1, 0.0, HZ - 0.34); bmax = vec3f(HX1 + 0.13, 5.25, HZ - 0.21); }
      if (k == 3) { bmin = vec3f(HX0 - 0.13, 0.0, -HZ + 0.21); bmax = vec3f(HX0, 5.25, -HZ + 0.34); }
      let b = hitAABB(lro, lrd, inv, bmin, bmax);
      if (b.x <= b.y && b.x > tmin && b.x < (*best).t) { *best = Hit(b.x, boxN(lro, lrd, inv, bmin, bmax, b.x), m); }
    }
    // ridge cap
    {
      let rmin = vec3f(HXC - 0.17, YR - 0.25, -ROZ - 0.03);
      let rmax = vec3f(HXC + 0.17, YR + 0.10, ROZ + 0.03);
      let b = hitAABB(lro, lrd, inv, rmin, rmax);
      if (b.x <= b.y && b.x > tmin && b.x < (*best).t) { *best = Hit(b.x, boxN(lro, lrd, inv, rmin, rmax, b.x), 10); }
    }
    // gutters along both eaves
    for (var k = 0; k < 2; k++) {
      let sg = select(-1.0, 1.0, k == 0);
      let gx = HXC + sg * (ROX + 0.06);
      let gmin = vec3f(gx - 0.09, 5.12, -ROZ);
      let gmax = vec3f(gx + 0.09, 5.36, ROZ);
      let b = hitAABB(lro, lrd, inv, gmin, gmax);
      if (b.x <= b.y && b.x > tmin && b.x < (*best).t) { *best = Hit(b.x, boxN(lro, lrd, inv, gmin, gmax, b.x), 11); }
    }
    // chimney
    {
      let bmin = vec3f(HXC + CHX0 + 2.0, 8.0, CHZ0);
      let bmax = vec3f(HXC + CHX1 + 2.0, CHY1, CHZ1);
      let b = hitAABB(lro, lrd, inv, bmin, bmax);
      if (b.x <= b.y && b.x > tmin && b.x < (*best).t) { *best = Hit(b.x, boxN(lro, lrd, inv, bmin, bmax, b.x), 3); }
    }
  }
  // tree: crown sphere + trunk
  {
    let sway = treeSway(lro);
    let c = vec3f(TRX, TRY, TRZ) + sway;
    let oc = lro - c;
    let A = 0.13 * (1.0 - smoothstep(0.04, 0.12, length(oc) * F.pxAngle));   // ragged leaf edge, fades by footprint
    let Rb = 2.12 + A;
    let bq = dot(oc, lrd);
    let disc = bq * bq - (dot(oc, oc) - Rb * Rb);
    if (disc > 0.0) {
      let sq = sqrt(disc);
      var t = max(-bq - sq, tmin);
      let te = min(-bq + sq, (*best).t);
      for (var k = 0; k < 14; k++) {
        if (t > te) { break; }
        let q = oc + lrd * t;
        var f = crownSDF(q).x;
        if (A > 0.005) { f -= A * crownDisp(q * 0.5); }
        if (f < max(0.004, t * F.pxAngle * 0.4)) {
          if (t > tmin) { *best = Hit(t, crownN(q), 4); }
          break;
        }
        t += max(f * 0.85, 0.004);
      }
    }
    // trunk: cone tapering from r 0.19 at the ground to 0.08 inside the crown
    let ka = 0.19; let kb = 0.028;
    let o2 = lro.xz - vec2f(TRX, TRZ);
    let ry = ka - kb * lro.y;
    let qa = dot(lrd.xz, lrd.xz) - kb * kb * lrd.y * lrd.y;
    let qb = dot(o2, lrd.xz) + kb * lrd.y * ry;
    let qc = dot(o2, o2) - ry * ry;
    if (abs(qa) > 1e-6) {
      let d2 = qb * qb - qa * qc;
      if (d2 > 0.0) {
        let sq = sqrt(d2);
        let ta = (-qb - sq) / qa; let tb = (-qb + sq) / qa;
        for (var k = 0; k < 2; k++) {
          let t = select(max(ta, tb), min(ta, tb), k == 0);
          let y = lro.y + lrd.y * t;
          if (t > tmin && t < (*best).t && y < TRY && y > -0.05) {
            let hp = o2 + lrd.xz * t;
            *best = Hit(t, normalize(vec3f(hp.x, kb * (ka - kb * y), hp.y)), 5);
            break;
          }
        }
      }
    }
  }
  // back hedge along x = -13
  {
    let bmin = vec3f(-13.0, 0.0, -10.0);
    let bmax = vec3f(-12.55, 1.15, 10.0);
    let b = hitAABB(lro, lrd, inv, bmin, bmax);
    if (b.x <= b.y && b.x > tmin && b.x < (*best).t) { *best = Hit(b.x, boxN(lro, lrd, inv, bmin, bmax, b.x), 6); }
  }
  // street lamp: post, cap, glowing globe (inflated to >= ~1 px so it never sparkles, emission scaled down to match)
  {
    let o2 = lro.xz - vec2f(LPOST, LPZ);
    let a2 = dot(lrd.xz, lrd.xz);
    if (a2 > 1e-8) {
      let b2 = dot(o2, lrd.xz);
      let c2 = dot(o2, o2) - 0.075 * 0.075;
      let d2 = b2 * b2 - a2 * c2;
      if (d2 > 0.0) {
        let t = (-b2 - sqrt(d2)) / a2;
        let y = lro.y + lrd.y * t;
        if (t > tmin && t < (*best).t && y > -0.05 && y < 5.12) {
          *best = Hit(t, vec3f(normalize(o2 + lrd.xz * t), 0.0).xzy, 8);
        }
      }
    }
    let cmin = vec3f(LPX - 0.17, LPY + 0.17, LPZ - 0.17);
    let cmax = vec3f(LPX + 0.17, LPY + 0.27, LPZ + 0.17);
    let cb = hitAABB(lro, lrd, inv, cmin, cmax);
    if (cb.x <= cb.y && cb.x > tmin && cb.x < (*best).t) { *best = Hit(cb.x, boxN(lro, lrd, inv, cmin, cmax, cb.x), 8); }
    let amin = vec3f(LPOST, 5.0, LPZ - 0.045);
    let amax = vec3f(LPX + 0.05, 5.1, LPZ + 0.045);
    let ab = hitAABB(lro, lrd, inv, amin, amax);
    if (ab.x <= ab.y && ab.x > tmin && ab.x < (*best).t) { *best = Hit(ab.x, boxN(lro, lrd, inv, amin, amax, ab.x), 8); }
    let oc = lro - vec3f(LPX, LPY, LPZ);
    let r = max(LGR, length(oc) * F.pxAngle * 0.8);
    let bq = dot(oc, lrd);
    let disc = bq * bq - (dot(oc, oc) - r * r);
    if (disc > 0.0) {
      let t = -bq - sqrt(disc);
      if (t > tmin && t < (*best).t) { *best = Hit(t, (lro + lrd * t - vec3f(LPX, LPY, LPZ)) / r, 9); }
    }
  }
}

// irradiance from the six nearest street lamps (own kerb + across the street, three lots along z)
fn lampLight(lp: vec3f, n: vec3f) -> vec3f {
  var e = 0.0;
  for (var k = 0; k < 6; k++) {
    let lx = select(LPX, 26.0 - LPX, k >= 3);
    let lz = LPZ + 20.0 * f32(k % 3 - 1);
    let d = vec3f(lx, LPY, lz) - lp;
    let d2 = dot(d, d);
    let id = inverseSqrt(d2);
    // shaded globe: most light goes down into a pool, a little spills sideways
    let cd = max(d.y * id, 0.0);
    e += max(dot(n, d), 0.0) * id / (d2 + 0.6) * (cd * cd * cd + 0.05);
  }
  // the house blocks the lamps for whatever lies behind its front face
  let behind = (1.0 - smoothstep(HX1 - 1.2, HX1 + 0.3, lp.x)) * (1.0 - smoothstep(HZ - 0.5, HZ + 2.5, abs(lp.z)));
  return LAMP * (LAMP_I * e * (1.0 - 0.92 * behind));
}
var<private> gSway: vec3f;
// the identical crown: five overlapping lobes, smooth union. returns (distance, crease 0..1)
fn crownSDF(q: vec3f) -> vec2f {
  let k = 0.45;
  var d = length(q - vec3f(0.0, 0.45, 0.0)) - 1.25;
  var cr = 0.0;
  for (var i = 0; i < 4; i++) {
    var c = vec3f(0.95, -0.2, 0.55); var r = 1.0;
    if (i == 1) { c = vec3f(-0.9, -0.1, 0.6); r = 0.98; }
    if (i == 2) { c = vec3f(0.15, -0.25, -1.0); r = 1.02; }
    if (i == 3) { c = vec3f(-0.6, 0.55, -0.5); r = 0.92; }
    let b = length(q - c) - r;
    let h = max(k - abs(d - b), 0.0) / k;
    d = min(d, b) - h * h * k * 0.25;
    cr = max(cr, h * h);
  }
  return vec2f(d, cr);
}
fn crownN(q: vec3f) -> vec3f {
  let e = 0.03;
  let a = vec3f(1.0, -1.0, -1.0); let b = vec3f(-1.0, -1.0, 1.0); let c = vec3f(-1.0, 1.0, -1.0); let d = vec3f(1.0, 1.0, 1.0);
  return normalize(a * crownSDF(q + a * e).x + b * crownSDF(q + b * e).x + c * crownSDF(q + c * e).x + d * crownSDF(q + d * e).x);
}
// lumpy, clipped-topiary silhouette of the identical crowns (n = unit direction from the crown centre)
fn crownDisp(n: vec3f) -> f32 {
  return (noise3(n * 2.2 + 1.7) - 0.5) * 1.7 + (noise3(n * 5.0 - 3.1) - 0.5) * 0.6;
}
fn treeSway(lro: vec3f) -> vec3f { return gSway; }

// lot-local sway of the identical trees (a slow gust rolling across the suburb), in the cell's local frame
fn swayAt(c: Cell) -> vec3f {
  let w = vec2f(c.ix * CXS, c.iz * CZS);
  let ph = dot(w, vec2f(0.0045, 0.0075)) - F.time * 0.75;
  let g = 0.6 + 0.4 * sin(ph * 0.37 + 0.8);
  return vec3f(c.s * 0.16 * g * sin(ph), 0.0, 0.11 * g * sin(ph * 1.31 + 1.0));
}

// ---------------- far-field impostor ----------------
// half width of the gable profile at height y
fn penHW(y: f32) -> f32 { return HHW * min(1.0, max(0.0, (YR - y) / RISE)); }
// x-shadow interval (relative to the ridge line) of the gable profile for the segment x = xq + rx*s, y = yq + ry*s, s in [0,S],
// restricted to profile heights [ya, yb]. half: 0 full, -1 left half, +1 right half. returns (lo, hi); lo > hi when empty
fn shadowX(yq: f32, ry: f32, rx: f32, S: f32, ya: f32, yb: f32, half: f32) -> vec2f {
  var s0 = 0.0; var s1 = S;
  if (abs(ry) < 1e-6) {
    if (yq < ya || yq > yb) { return vec2f(1.0, -1.0); }
  } else {
    let a = (ya - yq) / ry; let b = (yb - yq) / ry;
    s0 = max(s0, min(a, b)); s1 = min(s1, max(a, b));
    if (s0 > s1) { return vec2f(1.0, -1.0); }
  }
  var lo = 1e9; var hi = -1e9;
  var sw = s0;
  if (abs(ry) > 1e-6) { sw = clamp((HWALL - yq) / ry, s0, s1); }
  for (var k = 0; k < 3; k++) {
    let s = select(select(sw, s1, k == 1), s0, k == 0);
    let hw = penHW(yq + ry * s);
    let l = select(-hw, 0.0, half > 0.5);
    let r = select(hw, 0.0, half < -0.5);
    lo = min(lo, l - s * rx);
    hi = max(hi, r - s * rx);
  }
  return vec2f(lo, hi);
}
// z-shadow interval of the rectangle |z| < hz, heights [ya, yb]
fn shadowZ(yq: f32, ry: f32, rz: f32, S: f32, ya: f32, yb: f32, hz: f32) -> vec2f {
  var s0 = 0.0; var s1 = S;
  if (abs(ry) < 1e-6) {
    if (yq < ya || yq > yb) { return vec2f(1.0, -1.0); }
  } else {
    let a = (ya - yq) / ry; let b = (yb - yq) / ry;
    s0 = max(s0, min(a, b)); s1 = min(s1, max(a, b));
    if (s0 > s1) { return vec2f(1.0, -1.0); }
  }
  return vec2f(-hz - max(s0 * rz, s1 * rz), hz - min(s0 * rz, s1 * rz));
}
// integral of a periodic indicator [a, a+len) (period P) from 0..x, x already reduced near 0
fn iTrain(x: f32, a: f32, len: f32, P: f32) -> f32 {
  let y = x - a;
  let n = floor(y / P);
  return n * len + clamp(y - n * P, 0.0, len);
}
// box filtered coverage at x of the interval train [c+lo, c+hi] + kP, filter width w
fn covTrain(x: f32, c: f32, iv: vec2f, P: f32, w: f32) -> f32 {
  if (iv.x > iv.y) { return 0.0; }
  let len = min(iv.y - iv.x, P);
  if (len >= P - 1e-3) { return 1.0; }
  let a = c + iv.x;
  let xr = x - a - floor((x - a) / P) * P;          // reduce: a -> 0
  let ww = max(w, 0.02);
  if (ww > 8.0 * P) { return len / P; }
  return sat((iTrain(xr + 0.5 * ww, 0.0, len, P) - iTrain(xr - 0.5 * ww, 0.0, len, P)) / ww);
}
fn covX(X: f32, iv: vec2f, w: f32) -> f32 {
  // houses (ridge lines) at X = 11 and 41 mod 52
  return min(1.0, covTrain(X, 11.0, iv, PX, w) + covTrain(X, 41.0, iv, PX, w));
}
fn covZ(Z: f32, iv: vec2f, w: f32) -> f32 { return covTrain(Z, 10.0, iv, CZS, w); }

// mean radiances for the far field (keep in sync with the detailed shading)
fn ambient(n: vec3f) -> vec3f {
  let up = vec3f(0.040, 0.060, 0.130);
  let hor = vec3f(0.062, 0.052, 0.070);
  let gnd = vec3f(0.018, 0.015, 0.015);
  return select(mix(hor, gnd, -n.y), mix(hor, up, n.y), n.y >= 0.0);
}
fn ggxSpec(n: vec3f, v: vec3f, l: vec3f, rough: f32, f0: f32) -> f32 {
  let h = normalize(v + l);
  let nh = max(dot(n, h), 0.0);
  let nl = max(dot(n, l), 0.0);
  let nv = max(dot(n, v), 1e-3);
  let a2 = rough * rough * rough * rough;
  let dd = nh * nh * (a2 - 1.0) + 1.0;
  let D = a2 / (PI * dd * dd);
  let k = rough * rough * 0.5;
  let G = nl / (nl * (1.0 - k) + k) / (nv * (1.0 - k) + k);
  let fr = f0 + (1.0 - f0) * pow(1.0 - max(dot(h, v), 0.0), 5.0);
  return D * G * fr * 0.25 * nl;
}
const ROOF_ALB: vec3f = vec3f(0.11, 0.11, 0.13);
const WALL_ALB: vec3f = vec3f(0.62, 0.60, 0.58);
fn roofMean(n: vec3f, v: vec3f, sh: f32) -> vec3f {
  let dif = max(dot(n, ML), 0.0) * sh;
  return ROOF_ALB * 0.86 * (ambient(n) + MOONC * dif) + MOONC * (ggxSpec(n, v, ML, 0.42, 0.05) * sh) + skyRefl(reflect(-v, n)) * ((0.04 + 0.32 * pow(1.0 - max(dot(n, v), 0.0), 5.0)) * 0.86);
}
fn wallMean(n: vec3f, sh: f32, lit: f32, winFrac: f32) -> vec3f {
  let dif = max(dot(n, ML), 0.0) * sh;
  let plaster = WALL_ALB * (ambient(n) * 0.85 + MOONC * dif);
  return mix(plaster, WARM * (WIN_I * 0.55 * lit) + vec3f(0.02, 0.03, 0.05) * (1.0 - lit), winFrac);
}

struct FarR { col: vec3f, cov: f32, t: f32, em: vec3f }
// q = point where the impostor takes over (at parameter tq), rd ray dir
fn farModel(q: vec3f, rd: vec3f, tq: f32) -> FarR {
  var o: FarR;
  let yq = q.y - GY;
  let X = q.x + XO;
  let Z = q.z;
  // segment length (in ray parameter) inside the house layer
  var S = 3000.0;
  if (rd.y < -1e-5) { S = min(S, max(yq, 0.0) / -rd.y); }
  else if (rd.y > 1e-5) { S = min(S, max(YR - yq, 0.0) / rd.y); }
  // footprint: lateral & along (on the ground plane)
  let c = length(rd.xz);
  let dir = select(vec2f(0.0, 1.0), rd.xz / max(c, 1e-6), c > 1e-4);
  let fl = tq * F.pxAngle * 1.5;
  let fa = min(fl / max(abs(rd.y), 0.03), 400.0);
  let fx = fa * abs(dir.x) + fl * abs(dir.y);
  let fz = fa * abs(dir.y) + fl * abs(dir.x);
  // x coverage (gable profile): full, roof band, near half of the roof band
  let half = select(1.0, -1.0, rd.x > 0.0);        // slope facing the camera
  let bxA = covX(X, shadowX(yq, rd.y, rd.x, S, 0.0, YR, 0.0), fx);
  let bxR = covX(X, shadowX(yq, rd.y, rd.x, S, HWALL, YR, 0.0), fx);
  let bxN = covX(X, shadowX(yq, rd.y, rd.x, S, HWALL, YR, half), fx);
  // z coverage: height cap from the profile at this x (filtered toward the mean)
  let xl = X - 52.0 * floor(X / 52.0);
  let dxr = min(abs(xl - 11.0), abs(xl - 41.0));
  let hx = mix(HWALL + RISE * max(0.0, 1.0 - dxr / HHW), HWALL + 0.5 * RISE, sat(fx / 6.0));
  let bzA = covZ(Z, shadowZ(yq, rd.y, rd.z, S, 0.0, hx, HZ + 0.2), fz);
  let bzR = covZ(Z, shadowZ(yq, rd.y, rd.z, S, HWALL, hx, ROZ), fz);
  let pH = bxA * bzA;
  let pR = min(bxR * bzR, pH);
  let pN = min(bxN * bzR, pR);
  let pF = pR - pN;
  let pW = pH - pR;
  let v = -rd;
  let lw = litFrac(q.xz);
  let lit = lw.x * lw.y;
  let nN = normalize(vec3f(half * RS, 1.0, 0.0));    // slope facing the camera
  let nF = normalize(vec3f(-half * RS, 1.0, 0.0));
  let nL = vec3f(-sign(rd.x + 1e-9), 0.0, 0.0);
  let nG = vec3f(0.0, 0.0, -sign(rd.z + 1e-9));
  let aL = abs(rd.x) * 13.0 * HWALL;
  let aG = abs(rd.z) * 9.0 * (HWALL + 0.5 * RISE);
  let wall = (wallMean(nL, 0.55, lit, 0.10) * aL + wallMean(nG, 0.45, lit, 0.09) * aG) / max(aL + aG, 1e-4);
  var col = roofMean(nN, v, 0.85) * pN + roofMean(nF, v, 0.85) * pF + wall * pW;
  var em = WARM * (WIN_I * 0.55 * lit * (0.10 * aL + 0.09 * aG) / max(aL + aG, 1e-4)) * pW;
  var cov = pH;
  var tr = tq + 10.0;
  if (rd.y < -1e-5) {
    // ground where the segment ends
    let g = q + rd * S;
    let gX = g.x + XO;
    let gl = 52.0 * fract(gX / 52.0);
    let fg = fx;
    // street: |X - 26| < 4 ; sidewalk 3.6..5.4 m from the curb line ; lawns elsewhere
    let st = covTrain(gX, 26.0, vec2f(-3.6, 3.6), PX, fg);
    let sw = covTrain(gX, 26.0, vec2f(-5.4, 5.4), PX, fg) - st;
    let gcol = groundMean(st, sw, lit);
    // lamp pools (mean irradiance ~ 2 pi I per lot area) and the globes themselves
    let lampE = LAMP * (LAMP_I * TAU * 0.25 / 520.0) * (0.06 * (1.0 - st - sw) + 0.36 * sw + 0.12 * st) + LAMP * (LAMP_E * PI * LGR * LGR / 520.0 / max(abs(rd.y), 0.05) * 0.3);
    col += (gcol + lampE) * (1.0 - pH);
    em += lampE * (1.0 - pH);
    cov = 1.0;
    tr = tq + mix(S, min(S, 25.0 / max(c, 0.05)), pH);
  }
  o.col = col; o.cov = cov; o.t = tr; o.em = em;
  return o;
}
fn groundMean(st: f32, sw: f32, lit: f32) -> vec3f {
  let amb = ambient(vec3f(0.0, 1.0, 0.0));
  let lawn = vec3f(0.05, 0.075, 0.045) * (amb * 0.9 + MOONC * (ML.y * 0.35)) + WARM * (0.05 * lit);
  let walk = vec3f(0.30, 0.29, 0.28) * (amb * 0.9 + MOONC * (ML.y * 0.35)) + WARM * (0.03 * lit);
  let road = vec3f(0.05, 0.05, 0.055) * amb + vec3f(0.06, 0.06, 0.08);
  return road * st + walk * sw + lawn * max(1.0 - st - sw, 0.0);
}

// ---------------- detailed shading ----------------
fn dimRender(ro: vec3f, rd: vec3f, tMin: f32, tMax: f32, pix: vec2f) -> Out {
  let j = dither(pix);
  let yl = ro.y - GY;
  // slab interval
  var t0 = tMin;
  var t1 = 1e9;
  if (abs(rd.y) > 1e-6) {
    let ta = (0.0 - yl) / rd.y; let tb = (SLABTOP - yl) / rd.y;
    t0 = max(t0, min(ta, tb)); t1 = max(ta, tb);
  } else if (yl > SLABTOP || yl < 0.0) { t1 = -1.0; }
  // LOD: along-ray ground footprint relative to the lot pitch
  let lodK = F.pxAngle / max(abs(rd.y), 0.03) / 20.0;      // footprint/pitch per unit t
  let tl0 = 0.22 / lodK;
  let tl1 = 0.50 / lodK;
  var best = Hit(1e9, vec3f(0.0, 1.0, 0.0), -1);
  var cellH = Cell(0.0, 0.0, 1.0);
  let tEnd = min(min(t1, tMax), tl1);
  var tStop = tEnd;
  if (t1 > t0 && t0 < tEnd) {
    // 2D DDA over lots
    let p0 = ro + rd * t0;
    var c = cellOf(p0 + rd * 1e-3);
    let stx = select(-1.0, 1.0, rd.x > 0.0);
    let stz = select(-1.0, 1.0, rd.z > 0.0);
    let idx = 1.0 / max(abs(rd.x), 1e-7);
    let idz = 1.0 / max(abs(rd.z), 1e-7);
    var tx = t0 + ((c.ix + max(stx, 0.0)) * CXS - (p0.x + XO)) * stx * idx;
    var tz = t0 + ((c.iz + max(stz, 0.0)) * CZS - p0.z) * stz * idz;
    var tc = t0;
    for (var i = 0; i < 56; i++) {
      let lro = toLocal(ro, c);
      let lrd = vec3f(c.s * rd.x, rd.y, rd.z);
      gSway = swayAt(c);
      hitLot(lro, lrd, tMin, &best);
      let tn = min(tx, tz);
      if (best.t <= tn) { cellH = c; break; }
      // ground inside this cell?
      if (rd.y < 0.0) {
        let tg = -yl / rd.y;
        if (tg <= tn && tg > tMin) { best = Hit(tg, vec3f(0.0, 1.0, 0.0), 0); cellH = c; break; }
      }
      tc = tn;
      if (tc >= tEnd) { break; }
      if (tx < tz) { tx += CXS * idx; c.ix += stx; c.s = -c.s; } else { tz += CZS * idz; c.iz += stz; }
      if (i == 55) { tStop = tc; }
    }
  }
  var o: Out;
  let tH = best.t;
  let mm = mistMod(ro, rd, tMin, min(tH, tMax), fract(j + 0.37));
  if (best.mat >= 0 && tH <= tMax) {
    let p = ro + rd * tH;
    var col = shadeHit(ro, rd, tH, best, cellH, j, pix);
    let w = smoothstep(tl0, tl1, tH);
    var emB = vec3f(0.0);
    if (w > 0.0) {
      let tq = max(t0, tH - 30.0);
      let fr = farModel(ro + rd * tq, rd, tq);
      let bg = background(ro, rd, tH);
      col = mix(col, fr.col + (1.0 - fr.cov) * bg, w);
      emB = fr.em * w;
    }
    let fg = fogSeg(ro, rd, tMin, tH, mm);
    o.col = col * fg.T + fg.ins + emB * (pow(fg.T, 0.55) - fg.T);
    o.trans = 0.0;
    o.dist = tH;
    return o;
  }
  // nothing detailed: far impostor from where the DDA stopped (only if we are still in/above the layer)
  var fcol = vec3f(0.0);
  var fcov = 0.0;
  var ft = 1e9;
  var fem = vec3f(0.0);
  if (t1 > t0 && tStop < t1 && tStop < tMax) {
    let tq = max(tStop, t0);
    let fr = farModel(ro + rd * tq, rd, tq);
    fcol = fr.col; fcov = fr.cov; ft = fr.t; fem = fr.em;
  }
  if (fcov > 0.0 && ft <= tMax) {
    let fg = fogSeg(ro, rd, tMin, ft, mm);
    if (tMax < FAR) {
      // partially covered and cut by a portal behind
      let fg2 = fogSeg(ro, rd, tMin, tMax, mm);
      o.col = (fcol * fg.T + fg.ins * fcov) + fg2.ins * (1.0 - fcov) + fem * (pow(fg.T, 0.55) - fg.T);
      o.trans = (1.0 - fcov) * fg2.T;
      o.dist = ft;
      return o;
    }
    let bg = background(ro, rd, ft);
    o.col = (fcol + (1.0 - fcov) * bg) * fg.T + fg.ins + fem * (pow(fg.T, 0.55) - fg.T);
    o.trans = 0.0;
    o.dist = ft;
    return o;
  }
  if (tMax < FAR) {
    let fg = fogSeg(ro, rd, tMin, tMax, mm);
    o.col = fg.ins; o.trans = fg.T; o.dist = tMax;
    return o;
  }
  let fg = fogSeg(ro, rd, tMin, 1e7, mm);
  o.col = skyFull(rd) * fg.T + fg.ins;
  o.trans = 0.0;
  o.dist = FAR;
  return o;
}

// radiance arriving at p = ro + rd*t from beyond (sky through the remaining fog)
fn background(ro: vec3f, rd: vec3f, t: f32) -> vec3f {
  let fg = fogSeg(ro, rd, t, 1e7, vec2f(1.0, 0.0));
  return skyRefl(rd) * fg.T + fg.ins;
}

// window lit state: x = level 0..1, y = tv (cold flicker)
fn winState(id: vec3f, lw: vec2f) -> vec2f {
  let h = hash33(id);
  var l = smoothstep(h.x - 0.05, h.x + 0.05, lw.x) * lw.y;
  let tv = step(0.93, h.y);
  let fl = 1.0 - 0.12 * smoothstep(0.8, 1.0, noise2(vec2f(F.time * 1.3, h.z * 50.0))) * step(0.7, h.z);
  l *= fl;
  return vec2f(l, tv);
}

// interior room behind a window. q = glass point relative to bay centre (x along wall, y above room floor),
// d = ray direction in room frame (z into the room)
fn roomShade(q: vec2f, d: vec3f, h: vec3f, lit: f32, tv: f32) -> vec3f {
  let RWh = 1.45; let RH = 2.8; let RD = 3.6;
  let sx = select(-1.0, 1.0, d.x >= 0.0);
  let txw = (RWh - sx * q.x) / max(abs(d.x), 1e-5);
  let sy = select(-1.0, 1.0, d.y >= 0.0);
  let tyw = select(q.y, RH - q.y, d.y >= 0.0) / max(abs(d.y), 1e-5);
  let tzw = RD / max(d.z, 1e-4);
  let t = min(min(txw, tyw), tzw);
  let hp = vec3f(q.x, q.y, 0.0) + d * t;
  // lamp
  let lp = vec3f(-0.7 + 1.4 * h.x, RH - 0.75, 1.2 + 1.6 * h.y);
  var alb = vec3f(0.80, 0.62, 0.42) * (0.8 + 0.4 * h.z);       // wallpaper
  var nrm = vec3f(0.0, 0.0, -1.0);
  if (t == tyw) {
    if (sy < 0.0) { alb = vec3f(0.30, 0.17, 0.09); nrm = vec3f(0.0, 1.0, 0.0); }   // floor
    else { alb = vec3f(0.85, 0.80, 0.72); nrm = vec3f(0.0, -1.0, 0.0); }          // ceiling
  } else if (t == txw) {
    alb *= 0.85; nrm = vec3f(-sx, 0.0, 0.0);
  } else {
    // back wall: a picture frame + a doorway
    let pf = step(abs(hp.x - 0.4 + 0.6 * h.z), 0.35) * step(abs(hp.y - 1.65), 0.25);
    alb = mix(alb, vec3f(0.25, 0.18, 0.12), pf);
  }
  // furniture silhouette against the back wall (sofa / sideboard)
  let fb0 = vec3f(-1.1 + 0.5 * h.y, 0.0, RD - 0.9);
  let fb1 = vec3f(0.5 + 0.5 * h.y, 0.85, RD);
  let inv = 1.0 / select(d, vec3f(1e-6), abs(d) < vec3f(1e-6));
  let fbh = hitAABB(vec3f(q, 0.0), d, inv, fb0, fb1);
  var hp2 = hp;
  if (fbh.x <= fbh.y && fbh.x > 0.0 && fbh.x < t) { alb = vec3f(0.12, 0.07, 0.05); hp2 = vec3f(q, 0.0) + d * fbh.x; nrm = vec3f(0.0, 1.0, 0.0); }
  var lc = WARM * mix(vec3f(1.06, 0.95, 0.86), vec3f(0.94, 1.02, 1.12), h.x * h.z);
  var li = 1.0;
  if (tv > 0.5) {
    lc = vec3f(0.35, 0.55, 1.0);
    li = 0.55 + 0.45 * noise2(vec2f(F.time * 6.0, h.x * 30.0));
  }
  let ld = lp - hp2;
  let dd = dot(ld, ld);
  let ill = li * (0.25 + 2.2 * max(dot(nrm, ld * inverseSqrt(dd + 1e-4)), 0.0) / (dd + 0.6));
  var c = alb * lc * ill * WIN_I * lit;
  // the lamp shade itself
  let ca = dot(lp - vec3f(q, 0.0), d);
  let cp = vec3f(q, 0.0) + d * max(ca, 0.0);
  let cd = length(cp - lp);
  if (ca > 0.0 && ca < t) { c += lc * (WIN_I * 2.0 * lit) * smoothstep(0.22, 0.12, cd); }
  c += alb * vec3f(0.015, 0.02, 0.035);    // dark room ambient
  return c;
}

// wall (plaster, trims, windows, door) at local point lp on face f. returns radiance
fn shadeWall(lp: vec3f, ln: vec3f, lrd: vec3f, fp: f32, cl: Cell, pw: vec3f, nw: vec3f, sh: f32, rdw: vec3f) -> vec3f {
  // face frame
  var u = 0.0; var face = 0.0;
  var T = vec3f(0.0, 0.0, 1.0);
  if (abs(ln.x) > 0.5) { u = lp.z * ln.x; T = vec3f(0.0, 0.0, ln.x); face = select(1.0, 0.0, ln.x > 0.0); }
  else { u = -(lp.x - HXC) * ln.z; T = vec3f(-ln.z, 0.0, 0.0); face = select(3.0, 2.0, ln.z > 0.0); }
  let y = lp.y;
  let longSide = abs(ln.x) > 0.5;
  // bay grid
  var uc = 0.0;
  if (longSide) { uc = clamp(round(u / 4.3), -1.0, 1.0) * 4.3; } else { uc = select(-2.1, 2.1, u > 0.0); }
  let fl = select(0.0, 1.0, y > 3.15);
  var yc = select(1.75, 4.55, fl > 0.5);
  var hw = 0.68; var hh = 0.86;
  let isDoor = face == 0.0 && abs(uc) < 0.1 && fl < 0.5;
  // attic window in the gable
  let attic = !longSide && y > 6.6;
  if (attic) { uc = 0.0; yc = 8.05; hw = 0.45; hh = 0.55; }
  if (isDoor) { hw = 0.58; hh = 1.13; yc = 1.17; }
  let du = u - uc;
  let dy = y - yc;
  let fw = fp;
  let outer = fband(du, hw + 0.10, fw) * fband(dy, hh + 0.10, fw);
  var glass = fband(du, hw - 0.02, fw) * fband(dy, hh - 0.02, fw);
  // plaster with plinth, string course, corner shading
  let lf = litFrac(pw.xz);
  var alb = WALL_ALB * (0.94 + 0.06 * fbm2(vec2f(u, y) * 0.9, 2));
  alb = mix(alb, vec3f(0.30, 0.29, 0.30), 1.0 - fstep(0.45, y, fw));
  alb = mix(alb, vec3f(0.80, 0.80, 0.78), fband(y - 0.5, 0.05, fw));
  alb = mix(alb, vec3f(0.86, 0.86, 0.84), fband(y - 3.3, 0.07, fw) * select(1.0, 1.0, longSide));
  // painted clapboard: shadow line under each board edge, slight tilt shading; fades to its mean by footprint
  let bh = 0.24;
  let fb = fw / bh;
  let lodC = smoothstep(0.3, 0.8, fb);
  let bd = fract(y / bh + 0.5) - 0.5;
  let clap = mix((1.0 - 0.32 * fband(bd + 0.04, 0.04, fb)) * (1.03 - 0.06 * fract(y / bh)), 0.974, lodC);
  alb *= mix(1.0, clap, fstep(0.45, y, fw) * (1.0 - fband(y - 3.3, 0.07, fw)));
  let ao = (0.55 + 0.45 * smoothstep(0.0, 1.8, y)) * (1.0 - select(0.0, 0.32, longSide) * smoothstep(HWALL - 1.3, HWALL, y));
  // spill from the porch lamp onto the front wall
  var light = ambient(nw) * 0.85 * ao + MOONC * (max(dot(nw, ML), 0.0) * sh) + portalLight(pw, nw) * ao + lampLight(lp, ln);
  if (face == 0.0) {
    let pl = vec3f(HX1 + 0.35, 2.55, 0.0) - lp;
    let d2 = dot(pl, pl);
    light += PORCH * (3.0 * max(dot(ln, pl), 0.0) * inverseSqrt(d2) / (d2 + 0.4));
  }
  var col = alb * light;
  // frame (white trim) lit like the wall
  let frame = max(outer - glass, 0.0);
  col = mix(col, vec3f(0.86, 0.86, 0.85) * light, frame);
  if (longSide && !isDoor && !attic) {
    // louvred shutters either side of the window
    let sx = abs(du) - (hw + 0.14 + 0.21);
    let shut = fband(sx, 0.21, fw) * fband(dy, hh + 0.06, fw);
    let lou = mix(1.0 - 0.35 * fband(fract(dy / 0.09 + 0.5) - 0.5, 0.18, fw / 0.09), 0.94, smoothstep(0.3, 0.8, fw / 0.09));
    col = mix(col, vec3f(0.07, 0.13, 0.15) * lou * light * 1.4, shut);
  }
  if (!isDoor) {
    // projecting sill: lit top edge and a soft shadow underneath
    let sill = fband(du, hw + 0.2, fw) * fband(dy + hh + 0.15, 0.05, fw);
    let sdw = fband(du, hw + 0.18, fw) * fband(dy + hh + 0.29, 0.09, fw);
    col *= 1.0 - 0.45 * sdw;
    col = mix(col, vec3f(0.9, 0.9, 0.88) * (light + ambient(vec3f(0.0, 1.0, 0.0)) * 0.6), sill);
  }
  if (glass > 0.0) {
    let wid = vec3f(cl.ix * 7.0 + face, cl.iz, uc * 3.0 + fl * 11.0 + select(0.0, 5.0, attic));
    let ws = winState(wid, lf);
    let hsh = hash33(wid + 17.0);
    var g: vec3f;
    if (isDoor) {
      // panelled door, dark red, lit by the porch lamp
      let pan = fband(du, 0.42, fw) * (fband(dy - 0.45, 0.4, fw) + fband(dy + 0.55, 0.4, fw));
      g = vec3f(0.26, 0.07, 0.05) * (0.8 + 0.2 * pan) * light;
    } else {
      // recessed glass (reveal depth REV) + interior mapping with mullions + curtains
      let d = vec3f(dot(lrd, T), lrd.y, -dot(lrd, ln));
      let REV = 0.2;
      let q2 = vec2f(du, dy) + d.xy * (REV / max(d.z, 0.05));
      let inG = fband(q2.x, hw - 0.03, fw) * fband(q2.y, hh - 0.03, fw);
      let floorY = select(0.0, 3.15, fl > 0.5) + select(0.0, 3.6, attic);
      let q = vec2f(q2.x, q2.y + yc - select(floorY + 0.0, 6.9, attic));
      let mean = WARM * (WIN_I * 0.55 * ws.x);
      var room = mean;
      let lod = smoothstep(0.10, 0.35, fw);
      if (lod < 1.0) {
        var r = roomShade(q, d, hsh, ws.x, ws.y);
        // curtains (translucent, glowing)
        let open = 0.25 + 0.5 * hsh.z;
        let cm = 1.0 - fband(q2.x, hw * open, fw);
        let fold = 0.8 + 0.2 * sin(q2.x * 40.0) * (1.0 - smoothstep(0.01, 0.03, fw));
        let cc = mix(vec3f(0.95, 0.55, 0.30), vec3f(0.85, 0.75, 0.6), hsh.x) * (WIN_I * 0.55 * ws.x * fold) + vec3f(0.03, 0.03, 0.05);
        r = mix(r, cc, cm * 0.85);
        room = mix(r, mean, lod);
      }
      // mullions (on the glass plane)
      let mull = max(fband(q2.x, 0.03, fw), fband(q2.y - hh * 0.28, 0.03, fw)) * (1.0 - select(0.0, 1.0, attic));
      // glass reflection
      let cv = abs(dot(rdw, nw));
      let fr = 0.04 + 0.96 * pow(1.0 - cv, 5.0);
      g = room * (1.0 - fr) + skyRefl(reflect(rdw, nw)) * fr;
      g = mix(g, vec3f(0.86, 0.86, 0.85) * light * 0.8 + mean * 0.08, mull);
      // reveal (jambs / head / sill inside the recess): plaster in shadow, warmed by the room
      let rev = WALL_ALB * (light * 0.55) + mean * 0.10;
      g = mix(rev, g, mix(inG, 1.0, lod * 0.7));
    }
    col = mix(col, g, glass);
  }
  return col;
}

// cheap occlusion test for shadow rays (house as one convex incl. overhang, chimney, tree crown)
fn occLot(lro: vec3f, lrd: vec3f) -> bool {
  let inv = 1.0 / select(lrd, vec3f(1e-7), abs(lrd) < vec3f(1e-7));
  let b = hitAABB(lro, lrd, inv, vec3f(HX0, 0.0, -HZ), vec3f(HX1, YR, HZ));
  if (b.x <= b.y && b.y > 0.0) {
    var tn = vec2f(b.x, b.y);
    var nn = vec3f(0.0);
    clipPlane(lro, lrd, vec3f(RS, 1.0, 0.0), YR + RS * HXC, &tn, &nn);
    clipPlane(lro, lrd, vec3f(-RS, 1.0, 0.0), YR - RS * HXC, &tn, &nn);
    if (tn.x <= tn.y && tn.y > 0.0) { return true; }
  }
  let cb = hitAABB(lro, lrd, inv, vec3f(HXC + CHX0 + 2.0, 8.0, CHZ0), vec3f(HXC + CHX1 + 2.0, CHY1, CHZ1));
  if (cb.x <= cb.y && cb.y > 0.0) { return true; }
  let oc = lro - vec3f(TRX, TRY, TRZ);
  let bq = dot(oc, lrd);
  let cq = dot(oc, oc) - TRR * TRR;
  if (bq * bq - cq > 0.0 && -bq + sqrt(max(bq * bq - cq, 0.0)) > 0.0) { return true; }
  return false;
}

// moon shadow: jittered over the disc, short DDA through the lots (1 = lit)
fn moonShadow(p: vec3f, jit: vec2f) -> f32 {
  let up0 = normalize(vec3f(0.0, 1.0, 0.0) - ML * ML.y);
  let rt = cross(up0, ML);
  let a = TAU * jit.x;
  let r = sqrt(jit.y) * LIGHT_R;
  let L = normalize(ML + (rt * cos(a) + up0 * sin(a)) * r);
  var c = cellOf(p);
  let stx = select(-1.0, 1.0, L.x > 0.0);
  let stz = select(-1.0, 1.0, L.z > 0.0);
  let idx = 1.0 / max(abs(L.x), 1e-7);
  let idz = 1.0 / max(abs(L.z), 1e-7);
  var tx = ((c.ix + max(stx, 0.0)) * CXS - (p.x + XO)) * stx * idx;
  var tz = ((c.iz + max(stz, 0.0)) * CZS - p.z) * stz * idz;
  let tExit = (SLABTOP - (p.y - GY)) / L.y;
  for (var i = 0; i < 6; i++) {
    if (occLot(toLocal(p, c), vec3f(c.s * L.x, L.y, L.z))) { return 0.0; }
    let tn = min(tx, tz);
    if (tn > tExit) { break; }
    if (tx < tz) { tx += CXS * idx; c.ix += stx; c.s = -c.s; } else { tz += CZS * idz; c.iz += stz; }
  }
  return 1.0;
}

fn dither2(pix: vec2f) -> f32 {
  let ign = fract(52.9829189 * fract(dot(pix + vec2f(37.0, 11.0), vec2f(0.06711056, 0.00583715))));
  return fract(ign + F.frame * 0.75487767);
}

fn shadeHit(ro: vec3f, rd: vec3f, t: f32, h: Hit, cl: Cell, j: f32, pix: vec2f) -> vec3f {
  if (h.mat == 7) { return vec3f(0.050, 0.032, 0.020) + WARM * 0.02; }
  if (h.mat == 9) {
    let r = max(LGR, t * F.pxAngle * 0.8);
    let k = (LGR / r) * (LGR / r);
    let mu = max(dot(h.n, -rd), 0.0);
    return LAMP * (LAMP_E * k * (0.75 + 0.25 * mu));
  }
  let p = ro + rd * t;
  let lp = toLocal(p, cl);
  let ln = h.n;
  let nw = vec3f(cl.s * ln.x, ln.y, ln.z);
  let lrd = vec3f(cl.s * rd.x, rd.y, rd.z);
  let cosI = max(abs(dot(rd, nw)), 0.12);
  let fp = t * F.pxAngle / cosI;
  let j2 = dither2(pix);
  var sh = 0.0;
  // 8 stratified samples over the moon disc up close (penumbra stays smooth in motion), 4 further out
  let ns = select(4, 8, t < 90.0);
  let inv_ns = 1.0 / f32(ns);
  for (var k = 0; k < ns; k++) { sh += moonShadow(p + nw * 0.04, vec2f(fract(j + f32(k) * inv_ns), fract(j2 + f32(k) * 0.618034))); }
  sh *= inv_ns;
  let v = -rd;
  if (h.mat == 1) {
    return shadeWall(lp, ln, lrd, fp, cl, p, nw, sh, rd);
  }
  if (h.mat == 2) {
    // slate roof: courses along the slope, staggered tiles
    if (ln.y < 0.0) {
      // soffit / underside
      return vec3f(0.80, 0.80, 0.78) * (vec3f(0.05, 0.045, 0.055) + WARM * (0.03 * litFrac(p.xz).x) + portalLight(p, nw));
    }
    let cs = 0.30;
    let u = lp.y / cs;
    let row = floor(u);
    let fu = u - row;                                   // 0 at the exposed lower edge of a course
    let tw = 0.45;
    let tz = lp.z / tw + 0.5 * (row - 2.0 * floor(row * 0.5));
    // anisotropic footprint: grazing stretches the footprint only along the view direction projected on the slope
    let cI = max(abs(dot(rd, nw)), 0.04);
    let mp = rd - nw * dot(rd, nw);
    let mm = mp * inverseSqrt(max(dot(mp, mp), 1e-8));
    let Tu = normalize(cross(nw, vec3f(0.0, 0.0, 1.0)));     // up the slope (sign irrelevant)
    let fu0 = t * F.pxAngle;
    let au = dot(Tu, mm); let az = mm.z;
    let fTu = fu0 * sqrt(au * au / (cI * cI) + max(1.0 - au * au, 0.0));
    let fTz = fu0 * sqrt(az * az / (cI * cI) + max(1.0 - az * az, 0.0));
    let fpu = fTu * 0.743 / cs;                          // footprint in course units
    let fpz = fTz / tw;
    let lodT = smoothstep(0.25, 0.7, max(fpu, fpz * 0.6));
    let lodW = smoothstep(0.6, 2.5, fpz);              // weathering blotches (low frequency) survive grazing views
    let tileH = hash21(vec2f(row, floor(tz)) + vec2f(cl.ix * 31.0, cl.iz * 7.0));
    let tileH2 = fract(tileH * 13.7);
    let sl = fband(fract(u + 0.5) - 0.5 + 0.06, 0.06, fpu);           // shadow under the course above
    // joints between slates; once courses are sub-pixel the two stagger phases are averaged (no row-parity sparkle)
    let tz0 = lp.z / tw;
    let jA = 0.5 * (fband(fract(tz0 + 0.5) - 0.5, 0.025 / tw, fpz) + fband(fract(tz0) - 0.5, 0.025 / tw, fpz));
    let jt = mix(fband(fract(tz + 0.5) - 0.5, 0.025 / tw, fpz), jA, smoothstep(0.3, 0.7, fpu));
    let wth = 0.9 + 0.2 * noise2(vec2f(lp.z * 0.35, lp.y * 0.5) + vec2f(cl.ix * 3.1, cl.iz * 1.7));
    // per-slate tone fades with the footprint; the course shadow lines and joints are filtered on their own axis
    let tone = (0.92 + 0.16 * tileH) * (1.0 - 0.10 * fu);
    let wq = mix(wth, 1.0, lodW);
    var alb = ROOF_ALB * mix(mix(vec3f(1.0), vec3f(0.93, 0.96, 1.08), tileH2) * tone, vec3f(0.95), lodT) * ((1.0 - 0.36 * sl) * (1.0 - 0.22 * jt) * wq);
    let line = sl;
    // fascia (white trim) along the eaves and verges
    let edge = max(select(0.0, 1.0, abs(ln.x) > 0.99 || abs(ln.z) > 0.99), fstep(ROZ - 0.16, abs(lp.z), fp));
    alb = mix(alb, vec3f(0.80, 0.80, 0.78), edge);
    let ridge = fband(lp.y - (YR - 0.05), 0.12, fp);
    alb = mix(alb, vec3f(0.12, 0.10, 0.10), ridge);
    let rough = mix(0.36 + 0.06 * tileH2 + 0.08 * sl, 0.40, lodT);
    let dif = max(dot(nw, ML), 0.0) * sh;
    var c = alb * (ambient(nw) + MOONC * dif + portalLight(p, nw));
    c += MOONC * (ggxSpec(nw, v, ML, rough, 0.05) * sh) * (1.0 - edge);
    let rT = mix((0.88 + 0.24 * tileH2) * (1.0 - 0.10 * fu), 0.95, lodT) * (1.0 - 0.6 * sl) * (1.0 - 0.45 * jt) * (wq * wq);
    c += skyRefl(reflect(rd, nw)) * ((0.04 + 0.32 * pow(1.0 - max(dot(nw, v), 0.0), 5.0)) * rT) * (1.0 - edge);
    return c;
  }
  if (h.mat == 10) {
    // ridge cap: dark slate, catches a line of moon sheen
    return ROOF_ALB * 0.8 * (ambient(nw) + MOONC * (max(dot(nw, ML), 0.0) * sh)) + MOONC * (ggxSpec(nw, v, ML, 0.35, 0.05) * sh);
  }
  if (h.mat == 11) {
    // gutter: painted metal, white-grey
    let pl = vec3f(HX1 + 0.35, 2.5, 0.0) - lp;
    let d2 = dot(pl, pl);
    let porch = PORCH * (2.0 * max(dot(ln, pl), 0.0) * inverseSqrt(d2) / (d2 + 0.2));
    return vec3f(0.60, 0.60, 0.60) * (ambient(nw) * 0.9 + MOONC * (max(dot(nw, ML), 0.0) * sh) + lampLight(lp, ln) * 0.6 + porch) + MOONC * (ggxSpec(nw, v, ML, 0.3, 0.04) * sh);
  }
  if (h.mat == 12) {
    // stone step, warmed by the porch lamp
    let pl = vec3f(HX1 + 0.35, 2.55, 0.0) - lp;
    let d2 = dot(pl, pl);
    let porch = PORCH * (3.0 * max(dot(ln, pl), 0.0) * inverseSqrt(d2) / (d2 + 0.4));
    return vec3f(0.42, 0.40, 0.37) * (ambient(nw) + MOONC * (max(dot(nw, ML), 0.0) * sh) + porch + lampLight(lp, ln));
  }
  if (h.mat == 3) {
    // brick chimney
    let alb = vec3f(0.30, 0.13, 0.09);
    return alb * (ambient(nw) + MOONC * (max(dot(nw, ML), 0.0) * sh));
  }
  if (h.mat == 4) {
    // lobed crown: cool moon/sky light on the lobe tops, warm lamp + porch light from below, dark creases and core,
    // leaf-clump albedo + bump faded by footprint, soft translucency when backlit
    let lf = litFrac(p.xz).x;
    let q = lp - (vec3f(TRX, TRY, TRZ) + gSway);
    let cs = crownSDF(q);
    let lodT = smoothstep(0.03, 0.12, fp);
    let qd = q * 1.7;
    let bmp = fbm3(qd + vec3f(0.0, F.time * 0.02, 0.0), 3);
    let bv = vec3f(noise3(qd * 2.3 + 4.1), noise3(qd * 2.3 + 9.7), noise3(qd * 2.3 - 2.3)) - 0.5;
    let nbl = normalize(ln + bv * (0.9 * (1.0 - lodT)));
    let nb = vec3f(cl.s * nbl.x, nbl.y, nbl.z);
    let core = smoothstep(0.9, 2.0, length(q));              // outer lobes vs inner core
    let ao = (1.0 - 0.8 * cs.y) * (0.35 + 0.65 * core);
    let clump = mix(0.6 + 0.8 * smoothstep(0.3, 0.7, bmp), 1.0, lodT);
    let alb = mix(vec3f(0.035, 0.08, 0.035), vec3f(0.08, 0.13, 0.045), mix(bmp, 0.5, lodT)) * clump;
    let wrap = max(dot(nb, ML) * 0.55 + 0.45, 0.0);
    let sky = vec3f(0.07, 0.10, 0.19) * (2.2 * max(nb.y, 0.0));
    let pl = vec3f(HX1 + 0.35, 2.55, 0.0) - lp;
    let d2 = dot(pl, pl);
    let porch = PORCH * (3.0 * max(dot(nbl, pl) * inverseSqrt(d2), 0.0) / (d2 + 0.4));
    // the own street lamp's globe lights the crown's street side and underside directly
    let gl = vec3f(LPX, LPY, LPZ) - lp;
    let g2 = dot(gl, gl);
    let globe = LAMP * (LAMP_I * 0.07 * max(dot(nbl, gl) * inverseSqrt(g2), 0.0) / (g2 + 1.0));
    var c = alb * ((ambient(nb) * 1.2 + sky + MOONC * (wrap * sh * 1.2)) * ao + (porch + globe + lampLight(lp, nbl)) * (0.4 + 0.6 * ao) + WARM * (0.18 * lf * max(-nbl.x, 0.0)));
    let vdn = max(dot(nw, v), 0.0);
    c += vec3f(0.10, 0.14, 0.08) * MOONC * (2.5 * pow(1.0 - vdn, 2.0) * pow(max(dot(rd, ML), 0.0), 4.0) * sh * core);
    return c;
  }
  if (h.mat == 5) {
    return vec3f(0.12, 0.08, 0.06) * (ambient(nw) + MOONC * (max(dot(nw, ML), 0.0) * sh) + lampLight(lp, ln) * 0.5);
  }
  if (h.mat == 8) {
    // painted iron post / cap: dark, with a warm sheen from its own globe
    let gd = normalize(vec3f(LPX, LPY, LPZ) - lp);
    return vec3f(0.035, 0.035, 0.04) * (ambient(nw) + MOONC * (max(dot(nw, ML), 0.0) * sh)) + LAMP * (0.25 * pow(max(dot(ln, gd), 0.0), 2.0));
  }
  if (h.mat == 6) {
    return vec3f(0.04, 0.08, 0.04) * (ambient(nw) + MOONC * (max(dot(nw, ML), 0.0) * sh));
  }
  // ground
  return shadeGround(p, lp, rd, t, cl, sh);
}

fn shadeGround(p: vec3f, lp: vec3f, rd: vec3f, t: f32, cl: Cell, sh: f32) -> vec3f {
  let n = vec3f(0.0, 1.0, 0.0);
  let fa = t * F.pxAngle / max(abs(rd.y), 0.05);
  let fpx = fa * abs(rd.x) / max(length(rd.xz), 1e-4) + t * F.pxAngle;
  let fpz = fa * abs(rd.z) / max(length(rd.xz), 1e-4) + t * F.pxAngle;
  let x = lp.x; let z = lp.z;
  let st = fstep(9.4, x, fpx);                        // street
  let curb = fband(x - 9.47, 0.08, fpx);
  let sw = fstep(7.6, x, fpx) - st;                   // sidewalk
  let path = fband(z, 0.7, fpz) * fstep(HX1, x, fpx) * (1.0 - fstep(7.6, x, fpx));
  let lawn = max(1.0 - st - sw - path, 0.0);
  let lf = litFrac(p.xz);
  // light: sky + moon + porch + window spill
  var light = ambient(n) * 0.9 * groundAO(lp) + MOONC * (ML.y * sh) + portalLight(p, n);
  let pl = vec3f(HX1 + 0.35, 2.55, 0.0) - lp;
  let d2 = dot(pl, pl);
  light += PORCH * (3.0 * pl.y * inverseSqrt(d2) / (d2 + 0.4));
  light += windowSpill(lp, cl, lf) + lampLight(lp, n);
  let joints = fband(fract(z / 1.6) - 0.5, 0.02, fpz / 1.6);
  let walkA = vec3f(0.36, 0.35, 0.33) * (1.0 - 0.3 * joints);
  let lawnA = vec3f(0.055, 0.08, 0.045) * (0.85 + 0.3 * noise2(lp.xz * 0.7));
  let roadA = vec3f(0.05, 0.05, 0.055);
  var c = (walkA * (sw + path) + lawnA * lawn + vec3f(0.5, 0.5, 0.48) * curb) * light;
  // wet asphalt: dim diffuse + traced reflection of the facades / sky + moon glare; puddles are mirrors, damp is rough
  let v = -rd;
  let wetN = fbm2(p.xz * 0.11 + vec2f(3.7, 1.9), 3);
  let lodR = smoothstep(0.15, 0.8, fa);
  let puddle = mix(smoothstep(0.48, 0.62, wetN), 0.35, lodR);
  let dry = mix(smoothstep(0.36, 0.26, wetN), 0.15, lodR);
  let rough = mix(mix(0.20, 0.03, puddle), 0.55, dry);
  // gentle ripples on the puddles
  let rq = p.xz * 1.7 + vec2f(F.time * 0.3, -F.time * 0.2);
  let rip = (vec2f(noise2(rq), noise2(rq + 7.3)) - 0.5) * (0.05 * puddle * (1.0 - lodR));
  let n2 = normalize(vec3f(rip.x, 1.0, rip.y));
  let refl = reflect(rd, n2);
  let fr = 0.03 + 0.97 * pow(1.0 - max(-rd.y, 0.0), 5.0);
  var rcol = vec3f(0.0);
  if (st > 0.01 && t < 320.0) {
    rcol = traceRefl(p + n * 0.02, refl, F.pxAngle * 2.0 + rough * 0.06);
    // rough reflection: pull toward a dim average of the surroundings
    let avg = mix(vec3f(0.05, 0.05, 0.08) + WARM * (0.12 * lf.x * lf.y), skyRefl(refl), smoothstep(0.1, 0.5, refl.y));
    rcol = mix(rcol, avg, smoothstep(0.03, 0.25, rough) * 0.75);
  } else {
    rcol = mix(WARM * (0.25 * lf.x * lf.y) + vec3f(0.05, 0.05, 0.08), skyRefl(refl), smoothstep(0.05, 0.45, refl.y));
  }
  var lsp = vec3f(0.0);
  if (st > 0.01) {
    let rl = min(max(rough, 0.10) + fa * 0.08, 0.6);
    for (var k = 0; k < 6; k++) {
      let lx = select(LPX, 26.0 - LPX, k >= 3);
      let lz = LPZ + 20.0 * f32(k % 3 - 1);
      let d = vec3f(lx, LPY, lz) - lp;
      let d2 = dot(d, d);
      lsp += LAMP * (LAMP_I * 0.35 * ggxSpec(n2, v, d * inverseSqrt(d2), rl, 0.03) / (d2 + 0.6));
    }
  }
  let cline = fband(x - 13.0, 0.07, fpx) * mix(fband(fract(z / 5.0 + 0.5) - 0.5, 0.25, fpz / 5.0), 0.5, smoothstep(0.3, 0.8, fpz / 5.0));
  let rA = mix(roadA * (1.0 + 0.5 * dry), vec3f(0.55, 0.54, 0.50), cline);
  let road = rA * light * (1.0 - 0.5 * puddle) + rcol * fr * mix(0.35, 0.9, puddle) * (1.0 - 0.7 * dry) + MOONC * (ggxSpec(n2, v, ML, max(rough, 0.08), 0.03) * sh) + lsp;
  c += road * max(st - curb, 0.0);
  return c;
}
// simplified facade radiance for secondary rays: plaster + filtered window emission + porch glow
fn wallApprox(lp: vec3f, ln: vec3f, nw: vec3f, fw: f32, cl: Cell, lf: vec2f) -> vec3f {
  var u = 0.0; var face = 0.0;
  if (abs(ln.x) > 0.5) { u = lp.z * ln.x; face = select(1.0, 0.0, ln.x > 0.0); }
  else { u = -(lp.x - HXC) * ln.z; face = select(3.0, 2.0, ln.z > 0.0); }
  let y = lp.y;
  let longSide = abs(ln.x) > 0.5;
  var uc = 0.0;
  if (longSide) { uc = clamp(round(u / 4.3), -1.0, 1.0) * 4.3; } else { uc = select(-2.1, 2.1, u > 0.0); }
  let fl = select(0.0, 1.0, y > 3.15);
  var yc = select(1.75, 4.55, fl > 0.5);
  var hw = 0.68; var hh = 0.86;
  let attic = !longSide && y > 6.6;
  if (attic) { uc = 0.0; yc = 8.05; hw = 0.45; hh = 0.55; }
  let isDoor = face == 0.0 && abs(uc) < 0.1 && fl < 0.5;
  let glass = fband(u - uc, hw, fw) * fband(y - yc, hh, fw) * select(1.0, 0.0, isDoor);
  let ws = winState(vec3f(cl.ix * 7.0 + face, cl.iz, uc * 3.0 + fl * 11.0 + select(0.0, 5.0, attic)), lf);
  var light = ambient(nw) * 0.85 + MOONC * (max(dot(nw, ML), 0.0) * 0.6);
  if (face == 0.0) {
    let pl = vec3f(HX1 + 0.35, 2.55, 0.0) - lp;
    let d2 = dot(pl, pl);
    light += PORCH * (3.0 * max(dot(ln, pl), 0.0) * inverseSqrt(d2) / (d2 + 0.4));
  }
  return mix(WALL_ALB * light, WARM * (WIN_I * 0.55 * ws.x), glass);
}
// mirror ray off the wet street through the lots (few cells), simplified shading, fogged
fn traceRefl(p: vec3f, r: vec3f, blur: f32) -> vec3f {
  var c = cellOf(p);
  var best = Hit(1e9, vec3f(0.0, 1.0, 0.0), -1);
  var cellH = c;
  let stx = select(-1.0, 1.0, r.x > 0.0);
  let stz = select(-1.0, 1.0, r.z > 0.0);
  let idx = 1.0 / max(abs(r.x), 1e-7);
  let idz = 1.0 / max(abs(r.z), 1e-7);
  var tx = ((c.ix + max(stx, 0.0)) * CXS - (p.x + XO)) * stx * idx;
  var tz = ((c.iz + max(stz, 0.0)) * CZS - p.z) * stz * idz;
  let tTop = (SLABTOP - (p.y - GY)) / max(r.y, 1e-4);
  for (var i = 0; i < 12; i++) {
    gSway = swayAt(c);
    hitLot(toLocal(p, c), vec3f(c.s * r.x, r.y, r.z), 0.02, &best);
    let tn = min(tx, tz);
    if (best.t <= tn) { cellH = c; break; }
    if (tn > tTop || tn > 220.0) { break; }
    if (tx < tz) { tx += CXS * idx; c.ix += stx; c.s = -c.s; } else { tz += CZS * idz; c.iz += stz; }
  }
  if (best.mat < 0 || best.t > 220.0) {
    let fgm = fogSeg(p, r, 0.0, 1e7, vec2f(1.0, 0.0));
    return background(p, r, 0.0) + moonDisc(r) * fgm.T;
  }
  let q = p + r * best.t;
  let lp = toLocal(q, cellH);
  let nw = vec3f(cellH.s * best.n.x, best.n.y, best.n.z);
  let fw = blur * best.t + 0.03;
  var col: vec3f;
  if (best.mat == 1) { col = wallApprox(lp, best.n, nw, fw, cellH, litFrac(q.xz)); }
  else if (best.mat == 2) { col = roofMean(nw, -r, 0.7); }
  else if (best.mat == 3) { col = vec3f(0.30, 0.13, 0.09) * ambient(nw); }
  else if (best.mat == 9) { let r = max(LGR, best.t * blur); col = LAMP * (LAMP_E * (LGR / r) * (LGR / r)); }
  else if (best.mat == 8) { col = vec3f(0.01); }
  else { col = vec3f(0.04, 0.08, 0.04) * ambient(nw); }
  let fg = fogSeg(p, r, 0.0, best.t, vec2f(1.0, 0.0));
  return col * fg.T + fg.ins;
}
fn groundAO(lp: vec3f) -> f32 {
  // distance to the house footprint
  let q = abs(vec2f(lp.x - HXC, lp.z)) - vec2f(HHW, HZ);
  let d = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
  return 0.5 + 0.5 * smoothstep(0.0, 2.5, d);
}
// warm light from the lit windows of the own house onto the ground
fn windowSpill(lp: vec3f, cl: Cell, lf: vec2f) -> vec3f {
  var e = 0.0;
  let rx = lp.x - HXC;
  if (abs(lp.z) < 9.0 && abs(rx) > HHW) {
    let side = sign(rx);
    let wx = HXC + side * HHW;
    for (var b = -1; b <= 1; b++) {
      let zc = f32(b) * 4.3;
      for (var f = 0; f < 2; f++) {
        if (side > 0.0 && b == 0 && f == 0) { continue; }
        let yc = select(1.75, 4.55, f == 1);
        let face = select(1.0, 0.0, side > 0.0);
        let s = winState(vec3f(cl.ix * 7.0 + face, cl.iz, zc * side * 3.0 + f32(f) * 11.0), lf).x;
        let d = vec3f(wx, yc, zc) - lp;
        let d2 = dot(d, d);
        let id = inverseSqrt(d2);
        e += s * (abs(d.x) * id) * (d.y * id) / (d2 + 1.0);
      }
    }
  }
  return WARM * (e * WIN_I * 2.6);
}

// ---------------- particles ----------------
// layout: [0,1600) porch bulbs on the lot lattice around the camera, [1600,3904) chimney smoke (4 puffs per chimney,
// identical phase on every lot), [3904,5404) fireflies over the lawns, [5404,6204) warm motes, 6204 shooting star
fn lotToWorld(ix: f32, iz: f32, l: vec3f) -> vec3f {
  let s = select(-1.0, 1.0, (ix - 2.0 * floor(ix * 0.5)) < 0.5);
  return vec3f(ix * CXS + 13.0 + s * l.x - XO, GY + l.y, iz * CZS + 10.0 + l.z);
}
fn partFogT(p: vec3f) -> f32 {
  let v = p - F.cam;
  let d = length(v);
  let od = fogOD(F.cam, v / max(d, 1e-4), 0.0, d);
  return exp(-(od.x + od.y));
}
fn dimParticle(id: u32) -> Particle {
  var p: Particle;
  p.alpha = 0.0; p.vel = vec3f(0.0); p.soft = 0.0; p.size = 0.0; p.col = vec3f(0.0); p.pos = F.cam;
  let cix = floor((F.cam.x + XO) / CXS);
  let ciz = floor(F.cam.z / CZS);
  if (id < 1600u) {
    // porch lamp bulbs
    let i = f32(id % 40u) - 19.5;
    let k = f32(id / 40u) - 19.5;
    let ix = cix + round(i);
    let iz = ciz + round(k);
    let w = lotToWorld(ix, iz, vec3f(HX1 + 0.32, 2.5, 0.0));
    let d = length(w - F.cam);
    let fade = 1.0 - smoothstep(240.0, 420.0, d);
    p.pos = w;
    p.size = 0.09;
    p.col = vec3f(1.0, 0.72, 0.42) * (16.0 * fade * partFogT(w));
    p.soft = 0.2;
    return p;
  }
  if (id < 3904u) {
    // chimney smoke: every chimney puffs in unison, drifting with the wind (8 overlapping puffs per chimney)
    let q = id - 1600u;
    let c = q / 8u;
    let pf = f32(q % 8u);
    let i = f32(c % 17u) - 8.0;
    let k = f32(c / 17u) - 8.0;
    if (c >= 288u) { return p; }
    let ix = cix + i;
    let iz = ciz + k;
    let top = lotToWorld(ix, iz, vec3f(HXC + 0.5 * (CHX0 + CHX1) + 2.0, CHY1 + 0.2, 0.5 * (CHZ0 + CHZ1)));
    let a = fract(F.time * 0.11 + pf * 0.125);
    let wind = vec3f(1.6, 0.0, -0.7);
    let curl = vec3f(sin(a * 7.0 + pf * 0.7 + F.time * 0.4), 0.4 * sin(a * 9.0 + pf), cos(a * 6.0 + pf * 1.3)) * (0.6 * a);
    let w = top + vec3f(0.0, 3.2 * sqrt(a), 0.0) + wind * (a * 8.0) + curl;
    let d = length(w - F.cam);
    let fade = (1.0 - smoothstep(110.0, 190.0, d)) * smoothstep(0.0, 0.1, a) * (1.0 - smoothstep(0.35, 1.0, a)) * smoothstep(4.0, 14.0, d);
    let T = partFogT(w);
    p.pos = w;
    p.size = 0.22 + 0.55 * a;
    p.vel = normalize(wind + vec3f(0.0, 0.5 * (1.0 - a), 0.0)) * (1.2 + 3.5 * a);
    // moonlit grey-blue puff, warmed from below while young; fogged toward the haze behind it
    let rad = vec3f(0.17, 0.18, 0.24) + vec3f(0.10, 0.06, 0.03) * (1.0 - a) + MOONC * (0.25 * max(dot(normalize(F.cam - w), -ML), 0.0));
    let al = 0.16 * fade * (1.0 - a);
    p.col = mix(hazeCol(normalize(w - F.cam)) * 0.9, rad, T) * al;
    p.alpha = al;
    p.soft = 0.0;
    return p;
  }
  let h = hash33(vec3f(f32(id), 3.0, 9.0));
  if (id < 5404u) {
    // fireflies low over the lawns around the camera
    let box = 140.0;
    let t = F.time;
    let drift = vec3f(sin(t * 0.23 + h.x * 9.0) * 3.0, 0.0, cos(t * 0.19 + h.z * 8.0) * 3.0);
    var w = F.cam + (fract((h * box + drift - F.cam) / box + 0.5) - 0.5) * box;
    w.y = GY + 0.4 + 2.2 * h.y + 0.5 * sin(t * 0.7 + h.x * 20.0);
    let d = length(w - F.cam);
    let fade = 1.0 - smoothstep(box * 0.3, box * 0.48, length(w.xz - F.cam.xz));
    let blink = smoothstep(0.55, 1.0, sin(t * (0.9 + 0.8 * h.z) + h.x * 50.0));
    p.pos = w;
    p.size = 0.045;
    p.col = vec3f(1.0, 0.85, 0.35) * (9.0 * blink * fade * partFogT(w));
    p.soft = 0.0;
    return p;
  }
  if (id < 6204u) {
    // warm motes drifting slowly around the camera
    let box = 60.0;
    let t = F.time;
    let drift = vec3f(sin(t * 0.13 + h.x * 9.0) * 2.0, t * (0.15 + 0.2 * h.y), cos(t * 0.11 + h.z * 8.0) * 2.0);
    let w = F.cam + (fract((h * box + drift - F.cam) / box + 0.5) - 0.5) * box;
    let fade = 1.0 - smoothstep(box * 0.25, box * 0.48, length(w - F.cam));
    p.pos = w;
    p.size = 0.02;
    p.col = vec3f(1.0, 0.8, 0.6) * (1.2 * fade * (0.5 + 0.5 * sin(t * 1.7 + h.x * 30.0)));
    return p;
  }
  if (id >= 6205u) {
    let q = id - 6205u;
    {
      // halo of the 20 x 20 nearest lamps
      let ix = cix + f32(q % 20u) - 9.5 + 0.5;
      let iz = ciz + f32(q / 20u) - 9.5 + 0.5;
      let w = lotToWorld(round(ix), round(iz), vec3f(LPX, LPY, LPZ));
      let d = length(w - F.cam);
      let fade = (1.0 - smoothstep(120.0, 200.0, d)) * smoothstep(3.0, 8.0, d);
      p.pos = w;
      p.size = 1.8;
      p.col = LAMP * (0.30 * fade * partFogT(w));
      return p;
    }
  }
  // shooting star: one every 11 s, high and far, quick
  let cyc = floor(F.time / 11.0);
  let ph = fract(F.time / 11.0);
  let hs = hash33(vec3f(cyc, 5.0, 1.0));
  let life = smoothstep(0.0, 0.02, ph) * (1.0 - smoothstep(0.05, 0.08, ph));
  let az = (hs.x - 0.5) * 2.4 + atan2(ML.x, ML.z);
  let el = 0.35 + 0.35 * hs.y;
  let dir0 = vec3f(sin(az) * cos(el), sin(el), cos(az) * cos(el));
  let mv = normalize(vec3f(cos(az + 1.4), -0.35, -sin(az + 1.4)));
  let w = F.cam + dir0 * 2500.0 + mv * (ph * 6000.0);
  p.pos = w;
  p.size = 2.2;
  p.vel = mv * 140.0;
  p.col = vec3f(0.85, 0.9, 1.0) * (14.0 * life);
  return p;
}
