// ---- post pass: stands alone (no prelude) ----------------------------------
struct PostU {
  time : f32,
  aspect : f32,
  mode : u32,
  seed : u32,
}
@group(0) @binding(0) var<uniform> U : PostU;
@group(0) @binding(1) var samp : sampler;
@group(0) @binding(2) var src : texture_2d<f32>;

struct Out { @builtin(position) pos : vec4f, @location(0) uv : vec2f }

@vertex
fn vs(@builtin(vertex_index) vi : u32) -> Out {
  var o : Out;
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  o.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  o.uv = vec2f(p.x, 1.0 - p.y);
  return o;
}

fn vignette(uv : vec2f) -> f32 {
  let d = uv - 0.5;
  return 1.0 - dot(d, d) * 1.1;
}

@fragment
fn fs(in : Out) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(src));
  let off = (in.uv - 0.5) * 0.02;
  var col = vec3f(
    textureSampleLevel(src, samp, in.uv + off, 0.0).r,
    textureSampleLevel(src, samp, in.uv, 0.0).g,
    textureSampleLevel(src, samp, in.uv - off, 0.0).b);
  let texel = textureLoad(src, vec2i(in.uv * size) % vec2i(4, 4), 0);
  col = mix(col, texel.rgb, 0.25);
  col *= vignette(in.uv);
  let g = fract(sin(dot(in.pos.xy + f32(U.seed), vec2f(12.9898, 78.233))) * 43758.5453);
  col += (g - 0.5) / 255.0;
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
