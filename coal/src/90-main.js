// ===================================================================
// Start up, light and quality control, main loop
// ===================================================================
const small = matchMedia('(pointer:coarse)').matches || (navigator.deviceMemory || 8) < 4;
const quality = { q: 1, top: 1, dpr: min(window.devicePixelRatio || 1, small ? 1.25 : 1.5), budget: small ? 1.1e6 : 2.6e6, n: 0, t: 0, calm: 0, was: 0, tries: 0, rest: 0 };
let faceT = 0, shadowT = 0, wasMoving = false, last = 0;

// picture size: follows the window, shrinks when the graphics chip cannot keep up
function resize() { const w = max(1, innerWidth), h = max(1, innerHeight); let s = quality.dpr; s *= min(1, sqrt(quality.budget / (w * h * s * s))) * quality.q; renderer.setSize(max(2, round(w * s)), max(2, round(h * s)), false); resizePost(canvas.width, canvas.height); camera.aspect = w / h; }
function watchSpeed(ms) {
  const Q = quality; if (ms > 250) return; Q.n++; Q.t += ms; if (Q.n < 45) return; const avg = Q.t / Q.n; Q.n = Q.t = 0; if (Q.rest > 0) { Q.rest--; return; }
  if (avg > 21.5 && Q.q > .5) { if (Q.was && avg > Q.was * .95 && ++Q.tries >= 3) { Q.q = Q.top = 1; Q.was = 0; Q.tries = 0; Q.rest = 60; resize(); return; } Q.was = avg; if (Q.calm < 0) Q.top = Q.q - .05; Q.q = max(.5, Q.q * .86); Q.calm = 0; resize(); }      // slower than 46 frames a second: draw fewer pixels
  else if (avg < 17.6) { Q.was = 0; Q.tries = 0; if (++Q.calm > 9 && Q.q < Q.top) { Q.q = min(Q.top, Q.q * 1.1); Q.calm = -4; resize(); } }
}
const viewFov = (fov, wide) => { const a = max(.3, camera.aspect); return min(88, max(fov, 2 * Math.atan(tan(wide * PI / 360) / a) * 180 / PI)); };

// what is lit, drawn and visible depends on where the visitor is
function setScene(dt, zone, now = false) {
  const k = now ? 1 : 1 - exp(-2.6 * dt), s = SECTION.on, y = me.p.y, r = hypot(me.p.x, me.p.z), deep = y < -5;
  const W = world, lv = (i) => s || abs(y - LEVEL_Y[i] - 1) < (r < 3 ? 34 : 9); W.surface.visible = s || !deep || r < 2.7; for (const o of leaves) o.visible = s || !deep; W.L1.visible = lv(1); W.L2.visible = lv(2); W.L3.visible = lv(3); W.face.visible = s || lv(3) && (me.p.x > 60 || me.p.z < -120); W.shaft.visible = s || !deep || r < 60; SECTION.group.visible = s;
  const e = s ? 1.5 : zone.exp; post.exposure = mix(post.exposure, e, k); post.aoR = s ? .5 : zone.aoR; post.aoK = mix(post.aoK ?? 1, zone.aoK, k); post.ao = !s; post.vignette = s ? .4 : 1; U.uFogDen.value = s ? .00012 : zone.fog; U.uAmb.value = mix(U.uAmb.value, s ? .30 : .006, now || s ? 1 : k); U.uClipR.value = s ? SECTION.r : 1e6; SKY.material.uniforms.uDeep.value = s || deep ? 1 : 0;
  U.uHead.value = mix(U.uHead.value, !s && lampOn() ? (zone.id === 'bottom' || zone.id === 'pump' ? .55 : .95) : 0, min(1, k * 3)); camera.near = s ? 4 : .07;
}
const leaves = []; const _d = new THREE.Vector3();
const view = { t: 0, s: 2.8 };           // opens with the lens of the photograph, then widens
// while the start plate covers the lower part of a narrow window, the pithead is fitted into the part above it
function introView() {
  const wide = viewFov(27.8, 44.7); if (camera.aspect > 1.3) return [wide, 0]; const f = clamp($('start').getBoundingClientRect().top / innerHeight, .3, 1); return [min(88, max(wide, 2 * Math.atan(.2035 / (.85 * f)) * 180 / PI)), (1 - f) / 2];
}
function aimCamera(dt) {
  if (SECTION.on) { camera.fov = viewFov(SECTION.fov, 40); aimSection(dt); }
  else { if (ui.started && view.t < 1) view.t = min(1, view.t + dt / view.s); else if (!ui.started) view.a = introView(); const e = view.t * view.t * (3 - 2 * view.t), low = view.a[1] * (1 - e); camera.fov = mix(view.a[0], viewFov(me.fov, 58), e); shiftPicture(low); camera.position.copy(me.p); camera.rotation.set(me.pitch, -me.yaw, 0); }
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(); U.uHeadPos.value.copy(camera.position); U.uHeadDir.value.copy(camera.getWorldDirection(_d));
}
function step(dt) {
  U.uTime.value += dt; stepFade(dt); let zone = zoneAt(me.p);
  if (ui.started) { stepGlide(dt); if (!tour.on && !glide.on && !SECTION.on) { flyVisitor(dt, zone); if (!me.ghost && !inRock()) me.safe = [me.p.x, me.p.y, me.p.z]; } }
  rideCage(dt); stepTour(dt); zone = zoneAt(me.p); faceT += dt; if (world.L3.visible) stepFace(dt, faceT); if (world.L2.visible) stepTrain(dt);
  setScene(dt, zone, fade.v < .02 || fade.hold > 0); aimCamera(dt); stepHud(dt); stepSound(dt);
  if (world.surface.visible && !SECTION.on && me.p.y > -3) { if (winder.moving && (shadowT -= dt) < 0) { shadowT = .11; renderShadow(); } else if (wasMoving && !winder.moving) renderShadow(); } wasMoving = winder.moving; outMat.uniforms.uFade.value = fade.v * fade.v;
}
function loop(now) { requestAnimationFrame(loop); const ms = now - last; last = now; if (ms <= 0) return; step(min(.05, ms / 1000)); renderer.info.reset(); renderFrame(); watchSpeed(ms); }

function begin(withTour, pointer) {
  if (ui.started || body.classList.contains('loading')) return; ui.started = true; body.classList.remove('intro'); if ($('withSound').checked) toggleSound(true); else toggleSound(false); canvas.focus({ preventScroll: true });
  view.t = calm.matches ? 1 : 0; view.s = withTour ? 8 : 2.8; if (withTour) startTour(0); else { hud.note('yard', true); (ui.seen ||= new Set()).add('yard'); const q = PLACES[0]; if (pointer !== 'link') calm.matches ? placeVisitor(q.p, q.yaw, q.pitch) : glideTo(q.p, q.yaw, q.pitch); if (pointer === 'touch' || pointer === 'pen') touchMode(); else if (pointer === 'mouse') holdMouse(); }
}
const kind = (e) => e.pointerType || (matchMedia('(pointer:coarse)').matches ? 'touch' : 'mouse'); $('explore').addEventListener('click', (e) => begin(false, kind(e))); $('guided').addEventListener('click', (e) => begin(true, kind(e)));
addEventListener('resize', () => { if (post.rt) resize(); });
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); hud.say('The graphics chip has dropped the picture. Please reload the page.', 1e6); });
const openHash = () => { const id = location.hash.slice(1); if (id === 'section') { if (ui.started) enterSection(); return id; } return PLACES.some(q => q.id === id) ? (ui.started && goTo(id), id) : ''; }; addEventListener('hashchange', openHash);

// ---- build the mine step by step so that the page stays alive and shows how far it is
const breathe = () => new Promise((r) => { let d = false; const f = () => { if (!d) { d = true; r(); } }; requestAnimationFrame(() => setTimeout(f)); setTimeout(f, 150); });
async function boot() {
  const bar = $('load').querySelector('i'), show = (f, t) => { bar.style.width = `${round(f * 100)}%`; $('load').setAttribute('aria-valuenow', round(f * 100)); $('loadText').textContent = t; };
  let rested = performance.now(); const mixing = async (f) => { show(.02 + .46 * f, 'Mixing brick, timber and coal'); if (performance.now() - rested > 60) { await breathe(); rested = performance.now(); } };
  const jobs = [['Mixing brick, timber and coal', () => initMaterials(renderer, small ? 512 : 1024, mixing)], ['Raising the headgear', buildPithead], ['Laying out the land', buildLand], ['Hanging the cages', () => { buildWinder(); winder.bell = ringBell; poseWinder(); }], ['Sinking the shaft', buildShaft], ['Opening the 100-yard level', buildLevel1], ['Opening the 200-yard level', buildLevel2], ['Driving the roads to the coal', buildLevel3], ['Setting out the coal face', () => { buildFace(); stepFace(0, 0); stepTrain(0); buildSection(); }],
    ['Putting up signs and lamps', () => { buildSigns(); for (const [k, g] of G.signs) addMesh(g, MAT.sign, world[k] || scene); const lb = bakeLamps(); scene.add(lb.mesh); world.surface.traverse((o) => { if (['grass', 'scrub', 'land'].includes(o.name)) leaves.push(o); }); renderShadow(); }]];
  await Promise.race([document.fonts?.load ? Promise.all(['700 20px Cabin', '400 20px Cabin'].map(f => document.fonts.load(f))) : 0, new Promise(r => setTimeout(r, 1500))]).catch(() => { });
  for (let i = 0; i < jobs.length; i++) { show(i ? .48 + .18 * i / jobs.length : .02, jobs[i][0]); await breathe(); await jobs[i][1](); }
  if (small) post.samples = 2; resize(); try { $('withSound').checked = localStorage.getItem('mine-sound') !== '0'; } catch { }
  // compile every shader before the first picture, in the background where the browser can do that
  const lit = (f) => show(.66 + .28 * f, 'Lighting the lamps'); lit(0); await breathe(); renderer.setRenderTarget(post.rt); renderer.compile(scene, camera); 
  if (waits(renderer)) await programsReady(renderer, lit); else { const P = renderer.info.programs; for (let n = 0; n < P.length; n++) { P[n].getUniforms(); lit((n + 1) / P.length); await breathe(); } }
  show(.95, 'Opening the gates'); await breathe(); SECTION.on = true; setScene(0, ZONES.yard, true); aimCamera(0); renderFrame(); SECTION.on = false; await breathe();      // draws everything once, so that nothing stutters later
  placeVisitor(PHOTO.p, PHOTO.yaw, PHOTO.pitch); setScene(0, ZONES.yard, true); aimCamera(0); stepFade(0); step(0); renderFrame(); show(1, 'Ready'); await breathe();
  body.classList.remove('loading'); body.classList.add('intro'); last = performance.now(); requestAnimationFrame(loop); const h = openHash(); if (h) { begin(false, 'link'); if (h === 'section') enterSection(); else goTo(h); }
}
const PHOTO = { p: [-9.49, 5.13, 50.32], yaw: .378, pitch: .139 };        // where the reference photograph was taken from
window.mine = { THREE, camera, scene, renderer, post, U, world, PH, renderFrame, resizePost, renderShadow, lamps, solids, signs, SKY, winder, poseWinder, airs, airAt, FACE, stepFace, stepTrain, train, me, ui, hud, tour, TOUR, PLACES, SECTION, quality, fade, glide, step, setScene, aimCamera, goTo, rideTo, startTour, stopTour, nextShot, zoneAt, moveVisitor, keys, begin, cageOffers, sound, resize, inRock, landY, openShot, pathOf, pathAt, enterSection, leaveSection, ZONES };
boot().catch((e) => { console.error(e); const b = $('broken'); b.hidden = false; b.textContent = 'The mine could not be built in this browser. Please try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration switched on.'; $('load').hidden = true; });
