// ===================================================================
// The visitor: zones, movement, collision, riding the cage
// ===================================================================
const me = { p: new THREE.Vector3(-9.49, 5.13, 50.32), v: new THREE.Vector3(), yaw: .378, pitch: .139, gear: 1, ghost: false, lamp: 'auto', ride: -1, under: false, r: .22, safe: null, fov: 66 };
const keys = new Set(), touch = { x: 0, y: 0, up: 0 };

// where the visitor is: name for the panel, light adaptation, flying speed, contact shadow size
const Z = (id, name, exp, speed, aoR = .5, aoK = 1, fog = .012) => ({ id, name, exp, speed, aoR, aoK, fog });
const ZONES = {
  yard: Z('yard', 'The pithead', 1.0, 9, .6), sky: Z('sky', 'Above the pithead', 1.0, 16, .7), gear: Z('gear', 'The headgear', 1.0, 5, .6), bank: Z('bank', 'The bank', 1.55, 3.4, .5, .9), engine: Z('engine', 'Winding engine house', 1.45, 3.8, .5, .85), shaft: Z('shaft', 'The shaft', 1.7, 7, .45, .9, .006),
  L1: Z('L1', 'Old workings', 1.9, 3.2, .4, .9), stable: Z('stable', 'Stables', 1.5, 3, .45, .85), L2: Z('L2', 'Haulage road', 1.75, 3.6, .4, .9), pump: Z('pump', 'Pump house', 1.25, 2.8, .45, .85), inset: Z('inset', 'Shaft landing', 1.5, 3.2, .5, .85), bottom: Z('bottom', 'Pit bottom', 1.25, 4, .5, .8), load: Z('load', 'Loading point', 1.55, 3.4, .4, .9), gate: Z('gate', 'Main gate', 1.75, 4, .4, .9), ret: Z('ret', 'Return airway', 1.85, 5, .4, .9), tail: Z('tail', 'Tail gate', 1.85, 4, .4, .9), face: Z('face', 'The coal face', 1.75, 2.6, .26, .7),
};
function zoneAt(p) {
  const { x, y, z } = p, r = hypot(x, z);
  if (y > -.6) {
    if (x > PH.ex0 + .2 && x < PH.ex1 - .2 && z > PH.ez1 && z < PH.ez0 && y > 2.5 && y < 13) return ZONES.engine;
    if (x > PH.hx0 && x < PH.hx1 && z > PH.zRear && z < PH.zOut && y < PH.roof) return ZONES.bank;
    if (x > -4 && x < 15 && abs(z) < 5 && y > 7.5 && y < 26) return ZONES.gear; return y > 28 || hypot(x - 8, z) > 90 ? ZONES.sky : ZONES.yard;
  }
  const near = (l) => y > l - 1.2 && y < l + 4.4;
  if (near(LEVEL_Y[1]) && r > 2.2) return x < -7.3 ? ZONES.stable : x < 8 ? ZONES.inset : ZONES.L1;
  if (near(LEVEL_Y[2]) && r > 2.2) return z > 3.4 ? ZONES.pump : abs(x) < 9 ? ZONES.inset : ZONES.L2;
  if (near(LEVEL_Y[3]) && r > 2.2) return z < TAIL_Z + 2.05 ? ZONES.tail : x > 98.4 && z < FACE_Z0 - .05 ? ZONES.face : z < -2.9 ? ZONES.ret : x > 47 ? ZONES.gate : x > 35.8 ? ZONES.load : ZONES.bottom;
  return ZONES.shaft;
}

// keep a small sphere out of walls, floors and machinery
const _c = new THREE.Vector3();
function pushOutOfSolids(p, r) {
  for (const s of solids) {
    let dx = p.x - s.c[0], dy = p.y - s.c[1], dz = p.z - s.c[2]; const R = s.h[0] + s.h[1] + s.h[2] + r; if (abs(dx) > R || abs(dy) > R || abs(dz) > R) continue;
    const A = s.ax, q = A ? [dx * A[0][0] + dy * A[0][1] + dz * A[0][2], dx * A[1][0] + dy * A[1][1] + dz * A[1][2], dx * A[2][0] + dy * A[2][1] + dz * A[2][2]] : [dx, dy, dz], c = q.map((v, i) => clamp(v, -s.h[i], s.h[i])), d = [q[0] - c[0], q[1] - c[1], q[2] - c[2]], l = hypot(d[0], d[1], d[2]); if (l >= r) continue; let m;
    if (l > 1e-5) m = d.map(v => v / l * (r - l)); else { let k = 0, best = 1e9; for (let i = 0; i < 3; i++) { const e = s.h[i] - abs(q[i]); if (e < best) { best = e; k = i; } } m = [0, 0, 0]; m[k] = (best + r) * (q[k] < 0 ? -1 : 1); }
    if (A) { p.x += m[0] * A[0][0] + m[1] * A[1][0] + m[2] * A[2][0]; p.y += m[0] * A[0][1] + m[1] * A[1][1] + m[2] * A[2][1]; p.z += m[0] * A[0][2] + m[1] * A[1][2] + m[2] * A[2][2]; } else { p.x += m[0]; p.y += m[1]; p.z += m[2]; }
  }
}
// room to move: where two volumes overlap their depths add up, so that nobody is held at a junction
function roomAt(x, y, z) { let a = 99, b = 99; for (const o of airs) { const q = o.box; if (x < q[0] - 2 || x > q[3] + 2 || y < q[1] - 2 || y > q[4] + 2 || z < q[2] - 2 || z > q[5] + 2) continue; const d = o.d(x, y, z); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return a < 0 && b < 0 ? a + b : a; }
function keepInAir(p, r) {
  for (let k = 0; k < 5; k++) { const d = roomAt(p.x, p.y, p.z); if (d <= -r + 1e-4 || d > 5) return; const e = .02, g = V.norm([roomAt(p.x + e, p.y, p.z) - roomAt(p.x - e, p.y, p.z), roomAt(p.x, p.y + e, p.z) - roomAt(p.x, p.y - e, p.z), roomAt(p.x, p.y, p.z + e) - roomAt(p.x, p.y, p.z - e)]), s = d + r; p.x -= g[0] * s; p.y -= g[1] * s; p.z -= g[2] * s; }
}
function moveVisitor(dx, dy, dz) {
  const p = me.p, L = hypot(dx, dy, dz), n = max(1, ceil(L / .12)); let hit = false;
  for (let i = 0; i < n; i++) {
    const was = p.y, ox = p.x, oz = p.z; p.x += dx / n; p.y += dy / n; p.z += dz / n; if (me.ghost) continue;
    const inHole = (x, z) => hypot(x, z) < SHAFT_R - .02;
    if (was >= -.02) {                                        // above ground: land, floors, buildings
      if (!inHole(p.x, p.z) || !inHole(ox, oz) && p.y < 0) { const gnd = landY(p.x, p.z) + r0(p); if (p.y < gnd) { p.y = gnd; hit = true; } }
      pushOutOfSolids(p, me.r); if (p.y < 0) keepInAir(p, me.r);
    } else { keepInAir(p, me.r); pushOutOfSolids(p, me.r * .8); keepInAir(p, me.r); }
  }
  p.x = clamp(p.x, -1400, 1400); p.z = clamp(p.z, -1400, 1400); p.y = clamp(p.y, SUMP_Y + 1.8, 420); return hit;
}
const r0 = (p) => p.x > PH.hx0 && p.x < PH.hx1 && p.z > PH.zRear && p.z < PH.zOut ? .25 : .35;
const inRock = () => me.p.y < landY(me.p.x, me.p.z) - .1 && airAt(me.p.x, me.p.y, me.p.z) > -.05 && !(me.p.y > -.6 && hypot(me.p.x, me.p.z) < SHAFT_R);

// ---- cage
function cageWith(p) { for (let i = 0; i < 2; i++) { const y = winder.y(i), z = i ? -CAGE_Z : CAGE_Z; if (abs(p.x) < CAGE.x + .05 && abs(p.z - z) < CAGE.z + .06 && p.y > y - .15 && p.y < y + CAGE.h + .1) return i; } return -1; }
const levelNear = (p) => { if (hypot(p.x, p.z) > 17) return -1; for (let k = 0; k < 4; k++) if (abs(p.y - LEVEL_Y[k] - 1.4) < (k ? 3.2 : 4.5)) return k; return -1; };
function rideCage(dt) {
  const i = me.ghost || SECTION.on || glide.on ? -1 : me.ride >= 0 && winder.moving ? me.ride : cageWith(me.p), y0 = i >= 0 ? winder.y(i) : 0; winder.step(dt); poseWinder(dt); me.ride = i;
  if (i >= 0 && !me.ghost) { const y = winder.y(i), z = i ? -CAGE_Z : CAGE_Z; me.p.y += y - y0; if (winder.moving) { me.p.x = clamp(me.p.x, -CAGE.x + .22, CAGE.x - .22); me.p.z = clamp(me.p.z, z - CAGE.z + .2, z + CAGE.z - .2); me.p.y = clamp(me.p.y, y + .35, y + CAGE.h - .28); } }
}

// ---- per frame motion
const _f = new THREE.Vector3(), _r = new THREE.Vector3();
function flyVisitor(dt, zone) {
  const has = (...k) => k.some(c => keys.has(c)); let f = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0) - touch.y, s = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0) + touch.x, u = (has('KeyE', 'Space') ? 1 : 0) - (has('KeyQ', 'KeyC') ? 1 : 0) + touch.up;
  _f.set(sin(me.yaw) * cos(me.pitch), sin(me.pitch), -cos(me.yaw) * cos(me.pitch)); _r.set(cos(me.yaw), 0, sin(me.yaw)); let vx = _f.x * f + _r.x * s, vy = _f.y * f + u, vz = _f.z * f + _r.z * s; const l = hypot(vx, vy, vz); if (l > 1) { vx /= l; vy /= l; vz /= l; }
  const inCage = me.ride >= 0 && winder.moving, sp = (inCage ? 1.2 : zone.speed) * me.gear * (has('ShiftLeft', 'ShiftRight') ? 3 : 1), k = 1 - exp(-(l > 0 ? 9 : 7) * dt); me.v.x += (vx * sp - me.v.x) * k; me.v.y += (vy * sp - me.v.y) * k; me.v.z += (vz * sp - me.v.z) * k;
  if (!me.ghost && me.p.x > 99 && me.p.x < 104.2 && abs(me.p.y - FACE_Y - .6) < 2 && (vz < -.2 && me.p.z < -.3 && me.p.z > FACE_Z0 - .4 || vz > .2 && me.p.z > TAIL_Z + .4 && me.p.z < FACE_Z1 + .4)) me.p.y = damp(me.p.y, FACE_Y + .56, 4, dt);      // duck into the low seam
  const b = [me.p.x, me.p.y, me.p.z]; moveVisitor(me.v.x * dt, me.v.y * dt, me.v.z * dt); if (dt > 0) { const q = [(me.p.x - b[0]) / dt, (me.p.y - b[1]) / dt, (me.p.z - b[2]) / dt]; for (const [i, a] of [[0, 'x'], [1, 'y'], [2, 'z']]) if (abs(q[i]) < abs(me.v[a])) me.v[a] = mix(me.v[a], q[i], .5); } return l > 0;
}
function lookBy(dx, dy, k = .0021) { me.yaw += dx * k; me.pitch = clamp(me.pitch - dy * k, -1.55, 1.55); }
