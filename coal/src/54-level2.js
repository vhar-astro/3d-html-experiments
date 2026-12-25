// ===================================================================
// 200 yards: haulage road with a locomotive, pump house, water lodge
// ===================================================================
const Y2 = LEVEL_Y[2], R2 = {};
R2.inset = road([-9, 0], [9, 0], Y2, 2.5, 1.9, 3.3, { lined: true, name: '200 yards inset' });
R2.east = road([8.5, 0], [53, 0], Y2, 2.2, 1.4, 2.9, { name: 'Haulage road', amp: .2 });
R2.west = road([-46, 0], [-8.5, 0], Y2, 2.2, 1.4, 2.9, { name: 'West road', amp: .2 });
R2.pass = road([-25, 1.7], [-25, 4.4], Y2, 1.15, 1.4, 2.25, { lined: true, name: 'Pump house' });
R2.pump = room(-32, Y2, 4.0, -18.4, Y2 + 3.5, 9.4, { lined: true, name: 'Pump house' });
R2.lodge = road([-14, -1.7], [-14, -19], Y2, 1.9, 1.1, 2.3, { name: 'Water lodge', amp: .24 });

function lineRoom(g, R, wallSkin, roofSkin, floorSkin, step = .4) {
  const b = R.box, cut = (x, y, z) => airAt(x, y, z, R), P = (nx, ny, fn, fl) => g.patch(max(1, ceil(nx / step)), max(1, ceil(ny / step)), fn, fl), X = b[3] - b[0], Y = b[4] - b[1], Z = b[5] - b[2]; let m = g.mark(); g.set(wallSkin);
  P(X, Y, (u, v) => [mix(b[0], b[3], u), mix(b[1], b[4], v), b[2], u * X, v * Y]); P(X, Y, (u, v) => [mix(b[0], b[3], u), mix(b[1], b[4], v), b[5], u * X, v * Y], true); P(Z, Y, (u, v) => [b[0], mix(b[1], b[4], v), mix(b[2], b[5], u), u * Z, v * Y], true); P(Z, Y, (u, v) => [b[3], mix(b[1], b[4], v), mix(b[2], b[5], u), u * Z, v * Y]);
  g.set(roofSkin); P(X, Z, (u, v) => [mix(b[0], b[3], u), b[4], mix(b[2], b[5], v)]); g.set(floorSkin); P(X, Z, (u, v) => [mix(b[0], b[3], u), b[1], mix(b[2], b[5], v)], true); g.clip(m, cut);
}
function locoMesh() {     // small battery-diesel mine locomotive, 3.3 m, along x, cab at -x
  const g = new Mesher(), y0 = .098; g.set(PAINT([.62, .36, .05], .30)); g.cbox(.35, .82, 0, 2.3, .66, .98, .05); g.cbox(.35, 1.17, 0, 2.2, .06, .86, .02); g.set(PAINT([.07, .07, .075], .3)); g.cbox(0, .40, 0, 3.3, .22, .92, .03); g.set(PAINT([.62, .36, .05], .30)); g.cbox(-1.40, .72, 0, .10, .50, .98, .02); g.cbox(-1.1, .68, .47, .7, .42, .05, .015); g.cbox(-1.1, .68, -.47, .7, .42, .05, .015);
  for (const x of [-1.42, -.80]) for (const z of [-.45, .45]) g.bar([x, .9, z], [x, 1.62, z], .05, .05); g.cbox(-1.1, 1.66, 0, .86, .06, 1.02, .02); g.set(PAINT([.10, .055, .035], 0)); g.cbox(-1.18, .62, 0, .34, .10, .5, .03); g.set(PAINT(TINT.black, 0)); g.cyl([-.78, 1.0, .12], [-.95, 1.12, .12], .012, .012, 6); g.push().move(-.95, 1.12, .12).rotY(PI / 2).rotX(-.6); for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, b = (i + 1) / 16 * TAU; g.cyl([cos(a) * .13, sin(a) * .13, 0], [cos(b) * .13, sin(b) * .13, 0], .011, .011, 5, 0); } g.pop();
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) g.box(-.4 + i * .14, .66, s * .492 - .006, -.32 + i * .14, 1.0, s * .492 + .006); g.set(STEELY); for (const x of [-.72, .72]) for (const s of [-1, 1]) { g.cyl([x, y0 + .20, s * .25], [x, y0 + .20, s * .335], .20, .20, 20); g.cyl([x, y0 + .20, s * .245], [x, y0 + .20, s * .262], .225, .225, 20); } for (const s of [-1, 1]) g.cbox(s * 1.70, .42, 0, .12, .24, .5, .03);
  g.set(PAINT(TINT.black, .1)); g.cyl([1.48, .98, 0], [1.60, .98, 0], .14, .15, 20); g.set({ layer: 'stone', tint: [1, .9, .7], glow: .95, dirt: 0 }); g.cyl([1.60, .98, 0], [1.612, .98, 0], .125, .125, 20); g.set({ glow: .6, tint: [.9, .08, .04] }); g.cyl([-1.46, 1.0, .3], [-1.475, 1.0, .3], .04, .04, 12); g.set({ glow: 0 }); return g;
}
const train = { parts: [], solid: [], x: 18, v: 0, dir: 1, wait: 3 };
function buildLevel2() {
  const S = world.L2, g = new Mesher(), m = new Mesher(), sl = [], y = Y2, L = Object.values(R2), skin = { layer: 'brick', tint: [.95, .92, .88], sky: 0, dirt: .40, lime: .58, glow: 0 }, floorS = { layer: 'floor', tint: [1.1, 1.05, 1], sky: 0, dirt: .1, lime: 0, glow: 0 };
  lineRoad(g, R2.inset, skin, floorS); lineRoad(g, R2.pass, { ...skin, lime: .8 }, { layer: 'slab', tint: [1.2, 1.2, 1.15], sky: 0, dirt: .2, lime: 0, glow: 0 }, { step: .25 });
  ringWall(g, 9.0, -1, y, 2.6, 3.4, { ...skin, lime: .3 }, R2.east); ringWall(g, -9.0, 1, y, 2.6, 3.4, { ...skin, lime: .3 }, R2.west);
  lineRoom(g, R2.pump, { ...skin, lime: .92, dirt: .12, tint: [1.05, 1.02, .95] }, { layer: 'stone', tint: [.9, .88, .84], sky: 0, dirt: .2, lime: .4, glow: 0 }, { layer: 'tile', tint: [.9, .9, .9], sky: 0, dirt: .15, lime: 0, glow: 0 });
  track(g, sl, [[2.5, CAGE_Z], [7, CAGE_Z], [12, 0], [50, 0]], y); track(g, sl, [[2.5, -CAGE_Z], [7, -CAGE_Z], [12, 0]], y); track(g, sl, [[-2.5, CAGE_Z], [-7, CAGE_Z], [-12, 0], [-40, 0]], y); track(g, sl, [[-2.5, -CAGE_Z], [-7, -CAGE_Z], [-12, 0]], y);
  supportRoad(R2.east, S, { s0: .7, step: 1.4, boards: .40, seed: 31 }); supportRoad(R2.west, S, { s0: .7, step: 1.4, boards: .34, seed: 32 }); supportRoad(R2.lodge, S, { s0: 1.0, step: 1.7, boards: .3, seed: 33 });
  // pump house: two pumps, starters, delivery pipes to the shaft
  for (const x of [-29.4, -21.6]) pumpMesh(m, x, y, 7.2, 1.12); m.set(PAINT(TINT.maroon, .25)); for (const x of [-29.4 - .616, -21.6 - .616]) { m.cyl([x, y + 1.66, 7.2], [x, y + 2.85, 7.2], .14, .14, 14); m.cyl([x, y + 2.85, 7.2], [x, y + 2.85, 4.6], .14, .14, 14); m.cyl([x - .784, y + .74, 7.2], [x - .784, y + .74, 9.38], .17, .17, 14); m.cyl([x, y + 2.2, 7.06], [x, y + 2.2, 7.34], .24, .24, 16); m.push().move(x + .30, y + 2.2, 7.2).rotY(PI / 2); for (let i = 0; i < 14; i++) { const a = i / 14 * TAU, b = (i + 1) / 14 * TAU; m.cyl([cos(a) * .16, sin(a) * .16, 0], [cos(b) * .16, sin(b) * .16, 0], .014, .014, 5, 0); } m.pop(); }
  m.cyl([-30.02, y + 2.85, 4.6], [-20.0, y + 2.85, 4.6], .15, .15, 14); m.set(PAINT(TINT.blueGrey, .2)); for (let i = 0; i < 3; i++) { m.cbox(-27.2 + i * 1.0, y + 1.0, 9.12, .86, 2.0, .46, .02); m.set(PAINT([.03, .03, .03], .05)); m.cbox(-27.2 + i * 1.0, y + 1.55, 8.88, .34, .26, .03, .01); m.set(PAINT([.9, .88, .8], .05)); m.box(-27.32 + i * 1.0, y + 1.50, 8.855, -27.08 + i * 1.0, y + 1.62, 8.864); m.set(PAINT(TINT.blueGrey, .2)); } for (const x of [-30, -26.8, -23.6, -20.4]) m.I([x, y + 3.40, 4.0], [x, y + 3.40, 9.4], .22, .12);
  for (const x of [-29.2, -25.2, -21.2]) lampFitting(m, 'tube', x, y + 3.2, 6.6, { power: 4.6, radius: 9, len: 1.4 });
  putSign('L2', 'PUMP HOUSE', [-25, y + 2.55, 2.12], [0, 0, -1], 1.5, .30, { bg: '#24557a', fg: '#fff', border: '#fff' }); putSign('L2', 'No. 1 PUMP', [-29.4, y + 2.62, 9.37], [0, 0, -1], 1.0, .22, { border: true }); putSign('L2', 'No. 2 PUMP', [-21.6, y + 2.62, 9.37], [0, 0, -1], 1.0, .22, { border: true });
  // pipes along the west road to the shaft, cables on the other side
  m.set(PAINT([.20, .22, .24], .45)); { const p = [[-24.1, y + 2.0, 2.02]]; for (let x = -23; x <= -9; x += 2) p.push([x, y + 1.95, 2.02]); p.push([-8, y + 2.1, 2.2], [-2.7, y + 2.35, 2.2]); m.tube(p, .12, 12); }
  m.set(PAINT(TINT.black, .1)); for (const [a, b] of [[-44, -9], [9, 50]]) for (let i = 0; i < 2; i++) { const p = []; for (let x = a; x <= b; x += .7) p.push([x, y + 1.95 + i * .12 - .07 * abs(sin((x - a) * PI / 2.8)), -2.02 + i * .04]); m.tube(p, .022, 6); }
  // water lodge behind a low dam
  { const w = new Mesher(); w.push().move(-14, y + .46, -10.8).rotX(-PI / 2); w.face(2, 1, 0, -2.5, 2.5, -8.0, 8.0); w.pop(); addMesh(w, MAT.water, S); g.set({ ...skin, lime: .2, dirt: .55 }); g.box(-16.4, y - .2, -3.05, -11.6, y + .62, -2.75); solidBox(-16.4, y - .2, -3.05, -11.6, y + .62, -2.75); m.set(PAINT(TINT.maroon, .3)); m.tube([[-13, y + .3, -5.0], [-13, y + 1.0, -4.0], [-13, y + 1.05, -2.2], [-13.3, y + 1.3, -1.9]], .09, 12, true); putSign('L2', 'WATER LODGE\nDEEP WATER', [-14, y + 1.62, -2.0], [0, 0, 1], 1.35, .42, { bg: '#c81f1a', fg: '#fff' }); lampFitting(m, 'bulkhead', -14, y + 2.12, -7, { power: 2.8, radius: 10 }); }
  // blind heading at the east end, fence at the west end
  const pr = []; for (const [x, z] of [[50.4, -1.6], [50.4, 1.6], [51.8, -1.5], [51.8, 1.55]]) pr.push(mat4(x, y, z, 0, 1, 2.35, 1)); addInstances(propMesh(), MAT.solid, pr, S); m.set({ layer: 'lumps', tint: [1.5, 1.5, 1.5], sky: 0, dirt: 0, lime: .35, glow: 0 }); heap(m, 50.9, 53.3, -1.9, .9, y - .1, 1.05, 5, { layer: 'lumps', tint: [1.5, 1.5, 1.5], sky: 0, dirt: 0, lime: .5, glow: 0 }, 16, 16);
  putSign('L2', 'HEADING STOPPED', [49.9, y + 2.35, 0], [-1, 0, 0], 1.5, .28, { bg: '#c81f1a', fg: '#fff' });
  m.set({ layer: 'timber', tint: [.9, .8, .7], sky: 0, dirt: .3, lime: 0 }); for (const s of [-1, 1]) m.bar([-41.2, y + .1, -1.9 * s], [-41.2, y + 1.9, 1.9 * s], .05, .16, [1, 0, 0]); for (const z of [-1.95, 1.95]) m.bar([-41.2, y, z], [-41.2, y + 2.0, z], .10, .10); putSign('L2', 'OLD ROAD\nNO ENTRY', [-41.1, y + 1.08, 0], [1, 0, 0], .95, .45, { bg: '#c81f1a', fg: '#fff' });
  hangSign('L2', 'HAULAGE ROAD  ▶', [10.2, y + 2.55, 0], 'x', 1.7, .28, { bg: '#24557a', fg: '#fff', border: '#fff', back: '◀  HAULAGE ROAD' }); hangSign('L2', 'SHAFT', [-9.9, y + 2.55, 0], 'x', 1.0, .28, { bg: '#24557a', fg: '#fff', border: '#fff', back: 'PUMP HOUSE' });
  for (const x of [-6, 6]) lampFitting(m, 'tube', x, y + 3.1, 0, { power: 4.0, radius: 10 }); for (let x = 13; x < 52; x += 7.5) lampFitting(m, 'bulkhead', x, y + 2.74, .1, { power: 3.8, radius: 11 }); for (let x = -13; x > -44; x -= 8) lampFitting(m, 'bulkhead', x, y + 2.74, .1, { power: 3.6, radius: 11 });
  const tb = []; for (let i = 0; i < 4; i++) tb.push(mat4(-28.8 - i * 2.32, y, 0, i % 2 ? PI : 0)); addInstances(tubMesh([.20, .18, .15], true), MAT.solid, tb, S); 
  // train
  const lo = addMesh(locoMesh(), MAT.solid, S), tg = tubMesh([.17, .20, .23], true, 9).build(); train.parts = [lo]; for (let i = 0; i < 5; i++) train.parts.push(addMesh(tg, MAT.solid, S)); for (const o of train.parts) o.frustumCulled = false;
  for (const [dx, h, a, b] of [[0, [1.76, .62, .5], 0, .62], [-1.1, [.46, .24, .52], 0, 1.46], [-7.54, [5.59, .57, .47], 0, .57]]) { solids.push({ c: [0, y + b, 0], h }); train.solid.push([solids.at(-1), dx]); } stepTrain(0);
  solidTubs(-35.76, -28.8, y, 0); solidBox(-27.64, y, 8.84, -24.76, y + 2.0, 9.4); for (const x of [-29.4, -21.6]) { solidBox(x - 1.42, y, 6.66, x + 1.42, y + 1.26, 7.74); solidBox(x - .78, y + 1.2, 7.04, x - .46, y + 2.9, 7.36); }
  addInstances(sleeperGeo(), MAT.solid, sl, S, { chunk: 26 }); addMesh(g, MAT.solid, S); addMesh(m, MAT.two, S);
  return buildRock(L, S, { y, h: .25, ny: 22, lime: (x, yy, z) => .26 * sstep(.1, .8, yy - y) });
}
function stepTrain(dt) {
  const T = train; if (T.wait > 0) { T.wait -= dt; T.v = 0; } else { const end = T.dir > 0 ? 46 : 27, d = (end - T.x) * T.dir, want = min(2.4, sqrt(max(0, 1.1 * d)) + .03); T.v = min(want, T.v + .5 * dt); T.x += T.dir * T.v * dt; if (d < .03) { T.dir *= -1; T.wait = 5; } }
  T.parts.forEach((o, i) => { o.matrix.makeTranslation(i === 0 ? T.x : T.x - 2.9 - (i - 1) * 2.32, Y2, 0); o.matrixWorldNeedsUpdate = true; }); for (const [s, dx] of T.solid) s.c[0] = T.x + dx; U.uDyn.value[2].set(T.x + 2.9, Y2 + 1.05, 0, 4.4);
}
