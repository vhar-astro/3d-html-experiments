# Performance report

State measured: commit `c6006ef`, shipping `index.html` of 225,050 bytes (87,684 bytes gzip). Scripted 60 s tour through
all six dimensions and all six portals at 2560x1440, GPU time from WebGPU timestamp queries.

## Result

| GPU frame time | measured on the development machine | estimate for the target at 6.8x | estimate for the target at 9.4x | goal |
| --- | --- | --- | --- | --- |
| average | 39.90 ms | 5.87 ms | 4.25 ms | <= 11 ms |
| 99th percentile | 66.22 ms | 9.74 ms | 7.04 ms | none set |
| max | 86.93 ms | 12.78 ms | 9.25 ms | <= 16.7 ms |

**The target columns are estimates, not measurements.** The target machine (Windows 11 25H2, Chrome 157, RTX 5070 Ti,
Ryzen 7800X3D, 180 Hz monitor) was not available. Everything was measured on a laptop with an Intel Arc integrated GPU
(Core Ultra 5 125H, Linux, Chrome 150, Vulkan back end). Both estimates meet both goals, but the gate is only passed
for real when it is run on the target.

## Running the gate on the target

Open `index.html?bench` in Chrome on the target machine with nothing else running. After 60 s a panel shows the adapter,
the average, 99th percentile and max GPU frame time, and a line `GATE avg <= 11 ms: PASS|FAIL   max <= 16.7 ms: PASS|FAIL`.
Two buttons save the per-frame log (CSV) and the full report (JSON). For unrounded GPU times enable
`chrome://flags/#enable-webgpu-developer-features` and restart the browser; without the flag Chrome rounds each
timestamp to about 0.1 ms. Details are in the README, section "Performance gate".

## How the estimate is made

Each measured value is divided by an assumed speed ratio between the two GPUs. The ratio comes from published 3DMark
graphics scores (Notebookcheck benchmark tables for the Intel Arc 7-core iGPU and for the desktop GeForce RTX 5070 Ti):

| benchmark | Arc 7-core iGPU | RTX 5070 Ti | ratio |
| --- | --- | --- | --- |
| Time Spy Graphics | about 2,940 | about 27,555 | 9.4x |
| Steel Nomad Light | about 2,617 | about 17,745 | 6.8x |

The work was budgeted against the lower ratio: to meet 11 ms average and 16.7 ms max on the target, a frame on the
development machine has to stay under about 75 ms average and 113 ms max. It measures 39.90 ms and 86.93 ms.

## What the estimate does not cover

- The real ratio depends on the shader mix. Almost all of the frame is one large fragment shader per dimension
  (arithmetic bound, little memory traffic), which neither benchmark resembles closely.
- Chrome on Windows compiles the shaders through D3D12, not Vulkan. The Intel compiler on the development machine has
  a register-pressure cliff that the shaders were structured around; how the NVIDIA and D3D12 compilers treat the same
  code, and how long the six pipelines take to compile at start-up there, was not tested.
- Frame pacing on a 180 Hz display was not observed. Headless Chrome paces requestAnimationFrame at 60 Hz, so the
  "rAF interval" rows below say nothing about a 180 Hz monitor.
- The worst frames are the last frames before a portal crossing, where the scene shader runs for both sides of the
  rift (see "Portal crossing windows" and "10 worst frames" below). The max therefore has less margin than the average.

## Measured run on the development machine (tool output)

**Measured on the development machine, not on the target hardware.**

- Adapter: intel / xe-lpg / Intel(R) Arc(tm) Graphics (MTL)
- Browser: Chrome/150.0.7871.124
- Resolution: 2560x1440, real-time requestAnimationFrame loop, scripted tour (60 s requested)
- Frames recorded: 1472
- Bundle: fresh minified build, 225050 bytes (87684 gzip)
- GPU timestamps: available; quantised: no, values are not on a 0.1 ms grid (0 % of scene-pass samples); run used --enable-webgpu-developer-features
- GPU frame time = first to last timestamp of the frame's passes (scene, TAA, particles, bloom, final).

### GPU frame time (ms)
|  | frames | avg | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- | --- | --- |
| GPU total | 1472 | 39.90 | 40.12 | 58.71 | 66.22 | 86.93 |
| rAF interval | 1471 | 40.82 | 33.30 | 100.00 | 116.70 | 183.30 |

- Frames with GPU time > 16.7 ms: **1472** of 1472
- Frames with rAF interval > 20 ms (a missed 60 Hz vsync; headless Chrome paces rAF at 60 Hz, so this is not a 180 Hz display measurement): 934 of 1471 (first frame excluded)

### Per-pass averages (ms)
| scene | taa | particles | bloom | final |
| --- | --- | --- | --- | --- |
| 35.145 | 2.018 | 0.337 | 0.938 | 1.448 |

### Per dimension (GPU total, ms)
| dimension | frames | avg | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- | --- | --- |
| crystals | 185 | 54.05 | 54.34 | 63.57 | 73.13 | 77.04 |
| robots | 213 | 45.78 | 43.20 | 57.84 | 60.72 | 62.82 |
| cells | 254 | 38.31 | 37.94 | 43.44 | 50.59 | 52.96 |
| houses | 390 | 24.84 | 23.41 | 31.59 | 50.47 | 51.98 |
| bubbles | 213 | 45.74 | 46.22 | 50.73 | 68.69 | 69.69 |
| bridges | 217 | 45.27 | 42.45 | 59.51 | 77.75 | 86.93 |

### Portal crossing windows (+-1 s around each crossing; GPU total, ms)
| crossing | frames | avg | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- | --- | --- |
| c0 @ 10 s | 34 | 56.62 | 51.01 | 73.13 | 77.04 | 77.04 |
| c1 @ 20 s | 42 | 45.07 | 39.52 | 60.31 | 62.82 | 62.82 |
| c2 @ 30 s | 58 | 33.15 | 27.77 | 50.59 | 52.96 | 52.96 |
| c3 @ 40 s | 53 | 36.96 | 36.66 | 50.64 | 51.98 | 51.98 |
| c4 @ 50 s | 42 | 46.09 | 42.45 | 68.69 | 69.69 | 69.69 |
| c5 @ 60 s | 17 | 64.48 | 60.80 | 86.93 | 86.93 | 86.93 |
| all windows | 246 | 43.63 | 40.86 | 66.37 | 77.75 | 86.93 |

### 10 worst frames (GPU total)
| rank | frame | tour s | dimension | GPU ms | rAF ms |
| --- | --- | --- | --- | --- | --- |
| 1 | 1469 | 59.898 | bridges | 86.93 | 116.60 |
| 2 | 1470 | 59.914 | bridges | 86.66 | 16.70 |
| 3 | 1468 | 59.781 | bridges | 77.75 | 83.40 |
| 4 | 182 | 9.950 | crystals | 77.04 | 183.30 |
| 5 | 183 | 9.966 | crystals | 73.13 | 16.70 |
| 6 | 181 | 9.766 | crystals | 71.11 | 16.60 |
| 7 | 113 | 5.667 | crystals | 70.42 | 50.00 |
| 8 | 180 | 9.750 | crystals | 70.14 | 16.80 |
| 9 | 1253 | 49.965 | bubbles | 69.69 | 116.70 |
| 10 | 1251 | 49.831 | bubbles | 69.17 | 50.00 |

### Projection to target hardware (ESTIMATE: measured ms / factor)

**This is an estimate, not a measurement.** The target GPU was not available; each figure is the measured value above divided by an assumed speed ratio between the target GPU and this one. The real factor depends on the shader mix (bandwidth vs ALU bound) and has not been verified.

| assumed factor | avg ms | p99 ms | max ms | goal |
| --- | --- | --- | --- | --- |
| 6.8x | 5.87 | 9.74 | 12.78 | avg <= 11 met; max <= 16.7 met |
| 9.4x | 4.25 | 7.04 | 9.25 | avg <= 11 met; max <= 16.7 met |

## JavaScript allocation in the frame loop

The frame loop preallocates every buffer and typed array. What remains are the objects the WebGPU API itself returns
each frame: 9 small handles (command encoder, 4 render passes, 1 compute pass, command buffer, canvas texture and its
view), about 196 bytes per frame. In a 120 s audit of the running tour there were 0 scavenges (minor collections) and
4 incremental major collections with pauses of 2.66, 0.74, 1.40, 1.76 ms. So per-frame allocation is not
literally zero, and it cannot be with this API; the audit (`node tools/alloc.mjs`) shows nothing else allocates.

### Audit output (tool output)

Bundle: fresh dev build (438912 bytes). Chrome: Chrome/150.0.7871.124. Live rAF loop (tour running), 1280x720, warm-up 8 s.

### A. V8 sampling heap profiler (interval 128 B, includes objects freed by minor/major GC)

- window: 20.0 s, 1154 frames (57.7 fps)
- sampled JS-heap allocation: **196 bytes/frame** (11.0 KiB/s)

| rank | bytes/frame | share | allocation site | code |
| --- | --- | --- | --- | --- |
| 1 | 171 | 87% | render @ src/engine/main.js:578 | `function render() {` |
| 2 | 12 | 6% | (IDLE_EXTERNAL) @ (native) |  |
| 3 | 10 | 5% | prepare @ src/engine/main.js:489 | `function prepare() {` |
| 4 | 3 | 1% | tick @ src/engine/main.js:645 | `function tick(ts) {` |

### B. Objects returned by WebGPU API calls per frame (337 frames)

| API call | calls/frame | objects returned/frame | expected |
| --- | --- | --- | --- |
| GPUCommandEncoder.beginRenderPass | 4.00 | 4.00 | 4 |
| GPUDevice.createCommandEncoder | 1.00 | 1.00 | 1 |
| GPUCommandEncoder.beginComputePass | 1.00 | 1.00 | 1 |
| GPUCommandEncoder.finish | 1.00 | 1.00 | 1 |
| GPUTexture.createView | 1.00 | 1.00 | 1 |
| GPUCanvasContext.getCurrentTexture | 1.00 | 1.00 | 1 |

Total objects returned by WebGPU calls per frame: **9.00** (claimed: 9 = encoder + 4 render passes + 1 compute pass + command buffer + canvas texture + view).

No other WebGPU call returns an object in the steady-state frame.

Verdict: sampled heap allocation is 196 B/frame = about 22 B per WebGPU handle wrapper; 87% of it is attributed to render() (where the handles are created). Other JS sites: prepare 10 B/frame, tick 3 B/frame. (IDLE_EXTERNAL and similar are Chrome-internal, not engine JS.) The per-frame JS objects match the claim: only WebGPU handles, nothing else.

### C. Heap sawtooth and GC (120.0 s, 6940 frames, no heap profiler attached, trace running)

- usedJSHeapSize: start 1873.8 KiB, end 1915.0 KiB, min 1823.0 KiB, max 2393.5 KiB
- slope of used heap: 1.5 KiB/s overall; mean per-GC-cycle slope 10.5 KiB/s; positive heap growth between 50 ms samples = 190 bytes/frame (a lower bound: allocation inside a GC cycle is hidden)
- heap drops detected (>32 KiB): 3
- GC events on the renderer main thread (Chrome trace, v8 MinorGC/MajorGC): **0 minor (scavenge), 4 major** in 120.0 s; max pause 2.66 ms, total pause 6.56 ms

| kind | pause ms | heap before | heap after | reason |
| --- | --- | --- | --- | --- |
| major | 2.66 | 2107.8 KiB | 1840.0 KiB | finalize incremental marking via task |
| major | 0.74 | 1846.2 KiB | 1840.0 KiB | finalize incremental marking via task |
| major | 1.40 | 2307.6 KiB | 1837.4 KiB | finalize incremental marking via task |
| major | 1.76 | 2457.8 KiB | 1822.7 KiB | finalize incremental marking via task |
