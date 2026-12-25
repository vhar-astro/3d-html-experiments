// ===================================================================
// Interface: shaft scale, tools, notes, cage keys, panels, input
// ===================================================================
const $ = (id) => document.getElementById(id), body = document.body;
const ui = { started: false, zone: '', noteT: 0, toastT: 0, tick: 0, panel: null, offers: '', noLock: false, locked: false, drag: null };

const hud = {
  say(t, s = 3.2) { $('toast').textContent = t; $('toast').classList.add('show'); ui.toastT = s; },
  // name of the place, with its description for a while
  note(id, full) { if (tour.on) return; const n = NOTES[id]; if (!n) return; ui.zone = id; $('hereName').textContent = n[0]; $('hereText').textContent = n[1].replace('{n}', FACE.chocks).replace('{zoom}', body.classList.contains('fingers') ? 'push the stick' : 'use the wheel'); $('here').classList.toggle('brief', !full); $('tourBar').hidden = true; ui.noteT = full ? 11 : 0; },
  tourNote(s, i) { $('here').classList.remove('brief'); $('hereName').textContent = s.t; $('hereText').textContent = s.n.replace('{n}', FACE.chocks); $('tourBar').hidden = false; $('tourNo').textContent = `${i + 1} of ${TOUR.length}`; $('tPrev').disabled = i === 0; $('tNext').textContent = i === TOUR.length - 1 ? 'Finish' : 'Next'; },
  mode() {
    const s = SECTION.on; body.classList.toggle('touring', tour.on); body.classList.toggle('section', s); $('bSection').setAttribute('aria-pressed', s); $('bTour').classList.toggle('live', tour.on); $('tPause').textContent = tour.paused ? 'Go on' : 'Pause'; if (!tour.on) $('tourBar').hidden = true;
    $('tags').hidden = !s; if (tour.on && document.pointerLockElement) document.exitPointerLock();
  },
  panel(id) { if (ui.panel) { $(ui.panel).hidden = true; $(ui.panel === 'places' ? 'bPlaces' : 'bHelp').setAttribute('aria-expanded', false); } ui.panel = ui.panel === id ? null : id; if (ui.panel) { $(id).hidden = false; $(id === 'places' ? 'bPlaces' : 'bHelp').setAttribute('aria-expanded', true); keys.clear(); if (document.pointerLockElement) document.exitPointerLock(); $(id).querySelector(id === 'places' ? 'li button' : 'button').focus({ preventScroll: true }); } else canvas.focus({ preventScroll: true }); },
};

// ---- lists
const CONTROLS = [['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', 'Fly forward, left, back, right. Arrow keys work too.'], ['<b>Mouse</b>', 'Look around. Click the view to hold the mouse, <kbd>Esc</kbd> to let go. Or keep the button down and drag.'], ['<kbd>E</kbd><kbd>Q</kbd>', 'Rise and sink. <kbd>Space</kbd> and <kbd>C</kbd> do the same.'], ['<kbd>Shift</kbd>', 'Fly three times faster. The wheel sets the normal speed.'], ['<kbd>F</kbd><kbd>R</kbd>', 'At the shaft: call the cage, step in, ride down with F and up with R.'], ['<kbd>1</kbd> to <kbd>9</kbd>', 'Jump to a place. <kbd>P</kbd> lists all of them.'], ['<kbd>T</kbd>', 'Guided tour. Any flying key ends it, T picks it up again.'], ['<kbd>M</kbd> or <kbd>0</kbd>', 'Section view: the whole mine from outside.'], ['<kbd>G</kbd>', 'Fly through rock and walls, or stop at them.'], ['<kbd>L</kbd><kbd>N</kbd>', 'Cap lamp and sound on or off.']];
const FINGERS = [['Stick', 'Fly forward, back and sideways.'], ['Drag', 'Look around.'], ['Up, Down', 'Rise and sink.'], ['Red button', 'At the shaft: call the cage, step in, ride up or down.'], ['Levels', 'The buttons beside the shaft take you to that depth.'], ['Section', 'The whole mine from outside. Drag to turn it, push the stick to zoom.']];
if (matchMedia('(hover:none) and (pointer:coarse)').matches) body.classList.add('fingers');
$('keyList').className = 'forKeys'; $('keyList').insertAdjacentHTML('afterend', `<dl class="forTouch">${FINGERS.map(([k, t]) => `<dt>${k}</dt><dd>${t}</dd>`).join('')}</dl>`);
$('keyList').innerHTML = CONTROLS.map(([k, t]) => `<dt>${k}</dt><dd>${t}</dd>`).join('');
$('placeList').innerHTML = PLACES.map(q => `<li><button data-go="${q.id}"><span>${q.key ? `<kbd>${q.key}</kbd>` : ''}</span><span>${q.name}<small>${q.sub}</small></span></button></li>`).join('');
const TAGS = [['pithead', 'Pithead', [6, 23, 0]], ['old-workings', 'Old workings, 100 yards down', [62, LEVEL_Y[1] + 2, 10]], ['stables', 'Stables', [-31, LEVEL_Y[1] + 2, 0], 1], ['haulage-road', 'Haulage road, 200 yards down', [53, LEVEL_Y[2] + 1.5, 0]], ['pump-house', 'Pump house', [-31, LEVEL_Y[2] + 2, 8], 1], ['pit-bottom', 'Pit bottom, 300 yards down', [-40, LEVEL_Y[3] + 2, 0], 1], ['main-gate', 'Main gate', [74, LEVEL_Y[3] + 2, 0]], ['coal-face', 'Coal face, 200 yards long', [104, FACE_Y + .5, -94]], ['tail-gate', 'Tail gate', [70, LEVEL_Y[3] + 2, TAIL_Z]]];
$('tags').innerHTML = TAGS.map(([id, t, , left]) => `<button data-go="${id}"${left ? ' class="left"' : ''}>${t.replace(/,.*/, '<span>$&</span>')}</button>`).join('') + '<button class="me" tabindex="-1" aria-hidden="true">You</button>'; $('tags').hidden = true;

// ---- buttons. After a mouse click the keys go back to flying
const act = (id, fn) => $(id).addEventListener('click', (e) => { fn(e); if (e.detail > 0 && !ui.panel) canvas.focus({ preventScroll: true }); });
act('bPlaces', () => hud.panel('places')); act('bHelp', () => hud.panel('help')); act('bTour', () => tour.on ? stopTour() : startTour()); act('bSection', toggleSection); act('bLamp', toggleLamp); act('bSound', () => toggleSound());
act('tPrev', () => nextShot(-1)); act('tNext', () => nextShot(1)); act('tPause', pauseTour); act('tEnd', () => stopTour());
for (const b of document.querySelectorAll('.shut')) b.addEventListener('click', () => hud.panel(ui.panel));
document.addEventListener('click', (e) => { const g = e.target.closest?.('[data-go]'), s = e.target.closest?.('[data-stop]'); if (g) { if (ui.panel) hud.panel(ui.panel); goTo(g.dataset.go); canvas.focus({ preventScroll: true }); } if (s) { rideTo(+s.dataset.stop); if (e.detail > 0) canvas.focus({ preventScroll: true }); } });
function toggleLamp() { const on = lampOn(); me.lamp = on ? 'off' : 'on'; hud.say(me.lamp === 'on' ? 'Cap lamp on' : 'Cap lamp off', 1.6); }
const lampOn = () => me.lamp === 'on' || me.lamp === 'auto' && me.p.y < -1;
function toggleSound(v = !sound.on) { soundSet(v); $('bSound').setAttribute('aria-pressed', sound.on); try { localStorage.setItem('mine-sound', sound.on ? '1' : '0'); } catch { } }
function toggleGhost() { if (SECTION.on) return; me.ghost = !me.ghost; if (me.ghost) hud.say('Flying through rock and walls. Press G to stop at them again.', 4); else { hud.say('Rock and walls are solid again', 2); if (inRock()) cut(() => { const s = me.safe || PLACES[0].p; me.p.set(...s); }); } }
function useOffer(k) { const o = cageOffers().find(a => a.key === k); if (o) { o.run(); ui.tick = 0; } else if (tour.on) return; else if (levelNear(me.p) < 0) hud.say('Go to the shaft to use the cage, or choose a level on the scale'); }
$('offers').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { useOffer(b.dataset.key); if (e.detail > 0) canvas.focus({ preventScroll: true }); } });

// ---- keyboard
const FLY = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyQ', 'KeyC', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const HOT = { KeyF: () => useOffer('F'), KeyR: () => useOffer('R'), KeyG: toggleGhost, KeyL: toggleLamp, KeyN: () => toggleSound(), KeyM: toggleSection, Digit0: toggleSection, Numpad0: toggleSection, KeyT: () => tour.on ? stopTour() : startTour(), KeyP: () => hud.panel('places'), KeyH: () => hud.panel('help') };
for (const q of PLACES) if (q.key) HOT['Digit' + q.key] = HOT['Numpad' + q.key] = () => goTo(q.id);
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return; const t = e.target; if (!ui.started) { if (e.code === 'Enter' && (t === body || t === canvas)) begin(false, 'mouse'); return; }
  if (e.code === 'Escape') { if (ui.panel) hud.panel(ui.panel); else if (tour.on) stopTour(); else if (SECTION.on) leaveSection(); return; }
  if (t !== canvas && t.closest?.('button,input') && (e.code === 'Space' || e.code === 'Enter')) return;
  if (t.closest?.('.panel') && e.code.startsWith('Arrow')) return;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { keys.add(e.code); return; }
  if (FLY.has(e.code)) { e.preventDefault(); keys.add(e.code); if (tour.on && tour.shot && !tour.shot.section) stopTour(); if (glide.on) glide.on = false; return; }
  if (!e.repeat && HOT[e.code]) { e.preventDefault(); HOT[e.code](); }
});
addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); touch.x = touch.y = touch.up = 0; }); document.addEventListener('visibilitychange', () => keys.clear());

// ---- mouse and touch
const turn = (dx, dy) => { if (SECTION.on) { SECTION.yaw -= dx * .005; SECTION.el = clamp(SECTION.el + dy * .004, -.5, 1.35); } else if (tour.on) { tour.look[0] += dx * .002; tour.look[1] -= dy * .002; } else { if (glide.on) return; lookBy(dx, dy); } };
function holdMouse() { if (ui.noLock || !canvas.requestPointerLock) return; const no = () => { if (!ui.noLock) hud.say('Hold the mouse button and drag to look around', 4); ui.noLock = true; }; try { const r = canvas.requestPointerLock(); r?.catch?.((e) => { if (e?.name !== 'SecurityError' && e?.name !== 'InvalidStateError') no(); else if (e.name === 'SecurityError' && window.top !== window) no(); }); } catch { no(); } }
document.addEventListener('pointerlockerror', () => { if (window.top !== window && !ui.noLock) { ui.noLock = true; hud.say('Hold the mouse button and drag to look around', 4); } });
document.addEventListener('pointerlockchange', () => { ui.locked = document.pointerLockElement === canvas; ui.drag = null; if (!ui.locked) keys.clear(); });
document.addEventListener('mousemove', (e) => { if (ui.locked && abs(e.movementX) < 400 && abs(e.movementY) < 400) turn(e.movementX, e.movementY); });
canvas.addEventListener('pointerdown', (e) => { if (!ui.started || ui.locked || ui.drag || e.button) return; if (ui.panel) hud.panel(ui.panel); canvas.focus({ preventScroll: true }); ui.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0, mouse: e.pointerType === 'mouse' }; if (e.pointerType !== 'mouse') touchMode(); try { canvas.setPointerCapture(e.pointerId); } catch { } });
canvas.addEventListener('pointermove', (e) => { const d = ui.drag; if (!d || e.pointerId !== d.id || ui.locked) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; d.far += abs(dx) + abs(dy); turn(dx * (d.mouse ? 1.6 : 2.4), dy * (d.mouse ? 1.6 : 2.4)); });
const dragEnd = (e) => { const d = ui.drag; if (!d || e.pointerId !== d.id) return; ui.drag = null; if (e.type === 'pointerup' && d.mouse && d.far < 5 && !SECTION.on && !tour.on) holdMouse(); }; canvas.addEventListener('pointerup', dragEnd); canvas.addEventListener('pointercancel', dragEnd);
canvas.addEventListener('contextmenu', (e) => e.preventDefault()); addEventListener('keydown', (e) => { if (e.code === 'Tab') ui.tabbed = true; }, true); addEventListener('pointerdown', () => { ui.tabbed = false; canvas.classList.remove('ring'); }, true); canvas.addEventListener('focus', () => canvas.classList.toggle('ring', !!ui.tabbed));
canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (!ui.started) return; const s = sign(e.deltaY); if (SECTION.on) { SECTION.zoom = clamp((SECTION.zoom || 1) * exp(s * .11), .22, 1.8); return; } if (tour.on) return; me.gear = clamp(me.gear * exp(-s * .16), .25, 5); hud.say(`Flying speed ${me.gear < .95 || me.gear > 1.05 ? me.gear.toFixed(1) : 1}×`, 1.2); }, { passive: false });
function touchMode() { if (body.classList.contains('touch')) return; body.classList.add('touch', 'fingers'); $('pad').hidden = false; }
{ const st = $('stick'), kn = st.firstElementChild; let id = null; const mv = (e) => { const b = st.getBoundingClientRect(), r = b.width / 2; let x = (e.clientX - b.left - r) / r, y = (e.clientY - b.top - r) / r; const l = hypot(x, y); if (l > 1) { x /= l; y /= l; } touch.x = x; touch.y = y; kn.style.transform = `translate(${x * 38}px,${y * 38}px)`; if (tour.on && !tour.shot?.section) stopTour(); glide.on = false; }, up = () => { id = null; touch.x = touch.y = 0; kn.style.transform = ''; }; st.addEventListener('pointerdown', (e) => { id = e.pointerId; st.setPointerCapture(id); mv(e); }); st.addEventListener('pointermove', (e) => { if (e.pointerId === id) mv(e); }); st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  for (const [b, v] of [['padUp', 1], ['padDown', -1]]) { $(b).addEventListener('pointerdown', () => { touch.up = v; if (tour.on && !tour.shot?.section) stopTour(); }); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) $(b).addEventListener(n, () => { touch.up = 0; }); } }

// ---- refreshed while flying
const _proj = new THREE.Vector3(); let tagEls = null;
// labels in the section view: each stays beside its point, but changes sides or slides up or down a little where it would cover another label, the plate or the toolbar
function placeTags(dt) {
  tagEls ||= [...$('tags').children].map((el, i) => ({ el, side: TAGS[i]?.[3] || 0, dy: 0, y: 0, drawn: 0 })); const W = innerWidth, H = innerHeight;
  const done = [$('here'), $('tools')].map(e => e.getBoundingClientRect()).filter(r => r.height).map(r => [r.left, r.right, r.top, r.bottom]), size = tagEls.map(({ el }) => [el.offsetWidth, el.offsetHeight / 2]);
  for (let i = tagEls.length - 1; i >= 0; i--) {
    const g = tagEls[i], el = g.el, t = TAGS[i], home = t?.[3] || 0, [w, h] = size[i]; (t ? _proj.set(...t[2]) : _proj.copy(me.p)).project(camera);
    const x = (_proj.x * .5 + .5) * W, y = (-_proj.y * .5 + .5) * H; let low = 1e9, best = [home, 0];
    for (let s = 0; s < 2; s++) for (let dy = -60; dy <= 60; dy += 10) {
      const a = s ? x - 18 - w : x + 18, c = y + dy, cost = abs(dy) + (s === home ? 0 : 22) + (s === g.side ? 0 : 8) + abs(dy - g.dy) * .3;
      if (cost < low && a > 4 && a + w < W - 4 && c - h > 4 && c + h < H - 4 && done.every(o => a > o[1] + 2 || a + w < o[0] - 2 || c - h > o[3] + 2 || c + h < o[2] - 2)) { low = cost; best = [s, dy]; }
    }
    const [s, dy] = best, a = s ? x - 18 - w : x + 18; done.push([a, a + w, y + dy - h, y + dy + h]); if (s !== g.side) { g.side = s; g.y = dy; } g.dy = dy; g.y = abs(g.y - dy) < .3 ? dy : damp(g.y, dy, 16, dt);
    el.classList.toggle('left', !!s); el.style.visibility = _proj.z > 1 ? 'hidden' : 'visible'; el.style.transform = `translate(${a.toFixed(1)}px,${(y + g.y - h).toFixed(1)}px)`;
    const k = s ? -g.y : g.y; if (k !== g.drawn) { g.drawn = k; el.style.setProperty('--dy', `${-g.y}px`); el.style.setProperty('--k', `${Math.atan2(k, 13)}rad`); }
  }
}
function stepHud(dt) {
  const y = me.p.y, H = $('scale').clientHeight, f = (v) => clamp(-v / -LEVEL_Y[3], 0, 1.02) * H; if (H) { $('cage0').style.transform = `translateY(${f(winder.y(0)).toFixed(1)}px)`; $('cage1').style.transform = `translateY(${f(winder.y(1)).toFixed(1)}px)`; const yy = y > 1 ? -min(46, y * 2.2) : f(y - 1.5 * sstep(0, -8, y)); $('depth').style.transform = `translateY(calc(${yy.toFixed(1)}px - 50%))`; }
  if (SECTION.on) placeTags(dt);
  if (ui.toastT > 0 && (ui.toastT -= dt) <= 0) $('toast').classList.remove('show'); if (ui.noteT > 0 && !tour.on && (ui.noteT -= dt) <= 0) $('here').classList.add('brief');
  if ((ui.tick -= dt) > 0) return; ui.tick = .14;
  const yd = min(abs(y - (y < 0 ? 1.5 * sstep(0, -8, y) : 0)) / YD, y > LEVEL_Y[3] - .3 ? 300 : 999); $('depth').textContent = y > 2.4 ? `${round((y - 1.5) / YD)} yd up` : `${y > -.6 ? 0 : round(yd)} yd`; const k = LEVEL_Y.findIndex(l => y > l - 1 && y < l + 4.2); for (let i = 0; i < 4; i++) k === i ? $('stop' + i).setAttribute('aria-current', 'true') : $('stop' + i).removeAttribute('aria-current'); $('bLamp').setAttribute('aria-pressed', lampOn());
  const o = cageOffers(), sig = o.map(a => (a.key || '') + (a.label || a.info)).join('|'); if (sig !== ui.offers) { ui.offers = sig; $('offers').replaceChildren(...o.map(a => { const e = document.createElement(a.key ? 'button' : 'p'); if (a.key) { e.dataset.key = a.key; const kb = document.createElement('kbd'); kb.textContent = a.key; e.append(kb, a.label); } else e.textContent = a.info; return e; })); }
  if (!tour.on && !SECTION.on && ui.started && fade.dir >= 0) { const id = me.ghost && inRock() ? 'rock' : zoneAt(me.p).id; if (id !== ui.zone) { ui.wait = (ui.next === id ? ui.wait : 0) + .14; ui.next = id; if (ui.wait > .5) { const first = !ui.seen?.has(id); (ui.seen ||= new Set()).add(id); hud.note(id, first); } } else ui.wait = 0; }
}
