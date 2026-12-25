// ===================================================================
// Pithead: heapstead, headgear, stay with staircase, gangway, winding
// engine house. All sizes were solved from the reference photograph.
// ===================================================================
const PH = {
  // headgear
  xL: -1.70, xR: 2.48, zF: 2.60, zB: -1.46, foot: 4.90, mid: 10.81, tie: 13.84, deck1: 14.47, deck2: 16.79, top: 22.20,
  d1: [-1.78, 6.11], d2: [-1.78, 4.11], wheel: [1.56, 17.16, 1.63], pitch: 1.56, drum: [18.5, 5.0, 1.65],
  // heapstead
  hx0: -4.95, hx1: 8.86, zOut: 2.81, zIn: 2.45, zRear: -3.20, par: 8.25, roof: 7.72, rx: 3.38,
  // gangway and stay foot
  gy: 4.90, pier: [13.99, 15.41, 6.22], gz: [-2.5, 2.6],
  // engine house
  ex0: 15.86, ex1: 29.73, ez0: 2.80, ez1: -8.97, eave: 9.54, ridge: 12.43, plinth: 4.55, eFloor: 4.55,
};

function buildPithead() {
  const S = world.surface, g = new Mesher(), st = new Mesher(), gl = new Mesher(), it = new Mesher();   // brickwork, steelwork, glass, interior
  const BR = (t, dirt, lime = 0, sky = 1) => ({ layer: 'brick', tint: t, sky, dirt, lime, glow: 0 });
  const inside = { layer: 'brick', tint: [1.0, .98, .92], sky: .10, dirt: .22, lime: .62, glow: 0 };
  const P = PH;

  // ---------------------------------------------------------------- heapstead
  const heap = BR(TINT.brickHeap, .26), low = BR(TINT.brickHeap, .22, .10);
  const door = [6.95, 8.35, 0, 2.35], lowWin = [4.75, 6.25, .25, 1.02];
  wall(g, 'z', P.hx0, P.hx1, 0, P.gy, P.zOut, P.zIn, [door, lowWin], low, inside, { rows: [1.15, 2.3] });
  wall(g, 'z', P.hx0, P.xL - .06, P.gy, P.par, P.zOut, P.zIn, [[-3.63, -3.08, 6.0, 7.14]], heap, { ...inside }, { top: true });
  wall(g, 'z', P.rx, P.hx1, P.gy, P.par, P.zOut, P.zIn, [[3.59, 4.60, 5.91, 7.05], [6.11, 7.68, 5.90, 7.07]], heap, inside, { top: true });
  // recessed bay behind the headgear legs; it leans back towards the top as in the photo
  const zb = 2.30, lean = .165, zAt = (y) => zb - lean * (y - P.gy), bay = [[-1.38, -.42], [-.03, 1.05], [1.37, 2.42]];
  g.push().mulM([1, 0, 0, 0, 0, 1, 0, 0, 0, -lean, 1, lean * P.gy]);
  wall(g, 'z', P.xL - .06, P.rx, P.gy, P.par, zb, zb - .34, bay.map(b => [b[0], b[1], 6.0, 7.15]), BR(TINT.brickHeap, .40), inside, { top: true, noSolid: true });
  for (const b of bay) { glassBlocks(g, b[0], b[1], 6.0, 7.15, zb - .06, zb - .26); g.set({ layer: 'stone', tint: [1.0, .62, .32], sky: 1, dirt: .3, lime: 0, glow: 0 }); g.box(b[0] - .10, 7.15, zb - .1, b[1] + .10, 7.27, zb + .035); g.box(b[0] - .08, 5.90, zb - .1, b[1] + .08, 6.0, zb + .05); g.box(b[0] - .09, 6.0, zb - .1, b[0], 7.15, zb + .03); g.box(b[1], 6.0, zb - .1, b[1] + .09, 7.15, zb + .03); }
  g.pop(); solidBox(P.xL, P.gy, 1.45, P.rx, P.par, 2.35);
  for (const [x, s] of [[P.xL - .06, -1], [P.rx, 1]]) { g.set(inside); g.face(0, s, x + s * .30, zb - 1.0, P.zIn, P.gy - .3, P.par); g.face(2, -1, zb - 1.0, min(x, x + s * .3), max(x, x + s * .3), P.gy - .3, P.par); solidBox(min(x, x + s * .3), P.gy, zb - 1, max(x, x + s * .3), P.par, P.zIn); }
  for (const [x, s] of [[P.xL - .06, 1], [P.rx, -1]]) { g.set({ ...heap, sky: .7 }); const q = [[x, P.gy, zb - .3], [x, P.gy, P.zOut], [x, P.par, P.zOut], [x, P.par, zAt(P.par) - .3]]; const uv = q.flatMap(p => [p[2], p[1]]); s > 0 ? g.quad(q[1], q[0], q[3], q[2], [uv[2], uv[3], uv[0], uv[1], uv[6], uv[7], uv[4], uv[5]]) : g.quad(...q, uv); }
  g.set({ layer: 'stone', tint: TINT.sand, sky: .9, dirt: .5, lime: 0, glow: 0 }); g.face(1, 1, P.gy, P.xL - .06, P.rx, zb - .02, P.zOut);
  // windows of the flat front
  const lintel = (x0, x1, y0, y1, z, e = .15, h = .22) => { g.set({ layer: 'stone', tint: [1.25, .92, .58], sky: 1, dirt: .16, lime: 0, glow: 0 }); g.box(x0 - e, y1, z - .12, x1 + e, y1 + h, z + .035); g.set({ dirt: .3 }); g.box(x0 - e * .9, y0 - .11, z - .15, x1 + e * .9, y0, z + .07); };
  for (const w of [[-3.63, -3.08, 6.0, 7.14], [3.59, 4.60, 5.91, 7.05], [6.11, 7.68, 5.90, 7.07]]) { glassBlocks(g, w[0], w[1], w[2], w[3], P.zOut - .09, P.zIn + .02); lintel(w[0], w[1], w[2], w[3], P.zOut); }
  glassBlocks(g, ...lowWin, P.zOut - .09, P.zIn + .02);
  // corbelled brick piers that carry the headgear feet, whitewashed wall below them
  for (const [x0, x1, y0] of [[-2.32, -.76, 2.32], [2.06, 3.45, 2.22]]) {
    g.set(BR([1.0, .92, .92], .24)); g.box(x0, y0, P.zOut, x1, 4.83, P.zOut + .70, 'z'); solidBox(x0, y0, P.zOut, x1, 4.83, P.zOut + .7);
    g.set({ ...low, lime: .56, dirt: .18 }); g.face(2, 1, P.zOut + .008, x0 + .1, x1 - .05, 0, y0);
  }
  g.set({ ...low, lime: .40 }); g.face(2, 1, P.zOut + .008, 3.52, 4.02, .1, 3.9); g.face(2, 1, P.zOut + .008, -4.6, -2.6, .1, 1.3);
  // brighter re-laid brickwork at the top right corner
  g.set(BR(TINT.brickNew, .03)); { const z = P.zOut + .009, a = [[4.75, 8.25], [5.98, 7.36], [P.hx1, 7.10], [P.hx1, 8.25]]; g.quad([a[1][0], a[1][1], z], [a[2][0], a[2][1], z], [a[3][0], a[3][1], z], [a[0][0], a[0][1], z], [a[1], a[2], a[3], a[0]].flat()); }
  // steel framed infill under the long beam
  st.set({ layer: 'paint', tint: TINT.khaki, sky: 1, dirt: .42, lime: 0, glow: 0 });
  for (const x of [4.22, 6.46, 8.62]) st.box(x - .06, 0, P.zOut - .02, x + .06, 4.5, P.zOut + .05); for (const y of [2.88, 1.15]) { st.box(4.22, y - .05, P.zOut - .02, y < 2 ? 6.46 : 8.62, y + .05, P.zOut + .045); }
  st.set({ tint: TINT.beam, dirt: .26 }); st.box(4.10, 4.50, P.zOut - .05, P.ex0, 4.89, P.zOut + .03); st.box(4.10, 4.86, P.zOut - .05, P.ex0, 4.90, P.zOut + .13); st.box(4.10, 4.48, P.zOut - .05, P.ex0, 4.52, P.zOut + .13);
  // front door
  g.set({ layer: 'stone', tint: TINT.sand, sky: 1, dirt: .3, lime: 0, glow: 0 }); g.box(door[0] - .12, door[3], P.zOut - .1, door[1] + .12, door[3] + .22, P.zOut + .04);
  st.set({ layer: 'timber', tint: [.42, .55, .50], sky: .7, dirt: .3 }); st.push().move(door[1], 0, P.zIn).rotY(-1.25); st.box(-.68, .03, -.03, 0, 2.3, .03); st.pop(); st.push().move(door[0], 0, P.zIn).rotY(1.25); st.box(0, .03, -.03, .68, 2.3, .03); st.pop();
  putSign('surface', 'TO THE CAGE', [7.65, 2.72, P.zOut + .05], [0, 0, 1], 1.15, .26, { bg: '#24557a', fg: '#ffffff', border: '#ffffff', fill: .6 });
  // sides and rear
  const tubDoor = [-1.75, 1.75, 0, 3.05], bridgeDoor = [-1.55, -.15, P.gy, P.gy + 2.15];
  wall(g, 'x', P.zRear, P.zOut, 0, P.par, P.hx0, P.hx0 + .36, [], heap, inside, { top: true });
  wall(g, 'x', P.zRear, P.zOut, 0, P.par, P.hx1, P.hx1 - .36, [tubDoor, bridgeDoor], heap, inside, { top: true });
  const rw = [[-3.9, -2.7, 5.1, 7.0], [-1.5, 0, 5.1, 7.0], [1.4, 2.9, 5.1, 7.0], [4.6, 6.4, 5.1, 7.0], [5.2, 7.4, 0, 2.7]];
  wall(g, 'z', P.hx0, P.hx1, 0, P.par, P.zRear, P.zRear + .34, rw, heap, inside, { top: true });
  for (const w of rw.slice(0, 4)) { sash(st, gl, 'z', w[0], w[1], w[2], w[3], P.zRear + .16, 4, 4, { out: -1 }); g.set({ layer: 'stone', tint: TINT.sand, sky: 1, dirt: .3, lime: 0, glow: 0 }); g.box(w[0] - .15, w[3], P.zRear - .035, w[1] + .15, w[3] + .22, P.zRear + .1); g.box(w[0] - .12, w[2] - .1, P.zRear - .06, w[1] + .12, w[2], P.zRear + .1); }
  st.set({ layer: 'paint', tint: TINT.steelDark, sky: .7, dirt: .4 }); st.box(8.86 - .4, 3.05, -1.9, 8.9, 3.3, 1.9); st.box(5.0, 2.7, P.zRear - .02, 7.6, 2.95, P.zRear + .36);
  // roof with openings for the casing and the four legs
  g.set({ layer: 'stone', tint: [.42, .41, .40], sky: .95, dirt: .45, lime: 0, glow: 0 });
  const hole = [-1.52, 1.74, -1.50, 1.62];
  for (const [a, b, c, d] of [[P.hx0 + .36, hole[0], P.zRear + .34, 2.1], [hole[1], P.hx1 - .36, P.zRear + .34, 2.1], [hole[0], hole[1], P.zRear + .34, hole[2]]]) { g.set({ sky: .95, tint: [.42, .41, .40] }); g.face(1, 1, P.roof, a, b, c, d); g.set({ sky: .06, tint: [.85, .83, .78] }); g.face(1, -1, P.roof - .18, a, b, c, d); solidBox(a, P.roof - .18, c, b, P.roof, d); }
  for (const [a, b] of [[P.hx0 + .36, P.xL], [P.rx, P.hx1 - .36]]) { g.set({ sky: .95, tint: [.42, .41, .40] }); g.face(1, 1, P.roof, a, b, 2.1, P.zIn); g.set({ sky: .06, tint: [.85, .83, .78] }); g.face(1, -1, P.roof - .18, a, b, 2.1, P.zIn); }

  // ---------------------------------------------------------------- inside the heapstead
  it.set({ layer: 'stone', tint: [.62, .60, .57], sky: .14, dirt: .45, lime: 0, glow: 0 });
  { const m = it.mark(); it.patch(46, 20, (u, v) => { const x = mix(P.hx0 + .3, P.hx1 + .02, u), z = mix(P.zIn + .05, P.zRear + .30, v); return [x, 0, z, x, z]; }); it.clip(m, (x, y, z) => hypot(x, z) - SHAFT_R); }
  solidBox(P.hx0, -.35, -3.2, -SHAFT_R - .02, 0, 2.8); solidBox(SHAFT_R + .02, -.35, -3.2, P.hx1, 0, 2.8);
  // steel gallery at first floor level, joining the gangway to the headgear legs
  const gx = 4.35, gy = P.gy;
  st.set({ layer: 'checker', tint: [1.3, 1.35, 1.4], sky: .14, dirt: .3, lime: 0, glow: 0 }); st.box(gx, gy - .05, P.zRear + .34, P.hx1 - .34, gy, P.zIn); solidBox(gx, gy - .1, P.zRear + .34, P.hx1, gy, P.zIn);
  st.set({ layer: 'paint', tint: TINT.steel, sky: .12, dirt: .35 });
  for (const z of [P.zB, .1]) st.I([P.hx0 + .3, gy - .33, z === .1 ? P.zRear + .5 : z], [P.hx1 - .3, gy - .33, z === .1 ? P.zRear + .5 : z], .5, .26, [0, 1, 0], .03);
  st.I([gx, gy - .2, P.zRear + .34], [gx, gy - .2, P.zIn], .3, .16, [0, 1, 0]); st.I([6.4, gy - .2, P.zRear + .34], [6.4, gy - .2, P.zIn], .3, .16, [0, 1, 0]);
  for (const z of [P.zRear + .5, 2.2]) st.I([gx, 0, z], [gx, gy - .35, z], .2, .2, [1, 0, 0]);
  railing(st, [[gx + .05, gy, P.zRear + .4], [gx + .05, gy, P.zIn - .05]], { tint: TINT.yellow });
  stair(st, [gx + 1.0, gy, P.zRear + .85], [gx + 4.0, 0.3, P.zRear + .85].map((v, i) => i === 1 ? 0 : v), [0, 0, 1], .8, { rise: .2 });
  // guard rails at the shaft top, leaving the cage ends open
  for (const s of [-1, 1]) { const a = []; for (let i = 0; i <= 8; i++) { const t = mix(PI * .24, PI * .76, i / 8); a.push([cos(t) * (SHAFT_R - .05), 0, s * min(sin(t) * (SHAFT_R - .05), s > 0 ? 2.34 : 9)]); } railing(st, a, { tint: TINT.yellow, step: .9 }); }
  // tally board, notices, lamp bench along the left wall
  putSign('surface', 'NO PERSON SHALL CARRY\nMATCHES, PIPES OR LIGHTERS\nBELOW GROUND', [P.hx0 + .375, 2.35, -1.6], [1, 0, 0], 1.5, .8, { sky: .15, border: true, fg: '#a01414' });
  putSign('surface', 'SHAFT SIGNALS\n1  STOP, OR RAISE\n2  LOWER\n3  MEN ABOUT TO RIDE', [P.hx0 + .375, 2.4, .9], [1, 0, 0], 1.45, .95, { sky: .15, border: true, sizes: [1.15, 1, 1, 1] });
  it.set({ layer: 'timber', tint: [.62, .5, .4], sky: .13, dirt: .25, lime: 0, glow: 0 }); it.cbox(P.hx0 + .75, .82, -.4, .7, .06, 3.2); for (const z of [-1.9, 1.1]) it.box(P.hx0 + .45, 0, z - .04, P.hx0 + 1.05, .8, z + .04); solidBox(P.hx0 + .36, 0, -2, P.hx0 + 1.1, .85, 1.2);
  for (let i = 0; i < 9; i++) { const z = -1.75 + i * .34; i % 3 === 1 ? lampFitting(it, 'oil', P.hx0 + .72, .85, z, { power: .5, radius: 5, glow: .22 }) : (() => { const n = lamps.length; lampFitting(it, 'oil', P.hx0 + .72, .85, z); lamps.length = n; })(); }
  for (const [x, z] of [[-3.4, 0], [3.4, -1.9], [3.6, 1.6], [6.4, 0]]) lampFitting(it, 'pendant', x, 4.3, z, { drop: x > 4 ? .5 : 3.2, power: 4.6, radius: 11 });
  lampFitting(it, 'pendant', 6.6, 7.1, .4, { drop: .5, power: 4, radius: 10 });

  // ---------------------------------------------------------------- headgear
  const steel = { layer: 'paint', tint: TINT.steel, sky: 1, dirt: .20, lime: 0, glow: 0 }, dark = { ...steel, tint: TINT.steelDark };
  const legs = [[P.xL, P.zF], [P.xR, P.zF], [P.xL, P.zB], [P.xR, P.zB]];
  st.set(steel);
  for (const [x, z] of legs) { st.set({ ...steel, sky: 1 }); st.I([x, P.foot, z], [x, P.deck2 - .1, z], .30, .28, [1, 0, 0], .024); }
  // splayed feet and the small posts of the window bay
  st.set({ ...steel, dirt: .34 });
  const foot = (x, w, h, z = P.zF) => { for (const s of [-.09, .09]) st.extrude([[-w / 2, 0], [w / 2, 0], [w * .30, h * .55], [w * .16, h], [-w * .16, h], [-w * .30, h * .55]], [x, P.foot, z + s - .012], [x, P.foot, z + s + .012], [0, 1, 0]); st.box(x - w / 2, P.foot - .04, z - .2, x + w / 2, P.foot + .03, z + .2); };
  foot(P.xL, .74, .56); foot(P.xR, .78, .60);
  for (const x of [-.22, 1.21]) { st.I([x, P.foot, 2.52], [x, 7.36, 2.52], .16, .15, [1, 0, 0]); foot(x, .50, .36, 2.52); st.extrude([[-.24, 0], [.24, 0], [.09, -.34], [-.09, -.34]].reverse(), [x, 7.34, 2.50], [x, 7.34, 2.54], [0, 1, 0]); }
  st.box(P.xL, 7.30, 2.44, P.xR, 7.42, 2.60); for (const [x, s] of [[P.xL + .14, 1], [P.xR - .14, -1]]) st.extrude(s > 0 ? [[0, 0], [0, -.42], [.34, 0]] : [[0, 0], [-.34, 0], [0, -.42]], [x, 7.32, 2.50], [x, 7.32, 2.54], [0, 1, 0]);
  // horizontal ties on all four sides
  const ring = (y, h, w = .22) => { st.I([P.xL, y, P.zF], [P.xR, y, P.zF], h, w); st.I([P.xL, y, P.zB], [P.xR, y, P.zB], h, w); st.I([P.xL, y, P.zB], [P.xL, y, P.zF], h, w); st.I([P.xR, y, P.zB], [P.xR, y, P.zF], h, w); };
  st.set(steel); ring(P.mid, .36); st.set(dark); ring(P.tie, .36, .26); st.set(steel);
  for (const [z, s] of [[P.zF + .02, 1], [P.zB, -1]]) {
    const w = .23, d = .10, b = (x0, y0, x1, y1, q = 0) => st.bar([x0, y0, z + q], [x1, y1, z + q], d, w, [0, 0, 1]);
    b(.02, 13.68, -1.46, 10.95); b(.74, 13.68, 2.24, 10.95); b(-1.60, 10.66, 2.36, 7.95, .055); b(2.36, 10.66, -1.60, 7.95, -.055);
  }
  for (const x of [P.xL, P.xR]) { const b = (z0, y0, z1, y1, q = 0) => st.bar([x + q, y0, z0], [x + q, y1, z1], .10, .16, [1, 0, 0]); st.set({ ...steel, tint: TINT.steelDark }); b(P.zF, 13.7, P.zB, 10.95, .04); b(P.zB, 13.7, P.zF, 10.95, -.04); b(P.zF, 10.66, P.zB, 7.95, .04); b(P.zB, 10.66, P.zF, 7.95, -.04); b(P.zF, 16.6, P.zB, 14.5, .04); b(P.zB, 16.6, P.zF, 14.5, -.04); st.set(steel); }
  // decks
  const deck = (y, x0, x1, slots) => {
    const z0 = P.zB - .30, z1 = P.zF + .14; st.set({ ...steel, dirt: .28 });
    for (const z of [z0, z1]) st.I([x0, y - .13, z], [x1, y - .13, z], .24, .14); for (const x of [x0, x1]) st.I([x, y - .13, z0], [x, y - .13, z1], .24, .14);
    st.set(dark); for (let x = x0 + 1.1; x < x1 - .4; x += 1.25) if (!slots.some(s => x > s[0] && x < s[1])) st.I([x, y - .15, z0], [x, y - .15, z1], .2, .1);
    const us = [x0, x1, ...slots.flatMap(s => [s[0], s[1]])].sort((a, b) => a - b), zs = [z0, z1, ...slots.flatMap(s => [s[2], s[3]])].sort((a, b) => a - b);
    for (let i = 0; i < us.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) { const cx = (us[i] + us[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2; if (us[i + 1] - us[i] < .01 || zs[j + 1] - zs[j] < .01 || slots.some(s => cx > s[0] && cx < s[1] && cz > s[2] && cz < s[3])) continue; st.set({ layer: 'checker', tint: [1.1, 1.2, 1.3], sky: .9, dirt: .3 }); st.face(1, 1, y, us[i], us[i + 1], zs[j], zs[j + 1]); st.set({ sky: .3, tint: [.5, .6, .7] }); st.face(1, -1, y - .02, us[i], us[i + 1], zs[j], zs[j + 1]); solidBox(us[i], y - .1, zs[j], us[i + 1], y, zs[j + 1]); }
    st.set(steel);
  };
  const W = P.wheel, slot = CAGE_Z; deck(P.deck2, ...P.d2, [[W[0] - 1.74, P.d2[1] - .06, -slot - .2, -slot + .2], [W[0] - 1.74, W[0] + 1.74, slot - .2, slot + .2]]);
  deck(P.deck1, ...P.d1, [[-.28, .28, -slot - .16, -slot + .16], [-.28, .28, slot - .16, slot + .16]]);
  const zr0 = P.zB - .26, zr1 = P.zF + .12;
  railing(st, [[P.d2[1] - .04, P.deck2, -1.12], [P.d2[1] - .04, P.deck2, zr0], [P.d2[0] + .04, P.deck2, zr0], [P.d2[0] + .04, P.deck2, zr1], [P.d2[1] - .04, P.deck2, zr1], [P.d2[1] - .04, P.deck2, 1.12]], { step: 1.15 });
  railing(st, [[P.d1[1] - .04, P.deck1, 1.45], [P.d1[1] - .04, P.deck1, zr0], [P.d1[0] + .04, P.deck1, zr0], [P.d1[0] + .04, P.deck1, zr1], [P.d1[1] - .04, P.deck1, zr1]], { step: 1.3 });
  // deep girders and haunch plates below the upper deck
  st.set(dark); for (const z of [-1.18, -.42, .42, 1.22]) st.I([P.xL, P.deck2 - .50, z], [P.d2[1], P.deck2 - .50, z], .52, .18, [0, 1, 0], .02);
  st.set({ ...steel, sky: .9 }); for (const z of [P.zF, P.zB]) { const a = [z === P.zF ? 0 : -.03, z === P.zF ? .03 : 0]; st.extrude([[1.24, -.26], [1.32, -.42], [2.36, -1.12], [2.36, -.26]].map(q => [q[0], q[1]]), [0, P.deck2, z + a[0]], [0, P.deck2, z + a[1]], [0, 1, 0]); st.extrude([[2.6, -.26], [2.6, -1.10], [3.70, -.98], [4.05, -.26]], [0, P.deck2, z + a[0]], [0, P.deck2, z + a[1]], [0, 1, 0]); }
  // haunches where the lower deck reaches out past the legs
  st.set(dark); for (const z of [P.zF, P.zB]) { st.bar([P.xR, 13.2, z], [4.0, P.deck1 - .2, z], .12, .2, [0, 0, 1]); st.I([P.xR, P.deck1 - .4, z], [4.4, P.deck1 - .4, z], .36, .2); }

  // gantry over the wheels with its runway beam
  const gxs = [-1.0, 3.81], gzs = [2.45, -1.15], gt = P.top; st.set(steel);
  for (const x of gxs) for (const z of gzs) st.I([x, P.deck2, z], [x, gt - .15, z], .26, .24, [1, 0, 0], .022);
  for (const z of gzs) { st.I([gxs[0] - .16, gt - .14, z], [gxs[1] + .16, gt - .14, z], .30, .2); }
  for (const x of gxs) { st.set(dark); st.I([x, gt - .14, gzs[1]], [x, gt - .14, gzs[0]], .28, .2); st.bar([x, 19.25, gzs[1]], [x, 19.25, gzs[0]], .16, .16); st.bar([x, 19.35, gzs[0]], [x, gt - .3, gzs[1]], .07, .07); st.bar([x, 19.35, gzs[1]], [x, gt - .3, gzs[0]], .07, .07); st.bar([x, 19.15, gzs[0]], [x, x > 0 ? 17.5 : P.deck2 + .1, gzs[1]], .06, .06); }
  st.set(dark); for (const z of gzs) { st.bar([gxs[1], gt - 1.75, z], [gxs[1] - 1.5, gt - .28, z], .08, .08); st.bar([gxs[0], gt - 1.75, z], [gxs[0] + 1.5, gt - .28, z], .05, .05); }
  st.I([W[0], gt + .12, 2.85], [W[0], gt + .12, -4.7], .28, .16, [0, 1, 0], .022); st.set(steel); st.box(W[0] - .1, gt - .02, 2.80, W[0] + .1, gt + .27, 2.88);
  for (const [x0, x1] of [[gxs[0], W[0]], [W[0], gxs[1]]]) { st.set(dark); st.bar([x0, gt - .1, gzs[1]], [x1, gt - .1, gzs[0]], .05, .05); }

  // sheet steel casing round the shaft top, with its windows
  const cs = { x0: -1.52, x1: 1.74, z0: -1.50, z1: 1.62, y0: P.roof - .2, y1: 13.32 }, cas = { layer: 'paint', tint: [.215, .270, .330], sky: .8, dirt: .16, lime: 0, glow: 0 }, casIn = { ...cas, sky: .12, dirt: .3 };
  const cw = [[-.21, .41, 11.77, 13.10], [-1.34, -.68, 8.40, 9.32], [.94, 1.40, 8.40, 9.32]];
  wall(st, 'z', cs.x0, cs.x1, cs.y0, cs.y1, cs.z1, cs.z1 - .05, cw, cas, casIn); wall(st, 'z', cs.x0, cs.x1, cs.y0, cs.y1, cs.z0, cs.z0 + .05, [[-.6, .6, 11.6, 13.0]], cas, casIn);
  wall(st, 'x', cs.z0, cs.z1, cs.y0, cs.y1, cs.x0, cs.x0 + .05, [], cas, casIn); wall(st, 'x', cs.z0, cs.z1, cs.y0, cs.y1, cs.x1, cs.x1 - .05, [], cas, casIn);
  for (const w of cw) { sash(st, gl, 'z', w[0], w[1], w[2], w[3], cs.z1 - .02, w[1] - w[0] > .5 ? 2 : 3, w[3] - w[2] > 1.1 ? 3 : 2, { t: .045, tint: [.30, .27, .23], glass: [.17, .15, .13], haze: .95 }); } sash(st, gl, 'z', -.6, .6, 11.6, 13.0, cs.z0 + .02, 3, 3, { t: .04, out: -1 });
  st.set({ ...cas, tint: TINT.steelDark, sky: .8 });
  for (const x of [-.72, .72]) st.box(x - .03, cs.y0 + .3, cs.z1, x + .03, 13.32, cs.z1 + .045); for (const y of [11.18, 9.98, 9.62]) st.box(cs.x0, y - .035, cs.z1, cs.x1, y + .035, cs.z1 + .05); st.box(cs.x0 - .03, 9.62, cs.z1, cs.x1 + .03, 9.98, cs.z1 + .03);
  for (const z of [-.6, .7]) for (const [x, s] of [[cs.x0, -1], [cs.x1, 1]]) st.box(min(x, x + s * .045), cs.y0 + .3, z - .03, max(x, x + s * .045), 13.32, z + .03);
  // hopper top of the casing up to the lower deck
  st.set({ ...cas, sky: .5 }); { const y0 = 13.32, y1 = 14.25, a = [[cs.x0, cs.z1], [cs.x1, cs.z1], [cs.x1, cs.z0], [cs.x0, cs.z0]], b = [[-.9, 1.2], [1.0, 1.2], [1.0, -1.15], [-.9, -1.15]]; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; st.quad([a[i][0], y0, a[i][1]], [a[j][0], y0, a[j][1]], [b[j][0], y1, b[j][1]], [b[i][0], y1, b[i][1]]); } }
  // ladder up the back leg
  st.set(dark); for (const z of [-1.0, -.62]) st.bar([P.xL - .12, 8, z], [P.xL - .12, 18, z], .04, .04, [1, 0, 0]); for (let y = 8.2; y < 18; y += .28) st.cyl([P.xL - .12, y, -1.0], [P.xL - .12, y, -.62], .011, .011, 5, 0);
  st.tube([[-1.9, 16.9, 2.5], [-2.0, 18.0, 2.5], [-2.35, 18.0, 2.55]], .02, 6); st.cyl([-2.35, 18.0, 2.55], [-2.55, 17.82, 2.6], .05, .13, 10);

  // ---------------------------------------------------------------- back stay with staircase
  const A = [2.92, 16.42], B = [13.80, 6.10], C = [3.66, 13.80], D = [12.05, 4.80], K = [6.40, 10.86], Gn = [8.68, 8.50], E = [2.62, 8.32], F = [7.42, 12.12];
  for (const z of [2.36, -1.22]) {
    const f = z > 0, b = (p, q, w, h, o = 0) => st.I([p[0], p[1], z + o], [q[0], q[1], z + o], h, w, [0, 0, 1], .018);
    st.set({ ...steel, dirt: .22, tint: f ? TINT.steel : [.20, .255, .315] });
    b(A, B, .28, .22); b(C, D, .25, .20); b(E, F, .30, .22, f ? .02 : -.02); st.set(dark); b(Gn, [10.75, 8.86], .16, .14); b([7.98, 11.35], [8.62, 8.62], .10, .10); b(K, [10.45, 9.10], .10, .10);
    st.extrude([[-.42, -.02], [-.05, -.42], [.40, -.10], [.42, .22], [.02, .34], [-.36, .24]], [6.20, 11.06, z - .11], [6.20, 11.06, z + .11], [0, 1, 0]);
  }
  st.set(dark); for (const [x, y] of [[4.4, 14.95], [7.42, 12.12], [10.7, 9.02], [6.20, 11.06], [8.68, 8.50], [11.2, 5.75], [12.8, 7.0]]) st.I([x, y, -1.22], [x, y, 2.36], .18, .14);
  for (const [a, b] of [[[7.42, 12.1], [10.7, 9.02]], [[10.7, 9.02], [12.8, 7.0]], [[8.68, 8.5], [6.20, 11.06]]]) { st.bar([a[0], a[1], -1.2], [b[0], b[1], 2.3], .07, .07); st.bar([a[0], a[1], 2.3], [b[0], b[1], -1.2], .07, .07); }
  stair(st, [P.d1[1] - .05, P.deck1, 1.95], [13.95, 6.60, 1.95], [0, 0, 1], .86, { rise: .185 });
  solidOBB([(6.06 + 13.95) / 2, (14.47 + 6.6) / 2 - .12, 1.95], [hypot(7.89, 7.87) / 2, .08, .43], V.norm([7.89, -7.87, 0]), V.norm([7.87, 7.89, 0]), [0, 0, 1]);
  // brick piers under the stay
  g.set(BR(TINT.brickHeap, .14)); g.box(P.pier[0], 2.38, 1.15, P.pier[1], P.pier[2], 2.79); solidBox(P.pier[0], 0, 1.15, P.pier[1], P.pier[2], 2.79);
  g.set(BR(TINT.brickHeap, .5, 0, .5)); g.box(14.3, 0, 1.3, 15.2, 2.38, 2.42, 'yY'); g.set(BR(TINT.brickNew, .12)); g.box(13.68, 0, 2.24, 14.29, 1.87, 2.79); solidBox(13.68, 0, 2.24, 14.29, 1.87, 2.79);
  g.set({ layer: 'stone', tint: [1.0, .8, .5], sky: 1, dirt: .3 }); g.quad([14.32, 5.0, 2.80], [15.40, 5.02, 2.80], [15.40, 5.95, 2.80], [15.05, 5.72, 2.80]);
  g.set(BR(TINT.brickHeap, .4, 0, .6)); g.box(13.5, 4.9, -1.75, 14.6, 5.95, -.7); g.box(11.6, 0, -1.75, 12.6, 4.6, -.7); wall(g, 'z', P.hx1, P.ex0, 0, 4.48, -2.62, -2.32, [[9.35, 12.3, 0, 2.95], [13.4, 14.5, 1.4, 2.5]], BR(TINT.brickHeap, .5, 0, .8), BR([.75, .75, .8], .6, .1, .35), { top: true });

  // ---------------------------------------------------------------- gangway between the two buildings
  st.set({ layer: 'checker', tint: [1.0, 1.05, 1.1], sky: .85, dirt: .4 }); st.box(P.hx1 - .02, P.gy - .06, P.gz[0], P.ex0, P.gy, P.gz[1] + .1, 'y'); st.set({ sky: .06, tint: [.5, .5, .5] }); st.face(1, -1, P.gy - .06, P.hx1, P.ex0, P.gz[0], P.gz[1]); solidBox(P.hx1, P.gy - .4, P.gz[0], P.ex0, P.gy, P.gz[1] + .2);
  g.set(BR([.92, .92, .92], .40)); wall(g, 'z', P.hx1, 13.99, P.gy, 6.23, 2.79, 2.52, [], BR([.92, .90, .92], .42), BR([.92, .90, .92], .42, 0, .7), { top: true }); wall(g, 'z', P.pier[1], P.ex0, P.gy, 6.23, 2.70, 2.52, [], BR([.8, .8, .8], .5, 0, .7), BR([.8, .8, .8], .4, 0, .7), { top: true });
  railing(st, [[P.hx1, P.gy, P.gz[0] + .05], [P.ex0, P.gy, P.gz[0] + .05]]);
  st.set({ ...steel, tint: TINT.khaki, dirt: .5, sky: .7 }); for (const [x, z] of [[9.02, 2.70], [11.35, .2], [13.5, .2]]) st.I([x, 0, z], [x, 4.5, z], .16, .16, [1, 0, 0]);
  st.bar([9.1, 2.85, 2.70], [11.2, 4.5, 2.70], .07, .07, [0, 0, 1]);
  st.set({ ...dark, sky: .5 }); st.I([P.hx1, 4.62, P.gz[0] + .15], [P.ex0, 4.62, P.gz[0] + .15], .36, .18); for (let x = 9.8; x < 15.5; x += 1.3) st.I([x, 4.72, P.gz[0]], [x, 4.72, P.gz[1]], .22, .12);

  // ---------------------------------------------------------------- winding engine house
  const eng = BR(TINT.brickEng, .24), engP = BR([1.08, 1.30, 1.40], .30), pl = BR(TINT.brickPlinth, .52), zW = P.ez0 - .14, eIn = { layer: 'brick', tint: TINT.cream, sky: .13, dirt: .10, lime: .97, glow: 0 }, eDado = { ...eIn, tint: [.20, .36, .27] };
  const win = [[20.40, 21.56], [23.71, 24.83], [27.05, 28.11]], ew = win.map(w => [w[0], w[1], 5.30, 7.10]), eDoor = [17.30, 18.18, P.plinth, 6.44], z0 = P.ez0, zi = P.ez0 - .46;
  wall(g, 'z', P.ex0, P.ex1, 0, P.plinth, z0 + .12, zi, [], pl, null, { top: true });
  const inner = (y0, y1, dado) => (dado ? eDado : eIn);
  wall(g, 'z', P.ex0, P.ex1, P.plinth, 6.05, zW, zi, [...ew, eDoor], engP, eDado); wall(g, 'z', P.ex0, P.ex1, 6.05, P.eave, zW, zi, [...ew, eDoor], engP, eIn);
  g.set(eng); for (const [a, b] of [[P.ex0, 16.50], [22.42, 23.15], [29.03, P.ex1]]) g.box(a, P.plinth, zW, b, 7.79, z0, 'zyY'); g.box(P.ex0, 7.79, zW, P.ex1, P.eave, z0, 'z');
  g.set({ ...eng, dirt: .50, tint: [.98, .92, .92] }); g.box(P.ex0, 7.86, z0, P.ex1, 8.38, z0 + .012, 'z'); g.set({ ...eng, dirt: .45 }); for (const [a, b] of [[16.50, 22.42], [23.15, 29.03]]) for (let x = a + .06; x < b - .05; x += .225) g.box(x, 7.68, zW, x + .11, 7.79, z0 - .01, 'zY');
  g.set(engP); g.box(eDoor[0], eDoor[2], zi, eDoor[1], eDoor[3], zi + .2, 'yYxXZ'); g.set({ layer: 'paint', tint: [.80, .27, .125], sky: 1, dirt: .10, lime: 0 }); g.face(2, 1, zW - .05, eDoor[0], eDoor[1], eDoor[2], eDoor[3]); g.set(eDado); g.face(2, -1, zi, eDoor[0], eDoor[1], eDoor[2], eDoor[3]); solidBox(eDoor[0], eDoor[2], zi, eDoor[1], eDoor[3], zW);
  g.set({ layer: 'stone', tint: [1.35, .98, .62], sky: 1, dirt: .12, lime: 0, glow: 0 }); g.box(eDoor[0] - .06, eDoor[3], zW - .1, eDoor[1] + .06, eDoor[3] + .23, zW + .03);
  const eWin = (w, axis, c, face) => { sash(st, gl, axis, w[0], w[1], w[2], w[3], c, 4, 4, { t: .042, tint: [.05, .06, .065], haze: .74 }); };
  for (const w of ew) { eWin(w, 'z', zW - .24); g.set({ layer: 'stone', tint: [1.35, .98, .62], sky: 1, dirt: .10, lime: 0, glow: 0 }); g.box(w[0] - .24, w[3], zW - .1, w[1] + .24, w[3] + .29, zW + .035); g.set({ dirt: .28, tint: [1.15, .85, .52] }); g.box(w[0] - .22, w[2] - .24, zW - .14, w[1] + .22, w[2], zW + .10); }
  // wall tie plates beside the blocked door
  st.set({ ...dark, dirt: .8 }); for (const x of [18.98, 19.42]) { st.push().move(x, 5.75, zW + .02); st.box(-.03, -.32, -.01, .03, .32, .02); st.box(-.12, .16, -.01, .12, .22, .02); st.pop(); }
  // left gable: rope slots, gangway door, small window; right gable and rear
  const slots = [[-1.24, -.44, 4.86, 5.80], [.44, 1.24, 8.36, 9.36]], gDoor = [-2.46, -1.36, P.gy, 7.0], gWin = [-8.2, -7.3, 6.4, 7.4], gable = BR([.80, 1.02, 1.20], .46);
  wall(g, 'x', P.ez1, z0, 0, P.eave, P.ex0, P.ex0 + .42, [...slots, gDoor, gWin], gable, eIn); sash(st, gl, 'x', gWin[0], gWin[1], gWin[2], gWin[3], P.ex0 + .2, 3, 3, { out: -1 });
  const bigDoor = [-5.4, -2.6, P.eFloor, 7.9]; wall(g, 'x', P.ez1, z0, 0, P.eave, P.ex1, P.ex1 - .42, [[-7.8, -6.5, 5.3, 7.4], [.0, 1.3, 5.3, 7.4], bigDoor], gable, eIn); sash(st, gl, 'x', -7.8, -6.5, 5.3, 7.4, P.ex1 - .2, 4, 5); sash(st, gl, 'x', 0, 1.3, 5.3, 7.4, P.ex1 - .2, 4, 5); sash(st, gl, 'x', ...bigDoor, P.ex1 - .2, 6, 7, { t: .05 });
  const ews = [[17.6, 19.0], [20.6, 22.0], [23.6, 25.0], [26.6, 28.0]].map(w => [w[0], w[1], 5.3, 7.7]); wall(g, 'z', P.ex0, P.ex1, 0, P.eave, P.ez1, P.ez1 + .42, ews, gable, eIn); for (const w of ews) sash(st, gl, 'z', ...w, P.ez1 + .2, 4, 6, { out: -1 });
  const zm = (P.ez0 + P.ez1) / 2; for (const [x, s] of [[P.ex0, -1], [P.ex1, 1], [P.ex0 + .42, 1], [P.ex1 - .42, -1]]) { const out = x === P.ex0 || x === P.ex1; g.set(out ? gable : eIn); const a = [x, P.eave, z0], b = [x, P.eave, P.ez1], c = [x, P.ridge - .02, zm], uv = (p) => [p[2] * s * -1, p[1]]; const q = s < 0 ? [b, a, c] : [a, b, c], n = [s, 0, 0], i = g.count; for (const p of q) g.vert(...p, ...n, ...uv(p)); g.tri(i, i + 1, i + 2); }
  solidBox(P.ex0, P.eave, P.ez1, P.ex0 + .42, P.ridge, z0); solidBox(P.ex1 - .42, P.eave, P.ez1, P.ex1, P.ridge, z0);
  // roof: two slopes of dark sheeting, ridge cap, pale verge, boarded underside
  const ov = .10, th = .09, x0 = P.ex0 - .14, x1 = P.ex1 + .14, half = (P.ez0 - P.ez1) / 2, sl = (P.ridge - P.eave) / half;
  for (const s of [1, -1]) {
    const ze = zm + s * (half + ov), ye = P.eave - sl * ov + .10, yr = P.ridge + .10, L = hypot(half + ov, yr - ye), Q = [[x0, ye, ze], [x1, ye, ze], [x1, yr, zm], [x0, yr, zm]];
    g.set({ layer: 'roof', tint: [1.05, 1.0, .98], sky: 1, dirt: .22, lime: 0, glow: 0 }); s > 0 ? g.quad(...Q, [x0, 0, x1, 0, x1, L, x0, L]) : g.quad(Q[1], Q[0], Q[3], Q[2], [x1, 0, x0, 0, x0, L, x1, L]);
    const R = Q.map(p => [p[0], p[1] - th, p[2]]); g.set({ layer: 'timber', tint: [.75, .72, .68], sky: .10, dirt: .25 }); s > 0 ? g.quad(R[1], R[0], R[3], R[2], [0, x1, 0, x0, L, x0, L, x1]) : g.quad(...R, [0, x0, 0, x1, L, x1, L, x0]);
    g.set({ layer: 'paint', tint: [.055, .055, .05], sky: 1, dirt: .3 }); s > 0 ? g.quad(R[0], R[1], Q[1], Q[0]) : g.quad(R[1], R[0], Q[0], Q[1]); st.set({ ...dark, tint: [.05, .055, .055] }); st.tube([[x0, ye - .10, ze + s * .05], [x1, ye - .10, ze + s * .05]], .06, 8);
    g.set({ layer: 'stone', tint: [.46, .38, .22], sky: 1, dirt: .3 }); for (const [x, e] of [[x0, -1], [x1, 1]]) g.bar([x + e * .02, ye - .02, ze], [x + e * .02, yr - .02, zm], .05, .16, [0, 1, 0]);
    solidOBB([(x0 + x1) / 2, (ye + yr) / 2 - th / 2, (ze + zm) / 2], [(x1 - x0) / 2, .08, L / 2], [1, 0, 0], V.norm([0, half, -s * -(yr - ye)]), V.norm([0, -(yr - ye), s * half]));
  }
  g.set({ layer: 'paint', tint: [.075, .075, .07], sky: 1, dirt: .3 }); g.cyl([x0, P.ridge + .08, zm], [x1, P.ridge + .08, zm], .09, .09, 8);
  // two ridge ventilators
  for (const x of [20.65, 25.0]) { st.push().move(x, P.ridge + .02, zm).rotX(-PI / 2); st.set({ layer: 'paint', tint: [.100, .104, .118], sky: 1, dirt: .2, lime: 0, glow: 0 }); st.lathe([[.52, -.12], [.40, .06], [.24, .34], [.27, .46]], 20); st.lathe([[.27, .46], [.50, .48], [.60, .62], [.60, 1.34], [.55, 1.40], [0, 1.44]], x < 22 ? 8 : 24); st.set({ sky: .3 }); st.lathe([[.60, .62], [.48, .46], [.27, .44]].reverse(), 20); st.pop(); }
  // steel roof trusses and purlins, seen from inside
  st.set({ layer: 'paint', tint: [.34, .36, .34], sky: .13, dirt: .2 });
  for (let x = P.ex0 + 2.6; x < P.ex1 - 1; x += 2.9) { const y0 = P.eave - .12, zz = [P.ez1 + .42, zm, P.ez0 - .46]; st.angle([x, y0, zz[0]], [x, y0, zz[2]], .11); for (const e of [0, 2]) st.angle([x, y0, zz[e]], [x, P.ridge - .16, zm], .11); st.angle([x, y0, zm], [x, P.ridge - .16, zm], .07); for (const t of [.33, .66]) for (const e of [0, 2]) { const z = mix(zm, zz[e], t), y = mix(P.ridge - .16, y0, t); st.angle([x, y0, z], [x, y, z], .06); st.angle([x, y0, mix(zm, zz[e], t - .33)], [x, y, z], .06); } }
  for (const t of [.12, .4, .68, .93]) for (const s of [1, -1]) st.angle([P.ex0 + .4, mix(P.ridge, P.eave, t) - .08, zm + s * half * t], [P.ex1 - .4, mix(P.ridge, P.eave, t) - .08, zm + s * half * t], .10);
  // engine house floor
  it.set({ layer: 'tile', tint: [1, 1, 1], sky: .14, dirt: .06, lime: 0, glow: 0 }); const pit = [16.55, 20.55, -1.72, 1.72];
  for (const [a, b, c, d] of [[P.ex0 + .42, P.ex1 - .42, P.ez1 + .42, pit[2]], [P.ex0 + .42, P.ex1 - .42, pit[3], zi], [P.ex0 + .42, pit[0], pit[2], pit[3]], [pit[1], P.ex1 - .42, pit[2], pit[3]]]) { it.face(1, 1, P.eFloor, a, b, c, d); solidBox(a, P.eFloor - .5, c, b, P.eFloor, d); }
  it.set({ layer: 'brick', tint: TINT.white, sky: .05, dirt: .3, lime: .7 }); it.face(0, 1, pit[0], pit[2], pit[3], 2.9, P.eFloor); it.face(0, -1, pit[1], pit[2], pit[3], 2.9, P.eFloor); it.face(2, 1, pit[2], pit[0], pit[1], 2.9, P.eFloor); it.face(2, -1, pit[3], pit[0], pit[1], 2.9, P.eFloor); it.set({ layer: 'stone', tint: [.3, .3, .3] }); it.face(1, 1, 2.9, pit[0], pit[1], pit[2], pit[3]);
  railing(st, [[pit[0] - .1, P.eFloor, pit[2] - .1], [pit[1] + .1, P.eFloor, pit[2] - .1], [pit[1] + .1, P.eFloor, pit[3] + .1], [pit[0] - .1, P.eFloor, pit[3] + .1]], { tint: TINT.green, h: .95 });
  putSign('surface', 'DANGER\nKEEP OUT\nNO UNAUTHORISED PERSONS\nBEYOND THIS POINT\nBY ORDER', [21.88, 3.14, P.ez0 + .135], [0, 0, 1], 1.62, 1.22, { bg: '#c81f1a', fg: '#ffffff', sizes: [1.5, 1.4, .9, .9, .9] });

  addMesh(g, MAT.solid, S, true); addMesh(st, MAT.two, S, true); addMesh(it, MAT.solid, S, true); const glm = addMesh(gl, MAT.glass, S); glm.renderOrder = 15;
}
