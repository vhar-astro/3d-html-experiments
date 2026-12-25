// Self-test for tools/pack.mjs: builds a synthetic recording (2560x1440, 60 fps, 18 s, 6 "dimensions" of 3 s) with a
// deliberate one-frame pop (frame 420, t=7.0 s) and a deliberate hard cut at the crossing t=9 s (frame 540),
// runs pack.mjs and asserts that popscan and the crossing diff see them.
//   node tools/pack-selftest.mjs          18 s tour (3 s per dimension)
//   node tools/pack-selftest.mjs --long   60 s tour (10 s per dimension) - timing check for a real-size recording
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = path.join(root, 'out/tools/synth');
const rec = path.join(base, 'rec');
const stills = path.join(base, 'stills');
const pack = path.join(base, 'pack');
fs.rmSync(base, { recursive: true, force: true });
for (const d of ['frames', 'lossless']) fs.mkdirSync(path.join(rec, d), { recursive: true });
fs.mkdirSync(stills, { recursive: true });
const LONG = process.argv.includes('--long');
const DL = LONG ? 10 : 3; // seconds per dimension
const FPS = 60, DUR = 6 * DL;
const crossings = [1, 2, 3, 4, 5, 6].map((k) => k * DL);
const POP = (crossings[1] + 1) * FPS; // one odd frame one second after crossing 1
const CUT = crossings[2] * FPS; // hard cut exactly at crossing 2
const names = ['crystals', 'robots', 'cells', 'houses', 'bubbles', 'bridges'];
const meta = { fps: FPS, from: 0, to: DUR, w: 2560, h: 1440, frameCount: FPS * DUR, crossings, dims: names };
fs.writeFileSync(path.join(rec, 'meta.json'), JSON.stringify(meta));

// lossless ranges: 4 frames from each default burst time (scaled for 3 s dimensions) + the two frames at each crossing
const ranges = [];
for (let k = 0; k < 6; k++) for (const o of (LONG ? [1.5, 4.0, 6.5, 8.5] : [0.45, 1.2, 1.95, 2.55])) { const n = Math.round((DL * k + o) * FPS); ranges.push([n, n + 3]); }
for (const c of crossings) { const n = Math.round(c * FPS); ranges.push([n - 1, n]); }
const sel = ranges.map(([a, b]) => `between(n,${a},${b})`).join('+');
const t0 = Date.now();
const vf = `testsrc2=size=2560x1440:rate=${FPS}:duration=${DUR},` +
  `hue=h='if(gte(n,${CUT}),180,0)',eq=brightness='if(eq(n,${POP}),0.4,0)':eval=frame,format=yuv444p,split=2[a][b];[b]select='${sel}'[c]`;
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-lavfi', vf.replace(',format=yuv444p,split=2[a][b]', ',format=rgb24,split=2[a][b]'),
  '-map', '[a]', '-q:v', '2', '-start_number', '0', path.join(rec, 'frames/f%05d.jpg'),
  '-map', '[c]', '-fps_mode', 'passthrough', '-frame_pts', '1', path.join(rec, 'lossless/f%05d.png')]);
console.log(`synthetic recording: ${fs.readdirSync(path.join(rec, 'frames')).length} jpg, ${fs.readdirSync(path.join(rec, 'lossless')).length} png in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
names.forEach((n, i) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=2560x1440:rate=1,hue=h=${i * 40}`, '-frames:v', '1', path.join(stills, `${i}_${n}.png`)]));

const t1 = Date.now();
const out = execFileSync('node', [path.join(root, 'tools/pack.mjs'), '--rec', rec, '--stills', stills, '--out', pack], { encoding: 'utf8' });
console.log(out.trim());
console.log(`pack wall time: ${((Date.now() - t1) / 1000).toFixed(1)}s`);

let fail = 0;
const check = (name, ok, d = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${d ? ' ' + d : ''}`); if (!ok) fail++; };
const csv = fs.readFileSync(path.join(pack, 'tour/popscan.csv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split(','));
const flagged = new Set(csv.filter((r) => r[5] === '1').map((r) => +r[0]));
check('popscan flags the pop (frame into it)', flagged.has(POP));
check('popscan flags the pop (frame out of it)', flagged.has(POP + 1));
check('popscan flags the hard cut at crossing c2', flagged.has(CUT));
check('popscan flags nothing else', flagged.size === 3, [...flagged].join(','));
const meanDiff = (f) => +execFileSync('magick', [f, '-colorspace', 'Gray', '-format', '%[fx:mean]', 'info:'], { encoding: 'utf8' });
const dCut = meanDiff(path.join(pack, 'tour/crossings/c2_pair_diff.png'));
const dSmooth = meanDiff(path.join(pack, 'tour/crossings/c0_pair_diff.png'));
check('crossing pair diff shows the cut (c2) and is quiet for a seamless one (c0)', dCut > 0.2 && dCut > 10 * dSmooth, `mean c2=${dCut.toFixed(4)} c0=${dSmooth.toFixed(4)}`);
check('pops folder holds the worst spikes first', fs.readdirSync(path.join(pack, 'tour/pops')).some((f) => f.startsWith('p01_')));
check('README written, no implementation words', fs.existsSync(path.join(pack, 'README.txt')) && !/ffmpeg|magick|imagemagick|x264|webgpu|shader|wgsl/i.test(fs.readFileSync(path.join(pack, 'README.txt'), 'utf8')));
const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames,r_frame_rate,pix_fmt,width,height', '-of', 'json', path.join(pack, 'tour/tour.mp4')], { encoding: 'utf8' })).streams[0];
check(`tour.mp4: ${FPS * DUR} frames, 60 fps, yuv420p, 2560x1440`, probe.nb_read_frames === String(FPS * DUR) && probe.r_frame_rate === '60/1' && probe.pix_fmt === 'yuv420p' && probe.width === 2560 && probe.height === 1440, JSON.stringify(probe));
const head = fs.readFileSync(path.join(pack, 'tour/tour.mp4')).subarray(0, 64).toString('latin1');
check('tour.mp4 faststart (moov before mdat)', head.indexOf('moov') > 0 || fs.readFileSync(path.join(pack, 'tour/tour.mp4')).indexOf('moov') < fs.readFileSync(path.join(pack, 'tour/tour.mp4')).indexOf('mdat'));
// idempotent: second run -> identical file list and identical bytes for deterministic outputs
const listing = () => execFileSync('bash', ['-c', `cd ${pack} && find . -type f ! -name tour.mp4 -print0 | sort -z | xargs -0 md5sum`], { encoding: 'utf8' });
const l1 = listing();
execFileSync('node', [path.join(root, 'tools/pack.mjs'), '--rec', rec, '--stills', stills, '--out', pack], { encoding: 'utf8' });
check('idempotent (second run reproduces every file byte-for-byte)', listing() === l1);
check('approach strip present for c2', ['m60', 'm48', 'm36', 'm24', 'm18', 'm12'].every((o) => fs.existsSync(path.join(pack, `tour/crossings/c2_approach_${o}.jpg`))));
check('README describes the approach frames', /approach_m60/.test(fs.readFileSync(path.join(pack, 'README.txt'), 'utf8')));
// partial recording: frames 400..700 only (contains crossing c2 at frame 540, not c0/c1/c3)
{
  const prec = path.join(base, 'rec_partial');
  fs.rmSync(prec, { recursive: true, force: true });
  for (const d of ['frames', 'lossless']) fs.mkdirSync(path.join(prec, d), { recursive: true });
  fs.writeFileSync(path.join(prec, 'meta.json'), JSON.stringify({ ...meta, from: 400 / FPS, to: 701 / FPS, frameCount: 301 }));
  for (let i = 400; i <= 700; i++) fs.symlinkSync(path.join(rec, 'frames', `f${String(i).padStart(5, '0')}.jpg`), path.join(prec, 'frames', `f${String(i).padStart(5, '0')}.jpg`));
  for (const f of fs.readdirSync(path.join(rec, 'lossless'))) { const n = +f.slice(1, 6); if (n >= 400 && n <= 700) fs.symlinkSync(path.join(rec, 'lossless', f), path.join(prec, 'lossless', f)); }
  let ok = true, msg = '';
  try { execFileSync('node', [path.join(root, 'tools/pack.mjs'), '--rec', prec, '--stills', stills, '--out', path.join(base, 'pack_partial')], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { ok = false; msg = String(e.stderr || e).slice(-300); }
  check('partial recording packs cleanly', ok, msg);
  const cr = ok ? fs.readdirSync(path.join(base, 'pack_partial/tour/crossings')) : [];
  check('partial: only the crossing inside the range is produced (c2)', cr.some((f) => f.startsWith('c2_')) && !cr.some((f) => /^c[0134]_/.test(f)), cr.join(' ').slice(0, 200));
}
console.log(fail ? `FAILED (${fail})` : 'ALL PASSED');
process.exit(fail ? 1 : 0);
