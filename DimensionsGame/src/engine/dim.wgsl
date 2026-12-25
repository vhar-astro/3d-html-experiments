// ===== dim.wgsl — scene pass entry points (engine-owned). Single call site of dimRender. =====
// mode 0 (primary): renders the current dimension; pixels that look through the open portal get
//   alpha = see-through, frag_depth 0.9 so the secondary draw can land on them.
// mode 1 (secondary): renders the destination dimension only where the ray passes the window aperture.
// Register pressure: nothing but the fragment position is kept alive across the (inlined) dimRender call; the ray,
// the portal cut and the halo hits are recomputed after it (same math -> same values). Every scalar carried over
// the call counts against each dimension's register budget (SIMD16 -> SIMD8 -> spills on Intel).

struct SceneOut {
  @location(0) col: vec4f,
  @location(1) dist: f32,
  @builtin(frag_depth) depth: f32,
}

@vertex fn vsMain(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

struct SceneRay { ro: vec3f, rd: vec3f, tMin: f32 }
// camera ray of this pixel; secondary: refracted, starting on the window plane (discards outside the window aperture)
fn sceneRay(pix: vec2f) -> SceneRay {
  var r = SceneRay(F.cam, rayDir(pix + F.jitter), 0.0);
  if (F.mode > 0.5) {
    let wi = i32(F.win);
    // far window: F.cam is the virtual eye (portal.wgsl riftLens); the aperture is still found from the real camera
    let lens = riftLens() > RIFT_LENS_ON;
    if (lens) {                                           // inverse of main.js: camera angle = eye angle * s, dist = Dv * s
      let e = F.cam - F.portal[wi].xyz;
      let rho = length(e.xy);
      let th = atan2(rho, abs(e.z)) * riftLens();
      let dxy = select(vec2f(0.0), e.xy / rho, rho > 1e-6);
      r.ro = F.portal[wi].xyz + vec3f(dxy * sin(th), select(cos(th), -cos(th), e.z < 0.0)) * (length(e) * riftLens());
    }
    let h = riftPlane(wi, r.ro, r.rd);
    if (h.x <= 0.0) { discard; }
    let seed = F.portalCol[wi].w;
    let sdf = riftSdf(h.yz, seed);
    if (sdf >= -RIFT_RIM) { discard; }
    if (riftOpen(wi) <= 0.0) { discard; }                 // == riftThru(...) <= 0 here (see portal.wgsl), without its cost
    let hit = r.ro + r.rd * h.x;
    var d = r.rd; var tm = h.x;
    if (lens) { let v = hit - F.cam; tm = length(v); d = v / tm; }
    r.rd = normalize(d + riftRipple(h.yz, sdf, F.cam.z - F.portal[wi].z, seed));
    r.tMin = tm;
    r.ro = hit - r.rd * r.tMin;
  }
  return r;
}
struct RiftCut { t: f32, k: i32, q: vec2f, sdf: f32 }
// nearest crossing of an aperture / veil beyond tMin (the window itself is skipped)
fn riftCut(r: SceneRay) -> RiftCut {
  var c = RiftCut(FAR, -1, vec2f(0.0), 0.0);
  for (var j = 0; j < 2; j++) {
    if (F.mode > 0.5 && j == i32(F.win)) { continue; }
    let h = riftPlane(j, r.ro, r.rd);
    if (h.x > r.tMin) {
      let sdf = riftSdf(h.yz, F.portalCol[j].w);
      if (sdf < 0.0 && h.x < c.t) { c = RiftCut(h.x, j, h.yz, sdf); }
    }
  }
  return c;
}

// tMax for dimRender: nearest crossing of an aperture / veil beyond tMin (the window itself is skipped). The contour
// noise of riftSdf is bounded (|n| <= 0.4), so it is evaluated only where it can flip the sign: exact, and cheap.
fn riftCutT(r: SceneRay) -> f32 {
  var t = FAR;
  for (var j = 0; j < 2; j++) {
    if (F.mode > 0.5 && j == i32(F.win)) { continue; }
    let h = riftPlane(j, r.ro, r.rd);
    if (h.x > r.tMin && h.x < t) {
      let s0 = riftSdf0(h.yz);
      var inside = s0 < -0.41;
      if (abs(s0) <= 0.41) { inside = riftSdf(h.yz, F.portalCol[j].w) < 0.0; }
      if (inside) { t = h.x; }
    }
  }
  return t;
}

@fragment fn fsMain(@builtin(position) fc: vec4f) -> SceneOut {
  var o: Out;
  {
    let r = sceneRay(fc.xy);
    o = dimRender(r.ro, r.rd, r.tMin, riftCutT(r), fc.xy);
  }
  // ---- after the call: recompute (cheap) instead of carrying ----
  // F.quality is always exactly 1.0 (engine-written): the product is bit-identical to fc.xy, but the compiler cannot
  // prove it, so it cannot CSE this ray with the one before the call (which would keep ro/rd alive across dimRender).
  let r = sceneRay(fc.xy * F.quality);
  let c = riftCut(r);
  let secondary = F.mode > 0.5;
  var col = o.col;
  var alpha = 0.0;
  var depth = select(0.0, 0.5, secondary);
  if (c.k >= 0 && o.trans > 0.0) {
    let s = riftShade(c.q, c.sdf, riftOpen(c.k), F.portalCol[c.k].rgb, c.t, r.rd, F.portalCol[c.k].w, F.cam.z - F.portal[c.k].z);
    col += o.trans * s.emission;
    if (!secondary && s.thru > 0.0) { alpha = o.trans * s.thru; depth = 0.9; }
  }
  // additive halo outside the contour of every portal: fully visible in front of o.dist; behind it, on rays not cut
  // by a portal (k < 0, tMax == FAR), seen through translucent matter with visibility o.trans (authors' default 0 =
  // hidden). trans on these rays affects nothing else (not alpha). NaN trans -> 0 (comparison is false).
  let thruVis = select(0.0, min(o.trans, 1.0), c.k < 0 && o.trans > 0.0);
  let bright = select(riftHaloKey(col), 0.0, secondary);   // keyed on the scene before any halo; never inside the window
  for (var j = 0; j < 2; j++) {
    if (secondary && j == i32(F.win)) { continue; }
    let h = riftPlane(j, r.ro, r.rd);
    if (h.x > r.tMin) {
      let sdf = riftSdf(h.yz, F.portalCol[j].w);
      if (sdf >= 0.0) {
        let vis = select(thruVis, 1.0, h.x < o.dist);
        if (vis > 0.0) {
          let fp = h.x * F.pxAngle / max(abs(r.rd.z), 0.2);
          col = riftHaloOver(col, bright, vis * riftHalo(h.yz, sdf, F.portalCol[j].rgb, h.x, fp, F.portalCol[j].w, F.cam.z - F.portal[j].z));
        }
      }
    }
  }
  col = clamp(nanTo0(col), vec3f(0.0), vec3f(64.0));
  var dist = o.dist;
  if (!(dist >= 0.0)) { dist = 6e4; }
  return SceneOut(vec4f(col, alpha), min(dist, 6e4), depth);
}
