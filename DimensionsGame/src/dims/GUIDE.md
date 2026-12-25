# Dimension author guide (the contract)

You own exactly two files: `src/dims/<key>.wgsl` and `src/dims/<key>.json`.
Ring order (index 0..5): `crystals, robots, cells, houses, bubbles, bridges`. Leaving dimension *i* through its
OUT portal enters dimension *i+1* through its IN portal (5 wraps to 0).

The six current files are **placeholders**: identical code with a different palette block. `crystals.wgsl` is the
worked example. Replace everything in your file.

## 1. What you write (WGSL)

```wgsl
// structs are declared by the engine (prelude) — do NOT redeclare them
struct Out { col: vec3f, trans: f32, dist: f32 }
struct Particle { pos: vec3f, size: f32, col: vec3f, alpha: f32, vel: vec3f, soft: f32 }

fn dimRender(ro: vec3f, rd: vec3f, tMin: f32, tMax: f32, pix: vec2f) -> Out
fn dimParticle(id: u32) -> Particle
```

Your file is compiled as `prelude.wgsl + portal.wgsl + <your file> + dim.wgsl + particles.wgsl` (one module).
Do not declare bindings, entry points, or anything named `rift*`, `RIFT_*`, `vsMain fsMain vsPart fsPart SceneOut PartV distTex`,
or any prelude name (list in section 4). Everything else is yours.

### dimRender — radiance arriving along the ray over the segment [tMin, tMax]
* `ro`, `rd`: ray in **your local space** (`rd` unit length). Do not assume `ro == F.cam`. When your dimension is seen
  through a portal (`F.mode == 1`), the ray starts on the portal plane, so `tMin > 0` and `rd` is slightly refracted.
  **Start marching at `tMin`.**
* Return HDR linear radiance, **pre-exposed**: diffuse white under your typical light ≈ 0.8–1.0, sky ≈ 0.3–1.5,
  emissives up to ~30 (they bloom). Global exposure is fixed; the tonemap is AgX (punchy), so 0.18 → ~0.45 display.
* Three cases (the engine relies on them exactly):

| case | `col` | `trans` | `dist` |
|---|---|---|---|
| opaque hit at `t ≤ tMax` | surface × T(tMin,t) + in-scatter(tMin,t) | 0 | t |
| nothing opaque and `tMax < FAR` (ray cut by a portal) | in-scatter over [tMin, tMax] **only** | T(tMin,tMax) ∈ 0..1 | tMax |
| nothing opaque and `tMax == FAR` | background × T + in-scatter | 0 | `FAR` |

  **Translucent scenes (optional):** on rays with `tMax == FAR` you may return `trans` > 0 together with a `dist`
  nearer than a rift plane. It is the fraction of light from behind `dist` that still reaches the eye (transmittance
  of your translucent matter in front of the rift plane; the full-ray transmittance is an acceptable approximation).
  The engine uses it only to let the rift halo shine through. Default 0 = `dist` hides the halo completely. On rays
  cut by a portal (`tMax < FAR`) the table above applies unchanged.

  T = transmittance of your fog/atmosphere. Fog must be integrated over `[tMin, min(hit, tMax)]` only.
  `dist` is the Euclidean distance from `ro + rd*0`, i.e. the ray parameter (the engine clamps it to 6e4 and uses it for
  TAA reprojection, particle soft-depth and portal halos — it must be right).
* Never return NaN/Inf (the engine clamps colour to [0, 64] and zeroes NaN, but your image will have holes).
* Everything must be a pure function of position and `F.time`. There is no state and no history buffer.
* **No `dpdx/dpdy/fwidth`, no textures, no `discard`.** Antialias analytically: the world footprint of one pixel at
  distance t is `t * F.pxAngle` (on a plane at grazing angle θ divide by cos θ). Filter patterns with that footprint
  (see `gridCov` in the reference) and let TAA (16-sample Halton jitter, 0.9 history) do the rest.
* Use `dither(pix)` (different every frame) to jitter march starts / volume steps / shadow starts: TAA converges it.
* Fast-moving thin features smear or get clipped by TAA (there are no motion vectors for animated objects). Keep
  per-frame motion of small features below a few pixels; move big things slowly.

### dimParticle — one sprite per instance id (0 .. particles-1)
* Called **per vertex** (4× per particle per frame): keep it cheap (a hash + a few ops).
* `pos` local position; `size` radius in metres (`0` = culled); `col` HDR colour;
  `alpha` 0 = additive glow, > 0 = also occludes (premultiplied over); `vel` streak vector in **metres**
  (`vec3f(0)` = round sprite); `soft` 0 = gaussian glow … 1 = hard disc.
* The engine clamps sprites to ≥ 1.3 px (energy conserving), soft-depth-tests them against `dist`, and handles portals.
* Infinite fields: `p = wrapNear(seedPos + drift(F.time), box)` and fade `col` to 0 near `0.5*box` from the camera.
* Particles are drawn after TAA: they never ghost, but they also are not antialiased beyond the gaussian.

## 2. The JSON
```json
{ "name": "Crystals", "color": [0.55, 0.8, 1.0], "out": [40, 0, 520],
  "path": [[-15, 10, 200], [20, 18, 340]],
  "still": { "pos": [-5.5, 4, 110.7], "yaw": 6.3, "pitch": 4.3, "time": 5 },
  "bounds": { "min": [-140, -20, -180], "max": [180, 120, 700] },
  "particles": 6000 }
```
* `color`: signature colour (0..1-ish). Tints the rifts that lead **into** your dimension (seen from the neighbours) and
  the `portalLight` those rifts cast on the neighbours' surfaces.
* `out`: OUT portal centre. IN portal is always at `(0,0,0)`. Both portals face ±Z.
* `path`: interior tour waypoints between IN and OUT. The tour is a centripetal Catmull-Rom through
  `(0,0,0), (0,0,60), …path…, out-(0,0,60), out`, 10 s per dimension, entering and leaving at exactly 45 m/s along +Z.
* `still`: the fixed review pose (`yaw`/`pitch` in degrees, yaw 0 looks down +Z, positive yaw turns right toward +X;
  `time` = animation clock).
* `bounds`: free-flight soft clamp box.
* `particles`: 0 … 60000.

**Layout rules (validated by `tools/build.mjs`, the build fails otherwise):** `|out| ≥ 350`, `out.z ≥ 300`;
every path point has `60 < z < out.z − 60`; IN, OUT, path and still lie inside `bounds`; tour path ≲ 1350 m.
These guarantee that at most one portal is ever open (openness `portal[].w` ramps from 0 at 170 m to 1 at 50 m; a rift the camera faces from farther away already shows the area around the destination's IN portal faintly through its veil).

**Keep clear:** the rift is an 18 m × 34 m almond centred on each portal. Keep geometry out of a ~22 m radius tube
along the straight ±70 m approach to each portal (and ~28 m around each portal centre), and out of the tour path. Never let geometry intersect a portal plane
inside the rift. Behind/around the rift is fine (it looks great), and so is fog.

**"No boundary visible from the entry area"**: your world must look endless from around `(0,0,0)` and along the path.

## 3. Coordinates, uniform `F`
Metres, +X right, +Y up, +Z forward. `F` (group 0 binding 0, read-only):

| field | meaning |
|---|---|
| `cam` | camera position in your local space (already translated when seen through a portal) |
| `time`, `dt`, `frame` | animation clock (s), frame dt (s), frame counter mod 4096 |
| `right up fwd`, `tanFov`, `aspect` | camera basis (unit), tan(30°), W/H |
| `res`, `jitter`, `pxAngle` | backing resolution, TAA jitter (px, already applied to rays), radians per pixel (2·tanFov/res.y) |
| `mode`, `win` | 0 = rendered directly, 1 = seen through a portal; window portal index (-1 none) |
| `quality`, `dimId` | 1.0 (reserved); your ring index 0..5 |
| `portal[2]` | xyz centre (local) + w openness, `[0]` IN at origin, `[1]` OUT = your `out` |
| `portalCol[2]` | rgb signature colour of the dimension behind that portal (w = engine seed) |

## 4. Prelude helpers (shared vocabulary)
`PI TAU FAR(=1e5)` ·
`hash11(f32) hash21(vec2f) hash31(vec3f) -> f32`, `hash22 -> vec2f`, `hash33 -> vec3f` (PCG, [0,1), hashes the float **bits**: feed ids or `floor()`ed cells) ·
`noise2(vec2f) noise3(vec3f) -> f32` gradient noise in [0,1] mean 0.5 · `fbm2(p, oct) fbm3(p, oct)` in [0,1] ·
`voronoi2(p) -> vec3f(F1, F2, cellId)` · `rot2(a) -> mat2x2f` ·
`sdSphere sdBox sdRoundBox sdCapsule sdCylinder(p,h,r)[y axis] sdTorus(p, vec2(R,r))[xz] sdHexPrism(p, vec2(apothem, halfLen))[z axis] smin smax` ·
`luma(c)` · `dither(pix) -> [0,1)` · `spectrum(x) -> rgb` periodic rainbow · `thinFilm(cosTheta, nm) -> rgb [0,1]` (multiply by Fresnel) ·
`portalLight(p, n) -> rgb` (multiply by albedo; lights surfaces near the rifts) · `wrapNear(p, size) -> vec3f` ·
`rayDir(pix)` · `nanTo0(v)`.
Internal (do not reuse names): `pcg3 fbits u2f ihash2 ihash3 ngrad2 ngrad3`.

## 5. Worked example (crystals.wgsl, abridged)
```wgsl
fn dimRender(ro: vec3f, rd: vec3f, tMin: f32, tMax: f32, pix: vec2f) -> Out {
  let j = dither(pix);
  var tHit = FAR; var mat = 0.0;
  if (rd.y < 0.0) { let tg = (GROUND_Y - ro.y) / rd.y; if (tg > tMin) { tHit = tg; } }   // analytic ground
  // bounded sphere-trace of the SDF scene from tMin (start jittered by dither), stop at min(tHit, tMax)
  ...
  var o: Out;
  let T = exp(-fogOD(ro, rd, tMin, min(tHit, tMax)));      // fog only over [tMin, min(hit, tMax)]
  let fogIn = fogColor(rd) * (1.0 - T);
  if (tHit <= tMax && tHit < FAR) { o.col = shade(...) * T + fogIn; o.trans = 0.0; o.dist = tHit; }
  else if (tMax < FAR)            { o.col = fogIn;               o.trans = T;   o.dist = tMax; }   // cut by a portal
  else                            { o.col = sky(rd) * T + fogIn; o.trans = 0.0; o.dist = FAR;  }
  return o;
}
```
Ground pattern: `gridCov(p.xz/8, footprint/8)` box-filters the grid lines with `footprint = t*F.pxAngle*(1 + |rd.xz|/|rd.y|)`.
Surfaces add `portalLight(p, n) * albedo`. Particles: `wrapNear(hash33(id)*box + drift, box)` with a distance fade.

## 6. Tools (each run builds a private bundle; GPU shared via a lock)
```
node tools/shot.mjs --dim crystals --still --out out/me/still.png            # review pose, 2560x1440, 24 TAA frames
node tools/shot.mjs --dim crystals --fly 4.5 --out out/me/fly.png            # 4.5 s into your 10 s tour segment (moving)
node tools/shot.mjs --dim crystals --pos 0,5,120 --yaw 10 --pitch -5 --time 3 --out a.png
node tools/shot.mjs --dim crystals --still --crop 1000,500,640,360 --out crop.png    # 1:1 pixels
node tools/shot.mjs --tour 9.5,9.9,10,10.1 --out out/me/x.png                 # global tour times (all dims), continuous run
node tools/shot.mjs --dim crystals --perf                                     # exclusive GPU lock, 41 samples, avg/max per pass
```
Options: `--all` (compile all six so your portals open; default compiles only `--dim`; portals to uncompiled
dimensions stay closed veils), `--frames N`, `--dt s`, `--w/--h`, `--time s`. Shader errors print as `file:line: message`;
a dimension that fails to compile renders a flat magenta fallback, the others keep working.
`node tools/build.mjs` = dev `index.html`; `node tools/build.mjs --min` = shipping build.

**Budget** (RTX 5070 Ti target: ≤ 11 ms avg, no frame > 16.7 ms for the whole frame). The dev iGPU is about 7–10×
slower; the post chain costs about 4 ms here. Your `--perf` scene pass must be **≤ 45 ms avg and ≤ 60 ms max here**. Near a portal the
frame also renders the neighbour through the window (on the see-through pixels), so check with `--perf --all` too.
