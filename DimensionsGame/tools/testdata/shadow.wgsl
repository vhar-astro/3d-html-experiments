// ---- shadowing, member names equal to locals / params / functions -----------
struct Body {
  pos : vec2f,
  col : vec3f,
  dist : f32,
  radius : f32,
}

fn dist(a : vec2f, b : vec2f) -> f32 { return length(a - b); }
fn col(t : f32) -> vec3f { return vec3f(t, 1.0 - t, 0.5 * t); }

fn body_at(i : i32) -> Body {
  var b : Body;
  let fi = f32(i);
  b.pos = vec2f(0.5 + 0.3 * cos(fi * 2.1), 0.5 + 0.3 * sin(fi * 2.1));
  b.col = col(fi * 0.3);
  b.dist = 0.0;
  b.radius = 0.12 + 0.02 * fi;
  return b;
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
  let pos = in.uv;
  var acc = vec3f(0.02);
  var x = 0.25;
  for (var i = 0; i < 5; i++) {
    var b = body_at(i);
    b.dist = dist(pos, b.pos);
    let col = b.col * smoothstep(b.radius, b.radius * 0.5, b.dist);
    {
      let x = col.x;            // shadows outer x (a f32) with another f32
      var pos = vec2f(x);       // shadows outer pos
      pos += 0.0;
      acc += col * (1.0 + pos.x * 0.0);
    }
    x += 0.01 * col.y;
  }
  acc += vec3f(x * 0.1);
  return vec4f(acc, 1.0);
}
