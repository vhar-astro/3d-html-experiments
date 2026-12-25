// ===================================================================
// The coal face: 200 yards (182.88 m) long, 3 ft 6 in (1.0668 m) from
// floor to roof. Coal wall, armoured conveyor, hydraulic chocks, coal
// cutter, and the waste (goaf) that falls in behind.
// ===================================================================
const FACE = { y: FACE_Y, top: FACE_Y + FACE_H, pitch: 1.5, afcX: 103.0, chocks: null, fl: null, shearer: null, drums: [], z: -14, dir: -1, v: .22, lamp0: 5.5, lampGap: 7.5 };

function chockMesh() {     // stands with its toe to the coal (+x), 1.34 m wide, open height FACE_H
  const g = new Mesher(), H = FACE_H, blue = PAINT([.215, .255, .275], .34), chrome = PAINT([.52, .54, .56], .10); g.set(blue);
  g.cbox(1.30, .065, -.40, 2.40, .13, .42, .02); g.cbox(1.30, .065, .40, 2.40, .13, .42, .02); g.cbox(.55, .10, 0, .8, .12, .5, .02);
  g.cbox(1.35, H - .075, 0, 2.60, .13, 1.34, .02); g.cbox(3.12, H - .055, -.36, 1.0, .075, .34, .012); g.cbox(3.12, H - .055, .36, 1.0, .075, .34, .012); g.cbox(3.60, H - .05, 0, .10, .05, 1.3, .01);
  // caving shield at the back
  g.push().move(.06, .10, 0).rotZ(.10); g.cbox(0, .42, 0, .06, .86, 1.34, .015); g.pop(); for (const z of [-.45, .45]) { g.bar([.12, .15, z], [.75, H - .16, z], .09, .06); }
  // legs: outer tube, bright inner ram
  for (const x of [.62, 2.02]) for (const z of [-.40, .40]) { g.set(blue); g.cyl([x, .12, z], [x, .60, z], .098, .098, 16); g.cyl([x, .56, z], [x, .62, z], .112, .112, 16); g.set(chrome); g.cyl([x, .6, z], [x, H - .13, z], .072, .072, 16); }
  // advancing ram towards the conveyor
  g.set(blue); g.cyl([1.25, .17, 0], [2.35, .17, 0], .062, .062, 12); g.set(chrome); g.cyl([2.3, .17, 0], [2.98, .17, 0], .036, .036, 10);
  // valve block, levers and hoses
  g.set(PAINT(TINT.yellow, .25)); g.cbox(1.62, H - .24, .22, .16, .16, .30, .015); g.set(PAINT(TINT.black, 0)); for (let i = 0; i < 4; i++) { g.cyl([1.70, H - .25, .12 + i * .065], [1.79, H - .33, .12 + i * .065], .007, .007, 6); g.cyl([1.785, H - .325, .12 + i * .065], [1.80, H - .34, .12 + i * .065], .014, .014, 8); } for (const [a, b] of [[[1.56, H - .3, .15], [.72, .55, .36]], [[1.56, H - .3, .3], [2.0, .5, .5]], [[1.56, H - .28, .1], [.72, .5, -.34]], [[1.62, H - .3, .1], [1.3, .24, .05]]]) { const p = []; for (let i = 0; i <= 8; i++) { const t = i / 8; p.push([mix(a[0], b[0], t), mix(a[1], b[1], t) - .16 * sin(t * PI), mix(a[2], b[2], t)]); } g.tube(p, .013, 6); }
  g.tube([[1.45, H - .19, -.75], [1.45, H - .23, -.35], [1.45, H - .20, 0], [1.45, H - .23, .35], [1.45, H - .19, .75]], .021, 7); g.tube([[1.50, H - .19, -.75], [1.50, H - .22, -.35], [1.50, H - .20, 0], [1.50, H - .22, .35], [1.50, H - .19, .75]], .021, 7); return g;
}

function buildFace() {
  const S = world.face, y = FACE.y, top = FACE.top, g = new Mesher(), zA = FACE_Z1, zB = FACE_Z0, rock = { layer: 'shale', tint: [1, 1, 1], sky: .85, dirt: 0, lime: 0, glow: 0 };
  // ---- coal wall: straight cleat blocks, never nearer than the measured line
  const wallM = new Mesher(); wallM.set({ layer: 'coal', tint: [1, 1, 1], sky: 1, dirt: 0, lime: 0, glow: 0 }); const nz = round(FACE_LEN / .17);
  for (let c = 0; c < 6; c++) { const a = mix(zA, zB, c / 6), b = mix(zA, zB, (c + 1) / 6); const w = new Mesher(); w.set({ layer: 'coal', tint: [1, 1, 1], sky: 1, dirt: 0, lime: 0, glow: 0 });
    w.patch(round(nz / 6), 10, (u, v) => { const z = mix(a, b, u), yy = mix(y - .02, top + .02, v), r = floor((yy - y) / .19 + .35 * noise3(z * .9, 1, 3)), k = noise3(floor(z / .46 + r * .5 + .6 * noise3(z * .4, yy * 2, 1)) * 3.7, r * 5.3, 2.2), e = noise3(z * 3.1, yy * 5.2, 9); return [FACE_X + .055 + .050 * k + .022 * e, yy, z, z, yy]; }); addMesh(w, MAT.faceWall, S); }
  // ---- roof and floor of the seam: flat, roughness only away from the opening so the clear height is exact
  const X0 = 97.4, X1 = 104.75, end = .16; g.set(rock);
  g.patch(300, 14, (u, v) => { const z = mix(zA - end, zB + end, u), x = mix(X0, X1, v); return [x, top + .007 * (1 + noise3(x * 1.3, 4, z * 1.3)) + .05 * max(0, 99.6 - x) * (1 + noise3(x * .8, 2, z * .5)), z]; }, true);
  g.patch(300, 14, (u, v) => { const z = mix(zA - end, zB + end, u), x = mix(X0, X1, v); return [x, y - .006 * (1 + noise3(x * 1.7, 7, z * 1.7)), z]; });
  for (let i = 0; i < g.count; i++) if (g.nrm[i * 3 + 1] * (g.pos[i * 3 + 1] > y + .5 ? 1 : -1) > 0) { g.nrm[i * 3] *= -1; g.nrm[i * 3 + 1] *= -1; g.nrm[i * 3 + 2] *= -1; }
  // brow and sill where the seam opens into the two gates
  for (const s of [1, -1]) { const z = s > 0 ? zB + end : zA - end; g.set(rock); g.patch(24, 4, (u, v) => { const x = mix(X0, X1, u); return [x, mix(top - .002, top + .55, v), z - s * .10 * v * (1 + noise3(x * 2, v * 3, 4))]; }, s < 0); g.patch(24, 3, (u, v) => { const x = mix(X0, X1, u); return [x, mix(y - .6, y + .001, v), z - s * .05 * (1 - v) * (1 + noise3(x * 2, v * 3, 8))]; }, s < 0); }
  // stone packs close the waste off from the gates
  for (const s of [1, -1]) { const z = s > 0 ? zB + end : zA - end; g.patch(20, 12, (u, v) => { const x = mix(98.45, 99.46, u); return [x, mix(y - .03, top + .03, v), z - s * (.03 + .035 * noise3(x * 4.1, v * 5, s))]; }, s < 0); }
  // ---- goaf: broken roof stone lying behind the chocks
  g.set({ ...rock, sky: .6 }); g.patch(420, 12, (u, v) => { const z = mix(zA - .10, zB + .10, u), x = mix(99.55, 97.2, v), h = sstep(0, .75, v) * 1.42 + (.20 * noise3(z * 1.4, 3, v * 5) + .13 * noise3(z * 3.7, 8, v * 11)) * sstep(0, .2, v); return [x + .12 * noise3(z * 2, 1, v * 4), y - .02 + h, z]; }, true);
  const gm = addMesh(g, MAT.rock, S); gm.name = 'rock';
  const st = [], r = rng(88), bl = new Mesher(); bl.set({ ...rock, sky: .8 }); { const ico = new THREE.IcosahedronGeometry(1, 1), p = ico.attributes.position, q = ico.attributes.normal; for (let i = 0; i < p.count; i++) { const x = p.getX(i), yy = p.getY(i), z = p.getZ(i), k = 1 + .30 * noise3(x * 1.7 + 3, yy * 1.7, z * 1.7), c = (t) => clamp(t, -.72, .72); bl.vert(c(x * k), c(yy * k) * .62, c(z * k) * .9, q.getX(i), q.getY(i), q.getZ(i), 0, 0); } for (let i = 0; i < p.count; i += 3) { const a = [0, 1, 2].map(k => bl.pos.slice((i + k) * 3, (i + k) * 3 + 3)), n = V.norm(V.cross(V.sub(a[1], a[0]), V.sub(a[2], a[0]))); for (let k = 0; k < 3; k++) for (let e = 0; e < 3; e++) bl.nrm[(i + k) * 3 + e] = n[e]; bl.tri(i, i + 1, i + 2); } }
  for (let i = 0; i < 900; i++) { const z = r.range(zA, zB), t = r(), s = .07 + .26 * r() * r(); st.push(mat4(99.62 - t * 1.6, y + sstep(0, .75, t * .68) * 1.0 + s * .2, z, r() * TAU, s, s, s, r() * 2 - 1, r() * 2 - 1)); } addInstances(bl, MAT.rock, st, S, { chunk: 40, axis: 'z' });

  // ---- hydraulic chocks, one every 1.5 m
  const ch = []; for (let z = zB - 1.1; z > zA + .9; z -= FACE.pitch) ch.push(mat4(99.72 + .035 * sin(z * 3.3), y, z)); FACE.chocks = ch.length; addInstances(chockMesh(), MAT.solid, ch, S, { chunk: 24, axis: 'z' });

  // ---- armoured face conveyor: pans, spill plates, chains with flight bars, coal
  const ax = FACE.afcX, a = new Mesher(), grey = PAINT([.24, .25, .26], .55), L0 = zA - .8, L1 = zB + 1.05; a.set({ layer: 'rust', tint: [1.6, 1.6, 1.6], sky: 0, dirt: 0, lime: 0, glow: 0 }); a.box(ax - .36, y + .03, L0, ax + .36, y + .06, L1, 'zZ');
  a.set(grey); for (const s of [-1, 1]) { a.box(ax + s * .36 - .02, y, L0, ax + s * .36 + .02, y + .22, L1, 'zZ'); a.box(min(ax + s * .36, ax + s * .28), y + .205, L0, max(ax + s * .36, ax + s * .28), y + .22, L1, 'zZ'); } a.quad([ax + .38, y + .20, L1], [ax + .72, y + .015, L1], [ax + .72, y + .015, L0], [ax + .38, y + .20, L0]);
  a.set(PAINT([.60, .40, .06], .40)); a.box(ax - .44, y + .05, L0, ax - .41, y + .47, L1, 'zZ'); a.box(ax - .62, y + .30, L0, ax - .42, y + .325, L1, 'zZ'); a.box(ax - .64, y + .30, L0, ax - .615, y + .47, L1, 'zZ'); a.set(PAINT(TINT.black, .05)); for (let i = 0; i < 3; i++) a.cyl([ax - .48 - i * .05, y + .352, L0], [ax - .48 - i * .05, y + .352, L1], .024, .024, 7, 0);
  const jn = new Mesher(); jn.set(grey); jn.box(ax - .385, y + .02, -.02, ax - .355, y + .235, .02); jn.box(ax + .355, y + .02, -.02, ax + .385, y + .235, .02); jn.set(PAINT([.60, .40, .06], .40)); jn.box(ax - .455, y + .05, -.025, ax - .405, y + .48, .025); addInstances(jn, MAT.solid, Array.from({ length: floor((L1 - L0) / 1.5) }, (_, i) => mat4(0, 0, L1 - i * 1.5)), S, { chunk: 40, axis: 'z' });
  const f = new Mesher(); f.set({ layer: 'rust', tint: [1.3, 1.3, 1.35], sky: 0, dirt: 0, lime: 0, glow: 0 }); for (let z = L1 - .9; z > L0; z -= .9) { f.box(ax - .33, y + .06, z - .035, ax + .33, y + .125, z + .035); } for (const s of [-.07, .07]) for (let z = L1 - .9; z > L0 + .9; z -= .15) f.box(ax + s - .02, y + .066, z - .055, ax + s + .02, y + .096, z + .055); FACE.fl = addMesh(f, MAT.solid, S); FACE.fl.frustumCulled = false;
  const cf = new Mesher(); cf.set({ layer: 'lumps', tint: [1.15, 1.15, 1.15], sky: 0, dirt: 0, lime: 0, glow: 0 }); cf.patch(120, 6, (u, v) => { const z = mix(L1 - .2, L0 + .4, u), e = 1 - pow(abs(v * 2 - 1), 2.2); return [ax + mix(-.33, .33, v), y + .075 + .155 * e, z, v * .66, u * (L1 - L0)]; }); for (let i = 0; i < cf.count; i++) if (cf.nrm[i * 3 + 1] < 0) { for (let k = 0; k < 3; k++) cf.nrm[i * 3 + k] *= -1; } { const id = cf.idx; if (id.length) { const A = cf.pos.slice(id[0] * 3, id[0] * 3 + 3), B = cf.pos.slice(id[1] * 3, id[1] * 3 + 3), C = cf.pos.slice(id[2] * 3, id[2] * 3 + 3); if (V.cross(V.sub(B, A), V.sub(C, A))[1] < 0) for (let i = 0; i < id.length; i += 3) [id[i + 1], id[i + 2]] = [id[i + 2], id[i + 1]]; } }
  FACE.coal = addMesh(cf, MAT.pans, S);
  // drive units at both ends
  for (const [z, s] of [[L1 + .1, 1], [L0 - .1, -1]]) { a.set(PAINT(TINT.maroon, .35)); a.cbox(ax, y + .24, z, .92, .48, .7, .04); a.set(PAINT(TINT.blueGrey, .35)); a.cbox(ax - .95, y + .30, z + s * .05, .8, .40, .42, .05); a.set({ layer: 'rust', tint: [1.4, 1.4, 1.4], dirt: 0 }); a.cyl([ax - .4, y + .27, z + s * .22], [ax + .4, y + .27, z + s * .22], .17, .17, 18); }
  // spilled coal along the foot of the wall
  a.set({ layer: 'lumps', tint: [1, 1, 1], sky: 0, dirt: 0, lime: 0, glow: 0 }); { const m = a.count; a.patch(420, 4, (u, v) => { const z = mix(zA, zB, u), x = mix(103.72, 104.18, v); return [x, y + .012 + .13 * v * (1 + .8 * noise3(z * 1.3, 2, 5)) + .03 * noise3(z * 5, v * 3, 1), z, x, z]; }); for (let i = m; i < a.count; i++) if (a.nrm[i * 3 + 1] < 0) for (let k = 0; k < 3; k++) a.nrm[i * 3 + k] *= -1; }
  addMesh(a, MAT.two, S);

  // ---- lamps, distance boards every 20 yards, measuring staffs
  const m = new Mesher(); for (let z = zB - FACE.lamp0; z > zA + 2; z -= FACE.lampGap) { lampFitting(m, 'tube', 102.62, top - .185, z, { axis: 'z', len: .62, power: 1.25, radius: 9, glow: .30 }); }
  for (let d = 20; d < 200; d += 20) { const z = zB - d * YD; hangSign('face', `${d} yards`, [102.90, top - .245, z], 'z', .50, .145, { bg: '#f4f1e6', fg: '#14161a', back: `${200 - d} yards to main gate`.length > 30 ? '' : `${d} yards`, fill: .74 }); }
  for (const z of [zB - .22, zB - 1.1 - 1.5 * 60 - .75, zA + .22]) staff(z);
  function staff(z) { for (const s of [1, -1]) addSign(G.signFor('face'), '3ft6', .20, FACE_H, onPlane(G.signFor('face'), [102.47, y + FACE_H / 2, z + s * .011], [0, 0, s], .20, FACE_H, 0), { ppm: 640, clean: true, draw: (x, X, Y, w, h) => { x.fillStyle = '#f7f3e6'; x.fillRect(X, Y, w, h); x.textBaseline = 'middle'; for (let i = 0; i <= 42; i++) { const yy = Y + h - h * i / 42, ft = i % 12 === 0; x.fillStyle = floor(i / 6) % 2 ? '#b3201b' : '#14161a'; x.fillRect(X, yy - (ft ? 2.5 : 1.2), w * (ft ? .26 : i % 6 === 0 ? .22 : .14), ft ? 5 : 2.4); if (ft && i) { x.font = `700 ${w * .20}px Cabin,"Gill Sans","Trebuchet MS",sans-serif`; x.textAlign = 'left'; x.fillText(i / 12 + ' ft', X + w * .30, yy + h * .022); } } x.save(); x.translate(X + w * .80, Y + h * .5); x.rotate(-PI / 2); x.textAlign = 'center'; x.fillStyle = '#b3201b'; x.font = `800 ${w * .36}px Cabin,"Gill Sans","Trebuchet MS",sans-serif`; x.fillText('3 ft 6 in', 0, 0); x.restore(); } }); m.set({ layer: 'timber', tint: [1.2, 1.15, 1], sky: 0, dirt: .1, lime: 0, glow: 0 }); m.box(102.37, y, z - .010, 102.57, top, z + .010); }
  addMesh(m, MAT.two, S);

  // ---- coal cutter with a drum at each end, hauled along the conveyor
  const sh = new Mesher(), sy = y + .24; sh.set(PAINT([.62, .30, .04], .34)); sh.cbox(ax + .02, sy + .27, 0, .66, .34, 4.3, .03); sh.set(PAINT([.40, .20, .04], .4)); for (const z of [-1.5, -.4, .7, 1.6]) sh.cbox(ax - .33, sy + .27, z, .05, .26, .72, .015); sh.set(PAINT(TINT.black, .1)); sh.cbox(ax - .37, sy + .30, .15, .06, .16, .5, .01); sh.set({ glow: .6, tint: [.9, .15, .05], layer: 'stone' }); sh.box(ax - .41, sy + .34, .05, ax - .40, sy + .36, .09); sh.set({ glow: .5, tint: [.2, .9, .3] }); sh.box(ax - .41, sy + .34, .16, ax - .40, sy + .36, .20); sh.set({ glow: 0 });
  sh.set(PAINT(TINT.steelDark, .5)); for (const z of [-1.9, 1.9]) { sh.cbox(ax - .36, y + .16, z, .12, .30, .34, .02); sh.cbox(ax + .36, y + .16, z, .12, .30, .34, .02); } for (const s of [-1, 1]) { sh.set(PAINT([.62, .30, .04], .34)); sh.push().move(ax + .30, sy + .27, s * 2.1).rotX(s * -.05); sh.cbox(0, 0, s * .42, .26, .26, 1.05, .04); sh.pop(); sh.cyl([ax + .14, y + .52, s * 3.05], [FACE_X - .10, y + .52, s * 3.05], .20, .20, 24); sh.set(PAINT(TINT.steelDark, .5)); sh.cyl([FACE_X - .10, y + .52, s * 3.05], [FACE_X + .02, y + .52, s * 3.05], .15, .15, 20); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; sh.cyl([ax + .11, y + .52 + cos(a) * .14, s * 3.05 + sin(a) * .14], [ax + .15, y + .52 + cos(a) * .14, s * 3.05 + sin(a) * .14], .02, .02, 6); } sh.set({ glow: .75, tint: LAMP_WARM, layer: 'stone' }); sh.cyl([ax - .12, sy + .36, s * 2.14], [ax - .12, sy + .36, s * 2.18], .05, .05, 12); sh.set({ glow: 0 }); }
  FACE.shearer = addMesh(sh, MAT.solid, S);
  const dm = new Mesher(), R = .46; dm.set(PAINT([.15, .155, .16], .22)); dm.cyl([-.29, 0, 0], [.29, 0, 0], .24, .24, 20); dm.push().rotY(PI / 2); dm.disc(.29, R - .05, 28, 1); dm.disc(.285, R - .05, 28, -1); dm.lathe([[R - .05, .25], [R - .05, .29]], 28); dm.pop();
  for (let k = 0; k < 3; k++) { const n = 26; let p0 = null; for (let i = 0; i <= n; i++) { const t = i / n, an = k / 3 * TAU + t * 3.6, x = mix(-.27, .27, t), a0 = [x, cos(an) * .24, sin(an) * .24], a1 = [x, cos(an) * (R - .06), sin(an) * (R - .06)]; if (p0) { dm.quad(p0[0], a0, a1, p0[1]); dm.quad(a0, p0[0], p0[1], a1); } p0 = [a0, a1]; if (i % 3 === 1) { const b = [x, cos(an) * R * .87, sin(an) * R * .87], c = [x, cos(an + .13) * R, sin(an + .13) * R]; dm.cyl(b, c, .024, .006, 6); } } }
  for (let i = 0; i < 12; i++) { const an = i / 12 * TAU; dm.cyl([.27, cos(an) * R * .88, sin(an) * R * .88], [.30, cos(an + .12) * R, sin(an + .12) * R], .024, .006, 6); }
  FACE.drums = [-1, 1].map(() => addMesh(dm, MAT.two, S)); for (const o of [FACE.shearer, ...FACE.drums]) o.frustumCulled = false;
  // timber props at both ends of the face
  const pr = []; for (const [z0, s] of [[zB, -1], [zA, 1]]) for (const [x, d] of [[100.2, .35], [101.7, .35], [102.35, .45]]) pr.push(mat4(x, y, z0 + s * d, 0, 1, FACE_H, 1)); addInstances(propMesh(), MAT.solid, pr, S);
}
// run the face: conveyor, coal, cutter
function stepFace(dt, t) {
  const v = 1.05; FACE.fl.matrix.makeTranslation(0, 0, (t * v) % .9); FACE.fl.matrixWorldNeedsUpdate = true; MAT.pans.uniforms.uScroll.value.y = (t * v / LAYER.lumps[1]) % 1;
  MAT.flow.uniforms.uScroll.value.y = -(t * 1.7 / LAYER.lumps[1]) % 1; MAT.belt.uniforms.uScroll.value.y = -(t * 1.7 / LAYER.belt[1]) % 1;
  FACE.z += FACE.dir * FACE.v * dt; const lo = FACE_Z1 + 6.5, hi = FACE_Z0 - 7.5; if (FACE.z < lo) { FACE.z = lo; FACE.dir = 1; FACE.turn = 0; } if (FACE.z > hi) { FACE.z = hi; FACE.dir = -1; FACE.turn = 0; } FACE.turn = (FACE.turn ?? 40) + FACE.v * dt;
  const z = FACE.z, y = FACE.y; FACE.shearer.matrix.makeTranslation(0, 0, z); FACE.shearer.matrixWorldNeedsUpdate = true; const lead = z + FACE.dir * 3.05;
  FACE.drums.forEach((d, i) => { const s = i ? 1 : -1; d.matrix.makeRotationX(-s * t * 4.6).setPosition(FACE_X + .27, y + (s === FACE.dir ? .55 : .50), z + s * 3.05); d.matrixWorldNeedsUpdate = true; });
  U.uShearer.value.set(lead + FACE.dir * .30, FACE.dir, min(30, FACE.turn + 7), 0); U.uDyn.value[3].set(FACE.afcX - .45, y + .72, z, .9);
}
