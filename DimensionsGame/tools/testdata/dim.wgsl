// ---- dimension entry (fullscreen raymarch) --------------------------------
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
  let uv = (in.uv - 0.5) * vec2f(G.aspect, 1.0);
  let rd = normalize(vec3f(uv * G.fov, 1.0));
  var ro = G.cam;
  var t = 0.0;
  var hit : Hit;
  hit.id = -1;
  for (var i = 0; i < 48; i++) {
    let p = warp(ro + rd * t, G.dim);
    let d = field(p);
    if (d < 0.002) {
      hit.dist = t;
      hit.pos = p;
      hit.id = i;
      break;
    }
    if (t > 30.0) { break; }
    t += d * 0.9;
  }
  var col = vec3f(0.02, 0.03, 0.06) + 0.1 * fbm(in.uv * 4.0 + G.time * 0.05);
  if (hit.id >= 0) {
    hit.col = shade(hit);
    col = mix(hit.col, col, 1.0 - exp(-t * 0.08));
  }
  col += portalMask(in.uv, vec2f(0.5, 0.5), 0.3) * vec3f(0.6, 0.3, 1.0);
  col += vec3f(glint(in.uv, 3.0));
  return vec4f(tonemap(col), 1.0);
}
