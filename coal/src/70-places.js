// ===================================================================
// What there is to see: places to jump to, notes for each part of the
// mine, and the guided tour
// ===================================================================
const lookFrom = (p, l) => ({ yaw: atan2(l[0] - p[0], p[2] - l[2]), pitch: atan2(l[1] - p[1], hypot(l[0] - p[0], l[2] - p[2])) });
// wherever the cutter is at work: a few steps behind it on the side of the main gate, just past a lamp
function behindCutter() {
  const lamp = FACE_Z0 - FACE.lamp0 - .8, n = floor((lamp - FACE.z - 5) / FACE.lampGap), p = [102.35, FACE_Y + .66, n < 0 ? min(FACE_Z0 - .8, FACE.z + 5.2) : lamp - n * FACE.lampGap];
  return { p, ...lookFrom(p, [103.2, FACE_Y + .50, FACE.z]) };
}
const PLACES = [
  { id: 'pithead', key: '1', name: 'Pithead', sub: 'Headgear, heapstead, gangway', p: [-10.5, 6.4, 27], l: [7.4, 8.2, -1] },
  { id: 'headgear', key: '2', name: 'Headgear', sub: 'The two winding wheels', p: [-3.9, 18.9, 7.2], l: [2.2, 16.7, -.4] },
  { id: 'engine-house', key: '3', name: 'Winding engine house', sub: 'Drum, motor, depth dial', p: [28.2, 7.3, 1.7], l: [19.4, 5.3, -1.6] },
  { id: 'pit-top', key: '4', name: 'Pit top', sub: 'Where you board the cage', p: [6.3, 1.75, .95], l: [0, 1.45, .6] },
  { id: 'old-workings', key: '5', name: 'Old workings', sub: '100 yards down', p: [9.6, LEVEL_Y[1] + 1.5, .5], l: [22, LEVEL_Y[1] + 1.1, -.2] },
  { id: 'stables', name: 'Stables', sub: '100 yards down', p: [-8.6, LEVEL_Y[1] + 1.8, -1.2], l: [-21, LEVEL_Y[1] + 1.2, 1.1] },
  { id: 'haulage-road', key: '6', name: 'Haulage road', sub: '200 yards down', p: [10.4, LEVEL_Y[2] + 1.8, 1.0], l: [30, LEVEL_Y[2] + 1.3, -.2] },
  { id: 'pump-house', name: 'Pump house', sub: '200 yards down', p: [-24.4, LEVEL_Y[2] + 1.9, 4.6], l: [-29.6, LEVEL_Y[2] + 1.1, 7.6] },
  { id: 'pit-bottom', key: '7', name: 'Pit bottom', sub: '300 yards down', p: [15.5, LEVEL_Y[3] + 1.85, .1], l: [0, LEVEL_Y[3] + 1.55, -.05] },
  { id: 'main-gate', key: '8', name: 'Main gate', sub: 'Loading point and conveyor', p: [33.6, LEVEL_Y[3] + 1.9, .9], l: [43, LEVEL_Y[3] + 1.75, -.75] },
  { id: 'coal-face', key: '9', name: 'Coal face', sub: '200 yards long, 3 ft 6 in high', p: [102.35, FACE_Y + .66, -5.2], l: [103.2, FACE_Y + .50, -11], at: behindCutter },
  { id: 'face-entrance', name: 'Entrance to the face', sub: 'Corner of the main gate', p: [99.0, LEVEL_Y[3] + 1.75, .9], l: [102.7, LEVEL_Y[3] + .95, -4.2] },
  { id: 'tail-gate', name: 'Tail gate', sub: 'Far end of the face', p: [96.6, LEVEL_Y[3] + 1.5, TAIL_Z - .7], l: [103.2, LEVEL_Y[3] + .95, FACE_Z1 + 3.4] },
];
for (const q of PLACES) Object.assign(q, lookFrom(q.p, q.l));

const NOTES = {
  yard: ['Pithead', 'A brick heapstead carries the headgear. The long stay with the staircase leads towards the winding engine house. Fly in by the front door to reach the cage, or over the gangway into the engine house.'],
  sky: ['Above the pithead', 'From up here you can see how the ropes run from the engine house, over the wheels and down into the shaft.'],
  gear: ['Headgear', 'Two wheels, each nearly eleven feet across, carry the ropes from the winding drum over the shaft.'],
  bank: ['Pit top', 'The bank, where miners step into the cage. One cage stands here while the other waits at the pit bottom.'],
  engine: ['Winding engine house', 'One drum works both cages: as one rope winds on, the other pays out. The dial shows how deep the front cage is.'],
  shaft: ['Shaft', 'Brick lined and 16 feet across. Steel guides keep the cages from swinging, and boards mark the depth every 25 yards.'],
  L1: ['Old workings', 'Coal was cut by hand here. Pillars of coal were left standing to hold the roof, with timber props between them.'],
  stable: ['Stables', 'Pit ponies lived underground and pulled the tubs. Each had a stall with its name above it.'],
  L2: ['Haulage road', 'A small locomotive pulls coal tubs along the steel-arched road.'],
  pump: ['Pump house', 'Water from the mine collects in the lodge across the road. These two pumps lift it up the shaft.'],
  inset: ['Shaft landing', 'The brick-lined opening where the cage stops at this level.'],
  bottom: ['Pit bottom', 'Full tubs are pushed into the cage and empty ones taken out. Follow the green sign to reach the coal face.'],
  load: ['Loading point', 'The conveyor from the face ends here and fills the tubs.'],
  gate: ['Main gate', 'The road to the face. The belt carries coal out; fresh air and power go in. The coal face opens on the left, at the far end.'],
  ret: ['Return airway', 'Used air leaves the face along this road. A pair of doors keeps it apart from the fresh air at the pit bottom.'],
  tail: ['Tail gate', 'The road at the far end of the face.'],
  face: ['Coal face', '200 yards long and 3 feet 6 inches from floor to roof. {n} hydraulic chocks hold the roof while the cutter shears the coal onto a steel conveyor.'],
  section: ['The whole mine', 'Drag to turn it, {zoom} to zoom. Choose a label to go there.'],
  rock: ['Inside solid rock', 'You are flying through the ground. Head for a lit road, or press G to go back.'],
};

// guided tour: each shot is a camera path [x,y,z, look x,y,z] or a ride in the front cage
const TOUR = (() => {
  const L = LEVEL_Y, a = (y, ...k) => k.map(q => [q[0], y + q[1], q[2], q[3], y + q[4], q[5]]);
  return [
    { t: 'Pithead', s: 11, k: [[-9.49, 5.13, 50.32, 7, 10.5, 2], [-9, 6.3, 38, 6, 9.5, 0], [-9.5, 9, 24, 4.5, 11, 0]], n: 'The brick heapstead carries the headgear, a long stay braces it against the pull of the ropes, and the winding engine house stands on the right.' },
    { t: 'Headgear', s: 10, k: [[-7.5, 14.5, 13, 1.6, 16, 0], [-4.4, 18.4, 8, 1.8, 17, 0], [1.6, 20.3, 7.4, 2.2, 16.8, -.3]], n: 'Two wheels, each nearly eleven feet across, carry the ropes from the winding drum over the shaft.' },
    { t: 'Winding engine house', s: 11, k: [[28.6, 7.6, 1.9, 19, 5.4, -1.5], [27.2, 6.7, 1.3, 20.2, 5.6, -1.6], [25.6, 6.45, .5, 22.4, 6.2, -1.2]], n: 'One drum works both cages: as one rope winds on, the other pays out. The dial tells the winder how deep the front cage is.' },
    { t: 'Pit top', s: 7, k: [[7.2, 1.8, 1.15, 0, 1.6, .7], [3.4, 1.6, .85, 0, 1.45, .8]], cage: 0, n: 'Miners step into the cage here. Three raps on the bell mean that people are riding.' },
    { t: 'Riding down', ride: [0, 1], n: 'The shaft is brick lined and 16 feet across. Boards on the wall mark the depth every 25 yards.' },
    { t: 'Old workings', s: 15, k: a(L[1], [2.6, 1.55, .7, 14, 1.3, 0], [13, 1.45, .3, 25, 1.2, .2], [22, 1.4, 1.2, 25, 1.1, 10], [23.6, 1.4, 11, 24.4, .9, 24]), n: '100 yards down, coal was cut by hand. Pillars of coal were left to hold the roof, with timber props between them. The lamps are flame safety lamps.' },
    { t: 'Stables', s: 9, k: a(L[1], [-6.6, 1.75, -.9, -18, 1.3, .6], [-15.5, 1.65, -1.5, -20.5, 1.25, 2.2]), n: 'Pit ponies lived underground and pulled the tubs. Each had a stall with its name above it.' },
    { t: 'Riding down', ride: [1, 2], aside: true, n: 'Look left: halfway down the shaft, the other cage rushes past on its way up.' },
    { t: 'Haulage road', s: 9, k: a(L[2], [6, 1.8, 1.0, 24, 1.4, -.1], [25, 1.85, 1.15, 44, 1.2, -.2]), n: '200 yards down, a small locomotive pulls coal tubs along a road held open by steel arches.' },
    { t: 'Pump house', s: 7, k: a(L[2], [-25, 1.7, 2.6, -27.6, 1.3, 7], [-24.2, 1.95, 5.2, -29.8, 1.1, 7.5]), n: 'Water seeps in all the time. It collects in a lodge across the road, and these pumps lift it up the shaft.' },
    { t: 'Riding down', ride: [2, 3], n: 'The last hundred yards to the pit bottom.' },
    { t: 'Pit bottom', s: 9, k: a(L[3], [3, 1.7, .1, 16, 1.6, 0], [17, 1.85, .05, 34, 1.75, -.1]), n: '300 yards down. Full tubs wait on one side to go up; empty ones come back on the other.' },
    { t: 'Loading point', s: 7, k: a(L[3], [32.4, 1.95, .9, 40.5, 1.85, -.8], [37.2, 1.9, .95, 40.4, 1.8, -1.0]), n: 'The conveyor from the coal face ends here and fills the tubs.' },
    { t: 'Main gate', s: 11, k: a(L[3], [50, 1.8, .55, 70, 1.35, -.6], [84, 1.8, -.15, 98, 1.3, -1.0], [98.2, 1.7, .35, 102.7, 1.0, -4]), n: 'The road to the face. The belt carries coal out; fresh air and power go in.' },
    { t: 'Coal face', s: 38, k: a(FACE_Y, [100.4, 1.05, -.3, 102.4, .55, -5], [102.16, .64, -3.0, 103.0, .55, -12], [102.2, .62, -30, 103.3, .52, -44], [102.2, .62, -95, 103.3, .52, -108], [102.2, .62, -150, 103.3, .52, -164], [102.12, .62, -181, 102.2, .6, -192]), n: '200 yards long and only 3 feet 6 inches high. {n} hydraulic chocks hold the roof. The cutter shears the coal onto the conveyor, and everything moves forward behind it.' },
    { t: 'The whole mine', section: true, s: 16, n: 'And this is where you have been: one shaft, three levels, and the coal face at the far end of the deepest one.' },
  ];
})();

// smooth path through keys, constant speed
function pathOf(keys) { const w = [0]; for (let i = 1; i < keys.length; i++) w.push(w[i - 1] + .5 + hypot(keys[i][0] - keys[i - 1][0], keys[i][1] - keys[i - 1][1], keys[i][2] - keys[i - 1][2])); return { keys, w, L: w.at(-1) }; }
function pathAt(P, u) {
  const { keys: K, w } = P, s = clamp(u, 0, 1) * P.L, n = K.length; if (n < 2) return K[0]; let i = 1; while (i < n - 1 && w[i] < s) i++; const h = w[i] - w[i - 1], t = (s - w[i - 1]) / h, t2 = t * t, t3 = t2 * t;
  const slope = (j, q) => j <= 0 ? (K[1][q] - K[0][q]) / (w[1] - w[0]) : j >= n - 1 ? (K[n - 1][q] - K[n - 2][q]) / (w[n - 1] - w[n - 2]) : (K[j + 1][q] - K[j - 1][q]) / (w[j + 1] - w[j - 1]);
  return K[0].map((_, q) => (2 * t3 - 3 * t2 + 1) * K[i - 1][q] + (t3 - 2 * t2 + t) * h * slope(i - 1, q) + (3 * t2 - 2 * t3) * K[i][q] + (t3 - t2) * h * slope(i, q));
}
const softEnds = (u) => { const a = .12; u = clamp(u, 0, 1); const v = 1 / (1 - a); return u < a ? v * u * u / (2 * a) : u > 1 - a ? 1 - v * (1 - u) * (1 - u) / (2 * a) : v * (u - a / 2); };
