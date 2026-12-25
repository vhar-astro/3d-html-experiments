// ===================================================================
// The shaft: brick lining, guides and buntons, pumping main, cables,
// depth boards, landings at the four stops, water in the sump
// ===================================================================
const shaftAir = addAir({ d: (x, y, z) => max(hypot(x, z) - SHAFT_R, y - 3, SUMP_Y - y), r: null, box: [-SHAFT_R, SUMP_Y, -SHAFT_R, SHAFT_R, 3, SHAFT_R], lined: true, name: 'shaft' });

function buildShaft() {
  const S = world.shaft, g = new Mesher(), st = new Mesher(), R = SHAFT_R, bottom = LEVEL_Y[3];
  // brick lining in lifts, openings cut out at the insets
  const lift = 9.144, n = ceil(-SUMP_Y / lift);
  for (let i = 0; i < n; i++) {
    const y1 = -i * lift, y0 = max(SUMP_Y, y1 - lift), wet = sstep(-240, -275, y0), sky = (y) => y > -.35 ? .5 : .0; const near = LEVEL_Y.slice(1).some(l => y0 < l + 6 && y1 > l - 1.5);
    g.set({ layer: 'brick', tint: V.mix([.45, .64, .80], [.35, .50, .61], wet), sky: 0, dirt: .52 + .2 * wet, lime: near ? .55 : .10, glow: 0 }); const m = g.mark();
    g.patch(near ? 96 : 48, near ? 40 : 4, (u, v) => { const t = u * TAU, y = mix(y0, y1, v); return [cos(t) * R, y, sin(t) * R, t * R, y]; });
    if (near) g.clip(m, (x, y, z) => airAt(x, y, z, shaftAir));
  }
  // curb rings between lifts
  g.set({ layer: 'stone', tint: [.55, .52, .48], dirt: .55, lime: 0 }); for (let i = 1; i < n; i += 3) { const y = -i * lift; if (LEVEL_Y.some(l => y > l - .6 && y < l + 3.6)) continue; g.push().move(0, y, 0).rotX(-PI / 2); g.lathe([[R, -.12], [R - .05, -.12], [R - .05, .12], [R, .12]].map(q => q), 48); g.pop(); }
  // sump water
  g.set({ layer: 'paint', tint: [.020, .026, .024], dirt: 0, lime: 0 }); g.push().move(0, SUMP_Y + 1.6, 0).rotX(-PI / 2); g.disc(0, R, 40, 1); g.pop();
  addMesh(g, MAT.solid, S);

  // buntons: girders across the shaft at both cage ends, every 10 yards; steel guides between them
  const bt = [], gx = 1.52, half = sqrt(R * R - gx * gx) + .02, free = (y) => !LEVEL_Y.some(l => y > l - .35 && y < l + 2.75);
  for (let y = -4.572; y > SUMP_Y + 3; y -= 4.572) if (free(y)) for (const s of [-1, 1]) bt.push(mat4(s * gx, y, 0));
  const b = new Mesher(); b.set({ layer: 'rust', tint: [.80, .82, .88], sky: 0, dirt: 0, lime: 0, glow: 0 }); b.I([0, 0, -half], [0, 0, half], .20, .10, [0, 1, 0], .014); for (const z of [-CAGE_Z, CAGE_Z]) b.box(-.07, -.13, z - .09, .07, .13, z + .09); addInstances(b, MAT.solid, bt, S, { chunk: 30, axis: 'y' });
  st.set({ layer: 'rust', tint: [1.0, 1.0, 1.02], sky: 0, dirt: 0, lime: 0, glow: 0 }); const seg = []; for (let k = 0; k < 4; k++) { const top = k === 0 ? 0 : LEVEL_Y[k], a = top - .3, c = k < 3 ? LEVEL_Y[k + 1] + 2.7 : SUMP_Y + 2.2; seg.push([a, c]); } seg.push([12.6, 2.7]);
  for (const [a, c] of seg) for (const s of [-1, 1]) for (const z of [-CAGE_Z, CAGE_Z]) { if (a > 0) st.set({ sky: .15 }); st.box(s * 1.43 - .045, c, z - .035, s * 1.43 + .045, a, z + .035, 'yY'); st.set({ sky: 0 }); }
  st.set({ sky: .15, layer: 'paint', tint: TINT.steelDark }); for (const y of [2.95, 7.3, 11.9]) for (const s of [-1, 1]) st.I([s * 1.55, y, -1.42], [s * 1.55, y, 1.55], .16, .1, [0, 1, 0]);
  // pumping main, compressed air pipe, cables: held by brackets on the wall
  const pipe = (ang, r, tint, off, y0, y1) => { const x = cos(ang) * (R - off), z = sin(ang) * (R - off); st.set({ layer: 'paint', tint, sky: 0, dirt: .45, lime: 0 }); st.cyl([x, y0, z], [x, y1, z], r, r, 14, 0); for (let y = y1 - 3; y > y0; y -= 4.572) { st.cyl([x, y - .035, z], [x, y + .035, z], r * 1.32, r * 1.32, 14); st.bar([x, y - .3, z], [cos(ang) * (R + .05), y - .3, sin(ang) * (R + .05)], .06, .06); } };
  pipe(PI * .5 + .22, .13, [.20, .22, .24], .24, LEVEL_Y[2] + 2.9, -.6); pipe(PI * .5 + .22, .13, [.20, .22, .24], .24, bottom + 3.9, LEVEL_Y[2] - .6); pipe(PI * .5 - .20, .075, [.42, .12, .06], .16, bottom + 3.4, -.6); pipe(-PI * .5 + .25, .10, [.24, .27, .24], .20, bottom + 3.9, -.6);
  st.set({ layer: 'paint', tint: [.035, .035, .038], dirt: .1 }); for (let i = 0; i < 4; i++) { const t = -PI * .5 - .16 - i * .055, x = cos(t) * (R - .06), z = sin(t) * (R - .06); st.cyl([x, bottom + 3.4, z], [x, -.4, z], .024, .024, 7, 0); }
  // depth boards every 25 yards, a lamp beside every second one
  for (let d = 25; d < 300; d += 25) { const y = -d * YD; if (d % 100 === 0) continue; for (const e of [-1, 1]) { const t = e * .50; putSign('shaft', `${d}\nyards`, [cos(t) * (R - .06), y + .34, sin(t) * (R - .06)], [-cos(t), 0, -sin(t)], .56, .44, { bg: '#f4f1e6', fg: '#14161a', border: true, sizes: [1.7, .8] }); } lampFitting(st, 'bulkhead', R - .17, y + .74, 0, { power: 3.0, radius: 13, glow: .5 }); }
  lampFitting(st, 'bulkhead', .52, -6.2, R - .16, { power: 2.4, radius: 12, glow: .5 }); lampFitting(st, 'bulkhead', .3, bottom - 4.6, R - .2, { power: 1.6, radius: 9, glow: .4 });

  // landings: plates between the inset floor and the cage, gates at the empty side, name boards
  const names = ['BANK', '100 YARDS LEVEL', '200 YARDS LEVEL', 'PIT BOTTOM'], sub = ['surface', 'old workings and stables', 'haulage road and pumps', '300 yards: to the coal face'];
  for (let k = 0; k < 4; k++) {
    const y = LEVEL_Y[k], sky = k ? 0 : .13;
    for (const s of [-1, 1]) for (const e of [-1, 1]) { const x0 = 1.37, zc = e * CAGE_Z, m = st.mark(); st.set({ layer: 'checker', tint: [1.1, 1.1, 1.1], sky, dirt: .35, lime: 0 }); st.box(min(s * x0, s * 2.5), y - .05, zc - .60, max(s * x0, s * 2.5), y + .004, zc + .60); st.set({ layer: 'rust', tint: [1, 1, 1.05], dirt: 0 }); for (const q of [-.32, .32]) st.box(min(s * x0, s * 2.5), y, zc + q - .02, max(s * x0, s * 2.5), y + .04, zc + q + .02); st.set({ layer: 'paint', tint: TINT.steelDark, dirt: .4 }); st.box(min(s * x0, s * (x0 + .1)), y - .26, zc - .62, max(s * x0, s * (x0 + .1)), y - .05, zc + .62); }
    if (k) for (const s of [-1, 1]) putSign('shaft', `${names[k]}\n${sub[k]}`, [s * (R + .56), y + 2.38, 0], [s, 0, 0], 1.7, .40, { bg: '#24557a', fg: '#ffffff', border: '#ffffff', sizes: [1.5, .95] });
  }
  addMesh(st, MAT.two, S);
}
