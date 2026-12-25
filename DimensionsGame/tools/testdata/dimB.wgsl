// ---- dimension B: bubbles-ish (same function names as dimA!) ------------
fn bonus(k : f32) -> f32 { return sin(k * 7.0) * 0.5 + 0.5; }

fn field(p : vec3f) -> f32 {
  var q = p;
  var best = 1e9;
  for (var i = 0; i < 4; i++) {
    let fi = f32(i);
    let c = vec3f(sin(G.time * 0.3 + fi), cos(G.time * 0.2 + fi * 1.7), 2.0 + fi * 0.8);
    let dist = length(q - c) - (0.5 + 0.1 * bonus(fi));
    best = min(best, dist);
  }
  return best;
}

fn shade(h : Hit) -> vec3f {
  let n = normalize(h.pos - vec3f(0.0, 0.0, 3.0));
  let fres = pow(1.0 - abs(n.z), 3.0);
  return palette(fres + h.pos.y * 0.3, vec3f(0.5), vec3f(0.5), vec3f(1.0), vec3f(0.0, 0.33, 0.67)) * (0.3 + fres);
}
