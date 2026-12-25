// ===================================================================
// Lighting data and the one surface shader used by the whole mine
// ===================================================================

// ---- static lamps, found per pixel through a coarse 3D grid (4 nearest per cell)
const lamps = [];           // {p:[x,y,z], c:[r,g,b], r: radius}
const LAMP_WARM = [1.0, 0.83, 0.62], LAMP_COOL = [0.80, 0.93, 1.0], LAMP_FLAME = [1.0, 0.52, 0.18];
function addLamp(x, y, z, color = LAMP_WARM, power = 3.2, radius = 11, glow = 0.55) { lamps.push({ p: [x, y, z], c: color.map(v => v * power), r: radius, glow, tint: color }); }

const GRID = { cell: 3, min: [-54, -291, -198], dim: [60, 106, 77] };

const U = {                 // uniforms shared by reference between all materials
  tAlb: { value: null }, tDet: { value: null }, tNoise: { value: null }, tSign: { value: null },
  tGrid: { value: null }, tLamp: { value: null },
  uGridMin: { value: new THREE.Vector3(...GRID.min) }, uGridInv: { value: 1 / GRID.cell }, uGridDim: { value: new THREE.Vector3(...GRID.dim) },
  uHeadPos: { value: new THREE.Vector3() }, uHeadDir: { value: new THREE.Vector3(0, 0, -1) }, uHeadCol: { value: new THREE.Color(1.0, 0.93, 0.82) }, uHead: { value: 0 },
  uSun: { value: new THREE.Vector3(0.50, 0.52, 0.69).normalize() }, uSunCol: { value: new THREE.Color(1.80, 1.66, 1.45) },
  uSky: { value: new THREE.Color(0.205, 0.275, 0.400) }, uGnd: { value: new THREE.Color(0.205, 0.170, 0.125) },
  tShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 },
  uAirCol: { value: new THREE.Color(0.42, 0.55, 0.74) }, uAirDen: { value: 1 / 2600 },
  uFogCol: { value: new THREE.Color(0.0055, 0.0052, 0.0050) }, uFogDen: { value: 0.012 }, uAmb: { value: 0.006 },
  uSeam: { value: [new THREE.Vector2(LEVEL_Y[1] - 0.05, LEVEL_Y[1] + 2.05), new THREE.Vector2(LEVEL_Y[2] + 1.15, LEVEL_Y[2] + 1.62), new THREE.Vector2(FACE_Y, FACE_Y + FACE_H)] },
  uClipR: { value: 1e6 }, uTime: { value: 0 }, uDyn: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -999, 0, 0)) }, uShearer: { value: new THREE.Vector4(0, 1, 0, 0) },
};

const WORLD_VS = /* glsl */`
attribute vec4 aCol, aAux;
varying vec3 vW, vN, vP; varying vec2 vUv2; varying vec4 vC, vA;
#ifdef FACEWALL
uniform vec4 uShearer;      // x = drum z, y = travel direction (+1/-1), z = length already cut behind it
#endif
void main(){
  vec4 p=vec4(position,1.); vec3 n=normal.xyz; vP=position;
  #ifdef USE_INSTANCING
    mat3 im=mat3(instanceMatrix); n=im*(n/vec3(dot(im[0],im[0]),dot(im[1],im[1]),dot(im[2],im[2]))); p=instanceMatrix*p; vP=position+fract(instanceMatrix[3].xyz*.137)*7.3;
  #endif
  #ifdef FACEWALL           // freshly cut web behind the shearer, closing up where the conveyor has been pushed over
    float s=(p.z-uShearer.x)*-uShearer.y; float web=.58*smoothstep(-.10,.22,s)*(1.-smoothstep(uShearer.z,uShearer.z+14.,s)); p.x+=web*aAux.x; n=normalize(n);
  #endif
  vec4 w=modelMatrix*p; vW=w.xyz; vN=mat3(modelMatrix)*n; vUv2=uv; vC=aCol; vA=aAux;
  gl_Position=projectionMatrix*(viewMatrix*w);
}`;

const LIGHT_GLSL = /* glsl */`
uniform highp usampler3D tGrid; uniform highp sampler2D tLamp; uniform vec3 uGridMin, uGridDim; uniform float uGridInv;
uniform vec3 uHeadPos, uHeadDir, uHeadCol; uniform float uHead; uniform vec4 uDyn[4];   // uDyn: moving lamps on cages, locomotive, coal cutter
uniform vec3 uSun, uSunCol, uSky, uGnd, uAirCol, uFogCol; uniform float uAirDen, uFogDen, uAmb, uClipR, uTime;
uniform highp sampler2DShadow tShadow; uniform mat4 uShadowM; uniform float uShadowOn;
float sunShadow(vec3 P, vec3 n){
  if(uShadowOn<.5) return 1.;
  vec4 q=uShadowM*vec4(P+n*.045,1.); vec3 c=q.xyz; if(any(lessThan(c,vec3(0.)))||any(greaterThan(c,vec3(1.)))) return 1.;
  const float t=1.15/4096.; float s=texture(tShadow,c)*2.;
  s+=texture(tShadow,c+vec3(t,.4*t,0.))+texture(tShadow,c+vec3(-.4*t,t,0.))+texture(tShadow,c+vec3(-t,-.4*t,0.))+texture(tShadow,c+vec3(.4*t,-t,0.)); return s/6.;
}
vec3 aerial(vec3 col, vec3 P, vec3 cam){
  float d=distance(P,cam);
  #if !defined(GROUND)&&!defined(DAY)
  if(P.y<-.6){ float f=exp(-uFogDen*d); return col*f+uFogCol*(1.-f); }
  #endif
  vec3 v=(P-cam)/max(d,.001); float f=exp(-d*uAirDen); return mix(uAirCol*(1.+.25*pow(max(dot(v,uSun),0.),6.)),col,f);
}`;

const WORLD_FS = /* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray tAlb, tDet; uniform sampler2D tNoise, tSign; uniform vec2 uSeam[3]; uniform vec2 uScroll; uniform vec4 uCut;
varying vec3 vW, vN, vP; varying vec2 vUv2; varying vec4 vC, vA;
${LIGHT_GLSL}
float F0of(float l){ return l<1.5?.035:l<2.5?.055:l<3.5?.075:l<8.5?.030:l<9.5?.060:l<12.5?.030:l<13.5?.055:l<14.5?.045:.22; }
void main(){
  #ifdef CUTZ
    if(vW.z<uCut.x||vW.z>uCut.y) discard;
  #endif
  #ifdef CUTX
    if(vW.x<uCut.x||vW.x>uCut.y) discard;
  #endif
  #ifdef GROUND
  if(dot(vW.xz-vec2(8.,0.),vW.xz-vec2(8.,0.))>uClipR*uClipR) discard;
  #endif
  if(vW.y>-.6 && dot(vW.xz-vec2(8.,0.),vW.xz-vec2(8.,0.))>uClipR*uClipR) discard;
  vec3 Ng=normalize(vN); float lay=floor(vC.a*255.+.5); vec3 tint=vC.rgb*vC.rgb*1.5; float sky=vA.x, dirt=vA.y, lime=vA.z, glow=vA.w;
  vec4 al, de; vec3 N;
  vec2 mq=abs(Ng.y)>.7?vP.xz:vec2(vP.x+vP.z,vP.y);
  vec4 n1=texture(tNoise,mq*.071), n2=texture(tNoise,mq*.47+.31);
  #ifdef TRI
    vec3 dx=dFdx(vW), dy=dFdy(vW), an=abs(Ng), w=an*an*an; w*=w; w/=w.x+w.y+w.z;
    float yy=vW.y+(n2.x-.5)*.07, cm=0.; for(int i=0;i<3;i++) cm=max(cm,step(uSeam[i].x,yy)*step(yy,uSeam[i].y));
    float ls=lay>=8.5?lay:mix(8.,9.,cm), lt=Ng.y>0.?10.:mix(11.,9.,cm); if(lay>=8.5) lt=lay; lay=w.y>.5?lt:ls;
    float ks=ls>12.5?.6667:ls>8.5?.5:.25, kt=lt<9.5?.5:lt<10.5?.3333:lt>12.5?.6667:.25;
    al=vec4(0.); de=vec4(0.); vec3 pn=vec3(0.);
    if(w.x>.04){ vec2 q=vW.zy*ks; vec4 a=textureGrad(tAlb,vec3(q,ls),dx.zy*ks,dy.zy*ks), d=textureGrad(tDet,vec3(q,ls),dx.zy*ks,dy.zy*ks); al+=a*w.x; de+=d*w.x; vec2 s=d.xy*2.-1.; pn+=vec3(0.,s.y,s.x)*w.x; }
    if(w.y>.04){ vec2 q=vW.xz*kt; vec4 a=textureGrad(tAlb,vec3(q,lt),dx.xz*kt,dy.xz*kt), d=textureGrad(tDet,vec3(q,lt),dx.xz*kt,dy.xz*kt); al+=a*w.y; de+=d*w.y; vec2 s=d.xy*2.-1.; pn+=vec3(s.x,0.,s.y)*w.y; }
    if(w.z>.04){ vec2 q=vW.xy*ks; vec4 a=textureGrad(tAlb,vec3(q,ls),dx.xy*ks,dy.xy*ks), d=textureGrad(tDet,vec3(q,ls),dx.xy*ks,dy.xy*ks); al+=a*w.z; de+=d*w.z; vec2 s=d.xy*2.-1.; pn+=vec3(s.x,s.y,0.)*w.z; }
    float ws=w.x*step(.04,w.x)+w.y*step(.04,w.y)+w.z*step(.04,w.z); al/=ws; de/=ws; N=normalize(Ng+pn*1.15);
  #else
    vec2 uv=vUv2+uScroll;
    #ifdef SIGN
      vec4 sg=texture(tSign,uv); if(sg.a<.4) discard; al=vec4(sqrt(sg.rgb),.5); de=vec4(.5,.5,.42,1.); al.rgb*=.93+.1*n2.y;
    #else
      al=texture(tAlb,vec3(uv,lay)); de=texture(tDet,vec3(uv,lay));
      #ifdef GROUND         // rough turf breaking into trodden dirt; second, larger sample hides the tiling
        vec2 u2=vec2(uv.y,-uv.x)*.231+.17; vec4 tf=texture(tAlb,vec3(u2,7.)); vec4 bigN=texture(tNoise,vW.xz*.0065), midN=texture(tNoise,vW.xz*.031);
        al=mix(al,tf,.45); vec4 da=texture(tAlb,vec3(uv*1.33,6.)), dd=texture(tDet,vec3(uv*1.33,6.)); float m=smoothstep(.38,.62,dirt+(n2.x-.5)*.55+(al.a-.5)*.3);
        vec3 gcol=al.rgb*mix(vec3(.96,1.,.88),vec3(1.32,1.12,1.02),smoothstep(.35,.65,bigN.x*.5+midN.y*.5)); gcol=mix(gcol,gcol*vec3(.72,.70,.62),smoothstep(.55,.75,midN.x)); al.rgb=mix(gcol,da.rgb,m); de=mix(de,dd,m); dirt=0.;
      #endif
    #endif
    vec2 s=de.xy*2.-1.; vec3 p1=dFdx(vW), p2=dFdy(vW); vec2 t1=dFdx(vUv2), t2=dFdy(vUv2);
    vec3 a2p=cross(p2,Ng), a1p=cross(Ng,p1), T=a2p*t1.x+a1p*t2.x, B=a2p*t1.y+a1p*t2.y; float iv=1./sqrt(max(max(dot(T,T),dot(B,B)),1e-20));
    N=normalize(Ng*max(sqrt(max(1.-dot(s,s),0.)),.25)+(T*s.x+B*s.y)*iv);
  #endif
  vec3 alb=al.rgb*al.rgb*tint; float ro=de.z, cav=de.w;
  // ---- weathering
  alb*=.80+.40*n1.x;
  if(lay>1.5&&lay<2.5){ float st=texture(tNoise,vec2(mq.x*.9,mq.y*.12)).z; float rm=smoothstep(1.-dirt,1.12-dirt,n2.y*.55+n1.y*.25+st*.28); vec3 rc=mix(vec3(.088,.044,.028),vec3(.200,.098,.050),n2.w); alb=mix(alb,rc,rm); ro=mix(ro,.93,rm); float sm=smoothstep(.45,.85,st)*dirt; alb*=1.-.45*sm; }
  else { float dm=smoothstep(.92-dirt,1.62-dirt,n1.y*.42+n2.x*.30+n2.y*.28+(.5-cav)*.12); alb=mix(alb,alb*.26+vec3(.010,.0092,.0085),dm); }
  if(lime>.004){ float lm=smoothstep(1.-lime,1.13-lime,n1.x*.42+n2.y*.46+(al.a-.5)*.24+.06); vec3 lc=vec3(.60,.57,.50)*tint/max(max(tint.r,max(tint.g,tint.b)),.001)*(.72+.34*n2.w); alb=mix(alb,lc*mix(.72,1.,cav),lm*.93); ro=mix(ro,.92,lm); }
  if(vW.y<-1.&&(lay<7.5||lay>13.5)){ float du=smoothstep(.30,.95,Ng.y)*smoothstep(.15,.75,n1.y*.6+n2.x*.45)*.82; alb=mix(alb,vec3(.040,.038,.036),du); ro=mix(ro,.95,du); }   // dust lies on everything flat below ground
  #ifdef WATER
    alb=vec3(.010,.014,.013); ro=.07; vec4 w1=texture(tNoise,vW.xz*.55+uTime*.012), w2=texture(tNoise,vW.xz*1.7-uTime*.02); N=normalize(Ng+vec3(w1.x+w2.y-1.,0.,w1.y+w2.x-1.)*.055); cav=1.;
  #endif
  // ---- lighting, all in world space
  vec3 V=cameraPosition-vW; float vd=length(V); V/=vd; if(dot(Ng,V)<0.) { N=N-2.*dot(N,Ng)*Ng; Ng=-Ng; }
  float nv=max(dot(N,V),.02), f0=F0of(lay); ro=clamp(ro+min(length(fwidth(Ng))*.7,.3),.06,1.); float a=ro*ro, a2=a*a;
  vec3 dif=vec3(0.), spc=vec3(0.), amb=vec3(0.);
  #define LIGHT(L,E) { float nl=dot(N,L); if(nl>0.){ vec3 H=normalize(L+V); float nh=max(dot(N,H),0.), lh=max(dot(L,H),.05); float dn=nh*nh*(a2-1.)+1.; float D=a2/(dn*dn); float F=f0+(1.-f0)*pow(1.-lh,5.); dif+=(E)*nl; spc+=(E)*nl*min(D*F*.25/(lh*lh*(ro+.5)),40.); } }
  #if defined(GROUND)||defined(DAY)
  if(true){
  #else
  if(vW.y>-.35){                                             // daylight
  #endif
    float nls=dot(N,uSun); if(nls>0.){ float sh=sunShadow(vW,Ng); if(sh>0.) LIGHT(uSun,uSunCol*sh) }
    vec3 R=reflect(-V,N); float up=N.y*.5+.5; amb+=sky*mix(uGnd,uSky,up); float fr=(f0+(1.-f0)*pow(1.-nv,5.)*(1.-ro)); spc+=sky*fr*mix(uGnd,uAirCol*.9,smoothstep(-.12,.28,R.y))*(1.-ro*.72);
  }
  vec3 gc=floor((vW+Ng*.03-uGridMin)*uGridInv);
  if(all(greaterThanEqual(gc,vec3(0.)))&&all(lessThan(gc,uGridDim))){
    uvec4 id=texelFetch(tGrid,ivec3(gc),0);
    for(int k=0;k<4;k++){ int i=int(id[k]); if(i==0) break; vec4 q=texelFetch(tLamp,ivec2(i*2,0),0), c=texelFetch(tLamp,ivec2(i*2+1,0),0); vec3 D=q.xyz-vW; float d2=dot(D,D), w=clamp(1.-d2*d2/(q.w*q.w*q.w*q.w),0.,1.); if(w<=0.) continue; w*=w; vec3 L=D*inversesqrt(d2), e=c.rgb*w; LIGHT(L,e/(d2+.10)) amb+=e*(.085/(1.+d2*.16))*(.70-.30*N.y*sign(D.y)); }
  }
  for(int k=0;k<4;k++){ if(uDyn[k].w<=0.) continue; vec3 D=uDyn[k].xyz-vW; float d2=dot(D,D); if(d2>110.) continue; float w=1.-d2/110.; w*=w; vec3 L=D*inversesqrt(d2), e=vec3(1.,.82,.61)*uDyn[k].w*w; LIGHT(L,e/(d2+.12)) amb+=e*(.05/(1.+d2*.2)); }
  if(uHead>.001){ vec3 D=uHeadPos-vW; float d2=dot(D,D); vec3 L=D*inversesqrt(max(d2,1e-6)); float c=dot(-L,uHeadDir); float bm=.25*smoothstep(-.3,.7,c)+.55*smoothstep(.70,.96,c)+1.1*smoothstep(.93,.995,c); vec3 e=uHeadCol*uHead*bm/(1.+d2*.050); LIGHT(L,e) amb+=uHeadCol*uHead*.0045/(1.+d2*.05); }
  amb+=uAmb*(.7+.3*N.y);
  #ifdef TRI
    amb*=sky; dif*=mix(.72,1.,sky);
  #endif
  #ifdef SIGN
    if(vW.y<-1.){ dif/=1.+.34*max(dif.r,max(dif.g,dif.b)); spc*=.15; }        // lettering stays readable right beside a lamp
  #endif
  vec3 col=alb*(dif+amb*cav)+spc*(.35+.65*cav);
  col+=tint*glow*glow*11.;
  gl_FragColor=vec4(aerial(col,vW,cameraPosition),1.);
}`;

function worldMat(defines = {}, own = {}, opt = {}) {
  return new THREE.ShaderMaterial({ vertexShader: WORLD_VS, fragmentShader: WORLD_FS, defines, uniforms: { ...U, uScroll: { value: new THREE.Vector2() }, uCut: { value: new THREE.Vector4(-1e6, 1e6, 0, 0) }, ...own }, ...opt });
}
let MAT = {};   // filled in initMaterials()

// ---- glass: sky reflection over a dusty pane (vA.y = how dusty); premultiplied output
const GLASS_FS = /* glsl */`varying vec3 vW, vN, vP; varying vec2 vUv2; varying vec4 vC, vA; uniform sampler2D tNoise; ${LIGHT_GLSL}
void main(){ if(dot(vW.xz-vec2(8.,0.),vW.xz-vec2(8.,0.))>uClipR*uClipR) discard; vec3 N=normalize(vN), G=N, V=normalize(cameraPosition-vW); if(dot(N,V)<0.) N=-N; float f=.05+.95*pow(1.-max(dot(N,V),0.),5.); vec3 R=reflect(-V,N); vec2 q=vec2(vP.x+vP.z,vP.y); vec4 n=texture(tNoise,q*.31), m=texture(tNoise,q*1.7);
 float ins=gl_FrontFacing?vA.z:1.-vA.z; float k=clamp(vA.y*(.55+.9*n.y*.6+.5*m.x),0.,.97)*mix(1.,.62,ins); float s=abs(dot(N,uSun)); s*=s>0.?sunShadow(vW,dot(G,uSun)>0.?G:-G):0.; vec3 t=vC.rgb*vC.rgb*1.5*(.7+.6*m.y); vec3 lit=uSunCol*s*.55+mix(uGnd,uSky,N.y*.5+.5)*vA.x*.9+uAmb; lit*=mix(1.,7.,ins);
 vec3 sk=mix(uGnd,uAirCol*1.15,smoothstep(-.1,.25,R.y))*vA.x; float g=pow(max(dot(R,uSun),0.),300.)*s; gl_FragColor=vec4(t*lit*k+(sk+uSunCol*g*30.)*f,clamp(k+f,0.,1.)); }`;

// ---- lamp halo: camera facing additive disc
const GLOW_VS = /* glsl */`attribute vec4 aL; attribute vec3 aT; varying vec2 q; varying vec3 vT; varying float vF; uniform float uFogDen;
void main(){ q=position.xy*2.; vT=aT; vec4 c=viewMatrix*vec4(aL.xyz,1.); float d=length(c.xyz); vF=exp(-uFogDen*d)*smoothstep(.25,1.2,d); c.xyz-=normalize(c.xyz)*min(.12,d*.3); c.xy+=position.xy*aL.w*(1.+d*.012); gl_Position=projectionMatrix*c; }`;
const GLOW_FS = /* glsl */`varying vec2 q; varying vec3 vT; varying float vF; void main(){ float r=length(q); if(r>1.) discard; float g=pow(1.-r,3.2)*.42+pow(1.-r,12.)*1.4; gl_FragColor=vec4(vT*g*vF,1.); }`;

async function initMaterials(renderer, texSize, tick) {
  const t = await buildTextures(renderer, texSize, tick);
  U.tAlb.value = t.albedo; U.tDet.value = t.detail; U.tNoise.value = t.noise;
  MAT.solid = worldMat();
  MAT.two = worldMat({}, {}, { side: THREE.DoubleSide });
  MAT.rock = worldMat({ TRI: 1 });
  MAT.ground = worldMat({ GROUND: 1 });
  MAT.sign = worldMat({ SIGN: 1 });
  MAT.belt = worldMat({}, {}, { side: THREE.DoubleSide });       // moving belts and coal: their uScroll runs
  MAT.flow = worldMat(); MAT.pans = worldMat(); MAT.water = worldMat({ WATER: 1 }); MAT.day = worldMat({ DAY: 1 }, {}, { side: THREE.DoubleSide });
  MAT.faceWall = worldMat({ TRI: 1, FACEWALL: 1 });
  MAT.glass = new THREE.ShaderMaterial({ vertexShader: WORLD_VS, fragmentShader: GLASS_FS, uniforms: { ...U }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  MAT.glow = new THREE.ShaderMaterial({ vertexShader: GLOW_VS, fragmentShader: GLOW_FS, uniforms: { ...U }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
}

// pack the lamp list into the grid + data textures, and make the halo sprites
function bakeLamps() {
  const n = lamps.length, data = new Float32Array((n + 1) * 8);
  lamps.forEach((l, i) => data.set([...l.p, l.r, ...l.c, 0], (i + 1) * 8));
  const tl = new THREE.DataTexture(data, (n + 1) * 2, 1, THREE.RGBAFormat, THREE.FloatType); tl.minFilter = tl.magFilter = THREE.NearestFilter; tl.needsUpdate = true; U.tLamp.value = tl;
  const [X, Y, Z] = GRID.dim, C = GRID.cell, cells = new Uint16Array(X * Y * Z * 4), score = new Float32Array(X * Y * Z * 4); let over = 0;
  lamps.forEach((l, i) => {
    const lo = [0, 1, 2].map(k => max(0, floor((l.p[k] - l.r - GRID.min[k]) / C))), hi = [0, 1, 2].map(k => min(GRID.dim[k] - 1, floor((l.p[k] + l.r - GRID.min[k]) / C)));
    const pw = l.c[0] + l.c[1] + l.c[2];
    for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) {
      const c = [x, y, z].map((v, k) => GRID.min[k] + v * C); let near = 0, mid = 0;
      for (let k = 0; k < 3; k++) { const q = clamp(l.p[k], c[k], c[k] + C) - l.p[k]; near += q * q; const m = c[k] + C / 2 - l.p[k]; mid += m * m; }
      if (near >= l.r * l.r) continue;
      const wn = 1 - near * near / l.r ** 4, s = pw * wn * wn / (mid + 2), o = (x + X * (y + Y * z)) * 4;
      let j = 3; if (s <= score[o + 3]) { if (score[o + 3] > 0) over++; continue; } if (cells[o + 3]) over++;
      while (j > 0 && score[o + j - 1] < s) { score[o + j] = score[o + j - 1]; cells[o + j] = cells[o + j - 1]; j--; } score[o + j] = s; cells[o + j] = i + 1;
    }
  });
  const tg = new THREE.Data3DTexture(cells, X, Y, Z); tg.format = THREE.RGBAIntegerFormat; tg.type = THREE.UnsignedShortType; tg.minFilter = tg.magFilter = THREE.NearestFilter; tg.unpackAlignment = 1; tg.needsUpdate = true; U.tGrid.value = tg;
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const gl = lamps.filter(l => l.glow > 0);
  g.setAttribute('aL', new THREE.InstancedBufferAttribute(new Float32Array(gl.flatMap(l => [...l.p, l.glow * 2])), 4));
  g.setAttribute('aT', new THREE.InstancedBufferAttribute(new Float32Array(gl.flatMap(l => l.tint.map(v => v * min(1.2, .35 + l.glow * .6)))), 3)); g.instanceCount = gl.length;
  const m = new THREE.Mesh(g, MAT.glow); m.frustumCulled = false; m.renderOrder = 20; m.name = 'lamp halos';
  return { mesh: m, crowded: over };
}
