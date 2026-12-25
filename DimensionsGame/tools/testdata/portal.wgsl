// ---- portal helpers shared by every dimension ---------------------------
fn portalMask(uv : vec2f, center : vec2f, radius : f32) -> f32 {
  let d = length((uv - center) * vec2f(G.aspect, 1.0));
  let ring = smoothstep(radius, radius - 0.02, d) - smoothstep(radius - 0.02, radius - 0.06, d);
  return clamp(ring + 0.15 * smoothstep(radius, 0.0, d), 0.0, 1.0);
}

fn warp(p : vec3f, which : u32) -> vec3f {
  var q = p;
  switch (which) {
    case 0u: { q = vec3f(q.x, q.y + sin(q.x * 2.0 + G.time) * 0.1, q.z); }
    case 1u, 2u: { q.xz = rot2(G.time * 0.1) * q.xz; }
    case 3u: {
      q.x += 0.1 * sin(q.z * 3.0);
      q.z += 0.1 * cos(q.x * 3.0);
    }
    default: { q = q * 1.0001; }
  }
  return q;
}

fn glint(uv : vec2f, seed : f32) -> f32 {
  let cell = floor(uv * 24.0);
  let h = hash21(cell + seed);
  let f = fract(uv * 24.0) - 0.5;
  return step(0.93, h) * smoothstep(0.35, 0.0, length(f)) * (0.5 + 0.5 * sin(G.time * 3.0 + h * 40.0));
}
