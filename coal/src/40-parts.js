// ===================================================================
// Shared building parts, collision solids, scene registration
// ===================================================================
const solids = [];                       // oriented boxes the visitor cannot pass: {c,h,ax?}
function solidBox(x0, y0, z0, x1, y1, z1) { solids.push({ c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], h: [abs(x1 - x0) / 2, abs(y1 - y0) / 2, abs(z1 - z0) / 2] }); }
function solidOBB(c, h, x, y, z) { solids.push({ c, h, ax: [x, y, z] }); }
const solidTubs = (x0, x1, y, z) => solidBox(x0 - .95, y, z - .47, x1 + .95, y + 1.14, z + .47);          // a row of steel tubs, first to last

const TINT = {
  steel: [0.262, 0.335, 0.415], steelDark: [0.120, 0.150, 0.185], beam: [0.30, 0.345, 0.385], khaki: [0.33, 0.30, 0.20], black: [0.045, 0.046, 0.05],
  brickHeap: [1.00, 0.99, 1.04], brickEng: [1.18, 1.44, 1.50], brickPlinth: [0.60, 0.92, 1.20], brickNew: [1.35, 1.12, 0.92], sand: [1.10, 0.80, 0.50], stone: [1.0, 1.0, 1.0],
  cream: [1.10, 1.02, 0.80], green: [0.16, 0.30, 0.22], maroon: [0.30, 0.08, 0.07], white: [1.25, 1.22, 1.12], red: [0.62, 0.05, 0.035], yellow: [0.95, 0.62, 0.07], blueGrey: [0.30, 0.37, 0.44],
  rust: [1, 1, 1], wood: [1, 1, 1], woodDark: [0.55, 0.5, 0.45], brass: [0.75, 0.52, 0.2], galv: [0.55, 0.57, 0.58],
};

const world = { surface: new THREE.Group(), shaft: new THREE.Group(), L1: new THREE.Group(), L2: new THREE.Group(), L3: new THREE.Group(), face: new THREE.Group() };
for (const [k, g] of Object.entries(world)) { g.name = k; scene.add(g); }

function addMesh(g, mat, parent, shadow = false) { const m = new THREE.Mesh(g instanceof Mesher ? g.build() : g, mat); m.matrixAutoUpdate = false; m.updateMatrix(); if (shadow) m.layers.enable(1); parent.add(m); return m; }
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const mat4 = (x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) => new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz));
// instanced copies, split into spatial chunks so off-screen ones are skipped
function addInstances(geo, mat, list, parent, { chunk = 0, axis = 'x', shadow = false } = {}) {
  if (geo instanceof Mesher) geo = geo.build(); const sets = new Map();
  for (const m of list) { const e = m.elements, k = chunk ? floor((axis === 'x' ? e[12] : axis === 'z' ? e[14] : e[13]) / chunk) : 0; if (!sets.has(k)) sets.set(k, []); sets.get(k).push(m); }
  const out = []; for (const s of sets.values()) { const im = new THREE.InstancedMesh(geo, mat, s.length); s.forEach((m, i) => im.setMatrixAt(i, m)); im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.matrixAutoUpdate = false; if (shadow) im.layers.enable(1); parent.add(im); out.push(im); }
  return out;
}

// wall in plane axis=const between wOut (outer face) and wIn (inner face), with rectangular openings [u0,u1,y0,y1]
function wall(g, axis, u0, u1, y0, y1, wOut, wIn, openings = [], outer = {}, inner = null, o = {}) {
  const ax = axis === 'x' ? 0 : 2, s = sign(wOut - wIn), uniq = (a) => [...new Set(a.map(v => +v.toFixed(4)))].sort((a, b) => a - b);
  const ops = openings.map(q => [max(q[0], u0), min(q[1], u1), max(q[2], y0), min(q[3], y1)]).filter(q => q[1] > q[0] && q[3] > q[2]);
  const us = uniq([u0, u1, ...ops.flatMap(q => [q[0], q[1]])]), ys = uniq([y0, y1, ...ops.flatMap(q => [q[2], q[3]]), ...(o.rows || []).filter(v => v > y0 && v < y1)]);
  const open = (i, j) => { const u = (us[i] + us[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2; return ops.some(q => u > q[0] && u < q[1] && y > q[2] && y < q[3]); };
  for (let j = 0; j < ys.length - 1; j++) {
    let run = null;
    for (let i = 0; i <= us.length - 1; i++) {
      const solid = i < us.length - 1 && !open(i, j);
      if (solid) { g.set(outer); g.face(ax, s, wOut, us[i], us[i + 1], ys[j], ys[j + 1]); if (inner) { g.set(inner); g.face(ax, -s, wIn, us[i], us[i + 1], ys[j], ys[j + 1]); } if (run === null) run = us[i]; }
      else if (run !== null) { const a = min(wOut, wIn), b = max(wOut, wIn); if (!o.noSolid) ax === 2 ? solidBox(run, ys[j], a, us[i], ys[j + 1], b) : solidBox(a, ys[j], run, b, ys[j + 1], us[i]); run = null; }
    }
  }
  const a = min(wOut, wIn), b = max(wOut, wIn); g.set({ ...outer, sky: (outer.sky ?? 1) * 0.6 });
  for (const q of ops) {   // reveals
    if (ax === 2) { g.face(0, 1, q[0], a, b, q[2], q[3]); g.face(0, -1, q[1], a, b, q[2], q[3]); g.face(1, 1, q[2], q[0], q[1], a, b); g.face(1, -1, q[3], q[0], q[1], a, b); }
    else { g.face(2, 1, q[0], a, b, q[2], q[3]); g.face(2, -1, q[1], a, b, q[2], q[3]); g.face(1, 1, q[2], a, b, q[0], q[1]); g.face(1, -1, q[3], a, b, q[0], q[1]); }
  }
  if (o.top) { g.set({ layer: 'stone', tint: [.62, .50, .40], dirt: .45, lime: 0 }); ax === 2 ? g.face(1, 1, y1, u0, u1, a, b) : g.face(1, 1, y1, a, b, u0, u1); }
  if (o.ends) { g.set(outer); for (const [u, sg] of [[u0, -1], [u1, 1]]) ax === 2 ? g.face(0, sg, u, a, b, y0, y1) : g.face(2, sg, u, a, b, y0, y1); }
}

// steel framed window in the plane z = w (axis 'z') or x = w (axis 'x'): nx by ny panes
function sash(g, gl, axis, u0, u1, y0, y1, w, nx, ny, o = {}) {
  const t = o.t || 0.035, d = 0.05, B = (a, b, c, e) => axis === 'z' ? g.box(a, c, w - d / 2, b, e, w + d / 2) : g.box(w - d / 2, c, a, w + d / 2, e, b);
  g.set({ layer: 'paint', tint: o.tint || TINT.steelDark, sky: .8, dirt: .35, lime: 0, glow: 0 });
  for (let i = 0; i <= nx; i++) { const u = mix(u0, u1, i / nx), k = i === 0 || i === nx ? t : t * .6; B(clamp(u - k, u0, u1), clamp(u + k, u0, u1), y0, y1); }
  for (let j = 0; j <= ny; j++) { const y = mix(y0, y1, j / ny), k = j === 0 || j === ny ? t : t * .6; B(u0, u1, clamp(y - k, y0, y1), clamp(y + k, y0, y1)); }
  gl.set({ layer: 'stone', tint: o.glass || [0.115, 0.125, 0.130], sky: 1, dirt: o.haze ?? .62, lime: (o.out ?? 1) > 0 ? 0 : 1, glow: 0 });
  const f = [[u0, y0], [u1, y0], [u1, y1], [u0, y1]].map(([u, y]) => axis === 'z' ? [u, y, w] : [w, y, -u + (u0 + u1)]); gl.quad(...f);
  if (!o.noSolid) axis === 'z' ? solidBox(u0, y0, w - .05, u1, y1, w + .05) : solidBox(w - .05, y0, u0, w + .05, y1, u1);
}
// opening filled with translucent glass blocks set in mortar, as in the heapstead
function glassBlocks(g, u0, u1, y0, y1, w, back) {
  const nx = max(2, round((u1 - u0) / .2)), ny = max(3, round((y1 - y0) / .15)), sx = (u1 - u0) / nx, sy = (y1 - y0) / ny, r = rng(round(u0 * 100) + 5);
  g.set({ layer: 'stone', tint: [.80, .76, .70], sky: .8, dirt: .28, lime: .1, glow: 0 }); g.face(2, 1, w, u0, u1, y0, y1); g.set({ sky: .2 }); g.face(2, -1, back, u0, u1, y0, y1);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const m = .012, k = .055 + .065 * r(), X = u0 + i * sx, Y = y0 + j * sy; g.set({ layer: 'paint', tint: [k, k * 1.03, k * 1.05], sky: 1, dirt: .12, lime: 0, glow: 0 }); g.box(X + m, Y + m, w - .01, X + sx - m, Y + sy - m, w + .012, 'z');
    const q = .16 + .07 * r(); g.set({ layer: 'stone', tint: [.8, .95, 1.05], sky: 0, dirt: .1, glow: q }); g.box(X + m, Y + m, back - .012, X + sx - m, Y + sy - m, back + .01, 'Z');
  }
  solidBox(u0, y0, min(w, back), u1, y1, max(w, back));
}

// hand railing along points: posts, knee rails, top rail
function railing(g, pts, { h = 1.07, step = 1.5, rails = [.5, 1], r = .019, tint = TINT.steel, posts = true } = {}) {
  g.set({ layer: 'paint', tint, sky: 1, dirt: .35, lime: 0, glow: 0 });
  for (const k of rails) g.tube(pts.map(p => [p[0], p[1] + h * k, p[2]]), r, 6);
  if (posts) for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], L = V.len(V.sub(b, a)), n = max(1, round(L / step)); for (let k = i ? 1 : 0; k <= n; k++) { const p = V.mix(a, b, k / n); g.bar(p, [p[0], p[1] + h, p[2]], .035, .035, [0, 0, 1]); } }
}
// flight of steel stairs a (top) -> b (bottom), side = unit vector across, w = width
function stair(g, a, b, side, w, { rise = .19, tint = TINT.steelDark, rails = true } = {}) {
  const n = max(2, round(abs(a[1] - b[1]) / rise)), d = V.sub(b, a), run = V.norm([d[0], 0, d[2]]);
  g.set({ layer: 'paint', tint, sky: .9, dirt: .35, lime: 0, glow: 0 });
  for (let i = 1; i < n; i++) { const p = V.mix(a, b, i / n); g.push().basis(p, run, [0, 1, 0], side); g.box(-.13, -.02, -w / 2, .13, .012, w / 2); g.pop(); }
  for (const s of [-1, 1]) { const o = V.mul(side, s * w / 2); g.bar(V.add(a, o), V.add(b, o), .05, .22); }
  if (rails) for (const s of [-1, 1]) { const o = V.mul(side, s * w / 2); railing(g, [V.add(a, o), V.add(b, o)], { step: 1.9 }); }
}
// lamp fittings: 'bulkhead' (caged well glass, light below), 'tube' fluorescent, 'pendant' shade, 'oil' safety lamp
function lampFitting(g, kind, x, y, z, o = {}) {
  const col = o.color || (kind === 'tube' ? LAMP_COOL : kind === 'oil' ? LAMP_FLAME : LAMP_WARM), pw = o.power ?? (kind === 'oil' ? 1.1 : kind === 'tube' ? 3.4 : 3.0), rad = o.radius ?? (kind === 'oil' ? 7 : 11);
  if (kind === 'bulkhead') {
    g.set({ layer: 'paint', tint: TINT.steelDark, sky: .3, dirt: .3, lime: 0, glow: 0 }); g.push().move(x, y, z).rotX(PI / 2); g.lathe([[0, -.10], [.085, -.10], [.10, -.05], [.10, 0], [.075, 0]], 12);
    g.set({ glow: .82, tint: col.map(v => v * 1.0), layer: 'stone' }); g.lathe([[.072, 0], [.070, .07], [.045, .12], [0, .135]], 12, false); g.set({ glow: 0, tint: TINT.steelDark, layer: 'paint' });
    for (let i = 0; i < 4; i++) { const t = i * PI / 2 + .4; g.tube([[cos(t) * .088, sin(t) * .088, 0], [cos(t) * .086, sin(t) * .086, .09], [cos(t) * .04, sin(t) * .04, .15], [0, 0, .155]], .005, 5); } g.pop();
    addLamp(x, y - .10, z, col, pw, rad, o.glow ?? .55);
  } else if (kind === 'tube') {
    const L = o.len || 1.25, ax = o.axis === 'z'; g.push().move(x, y, z); if (ax) g.rotY(PI / 2); g.set({ layer: 'paint', tint: [.8, .8, .76], sky: .3, dirt: .3, lime: 0, glow: 0 }); g.box(-L / 2, 0, -.06, L / 2, .06, .06); g.set({ glow: .80, tint: col, layer: 'stone' }); g.cyl([-L / 2 + .04, -.03, 0], [L / 2 - .04, -.03, 0], .019, .019, 8); g.pop(); g.set({ glow: 0 });
    addLamp(x, y - .10, z, col, pw, rad, o.glow ?? .6);
  } else if (kind === 'pendant') {
    const d = o.drop ?? .8; g.set({ layer: 'paint', tint: TINT.black, sky: .2, dirt: .2, lime: 0, glow: 0 }); g.cyl([x, y, z], [x, y + d, z], .008, .008, 5, 0); g.push().move(x, y, z).rotX(PI / 2); g.set({ tint: TINT.green }); g.lathe([[.03, -.14], [.05, -.09], [.20, .0], [.205, .015]], 18, false); g.set({ tint: [1.1, 1.05, .95], glow: .28 }); g.lathe([[.203, .015], [.196, .002], [.048, -.08]], 18, false); g.set({ glow: .86, tint: col, layer: 'stone' }); g.lathe([[.0, -.07], [.035, -.05], [.045, -.01], [.03, .025], [0, .035]].map(q => q).reverse().map(q => [q[0], q[1]]).reverse(), 10, false); g.pop(); g.set({ glow: 0 });
    addLamp(x, y - .06, z, col, pw, rad, o.glow ?? .5);
  } else {   // flame safety lamp standing or hanging, base at y
    g.push().move(x, y, z).rotX(-PI / 2); g.set({ layer: 'paint', tint: TINT.brass, sky: .3, dirt: .15, lime: 0, glow: 0 }); g.lathe([[0, 0], [.042, 0], [.044, .045], [.036, .055]], 12); g.set({ glow: .55, tint: LAMP_FLAME, layer: 'stone' }); g.lathe([[.033, .055], [.033, .115]], 12, false); g.set({ glow: 0, layer: 'paint', tint: TINT.galv }); g.lathe([[.036, .115], [.038, .125], [.030, .13], [.029, .205], [.012, .222], [0, .224]], 12); for (let i = 0; i < 4; i++) { const t = i * PI / 2 + .3; g.cyl([cos(t) * .038, sin(t) * .038, .05], [cos(t) * .038, sin(t) * .038, .12], .003, .003, 4, 0); } g.tube([[-.028, 0, .21], [-.02, 0, .27], [0, 0, .29], [.02, 0, .27], [.028, 0, .21]], .003, 5); g.pop();
    addLamp(x, y + .09, z, col, pw, rad, o.glow ?? .34);
  }
}

// ---- lettering: every sign is drawn on one canvas atlas
const signs = { list: [], w: 4096, h: 2048 };
function addSign(g, text, w, h, place, o = {}) { signs.list.push({ g, text, w, h, place, o }); }
function buildSigns() {
  const S = signs.w, T = signs.h, c = document.createElement('canvas'); c.width = S; c.height = T; const x = c.getContext('2d'); x.clearRect(0, 0, S, T);
  const key = (s) => JSON.stringify([s.text, s.w, s.h, { ...s.o, sky: 0 }]), done = new Map(); let px = 4, py = 4, row = 0;
  for (const s of signs.list) {
    let r = done.get(key(s));
    if (!r) {
      const k = min(s.o.ppm || 330, 1000 / s.w), W = max(16, round(s.w * k)), H = max(16, round(s.h * k)); if (px + W + 4 > S) { px = 4; py += row + 4; row = 0; } r = { x: px, y: py, W, H }; px += W + 4; row = max(row, H); done.set(key(s), r);
      if (py + H > T) console.warn('sign atlas full', s.text);
      const bg = s.o.bg || '#f1eee4', fg = s.o.fg || '#16181b'; x.save(); x.beginPath(); x.rect(r.x, r.y, W, H); x.clip();
      if (bg !== 'none') { x.fillStyle = bg; if (s.o.round) { x.beginPath(); x.roundRect(r.x, r.y, W, H, s.o.round * k); x.fill(); } else x.fillRect(r.x, r.y, W, H); }
      if (s.o.border) { x.strokeStyle = s.o.border === true ? fg : s.o.border; x.lineWidth = max(2, .014 * k); const i = .022 * k; x.strokeRect(r.x + i, r.y + i, W - 2 * i, H - 2 * i); }
      if (s.o.draw) s.o.draw(x, r.x, r.y, W, H, k);
      else { const L = s.text.split('\n'), sz = s.o.sizes || L.map(() => 1), tot = sz.reduce((a, b) => a + b, 0) * 1.12; let u = H * (s.o.fill || .82) / tot; x.textAlign = s.o.align || 'center'; x.textBaseline = 'middle'; x.fillStyle = fg;
        const font = (q) => `${s.o.weight || 700} ${q}px ${s.o.font || 'Cabin,"Gill Sans","Gill Sans MT","Trebuchet MS","DejaVu Sans",sans-serif'}`; L.forEach((t, i) => { x.font = font(u * sz[i]); const m = x.measureText(t).width; if (m > W * .90) u *= W * .90 / m; }); let yy = r.y + H / 2 - u * tot / 2; L.forEach((t, i) => { x.font = font(u * sz[i]); x.fillStyle = s.o.fgs?.[i] || fg; x.fillText(t, s.o.align === 'left' ? r.x + W * .06 : r.x + W / 2, yy + u * sz[i] * 1.12 * .54); yy += u * sz[i] * 1.12; }); }
      if (!s.o.clean) { const q = rng(r.x * 7 + r.y); x.globalCompositeOperation = 'source-atop'; for (let i = 0; i < W * H / 900; i++) { x.fillStyle = `rgba(${50 + 40 * q()},${35 + 20 * q()},20,${.04 + .12 * q()})`; x.fillRect(r.x + q() * W, r.y + q() * H, 1 + q() * 4, 1 + q() * 9 * q()); } }
      x.restore();
    }
    s.place(r.x / S, 1 - (r.y + r.H) / T, (r.x + r.W) / S, 1 - r.y / T, s);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; U.tSign.value = t; return c;
}
// place a sign on a plane: centre p, facing direction n (horizontal), optional tilt
const onPlane = (g, p, n, w, h, sky = 1, up = [0, 1, 0]) => (u0, v0, u1, v1) => { const x = V.norm(V.cross(up, n)), y = V.cross(n, x), X = V.mul(x, w / 2), Y = V.mul(y, h / 2); g.set({ layer: 'stone', tint: [1, 1, 1], sky, dirt: 0, lime: 0, glow: 0 }); g.S = 1; g.quad(V.sub(V.sub(p, X), Y), V.sub(V.add(p, X), Y), V.add(V.add(p, X), Y), V.add(V.sub(p, X), Y), [u0, v0, u1, v0, u1, v1, u0, v1]); };
const G = { signs: new Map(), signFor(k) { if (!this.signs.has(k)) this.signs.set(k, new Mesher()); return this.signs.get(k); } };
function putSign(zone, text, p, n, w, h, o = {}) { const g = G.signFor(zone); addSign(g, text, w, h, onPlane(g, p, n, w, h, o.sky ?? (zone === 'surface' ? 1 : 0), o.up), o); }
