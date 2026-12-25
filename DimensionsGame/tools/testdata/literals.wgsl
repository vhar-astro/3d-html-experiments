// ---- numeric literal forms --------------------------------------------------
const K1 = 0x9E3779B9u;
const K2 : i32 = 0x1F;
const K3 = 10i;
const K4 : u32 = 255u;
const F1 = 0.50;
const F2 = 1.0;
const F3 = .25;
const F4 = 3.;
const F5 = 1e-1;
const F6 = 2.5e+0;
const F7 = 1.0e1;
const F8 = 0.0;
const F9 = 100.0;
const F10 = 1.50f;
const F11 = 0.75f;
const F12 = 1f;
const F13 = 0x1p-2;
const F14 = 12.340e-1;

fn mix_bits(h : u32) -> u32 {
  var x = h * K1;
  x ^= x >> 15u;
  x *= 0x2C1B3C6Du;
  x ^= x >> 12u;
  return x;
}

@vertex
fn vs(@builtin(vertex_index) vi : u32) -> VOut {
  var o : VOut;
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  o.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  o.uv = p;
  return o;
}

@fragment
fn fs(in : VOut) -> @location(0) vec4f {
  let n = mix_bits(u32(in.uv.x * 64.0) + u32(in.uv.y * 64.0) * 64u);
  let a = f32(n & 255u) / 255.0;
  let b = f32((n >> 8u) & K4) * 0.0039215686;
  let c = f32(K2 + K3) * 0.01;
  var v = vec3f(a, b, c);
  v = v * F1 + vec3f(F3, F4 * 0.1, F5) + vec3f(F6, F7, F8) * 0.01;
  v = v / (1.0 + F9 * 0.001) * F10 * F11 * F12;
  v += F13 + F14 * 0.05;
  return vec4f(clamp(v, vec3f(0.), vec3f(1.)), 1.);
}
