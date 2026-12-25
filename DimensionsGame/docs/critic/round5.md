## Defects (most severe first)
D1 [MINOR] portals — distant rifts still show a swirl, not the destination
   Evidence: _work/rifts_still.png (the rift in the crystals, robots, houses, bubbles and bridges stills, enlarged 2–3.2x); tour/sheets/sheet_robots.jpg 14.0–18.0 s, sheet_bubbles.jpg 40.0–47.5 s.
   What is wrong: from a distance, each rift is still a 2D spiral tinted towards the destination's colour. The destination becomes recognisable only in roughly the last 1–1.5 s (robots rift at 18.5 s, houses-in-cells rift at 28.0 s). The houses rift is a pale, almost colourless swirl. The bubbles rift is a faint lens outline that reads as one more bubble (stills_tiles/4_bubbles_tl.png around 1050,625).
   What "fixed" looks like: a recognisable piece of the destination inside the rift even from a distance.

D2 [MINOR] cells — the waist of the dividing cell is still faceted in the still
   Evidence: stills/2_cells.png full 1150–1950 x 400–1000 (_work/c_div.png, 1:1). A straight diagonal seam runs from about (1280,820) to (1680,740), a second straight seam sits near y ≈ 890, and the silhouette has an angular kink at about (1270,820).
   What "fixed" looks like: a smoothly curved furrow with no straight seams.

D3 [MINOR] crystals — thin rim highlights are beaded on shallow angles
   Evidence: tour/bursts/b01_t04.00_f0.png 200x100+440+0 at 5x (_work/cr_rim.png). The lit edge of the diagonal rod is a dotted, stair-stepped 1-px line.
   What "fixed" looks like: continuous, evenly antialiased rim lines.

D4 [MINOR] bubbles — slightly stepped outer rims
   Evidence: stills/4_bubbles.png 160x90+1080+870 at 6x (_work/bub_rim.png). The silhouette of the bubble against the flat sky shows 1-px steps. They are soft and only visible when enlarged.
   What "fixed" looks like: evenly antialiased rims.

D5 [MINOR] bridges — arch curves show pixel steps; near stone faces carry vertical streaks
   Evidence: tour/bursts/b22_strip.png (t = 56.5 s), the arch openings and spandrels; _work/br_arch.png (stills/5_bridges.png 260x300+1380+920 at 3x), the left inner edge of the arch.
   What is wrong: the arch edges step at the pixel level. On the near pale stone faces in b22, the texture runs as fine vertical streaks rather than blocks.
   What "fixed" looks like: clean antialiased curves and stone texture that reads as masonry at close range.

D6 [MINOR] bridges — the waterfalls are columns of separate dashes
   Evidence: stills/5_bridges.png 300x520+1400+860 (_work/br_falls.png).
   What is wrong: unchanged from the last review. Short, disconnected, soft vertical streaks form no continuous veil and no mist below.
   What "fixed" looks like: one continuous falling sheet that thins into spray or mist.

D7 [MINOR] crystals — the floor in the first ~4.5 s is a nearly featureless dark plane
   Evidence: tour/sheets/sheet_crystals.jpg 0.0–4.5 s; stills_tiles/0_crystals_bl.png (lower third: only faint soft reflections below y ≈ 540).
   What "fixed" looks like: a floor with readable surface detail, such as rippled reflections or geode clusters.

Portals note (not a defect): all six crossings are seamless. In tour/popscan.csv, the change per frame ramps up smoothly while the rim sweeps out and drops smoothly after the switch, for example 12.8, 13.8, 14.3, 12.3, 10.5, 7.9, 3.5, 2.5 at frames 586–593. The other five crossings follow the same shape. There is no flagged frame anywhere in the tour. In _work/xs_012.png and _work/xs_345.png (approach m60, m36, m24, m12, then m6, 00, p6 for every crossing), each opening rift shows the world you arrive in, and the far side lines up with what you see after the crossing. The rims shimmer and carry rainbow halos in all six dimensions.

Temporal checks I ran: I decoded the whole tour to 64x36 and 128x72 and scanned for one-frame pulses and isolated one-frame steps (blocks of 160 px and 20 px). I inspected every larger hit on full-resolution frames. All of them were geometry or glows moving fast across the frame and leaving it continuously: the arch fly-through at 54.3 s (_work/m_3257r.png), the pier exiting at 54.65 s (_work/br_pier.png), the near deck at 56.0 s (_work/m_3365.png, _work/br_3360.png), the lit pier face at 52.2 s (_work/m_3131.png; its mean rises and falls 74→90→109→127→115→95→76 with no jump), and drifting cell glows at 25.3, 26.35 and 27.3 s (_work/cell_1517.png, cell_1580.png, cell_1635.png). None of them appeared or vanished in place. The burst difference images have even means across all three frame pairs in every burst (for example b12: 50.9 / 51.4 / 51.5; b02: 55.7 / 53.0 / 52.0).

## Per-dimension summary
Crystals: rich and beautiful. Refracting spires, an agate-banded cavern wall, geode bowls, a dispersion fan, floating crystals, sparkles and motes. The square-clipped pink glow is gone: at 4.6–4.9 s it is a round, soft orb that drifts out of the view. Only polish issues remain: beaded rim lines (D3) and the empty dark floor early on (D7).

Robots: still the strongest dimension. Hazy god-rays, giant gears, pistons, rows of dormant robots, drones with searchlights, panel lights, steam and sparks. The bursts (b04–b07) are clean, and I found no pop or shimmer.

Cells: a dark void of translucent membranes with nuclei, dividing cells, soft subsurface glow and drifting motes. The single-frame glow flash is gone. Every soft glow I traced drifts and leaves the frame over several frames. Only the faceted waist of the dividing cell remains (D2). The full still looks posterised when scaled down, but the 1:1 tiles are smooth (_work/c_bigrim.png), so this comes from the scaling, not from the image.

Houses: fully delivers the brief. Identical gabled houses run to a fog-softened horizon in every direction, with warm windows, street lamps, trees, a large moon and stars. I found no seams, and the horizon fades softly into fog (_work/h_horizon.png). The flight now stays above the roofs, so the near façades no longer strobe. Windows at the frame edges can be followed from frame to frame (_work/h_right6.png).

Bubbles: luminous and well crafted, with marbled thin-film colour, bubbles of all sizes, rising streams, merges and pop sprays (droplet bursts visible in stills_tiles/4_bubbles_tl.png). The rims are only slightly stepped (D4). The rift is faint at a distance (D1).

Bridges: convincingly endless and Escher-like. Stacked and crossing viaducts, a misty abyss, lanterns, birds, and a clean fly-through under an arch at 54.3 s. Polish issues remain: stepped arches and streaky near stone (D5), and dashed waterfalls (D6).

## Verdict
Defects above MINOR: 0   (BLOCKER 0, MAJOR 0, MODERATE 0, MINOR 7)

## Status of the previous review's defects above MINOR
- Previous D1 [MODERATE] houses: the low pass between the houses strobes at the frame edges. FIXED. Over 33.8–35.7 s the camera now flies above the roofs (tour/sheets/sheet_houses.jpg). I used the same method as the previous review: a 16x9 block scan of the 64x36 recording, counting one-frame pulses of at least 5 levels. It now finds 2 / 3 / 1 / 2 pulses in the half-seconds starting 34.0 / 34.5 / 35.0 / 35.5 s, against 81 / 173 / 144 / 70 before. The highest count anywhere outside the portal crossings is 9 (33.5 s). Frames 2084–2089 at the right edge (_work/h_right6.png) show the same houses and windows moving steadily from frame to frame.
- Previous D2 [MODERATE] crystals: a large near glow is cut off by a visible square. FIXED. Frames 274–294, crop 700x500+1860+60 (_work/m_glow.png, and _work/glow_str.png contrast-stretched with -level 0%,40%) show a round, soft-edged orb with no straight edges. Pixel check on frame 286, row y = 330, x 2236–2251: 44, 44, 44, 44, 48, 48, 48, 49, 50, 52, 62, 65, 67, 71, 77, 81 (R). This is a gradual ramp with no single step. Rows y = 200, 260 and 400 across x 2240–2249 are flat (21, 28 and 22–23). The old step of 15–17 levels at x 2242→2243 is gone.
- Previous D3 [MODERATE] cells: a soft white glow flashes for exactly one frame. FIXED. The region 120x120+90+800 has mean R 0.20 / 0.00 / 0.00 / 0.00 / 0.16 / 0.57 / 0.10 / 0.00 / 0.50 for frames 1484–1492, against 36.8 in frame 1488 before. The remaining maxima of 63–183 are single small motes (_work/m_cellflash.png). My isolated-step scan of 20–30 s finds no in-place appearance. Every soft glow it flagged drifts out of the frame over several frames.
- Previous MINORs, for the record: distant rifts are still swirl-dominated (D1). The cells waist is still faceted (D2). Crystal rim beading is unchanged (D3). Bubble rims are unchanged (D4). Bridge arches are unchanged (D5, which now also notes the streaky near stone). The waterfalls are unchanged (D6). The crystals dark floor is unchanged (D7).
