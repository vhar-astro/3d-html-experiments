// ---- dimension A: crystal-ish -------------------------------------------
fn field(p : vec3f) -> f32 {
  var q = p;
  q.xz = rot2(0.3) * q.xz;
  let cell = floor(q.xz * 0.5);
  let local = fract(q.xz * 0.5) - 0.5;
  let h = 0.4 + 1.2 * hash21(cell);
  let dist = max(abs(local.x) + abs(local.y) * 0.8, abs(q.y - h) - h) - 0.1;
  return min(dist, q.y + 0.2);
}

fn shade(h : Hit) -> vec3f {
  let col = palette(h.dist * 0.2 + fbm(h.pos.xz), vec3f(0.5), vec3f(0.5), vec3f(1.0, 0.7, 0.4), vec3f(0.0, 0.15, 0.2));
  return col * G.tint * (0.4 + 0.6 * noise(h.pos.xy * 3.0));
}
