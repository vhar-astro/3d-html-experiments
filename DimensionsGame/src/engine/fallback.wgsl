// ===== fallback.wgsl — stand-in for a dimension whose shader failed to compile (engine-owned) =====
fn dimRender(ro: vec3f, rd: vec3f, tMin: f32, tMax: f32, pix: vec2f) -> Out {
  var o: Out;
  o.col = vec3f(0.22, 0.04, 0.18) * (0.6 + 0.4 * rd.y);
  o.dist = FAR;
  if (tMax < FAR) { o.col = vec3f(0.0); o.trans = 1.0; o.dist = tMax; }
  return o;
}
fn dimParticle(id: u32) -> Particle { var p: Particle; return p; }
