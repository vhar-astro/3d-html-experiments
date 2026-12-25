// ===================================================================
// Renderer, sky, sun shadow, post processing
// ===================================================================
const canvas = document.getElementById('view');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' }); } catch (e) {
  const b = document.getElementById('broken'); b.hidden = false; b.textContent = 'This page draws in 3D and needs WebGL 2, which this browser does not offer or has switched off. Please turn on hardware acceleration or try another browser.'; document.getElementById('load').hidden = true; throw e;
}
renderer.autoClear = false; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
const scene = new THREE.Scene(); scene.matrixWorldAutoUpdate = true;
const camera = new THREE.PerspectiveCamera(68, 1, 0.07, 7000); camera.rotation.order = 'YXZ';

// ---- sky: gradient, thin cirrus streaks and a few low puffs, like the reference photo
const SKY = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  uniforms: { ...U, uInv: { value: new THREE.Matrix4() }, uDeep: { value: 0 } }, depthWrite: false, depthFunc: THREE.LessEqualDepth,
  vertexShader: 'varying vec2 q; void main(){ q=position.xy; gl_Position=vec4(position.xy,1.,1.); }',
  fragmentShader: /* glsl */`varying vec2 q; uniform mat4 uInv; uniform sampler2D tNoise; uniform vec3 uSun; uniform float uTime, uDeep;
  void main(){
    vec4 f=uInv*vec4(q,1.,1.); vec3 d=normalize(f.xyz/f.w-cameraPosition); float h=max(d.y,0.);
    vec3 c=mix(vec3(.560,.700,.880),vec3(.250,.500,.960),smoothstep(0.,.24,h)); c=mix(c,vec3(.125,.310,.800),smoothstep(.16,.85,h));
    float mu=max(dot(d,uSun),0.); c+=vec3(1.,.86,.66)*(.10*pow(mu,8.)+.22*pow(mu,90.)); c+=vec3(1.,.95,.85)*60.*smoothstep(.99985,.99995,mu);
    vec2 p=d.xz/(h+.16); float t=uTime*.00035;
    vec2 r=vec2(p.x*.86-p.y*.50,p.x*.50+p.y*.86); vec4 a=texture2D(tNoise,vec2(r.x*.060+t,r.y*.27)), b=texture2D(tNoise,vec2(r.x*.19-t,r.y*.55+.4)+a.xy*.10), e=texture2D(tNoise,r*.045+.7);
    float ci=smoothstep(.46,.92,a.x*.52+b.y*.40+e.x*.22)*smoothstep(.005,.10,h); c=mix(c,vec3(.92,.98,1.08),ci*.66);
    vec4 u=texture2D(tNoise,vec2(atan(d.x,-d.z)*.42+t,h*2.6)), w=texture2D(tNoise,vec2(atan(d.x,-d.z)*1.7,h*7.)); float cu=smoothstep(.60,.72,u.x*.72+w.y*.30)*smoothstep(.015,.05,h)*smoothstep(.30,.14,h); c=mix(c,vec3(1.06,1.05,1.09)*(.80+.25*w.x),cu*.75);
    if(d.y<0.) c=mix(c,vec3(.30,.33,.33),smoothstep(0.,-.06,d.y));
    vec2 v=q*vec2(1.2,1.); vec3 deep=mix(vec3(.030,.034,.040),vec3(.0075,.0085,.0105),smoothstep(.1,1.5,length(v)));
    gl_FragColor=vec4(mix(c,deep,uDeep),1.); }` }));
SKY.frustumCulled = false; SKY.renderOrder = 10; scene.add(SKY);

// ---- sun shadow: one 4096 map over the pithead, redrawn only when something there moved
const sunCam = new THREE.OrthographicCamera(-44, 40, 34, -34, 1, 170);
let shadowRT = null;
const shadowMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.6, polygonOffsetUnits: 5 });
function renderShadow() {
  if (!shadowRT) {
    const dt = new THREE.DepthTexture(4096, 4096, THREE.UnsignedIntType); dt.compareFunction = THREE.LessEqualCompare; dt.minFilter = dt.magFilter = THREE.LinearFilter;
    shadowRT = new THREE.WebGLRenderTarget(4096, 4096, { depthTexture: dt, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false });
    sunCam.position.copy(U.uSun.value).multiplyScalar(80).add(new THREE.Vector3(5, 6, -4)); sunCam.lookAt(5, 6, -4); sunCam.updateMatrixWorld(); sunCam.updateProjectionMatrix(); sunCam.layers.set(1);
    U.uShadowM.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(sunCam.projectionMatrix).multiply(sunCam.matrixWorldInverse);
  }
  const prev = renderer.getRenderTarget(); U.tShadow.value = null; U.uShadowOn.value = 0;
  scene.overrideMaterial = shadowMat; renderer.setRenderTarget(shadowRT); renderer.clear(); renderer.render(scene, sunCam); scene.overrideMaterial = null; renderer.setRenderTarget(prev);
  U.tShadow.value = shadowRT.depthTexture; U.uShadowOn.value = 1;
}
const castShadow = (o) => { o.traverse(c => c.layers.enable(1)); return o; };

// ---- post processing
const FS_VS = 'varying vec2 vq; void main(){ vq=uv; gl_Position=vec4(position.xy,0.,1.); }';
const fsMat = (fs, u) => new THREE.ShaderMaterial({ vertexShader: FS_VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
const post = {
  quad: new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), sc: new THREE.Scene(), cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), w: 0, h: 0, bloom: [], samples: 4, ao: true,
  exposure: 1, vignette: 1,
};
post.quad.frustumCulled = false; post.sc.add(post.quad);
const HF = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false };
const aoMat = fsMat(/* glsl */`precision highp float; varying vec2 vq; uniform highp sampler2D tD; uniform vec2 px; uniform vec4 pr; uniform float R;   // px = size of the depth buffer
float lz(ivec2 c){ return pr.w/(texelFetch(tD,clamp(c,ivec2(0),ivec2(px)-1),0).x*2.-1.+pr.z); }
vec3 vp(ivec2 c, float z){ return vec3(((vec2(c)+.5)/px*2.-1.)*pr.xy*z,-z); }
void main(){ ivec2 c=ivec2(gl_FragCoord.xy)*2; float z=lz(c); if(z>90.){ gl_FragColor=vec4(1.,z,0.,1.); return; } vec3 P=vp(c,z);
 const ivec2 X=ivec2(1,0), Y=ivec2(0,1); float zl=lz(c-X), zr=lz(c+X), zd=lz(c-Y), zu=lz(c+Y);
 vec3 dx=abs(zl-z)<abs(zr-z)?P-vp(c-X,zl):vp(c+X,zr)-P, dy=abs(zd-z)<abs(zu-z)?P-vp(c-Y,zd):vp(c+Y,zu)-P; vec3 n=normalize(cross(dx,dy));
 float rs=clamp(R/(z*pr.y*2.),.004,.12)*px.y; float a0=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))*6.28318; float o=0.;
 for(int i=0;i<11;i++){ float f=(float(i)+.6)/11.; float a=a0+float(i)*2.39996; ivec2 u=c+ivec2(vec2(cos(a),sin(a))*rs*f+.5); float s=lz(u); vec3 v=vp(u,s)-P; float d2=dot(v,v); float g=dot(v,n)-.012*z*.12-.004; o+=max(g,0.)/(d2+.010)*step(d2,R*R*1.7)*R; }
 float ao=clamp(1.-o*.24,0.,1.); gl_FragColor=vec4(mix(pow(ao,1.4),1.,smoothstep(50.,90.,z)),z,0.,1.); }`,
  { tD: { value: null }, px: { value: new THREE.Vector2() }, pr: { value: new THREE.Vector4() }, R: { value: .55 } });
const aoBlur = fsMat(`precision highp float; varying vec2 vq; uniform highp sampler2D t; uniform vec2 d; void main(){ vec4 c=texture2D(t,vq); float s=c.x, w=1.; for(int i=-2;i<=2;i++){ if(i==0) continue; vec4 q=texture2D(t,vq+d*float(i)); float k=exp(-abs(q.y-c.y)*14./(1.+c.y*.35))*(1.-.18*abs(float(i))); s+=q.x*k; w+=k; } gl_FragColor=vec4(s/w,c.y,0.,1.); }`, { t: { value: null }, d: { value: new THREE.Vector2() } });
const downMat = fsMat(`precision highp float; varying vec2 vq; uniform sampler2D t; uniform vec2 px; uniform float first; vec3 s(vec2 o){ vec3 c=texture2D(t,vq+o*px).rgb; if(first>.5){ float m=max(c.r,max(c.g,c.b)); c*=max(m-1.05,0.)/max(m,1e-4); c=min(c,vec3(14.)); } return c; }
 void main(){ vec3 c=s(vec2(0.))*.25; c+=(s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))*.125; c+=(s(vec2(-2.,0.))+s(vec2(2.,0.))+s(vec2(0.,2.))+s(vec2(0.,-2.)))*.0625; gl_FragColor=vec4(c,1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
const upMat = fsMat(`precision highp float; varying vec2 vq; uniform sampler2D t, tb; uniform vec2 px; uniform float k; void main(){ vec3 c=vec3(0.); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ float w=(x==0?2.:1.)*(y==0?2.:1.)/16.; c+=texture2D(t,vq+vec2(x,y)*px).rgb*w; } gl_FragColor=vec4(texture2D(tb,vq).rgb+c*k,1.); }`, { t: { value: null }, tb: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } });
const outMat = fsMat(/* glsl */`precision highp float; varying vec2 vq; uniform sampler2D tC, tB, tA; uniform highp sampler2D tD; uniform float uExp, uVig, uAOk, uT, uFade; uniform vec4 pr; uniform vec2 px;
float aoAt(){ ivec2 s=textureSize(tA,0); vec2 h=vq*vec2(s)-.5; ivec2 b=ivec2(floor(h)); vec2 f=h-vec2(b); float z=pr.w/(texture2D(tD,vq).x*2.-1.+pr.z), a=0., w=1e-4; for(int i=0;i<4;i++){ ivec2 o=ivec2(i&1,i>>1); vec2 q=texelFetch(tA,clamp(b+o,ivec2(0),s-1),0).xy; float k=(o.x==1?f.x:1.-f.x)*(o.y==1?f.y:1.-f.y)*exp(-abs(q.y-z)*24./(.4+z))+1e-4; a+=q.x*k; w+=k; } return a/w; }
vec3 tone(vec3 c){ float x=min(c.r,min(c.g,c.b)), o=x<.08?x-6.25*x*x:.04; c-=o; float p=max(c.r,max(c.g,c.b)); const float s=.76; if(p>=s){ float d=1.-s, np=1.-d*d/(p+d-s); c*=np/p; float g=1.-1./(.15*(p-np)+1.); c=mix(c,vec3(np),g); } return c; }
void main(){ vec3 c=texture2D(tC,vq).rgb; float ao=uAOk>0.?mix(1.,aoAt(),uAOk):1.; c*=ao; c+=texture2D(tB,vq).rgb*.075; c*=uExp;
 vec2 q=vq-.5; c*=1.-uVig*dot(q,q)*.62; c=tone(max(c,0.)); c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
 float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,1.05); c+=(c-.5)*.045*step(.5,uVig);
 float g=fract(sin(dot(gl_FragCoord.xy+fract(uT)*61.,vec2(12.9898,78.233)))*43758.5453)-.5; c+=g*.013; gl_FragColor=vec4(c*uFade,1.); }`,
  { tC: { value: null }, tB: { value: null }, tA: { value: null }, tD: { value: null }, pr: { value: new THREE.Vector4() }, uExp: { value: 1 }, uVig: { value: 1 }, uAOk: { value: 1 }, uT: { value: 0 }, uFade: { value: 1 }, px: { value: new THREE.Vector2() } });

function resizePost(w, h) {
  if (w === post.w && h === post.h && post.rt && post.rt.samples === post.samples) return;
  post.w = w; post.h = h; for (const r of [post.rt, post.aoA, post.aoB, ...post.bloom]) r?.dispose(); post.rt?.depthTexture?.dispose();
  const dt = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
  post.rt = new THREE.WebGLRenderTarget(w, h, { ...HF, depthBuffer: true, depthTexture: dt, samples: post.samples });
  const hw = max(2, w >> 1), hh = max(2, h >> 1), A = { ...HF, format: THREE.RGFormat, minFilter: THREE.LinearFilter };
  post.aoA = new THREE.WebGLRenderTarget(hw, hh, A); post.aoB = new THREE.WebGLRenderTarget(hw, hh, A);
  post.bloom = []; let bw = hw, bh = hh; for (let i = 0; i < 6; i++) { post.bloom.push(new THREE.WebGLRenderTarget(bw, bh, HF)); if (i) post.bloom.push(new THREE.WebGLRenderTarget(bw, bh, HF)); bw = max(2, bw >> 1); bh = max(2, bh >> 1); }
}
const pass = (m, rt) => { post.quad.material = m; renderer.setRenderTarget(rt); renderer.render(post.sc, post.cam); };
function renderFrame() {
  SKY.material.uniforms.uInv.value.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse).invert();
  renderer.setRenderTarget(post.rt); renderer.clear(true, true, false); renderer.render(scene, camera);
  const hw = post.aoA.width, hh = post.aoA.height;
  if (post.ao) {
    const p = camera.projectionMatrix.elements; aoMat.uniforms.tD.value = post.rt.depthTexture; aoMat.uniforms.px.value.set(post.w, post.h);
    // distance from depth: Z = p14 / (z_ndc + p10)
    aoMat.uniforms.pr.value.set(1 / p[0], 1 / p[5], p[10], p[14]); aoMat.uniforms.R.value = post.aoR || .55; pass(aoMat, post.aoA);
    aoBlur.uniforms.t.value = post.aoA.texture; aoBlur.uniforms.d.value.set(1 / hw, 0); pass(aoBlur, post.aoB); aoBlur.uniforms.t.value = post.aoB.texture; aoBlur.uniforms.d.value.set(0, 1 / hh); pass(aoBlur, post.aoA);
  }
  // bloom chain: down 0..5 then up
  const B = post.bloom, D = (i) => i === 0 ? B[0] : B[i * 2 - 1], S = (i) => B[i * 2]; let src = post.rt.texture, sw = post.w, sh = post.h;
  for (let i = 0; i < 6; i++) { downMat.uniforms.t.value = src; downMat.uniforms.px.value.set(1 / sw, 1 / sh); downMat.uniforms.first.value = i ? 0 : 1; pass(downMat, D(i)); src = D(i).texture; sw = D(i).width; sh = D(i).height; }
  for (let i = 4; i >= 1; i--) { upMat.uniforms.t.value = src; upMat.uniforms.tb.value = D(i).texture; upMat.uniforms.px.value.set(1 / sw, 1 / sh); upMat.uniforms.k.value = 1.0; pass(upMat, S(i)); src = S(i).texture; sw = S(i).width; sh = S(i).height; }
  const u = outMat.uniforms; u.tC.value = post.rt.texture; u.tB.value = src; u.tA.value = post.aoA.texture; u.tD.value = post.rt.depthTexture; u.pr.value.copy(aoMat.uniforms.pr.value); u.uExp.value = post.exposure; u.uVig.value = post.vignette; u.uAOk.value = post.ao ? (post.aoK ?? 1) : 0; u.uT.value = U.uTime.value; pass(outMat, null);
}
