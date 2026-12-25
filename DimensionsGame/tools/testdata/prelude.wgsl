// ---- shared prelude: globals, bindings and helpers ----------------------
/* block comment /* nested */ still a comment */
struct Globals {
  time   : f32,
  aspect : f32,
  dim    : u32,
  seed   : u32,
  cam    : vec3f,   // vec3f followed by f32 packs into one 16-byte slot
  fov    : f32,
  tint   : vec3f,
  _pad   : f32,
  lights : array<vec4f, 4>,
  rot    : mat2x2f,
}

struct VOut {
  @builtin(position) pos : vec4f,
  @location(0) uv : vec2f,
}

struct Hit {
  dist : f32,
  pos  : vec3f,
  col  : vec3f,
  id   : i32,
}

@group(0) @binding(0) var<uniform> G : Globals;
@group(0) @binding(1) var smp : sampler;
@group(0) @binding(2) var tex : texture_2d<f32>;
@group(0) @binding(3) var<storage, read> data : array<vec4f>;

const PI : f32 = 3.14159265;
const TAU = 6.28318530;
const CORNERS = array<vec2f, 4>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, 1.0));

fn rot2(a : f32) -> mat2x2f {
  let c = cos(a);
  let s = sin(a);
  return mat2x2f(c, s, -s, c);
}

fn hash21(p : vec2f) -> f32 {
  var q = fract(p * vec2f(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}

fn hash31(p : vec3f) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.zyx + 31.32);
  return fract((q.x + q.y) * q.z);
}

fn noise(p : vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2f(1.0, 0.0));
  let c = hash21(i + vec2f(0.0, 1.0));
  let d = hash21(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbm(p : vec2f) -> f32 {
  var sum = 0.0;
  var amp = 0.5;
  var q = p;
  for (var i = 0; i < 5; i++) {
    sum += amp * noise(q);
    q = rot2(0.5) * q * 2.02 + vec2f(3.1, 1.7);
    amp *= 0.5;
  }
  return sum;
}

fn palette(t : f32, a : vec3f, b : vec3f, c : vec3f, d : vec3f) -> vec3f {
  return a + b * cos(TAU * (c * t + d));
}

fn tonemap(x : vec3f) -> vec3f {
  let a = 2.51; let b = 0.03; let c = 2.43; let d = 0.59; let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}
