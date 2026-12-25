// ---- multiple render targets, frag_depth, discard ---------------------------
struct FragOut {
  @location(0) color : vec4f,
  @location(1) aux : vec4f,
  @builtin(frag_depth) depth : f32,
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
fn fs(in : VOut) -> FragOut {
  let c = in.uv - vec2f(0.5);
  let r = length(c);
  if (r > 0.45 && fract(in.uv.x * 20.0) < 0.5) { discard; }
  var out : FragOut;
  out.color = vec4f(palette(r * 2.0, vec3f(0.5), vec3f(0.5), vec3f(1.0), vec3f(0.3, 0.2, 0.2)), 1.0);
  out.aux = vec4f(normalize(vec3f(c, 0.3)) * 0.5 + 0.5, f32(G.dim) / 8.0);
  out.depth = clamp(r * 1.2, 0.0, 1.0);
  return out;
}
