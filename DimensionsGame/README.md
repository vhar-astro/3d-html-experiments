# DimensionsGame

A real-time procedural world in one self-contained `index.html`. Raw WebGPU, no engine, no texture or model files.
Six ray-marched dimensions (crystals, robots, cells, houses, bubbles, bridges) form a ring; a shimmering rift portal
at the end of each one opens into the next, with no loading pause. Each dimension has its own palette, lighting,
atmosphere and drifting particles.

## Run

Open `index.html` in a Chrome with WebGPU (Chrome 113+). The page is one file with inline script and style, so it
loads from `file://` (checked with headless Chrome 150 on Linux; pointer lock was not tried interactively) or from
any static server. If WebGPU or an adapter is missing, the page shows the error instead of the scene.
The render resolution follows the window at device-pixel size. The page starts on a scripted tour.

| Input | Action |
| --- | --- |
| click | capture the mouse and take over from the tour |
| WASD | move (by key position, so it works on any keyboard layout) |
| mouse | look (while captured) |
| E / Q | up / down |
| Shift | accelerate (5x) |
| T | return to the scripted tour |
| Esc | release the mouse (browser default) |

## URL parameters

Only these exist (`src/engine/main.js`):

- `?bench[=secs]` - performance run of the scripted tour, default 60 s, fixed 2560x1440 unless `res` is given (see below)
- `?res=WxH` - fixed internal render size, for example `?res=2560x1440`; the canvas is scaled to fit the window
- `?only=i` - compile only dimension `i` (0-5); the others render a flat fallback and their portals stay closed
- `?cap` - capture mode: no render loop, no on-screen text; frames are driven through `window.DG` (used by `tools/`)

## Performance gate

Open `index.html?bench` on the target machine with nothing else running. After 60 s a panel appears with the adapter,
resolution, frame count and a GATE line, then GPU frame time (avg, p99, max, count over 16.7 ms), requestAnimationFrame
interval (avg, p99, max) and the average per pass (scene, taa, particles, bloom, final). The GATE line reads
`GATE avg <= 11 ms: PASS|FAIL   max <= 16.7 ms: PASS|FAIL` and is computed from GPU time (first to last timestamp
of the frame's passes). The panel also holds the full JSON report and two buttons: `save frame log (CSV)`
(columns `frame,tour_s,dimension,raf_ms,gpu_ms,scene_ms,taa_ms,particles_ms,bloom_ms,final_ms`) and
`save report (JSON)` (summary plus per-frame arrays).

GPU times come from WebGPU timestamp queries. Chrome rounds them (to about 100 microseconds) unless
`chrome://flags/#enable-webgpu-developer-features` is enabled; restart the browser after changing it. The page does
not detect or report rounding: with the flag missing it prints normal-looking, coarser numbers. If the adapter has no
`timestamp-query` at all, the GATE line says `GATE: n/a (no timestamp-query)` and all GPU times are zero (only the
rAF figures are meaningful).

## Build

```
node tools/build.mjs --min      # writes ./index.html (shipping build)
node tools/build.mjs            # dev build: unminified, shader error lines map back to source files
```

`--min` concatenates `src/shell.html`, the engine and the dimension data into one file. WGSL is minified with a
tokenizer-based minifier (comments and whitespace stripped, float literals shortened, user identifiers renamed through
one global map so runtime-concatenated pieces stay consistent; entry points are kept); the JS goes through terser and the
HTML/CSS is stripped. `node tools/minify-test.mjs` checks the minifier on sample shaders in headless Chrome (compile and
pixel-identical output); `node tools/minify-test.mjs --real` does the same for the real shaders (compile of every module,
six stills dev vs shipping, size breakdown).

## Layout

- `index.html` - the shipping build (the deliverable); `docs/` - performance report and the visual reviews
- `src/shell.html` - page skeleton
- `src/engine/` - `main.js` (frame loop, camera, tour, portals, post chain, automation API `window.DG`), `prelude.wgsl`,
  `portal.wgsl`, `dim.wgsl`, `particles.wgsl`, `post.wgsl` (TAA, bloom, tonemap), `fallback.wgsl`
- `src/dims/` - one `<key>.wgsl` and one `<key>.json` per dimension; the contract is in `src/dims/GUIDE.md`
- `tools/`
  - `build.mjs` - bundler (`--min`, `--out`)
  - `shot.mjs` - one-off captures and per-dimension timing: `node tools/shot.mjs --dim crystals --still --out a.png`
  - `fly.mjs` - deterministic capture of the 60 s tour at 2560x1440: `node tools/fly.mjs --out out/rec --stills out/stills`
  - `pack.mjs` - turns a recording into a folder of still images (contact sheets, frame bursts, crossing frames, change timeline):
    `node tools/pack.mjs --rec out/rec --stills out/stills --out out/pack` (`pack-selftest.mjs` tests it, `packplan.mjs` is shared)
  - `bench.mjs` - scripted version of the performance gate: `node tools/bench.mjs --out out/bench [--scale 6.8,9.4]`
  - `alloc.mjs` - frame-loop allocation and GC audit: `node tools/alloc.mjs --out out/alloc`
  - `pulsescan.py` - counts one-frame brightness pulses per half-second of a recording (pops, flashes, strobing):
    `python3 tools/pulsescan.py out/rec`
  - `minify.mjs`, `minify-test.mjs`, `minify-real.mjs` - minifier and its tests
  - `lib.mjs` - shared browser and GPU-lock helpers
  - `bridges-layout/` - generator for the constant tables in `bridges.wgsl`: `python3 tools/bridges-layout/regen.py`

The tools need Chrome (`/usr/bin/google-chrome`, override with `CHROME`), `ffmpeg` and ImageMagick for `pack.mjs`, and
`npm install` for `puppeteer-core` and `terser`.

## Verification workflow

1. `fly.mjs` records the tour and the six stills from the shipping build.
2. `pulsescan.py` checks the recording for one-frame pops and strobing before it goes to review.
3. `pack.mjs` converts the recording into still images that a reviewer can inspect without playing video; an independent
   visual review judges only those images (`docs/critic/`).
4. `?bench` (or `bench.mjs`) measures GPU frame time on the target machine (`docs/perf-report.md`).

## Results

<!-- RESULTS -->
State: shader commit `c6006ef`. Bundle: `index.html`, 225,050 bytes (87,684 bytes gzip).

**Performance** (full report: [docs/perf-report.md](docs/perf-report.md)). Scripted 60 s tour through all six dimensions
and portals at 2560x1440, GPU time from timestamp queries, measured on the development machine (Intel Arc integrated GPU):

| GPU frame time | measured here | estimate for the RTX 5070 Ti (6.8x to 9.4x faster) | goal |
| --- | --- | --- | --- |
| average | 39.90 ms | 5.87 to 4.25 ms | <= 11 ms |
| 99th percentile | 66.22 ms | 9.74 to 7.04 ms | none set |
| max | 86.93 ms | 12.78 to 9.25 ms | <= 16.7 ms |

The target column is an estimate from published benchmark ratios, not a measurement: the target machine was not
available. The gate is confirmed only by running `index.html?bench` on it.

**Visual review** (history and all reviews: [docs/critic/](docs/critic/README.md)). Five rounds by an independent critic
that saw only the renders. Final round: defects above MINOR 0 (BLOCKER 0, MAJOR 0, MODERATE 0, MINOR 7); all six
portal crossings seamless. The final review is [docs/critic/round5.md](docs/critic/round5.md).

**Audits**: the shipping build renders pixel-identical to the dev build on all six stills (`minify-test.mjs --real`,
195 checks). The frame loop allocates only the WebGPU handle objects (see Known limits).
<!-- /RESULTS -->

## Known limits

- Per-frame JS allocation is not literally zero: WebGPU returns about 9 small handle objects per frame (command encoder,
  4 render passes, 1 compute pass, command buffer, canvas texture and view), about 190 bytes per frame in total.
  In a 120 s audit there were no scavenges and four incremental major collections of 0.7 to 2.7 ms.
- Numbers measured inside this repository come from an Intel Arc integrated GPU under Linux, and any figure for faster
  hardware is a scaled estimate. The real gate is `?bench` on the target machine.
