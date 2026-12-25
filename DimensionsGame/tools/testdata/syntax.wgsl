// ---- syntax torture: loops, switch, compound ops, bit ops, unary minus ------
struct Light {
  pos : vec3f,
  col : vec3f,
  dist : f32,
  kind : u32,
}

const LEVELS = array<f32, 4>(0.0, 0.25, 0.5, 1.0);
const MASK : u32 = 0xF0F0u;

fn pick(i : u32) -> f32 {
  var a = array<f32, 4>(1.0, 2.0, 3.0, 4.0);
  return a[i & 3u];
}

fn bits(x : u32) -> u32 {
  var v = x;
  v ^= v >> 3u;
  v = (v << 5u) | (v >> 27u);
  v &= ~MASK | 0x0Fu;
  v += 1u;
  return v ^ (v >> 16u);
}

fn spiral(uv : vec2f) -> f32 {
  var acc = 0.0;
  var n : i32 = 0;
  for (var i = 0; i < 6; i++) {
    for (var j = 6; j > 0; j--) {
      if ((i + j) % 3 == 0) { continue; }
      if (i * j > 20) { break; }
      acc += f32(i - -j) * 0.01;
      n++;
    }
  }
  n--;
  let b = acc - -0.5;
  return fract(b * 0.37 + f32(n) * 0.002 + uv.x * uv.y);
}

fn classify(v : f32, m : vec2f) -> vec3f {
  let lo = v < 0.3;
  let hi = v >= 0.7;
  let mid = ((v > 0.3) && (v <= 0.7)) || (m.x != m.y);
  var c = vec3f(0.0);
  if (lo) { c.x = 1.0; } else if (hi) { c.y = 1.0; } else { c.z = select(0.25, 1.0, mid); }
  return c;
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
  let uv = in.uv;
  var L : Light;
  L.pos = vec3f(uv, 0.5);
  L.col = vec3f(0.9, 0.5, 0.2);
  L.dist = length(L.pos.xy - 0.5);
  L.kind = u32(uv.x * 8.0) & 3u;

  var col = vec3f(0.0);
  switch (L.kind) {
    case 0u: { col = L.col; }
    case 1u: { col = L.col.zyx; }
    case 2u: { col = L.col.bgr * 0.5 + L.col.rrg * 0.5; }
    default: { col = vec3f(L.dist); }
  }
  let grid = array<vec4f, 2>(vec4f(1.0, 0.5, 0.25, 1.0), vec4f(0.1, 0.2, 0.3, 1.0));
  let sel = i32(uv.y * 2.0) & 1;
  col = col * grid[sel].xyz + classify(fract(uv.x * 3.0), uv) * 0.3;
  let m = mat2x2f(1.0, 0.2, -0.2, 1.0);
  let w = m * (uv - 0.5);
  col += vec3f(w * 0.3, pick(u32(uv.x * 16.0)) * 0.05);
  col += f32(bits(u32(uv.x * 255.0) + u32(uv.y * 255.0) * 256u) & 255u) / 1020.0;
  col += LEVELS[u32(uv.y * 4.0) & 3u] * 0.1 + spiral(uv);
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}
