// ---- texture builtins, select, dimension queries ----------------------------
fn sample_ring(uv : vec2f, radius : f32) -> vec3f {
  var acc = vec3f(0.0);
  for (var k = 0; k < 8; k++) {
    let ang = f32(k) * 0.785398;
    let off = vec2f(cos(ang), sin(ang)) * radius;
    acc += textureSampleLevel(tex, smp, uv + off, 0.0).rgb;
  }
  return acc / 8.0;
}

fn fetch(px : vec2i) -> vec4f {
  let dims = vec2i(textureDimensions(tex));
  let clamped = clamp(px, vec2i(0), dims - vec2i(1));
  return textureLoad(tex, clamped, 0);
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
  let dim = vec2f(textureDimensions(tex, 0));
  let pix = vec2i(in.uv * dim * 1.5);
  let near = fetch(pix);
  let far = sample_ring(in.uv, 0.03 + 0.02 * sin(G.time));
  let pick = select(near.rgb, far, in.uv.x > 0.5);
  let both = select(vec3f(0.0), vec3f(1.0), vec3<bool>(in.uv.y > 0.5, in.uv.x > 0.25, in.uv.y > 0.75));
  let packed = pack4x8unorm(vec4f(pick, 1.0));
  let un = unpack4x8unorm(packed).xyz;
  return vec4f(mix(un, both, 0.2) * G.tint, 1.0);
}
