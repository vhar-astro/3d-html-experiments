// ===================================================================
// 300 yards: pit bottom, loading point, main gate with the conveyor,
// return airway with air doors, tail gate
// ===================================================================
const Y3 = LEVEL_Y[3], R3 = {};
R3.bottom = road([-42, 0], [36, 0], Y3, 2.7, 1.9, 3.6, { lined: true, name: 'Pit bottom' });
R3.cabin = room(5.4, Y3, 2.4, 9.6, Y3 + 2.3, 4.8, { lined: true, name: 'Onsetter’s cabin' });
R3.load = road([35.6, 0], [47.4, 0], Y3, 2.75, 2.0, 3.9, { name: 'Loading point', amp: .22 });
R3.gate = road([46.8, 0], [108.6, 0], Y3, GATE_W, 1.35, 2.95, { name: 'Main gate' });
R3.ret = road([30, -2.2], [30, TAIL_Z - 1.6], Y3, 1.9, 1.2, 2.6, { name: 'Return airway', amp: .20 });
R3.tail = road([28.0, TAIL_Z], [108.2, TAIL_Z], Y3, 1.95, 1.2, 2.55, { name: 'Tail gate', amp: .20 });
R3.face = room(98.6, FACE_Y, FACE_Z1 - .5, FACE_X, FACE_Y + FACE_H, FACE_Z0 + .3, { lined: true, name: 'Coal face' });

function buildLevel3() {
  const S = world.L3, g = new Mesher(), m = new Mesher(), sl = [], y = Y3, L3 = Object.values(R3);
  const skin = { layer: 'brick', tint: [1.0, .98, .92], sky: 0, dirt: .34, lime: .74, glow: 0 }, floorS = { layer: 'floor', tint: [1.15, 1.12, 1.05], sky: 0, dirt: .1, lime: 0, glow: 0 };
  lineRoad(g, R3.bottom, skin, floorS); endWall(g, R3.bottom, 0, 1, { ...skin, lime: .5 });
  // cabin of the onsetter, cut into the side of the pit bottom
  { const c = R3.cabin.box, mk = g.mark(); g.set({ ...skin, lime: .9, dirt: .15 }); g.face(0, 1, c[0], c[2], c[5], c[1], c[4]); g.face(0, -1, c[3], c[2], c[5], c[1], c[4]); g.face(2, -1, c[5], c[0], c[3], c[1], c[4]); g.set({ ...skin, layer: 'stone', lime: .5 }); g.face(1, -1, c[4], c[0], c[3], c[2], c[5]); g.set({ layer: 'slab', tint: [1.3, 1.3, 1.25], dirt: .2, lime: 0 }); g.face(1, 1, c[1], c[0], c[3], c[2], c[5]); g.clip(mk, (x, yy, z) => airAt(x, yy, z, R3.cabin));
    m.set({ layer: 'timber', tint: [.7, .6, .5], sky: 0, dirt: .2, lime: 0 }); m.box(5.6, y + .42, 4.25, 9.4, y + .47, 4.72); for (const x of [5.9, 7.5, 9.1]) m.box(x - .04, y, 4.35, x + .04, y + .42, 4.65); m.cbox(9.2, y + .75, 3.35, .62, .05, 1.0); m.box(8.95, y, 2.95, 9.02, y + .73, 3.02); m.box(8.95, y, 3.7, 9.02, y + .73, 3.77);
    m.set(PAINT(TINT.maroon, .15)); m.cbox(9.52, y + 1.5, 3.35, .12, .34, .24, .02); m.set(PAINT(TINT.black, .1)); m.cyl([9.40, y + 1.60, 3.27], [9.40, y + 1.60, 3.43], .03, .03, 10); m.tube([[9.42, y + 1.45, 3.4], [9.36, y + 1.2, 3.46], [9.44, y + 1.05, 3.4]], .008, 5); m.set(PAINT(TINT.brass, .1)); m.push().move(5.52, y + 1.75, 3.6).rotY(PI / 2); m.lathe([[0, 0], [.05, 0], [.13, .03], [.15, .10], [.155, .11]].reverse().map(q => [q[0], .12 - q[1]]).reverse(), 20); m.pop();
    putSign('L3', 'RAPPER CODE\n1 stop   2 lower   3 men\n4 raise slowly   5 lower slowly', [6.7, y + 1.72, 4.785], [0, 0, -1], 1.2, .5, { border: true, sizes: [1.2, 1, 1] }); lampFitting(m, 'bulkhead', 7.5, y + 2.24, 3.6, { power: 2.6, radius: 6 }); }

  // ---- track, tubs
  track(g, sl, [[-41, -CAGE_Z], [-2.5, -CAGE_Z]], y); track(g, sl, [[-41, CAGE_Z], [-2.5, CAGE_Z]], y); track(g, sl, [[2.5, -CAGE_Z], [41, -CAGE_Z]], y); track(g, sl, [[2.5, CAGE_Z], [44, CAGE_Z], [48, 1.12], [97.5, 1.12]], y);
  const full = [], empty = []; for (let i = 0; i < 9; i++) full.push(mat4(8 + i * 2.32 + (i > 5 ? .5 : 0), y, CAGE_Z, i % 2 ? PI : 0)); for (let i = 0; i < 10; i++) empty.push(mat4(-10 - i * 2.32, y, -CAGE_Z, i % 2 ? PI : 0)); for (let i = 0; i < 5; i++) empty.push(mat4(27.2 + i * 2.32 - 2.32, y, -CAGE_Z, 0)); full.push(mat4(38.9, y, -CAGE_Z, 0)); for (let i = 0; i < 6; i++) full.push(mat4(-16 - i * 2.32, y, CAGE_Z, PI));
  addInstances(tubMesh([.21, .20, .18], true), MAT.solid, full, S, { chunk: 26 }); addInstances(tubMesh([.16, .20, .24], false), MAT.solid, empty, S, { chunk: 26 });

  for (const [a, b, z] of [[8, 27.06, CAGE_Z], [-30.88, -10, -CAGE_Z], [24.88, 34.16, -CAGE_Z], [38.9, 38.9, -CAGE_Z], [-27.6, -16, CAGE_Z], [74.2, 76.6, 1.12]]) solidTubs(a, b, y, z);
  solidBox(56, y, -1.48, 98.4, y + .84, -.56); solidOBB([48.1, y + 1.42, -.94], [7.95, .24, .46], V.norm([15.8, -1.7, -.16]), V.norm([1.7, 15.8, 0]), [0, 0, 1]); solidBox(39.3, y + 1.62, -1.46, 41.6, y + 2.6, .48); solidBox(85.2, y, .64, 96.4, y + 1.36, 1.62);

  // ---- services along the pit bottom
  m.set(PAINT([.20, .22, .24], .45)); m.cyl([2.6, y + 2.45, 2.42], [36, y + 2.45, 2.42], .10, .10, 12, 0); m.set(PAINT([.42, .10, .05], .35)); m.cyl([2.6, y + 2.75, 2.24], [96, y + 2.02, 1.84].map((v, i) => i === 0 ? 36 : i === 1 ? y + 2.75 : 2.24), .055, .055, 10, 0);
  m.set(PAINT(TINT.black, .1)); for (let i = 0; i < 3; i++) { const pts = []; for (let x = 2.6; x <= 46; x += 1.0) pts.push([x, y + 2.52 + i * .10 - .05 * abs(sin((x - 2.6) * PI / 3)), -2.40 + .012 * i + (x > 36 ? -.05 : 0)]); m.tube(pts, .024, 6); }
  for (let x = -38; x <= 34; x += 6) { if (abs(x) < 3) continue; lampFitting(m, 'tube', x, y + 3.42, 0, { power: 4.4, radius: 10, axis: 'x', glow: .6 }); }
  for (const x of [-2.9, 2.9]) lampFitting(m, 'bulkhead', x, y + 3.3, 0, { power: 3, radius: 9 });
  // notices
  hangSign('L3', 'COAL FACE  ▶\nmain gate 70 yards', [12.5, y + 2.92, 0], 'x', 2.0, .46, { bg: '#1f5d3a', fg: '#ffffff', border: '#ffffff', back: '◀  COAL FACE\nmain gate 70 yards', sizes: [1.5, 1] });
  putSign('L3', 'NO RIDING ON TUBS', [18, y + 1.62, -2.685], [0, 0, 1], 1.6, .26, { bg: '#c81f1a', fg: '#ffffff' }); putSign('L3', 'KEEP CLEAR OF THE SHAFT\nUNTIL THE CAGE IS AT REST', [-5.2, y + 1.66, 2.685], [0, 0, -1], 1.7, .42, { border: true, fg: '#a01414' });
  putSign('L3', 'RETURN AIRWAY  ▶', [27.2, y + 1.7, -2.685], [0, 0, 1], 1.45, .26, { bg: '#24557a', fg: '#ffffff', border: '#ffffff' });
  // west end: brick stopping
  putSign('L3', 'WEST ROAD\nSTOPPED OFF', [-41.97, y + 1.9, 0], [1, 0, 0], 1.5, .5, { bg: '#c81f1a', fg: '#ffffff' });

  // ---- main gate conveyor: from the face end down to the tubs at the loading point
  const o = { belt: MAT.belt, coal: MAT.flow }, bz = -1.02; beltRun(o, [[99.6, y + .78, bz], [56, y + .72, bz], [40.2, y + 2.42, -.86]], S, { y0: y, stand: 3 });
  { const hx = 39.9, hy = y + 2.20; m.set({ ...STEELY, tint: [1.2, 1.2, 1.25] }); m.cyl([hx + .1, hy, -1.28], [hx + .1, hy, -.44], .23, .23, 24); m.set(PAINT(TINT.yellow, .5)); m.cbox(hx + .3, hy - .05, -1.42, 1.3, .62, .07, .02); m.cbox(hx + .3, hy - .05, -.30, 1.3, .62, .07, .02); m.set(PAINT(TINT.blueGrey, .4)); m.cbox(hx + .55, hy + .02, .14, .75, .46, .62, .04); m.push().move(hx + 1.35, hy + .02, .14).rotY(PI / 2); m.lathe([[0, -.36], [.21, -.36], [.21, .36], [0, .36]], 20); m.pop();
    m.set(PAINT([.22, .25, .27], .55)); for (const z of [-1.42, -.30]) for (const x of [hx + .1, hx + 1.0]) m.I([x, y, z], [x, hy - .3, z], .12, .10, [1, 0, 0]); m.I([hx + .9, hy - .34, -1.45], [hx + .9, hy - .34, .55], .12, .1); m.I([hx + .9, y, .55], [hx + .9, hy - .3, .55], .12, .1, [1, 0, 0]);
    // chute into the tub, stream of falling coal
    m.set({ ...STEELY }); m.quad([hx - .55, hy + .35, -1.30], [hx - .45, hy - .55, -1.18], [hx - .45, hy - .55, -.52], [hx - .55, hy + .35, -.40]); m.quad([hx - .57, hy + .35, -.40], [hx - .47, hy - .55, -.52], [hx - .47, hy - .55, -1.18], [hx - .57, hy + .35, -1.30]); for (const e of [-1, 1]) { const z = e > 0 ? -.40 : -1.30, z2 = e > 0 ? -.52 : -1.18; m.quad([hx - .55, hy + .35, z], [hx + .05, hy + .1, z], [hx - .12, hy - .55, z2], [hx - .45, hy - .55, z2]); m.quad([hx - .45, hy - .55, z2], [hx - .12, hy - .55, z2], [hx + .05, hy + .1, z], [hx - .55, hy + .35, z]); }
    const f = new Mesher(); f.set({ layer: 'lumps', tint: [1.1, 1.1, 1.1], sky: 0, dirt: 0, lime: 0, glow: 0 }); f.patch(8, 8, (u, v) => { const t = v, a = mix(-.26, .26, u); return [hx - .13 - .30 * sqrt(t), hy + .30 - 1.32 * t, -.86 + a * mix(1, .8, t), a, -t * 1.4]; }, true); f.patch(8, 8, (u, v) => { const t = v, a = mix(-.26, .26, u); return [hx - .20 - .28 * sqrt(t), hy + .22 - 1.24 * t, -.86 + a * mix(1, .8, t), a, -t * 1.4]; }); addMesh(f, MAT.flow, S);
    putSign('L3', 'LOADING POINT', [36.02, y + 3.02, 0], [-1, 0, 0], 1.7, .30, { bg: '#24557a', fg: '#ffffff', border: '#ffffff' }); }
  for (const [x, z] of [[38, .9], [44, .2]]) lampFitting(m, 'tube', x, y + 3.55, z, { power: 4.6, radius: 10 });
  for (let i = 0; i < 26; i++) { const r = rng(300 + i), x = r.range(36.4, 41), z = r() < .5 ? r.range(-2.4, -1.5) : r.range(-.3, .35); m.push().move(x, y, z).rotY(r() * 6).scale(r.range(.05, .13)); heap(m, -1, 1, -1, 1, -.1, 1.1, i, undefined, 4, 4); m.pop(); }

  // ---- main gate: supports, supply track, electrical train, pipes, cables
  supportRoad(R3.gate, S, { s0: .5, step: 1.2, seed: 11 }); supportRoad(R3.load, S, { s0: .9, s1: 11.0, step: 1.3, seed: 12 });
  const elec = [[86.2, 1.9, 1.15, .95, [.28, .33, .36]], [88.6, 2.2, 1.0, .85, TINT.maroon], [91.0, 1.9, 1.1, .9, [.28, .33, .36]], [93.2, 1.9, .85, .9, [.55, .38, .06]], [95.4, 1.8, 1.0, .85, [.28, .33, .36]]]; for (const [x, L, H, W, t] of elec) cabinet(m, x, y, 1.12, L, H, W, t);
  putSign('L3', '3300 V', [86.2, y + 1.22, .625], [0, 0, -1], .5, .2, { bg: '#f0c020', fg: '#111', border: true });
  addInstances(tubMesh([.20, .20, .17], false), MAT.solid, [mat4(74.2, y, 1.12), mat4(76.6, y, 1.12)], S);
  m.set(PAINT([.42, .10, .05], .35)); { const p = []; for (let x = 36; x <= 98; x += 2) p.push([x, y + (x < 48 ? 2.75 - (x - 36) * .055 : 2.05), x < 48 ? 2.24 - (x - 36) * .026 : 1.90]); m.tube(p, .055, 10); } m.set(PAINT([.20, .22, .24], .45)); { const p = [[36, y + 2.45, 2.42]]; for (let x = 48; x <= 98; x += 2) p.push([x, y + 1.72, 1.98]); m.tube(p, .08, 10); }
  m.set(PAINT(TINT.black, .1)); for (let i = 0; i < 3; i++) { const pts = []; for (let x = 46; x <= 97; x += .6) pts.push([x, y + 2.18 + i * .11 - .07 * abs(sin((x - .1) * PI / 2.4)), -1.80 + i * .05]); m.tube(pts, .024, 6); }
  for (let x = 52; x < 107; x += 8) lampFitting(m, 'bulkhead', x, y + 2.78, .1, { power: 4.6, radius: 11 });
  putSign('L3', 'MAIN GATE', [47.0, y + 2.62, 0], [-1, 0, 0], 1.3, .28, { bg: '#24557a', fg: '#ffffff', border: '#ffffff' });
  // stage loader feeding the belt at the face end, girders carrying the roof over the face opening
  m.set(PAINT([.62, .42, .07], .34)); m.cbox(101.6, y + .62, bz, 5.2, .10, .86, .02); for (const e of [-1, 1]) m.cbox(101.5, y + .82, bz + e * .42, 5.4, .50, .06, .02); m.cbox(102.0, y + 1.12, bz, 1.7, .22, .92, .03); m.set(PAINT(TINT.maroon, .4)); m.cbox(103.9, y + .75, bz + .68, .9, .5, .4, .03); for (const x of [99.6, 101.4, 103.4]) for (const e of [-1, 1]) m.box(x - .05, y, bz + e * .36 - .05, x + .05, y + .6, bz + e * .36 + .05);
  { const c = new Mesher(); c.set({ layer: 'lumps', tint: [1.1, 1.1, 1.1], sky: 0, dirt: 0, lime: 0, glow: 0 }); c.patch(8, 6, (u, v) => { const x = mix(99.0, 104.1, u), z = bz + mix(-.38, .38, v); return [x, y + .72 + .16 * (1 - pow(abs(v * 2 - 1), 2)), z, z, -x]; }, true); addMesh(c, MAT.flow, S); }
  m.set(STEELY); m.I([97.9, y + 1.86, -2.02], [105.4, y + 1.86, -2.02], .16, .13, [0, 1, 0]); m.I([97.9, y + 1.86, -1.86], [105.4, y + 1.86, -1.86], .16, .13, [0, 1, 0]);
  const props = [[98.0, -1.94, 1.78], [105.1, -1.94, 1.78], [104.6, -1.94, 1.78], [98.5, -1.94, 1.78]].map(([x, z, h]) => mat4(x, y, z, 0, 1, h, 1)); addInstances(propMesh(), MAT.solid, props, S);
  putSign('L3', 'COAL FACE\n200 yards long\n3 ft 6 in from floor to roof', [100.6, y + 2.10, -1.52], [0, 0, 1], 1.75, .62, { bg: '#1f5d3a', fg: '#ffffff', border: '#ffffff', sizes: [1.35, 1, 1] });
  // materials lying ready: props, arch legs
  const st2 = []; for (let i = 0; i < 9; i++) st2.push(new THREE.Matrix4().makeRotationZ(PI / 2).premultiply(new THREE.Matrix4().makeTranslation(82.2, y + .10 + floor(i / 4) * .17, .72 + (i % 4) * .19 + (floor(i / 4) % 2) * .09)).multiply(new THREE.Matrix4().makeScale(1, 1.8, 1))); addInstances(propMesh(), MAT.solid, st2, S);

  // ---- return airway: air doors, puddles, few lamps
  supportRoad(R3.ret, S, { s0: 1.0, step: 1.5, boards: .34, seed: 21 }); supportRoad(R3.tail, S, { s0: 3.2, step: 1.2, boards: .4, seed: 22 });
  for (const z of [-9, -17]) { wall(g, 'z', 27.4, 32.6, y - .2, y + 3.1, z + .2, z - .2, [[29.1, 30.9, y, y + 2.0]], { ...skin, lime: .85 }, { ...skin, lime: .85 }); m.set({ layer: 'timber', tint: [.55, .62, .52], sky: 0, dirt: .3, lime: 0 }); m.box(28.95, y, z - .24, 29.1, y + 2.1, z + .24); m.box(30.9, y, z - .24, 31.05, y + 2.1, z + .24); m.box(28.95, y + 2.0, z - .24, 31.05, y + 2.14, z + .24); for (const s of [-1, 1]) { m.push().move(30 + s * .9, y + .03, z - .2).rotY(s * 1.32); m.box(min(0, -s * .88), 0, -.03, max(0, -s * .88), 1.94, .03); m.set({ layer: 'timber', tint: [.45, .5, .42] }); for (const h of [.25, 1.0, 1.75]) m.box(min(0, -s * .88), h - .07, -.055, max(0, -s * .88), h + .07, .055); m.set({ layer: 'timber', tint: [.55, .62, .52] }); m.pop(); } putSign('L3', z === -9 ? 'AIR DOOR 1' : 'AIR DOOR 2', [30, y + 2.36, z + .212], [0, 0, 1], .9, .22, { bg: '#24557a', fg: '#fff' }); }
  for (let z = -4.5; z > -186; z -= 15) lampFitting(m, 'bulkhead', 30, y + 2.45, z, { power: 2.6, radius: 11 }); for (let x = 40; x < 108; x += 11) lampFitting(m, 'bulkhead', x, y + 2.40, TAIL_Z, { power: 2.8, radius: 11 });
  m.set(PAINT([.20, .22, .24], .45)); m.cyl([31.62, y + 1.35, -2.6], [31.62, y + 1.35, TAIL_Z + 1.9], .08, .08, 10, 0); m.cyl([32.0, y + 1.35, TAIL_Z - 1.68], [98, y + 1.35, TAIL_Z - 1.68], .08, .08, 10, 0);
  const wt = new Mesher(); for (const [z, a, b] of [[-46, .7, 2.6], [-83, .9, 3.4], [-121, .6, 2.2], [-150, .8, 3]]) { wt.push().move(29.6, y + .022, z).scale(a, 1, b).rotX(-PI / 2); wt.disc(0, 1, 22, 1); wt.pop(); }
  putSign('L3', 'TAIL GATE', [36.0, y + 2.2, TAIL_Z], [-1, 0, 0], 1.2, .26, { bg: '#24557a', fg: '#fff', border: '#fff' });
  const tp = []; for (let x = 99; x < 108; x += 1.4) tp.push(mat4(x, y, TAIL_Z + (x > 103.6 ? 1.5 : 1.72), 0, 1, x > 103.6 ? 1.98 : 1.98, 1)); addInstances(propMesh(), MAT.solid, tp.filter((_, i) => i < 1 || i > 3), S); m.set(STEELY); m.I([97.9, y + 1.76, TAIL_Z + 1.80], [105.2, y + 1.76, TAIL_Z + 1.80], .16, .13, [0, 1, 0]);

  addMesh(wt, MAT.water, S); addInstances(sleeperGeo(), MAT.solid, sl, S, { chunk: 26 }); addMesh(g, MAT.solid, S); addMesh(m, MAT.two, S);
  return buildRock(L3, S, { y, h: .25, ny: 23, lime: (x, yy, z) => (abs(z) < 4 ? .34 : .12) * sstep(.1, .8, yy - y) });
}
