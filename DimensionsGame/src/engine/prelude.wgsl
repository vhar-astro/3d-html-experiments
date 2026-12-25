// ===== prelude.wgsl — shared vocabulary, prepended to every dimension + particle shader =====
// Coordinates: metres, +X right, +Y up, +Z forward (camera yaw 0 looks down +Z).
// Each dimension has its own local space; portal 0 (IN) sits at the origin, portal 1 (OUT) at cfg.out.

const PI: f32 = 3.14159265;
const TAU: f32 = 6.28318531;
const FAR: f32 = 1e5;

struct Frame {
  cam: vec3f, time: f32,          // camera position (local space of the dimension being rendered), animation clock (s)
  right: vec3f, tanFov: f32,      // unit basis; tanFov = tan(vertical half FOV)
  up: vec3f, aspect: f32,
  fwd: vec3f, pxAngle: f32,       // pxAngle: radians per pixel (footprint at distance t = t*pxAngle)
  res: vec2f, jitter: vec2f,      // backing resolution (px), TAA sub-pixel jitter (px)
  frame: f32, dt: f32, mode: f32, win: f32,   // frame counter (mod 4096), frame dt, 0 primary / 1 seen through a portal, window portal index (-1 none)
  quality: f32, dimId: f32, _p0: f32, _p1: f32,
  portal: array<vec4f, 2>,        // xyz centre (local), w openness 0..1   [0] = IN, [1] = OUT
  portalCol: array<vec4f, 2>,     // rgb signature colour of the dimension behind it, w = rift seed (engine)
}
@group(0) @binding(0) var<uniform> F: Frame;

// ---- the dimension contract (see src/dims/GUIDE.md) ----
struct Out { col: vec3f, trans: f32, dist: f32 }
struct Particle { pos: vec3f, size: f32, col: vec3f, alpha: f32, vel: vec3f, soft: f32 }

// ---- hashes (PCG3D, integer based; floats are hashed by bit pattern: pass ids / floor()ed cells) ----
fn pcg3(v0: vec3u) -> vec3u {
  var v = v0 * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
fn fbits(x: f32) -> u32 { return select(bitcast<u32>(x), 0u, x == 0.0); }
fn u2f(v: vec3u) -> vec3f { return vec3f(v >> vec3u(8u)) * (1.0 / 16777216.0); }
fn hash33(p: vec3f) -> vec3f { return u2f(pcg3(vec3u(fbits(p.x), fbits(p.y), fbits(p.z)))); }
fn hash31(p: vec3f) -> f32 { return hash33(p).x; }
fn hash22(p: vec2f) -> vec2f { return u2f(pcg3(vec3u(fbits(p.x), fbits(p.y), 0x2545F491u))).xy; }
fn hash21(p: vec2f) -> f32 { return hash22(p).x; }
fn hash11(p: f32) -> f32 { return u2f(pcg3(vec3u(fbits(p), 0x68E31DA4u, 0xB5297A4Du))).x; }
fn ihash2(i: vec2i) -> vec2f { return u2f(pcg3(vec3u(bitcast<vec2u>(i), 0x9E3779B9u))).xy; }
fn ihash3(i: vec3i) -> vec3f { return u2f(pcg3(bitcast<vec3u>(i))); }

// ---- gradient noise, output in [0,1] (mean 0.5) ----
fn ngrad2(i: vec2i, f: vec2f) -> f32 { return dot(normalize(ihash2(i) * 2.0 - 1.0 + 1e-6), f); }
fn noise2(p: vec2f) -> f32 {
  let i = vec2i(floor(p)); let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let v = mix(mix(ngrad2(i, f), ngrad2(i + vec2i(1, 0), f - vec2f(1.0, 0.0)), u.x),
              mix(ngrad2(i + vec2i(0, 1), f - vec2f(0.0, 1.0)), ngrad2(i + vec2i(1, 1), f - 1.0), u.x), u.y);
  return clamp(0.5 + 0.7071 * v, 0.0, 1.0);
}
fn ngrad3(i: vec3i, f: vec3f) -> f32 { return dot(normalize(ihash3(i) * 2.0 - 1.0 + 1e-6), f); }
fn noise3(p: vec3f) -> f32 {
  let i = vec3i(floor(p)); let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let a = mix(mix(ngrad3(i, f), ngrad3(i + vec3i(1, 0, 0), f - vec3f(1.0, 0.0, 0.0)), u.x),
              mix(ngrad3(i + vec3i(0, 1, 0), f - vec3f(0.0, 1.0, 0.0)), ngrad3(i + vec3i(1, 1, 0), f - vec3f(1.0, 1.0, 0.0)), u.x), u.y);
  let b = mix(mix(ngrad3(i + vec3i(0, 0, 1), f - vec3f(0.0, 0.0, 1.0)), ngrad3(i + vec3i(1, 0, 1), f - vec3f(1.0, 0.0, 1.0)), u.x),
              mix(ngrad3(i + vec3i(0, 1, 1), f - vec3f(0.0, 1.0, 1.0)), ngrad3(i + vec3i(1, 1, 1), f - 1.0), u.x), u.y);
  return clamp(0.5 + 0.5774 * mix(a, b, u.z), 0.0, 1.0);
}
// fractal sums in [0,1]; oct = octave count (keep small: cost is linear)
fn fbm2(p0: vec2f, oct: i32) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0; var n = 0.0;
  for (var i = 0; i < oct; i++) { s += a * noise2(p); n += a; p = mat2x2f(1.6, 1.2, -1.2, 1.6) * p + 17.13; a *= 0.5; }
  return s / n;
}
fn fbm3(p0: vec3f, oct: i32) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0; var n = 0.0;
  for (var i = 0; i < oct; i++) {
    s += a * noise3(p); n += a;
    p = mat3x3f(0.0, -1.6, -1.2, 1.6, 0.72, -0.96, 1.2, -0.96, 1.28) * p + 11.7; a *= 0.5;
  }
  return s / n;
}
// cellular: x = distance to nearest feature point, y = second nearest, z = id hash [0,1) of the nearest cell
fn voronoi2(p: vec2f) -> vec3f {
  let c = floor(p); let f = p - c;
  var d1 = 8.0; var d2 = 8.0; var id = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let g = vec2f(f32(x), f32(y));
      let h = ihash2(vec2i(c + g));
      let d = length(g + h - f);
      if (d < d1) { d2 = d1; d1 = d; id = h.x; } else if (d < d2) { d2 = d; }
    }
  }
  return vec3f(d1, d2, id);
}
fn rot2(a: f32) -> mat2x2f { let c = cos(a); let s = sin(a); return mat2x2f(c, s, -s, c); }

// ---- SDF primitives (centred at origin) ----
fn sdSphere(p: vec3f, r: f32) -> f32 { return length(p) - r; }
fn sdBox(p: vec3f, b: vec3f) -> f32 { let q = abs(p) - b; return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0); }
fn sdRoundBox(p: vec3f, b: vec3f, r: f32) -> f32 { return sdBox(p, b - r) - r; }
fn sdCapsule(p: vec3f, a: vec3f, b: vec3f, r: f32) -> f32 {
  let pa = p - a; let ba = b - a; let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}
// vertical (y) cylinder, half height h, radius r
fn sdCylinder(p: vec3f, h: f32, r: f32) -> f32 {
  let d = abs(vec2f(length(p.xz), p.y)) - vec2f(r, h);
  return min(max(d.x, d.y), 0.0) + length(max(d, vec2f(0.0)));
}
// torus in the xz plane: t.x major radius, t.y minor radius
fn sdTorus(p: vec3f, t: vec2f) -> f32 { return length(vec2f(length(p.xz) - t.x, p.y)) - t.y; }
// hexagonal prism along z: h.x apothem, h.y half length
fn sdHexPrism(p0: vec3f, h: vec2f) -> f32 {
  let k = vec3f(-0.8660254, 0.5, 0.57735);
  var p = abs(p0);
  let m = 2.0 * min(dot(k.xy, p.xy), 0.0);
  p = vec3f(p.xy - m * k.xy, p.z);
  let d = vec2f(length(p.xy - vec2f(clamp(p.x, -k.z * h.x, k.z * h.x), h.x)) * sign(p.y - h.x), p.z - h.y);
  return min(max(d.x, d.y), 0.0) + length(max(d, vec2f(0.0)));
}
fn smin(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
fn smax(a: f32, b: f32, k: f32) -> f32 { return -smin(-a, -b, k); }

// ---- misc ----
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
// per-pixel blue-ish noise in [0,1), different every frame (IGN + golden ratio); jitter march starts with it so TAA converges
fn dither(pix: vec2f) -> f32 {
  let ign = fract(52.9829189 * fract(dot(pix, vec2f(0.06711056, 0.00583715))));
  return fract(ign + F.frame * 0.61803399);
}
// smooth periodic rainbow (period 1): 0 red, ~0.33 green, ~0.67 blue
fn spectrum(x: f32) -> vec3f { return clamp(0.5 + 0.5 * cos(TAU * (x - vec3f(0.0, 0.333, 0.667))), vec3f(0.0), vec3f(1.0)); }
// thin-film interference colour (soap/oil film, n=1.33), normalised to [0,1]; 0 nm = black film.
// Multiply by a Fresnel term for physical intensity. cosTheta = |dot(n, view)|.
fn thinFilm(cosTheta: f32, thicknessNm: f32) -> vec3f {
  let ct = sqrt(max(1.0 - (1.0 - cosTheta * cosTheta) / 1.7689, 0.0));
  let opd = 2.66 * thicknessNm * ct;
  return 0.25 * (2.0 - cos(TAU * opd / vec3f(650.0, 545.0, 465.0)) - cos(TAU * opd / vec3f(610.0, 510.0, 435.0)));
}
// cheap unshadowed light emitted by both portals (multiply by albedo); n = surface normal
fn portalLight(p: vec3f, n: vec3f) -> vec3f {
  var c = vec3f(0.0);
  for (var j = 0; j < 2; j++) {
    let d = F.portal[j].xyz - p;
    let r2 = dot(d, d);
    let w = (0.55 + 0.45 * F.portal[j].w) * 500.0 / (r2 + 150.0);
    c += F.portalCol[j].rgb * (max(dot(n, d * inverseSqrt(r2 + 1e-6)), 0.0) * 0.85 + 0.15) * w;
  }
  return c;
}
// wraps p into the size-box centred on the camera (stateless infinite particle fields)
fn wrapNear(p: vec3f, size: f32) -> vec3f { return F.cam + (fract((p - F.cam) / size + 0.5) - 0.5) * size; }
// unjittered primary ray direction for a pixel position (pixel coords, y down; add F.jitter for TAA)
fn rayDir(pix: vec2f) -> vec3f {
  let n = vec2f(2.0 * pix.x / F.res.x - 1.0, 1.0 - 2.0 * pix.y / F.res.y);
  return normalize(F.fwd + F.right * (n.x * F.tanFov * F.aspect) + F.up * (n.y * F.tanFov));
}
fn nanTo0(v: vec3f) -> vec3f {
  let bad = (bitcast<vec3u>(v) & vec3u(0x7fffffffu)) >= vec3u(0x7f800000u);
  return select(v, vec3f(0.0), bad);
}
