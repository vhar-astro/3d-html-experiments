// ===================================================================
// Section view: the whole mine seen from outside. Rock faces are drawn
// from the inside only, so from out here every road lies open. The
// pithead stands on a cut block of earth that exists only in this view.
// ===================================================================
const SECTION = { on: false, r: 46, group: new THREE.Group(), yaw: .66, el: .36, dist: 424, target: [30, -131, -62], fov: 46, free: null, wide: 360 };
function buildSection() {
  const g = new Mesher(), R = SECTION.r - .03, edge = (a, y) => y + 1.1 * noise3(cos(a) * 5, 2, sin(a) * 5) + .5 * noise3(cos(a) * 17, 6, sin(a) * 17);
  const band = (skin, y0, y1) => { g.set(skin); g.patch(168, 5, (u, v) => { const a = u * TAU, x = 8 + cos(a) * R, z = sin(a) * R, top = landY(x, z), hi = y0 === 0 ? top : edge(a, y0), lo = min(edge(a, y1), hi - .2); return [x, mix(lo, hi, v), z, a * R, mix(lo, hi, v)]; }, true); };
  band({ layer: 'dirt', tint: [.55, .46, .38], sky: 1, dirt: .1, lime: 0, glow: 0 }, 0, -1.6); band({ layer: 'dirt', tint: [1.5, 1.12, .74], sky: 1, dirt: 0 }, -1.6, -5); band({ layer: 'shale', tint: [1.25, 1.2, 1.15], sky: 1, dirt: 0 }, -5, -11);
  g.set({ layer: 'shale', tint: [.8, .78, .75], sky: .8 }); g.patch(96, 10, (u, v) => { const a = u * TAU, x = 8 + cos(a) * R * v, z = sin(a) * R * v; return [x, mix(-13.5, edge(a, -11), v * v) + .8 * noise3(x * .2, 3, z * .2) * (1 - v), z, x, z]; });
  scene.add(SECTION.group); addMesh(g, MAT.day, SECTION.group); SECTION.group.visible = false;
}
