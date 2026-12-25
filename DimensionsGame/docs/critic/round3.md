## Defects (most severe first)
D1 [MAJOR] cells — big out-of-focus cells and glows near the camera blink out in one frame
   Evidence: three events in the recording (frames extracted with ffmpeg; the frame numbers were checked against the lossless burst b05, MAE 1.1 %).
   (a) Frames 1593→1594 (t=26.550→26.567 s): a large dim teal cell covers the left third of the frame (full x 0–680, whole height), and an orange glow sits at ≈(790,810). Both are gone in the next frame. Mean of region 300x500+50+400 (R,G,B): 1.7/27.5/36.3 at frame 1593, then 1.2/7.9/23.6 at frame 1594 (_work/pop1594.png side by side; _work/dd.png top half = difference x6, the whole left cell lights up).
   (b) Frames 1336→1337 (t=22.267→22.283 s): a soft teal glow at the left edge (full 0–500, 100–700) grows and drifts for 5 frames, then vanishes in one frame. Its green mean goes 70.1→19.1 (_work/pop1336.png, _work/cell_1335_mont.png, frames 1331–1339).
   (c) Frames 1256–1262 (t=20.93–21.03 s): a soft teal glow in the upper right (full ≈1500–2200, 100–600) swells and then disappears over 2 frames. Region mean 61.6 (1260) → 39.9 (1261) → 30.8 (1262) (_work/cell_1260_mont.png).
   The popscan does not flag these (ratio 2.3–2.6, below its threshold of 3), but the raw values in tour/popscan.csv show isolated bumps at exactly these frames.
   What is wrong: objects that pass close to the camera do not leave the frame or fade out. A large soft shape that fills 10–30 % of the dark void simply switches off. Against the black background this reads as a flicker or blink three times in 6 seconds.
   What "fixed" looks like: near cells slide out of the frame, or fade smoothly over several frames (≥ 0.25 s) as they approach the camera. No large area of the void changes brightness from one frame to the next.

D2 [MODERATE] robots — lighting on the left robot row switches on in a single frame
   Evidence: frames 1032→1033 (t=17.200→17.217 s), _work/rob1033.png (crop, half size) and _work/rob1033_full.png (full frames, half size, 1032 above 1033). Region 900x1000+0+300 mean R/G: 82.8/82.8 → 91.7/87.0, and it stays at 92–95 for the following 20 frames. The robot's knee block at full ≈(700–820, 950–1080) changes from grey to bright yellow, the yellow head brightens, and the far left robots gain a warm tint, all between two consecutive frames. Nothing visible switches on that would explain it (the only sparks are on the right side, where they already were).
   What is wrong: a step change in lighting on a large foreground object. It looks like a light popping in, not like a lamp or spark flaring.
   What "fixed" looks like: the warm light fades in over several frames, or is tied to a visible source (spark burst, lamp) that appears at the same moment.

D3 [MINOR] cells — the division waist is still faceted in the still
   Evidence: stills/2_cells.png full 1220–1820,700–1000 (_work/cell_furrow.png, 2x). Straight seam lines cross the cell at y≈735–830 and y≈895–910, with angular kinks in the silhouette at about (1290,815), (1300,905) and (1680,740).
   What is wrong: the furrow is built from visible straight segments. In flight it looks smooth (_work/f1500_half.png, t=25.0 s).
   What "fixed" looks like: a smoothly curved waist with no straight seams.

D4 [MINOR] crystals — thin bright facet-edge lines step on shallow angles
   Evidence: tour/bursts/b01_t04.00_f0.png 160x60+480+10 (_work/rod_lossless.png, 8x, lossless): the lit rim along the lower edge of the horizontal rod (full ≈1120–1280, 370–420) is a dotted, 1-px stair-step line. tour/bursts/b01_strip.png and b02_strip.png (left edge of the pink crystal, top-right crystal edge) show the same.
   What is wrong: high-contrast 1-px rim highlights on near-horizontal edges show as a beaded or serrated line at 1:1.
   What "fixed" looks like: continuous, evenly antialiased rim highlights.

D5 [MINOR] bubbles — stepped outer rims
   Evidence: frame 2640 (t=44.0 s) crop 320x180+1104+1208 at 4x (_work/bub_strip_region.png): the top rim of the large bubble at full ≈1300–1424, 1283–1295 has a serrated 1-px fringe. Also tour/bursts/b17_strip.png and b18_strip.png, and the small bubble at the lower left of _work/bub_bg_check.png (stretched stills/4_bubbles.png).
   What is wrong: unchanged from the last round. The film bands are smooth, but the outermost silhouette of bubbles against the flat sky is stair-stepped.
   What "fixed" looks like: evenly antialiased rims.

D6 [MINOR] bridges — stair-stepped arch and pillar edges
   Evidence: tour/bursts/b22_strip.png (t=56.5 s): the curved arch openings on the right and the thin distant pillars on the left.
   What is wrong: unchanged. Curved high-contrast edges show pixel steps at 4x.
   What "fixed" looks like: clean antialiased curves.

D7 [MINOR] bridges — waterfalls read as columns of separate dashes
   Evidence: stills/5_bridges.png full 1400–1640,860–1380 (_work/br_falls.png, left, 1.5x) and full 1000–1300,0–200 (same file, right, 2x).
   What is wrong: each fall is a stack of short, disconnected soft vertical streaks. There is no continuous veil, and no spray or mist where it breaks up.
   What "fixed" looks like: one continuous falling veil that thins into mist lower down.

D8 [MINOR] portals — distant rifts are still mostly a swirl, and the bubbles rift is washed out
   Evidence: _work/rifts.png (houses still full 1300–1400,430–560; frame 1500 full 1310–1410,630–760; bridges still full 1440–1560,490–660; crystals still full 940–1060,760–930); _work/r_bub.png (stills/4_bubbles.png full 980–1120,550–730); _work/f2760_half.png (t=46.0 s).
   What is wrong: from far away every rift is dominated by the 2D spiral. The destination shows only as a very faint hint (a horizon line in the houses rift, a purple shape in the bridges rift). From about 1 s out each rift opens into a convincing view of the destination (tour/crossings/c*_approach_m60…m12), so this is distance-only. In the bubbles dimension the rift has no coloured halo and is a pale grey lens against the pale sky, easily mistaken for another bubble.
   What "fixed" looks like: the destination is recognisable inside the rift at distance, and the bubbles rift has the same shimmering colour halo as the others so it stands out.

D9 [MINOR] crystals — the floor in the first 4.5 s is an almost featureless dark plane
   Evidence: tour/sheets/sheet_crystals.jpg 1.5–4.5 s; _work/t2.0_br.png (frame 120, full 1280–2560,720–1440); _work/t4.5_bl.png (frame 270, full 0–1280,720–1440).
   What is wrong: now that the hard reflection slabs are gone, the lower 35–45 % of the frame is a flat dark violet surface with only faint, soft glows. It does not read as water or as cavern floor and leaves the bottom of the composition empty.
   What "fixed" looks like: a floor with some readable surface, for example soft rippled reflections of the nearby crystals or scattered geode clusters, so the lower frame carries detail.

Portals note (not a defect): all six crossings are seamless. The real switch happens about 12 frames before the nominal time. I checked frames 582–593 for c0 (_work/x0_mont.png): the view through the rift continues straight into the arrival view, with no flash, freeze or jump. tour/popscan.csv shows a smooth ramp up to about 9–15 as the rim sweeps outward, then an immediate drop at all six crossings (frames 588, 1188, 1788, 2388, 2988, 3588), with no isolated spike. In _work/crossings_all.png (rows c0–c5; approach m60, m36, m24, m12, then m6, 00, p6), the view through each opening rift matches the world you arrive in. The rims shimmer and carry rainbow halos (except in bubbles, see D8).

## Per-dimension summary
Crystals: much improved. The spires now actually refract. In the teal spire at t=6.5 s (_work/t6.5_spire.png), the cellular ceiling shows through, rippled, and the pale light beam behind it continues inside, offset from its position outside. The water slabs are gone, the dispersion cast is a soft rainbow fan, and the striping inside the spires is gone. It has a geode-lit ceiling, floating crystals, sparkles and motes, and a strong composition from 5 s onward. The remaining issues are polish: beaded rim highlights (D4) and an empty dark floor early in the flight (D9).

Robots: still the richest dimension. It has volumetric haze and god-rays, giant turning gears, pumping pistons, rows of dormant robots, drones with searchlights, panel lights, steam and spark showers. The crawling ceiling mesh is gone (lossless values are smooth), and gear silhouettes are clean. The one new issue is a single-frame lighting pop at 17.2 s (D2).

Cells: a beautiful dark void of translucent membranes with nuclei, soft glow, drifting motes and dividing cells, with no banding in the background (stretched check). The end of the dimension is better populated than before. However, large near-camera cells and glows blink out in one frame three times between 21 and 26.6 s (D1), and the waist of the dividing cell is faceted in the still (D3).

Houses: fully delivers the brief and now looks finished. Identical gabled houses run to a fogged horizon in every direction with no seam, along with warm windows, wet streets with lamps, a big moon and stars. Both roof slopes are shingled, the trees have lobed, clumpy crowns, and the distant rows are stable from frame to frame.

Bubbles: luminous and refined. Smooth marbled thin-film colour, all sizes, rising streams, merges and film-burst pops, with no background banding. Only stepped rims remain (D5), plus a rift that is hard to spot (D8).

Bridges: convincingly infinite and Escher-like, with stacked and crossing viaducts, a misty abyss, lanterns, birds and light shafts, and clean fog gradients. Remaining polish: stepped arch edges (D6) and dashed waterfalls (D7).

## Verdict
Defects above MINOR: 2   (BLOCKER 0, MAJOR 1, MODERATE 1, MINOR 7)

## Status of the previous review's defects above MINOR
- Previous D1 [MODERATE] crystals water reflection slabs: FIXED. The bottom-left of stills/0_crystals.png (_work/cr_water_l.png, full 0–900,1200–1440) has no straight-edged panels, and t=4.5 s (_work/t4.5_bl.png) and t=2.0 s (_work/t2.0_br.png) show only soft reflections that fade with distance. The side effect is a rather empty floor, listed as MINOR D9.
- Previous D2 [MODERATE] crystals refraction does not read: FIXED. In frame 390 (t=6.5 s, _work/t6.5_spire.png, full 820–1240,160–580), the cellular ceiling texture is visible inside the teal spire, distorted into ripples, and the pale light beam behind the spire is offset where it is seen through the crystal.
- Previous D3 [MODERATE] robots crawling mesh and ragged silhouettes: FIXED. In the lossless tour/bursts/b05 frames f0/f1 at full (1200–1223, 400), the row reads 94–96 and 95–96, with no ±5 mesh. The ceiling panels in b05_t14.00_f0.png are smooth. The gear silhouette in stills/1_robots.png full 860–1020,120–240 (_work/rob_edge_still.png, 5x) is a clean edge apart from the real gear teeth.
- Previous D4 [MODERATE] houses disc trees: FIXED. At t=36.5 s full 1920–2560,1000–1360 (_work/t36.5_trees.png), the crowns are lobed, clumpy volumes with broken silhouettes all along the row, as they are in b14.
- Previous D5 [MODERATE] houses flat warm roof slopes: FIXED. In stills/3_houses.png full 1580–2220,940–1440 (_work/h_warmroof.png) and its normalized crop (_work/h_warmroof_norm.png), the warm slopes carry the same shingle striation as the cold ones. They differ only in lighting.
- Former MINORs, for the record: D6 spectrum patch fixed (soft rainbow fan, _work/cr_rod_edge.png). D7 striping inside the spires fixed (column x=1760, y=880–909 now reads 116→120 monotonically). D9 empty cells ending improved. D8, D10, D11, D12 and D13 remain as MINOR D3, D5, D7, D6 and D8 above.
