// Which frames pack.mjs needs losslessly. Shared by pack.mjs (consumer) and fly.mjs (producer) so they cannot drift.
// meta = {fps, crossings:[s...], dims:[...]}; first/last = first/last recorded frame index (absolute tour frames).

/** end of dimension k is crossings[k]; dimension 0 starts at 0 */
export const dimStart = (meta, k) => (k === 0 ? 0 : meta.crossings[k - 1]);
export const dimEnd = (meta, k) => meta.crossings[k];

/** default burst times: per dimension at BURST_OFFSETS seconds in (offsets scale down for dimensions shorter than 9 s) */
export const BURST_OFFSETS = [1.5, 4.0, 6.5, 8.5];
export function defaultBurstTimes(meta) {
  const out = [];
  for (let k = 0; k < meta.dims.length; k++) {
    const len = dimEnd(meta, k) - dimStart(meta, k);
    const sc = len >= 9 ? 1 : len / 10;
    for (const o of BURST_OFFSETS) out.push(dimStart(meta, k) + o * sc);
  }
  return out;
}
/** first of the 4 consecutive frames of a burst at tour time bt */
export const burstStart = (bt, fps, first, last) => Math.min(last - 3, Math.max(first, Math.round(bt * fps)));
/** the two frames straddling a crossing at tour time ct */
export function crossingPair(ct, fps, first, last) {
  const c = Math.round(ct * fps);
  const after = Math.min(last, Math.max(first + 1, c));
  return { before: after - 1, after };
}
/** Set of absolute frame indices that must exist as lossless PNG, restricted to [first, last] */
export function losslessFrames(meta, first, last, burstTimes = defaultBurstTimes(meta)) {
  const s = new Set();
  const add = (i) => { if (i >= first && i <= last) s.add(i); };
  for (const bt of burstTimes) { const r = Math.round(bt * meta.fps); if (r < first || r > last - 3) continue; /* out of a partial recording */ const i0 = burstStart(bt, meta.fps, first, last); for (let o = 0; o < 4; o++) add(i0 + o); }
  for (const ct of meta.crossings) { const rc = Math.round(ct * meta.fps); if (rc < first + 1 || rc > last + 1) continue; const p = crossingPair(ct, meta.fps, first, last); add(p.before); add(p.after); }
  return s;
}
