// ===================================================================
// The underground is described once, as a union of air volumes. From
// it come the rock surfaces, the cuts in the brick linings, and the
// limits the visitor's camera has to respect.
//   d(x,y,z)  : signed distance to the clear space, negative = air
//   r(x,y,z)  : same for the bare rock behind the supports (if any)
// ===================================================================
const airs = [];
const boxOf = (o, m = 0) => [o.box[0] - m, o.box[1] - m, o.box[2] - m, o.box[3] + m, o.box[4] + m, o.box[5] + m];
function addAir(o) { airs.push(o); return o; }

// straight arched road from a to b ([x, z]) on floor y; w half width, h height of the straight wall, c crown height
function road(a, b, y, w, h, c, o = {}) {
  const L = hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, back = o.back ?? .20;
  const f = (g) => (x, yy, z) => {
    const px = x - a[0], pz = z - a[1], s = px * ux + pz * uz, u = abs(pz * ux - px * uz), v = yy - y, W = w + g, C = c + g; let d;
    if (v <= h) d = max(u - W, -v); else { const q = v - h, e = C - h, k0 = hypot(u / W, q / e), k1 = hypot(u / (W * W), q / (e * e)); d = k1 < 1e-6 ? -min(W, e) : k0 * (k0 - 1) / k1; }
    return max(d, -s, s - L);
  };
  const e = w + back + .1, ex = abs(uz) * e, ez = abs(ux) * e;
  return addAir({ d: f(0), r: o.lined ? null : f(back), box: [min(a[0], b[0]) - ex, y, min(a[1], b[1]) - ez, max(a[0], b[0]) + ex, y + c + back + .1, max(a[1], b[1]) + ez], lined: !!o.lined, amp: o.amp ?? .16, a, b, y, w, h, c, L, u: [ux, 0, uz], l: [-uz, 0, ux], name: o.name || '', ...o });
}
// box shaped chamber
function room(x0, y0, z0, x1, y1, z1, o = {}) {
  const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], h = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2];
  const f = (g) => (x, y, z) => { const a = abs(x - c[0]) - h[0] - g, b = abs(y - c[1]) - h[1] - (y > c[1] ? g : 0), e = abs(z - c[2]) - h[2] - g; const m = max(a, b, e); return m < 0 ? m : hypot(max(a, 0), max(b, 0), max(e, 0)); };
  return addAir({ d: f(0), r: o.lined ? null : f(o.back ?? .05), box: [x0, y0, z0, x1, y1, z1], lined: !!o.lined, amp: o.amp ?? .14, y: y0, name: o.name || '', ...o });
}
// distance to the nearest clear air (negative inside); only volumes close to the point are looked at
function airAt(x, y, z, skip) {
  let d = 99; for (const o of airs) { const b = o.box; if (o === skip || x < b[0] - 2 || x > b[3] + 2 || y < b[1] - 2 || y > b[4] + 2 || z < b[2] - 2 || z > b[5] + 2) continue; const q = o.d(x, y, z); if (q < d) d = q; } return d;
}
const hitBox = (a, b) => a[0] <= b[3] && a[3] >= b[0] && a[1] <= b[4] && a[4] >= b[1] && a[2] <= b[5] && a[5] >= b[2];

// ---- bare rock: surface nets over the union, brick lined parts left out
function buildRock(list, parent, { y, h = .25, ny = 20, lime = 0, tint = [1, 1, 1], dirt = 0, mat = null } = {}) {
  const N = 32, S = N * h, sx = N + 2, sy = ny + 2, sz = N + 2, F = new Float32Array(sx * sy * sz), vi = new Int32Array(sx * sy * sz), oy = y - 3.5 * h, at = (i, j, k) => (i + 1) + sx * ((j + 1) + sy * (k + 1));
  const keys = new Map(); for (const o of list) { if (o.lined) continue; const b = boxOf(o, .7); for (let i = floor(b[0] / S); i <= floor(b[3] / S); i++) for (let k = floor(b[2] / S); k <= floor(b[5] / S); k++) keys.set(i + ',' + k, [i, k]); }
  const clusters = new Map(); let total = 0;
  for (const [bi, bk] of keys.values()) {
    const ox = bi * S, oz = bk * S, bb = [ox - 1, oy - 1, oz - 1, ox + S + 1, oy + ny * h + 1, oz + S + 1], near = list.filter(o => hitBox(boxOf(o, .6), bb)); if (!near.some(o => !o.lined)) continue;
    const field = (x, yy, z) => { let d = 9, w = 0; for (const o of near) { const q = o.lined ? o.d(x, yy, z) : o.r(x, yy, z); if (q < d) { d = q; w = o.lined ? 0 : o.amp; } } if (w && d < .75 && d > -.75) { const v = yy - y, k = mix(.045, w, sstep(.02, .55, v)); d += k * (fbm3(x * .75, yy * 1.1, z * .75, 3) * 1.25 - .15); } return d; };
    let neg = 0, pos = 0; for (let k = -1; k <= N; k++) for (let j = -1; j <= ny; j++) for (let i = -1; i <= N; i++) { const v = field(ox + i * h, oy + j * h, oz + k * h); F[at(i, j, k)] = v; v < 0 ? neg++ : pos++; } if (!neg || !pos) continue;
    const ck = floor(bi / 4) + ',' + floor(bk / 4); if (!clusters.has(ck)) clusters.set(ck, { p: [], n: [], a: [], id: [] }); const C = clusters.get(ck); vi.fill(-1); const own = [];
    const base = C.p.length / 3; let cnt = 0;
    for (let k = -1; k < N; k++) for (let j = -1; j < ny; j++) for (let i = -1; i < N; i++) {
      const o = at(i, j, k), c = [F[o], F[o + 1], F[o + sx], F[o + sx + 1], F[o + sx * sy], F[o + sx * sy + 1], F[o + sx * sy + sx], F[o + sx * sy + sx + 1]]; let m = 0; for (let q = 0; q < 8; q++) if (c[q] < 0) m++; if (m === 0 || m === 8) continue;
      let X = 0, Y = 0, Z = 0, n = 0; const E = (a, b, dx, dy, dz, ax) => { if ((c[a] < 0) === (c[b] < 0)) return; const t = c[a] / (c[a] - c[b]); X += dx + (ax === 0 ? t : 0); Y += dy + (ax === 1 ? t : 0); Z += dz + (ax === 2 ? t : 0); n++; };
      E(0, 1, 0, 0, 0, 0); E(2, 3, 0, 1, 0, 0); E(4, 5, 0, 0, 1, 0); E(6, 7, 0, 1, 1, 0); E(0, 2, 0, 0, 0, 1); E(1, 3, 1, 0, 0, 1); E(4, 6, 0, 0, 1, 1); E(5, 7, 1, 0, 1, 1); E(0, 4, 0, 0, 0, 2); E(1, 5, 1, 0, 0, 2); E(2, 6, 0, 1, 0, 2); E(3, 7, 1, 1, 0, 2);
      const x = ox + (i + X / n) * h, yy = oy + (j + Y / n) * h, z = oz + (k + Z / n) * h, g = V.norm([-(c[1] + c[3] + c[5] + c[7] - c[0] - c[2] - c[4] - c[6]), -(c[2] + c[3] + c[6] + c[7] - c[0] - c[1] - c[4] - c[5]), -(c[4] + c[5] + c[6] + c[7] - c[0] - c[1] - c[2] - c[3])]);
      let dl = 9, dr = 9, open = 9; for (const q of near) { const e = q.lined ? q.d(x, yy, z) : q.r(x, yy, z); q.lined ? dl = min(dl, e) : dr = min(dr, e); open = min(open, (q.lined ? q.d : q.r)(x + g[0] * .55, yy + g[1] * .55, z + g[2] * .55)); }
      vi[o] = base + cnt++; own.push(dl < dr - .02); C.p.push(x, yy, z); C.n.push(g[0], g[1], g[2]); C.a.push(clamp(.28 + 1.5 * -open, .2, 1));
    }
    const Q = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0 || (own[a - base] && own[b - base] && own[c - base] && own[d - base])) return; f ? C.id.push(a, b, c, a, c, d) : C.id.push(a, c, b, a, d, c); };
    for (let k = 0; k < N; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < N; i++) {
      const o = at(i, j, k), f = F[o], sY = sx, sZ = sx * sy;
      if ((f < 0) !== (F[o + 1] < 0)) Q(vi[o - sY - sZ], vi[o - sZ], vi[o], vi[o - sY], f > 0);
      if ((f < 0) !== (F[o + sY] < 0)) Q(vi[o - 1 - sZ], vi[o - 1], vi[o], vi[o - sZ], f > 0);
      if ((f < 0) !== (F[o + sZ] < 0)) Q(vi[o - 1 - sY], vi[o - sY], vi[o], vi[o - 1], f > 0);
    }
  }
  for (const C of clusters.values()) {
    const n = C.p.length / 3; if (!C.id.length) continue; total += n; const G2 = new THREE.BufferGeometry(), nr = new Int8Array(n * 4), col = new Uint8Array(n * 4), aux = new Uint8Array(n * 4), T = tint.map(v => clamp(round(sqrt(v / 1.5) * 255), 0, 255));
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { nr[i * 4 + k] = round(C.n[i * 3 + k] * 127); col[i * 4 + k] = T[k]; } const lm = typeof lime === 'function' ? lime(C.p[i * 3], C.p[i * 3 + 1], C.p[i * 3 + 2]) : lime; aux[i * 4] = round(C.a[i] * 255); aux[i * 4 + 1] = round(dirt * 255); aux[i * 4 + 2] = round(clamp(lm, 0, 1) * 255); }
    G2.setAttribute('position', new THREE.BufferAttribute(new Float32Array(C.p), 3)); G2.setAttribute('normal', new THREE.BufferAttribute(nr, 4, true)); G2.setAttribute('aCol', new THREE.BufferAttribute(col, 4, true)); G2.setAttribute('aAux', new THREE.BufferAttribute(aux, 4, true)); G2.setIndex(n > 65535 ? new THREE.BufferAttribute(new Uint32Array(C.id), 1) : new THREE.BufferAttribute(new Uint16Array(C.id), 1)); G2.computeBoundingSphere(); G2.computeBoundingBox();
    const m = addMesh(G2, mat || MAT.rock, parent); m.name = 'rock';
  }
  return total;
}

// ---- profile of an arched road by arc length: [lateral, height, inward normal lateral, inward normal up, length]
function archProfile(w, h, c, n = 22) {
  const P = []; for (let i = 0; i <= 3; i++) P.push([-w, h * i / 3, 1, 0]); for (let i = 1; i < n; i++) { const t = PI - PI * i / n, e = c - h, nx = -cos(t) / w, ny = -sin(t) / e, l = hypot(nx, ny); P.push([cos(t) * w, h + sin(t) * e, nx / l, ny / l]); } for (let i = 3; i >= 0; i--) P.push([w, h * i / 3, -1, 0]);
  let L = 0; P.forEach((p, i) => { if (i) L += hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]); p[4] = L; }); return P;
}
// brick or concrete skin on a road, cut where other volumes open into it
function lineRoad(g, R, skin, floorSkin, { step = .5, s0 = 0, s1 = R.L, sides = 9 } = {}) {
  const P = archProfile(R.w, R.h, R.c), nx = max(2, round((s1 - s0) / step)), pt = (s, l, y) => [R.a[0] + R.u[0] * s + R.l[0] * l, R.y + y, R.a[1] + R.u[2] * s + R.l[2] * l], cut = (x, y, z) => airAt(x, y, z, R);
  g.set(skin); let m = g.mark(); g.patch(nx, P.length - 1, (u, v, i, j) => { const p = P[j], s = mix(s0, s1, u); return [...pt(s, p[0], p[1]), s, p[4]]; }); g.clip(m, cut);
  if (floorSkin) { g.set(floorSkin); m = g.mark(); g.patch(nx, sides, (u, v) => { const s = mix(s0, s1, u), l = mix(-R.w, R.w, v); return [...pt(s, l, 0), s, l]; }, true); g.clip(m, cut); }
}
// closing wall across the end of a road
function endWall(g, R, s, face, skin) { const P = archProfile(R.w, R.h, R.c); g.set(skin); const o = [R.a[0] + R.u[0] * s, R.y, R.a[1] + R.u[2] * s], n = V.mul(R.u, face), i0 = g.count; g.vert(o[0], o[1] + R.h, o[2], ...n, 0, R.h); for (const p of P) g.vert(o[0] + R.l[0] * p[0], o[1] + p[1], o[2] + R.l[2] * p[0], ...n, p[0] * -face, p[1]); for (let i = 1; i < P.length; i++) face > 0 ? g.tri(i0, i0 + i, i0 + i + 1) : g.tri(i0, i0 + i + 1, i0 + i); face > 0 ? g.tri(i0, i0 + P.length, i0 + 1) : g.tri(i0, i0 + 1, i0 + P.length); }
// ring wall in the plane x where a wide road (on the side the wall faces, dir = +1/-1) meets a narrower volume
function ringWall(g, x, dir, y, half, height, skin, small) { const m = g.mark(); g.set(skin); g.patch(ceil(half * 6), ceil(height * 5), (u, v) => { const z = mix(-half, half, u), h = mix(0, height, v); return [x, y + h, z, z, h]; }, dir > 0); g.clip(m, (px, yy, z) => (small.r || small.d)(px - dir * .5, max(yy, y + .15), z) + .03); }

// steel arch girder for a road section, centred on the road, in the plane across it (local x = lateral, z = along)
function archGirder(w, h, c, sec = .13, cutLeg = 0) { const g = new Mesher(); g.set({ layer: 'rust', tint: [.92, 1.02, 1.12], sky: 0, dirt: 0, lime: .32, glow: 0 }); const P = archProfile(w, h, c, 16), pts = [], nr = []; for (const p of P) { pts.push([p[0] - p[2] * sec / 2, p[1] - p[3] * sec / 2, 0]); nr.push([p[2], p[3], 0]); } pts[0][1] = -.05; pts.at(-1)[1] = -.05; g.sweepI(pts, nr, [0, 0, 1], sec, .10, .013); for (const s of [-1, 1]) { const q = P[round(P.length / 2) + s * 5]; for (const z of [-.055, .055]) g.push().move(q[0] - q[2] * .06, q[1] - q[3] * .06, z).rotZ(atan2(-q[2], q[3])) && g.box(-.22, -.045, -.008, .22, .045, .008) && g.pop(); } if (cutLeg) g.clip({ i: 0, v: 0 }, (x, y) => x * cutLeg > 0 && y < 1.72 ? -1 : 1); return g; }
// arches along a road every `step` metres, with lagging boards behind them and tie bars between
function supportRoad(R, parent, { s0 = .6, s1 = R.L - .3, step = 1.2, skip = null, boards = .46, chunk = 24, seed = 5 } = {}) {
  const arch = [], half = { '-1': [], '1': [] }, bd = [], ties = [], r = rng(seed), P = archProfile(R.w + .09, R.h, R.c + .09, 16), ry = atan2(R.l[2] * -1, R.l[0]), place = (s, l, y, rz = 0, sc = [1, 1, 1]) => new THREE.Matrix4().makeBasis(new THREE.Vector3(...R.l), new THREE.Vector3(0, 1, 0), new THREE.Vector3(...V.cross(R.l, [0, 1, 0]))).setPosition(R.a[0] + R.u[0] * s + R.l[0] * l, R.y + y, R.a[1] + R.u[2] * s + R.l[2] * l).multiply(mat4(0, 0, 0, 0, sc[0], sc[1], sc[2], 0, rz));
  const free = (s, l, y) => { const x = R.a[0] + R.u[0] * s + R.l[0] * l, z = R.a[1] + R.u[2] * s + R.l[2] * l; return airAt(x, R.y + y, z, R) > .12 && !(skip && skip(s, l)); };
  for (let s = s0; s <= s1; s += step) {
    const fl = free(s, -R.w - .1, 1), fr = free(s, R.w + .1, 1), ft = free(s, 0, R.c + .1), both = fl && fr && ft; if (both) arch.push(place(s, 0, 0)); else if (ft && (fl || fr)) half[fl ? 1 : -1].push(place(s, 0, 0));
    if (s + step > s1) break; const sm = s + step / 2;
    for (let k = 1; k < P.length - 1; k++) { const p = P[k], q = P[k + 1]; const l = (p[0] + q[0]) / 2, y = (p[1] + q[1]) / 2, a = atan2(q[1] - p[1], q[0] - p[0]); if (r() < boards * (y > R.h * .7 ? 1 : .55) && free(sm, l + sign(l) * .05, y)) bd.push(place(sm, l, y, a, [hypot(q[0] - p[0], q[1] - p[1]) * r.range(.62, .95), 1, step * r.range(.94, 1.06)])); }
    if (both && free(s + step, 0, R.c + .1)) for (const k of [3, 8, 13]) { const p = P[min(k, P.length - 1)]; ties.push(place(sm, p[0] + p[2] * .07, p[1] + p[3] * .07, 0, [1, 1, step])); }
  }
  addInstances(archGirder(R.w - .03, R.h, R.c - .03), MAT.solid, arch, parent, { chunk, axis: abs(R.u[0]) > .5 ? 'x' : 'z' });
  for (const e of [-1, 1]) if (half[e].length) addInstances(archGirder(R.w - .03, R.h, R.c - .03, .13, e), MAT.solid, half[e], parent, { chunk, axis: abs(R.u[0]) > .5 ? 'x' : 'z' });
  const b = new Mesher(); b.set({ layer: 'timber', tint: [.58, .55, .52], sky: 0, dirt: .42, lime: .20, glow: 0 }); b.push().rotY(PI / 2); b.box(-.5, .02, -.5, .5, .05, .5); b.pop(); addInstances(b, MAT.solid, bd, parent, { chunk, axis: abs(R.u[0]) > .5 ? 'x' : 'z' });
  const t = new Mesher(); t.set({ layer: 'rust', tint: [1, 1, 1], sky: 0, dirt: 0, lime: .2, glow: 0 }); t.cyl([0, 0, -.5], [0, 0, .5], .014, .014, 6, 0); addInstances(t, MAT.solid, ties, parent, { chunk, axis: abs(R.u[0]) > .5 ? 'x' : 'z' });
}

// light railway: two rails on sleepers along a polyline of [x, z]
function track(g, sl, pts, y, gauge = .61) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, 0, (b[1] - a[1]) / L], l = [-u[2], 0, u[0]];
    g.set({ layer: 'rust', tint: [1.05, 1.05, 1.1], sky: 0, dirt: 0, lime: 0, glow: 0 }); for (const s of [-1, 1]) { const o = V.mul(l, s * gauge / 2), A = [a[0] + o[0], y, a[1] + o[2]], B = [b[0] + o[0], y, b[1] + o[2]]; g.extrude([[-.032, .035], [.032, .035], [.032, .043], [.007, .049], [.007, .078], [.016, .082], [.016, .098], [-.016, .098], [-.016, .082], [-.007, .078], [-.007, .049], [-.032, .043]], A, B, [0, 1, 0], false); g.set({ layer: 'paint', tint: [.42, .41, .40] }); g.extrude([[.0135, .0985], [-.0135, .0985], [-.0135, .0975], [.0135, .0975]].reverse().reverse(), A, B, [0, 1, 0], false); g.set({ layer: 'rust', tint: [1.05, 1.05, 1.1] }); }
    const n = floor(L / .72); for (let k = 0; k < n; k++) { const t = (k + .5) / n; sl.push(mat4(mix(a[0], b[0], t), y, mix(a[1], b[1], t), atan2(-u[2], u[0]) + .03 * sin(k * 5.1), 1)); }
  }
}
function sleeperGeo() { const g = new Mesher(); g.set({ layer: 'timber', tint: [.55, .5, .46], sky: 0, dirt: .55, lime: 0, glow: 0 }); g.push().rotY(PI / 2); g.box(-.52, -.06, -.075, .52, .036, .075); g.pop(); return g; }
