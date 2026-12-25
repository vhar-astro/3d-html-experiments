// ===================================================================
// The land around the pithead: grassy bank, fence, dry grass, winter
// scrub and far hills, laid out as in the reference photograph.
// ===================================================================
const fenceZ = (x) => 41.34 - .39 * (clamp(x, -70, 26) + 7.19) - .10 * max(0, x - 26);
function landY(x, z) {
  const s = (z - fenceZ(x)) / 1.073, H = 3.42 + .80 * sstep(-14, 16, x), out = max(abs(x - 11) - 25, abs(z + 6) - 20, 0);
  let y = H * sstep(-21, -2.5, s);
  y += sstep(2, 14, out) * .10 * noise3(x * .35, 4.1, z * .35) + sstep(40, 190, out) * (fbm3(x * .0085, 3.3, z * .0085, 3) * 6 + 2.6);
  const R = hypot(x, z); y += sstep(420, 3400, R) * (58 + 105 * fbm3(x * .00085, 9, z * .00085, 4)); return y;
}
const isYard = (x, z) => { const q = max(abs(x - 11) - 21.5, abs(z - .5) - 11.5) + 1.6 * noise3(x * .16, 1, z * .16); return sstep(2.4, -1.6, q); };

function buildLand() {
  const S = world.surface, g = new Mesher(), P = PH;
  // one warped grid: 0.6 m cells at the pithead, hundreds of metres at the horizon
  const N = 190, warp = (t) => { const a = abs(t); return sign(t) * (a * 46 + 5200 * pow(a, 6.5)); };
  g.set({ layer: 'turf', tint: [1, 1, 1], sky: 1, dirt: 0, lime: 0, glow: 0 }); const m = g.mark(), v0 = g.count;
  g.patch(N, N, (u, v) => { const x = 9 + warp(u * 2 - 1), z = 6 + warp(v * 2 - 1); return [x, landY(x, z), z, x, z]; }, true);
  for (let i = v0; i < g.count; i++) {
    const x = g.pos[i * 3], z = g.pos[i * 3 + 2], R = hypot(x, z); let t = [1, 1, 1];
    if (R > 120) { const c = noise3(floor(x / 170 + noise3(x * .004, 2, z * .004) * .5) * 7.7, 1.3, floor(z / 140 + x * .0007) * 5.9), w = sstep(120, 330, R); t = V.mix(t, c > .25 ? [.72, 1.02, .62] : c > -.2 ? [.92, .86, .72] : [.72, .60, .48], w); }
    g.col.splice(i * 4, 3, ...t); g.aux[i * 4 + 1] = isYard(x, z);
  }
  g.clip(m, (x, y, z) => max(P.hx0 + .2 - x, x - P.hx1 + .2, P.zRear + .2 - z, z - P.zOut + .2));
  const land = addMesh(g, MAT.ground, S); land.name = 'land';

  // ---- iron fence along the top of the bank
  const f = new Mesher(), T = [.040, .044, .046]; f.set({ layer: 'paint', tint: T, sky: 1, dirt: .30, lime: 0, glow: 0 }); const top = [];
  for (let x = -46; x <= 62; x += 1.338) {
    const z = fenceZ(x), y = landY(x, z), j = .02 * sin(x * 7.1), dx = .39 / 1.073 * .03; top.push([x, y, z]);
    f.push().move(x, y, z).rotY(.372).rotZ(j); f.box(-.022, -.1, -.009, .022, 1.14, .009); f.box(-.022, -.1, -.03, -.013, 1.12, .03); f.set({ sky: 1 }); f.tube([[0, 1.13, 0], [.0, 1.17, .012], [0, 1.185, .035]], .012, 5); f.pop();
  }
  for (const h of [.34, .72, 1.08]) { const w = top.map((p, i) => [p[0], p[1] + h + .012 * sin(i * 2.3 + h * 9), p[2]]), pts = []; for (let i = 0; i < w.length - 1; i++) { pts.push(w[i], V.add(V.mix(w[i], w[i + 1], .5), [0, -.012, 0])); } pts.push(w.at(-1)); f.tube(pts, .0125, 6); }
  addMesh(f, MAT.solid, S, false);

  // ---- grass tufts
  const r = rng(4242), tuft = (blades, spread, lean, seed) => {
    const p = [], n = [], q = [], id = [], rr = rng(seed);
    for (let b = 0; b < blades; b++) {
      const a = rr() * TAU, d = sqrt(rr()) * spread, h = .55 + .45 * rr(), bend = lean * (.3 + .9 * rr()), wd = .010 + .010 * rr(), ca = cos(a), sa = sin(a), px = -sa, pz = ca, i0 = p.length / 3, seg = 3, ph = rr();
      for (let k = 0; k <= seg; k++) { const t = k / seg, x = ca * (d + bend * t * t), z = sa * (d + bend * t * t), y = h * (t - .18 * bend * t * t), w = wd * (1 - t * .92); for (const s of k < seg ? [-1, 1] : [0]) { p.push(x + px * w * s, y, z + pz * w * s); n.push(ca * .45, .85, sa * .45); q.push(t, ph); } }
      for (let k = 0; k < seg; k++) { const a0 = i0 + k * 2; k < seg - 1 ? id.push(a0, a0 + 1, a0 + 3, a0, a0 + 3, a0 + 2) : id.push(a0, a0 + 1, a0 + 2); }
    }
    const G2 = new THREE.BufferGeometry(); G2.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); G2.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n), 3)); G2.setAttribute('aBl', new THREE.BufferAttribute(new Float32Array(q), 2)); G2.setIndex(id); G2.computeBoundingSphere(); return G2;
  };
  const grassMat = (dry) => new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...U, uDry: { value: dry } }, vertexShader: /* glsl */`attribute vec2 aBl; varying vec3 vW, vN; varying vec3 vK; uniform float uTime;
    void main(){ vec4 w=modelMatrix*(instanceMatrix*vec4(position,1.)); vec3 o=instanceMatrix[3].xyz; float hgt=length(instanceMatrix[1].xyz); float g=sin(uTime*1.7+o.x*.35+o.z*.22+aBl.y*2.)*.6+sin(uTime*3.9+o.x*1.1+aBl.y*6.)*.25; w.xz+=vec2(.8,.35)*g*aBl.x*aBl.x*.10*hgt; vW=w.xyz; vN=mat3(instanceMatrix)*normal; vK=vec3(aBl.x,aBl.y,fract(o.x*3.71+o.z*5.13)); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`varying vec3 vW, vN, vK; uniform float uDry; ${LIGHT_GLSL}
    void main(){ if(dot(vW.xz-vec2(8.,0.),vW.xz-vec2(8.,0.))>uClipR*uClipR) discard; vec3 N=normalize(vN); vec3 dry=mix(vec3(.52,.36,.155),vec3(.70,.54,.29),vK.y), grn=mix(vec3(.115,.170,.030),vec3(.235,.285,.070),vK.y); float d=clamp(step(.42,vK.z*.6+uDry*.62)+.25*uDry,0.,1.); vec3 a=mix(grn,dry,d); a*=mix(.30,1.12,vK.x)*(.75+.5*fract(vK.z*7.3+vK.y*.37));
      float s=sunShadow(vW,vec3(0.,1.,0.)); vec3 V=normalize(cameraPosition-vW); float tr=.30*pow(max(dot(-V,uSun),0.),3.); vec3 c=a*(uSunCol*s*(.42+.38*max(dot(N,uSun),0.)+tr)+mix(uGnd,uSky,.8)*mix(.35,1.,vK.x)); gl_FragColor=vec4(aerial(c,vW,cameraPosition),1.); }`,
  });
  MAT.grassDry = grassMat(1); MAT.grassMix = grassMat(.35);
  const tall = tuft(17, .13, .42, 1), low = tuft(20, .17, .55, 2), A = [], B = [];
  const bld = (x, z) => (x > P.hx0 - .15 && x < P.ex1 + .2 && z > P.zRear - .15 && z < 3.7 && !(x > 9 && x < 15.8)) || (x > P.ex0 - .2 && x < P.ex1 + .2 && z > P.ez1 - .2 && z < 3.1);
  const put = (L, x, z, h, w = h) => { if (bld(x, z)) return; L.push(mat4(x, landY(x, z) - .03, z, r() * TAU, w, h, w)); };
  for (let i = 0; i < 2300; i++) { const x = mix(-16, 34, pow(r(), .8)), k = sstep(-10, 10, x); if (r() > .22 + .78 * k) continue; put(A, x, fenceZ(x) - .2 + (r() + r() - 1) * 1.6 - .4, (.42 + .55 * r()) * mix(.62, 1, k), .9); }   // tall dead grass on the fence line
  for (let i = 0; i < 3000; i++) { const x = r.range(-26, 40), z = fenceZ(x) - 1 - 15 * pow(r(), 1.5); if (noise3(x * .22, 5, z * .22) > r() * .9 - .35) put(A, x, z, .28 + .45 * r(), .8); }
  for (let i = 0; i < 5200; i++) { const x = r.range(-24, 34), z = fenceZ(x) + r.range(-6, 14); if (hypot(x + 9.49, z - 50.32) > 1.4) put(B, x, z, .10 + .16 * r(), .7); }
  for (let i = 0; i < 2600; i++) { const a = r() * TAU, d = 24 + 60 * r(), x = 10 + cos(a) * d, z = -2 + sin(a) * d * .8; if (isYard(x, z) < .3) put(noise3(x * .1, 8, z * .1) > 0 ? A : B, x, z, .18 + .42 * r(), .9); }
  for (let i = 0; i < 260; i++) { const x = r.range(-5.2, 30), z = r() < .6 ? 3.0 + r() * 1.2 : -9.3 - r() * 1.2; put(A, x, z, .15 + .4 * r(), .7); }   // weeds along the walls
  for (const im of [...addInstances(tall, MAT.grassDry, A, S, { chunk: 14 }), ...addInstances(low, MAT.grassMix, B, S, { chunk: 14 })]) im.name = 'grass';

  // ---- leafless scrub and small trees, drawn once on a canvas, stood up as crossed cards
  const W = 512, c = document.createElement('canvas'); c.width = W * 4; c.height = W * 2; const x2 = c.getContext('2d'); x2.lineCap = 'round';
  for (let k = 0; k < 8; k++) {
    const q = rng(90 + k), ox = (k % 4 + .5) * W, oy = (floor(k / 4) + 1) * W - 3, tree = k >= 6; x2.save(); x2.beginPath(); x2.rect((k % 4) * W + 2, floor(k / 4) * W + 2, W - 4, W - 4); x2.clip();
    const branch = (x, y, a, l, w, d) => {
      const x1 = x + cos(a) * l, y1 = y - sin(a) * l, v = .70 + .5 * q() + (8 - d) * .035, col = [108 * v + 6, 88 * v + 4, 64 * v + 4]; x2.strokeStyle = `rgba(${col.map(round).join()},${d < 3 ? .8 : 1})`; x2.lineWidth = max(.8, w); x2.beginPath(); x2.moveTo(x, y); x2.quadraticCurveTo((x + x1) / 2 + (q() - .5) * l * .25, (y + y1) / 2 + (q() - .5) * l * .25, x1, y1); x2.stroke();
      if (d <= 0) return; const n = d > 5 ? 2 : 2 + (q() > .45 ? 1 : 0); for (let i = 0; i < n; i++) branch(mix(x, x1, i === 0 ? 1 : .55 + .45 * q()), mix(y, y1, i === 0 ? 1 : .55 + .45 * q()), a + (q() - .5) * 1.15 + (PI / 2 - a) * .06, l * (.70 + .18 * q()), w * .66, d - 1);
    };
    if (tree) branch(ox, oy, PI / 2 + (q() - .5) * .12, W * .25, 9, 8); else for (let i = 0; i < 13; i++) branch(ox + (q() - .5) * W * .66, oy, PI / 2 + (i - 6) * .07 + (q() - .5) * .3, W * (.13 + .085 * q()), 3.2, 6);
    x2.restore();
  }
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.anisotropy = 4;
  const card = new THREE.BufferGeometry(), cp = [], cu = [], ci = []; for (let i = 0; i < 3; i++) { const a = i * PI / 3, b = cp.length / 3; for (const [u, v] of [[-.5, 0], [.5, 0], [.5, 1], [-.5, 1]]) { cp.push(cos(a) * u, v, sin(a) * u); cu.push(u + .5, v); } ci.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  card.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cp), 3)); card.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cu), 2)); card.setIndex(ci); card.computeBoundingSphere();
  MAT.scrub = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, alphaToCoverage: true, uniforms: { ...U, t: { value: tx } }, vertexShader: /* glsl */`varying vec3 vW; varying vec2 q; varying vec3 vK; void main(){ vec4 w=instanceMatrix*vec4(position,1.); vW=w.xyz; vec3 o=instanceMatrix[3].xyz; float k=floor(fract(o.x*1.37+o.z*.713)*8.); q=(vec2(mod(k,4.),1.-floor(k/4.))+uv)*vec2(.25,.5); vK=vec3(fract(o.x*.91+o.z*.47),position.y,0.); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`varying vec3 vW; varying vec2 q; varying vec3 vK; uniform sampler2D t; ${LIGHT_GLSL}
    void main(){ if(dot(vW.xz-vec2(8.,0.),vW.xz-vec2(8.,0.))>uClipR*uClipR) discard; vec4 c=texture(t,q); float d=distance(vW,cameraPosition); float a=clamp(c.a*mix(1.1,2.6,smoothstep(20.,160.,d)),0.,1.); if(a<.06) discard; vec3 b=c.rgb*mix(vec3(.86,.90,.86),vec3(1.20,1.02,.80),vK.x); vec3 l=uSunCol*(.30+.40*vK.y)+mix(uGnd,uSky,.6)*(.45+.55*vK.y); gl_FragColor=vec4(aerial(b*l,vW,cameraPosition),a); }`,
  });
  const C = []; for (let i = 0; i < 16000 && C.length < 4200; i++) {
    const a = r() * TAU, d = 30 + 430 * pow(r(), 1.5), x = 6 + cos(a) * d, z = -8 + sin(a) * d, out = max(abs(x - 11) - 25, abs(z + 6) - 20, 0); if (out < 9) continue;
    if (z > fenceZ(x) - 26 && x > -46 && x < 74) continue; if (z > 20 && d < 170) continue;     // keep the viewer's meadow open
    if (noise3(x * .021, 2.2, z * .021) + (x < -20 && z < 22 ? .75 : z < -30 ? .22 : -.05) < r() * .8 - .05) continue;
    const s = (2.8 + 3.0 * r()) * mix(.9, 1.25, sstep(40, 200, d)) * (r() < .06 ? 1.5 : 1); C.push(mat4(x, landY(x, z) - .15, z, r() * TAU, s * (.95 + .4 * r()), s, s * (.95 + .4 * r())));
  }
  for (const im of addInstances(card, MAT.scrub, C, S, { chunk: 120 })) { im.name = 'scrub'; }
}
