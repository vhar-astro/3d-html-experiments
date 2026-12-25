// ---- instanced particles ---------------------------------------------------
struct PIn {
  @builtin(vertex_index) vi : u32,
  @builtin(instance_index) ii : u32,
}
struct POut {
  @builtin(position) pos : vec4f,
  @location(0) local : vec2f,
  @location(1) @interpolate(flat) tint : vec3f,
  @location(2) life : f32,
}

@vertex
fn vs(in : PIn) -> POut {
  let p = data[in.ii % 64u];
  let corner = CORNERS[in.vi];
  var o : POut;
  let size = 0.02 + 0.03 * p.w;
  let center = (p.xy * 2.0 - 1.0) * 0.9 + vec2f(sin(G.time + p.z * 6.0), cos(G.time * 0.7 + p.z * 5.0)) * 0.05;
  o.pos = vec4f(center + corner * size * vec2f(1.0 / G.aspect, 1.0), 0.0, 1.0);
  o.local = corner;
  o.tint = palette(p.z, vec3f(0.6), vec3f(0.4), vec3f(1.0), vec3f(0.0, 0.1, 0.2)) * G.tint;
  o.life = fract(p.w * 9.0 + G.time * 0.1);
  return o;
}

@fragment
fn fs(in : POut) -> @location(0) vec4f {
  let r = length(in.local);
  if (r > 1.0) { discard; }
  let a = (1.0 - r * r) * in.life;
  return vec4f(in.tint * a, a);
}
