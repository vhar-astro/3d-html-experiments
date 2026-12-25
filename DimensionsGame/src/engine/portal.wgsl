// ===== portal.wgsl — rift shape + shading (engine-owned; names rift* are reserved) =====
// A rift is a vesica ("almond") 18 m wide x 34 m tall in a z = const plane, centred on F.portal[j].xyz.
// riftSdf0 is mirrored exactly in main.js (camera crossing test) — keep them identical.

const RIFT_HW: f32 = 9.0;          // half width
const RIFT_HH: f32 = 17.0;         // half height
const RIFT_R: f32 = 20.5555556;    // circle radius   (r - d = HW, r^2 - d^2 = HH^2)
const RIFT_D: f32 = 11.5555556;    // circle offset
const RIFT_RIM: f32 = 0.45;        // opaque rim half band (>= contour noise amplitude 0.4)
const RIFT_FLOOR: f32 = 0.2;       // rift open code: [0, FLOOR] translucent veil, [FLOOR, 1] iris (= RIFT_FLOOR in main.js)
const RIFT_SEE_GAP: f32 = 0.95;    // see-through of the veil between the curtains ...
const RIFT_SEE_CUR: f32 = 0.75;    // ... and on the bright curtains

// Far-window lens of the secondary draw (main.js prepare): beyond LENS_D0 the destination is seen from a virtual eye
// on the line window centre -> camera at Dv < dist; then F.cam = that eye and F.pxAngle is scaled by s = dist / Dv
// (the footprint of a pixel in that view). riftLens() recovers s; it is 1 (+- float rounding) everywhere else.
const RIFT_LENS_ON: f32 = 1.000005;
fn riftLens() -> f32 { return F.pxAngle * F.res.y / (2.0 * F.tanFov); }
// rift open code of portal j (F._p0/_p1, written by main.js prepare()); F.portal[j].w stays the plain 170->50 m ramp
fn riftOpen(j: i32) -> f32 { return select(F._p0, F._p1, j == 1); }

fn riftSdf0(q: vec2f) -> f32 {
  let p = abs(q);
  if ((p.y - RIFT_HH) * RIFT_D > p.x * RIFT_HH) { return length(p - vec2f(0.0, RIFT_HH)); }
  return length(p + vec2f(RIFT_D, 0.0)) - RIFT_R;
}
// clean shape + animated contour noise (|noise| <= 0.4 m)
fn riftSdf(q: vec2f, seed: f32) -> f32 {
  let t = F.time;
  let n = (noise2(q * 0.32 + vec2f(seed * 7.31, t * 0.35)) - 0.5) * 0.5
        + (noise2(q * 1.15 + vec2f(t * 0.6, seed * 3.7 - t * 0.4)) - 0.5) * 0.3;
  return riftSdf0(q) + n;
}
// ray / portal-plane hit: (t, q.x, q.y); t = -1 when parallel or out of the bounding box
fn riftPlane(j: i32, ro: vec3f, rd: vec3f) -> vec3f {
  let P = F.portal[j].xyz;
  if (abs(rd.z) < 1e-7) { return vec3f(-1.0, 0.0, 0.0); }
  let t = (P.z - ro.z) / rd.z;
  let q = ro.xy + rd.xy * t - P.xy;
  if (abs(q.x) > 60.0 || abs(q.y) > 70.0) { return vec3f(-1.0, q); }
  return vec3f(t, q);
}
// iris density 0..1 opening from the centre; io <= 0 -> exactly 1, io == 1 -> exactly 0
fn riftIrisD(q: vec2f, sdf: f32, io: f32, seed: f32) -> f32 {
  if (io <= 0.0) { return 1.0; }
  let u = clamp(-sdf / RIFT_HW, 0.0, 1.0);
  let x = (1.0 - u) + 0.3 * (noise2(q * vec2f(0.35, 0.185) + vec2f(seed * 5.1, F.time * 0.15)) - 0.5);
  let rho = io * 1.75 - 0.3;
  return smoothstep(rho - 0.22, rho, x);
}
// swirling aurora curtains of the veil: (cur 0..1, n1, n2, r) - shared by riftIris (see-through) and riftShade (emission)
fn riftSwirl(q: vec2f, seed: f32) -> vec4f {
  let time = F.time;
  let qn = q * vec2f(1.0, RIFT_HW / RIFT_HH);
  let r = length(qn);
  let sw = atan2(qn.y, qn.x) + 2.2 * log(r * 0.12 + 0.08) - time * 0.25 + seed;
  let p3 = vec3f(cos(sw) * 2.2, sin(sw) * 2.2, r * 0.32 - time * 0.3 + seed * 3.3);
  let n1 = noise3(p3);
  let n2 = noise3(p3 * 2.1 + vec3f(5.2, 1.3, time * 0.2));
  return vec4f(smoothstep(0.3, 0.8, n1 * 0.75 + n2 * 0.4), n1, n2, r);
}
// veil opacity factor: 1 at open = 0; from open = FLOOR on, translucent between the curtains (no hole), one level for
// every open >= FLOOR so the see-through only grows on approach (the iris then opens a clear hole)
fn riftVeil(open: f32, cur: f32) -> f32 { return 1.0 - mix(RIFT_SEE_GAP, RIFT_SEE_CUR, cur) * clamp(open / RIFT_FLOOR, 0.0, 1.0); }
fn riftIo(open: f32) -> f32 { return (open - RIFT_FLOOR) / (1.0 - RIFT_FLOOR); }
// veil density 0..1 (1 = opaque veil). open <= 0 -> exactly 1; open == 1 -> exactly 0
fn riftIris(q: vec2f, sdf: f32, open: f32, seed: f32) -> f32 {
  if (open <= 0.0) { return 1.0; }
  return riftVeil(open, riftSwirl(q, seed).x) * riftIrisD(q, sdf, riftIo(open), seed);
}
// see-through factor of a point inside the contour (0 in the rim band). For -sdf > RIFT_RIM it is > 0 exactly when
// open > 0 (the veil factor is < 1 for any open > 0), which dim.wgsl uses as its cheap discard test.
fn riftThru(q: vec2f, sdf: f32, open: f32, seed: f32) -> f32 {
  return (1.0 - riftIris(q, sdf, open, seed)) * smoothstep(RIFT_RIM, 2.0 * RIFT_RIM, -sdf);
}
fn riftHue(q: vec2f, col: vec3f, seed: f32) -> vec3f {
  let a = atan2(q.y * (RIFT_HW / RIFT_HH), q.x);
  return mix(spectrum(a / TAU * 2.0 + F.time * 0.05 + seed * 0.13), col, 0.45);
}
// filament + rim glow, symmetric around the contour; fp = world footprint of one pixel on the plane;
// wash scales only the wide glows (the thin filament core is never dimmed)
fn riftRim(q: vec2f, sdf: f32, col: vec3f, fp: f32, seed: f32, wash: f32) -> vec3f {
  let t = F.time;
  let s = sdf + (noise2(q * 3.0 + vec2f(t * 2.7, seed - t * 1.9)) - 0.5) * 0.12;
  let w = max(0.035, fp * 0.7);
  let flick = 0.45 + 1.1 * noise2(q * 0.7 + vec2f(-t * 1.3, t * 0.9 + seed * 2.0));
  let core = 30.0 * (0.035 / w) * exp(-s * s / (w * w)) * flick;
  let hue = riftHue(q, col, seed);
  let a = abs(sdf);
  return core * mix(vec3f(1.0), hue, 0.12)
       + (mix(vec3f(1.0), hue, 0.6) * (2.0 * exp(-a / max(0.35, fp))) + hue * (0.9 * exp(-a / 2.5))) * wash;
}
// proximity fades of the wide glows (dz = camera distance to the rift plane): 1 from afar; inside the contour 0.22 in
// the last 15 m (no full-frame tint on arrival), outside (halo over the departing world) gentler, 0.45 at the plane
fn riftWashIn(dz: f32) -> f32 { return mix(0.22, 1.0, smoothstep(15.0, 40.0, abs(dz))); }
fn riftWashOut(dz: f32) -> f32 { return mix(0.45, 1.0, smoothstep(10.0, 60.0, abs(dz))); }
// additive halo outside the contour (sdf >= 0); t = ray distance to the plane, dz = camera distance to the plane
fn riftHalo(q: vec2f, sdf: f32, col: vec3f, t: f32, fp: f32, seed: f32, dz: f32) -> vec3f {
  let hue = riftHue(q, col, seed);
  let w = riftWashOut(dz);
  return (riftRim(q, sdf, col, fp, seed, w) + hue * (0.35 * exp(-sdf / 9.0) * w)) * exp(-t / 700.0);
}
// halo hl composited over the scene colour bg. On a bright background the additive halo has no headroom (the tone curve
// is flat near white), so there it also tints what is behind with its own saturated colour (n^2, max channel 1),
// weighted by the halo strength; keyed (riftHaloKey) on the scene luminance before any halo, exactly bg + hl on dark scenes
fn riftHaloKey(bg: vec3f) -> f32 { return smoothstep(0.25, 0.55, luma(bg)); }
fn riftHaloOver(bg: vec3f, k: f32, hl: vec3f) -> vec3f {
  if (k <= 0.0) { return bg + hl; }
  let mx = max(max(hl.r, hl.g), hl.b);
  let n = hl / max(mx, 1e-6);
  return bg * mix(vec3f(1.0), n * n, k * mx / (mx + 0.25)) + hl;
}
// refractive ripple for the secondary ray; exactly 0 when the camera is on the portal plane (dz = cam.z - portal.z)
fn riftRipple(q: vec2f, sdf: f32, dz: f32, seed: f32) -> vec3f {
  let u = clamp(-sdf / RIFT_HW, 0.0, 1.0);
  let a = 0.012 * exp(-u * 5.0) * smoothstep(0.0, 6.0, abs(dz));
  let t = F.time;
  return vec3f(noise2(q * 0.6 + vec2f(t * 0.7, seed)) - 0.5, noise2(q * 0.6 + vec2f(seed + 9.1, -t * 0.6)) - 0.5, 0.0) * a;
}
struct Rift { emission: vec3f, thru: f32 }
// shading of a point inside the contour (sdf < 0): veil / iris / film / rim. col = destination colour.
fn riftShade(q: vec2f, sdf: f32, open: f32, col: vec3f, t: f32, rd: vec3f, seed: f32, dz: f32) -> Rift {
  let time = F.time;
  let fp = t * F.pxAngle / max(abs(rd.z), 0.2);
  // swirl only where a veil remains (keeps register pressure of the dimension shaders down: +4 ms on cells otherwise)
  let di = riftIrisD(q, sdf, riftIo(open), seed);
  var dens = 0.0;
  var swl = vec4f(0.0);
  var vd = 1.0;
  if (di > 0.0) {
    swl = riftSwirl(q, seed);
    vd = select(riftVeil(open, swl.x), 1.0, open <= 0.0);
    dens = vd * di;                                        // == riftIris(q, sdf, open, seed)
  }
  let thru = (1.0 - dens) * smoothstep(RIFT_RIM, 2.0 * RIFT_RIM, -sdf);
  // full glow in the band where thru still ramps up (else a dark outline near the plane), washed level from 5 RIM in
  let wash = mix(1.0, riftWashIn(dz), smoothstep(2.0 * RIFT_RIM, 5.0 * RIFT_RIM, -sdf));
  let u = clamp(-sdf / RIFT_HW, 0.0, 1.0);
  // everything that is not the opaque rim band fades to exactly zero when the camera is on the plane
  let fz = smoothstep(0.0, 6.0, abs(dz));
  var e = riftRim(q, sdf, col, fp, seed, wash) * mix(1.0, fz, smoothstep(2.0 * RIFT_RIM, 4.0 * RIFT_RIM, -sdf));
  if (dens > 0.0) {
    // aurora / oil-film curtains spiralling inward
    let cur = swl.x; let n1 = swl.y; let n2 = swl.z; let r = swl.w;
    let film = thinFilm(0.5 + 0.5 * n2, 300.0 + 500.0 * n1);
    let base = mix(col, film * 1.4, 0.35);
    let veil = base * (0.3 + 2.4 * cur * cur) * (0.55 + 0.9 * u) + col * (1.6 * exp(-r * 0.4));
    e += veil * dens + (col + 0.6) * (vd * di * (1.0 - di) * 6.0);   // iris-edge glow (vd = 1 when opaque)
  }
  // faint thin-film shimmer near the rim of an open rift; zero on the crossing frame
  e += thinFilm(abs(rd.z), 380.0 + 260.0 * noise2(q * 0.25 + time * 0.1)) * (0.35 * exp(-u * 7.0) * (1.0 - dens) * fz * wash);
  return Rift(e, thru);
}
