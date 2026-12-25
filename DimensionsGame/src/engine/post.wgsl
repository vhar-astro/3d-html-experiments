// ===== post.wgsl — TAA resolve, bloom chain, final composite (engine-owned) =====
struct Post {
  right: vec3f, tanFov: f32,
  up: vec3f, aspect: f32,
  fwd: vec3f, reset: f32,
  pRight: vec3f, frame: f32,
  pUp: vec3f, sharpen: f32,
  pFwd: vec3f, bloom: f32,
  delta: vec3f, exposure: f32,      // delta = curCam - prevCam (continuous across portal crossings)
  res: vec2f, jitter: vec2f,
}
@group(0) @binding(0) var<uniform> P: Post;
@group(0) @binding(1) var tScene: texture_2d<f32>;
@group(0) @binding(2) var tDist: texture_2d<f32>;
@group(0) @binding(3) var tHist: texture_2d<f32>;
@group(0) @binding(4) var sLin: sampler;
@group(0) @binding(5) var tSrc: texture_2d<f32>;
@group(0) @binding(6) var tPost: texture_2d<f32>;
@group(0) @binding(7) var tBloom: texture_2d<f32>;

struct FullV { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vsFull(@builtin(vertex_index) i: u32) -> FullV {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return FullV(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}

fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn tmc(c: vec3f) -> vec3f { return c / (1.0 + lum(c)); }                 // Karis compress
fn itmc(c: vec3f) -> vec3f { return c / max(1.0 - lum(c), 1e-4); }
fn toY(c: vec3f) -> vec3f { return vec3f(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
fn fromY(c: vec3f) -> vec3f { return vec3f(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
fn clipAabb(h: vec3f, mn: vec3f, mx: vec3f) -> vec3f {
  let c = 0.5 * (mx + mn); let e = 0.5 * (mx - mn) + 1e-6;
  let v = h - c; let a = abs(v / e); let m = max(a.x, max(a.y, a.z));
  return select(h, c + v / m, m > 1.0);
}
// 5-tap Catmull-Rom history sample
fn histCR(uv: vec2f) -> vec3f {
  let sp = uv * P.res;
  let tc = floor(sp - 0.5) + 0.5;
  let f = sp - tc;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let t0 = (tc - 1.0) / P.res; let t3 = (tc + 2.0) / P.res; let t12 = (tc + w2 / w12) / P.res;
  var c = textureSampleLevel(tHist, sLin, vec2f(t12.x, t0.y), 0.0).rgb * (w12.x * w0.y);
  c += textureSampleLevel(tHist, sLin, vec2f(t0.x, t12.y), 0.0).rgb * (w0.x * w12.y);
  c += textureSampleLevel(tHist, sLin, t12, 0.0).rgb * (w12.x * w12.y);
  c += textureSampleLevel(tHist, sLin, vec2f(t3.x, t12.y), 0.0).rgb * (w3.x * w12.y);
  c += textureSampleLevel(tHist, sLin, vec2f(t12.x, t3.y), 0.0).rgb * (w12.x * w3.y);
  let ws = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(c / ws, vec3f(0.0));
}

struct TaaOut { @location(0) hist: vec4f, @location(1) post: vec4f }
@fragment fn fsTaa(v: FullV) -> TaaOut {
  let ip = vec2i(v.pos.xy);
  let maxp = vec2i(P.res) - 1;
  var m1 = vec3f(0.0); var m2 = vec3f(0.0); var cs = vec3f(0.0); var ws = 0.0;
  var dmin = 1e9;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let q = clamp(ip + vec2i(x, y), vec2i(0), maxp);
      let c = toY(tmc(max(textureLoad(tScene, q, 0).rgb, vec3f(0.0))));
      m1 += c; m2 += c * c;
      let o = vec2f(f32(x), f32(y)) + P.jitter;        // sample position relative to this pixel centre
      let w = exp(-2.29 * dot(o, o));
      cs += c * w; ws += w;
      dmin = min(dmin, textureLoad(tDist, q, 0).x);
    }
  }
  let cur = cs / ws;
  let mean = m1 / 9.0;
  let sig = sqrt(max(m2 / 9.0 - mean * mean, vec3f(0.0)));
  var res = cur;
  // reprojection from ray distance + camera motion (camera-relative)
  let n = vec2f(2.0 * v.pos.x / P.res.x - 1.0, 1.0 - 2.0 * v.pos.y / P.res.y);
  let rdc = normalize(P.fwd + P.right * (n.x * P.tanFov * P.aspect) + P.up * (n.y * P.tanFov));
  let bg = dmin >= 5.9e4;
  let pp = select(rdc * dmin + P.delta, rdc, bg);
  let z = dot(pp, P.pFwd);
  if (P.reset < 0.5 && z > 1e-4) {
    let pn = vec2f(dot(pp, P.pRight) / (z * P.tanFov * P.aspect), dot(pp, P.pUp) / (z * P.tanFov));
    let uv = vec2f(0.5 + 0.5 * pn.x, 0.5 - 0.5 * pn.y);
    if (all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0))) {
      let expd = select(length(pp), 6e4, bg);
      let hb = vec2i(floor(uv * P.res - 0.5));
      var ok = false;
      for (var t = 0; t < 4; t++) {
        let hq = clamp(hb + vec2i(t & 1, t >> 1u), vec2i(0), maxp);
        let hd = textureLoad(tHist, hq, 0).a;
        ok = ok || abs(hd - expd) < 0.06 * expd + 0.3;
      }
      if (ok) {
        let h = clipAabb(toY(tmc(histCR(uv))), mean - 1.15 * sig, mean + 1.15 * sig);
        res = mix(cur, h, 0.9);
      }
    }
  }
  let o = nanTo0p(itmc(fromY(res)));
  return TaaOut(vec4f(o, textureLoad(tDist, ip, 0).x), vec4f(o, 1.0));
}
fn nanTo0p(v: vec3f) -> vec3f {
  let bad = (bitcast<vec3u>(v) & vec3u(0x7fffffffu)) >= vec3u(0x7f800000u);
  return max(select(v, vec3f(0.0), bad), vec3f(0.0));
}

// ---- bloom: 13-tap downsample (Karis average on the first), tent upsample ----
fn S(uv: vec2f) -> vec3f { return min(textureSampleLevel(tSrc, sLin, uv, 0.0).rgb, vec3f(256.0)); }
fn down13(uv: vec2f, karis: bool) -> vec3f {
  let ts = 1.0 / vec2f(textureDimensions(tSrc));
  let a = S(uv + ts * vec2f(-2.0, -2.0)); let b = S(uv + ts * vec2f(0.0, -2.0)); let c = S(uv + ts * vec2f(2.0, -2.0));
  let d = S(uv + ts * vec2f(-2.0, 0.0));  let e = S(uv);                          let f = S(uv + ts * vec2f(2.0, 0.0));
  let g = S(uv + ts * vec2f(-2.0, 2.0));  let h = S(uv + ts * vec2f(0.0, 2.0));  let i = S(uv + ts * vec2f(2.0, 2.0));
  let j = S(uv + ts * vec2f(-1.0, -1.0)); let k = S(uv + ts * vec2f(1.0, -1.0));
  let l = S(uv + ts * vec2f(-1.0, 1.0));  let m = S(uv + ts * vec2f(1.0, 1.0));
  let g0 = (j + k + l + m) * 0.25;
  let g1 = (a + b + d + e) * 0.25; let g2 = (b + c + e + f) * 0.25;
  let g3 = (d + e + g + h) * 0.25; let g4 = (e + f + h + i) * 0.25;
  if (!karis) { return g0 * 0.5 + (g1 + g2 + g3 + g4) * 0.125; }
  let k0 = 0.5 / (1.0 + lum(g0)); let k1 = 0.125 / (1.0 + lum(g1)); let k2 = 0.125 / (1.0 + lum(g2));
  let k3 = 0.125 / (1.0 + lum(g3)); let k4 = 0.125 / (1.0 + lum(g4));
  return (g0 * k0 + g1 * k1 + g2 * k2 + g3 * k3 + g4 * k4) / (k0 + k1 + k2 + k3 + k4);
}
// The whole chain runs as dispatches inside ONE compute pass (one pass encoder per frame instead of 11).
// down: D[i] = down13(i == 0 ? post : D[i-1]);  up: U[i] = D[i] + tent(i == last ? D[i+1] : U[i+1])
@group(0) @binding(8) var tDst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(9) var tAdd: texture_2d<f32>;
fn bloomUv(id: vec3u) -> vec2f { return (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(tDst)); }
@compute @workgroup_size(8, 8) fn csDown0(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(tDst))) { return; }
  textureStore(tDst, id.xy, vec4f(down13(bloomUv(id), true), 1.0));
}
@compute @workgroup_size(8, 8) fn csDown(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(tDst))) { return; }
  textureStore(tDst, id.xy, vec4f(down13(bloomUv(id), false), 1.0));
}
@compute @workgroup_size(8, 8) fn csUp(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(tDst))) { return; }
  let uv = bloomUv(id);
  let ts = 1.0 / vec2f(textureDimensions(tSrc));
  var c = S(uv) * 4.0;
  c += (S(uv + vec2f(-ts.x, 0.0)) + S(uv + vec2f(ts.x, 0.0)) + S(uv + vec2f(0.0, -ts.y)) + S(uv + vec2f(0.0, ts.y))) * 2.0;
  c += S(uv - ts) + S(uv + ts) + S(uv + vec2f(ts.x, -ts.y)) + S(uv + vec2f(-ts.x, ts.y));
  textureStore(tDst, id.xy, vec4f(c / 16.0 + textureLoad(tAdd, id.xy, 0).rgb, 1.0));
}

// ---- final: RCAS-style sharpen, bloom, vignette, AgX (punchy), TPDF dither ----
fn agxCurve(x: vec3f) -> vec3f {
  let x2 = x * x; let x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
fn agx(c: vec3f) -> vec3f {
  let ins = mat3x3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
                    0.0784335999999992, 0.878468636469772, 0.0784336,
                    0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  let outs = mat3x3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
                     -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
                     -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  var v = ins * max(c, vec3f(1e-10));
  v = (clamp(log2(max(v, vec3f(1e-10))), vec3f(-12.47393), vec3f(4.026069)) + 12.47393) / 16.5;
  v = pow(max(agxCurve(v), vec3f(0.0)), vec3f(1.35));
  let l = dot(v, vec3f(0.2126, 0.7152, 0.0722));
  v = l + 1.4 * (v - l);
  return outs * v;
}
fn rc(c: vec3f) -> vec3f { return c / (1.0 + c); }
// output dither (+-1 LSB TPDF, zero mean, new every frame). Unstructured hash noise: IGN's lattice shows in dark flat
// areas and turns into a moire dot grid when stills are downscaled. Per channel: the difference of one uniform field
// at two neighbouring pixels (exactly triangular), along x (R), y (G), diagonal (B) -> high-passed, so it averages
// away under downscaling (residual noise ~30 % below white TPDF at 50 %) without a spectral peak.
fn pcg3u(a: vec3u) -> vec3u {
  var v = a * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
fn u01(p: vec2u, f: u32) -> vec3f { return vec3f(pcg3u(vec3u(p, f)) >> vec3u(8u)) * (1.0 / 16777216.0); }
fn outDither(p: vec2u, f: u32) -> vec3f {
  return u01(p, f) - vec3f(u01(p + vec2u(1u, 0u), f).x, u01(p + vec2u(0u, 1u), f).y, u01(p + vec2u(1u, 1u), f).z);
}
@fragment fn fsFinal(v: FullV) -> @location(0) vec4f {
  let ip = vec2i(v.pos.xy);
  let maxp = vec2i(P.res) - 1;
  let e = rc(textureLoad(tPost, ip, 0).rgb);
  let b = rc(textureLoad(tPost, clamp(ip + vec2i(0, -1), vec2i(0), maxp), 0).rgb);
  let d = rc(textureLoad(tPost, clamp(ip + vec2i(-1, 0), vec2i(0), maxp), 0).rgb);
  let f = rc(textureLoad(tPost, clamp(ip + vec2i(1, 0), vec2i(0), maxp), 0).rgb);
  let h = rc(textureLoad(tPost, clamp(ip + vec2i(0, 1), vec2i(0), maxp), 0).rgb);
  let mn = min(min(b, d), min(f, h)); let mx = max(max(b, d), max(f, h));
  let hitMin = min(mn, e) / (4.0 * mx + 1e-5);
  let hitMax = (1.0 - max(mx, e)) / (4.0 * mn - 4.0 - 1e-5);
  let lob = max(-hitMin, hitMax);
  let lobe = max(-0.1875, min(max(lob.r, max(lob.g, lob.b)), 0.0)) * P.sharpen;
  let s = clamp((lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0), vec3f(0.0), vec3f(0.999));
  var col = s / (1.0 - s);
  let bl = textureSampleLevel(tBloom, sLin, v.uv, 0.0).rgb * (1.0 / 6.0);
  col = mix(col, bl, P.bloom);
  let q = (v.uv - 0.5) * vec2f(P.aspect, 1.0) * 1.1;
  col *= 1.0 - 0.2 * pow(min(dot(q, q), 1.5), 1.6);
  var o = clamp(agx(col * P.exposure), vec3f(0.0), vec3f(1.0));
  o += outDither(vec2u(v.pos.xy), u32(P.frame)) * (1.0 / 255.0);
  return vec4f(o, 1.0);
}
