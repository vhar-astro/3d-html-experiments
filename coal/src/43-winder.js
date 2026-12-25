// ===================================================================
// Winding gear: head sheaves, ropes, drum, motor, winder's position,
// and the two counterbalanced cages.
// ===================================================================
const winder = {
  total: -LEVEL_Y[3], depth: 0, vel: 0, target: 0, moving: false, from: 0, vmax: 14, acc: 1.5, wait: 0, bell: null, parts: null,
  // depth of cage 0 (front, +z) and cage 1 (rear, -z): as one goes down the other comes up
  y(i) { return i ? -(this.total - this.depth) : -this.depth; },
  // send cage i to level k (0 bank ... 3 pit bottom)
  send(i, k) { const d = -LEVEL_Y[k]; const t = i ? this.total - d : d; if (abs(t - this.depth) < .02) return false; this.target = t; if (!this.moving) { this.wait = 1.6; this.moving = true; this.from = this.depth; this.bell?.(t > this.depth); } return true; },
  levelAt(i) { for (let k = 0; k < 4; k++) if (abs(this.y(i) - LEVEL_Y[k]) < .03) return k; return -1; },
  step(dt) {
    if (!this.moving) return; if (this.wait > 0) { this.wait -= dt; return; }
    const d = this.target - this.depth, want = sign(d) * min(this.vmax, sqrt(2 * this.acc * .92 * abs(d)) + .02), dv = clamp(want - this.vel, -this.acc * 1.6 * dt, this.acc * dt * (abs(want) < abs(this.vel) ? 1.6 : 1));
    this.vel += dv; const s = this.vel * dt; if (abs(s) >= abs(d) || (abs(d) < .004)) { this.depth = this.target; this.vel = 0; this.moving = false; } else this.depth += s;
  },
};

const CAGE = { x: 1.30, z: .61, h: 2.30, rope: 4.25 };       // half length, half width, height, rope capping above the floor
function cageMesh() {
  const g = new Mesher(), F = { layer: 'paint', tint: [.205, .098, .070], sky: 0, dirt: .46, lime: 0, glow: 0 }, X = CAGE.x, Z = CAGE.z, H = CAGE.h; g.set(F);
  for (const x of [-X + .04, 0, X - .04]) for (const z of [-Z + .03, Z - .03]) g.angle([x, 0, z], [x, H, z], .08, .012, [1, 0, 0]);
  for (const y of [.0, H]) for (const z of [-Z + .03, Z - .03]) g.bar([-X, y - .06, z], [X, y - .06, z], .07, .13); for (const x of [-X + .04, X - .04]) for (const y of [0, H]) g.bar([x, y - .06, -Z], [x, y - .06, Z], .08, .13);
  g.set({ layer: 'checker', tint: [1, 1, 1], dirt: .35 }); g.box(-X, -.04, -Z, X, 0, Z); g.set({ layer: 'rust', tint: [1.1, 1.1, 1.1], dirt: 0 }); for (const z of [-.32, .32]) g.box(-X, 0, z - .025, X, .035, z + .025);
  // sheeted sides with a slatted upper half, roof bonnet, hand bars
  for (const s of [-1, 1]) { const z = s * (Z - .015); g.set({ ...F, tint: [.215, .088, .056] }); g.box(-X + .05, .06, z - .006, X - .05, 1.12, z + .006); for (let y = 1.31; y < H - .15; y += .205) g.box(-X + .05, y - .028, z - .006, X - .05, y + .028, z + .006); g.set({ layer: 'paint', tint: [.26, .27, .28], dirt: .3 }); g.cyl([-X + .1, 1.62, s * (Z - .09)], [X - .1, 1.62, s * (Z - .09)], .016, .016, 8); }
  g.set({ ...F, tint: [.205, .085, .056] }); for (const s of [-1, 1]) g.quad([-X - .06, H + .02, s * (Z + .05)], [X + .06, H + .02, s * (Z + .05)], [X + .06, H + .24, 0], [-X - .06, H + .24, 0].map(v => v)); g.box(-X, H - .02, -Z, X, H, Z);
  // suspension: bridle chains to the detaching hook and rope capping
  g.set({ layer: 'rust', tint: [1, 1, 1], dirt: 0 }); for (const x of [-X + .12, X - .12]) for (const z of [-Z + .08, Z - .08]) { const a = [x, H + .05, z], b = [0, 3.62, 0], n = 15; for (let i = 0; i < n; i++) { const p = V.mix(a, b, i / n), q = V.mix(a, b, (i + 1.25) / n), d = V.norm(V.sub(b, a)), o = V.mul(V.norm(V.cross(d, i % 2 ? [0, 1, .3] : [.2, .1, 1])), .022); g.tube([V.sub(p, o), V.sub(q, o)], .009, 5); g.tube([V.add(p, o), V.add(q, o)], .009, 5); } }
  g.set({ layer: 'paint', tint: [.62, .08, .05], dirt: .25 }); g.cbox(0, 3.78, 0, .20, .42, .07, .02); g.set({ layer: 'rust', tint: [1.1, 1.1, 1.15] }); g.cyl([0, 3.96, 0], [0, 4.12, 0], .045, .045, 10); g.cyl([0, 4.08, 0], [0, CAGE.rope + .2, 0], .05, .022, 10);
  // guide shoes, lamp, number plate
  g.set({ layer: 'rust', tint: [1, 1, 1] }); for (const s of [-1, 1]) for (const y of [.25, H - .3]) { g.box(s * X - .01, y - .11, -.09, s * (X + .10), y + .11, -.045); g.box(s * X - .01, y - .11, .045, s * (X + .10), y + .11, .09); }
  g.push().move(.45, H - .03, 0).rotX(PI / 2); g.set({ layer: 'paint', tint: TINT.galv }); g.lathe([[0, -.03], [.11, -.03], [.11, .02], [.09, .02]], 14); g.set({ layer: 'stone', tint: LAMP_WARM, glow: .8 }); g.lathe([[.088, .02], [.08, .06], [.04, .085], [0, .09]], 14, false); g.pop(); g.set({ glow: 0 });
  return g;
}
function gateMesh() { const g = new Mesher(); g.set({ layer: 'paint', tint: TINT.yellow, sky: 0, dirt: .35, lime: 0, glow: 0 }); for (const s of [-1, 1]) { const x = s * (CAGE.x + .02); for (const y of [.12, .55, 1.0, 1.42]) g.bar([x, y, -CAGE.z + .05], [x, y, CAGE.z - .05], .03, .045, [0, 1, 0]); for (let i = 0; i <= 5; i++) { const z = mix(-CAGE.z + .06, CAGE.z - .06, i / 5); g.bar([x, .1, z], [x, 1.44, z], .018, .03, [1, 0, 0]); } } return g; }

function sheaveMesh() {
  const g = new Mesher(), R = PH.wheel[2], p = PH.pitch - .02; g.set({ layer: 'paint', tint: [.33, .37, .41], sky: .95, dirt: .38, lime: 0, glow: 0 });
  g.lathe([[R - .19, -.055], [R, -.085], [R, -.062], [p, -.022], [p, .022], [R, .062], [R, .085], [R - .19, .055], [R - .19, -.055]], 72); g.lathe([[0, -.20], [.18, -.20], [.18, -.12], [.13, -.10], [.13, .10], [.18, .12], [.18, .20], [0, .20]], 28);
  for (let i = 0; i < 24; i++) { const a = i / 24 * TAU, s = i % 2 ? 1 : -1, t = a + s * .10; g.cyl([cos(t) * .13, sin(t) * .13, s * .15], [cos(a) * (R - .17), sin(a) * (R - .17), s * .035], .019, .017, 7, 0); }
  g.set({ layer: 'rust', tint: [1.2, 1.2, 1.2] }); g.cyl([0, 0, -.40], [0, 0, .40], .062, .062, 14); return g;
}

function buildWinder() {
  const S = world.surface, P = PH, W = P.wheel, D = P.drum, st = new Mesher(), eh = new Mesher(), k = {};
  // bearings of the head sheaves
  st.set({ layer: 'paint', tint: TINT.steelDark, sky: .9, dirt: .35, lime: 0, glow: 0 });
  for (const z of [-CAGE_Z, CAGE_Z]) for (const s of [-.31, .31]) { st.extrude([[-.34, 0], [.34, 0], [.13, W[1] - P.deck2 + .02], [-.13, W[1] - P.deck2 + .02]], [W[0], P.deck2, z + s - .06], [W[0], P.deck2, z + s + .06], [0, 1, 0]); st.cyl([W[0], W[1], z + s - .08], [W[0], W[1], z + s + .08], .135, .135, 18); }
  // rope lines from sheave to drum (front rope over the drum, rear rope under it)
  const dx = D[0] - W[0], dy = D[1] - W[1], L = hypot(dx, dy), base = atan2(-dy, dx), rs = P.pitch, rd = D[2];
  const line = (over) => { const a = over ? base + asinSafe((rs - rd) / L) : base + asinSafe((rs + rd) / L), n = [sin(a), cos(a)]; return { a: [W[0] + n[0] * rs, W[1] + n[1] * rs], b: over ? [D[0] + n[0] * rd, D[1] + n[1] * rd] : [D[0] - n[0] * rd, D[1] - n[1] * rd], ang: a }; };
  k.lines = [line(true), line(false)];
  const rp = new Mesher(); rp.set({ layer: 'rust', tint: [.55, .62, .70], sky: .9, dirt: 0, lime: 0, glow: 0 });
  k.lines.forEach((l, i) => { const z = i ? -CAGE_Z : CAGE_Z, pts = [], a1 = PI / 2 - l.ang; for (let q = 0; q <= 26; q++) { const t = mix(PI, a1, q / 26); pts.push([W[0] + cos(t) * rs, W[1] + sin(t) * rs, z]); } rp.tube(pts, .02, 7); }); addMesh(rp, MAT.solid, S, true);
  const cy = new Mesher(); cy.set({ layer: 'rust', tint: [.55, .62, .70], sky: .75, dirt: 0, lime: 0, glow: 0 }); cy.S = 1; cy.cyl([0, 0, 0], [0, 0, 1], 1, 1, 8, 0); const rg = cy.build();
  k.rope = [0, 1].map(() => { const m = addMesh(rg, MAT.solid, S, true); m.frustumCulled = false; return m; }); k.incl = [0, 1].map(() => { const m = addMesh(rg, MAT.solid, S, true); m.frustumCulled = false; return m; });
  k.sheave = [0, 1].map(() => addMesh(sheaveMesh(), MAT.solid, S, true));

  // ---- drum, its shaft and the motor
  const dr = new Mesher(), iron = { layer: 'paint', tint: TINT.green, sky: .13, dirt: .14, lime: 0, glow: 0 }; dr.set({ ...iron, tint: [.30, .33, .30] }); const w = 1.46, rc = rd - .03;
  dr.lathe([[rc, -w], [rc, w]], 72); for (const s of [-1, 1]) { const a = s * w, b = s * (w + .07); dr.set({ ...iron }); dr.lathe(s > 0 ? [[.30, a], [rd + .20, a]].reverse() : [[.30, a], [rd + .20, a]].reverse().map(q => q), 72); dr.disc(a, rd + .20, 72, -s, .30); dr.disc(b, rd + .20, 72, s, .30); dr.set({ ...iron, tint: [.55, .55, .52], dirt: .05 }); dr.lathe([[rd + .20, min(a, b)], [rd + .20, max(a, b)]], 72); dr.set(iron); for (let i = 0; i < 10; i++) { const t = i / 10 * TAU; dr.push().rotZ(t); dr.box(.3, -.05, min(b, b + s * .06), rd + .12, .05, max(b, b + s * .06)); dr.pop(); } dr.lathe([[rd + .02, min(b, b + s * .05)], [rd + .16, min(b, b + s * .05)], [rd + .16, max(b, b + s * .05)], [rd + .02, max(b, b + s * .05)]], 60); dr.set({ ...iron, tint: TINT.maroon }); dr.lathe([[0, min(b, b + s * .16)], [.36, min(b, b + s * .16)], [.36, max(b, b + s * .16)], [0, max(b, b + s * .16)]], 30); }
  dr.set({ layer: 'rust', tint: [1.6, 1.6, 1.6], sky: .13, dirt: 0 }); dr.cyl([0, 0, -5.0], [0, 0, 2.05], .13, .13, 20); for (let i = 0; i < 8; i++) { const t = i / 8 * TAU; dr.cyl([cos(t) * .22, sin(t) * .22, -2.52], [cos(t) * .22, sin(t) * .22, -2.30], .03, .03, 6); } dr.set({ ...iron, tint: TINT.maroon }); dr.cyl([0, 0, -2.48], [0, 0, -2.34], .31, .31, 28);
  k.drum = addMesh(dr, MAT.solid, S);
  const coil = new Mesher(); coil.set({ layer: 'paint', tint: [.115, .115, .12], sky: .13, dirt: 0, lime: 0, glow: 0 }); { const pr = []; for (let i = 0; i <= 30; i++) { pr.push([rd - .015, i / 30]); if (i < 30) pr.push([rd + .02, (i + .5) / 30]); } coil.lathe(pr, 56, false); } const cg = coil.build(); k.coil = [0, 1].map(() => addMesh(cg, MAT.solid, S));
  // pedestals, brakes, motor
  eh.set(iron); const F = P.eFloor;
  for (const z of [1.92, -1.98, -4.86]) { eh.extrude([[-.55, 0], [.55, 0], [.26, D[1] - F], [-.26, D[1] - F]], [D[0], F, z - .15], [D[0], F, z + .15], [0, 1, 0]); eh.cyl([D[0], D[1], z - .19], [D[0], D[1], z + .19], .27, .27, 24); eh.set({ ...iron, tint: TINT.brass }); eh.cyl([D[0], D[1] + .26, z], [D[0], D[1] + .38, z], .035, .035, 10); eh.set(iron); }
  for (const s of [-1, 1]) for (const e of [-1, 1]) { eh.set({ ...iron, tint: TINT.maroon }); const pts = [], z = s * 1.495; for (let i = 0; i <= 10; i++) { const t = (e > 0 ? 0 : PI) + (i / 10 - .5) * 1.5 * e; pts.push([D[0] + cos(t) * (rd + .29), D[1] + sin(t) * (rd + .29)]); } for (let i = 0; i < 10; i++) eh.bar([pts[i][0], pts[i][1], z], [pts[i + 1][0], pts[i + 1][1], z], .10, .11, [0, 0, 1]); eh.bar([D[0] + e * (rd + .36), F - .5, z], [D[0] + e * (rd + .36), D[1] + 1.35, z], .10, .13, [0, 0, 1]); }
  eh.set({ ...iron, tint: TINT.steel }); for (const s of [-1, 1]) eh.cyl([D[0] - rd - .36, D[1] + 1.28, s * 1.495], [D[0] + rd + .36, D[1] + 1.28, s * 1.495], .025, .025, 8);
  eh.push().move(D[0], D[1], -3.55); eh.set(iron); eh.lathe([[.45, -.92], [1.02, -.86], [1.10, -.70], [1.10, .70], [1.02, .86], [.45, .92], [.18, .92]], 44); eh.disc(-.92, .45, 44, -1); for (let i = 0; i < 16; i++) { const t = i / 16 * TAU; eh.push().rotZ(t); eh.box(1.09, -.03, -.68, 1.16, .03, .68); eh.pop(); } eh.set({ ...iron, tint: TINT.brass, dirt: .05 }); eh.lathe([[.34, .90], [.60, .90], [.60, .965], [.34, .965]], 40); eh.pop(); eh.set(iron); eh.cbox(D[0], F + .06, -3.55, 2.5, .12, 1.9, .02); eh.cbox(D[0] + .95, F + .34, -3.55, .5, .5, 1.5, .03); eh.cbox(D[0] - .95, F + .34, -3.55, .5, .5, 1.5, .03); solidBox(D[0] - 1.2, F, -4.6, D[0] + 1.2, D[1] + 1.15, -2.6);
  solidBox(D[0] - rd - .2, F - 1, -1.6, D[0] + rd + .2, D[1] + rd + .2, 1.6);
  // ---- depth indicator: a dial like a clock face, pointer driven by the drum
  const dial = [22.9, F + 1.72, -1.15]; k.dial = dial; eh.set({ ...iron, tint: TINT.maroon }); eh.push().move(dial[0] - .10, F, dial[2]).rotX(-PI / 2); eh.lathe([[0, 0], [.30, 0], [.30, .06], [.17, .14], [.10, .3], [.085, 1.1], [.12, 1.2], [0, 1.2]], 24); eh.pop(); eh.push().move(...dial).rotY(PI / 2); eh.set({ ...iron, tint: TINT.brass, dirt: .05 }); eh.lathe([[0, -.16], [.60, -.16], [.64, -.10], [.64, .03], [.585, .03], [.585, .0]], 48); eh.pop();
  G.signFor('surface'); addSign(G.signFor('surface'), 'depth dial', 1.16, 1.16, onPlane(G.signFor('surface'), [dial[0] + .004, dial[1], dial[2]], [1, 0, 0], 1.16, 1.16, .16), { clean: true, ppm: 420, bg: 'none', draw: (x, X, Y, w2, h2) => {
    const R = w2 / 2, cx = X + R, c2 = Y + R; x.fillStyle = '#f3efdf'; x.beginPath(); x.arc(cx, c2, R, 0, TAU); x.fill(); x.strokeStyle = '#111'; x.fillStyle = '#111'; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let y = 0; y <= 300; y += 5) { const a = -PI / 2 + (.06 + .88 * y / 300) * TAU, r1 = R * (y % 50 === 0 ? .78 : y % 25 === 0 ? .83 : .87); x.lineWidth = y % 50 === 0 ? 5 : 2; x.beginPath(); x.moveTo(cx + cos(a) * R * .93, c2 + sin(a) * R * .93); x.lineTo(cx + cos(a) * r1, c2 + sin(a) * r1); x.stroke(); if (y % 50 === 0) { x.font = `700 ${R * .12}px Cabin,"Gill Sans","Trebuchet MS",sans-serif`; x.fillText(String(y), cx + cos(a) * R * .65, c2 + sin(a) * R * .65); } }
    x.fillStyle = '#a01414'; for (const d of [0, 100, 200, 300]) { const a = -PI / 2 + (.06 + .88 * d / 300) * TAU; x.beginPath(); x.arc(cx + cos(a) * R * .47, c2 + sin(a) * R * .47, R * .035, 0, TAU); x.fill(); } x.font = `700 ${R * .085}px Cabin,"Gill Sans","Trebuchet MS",sans-serif`; x.fillStyle = '#111'; x.fillText('DEPTH', cx, c2 - R * .30); x.fillText('IN YARDS', cx, c2 - R * .20); } });
  const pt = new Mesher(); pt.set({ layer: 'paint', tint: [.03, .03, .035], sky: .16, dirt: 0, lime: 0, glow: 0 }); pt.box(0, -.10, -.016, .012, .46, .016); pt.push().rotY(PI / 2); pt.cyl([0, 0, 0], [0, 0, .03], .045, .045, 20); pt.pop(); k.pointer = [0, 1].map(i => { const m = addMesh(pt, MAT.solid, S); m.visible = i === 0; return m; });
  // ---- winder's platform: chair, control levers, cabinet with meters, bell
  const c = [24.9, F, -.35]; eh.set({ layer: 'timber', tint: [.8, .7, .6], sky: .14, dirt: .1 }); eh.cbox(c[0] - .2, F + .06, c[2], 2.5, .12, 2.6, .015); solidBox(c[0] - 1.45, F, c[2] - 1.3, c[0] + 1.05, F + .12, c[2] + 1.3); eh.set({ ...iron, tint: [.10, .055, .035] }); eh.cbox(c[0] + .15, F + .62, c[2], .56, .11, .58, .04); eh.push().move(c[0] + .44, F + .98, c[2]).rotZ(-.16); eh.cbox(0, 0, 0, .10, .72, .56, .04); eh.pop(); for (const s of [-1, 1]) eh.cbox(c[0] + .15, F + .86, c[2] + s * .33, .5, .05, .08, .02); eh.set(iron); eh.cyl([c[0] + .15, F + .1, c[2]], [c[0] + .15, F + .58, c[2]], .05, .05, 12); eh.cyl([c[0] + .15, F + .12, c[2]], [c[0] + .15, F + .15, c[2]], .28, .28, 20);
  for (const s of [-1, 1]) { eh.set(iron); eh.cbox(c[0] - .62, F + .52, c[2] + s * .55, .42, .80, .34, .03); eh.set({ layer: 'rust', tint: [2, 2, 2], dirt: 0 }); eh.cyl([c[0] - .62, F + .9, c[2] + s * .55], [c[0] - .52 - .1 * s, F + 1.42, c[2] + s * .55], .014, .014, 8); eh.set({ ...iron, tint: [.02, .02, .02] }); eh.cyl([c[0] - .53 - .1 * s, F + 1.36, c[2] + s * .55], [c[0] - .505 - .1 * s, F + 1.50, c[2] + s * .55], .026, .022, 10); }
  eh.set({ ...iron, tint: TINT.blueGrey }); for (let i = 0; i < 5; i++) { const x = 28.72, z = -6.6 + i * .95; eh.cbox(x + .2, F + 1.05, z, .72, 2.1, .91, .02); eh.set({ ...iron, tint: [.03, .03, .03] }); eh.push().move(x - .165, F + 1.62, z).rotY(-PI / 2); eh.lathe([[0, 0], [.13, 0], [.15, .0], [.15, .03], [.125, .03], [.125, .015], [0, .015]], 24); eh.set({ ...iron, tint: [1.2, 1.18, 1.08] }); eh.disc(.017, .12, 24, 1); eh.set({ ...iron, tint: [.6, .05, .04] }); eh.box(-.006, 0, .02, .006, .10, .023); eh.pop(); eh.set({ ...iron, tint: TINT.maroon }); eh.cbox(x - .19, F + 1.1, z - .25, .05, .3, .05, .01); eh.set({ ...iron, tint: TINT.blueGrey }); } solidBox(28.5, F, -7.1, 29.4, F + 2.1, -2.3);
  putSign('surface', 'WINDING ENGINE HOUSE\nDO NOT SPEAK TO THE WINDER\nWHILE THE CAGES ARE MOVING', [29.295, F + 2.75, 1.65], [-1, 0, 0], 1.5, .62, { sky: .16, border: true, sizes: [1, 1.05, 1.05] });
  putSign('surface', 'SHAFT  300 YARDS TO PIT BOTTOM\nLEVELS AT 100, 200 AND 300 YARDS\nCAGE SPEED  14 METRES A SECOND', [24.2, F + 3.35, P.ez0 - .468], [0, 0, -1], 1.9, .62, { sky: .16, border: true });
  for (const [x, z] of [[20.2, .2], [20.2, -5.4], [24.6, .2], [24.6, -5.4], [28.0, -2.4]]) lampFitting(eh, 'pendant', x, F + 3.7, z, { drop: 1.2, power: 6.5, radius: 11, glow: .5 });
  addMesh(eh, MAT.two, S); addMesh(st, MAT.solid, S, true);
  // ---- cages
  const cg2 = cageMesh().build(), gt = gateMesh().build(); k.cage = [0, 1].map(() => { const m = addMesh(cg2, MAT.two, world.shaft); m.frustumCulled = true; return m; }); k.gate = [0, 1].map(() => addMesh(gt, MAT.solid, world.shaft)); k.lift = 1;
  winder.parts = k;
}
const asinSafe = (x) => Math.asin(clamp(x, -1, 1));
// place every moving part for the current depth
function poseWinder(dt = 0) {
  const k = winder.parts, W = PH.wheel, D = PH.drum; if (!k) return;
  k.lift = damp(k.lift, winder.moving ? 0 : 1, 3.2, dt || 10);
  for (let i = 0; i < 2; i++) {
    const y = winder.y(i), z = i ? -CAGE_Z : CAGE_Z, s = i ? -1 : 1, trav = -y; k.cage[i].matrix.makeTranslation(0, y, z); k.gate[i].matrix.makeScale(1, mix(1, .24, k.lift), 1).setPosition(0, y + k.lift * 1.86, z);
    const top = W[1], bot = y + CAGE.rope; k.rope[i].matrix.set(.02, 0, 0, 0, 0, 0, -(top - bot), top, 0, .02, 0, z, 0, 0, 0, 1);
    // the rope creeps along the drum as it winds
    const wound = 1 - trav / winder.total, zd = s * (.24 + 1.04 * wound), l = k.lines[i], a = [l.a[0], l.a[1], z], b = [l.b[0], l.b[1], zd], d = V.sub(b, a), n = V.norm(d), x = V.norm(V.cross([0, 1, 0], n)), yv = V.cross(n, x);
    k.incl[i].matrix.set(x[0] * .02, yv[0] * .02, d[0], a[0], x[1] * .02, yv[1] * .02, d[1], a[1], x[2] * .02, yv[2] * .02, d[2], a[2], 0, 0, 0, 1);
    const c0 = s * .10, len = abs(zd - c0); k.coil[i].matrix.set(1, 0, 0, D[0], 0, 1, 0, D[1], 0, 0, s * len, c0, 0, 0, 0, 1);
    k.sheave[i].matrix.makeRotationZ((i ? -1 : 1) * trav / PH.pitch * (i ? -1 : 1)).setPosition(W[0], W[1], z);
    U.uDyn.value[i].set(.45, y + CAGE.h - .22, z, 1.5);
  }
  k.drum.matrix.makeRotationZ(winder.depth / D[2]).setPosition(D[0], D[1], 0);
  const f = winder.depth / winder.total; k.pointer[0].matrix.makeRotationX(-(.06 + .88 * f) * TAU).setPosition(k.dial[0] + .012, k.dial[1], k.dial[2]);
  for (const m of [...k.cage, ...k.gate, ...k.rope, ...k.incl, ...k.coil, ...k.sheave, k.drum, k.pointer[0]]) m.matrixWorldNeedsUpdate = true;
}
