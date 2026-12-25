// ===================================================================
// Moving the visitor about: cuts, stepping into the cage, riding to a
// level, the guided tour and the section view
// ===================================================================
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const fade = { v: 1, dir: 0, fn: null, hold: 0 };
// darken, run fn while nothing can be seen, brighten again
function cut(fn) { if (fade.dir < 0) { const f = fade.fn; fade.fn = () => { f(); fn(); }; return; } fade.fn = fn; fade.dir = -1; }
function stepFade(dt) {
  if (fade.dir < 0) { fade.v -= dt / .20; if (fade.v <= 0) { fade.v = 0; fade.dir = 0; fade.hold = 2; const f = fade.fn; fade.fn = null; f?.(); me.v.set(0, 0, 0); } }
  else if (fade.hold > 0) { if (--fade.hold === 0) fade.dir = 1; }
  else if (fade.dir > 0) { fade.v += dt / .38; if (fade.v >= 1) { fade.v = 1; fade.dir = 0; } }
}
function placeVisitor(p, yaw, pitch) { me.p.set(p[0], p[1], p[2]); me.yaw = yaw; me.pitch = pitch; me.v.set(0, 0, 0); me.ride = -1; me.safe = p.slice(); }

// ---- places
function goTo(id) {
  const q = PLACES.find(a => a.id === id); if (!q) return false; stopTour(true);
  cut(() => { leaveSection(true); glide.on = false; me.ghost = false; if (id === 'pit-top' && !winder.moving && winder.levelAt(0) !== 0) winder.depth = 0; if (id === 'pit-bottom' && !winder.moving && winder.levelAt(0) < 0) winder.depth = 0; const v = q.at ? q.at() : q; placeVisitor(v.p, v.yaw, v.pitch); hud.note(zoneAt(me.p).id, true); }); return true;
}

// ---- short automatic moves (into the cage)
const glide = { on: false, t: 0, s: 1, path: null, yaw: 0, pitch: 0, y0: 0, p0: 0, done: null };
function glideTo(p, yaw, pitch, done) { const d = hypot(p[0] - me.p.x, p[1] - me.p.y, p[2] - me.p.z); Object.assign(glide, { on: true, t: 0, s: clamp(d / 3.2, .7, 3), path: pathOf([[me.p.x, me.p.y, me.p.z], p]), y0: me.yaw, p0: me.pitch, yaw: me.yaw + ((yaw - me.yaw + PI) % TAU + TAU) % TAU - PI, pitch, done }); }
function stepGlide(dt) { if (!glide.on) return; glide.t += dt / glide.s; const u = softEnds(glide.t), q = pathAt(glide.path, u); me.p.set(q[0], q[1], q[2]); me.yaw = mix(glide.y0, glide.yaw, u); me.pitch = mix(glide.p0, glide.pitch, u); if (glide.t >= 1) { glide.on = false; glide.done?.(); } }

// ---- the cage
const inCage = (i) => [.30, winder.y(i) + 1.52, i ? -CAGE_Z : CAGE_Z];
function boardCage(i) { const p = inCage(i); calm.matches ? (me.p.set(...p), me.yaw = PI / 2, me.pitch = -.03) : glideTo(p, PI / 2, -.03); me.ride = i; }
const stopName = (k) => ['the surface', '100 yards', '200 yards', 'the pit bottom'][k];
let cageGoal = [0, 3];
// send cage i to stop k; -1 for the other cage unless its stop mirrors this one
function sendCage(i, k) { cageGoal[i] = k; cageGoal[1 - i] = 3 - k; return winder.send(i, k); }
// what the F (down, call, step in) and R (up) keys can do right now
function cageOffers() {
  if (SECTION.on || tour.on || glide.on) return []; const i = cageWith(me.p);
  if (i >= 0) {
    if (winder.moving) return [{ info: `${(i ? -1 : 1) * winder.vel >= 0 ? 'Going down' : 'Going up'} to ${stopName(cageGoal[i])}` }];
    const k = winder.levelAt(i); if (k < 0) return [{ info: 'Between two stops' }, { key: 'F', label: 'Down to the pit bottom', run: () => sendCage(i, 3) }, { key: 'R', label: 'Up to the surface', run: () => sendCage(i, 0) }];
    const o = []; if (k < 3) o.push({ key: 'F', label: `Down to ${stopName(k + 1)}`, run: () => sendCage(i, k + 1) }); if (k > 0) o.push({ key: 'R', label: `Up to ${stopName(k - 1)}`, run: () => sendCage(i, k - 1) }); return o;
  }
  const L = levelNear(me.p); if (L < 0) return []; const here = [0, 1].find(j => winder.levelAt(j) === L && !winder.moving);
  if (here !== undefined) return [{ key: 'F', label: 'Step into the cage', run: () => boardCage(here) }];
  if (winder.moving) return [{ info: cageGoal.includes(L) ? 'The cage is on its way' : 'The cages are moving' }];
  return [{ key: 'F', label: 'Call the cage', run: () => sendCage(abs(winder.y(0) - LEVEL_Y[L]) <= abs(winder.y(1) - LEVEL_Y[L]) ? 0 : 1, L) }];
}
const nearestStop = (y) => LEVEL_Y.reduce((b, l, k) => abs(y - l) < abs(y - LEVEL_Y[b]) ? k : b, 0);
// ride to stop k from wherever the visitor is
function rideTo(k) {
  stopTour(true); const i = SECTION.on ? -1 : cageWith(me.p);
  if (i >= 0) { if (winder.levelAt(i) === k) hud.say(`The cage is already at ${stopName(k)}`); else sendCage(i, k); return; }
  const from = nearestStop(me.p.y); if (from === k && !SECTION.on) { cut(() => { glide.on = false; me.ghost = false; const q = k ? { p: [7.4, LEVEL_Y[k] + 1.7, .5], yaw: -PI / 2, pitch: -.02 } : PLACES.find(a => a.id === 'pit-top'); placeVisitor(q.p, q.yaw, q.pitch); }); hud.say(`You are at ${stopName(k)} already. Here is the shaft.`); return; }
  const start = from === k ? (k ? k - 1 : 1) : from;
  cut(() => {
    leaveSection(true); glide.on = false; me.ghost = false; winder.moving = false; winder.vel = 0; let j = [0, 1].find(q => winder.levelAt(q) === start); if (j === undefined) { j = 0; winder.depth = -LEVEL_Y[start]; }
    poseWinder(0); placeVisitor(inCage(j), PI / 2, -.03); me.ride = j; sendCage(j, k);
  });
}

// ---- guided tour
const tour = { on: false, i: 0, t: 0, paused: false, path: null, shot: null, look: [0, 0] };
function startTour(i = tour.i) { if (i >= TOUR.length) i = 0; tour.on = true; tour.paused = false; tour.i = i; glide.on = false; me.ghost = false; openShot(i); hud.mode(); }
function openShot(i) {
  const s = TOUR[i], a = s.ride ? null : s.section ? null : pathAt(pathOf(s.k), 0); tour.i = i; tour.t = 0; tour.shot = null; tour.look = [0, 0]; glide.on = false; hud.tourNote(s, i);
  const go = () => { if (!tour.on || tour.i !== i) return; tour.shot = s; tour.t = 0; if (s.section) { enterSection(true); return; } leaveSection(true); if (s.ride) { winder.moving = false; winder.vel = 0; winder.depth = -LEVEL_Y[s.ride[0]]; poseWinder(0); placeVisitor(inCage(0), PI / 2, -.03); me.ride = 0; if (calm.matches) { winder.depth = -LEVEL_Y[s.ride[1]]; poseWinder(0); placeVisitor(inCage(0), PI / 2, -.03); me.ride = 0; } else sendCage(0, s.ride[1]); return; } if (s.cage !== undefined && !winder.moving) winder.depth = s.cage; tour.path = pathOf(s.k); aimTour(calm.matches ? 1 : 0); };
  if (a && !SECTION.on && !calm.matches && hypot(a[0] - me.p.x, a[1] - me.p.y, a[2] - me.p.z) < 3.2) { const w = lookFrom(a, a.slice(3)); glideTo(a, w.yaw, w.pitch, go); } else cut(go);
}
function aimTour(u) { const q = pathAt(tour.path, u), w = lookFrom(q, q.slice(3)); me.p.set(q[0], q[1], q[2]); me.yaw = w.yaw + tour.look[0]; me.pitch = clamp(w.pitch + tour.look[1], -1.5, 1.5); me.ride = -1; }
function stepTour(dt) {
  if (!tour.on || !tour.shot || tour.paused) return; const s = tour.shot; tour.t += dt; tour.look = tour.look.map(v => v * exp(-dt * .8));
  if (s.ride && s.aside && me.ride >= 0) { const f = (winder.depth + LEVEL_Y[s.ride[0]]) / (LEVEL_Y[s.ride[0]] - LEVEL_Y[s.ride[1]]), a = sstep(.22, .42, f) * (1 - sstep(.60, .82, f)); me.yaw = PI / 2 - 1.25 * a + tour.look[0]; me.pitch = -.03 + tour.look[1]; }
  if (s.ride) { if (!winder.moving && tour.t > (calm.matches ? 5 : 2.4)) nextShot(1); return; } if (s.section) { SECTION.yaw += dt * (calm.matches ? 0 : .10); if (tour.t > s.s) endTour(); return; }
  aimTour(calm.matches ? 1 : softEnds(tour.t / s.s)); if (tour.t > s.s + .3) nextShot(1);
}
function nextShot(d) { const i = tour.i + d; if (i >= TOUR.length) return endTour(); tour.paused = false; openShot(max(0, i)); hud.mode(); }
function endTour() { tour.on = false; tour.shot = null; tour.i = 0; hud.mode(); hud.note(SECTION.on ? 'section' : zoneAt(me.p).id, true); }
// the visitor takes over: keep the place in the tour so that T goes on from here
function stopTour(quiet) { if (!tour.on) return; const s = tour.shot; tour.on = false; tour.shot = null; if (fade.dir < 0) fade.fn = null; me.safe = [me.p.x, me.p.y, me.p.z]; hud.mode(); if (!quiet) { hud.say(document.body.classList.contains('fingers') ? 'Tour stopped. The tour button picks it up again.' : 'Tour stopped. Press T to pick it up again.'); hud.note(zoneAt(me.p).id, true); } if (s?.section && !quiet) hud.note('section', true); }
const pauseTour = () => { if (!tour.on) return; tour.paused = !tour.paused; hud.mode(); };

// ---- section view
function enterSection(now) { const f = () => { SECTION.on = true; SECTION.free = null; SECTION.yaw = camera.aspect < .8 ? .45 : .66; SECTION.el = .36; SECTION.zoom = 1; hud.mode(); if (!tour.on) hud.note('section', true); }; if (SECTION.on) return; now ? f() : cut(f); }
function leaveSection(now) { if (!SECTION.on) return; const f = () => { SECTION.on = false; hud.mode(); if (!tour.on) hud.note(zoneAt(me.p).id, true); }; now ? f() : cut(f); }
function toggleSection() { stopTour(true); SECTION.on ? leaveSection() : enterSection(); }
const _t = new THREE.Vector3();
// moves the picture up by a share of the window height; three.js also takes camera.aspect from the first two numbers, so they must keep its proportions
const shiftPicture = (y) => { const a = camera.aspect; abs(y) > .001 ? camera.setViewOffset(a, 1, 0, y, a, 1) : camera.clearViewOffset(); };
// the part of the window that no plate covers: its share of the height, and how far its middle lies below the middle of the window
function freeView() {
  const h = innerHeight, r = $('here').getBoundingClientRect(); let a = 64, b = h - ($('pad').hidden ? 12 : 160);
  if (r.height) r.top > h / 2 ? b = min(b, r.top - 8) : a = max(a, r.bottom + 8);
  return [max(.3, (b - a) / h), (a + b) / 2 / h - .5];
}
function aimSection(dt) {
  const has = (...k) => k.some(c => keys.has(c)), t = SECTION.target; SECTION.yaw += ((has('KeyA', 'ArrowLeft') ? 1 : 0) - (has('KeyD', 'ArrowRight') ? 1 : 0) - touch.x) * dt * .9; SECTION.el += ((has('KeyE', 'Space') ? 1 : 0) - (has('KeyQ', 'KeyC') ? 1 : 0) + touch.up) * dt * .6; SECTION.zoom = clamp((SECTION.zoom || 1) * exp(((has('KeyS', 'ArrowDown') ? 1 : 0) - (has('KeyW', 'ArrowUp') ? 1 : 0) + touch.y) * dt * .9), .22, 1.8); SECTION.el = clamp(SECTION.el, -.5, 1.35);
  const F = SECTION.free = SECTION.free && dt > 0 ? freeView().map((v, i) => damp(SECTION.free[i], v, 5, dt)) : freeView(), D = SECTION.dist * SECTION.zoom * max(tan(SECTION.fov * PI / 360) / tan(camera.fov * PI / 360) / F[0], SECTION.wide / (camera.aspect * innerHeight)), c = cos(SECTION.el); shiftPicture(-F[1]); camera.position.set(t[0] + sin(SECTION.yaw) * c * D, t[1] + sin(SECTION.el) * D, t[2] + cos(SECTION.yaw) * c * D); camera.up.set(0, 1, 0); camera.lookAt(_t.set(...t));
}
