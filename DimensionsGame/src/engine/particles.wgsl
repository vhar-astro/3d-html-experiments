// ===== particles.wgsl — instanced camera-facing sprites (engine-owned) =====
// Drawn after TAA onto the post buffer, premultiplied blend: out = src + dst * (1 - src.a).
@group(0) @binding(1) var distTex: texture_2d<f32>;

struct PartV {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,                               // quad coords in radius units (x along the streak)
  @location(1) @interpolate(flat) col: vec3f,           // colour x energy
  @location(2) @interpolate(flat) prm: vec4f,           // distance to camera, size, soft, alpha
  @location(3) @interpolate(flat) ext: vec2f,           // streak half length (radius units), radius in px
}

@vertex fn vsPart(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> PartV {
  var o: PartV;
  let P = dimParticle(ii);
  let v = P.pos - F.cam;
  let z = dot(v, F.fwd);
  // particles do not follow the far-window lens (they are projected from the camera): faded out while it is on
  let lf = 1.0 - smoothstep(RIFT_LENS_ON, 1.05, riftLens());
  if (!(P.size > 0.0) || z < 0.05 || lf <= 0.0) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); return o; }
  let fp = z * F.pxAngle;                    // metres per pixel at that depth
  let rpx = P.size / fp;
  let rc = max(rpx, 1.3);                    // >= 1.3 px, energy conserving
  var energy = (rpx / rc) * (rpx / rc);
  let r = rc * fp;
  let sv = vec2f(dot(P.vel, F.right), dot(P.vel, F.up));
  let L = length(sv);
  let dir = select(vec2f(1.0, 0.0), sv / max(L, 1e-9), L > 1e-5);
  let hl = 0.5 * L / r;
  energy /= 1.0 + 1.674 * hl;                // gaussian capsule area / gaussian disc area
  let corner = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2.0 - 1.0;
  let lx = corner.x * (hl + 1.6);
  let ly = corner.y * 1.6;
  let off = (dir * lx + vec2f(-dir.y, dir.x) * ly) * r;
  let wp = v + F.right * off.x + F.up * off.y;
  o.pos = vec4f(dot(wp, F.right) / (F.tanFov * F.aspect), dot(wp, F.up) / F.tanFov, 0.0, max(dot(wp, F.fwd), 1e-3));
  o.uv = vec2f(lx, ly);
  o.col = P.col * (energy * lf);
  o.prm = vec4f(length(v), P.size, clamp(P.soft, 0.0, 1.0), max(P.alpha, 0.0) * lf);
  o.ext = vec2f(hl, rc);
  return o;
}

@fragment fn fsPart(i: PartV) -> @location(0) vec4f {
  let x = max(abs(i.uv.x) - i.ext.x, 0.0);
  let d = sqrt(x * x + i.uv.y * i.uv.y);
  let aa = 1.0 / i.ext.y;                    // one pixel in radius units
  // soft kernel minus its value at d = 1.6, renormalised: exactly 0 on that circle inside the quad (the bare gaussian is
  // still 0.36 % at the quad edge, a visible square on very bright sprites), changes any sprite by <= 0.36 % of its peak;
  // the hard disc keeps its own edge. 0.003575 = exp(-2.2 * 1.6^2)
  let soft = max(exp(-2.2 * d * d) - 0.003575, 0.0) * (1.0 / (1.0 - 0.003575));
  var cov = mix(soft, 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d), i.prm.z);
  let pix = i.pos.xy;
  let pd = i.prm.x;
  let sd = textureLoad(distTex, vec2i(pix), 0).x;
  cov *= clamp((sd - pd) / max(i.prm.y * 2.0, 0.05), 0.0, 1.0);
  let wi = i32(F.win);
  if (wi >= 0) {
    let h = riftPlane(wi, F.cam, rayDir(pix));
    var th = 0.0;
    if (h.x > 0.0 && h.x < pd) {
      let seed = F.portalCol[wi].w;
      let sdf = riftSdf(h.yz, seed);
      if (sdf < -RIFT_RIM) { th = riftThru(h.yz, sdf, riftOpen(wi), seed); }
    }
    cov *= select(1.0 - th, th, F.mode > 0.5);
  }
  if (cov <= 0.0) { discard; }
  return vec4f(i.col * cov, i.prm.w * cov);
}
