## Defects (most severe first)
D1 [MODERATE] houses — the low pass between the houses strobes at the frame edges
   Evidence: tour time 33.8–35.7 s (frames ≈2030–2140). _work/h_right_pulse.png (frames 2084–2089, full x 1920–2560, whole height, 30 % scale), _work/h_left_pulse.png (frames 2137–2141, full 0–640, 720–1440, half scale), _work/h_full6.png (frames 2100–2105, full frames). Frame-to-frame change in tour/popscan.csv rises from 5–8 to an irregular 11–20 over frames 2048–2120. I also ran my own scan of the whole recording at 64x36, in 16x9 blocks, counting one-frame pulses (a block that jumps by ≥5 levels for exactly one frame and then returns). There are 81 / 173 / 144 / 70 such pulses in the half-seconds starting 34.0 / 34.5 / 35.0 / 35.5 s, against at most 17 per half-second anywhere else in the tour. They sit in the outer block columns (0–1 and 13–15) and reach 100–144 levels.
   What is wrong: when the camera drops to window height and flies down the street, the nearest façades cross the outer quarter of the frame so fast that consecutive frames show unrelated pieces of wall. Bright warm windows appear for a single frame and are gone in the next. In h_right_pulse.png, none of the six consecutive frames shows the same window. The centre of the frame moves smoothly: the second-row chimney on the left drifts by a steady ≈20 px per frame (_work/h_mid6.png). The sides, though, read as flicker or strobing rather than motion.
   What "fixed" looks like: near façades sweep past continuously, so a window can be followed for several frames. In practice the camera stays farther from the walls or flies slower at this height, or the edges are motion-blurred into streaks instead of flashing windows.

D2 [MODERATE] crystals — a large near glow is cut off by a visible square
   Evidence: frames 280–289 (t = 4.67–4.82 s), upper right. _work/glow_sq.png (frames 286, 287, 288; crop 700x500+1860+60, 1:1) and _work/glow_seq3.png (frames 274, 277, 280, 283). In frame 286 the pink glow is bounded by a square of about full x 2243–2475, y 220–450. Pixel check on row y = 330: x 2242→2243 steps (56,18,71)→(71,33,86). Column x = 2350 steps (67,33,79)→(50,16,62) between y = 450 and 451. These single-pixel steps of 15–17 levels sit on a dark background whose neighbouring pixels differ by 1–3 levels.
   What is wrong: a soft, round, pink light wisp near the camera grows large, and its falloff is clipped by its square sprite quad. For about 10 frames the viewer sees a glowing square with straight left, bottom and right edges, not a round glow.
   What "fixed" looks like: the glow fades to the background colour before its edges, so it stays round and soft at any size; or it fades out as it nears the camera.

D3 [MODERATE] cells — a soft white glow flashes for exactly one frame
   Evidence: frame 1488 (t = 24.80 s), full region ≈ 80–166, 850–937 (_work/evC.png = frames 1486–1490, crop 500x400+0+640, 60 % scale). The mean of the 120x120 region at +90+800 is R 0.0 / 36.8 / 0.6 for frames 1487 / 1488 / 1489. Connected-component analysis of the 1487→1488 and 1488→1489 difference images finds this 86x87 blob in both, and no displaced counterpart anywhere else in either neighbouring frame, so the glow is not something moving fast across the view.
   What is wrong: in the dark void, a bright soft dot (peak ≈170 on a background of ≈5–20) exists for 16 ms only. It reads as a blink. The large near-cell blinks of the last round are gone (see the status below), but this one remains.
   What "fixed" looks like: no element of the void appears or disappears in a single frame. Glows fade in and out over several frames, or drift out of the frame.

D4 [MINOR] portals — distant rifts still show a swirl, not the destination
   Evidence: _work/rifts_still.png (the rift in each still at 2x: crystals, robots, houses, bubbles, bridges).
   What is wrong: from a distance, each rift is a 2D spiral tinted towards the destination's colour (amber in crystals, teal in robots, violet in bridges). The destination itself becomes recognisable only in the last second (tour/crossings/c*_approach_m60…m12). The bubbles rift now has a rainbow halo at its tips and no longer looks like another bubble.
   What "fixed" looks like: a recognisable piece of the destination inside the rift at distance.

D5 [MINOR] cells — the waist of the dividing cell is still faceted in the still
   Evidence: stills/2_cells.png full 1150–1950, 400–1000 (_work/c_div.png, 1:1). There is a straight diagonal seam from ≈(1300,810) to (1680,760), a second straight seam near y ≈ 900, and an angular kink in the silhouette at ≈(1270,820).
   What "fixed" looks like: a smoothly curved furrow with no straight seams.

D6 [MINOR] crystals — thin rim highlights are beaded on shallow angles
   Evidence: tour/bursts/b01_t04.00_f0.png 200x100+440+0 at 5x (_work/cr_rim.png). The lit lower edge of the horizontal rod is a dotted 1-px stair-step line.
   What "fixed" looks like: continuous, evenly antialiased rim lines.

D7 [MINOR] bubbles — slightly stepped outer rims
   Evidence: stills/4_bubbles.png 160x90+1080+870 at 6x (_work/bub_rim.png). The silhouette of the bottom bubble against the flat sky shows 1-px steps, softer than last round but still visible at 1:1 on large bubbles.
   What "fixed" looks like: evenly antialiased rims.

D8 [MINOR] bridges — arch curves still show pixel steps
   Evidence: tour/bursts/b22_strip.png (t = 56.5 s): the arch openings on the right.
   What "fixed" looks like: clean antialiased curves.

D9 [MINOR] bridges — the waterfalls are columns of separate dashes
   Evidence: stills/5_bridges.png 300x520+1400+860 (_work/br_falls.png). Short, disconnected vertical streaks form no continuous veil and no mist below.
   What "fixed" looks like: one continuous falling sheet that thins into spray or mist.

D10 [MINOR] crystals — the floor in the first ~4.5 s is a nearly featureless dark plane
   Evidence: tour/sheets/sheet_crystals.jpg 0.0–4.5 s; stills_tiles/0_crystals_bl.png and _br.png (lower 25 %).
   What is wrong: unchanged. The lower 30–40 % of the early frames carries only faint soft reflections.
   What "fixed" looks like: a floor with readable surface detail, such as rippled reflections or geode clusters.

Portals note (not a defect): all six crossings are seamless. Frames 584–591 of every crossing (_work/xs_024.png, _work/xs_135.png, 8 consecutive frames per row) show the rim sweeping outward over a view that already is the destination, with no flash, freeze or jump. tour/popscan.csv ramps down smoothly after each switch (for example 14.3, 12.3, 10.5, 7.9, 3.5, 2.5 at frames 588–593). In _work/crossings_all.png (approach m60, m36, m24, m12, then m6, 00, p6), every opening rift shows the world you arrive in, and in c5 the near crystals appear inside the opening as it widens (_work/c5_right.png). The rims shimmer and carry rainbow halos in all six dimensions.

## Per-dimension summary
Crystals: rich and beautiful. Refracting spires, an agate-banded cavern wall (the swirl lines in the upper right are smooth, real texture; checked with a stretched crop, _work/cr_wall_stretch.png, and pixel values), geode bowls, a dispersion fan, floating crystals, sparkles and motes. Weak points: the square-clipped pink glow at 4.7–4.8 s (D2), the empty dark floor early on (D10) and beaded rim lines (D6).

Robots: still the strongest dimension. Hazy god-rays, giant gears, pistons, rows of dormant robots, drones with searchlights, panel lights, steam and sparks. The single-frame lighting jump of the last round is gone, and I found no new pop or shimmer (bursts b04–b07 have even differences of 18–45 across all three frame pairs).

Cells: a dark void of translucent membranes with nuclei, dividing cells, soft glow and drifting motes. The large near-camera blinks are fixed. One small single-frame glow flash remains at 24.8 s (D3), and the waist of the dividing cell is faceted in the still (D5). Note: the downscaled full still looks posterised in an ordinary viewer, but the 1:1 tiles are smooth. This comes from the viewer, not the image.

Houses: fully delivers the brief. Identical gabled houses run to a fogged horizon in every direction, with warm windows, lamps, trees, a large moon, stars and no seams. The street-level pass at 33.8–35.7 s is the main problem: the near façades strobe at the frame edges (D1).

Bubbles: luminous and well crafted, with marbled thin-film colour, all sizes, rising streams and merges. Fast near bubbles cross the frame cleanly. The rift now has a colour halo. Only slightly stepped rims remain (D7).

Bridges: convincingly endless and Escher-like. Stacked and crossing viaducts, a misty abyss, lanterns, birds, and a fly-through under an arch at 54 s that is clean (a near pier slides out of the left edge at 54.6 s, a normal exit). Polish issues remain: stepped arches (D8) and dashed waterfalls (D9).

## Verdict
Defects above MINOR: 3   (BLOCKER 0, MAJOR 0, MODERATE 3, MINOR 7)

## Status of the previous review's defects above MINOR
- Previous D1 [MAJOR] cells: large near cells and glows blink out in one frame: FIXED. I re-measured the same regions on frames from this recording. Region 300x500+50+400 at frames 1590–1596 holds R/G/B ≈1/7.5–8.1/23–24 throughout, with no step. Region 500x600+0+100 at frames 1332–1338 has G between 14.9 and 16.6, with no drop like the old 70→19. Region 700x500+1500+100 at frames 1256–1263 has G falling smoothly from 34.4 to 33.1. My whole-tour block scan finds no large-area one-frame step in 20–30 s. One small single-frame flash remains, listed as new D3 (MODERATE).
- Previous D2 [MODERATE] robots: the left robot row's lighting switches on in one frame: FIXED. Region 900x1000+0+300 at frames 1030–1035 reads R/G 82.4–82.7 / 82.5–82.7 in every frame. The old step of 82.8→91.7 at 1032→1033 is gone.
- Previous MINORs, for the record: D3 cells waist still faceted (now D5). D4 crystal rim beading unchanged (D6). D5 bubble rims slightly improved but still MINOR (D7). D6 bridges arches unchanged (D8). D7 waterfalls unchanged (D9). D8 distant rifts improved, since the bubbles rift now has a halo, but are still swirl-dominated (D4). D9 crystals dark floor unchanged (D10).
