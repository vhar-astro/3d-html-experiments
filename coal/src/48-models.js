// ===================================================================
// Mine equipment used on several levels
// ===================================================================
const PAINT = (tint, dirt = .4, lime = 0) => ({ layer: 'paint', tint, sky: 0, dirt, lime, glow: 0 });
const STEELY = { layer: 'rust', tint: [1.1, 1.1, 1.12], sky: 0, dirt: 0, lime: 0, glow: 0 };

// steel mine car on 2 ft gauge, 1.9 m long, standing along x, rail head at y = .098
function tubMesh(tint = [.20, .22, .24], load = true, seed = 3) {   // coal-black and rusty
  const g = new Mesher(), y0 = .098, P = [[-.27, .36], [.27, .36], [.44, .62], [.45, 1.12], [-.45, 1.12], [-.44, .62]], X = .92; g.set(PAINT(tint, .46));
  const side = (Q, x0, x1, inv) => { for (let i = 0; i < 6; i++) { if (i === 3) continue; const a = Q[i], b = Q[(i + 1) % 6]; inv ? g.quad([x1, b[1], b[0]], [x1, a[1], a[0]], [x0, a[1], a[0]], [x0, b[1], b[0]]) : g.quad([x0, b[1], b[0]], [x0, a[1], a[0]], [x1, a[1], a[0]], [x1, b[1], b[0]]); } };
  side(P, -X, X, false); const I2 = P.map(([a, b], i) => [a * .95, i < 2 ? b + .02 : b]); side(I2, -X + .02, X - .02, true);
  for (const s of [-1, 1]) for (const [Q, x, d] of [[P, s * X, s], [I2, s * (X - .02), -s]]) { const i0 = g.count; for (const p of Q) g.vert(x, p[1], p[0], d, 0, 0, p[0], p[1]); for (let i = 1; i < 5; i++) d > 0 ? g.tri(i0, i0 + i + 1, i0 + i) : g.tri(i0, i0 + i, i0 + i + 1); }
  for (const s of [-1, 1]) { g.bar([-X, 1.12, s * .45], [X, 1.12, s * .45], .045, .045); g.bar([s * X, 1.12, -.45], [s * X, 1.12, .45], .045, .045); g.bar([s * X, .5, -.36], [s * X, 1.1, -.45], .04, .05); g.bar([s * X, .5, .36], [s * X, 1.1, .45], .04, .05); }
  for (const x of [-.45, 0, .45]) for (const s of [-1, 1]) g.bar([x, .63, s * .455], [x, 1.1, s * .462], .05, .025, [1, 0, 0]);
  g.set(STEELY); for (const s of [-1, 1]) { g.bar([-X - .08, .30, s * .19], [X + .08, .30, s * .19], .07, .12); for (const x of [-.43, .43]) { g.cyl([x, y0 + .15, s * .255], [x, y0 + .15, s * .335], .15, .15, 18); g.cyl([x, y0 + .15, s * .25], [x, y0 + .15, s * .27], .175, .175, 18); g.set({ ...STEELY, tint: [.6, .6, .6] }); g.cyl([x, y0 + .15, s * .33], [x, y0 + .15, s * .37], .05, .04, 10); g.set(STEELY); } g.cbox(s * (X + .10), .31, 0, .08, .16, .34, .02); g.tube([[s * (X + .13), .30, .03], [s * (X + .22), .27, .03], [s * (X + .22), .27, -.03], [s * (X + .13), .30, -.03]], .013, 6); }
  for (const x of [-.43, .43]) g.cyl([x, y0 + .15, -.33], [x, y0 + .15, .33], .03, .03, 10);
  if (load) heap(g, -X + .03, X - .03, -.42, .42, 1.02, .20, seed);
  return g;
}
// heap of coal: level y at the rim, rising by `rise` in the middle
function heap(g, x0, x1, z0, z1, y, rise, seed = 1, set = { layer: 'lumps', tint: [1, 1, 1], sky: 0, dirt: 0, lime: 0, glow: 0 }, nx = 18, nz = 10) { g.set(set); g.patch(nx, nz, (u, v) => { const x = mix(x0, x1, u), z = mix(z0, z1, v), e = 1 - pow(abs(u * 2 - 1), 3) * .8, f = 1 - pow(abs(v * 2 - 1), 2.4); return [x, y + rise * e * f + .045 * noise3(x * 5 + seed * 3.1, 2, z * 5) * min(1, e * f * 3), z, x, z]; }, true); }
// wooden tub of the old workings
function woodTubMesh(load = true) {
  const g = new Mesher(), T = { layer: 'timber', tint: [.72, .62, .55], sky: 0, dirt: .5, lime: 0, glow: 0 }, X = .62; g.set(T);
  for (let i = 0; i < 4; i++) { const y = .30 + i * .145; for (const s of [-1, 1]) { g.box(-X, y, s > 0 ? .37 : -.41, X, y + .138, s > 0 ? .41 : -.37); g.box(s > 0 ? X - .04 : -X, y, -.37, s > 0 ? X : -X + .04, y + .138, .37); } } g.box(-X, .26, -.37, X, .30, .37); g.set(STEELY); for (const x of [-.4, .4]) for (const s of [-1, 1]) g.box(x - .025, .26, s * .418 - .008, x + .025, .88, s * .418 + .008); for (const s of [-1, 1]) for (const e of [-1, 1]) g.angle([s * (X + .005), .27, e * .415], [s * (X + .005), .88, e * .415], .05, .008);
  for (const x of [-.32, .32]) { g.cyl([x, .21, -.32], [x, .21, .32], .022, .022, 8); for (const s of [-1, 1]) { g.cyl([x, .21, s * .28], [x, .21, s * .335], .112, .112, 14); g.cyl([x, .21, s * .275], [x, .21, s * .285], .135, .135, 14); } } if (load) heap(g, -X + .05, X - .05, -.36, .36, .82, .20, 7); return g;
}
// round timber prop with a lid, unit height scaled by the instance
function propMesh() { const g = new Mesher(); g.set({ layer: 'timber', tint: [.95, .88, .78], sky: 0, dirt: .34, lime: 0, glow: 0 }); const n = 10, s = g.count; for (let i = 0; i <= n; i++) { const t = i / n * TAU, c = cos(t), q = sin(t), r = .085 + .006 * sin(t * 3); g.vert(c * r, 0, q * r, c, 0, q, 0, t * .5); g.vert(c * r * .92, .965, q * r * .92, c, 0, q, 2, t * .5); } for (let i = 0; i < n; i++) { const k = s + i * 2; g.idx.push(k, k + 1, k + 3, k, k + 3, k + 2); } g.box(-.20, .965, -.075, .20, 1.0, .075); return g; }

// belt conveyor from a to b (points [x, y, z], belt surface height), carrying coal towards b
const flows = [];     // {mat, v, axis}: materials whose texture runs with the belt
function beltRun(o, pts, parent, { w = .40, load = true, stand = 3, y0 = null, coalAt = 0 } = {}) {
  const belt = new Mesher(), coal = new Mesher(), st = new Mesher(), idl = [], L = [0]; for (let i = 1; i < pts.length; i++) L[i] = L[i - 1] + V.len(V.sub(pts[i], pts[i - 1])); const T = L.at(-1);
  const at = (s) => { let i = 1; while (i < pts.length - 1 && s > L[i]) i++; const t = (s - L[i - 1]) / (L[i] - L[i - 1]), d = V.norm(V.sub(pts[i], pts[i - 1])); return { p: V.mix(pts[i - 1], pts[i], t), d }; }, lat = (d) => V.norm(V.cross(d, [0, 1, 0])), n = max(2, ceil(T / 2.5));
  belt.set({ layer: 'belt', tint: [1, 1, 1], sky: 0, dirt: .15, lime: 0, glow: 0 }); coal.set({ layer: 'lumps', tint: [1.1, 1.1, 1.1], sky: 0, dirt: 0, lime: 0, glow: 0 });
  const strip = (g, prof, h, s0 = 0, s1 = T, flip = false) => g.patch(n, prof.length - 1, (u, v, i, j) => { const s = mix(s0, s1, u), { p, d } = at(s), l = lat(d); return [p[0] + l[0] * prof[j][0], p[1] + prof[j][1] + h, p[2] + l[2] * prof[j][0], prof[j][0], s]; }, flip);
  strip(belt, [[-w, .13], [-w * .72, .085], [-w * .42, 0], [w * .42, 0], [w * .72, .085], [w, .13]], 0); strip(belt, [[-w, 0], [w, 0]], -.40);
  if (load) strip(coal, [[-w * .80, .085], [-w * .48, .155], [-w * .15, .20], [w * .2, .195], [w * .5, .15], [w * .80, .085]], 0, coalAt, T, true);
  for (let s = stand / 2; s < T; s += stand / 2) { const { p, d } = at(s); idl.push([p, d]); }
  // stringers and stands
  st.set(PAINT([.22, .25, .27], .55)); for (let i = 1; i < pts.length; i++) { const d = V.norm(V.sub(pts[i], pts[i - 1])), l = lat(d); for (const e of [-1, 1]) st.cyl(V.add(pts[i - 1], [l[0] * e * (w + .10), -.06, l[2] * e * (w + .10)]), V.add(pts[i], [l[0] * e * (w + .10), -.06, l[2] * e * (w + .10)]), .030, .030, 8, 0); }
  idl.forEach(([p, d], i) => { const l = lat(d); if (i % 2 === 0 && y0 !== null) for (const e of [-1, 1]) { st.set(PAINT([.22, .25, .27], .55)); st.bar([p[0] + l[0] * e * (w + .1), y0, p[2] + l[2] * e * (w + .1)], [p[0] + l[0] * e * (w + .1), p[1] - .05, p[2] + l[2] * e * (w + .1)], .045, .05); st.bar([p[0] + l[0] * -(w + .1), p[1] - .48, p[2] + l[2] * -(w + .1)], [p[0] + l[0] * (w + .1), p[1] - .48, p[2] + l[2] * (w + .1)], .05, .04); }
    st.set({ ...STEELY, tint: [.9, .9, .9] }); const q = (a, b, c, e) => st.cyl([p[0] + l[0] * a, p[1] + b - .055, p[2] + l[2] * a], [p[0] + l[0] * c, p[1] + e - .055, p[2] + l[2] * c], .045, .045, 8); q(-w * .42, 0, w * .42, 0); q(w * .45, .005, w * .98, .125); q(-w * .98, .125, -w * .45, .005); if (i % 2 === 0) q(-w, -.40, w, -.40); });
  addMesh(belt, o.belt, parent); if (load) addMesh(coal, o.coal, parent); addMesh(st, MAT.solid, parent); return { at, T };
}

// metal cabinet of the electrical train
function cabinet(g, x, y, z, L, H, W, tint, o = {}) { g.set(PAINT(tint, o.dirt ?? .42)); g.cbox(x, y + H / 2 + .28, z, L, H, W, .035); g.set(PAINT([tint[0] * .7, tint[1] * .7, tint[2] * .7], .5)); const n = max(1, round(L / .55)); for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const cx = x - L / 2 + (i + .5) * L / n; g.cbox(cx, y + H / 2 + .28, z + s * (W / 2 + .012), L / n - .10, H * .74, .03, .01); g.cyl([cx, y + H * .5 + .28, z + s * (W / 2 + .02)], [cx, y + H * .5 + .28, z + s * (W / 2 + .06)], .05, .05, 12); } g.set(STEELY); for (const s of [-1, 1]) { g.bar([x - L / 2, y + .22, z + s * .22], [x + L / 2, y + .22, z + s * .22], .07, .10); for (const e of [-1, 1]) g.cyl([x + e * L * .32, y + .235, z + s * .25], [x + e * L * .32, y + .235, z + s * .335], .135, .135, 16); } }
// tilted end sign for tunnels: two boards back to back across the road
function hangSign(zone, text, p, axis, w, h, o = {}) { const n = axis === 'x' ? [1, 0, 0] : [0, 0, 1], q = V.mul(n, .012); putSign(zone, o.back || text, V.sub(p, q), V.mul(n, -1), w, h, o); putSign(zone, text, V.add(p, q), n, w, h, o); }

// centrifugal pump with motor, along x
function pumpMesh(g, x, y, z, s = 1) {
  g.push().move(x, y, z).scale(s); g.set(PAINT([.42, .42, .40], .3)); g.cbox(0, .10, 0, 2.5, .20, .95, .02); g.set(PAINT(TINT.green, .28)); g.push().move(-.55, .66, 0).rotY(PI / 2); g.lathe([[0, -.24], [.40, -.24], [.50, -.16], [.50, .16], [.40, .24], [.16, .26], [.16, .42], [0, .42]], 28); g.pop(); g.cyl([-.55, .66, 0], [-.55, 1.45, 0], .15, .13, 16); g.set(PAINT(TINT.maroon, .25)); g.cyl([-.55, 1.42, 0], [-.55, 1.50, 0], .22, .22, 16); g.cyl([-1.25, .66, 0], [-.75, .66, 0], .17, .17, 16); g.set(STEELY); g.cyl([-.2, .66, 0], [.35, .66, 0], .045, .045, 12); g.set(PAINT([.75, .55, .08], .2)); g.lathe([[0, 0]], 3); g.cyl([.0, .66, 0], [.22, .66, 0], .19, .19, 20);
  g.set(PAINT(TINT.blueGrey, .25)); g.push().move(.78, .66, 0).rotY(PI / 2); g.lathe([[0, -.42], [.30, -.42], [.38, -.34], [.38, .34], [.30, .42], [0, .42]], 28); for (let i = 0; i < 18; i++) { g.push().rotZ(i / 18 * TAU); g.box(.375, -.008, -.33, .415, .008, .33); g.pop(); } g.pop(); g.cbox(.78, 1.10, 0, .30, .16, .22, .02); g.cbox(.78, .28, 0, .7, .2, .5, .02); g.pop(); g.set({ glow: 0 });
}
