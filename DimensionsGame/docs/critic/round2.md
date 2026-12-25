## Defects (most severe first)
D1 [MODERATE] crystals — water reflections are still opaque, hard-edged slabs in places
   Evidence: stills/0_crystals.png full 0–700,1240–1440 (_work/cr_water_l2.png, 2x): flat blue/purple quadrilaterals with straight vertical edges at full x≈175, ≈280 and ≈430, and a horizontal step under the crystal bases at y≈1320; full 2160–2200,1260–1440 (_work/cr_water.png, lower strip, x≈885–920): a straight hard reflection edge. Tour t=4.5 s full 0–460,1030–1440 (_work/t4.5_refl.png, 1:1): the reflected crystal column is a solid dark-blue slab with a straight right edge at x≈440, and it stays at full strength down to the bottom of the frame. The same at t=2.0 s, full ≈1960–2350,900–1440 (_work/t12_low.png, lower row).
   What is wrong: this is much better than before. The sawtooth zigzags are gone, and at 1.0, 2.0 and 4.0 s the reflections ripple softly. However, the reflection of a nearby crystal still reads as a flat opaque prism that continues below the floor. It has ruler-straight sides, does not fade or blur with distance, and in the still the bottom-left corner breaks into flat coloured panels.
   What "fixed" looks like: each reflection gets dimmer and softer the further it is from the crystal base, its edges are broken up by the ripples, and no straight vertical seams or flat-coloured blocks appear on the water.

D2 [MODERATE] crystals — refraction still does not read
   Evidence: tour t=6.5 s full 800–1300,150–650 and 1700–2200,150–650 (_work/t6.5_xtals.png, 1:1); stills_tiles/0_crystals_tr.png 230–700,0–720; tour/bursts/b03_strip.png (t=8.5 s).
   What is wrong: the crystals now look like translucent gemstones rather than plastic. They have internal veils, rainbow inclusions, lighter facet rims and visible depth (big improvement). But where a spire stands in front of the textured cavern ceiling, the ceiling texture does not continue through it, bent or otherwise. Inside the spire there is only a smooth tinted gradient (t=6.5 s teal spire at full 900–1150,170–600). The brief's "refraction" therefore is never actually visible.
   What "fixed" looks like: background detail (the cellular ceiling, other spires, the portal) shows through each crystal, visibly offset or distorted at the facet boundaries.

D3 [MODERATE] robots — fine pixel-scale mesh that crawls from frame to frame on large surfaces
   Evidence: tour frames 840 and 841 (t=14.000/14.017 s), ceiling panels full 1180–1340,380–500 (_work/ceil_mesh_pair.png, 4x, two frames side by side). Pixel row y=400, x=1200–1223 reads 99,106,101,100,103,99,96,102,95,95,103,100… in frame 840 and 95,103,102,96,99,99,99,108,96,96,100,100… in frame 841. That is a ±5-level pattern with a 2–3 px period that changes every frame. Visible at 1:1 in _work/t14_1to1.png (left third). On the gear faces of the still it is now very faint (±2 levels, _work/rob_mesh_norm.png, normalized). The dark gear silhouettes against the haze have a ragged, speckled 2–6 px fringe (stills/1_robots.png full 880–1000,120–240, _work/rob_edge_still.png 5x; also _work/t14_edge.png, frames 840/841).
   What is wrong: large areas of the robots hall carry a screen-door grain that moves while the camera moves. On a 2560 monitor it reads as fizzing on the ceiling and walls rather than as material detail. Silhouettes against the god-ray haze have torn edges that change from frame to frame.
   What "fixed" looks like: ceiling and wall panels are smooth (or have detail large enough to resolve) and stay still while the camera moves. Gear silhouettes against the haze are clean, evenly antialiased edges.

D4 [MODERATE] houses — street trees still read as flat tilted discs from the high camera
   Evidence: tour t=36.5 s full 1920–2560,1000–1360 (_work/t36.5_trees.png, 2x); tour/bursts/b14_strip.png (left column); stills_tiles/3_houses_tr.png 540–700,640–720 (distant trees).
   What is wrong: near the camera the crowns now have some leafy shading (b14, lower trees). Further down the row, and seen from above, each crown is still a smooth dark ellipse with a sharp lower edge, and the row reads as a line of tilted dishes on sticks.
   What "fixed" looks like: crowns keep a rounded, clumpy volume with a broken silhouette at every distance and view angle.

D5 [MODERATE] houses — warm-side roof slopes are flat, untextured salmon planes in the still
   Evidence: stills/3_houses.png full 1700–2200,950–1400 (_work/h_warmroof.png, 1.5x). A contrast-stretched crop at full 1800–2020,1000–1300 (_work/h_warmroof_norm.png) shows a pure gradient with no shingle pattern. stills_tiles/3_houses_br.png 470–710,50–640.
   What is wrong: during the flight the roof under the camera at t=33.5 s now has shingles on both slopes (_work/t33.5_roof.png), so this is improved. But in the fixed houses pose, the warm-lit slopes of the near row are still single flat planes next to clearly shingled cold slopes, which looks unfinished.
   What "fixed" looks like: every roof slope carries the same shingle texture and edge trim, and the warm side differs only in lighting.

D6 [MINOR] crystals — a hard-edged, fully saturated spectrum patch sits on the horizontal crystal rod
   Evidence: tour t=3.0–4.5 s (tour/sheets/sheet_crystals.jpg, 3.0–4.5 s); _work/t4.0_rgb.png (full 1000–1640,220–520, 2x), with the patch at full ≈1140–1440,280–390.
   What is wrong: the dispersion cast is an opaque, pure blue-to-red block with a straight cut along the rod edge. It looks pasted on.
   What "fixed" looks like: a softer, partially transparent rainbow cast that follows the facet and fades at its ends.

D7 [MINOR] crystals — faint horizontal striping inside the large spires
   Evidence: stills/0_crystals.png full 1700–1900,850–970. A normalized crop (_work/cr_stripe_norm.png) shows horizontal bands with a period of about 9–10 px. The pixel column at x=1760, y=880–909 reads 73,72,71,71,72,73,74,76,77,76,77,77,77,75,74,74,73,73,74,75,76,78,78,79,79,80,80,80,78,78. Also at tour t=8.0 s full 420–660,700–860 (_work/t8_stripe_pair.png, normalized).
   What is wrong: a low-amplitude scanline-like banding (about 3 levels) inside the crystal bodies. It is hard to see unstretched.
   What "fixed" looks like: smooth interiors or irregular veils, with no regular line pattern.

D8 [MINOR] cells — the division waist is faceted in the still
   Evidence: stills/2_cells.png full 1220–1820,700–1000 (_work/cell_furrow.png, 2x): straight seam lines cross the cell at y≈735–820 and y≈895–910, with angular kinks in the silhouette at about (1290,815) and (1680,740).
   What is wrong: the cleavage furrow is now a pinched waist rather than a hoop (better), but in the still it is built from visible straight segments. During the tour it looks smooth (_work/t25.5_cell.png).
   What "fixed" looks like: a smoothly curved waist with no straight seams.

D9 [MINOR] cells — the last part of the dimension gets empty
   Evidence: tour/sheets/sheet_cells.jpg 26.0–28.5 s.
   What is wrong: for about 2.5 s the frame is mostly dark void with a few small cells and the portal.
   What "fixed" looks like: a few mid-distance cells keep drifting through the frame until the portal opens.

D10 [MINOR] bubbles — small residual jaggies in the film bands and on rims
   Evidence: stills/4_bubbles.png full ≈2105–2135,1255–1280 (_work/bub_film.png, lower half, 3x, around x 860–940, y 770–830): a small zigzag in a colour band. In tour/bursts/b17_strip.png and b18_strip.png the bubble rims show stair-stepping at 4x. In _work/bub_bg_stretch.png (t=44.0 s) the large rim at the upper left is stepped.
   What is wrong: the bands are now mostly smooth, marbled flow (big improvement), with a few saw-tooth remnants and slightly stepped rims.
   What "fixed" looks like: fully smooth bands and evenly antialiased rims.

D11 [MINOR] bridges — waterfalls are still streaky
   Evidence: stills/5_bridges.png full 1420–1620,860–1360 (_work/br_fall.png, 2x); stills_tiles/5_bridges_tl.png 1060–1120,0–140.
   What is wrong: the falls are now soft, wider veils (improved), but they still read as a handful of separate parallel light streaks with no spray or mist where they break up.
   What "fixed" looks like: one continuous veil that breaks into mist lower down.

D12 [MINOR] bridges — stair-stepped arch and pillar edges
   Evidence: tour/bursts/b22_strip.png (t=56.5 s; the arch silhouettes on the right and the distant railing pillars on the lower left).
   What is wrong: high-contrast curved and thin edges show visible pixel steps.
   What "fixed" looks like: clean antialiased edges.

D13 [MINOR] portals — the distant rift is still a flat swirl disc
   Evidence: stills/3_houses.png full 1320–1370,445–530; tour/sheets/sheet_cells.jpg 25.0–28.0 s; tour/bursts/b10_strip.png.
   What is wrong: from far away the portal is a 2D spiral sticker. From about 1 s out it opens nicely into a parallax view of the destination (tour/crossings/c*_approach_m60…m12).
   What "fixed" looks like: a hint of the destination world inside the rift even at distance.

Portals note (not a defect): all six crossings are seamless. The pair differences (tour/crossings/c*_pair_diff.png) show only motion edges. I checked the real switch windows in the recording (_work/x0_mont.png for frames 576–599, _work/x4_mont.png for frames 2980–3003). The frame-to-frame change ramps smoothly up as the rift fills the view and falls smoothly after it, with no flash, freeze or jump. The single popscan flag (frame 2988, t=49.8 s, ratio 3.0) is the top of that smooth ramp at the c4 switch, not a pop: tour/pops/p01 _a and _b are nearly identical views. The view through each open rift matches the world you arrive in (approach montages _work/appr_a.png and _work/appr_b.png). The arrival colour wash is now light and short.

## Per-dimension summary
Crystals: clearly improved. The spires now read as translucent gemstones with veils, rainbow inclusions and rims. The cavern has a textured ceiling, geode spheres, dispersion beams, sparkles and motes, and the composition from 5 s onward is attractive. True refraction (background bending) is still not visible (D2). The water still shows opaque straight-edged reflection slabs in places (D1), plus a garish spectrum patch (D6) and faint striping (D7). It is still the weakest dimension, but no longer far behind the others.

Robots: still the strongest. It has warm volumetric haze and god-rays, giant turning gears, pumping pistons, rows of dormant robots, drones with searchlights, panel lights, steam and spark showers. The remaining issue is the pixel-scale mesh that crawls from frame to frame on the ceiling and wall panels, and ragged silhouette fringes against the haze (D3).

Cells: a beautiful, smooth dark void of translucent membranes with nuclei, soft glow, drifting particles and dividing cells. The furrow is now a pinched waist (faceted in the still, D8). The stretched background showed no banding. The last 2.5 s get sparse (D9).

Houses: delivers the brief. Identical gabled houses run to a fogged horizon in every direction with no seam or edge, along with warm windows, wet streets with lamps, a big moon and stars. Shingles now appear on the roofs passed close in flight, but the still's warm slopes are still flat (D5). Trees still turn into flat discs from above (D4).

Bubbles: luminous and much more refined. The thin-film bands are now smooth marbled flow. The bubbles come in many sizes, with rising streams and merges, and the pop effect now looks like a film bursting (a retracting cup with droplets). The background has no banding, as confirmed by pixel values. Only small jaggies remain (D10).

Bridges: very strong and convincingly infinite, with Escher-like stacked and crossing viaducts, a misty abyss, lanterns, birds and light shafts. The saturated navy holes are gone, and deep geometry now fades into the mist. Remaining polish: streaky waterfalls (D11) and stepped edges (D12).

## Verdict
Defects above MINOR: 5   (BLOCKER 0, MAJOR 0, MODERATE 5, MINOR 8)

## Status of the previous review's defects above MINOR
- Previous D1 [MAJOR] crystals water panels: IMPROVED BUT STILL ABOVE MINOR (now MODERATE, D1). The sawtooth zigzags and right-angled blocks seen at 4.0 s are gone (_work/t4.0_water.png), and the ripples are soft. Straight-edged opaque reflection slabs remain in stills/0_crystals.png at the bottom left and at t=4.5 s (_work/t4.5_refl.png).
- Previous D2 [MAJOR] crystals plastic, no refraction: IMPROVED BUT STILL ABOVE MINOR (now MODERATE, D2). They no longer look like plastic: there are translucent veils, inclusions and rims (_work/t6.5_xtals.png). Background distortion through the crystals is still not visible.
- Previous D3 [MODERATE] robots gear-face speckle: IMPROVED BUT STILL ABOVE MINOR (D3). On the gear faces it is down to about ±2 levels (_work/rob_mesh_norm.png). A ±5-level, 2–3 px mesh that changes every frame persists on the ceiling and wall panels (_work/ceil_mesh_pair.png, frames 840/841).
- Previous D4 [MODERATE] bubbles sawtooth thin film: FIXED. The bands are smooth and flowing (_work/bub_film.png). A small remnant is listed as MINOR D10.
- Previous D5 [MODERATE] bridges navy holes: FIXED. The same regions (_work/br_holes.png, full 1500–2000,1100–1440) now show deep geometry fogged to the surrounding pale blue, with no saturated cut-outs.
- Previous D6 [MODERATE] houses disc trees: IMPROVED BUT STILL ABOVE MINOR (D4). Near crowns have leafy shading, but the row at t=36.5 s still reads as tilted dishes (_work/t36.5_trees.png).
- Previous D7 [MODERATE] houses flat warm roof slopes: IMPROVED BUT STILL ABOVE MINOR (D5). Shingles are present at t=33.5 s (_work/t33.5_roof.png), but the warm slopes in stills/3_houses.png are still flat (_work/h_warmroof_norm.png).
