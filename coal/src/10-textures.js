// ===================================================================
// Procedural surface textures, painted by the GPU at load time.
// Two texture arrays share the LAYER indices:
//   albedo : rgb = sqrt(linear colour), a = height 0..1
//   detail : rg = surface slope, b = roughness, a = cavity
// ===================================================================
const GLSL_NOISE = /* glsl */`
uvec3 pcg3(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v; }
vec3 h3(ivec2 p, int s){ return vec3(pcg3(uvec3(uint(p.x),uint(p.y),uint(s))))*(1./4294967295.); }
ivec2 wrap(ivec2 p, ivec2 n){ return ((p%n)+n)%n; }
float gn(vec2 p, ivec2 n, int s){
  ivec2 i=ivec2(floor(p)); vec2 f=p-floor(p), u=f*f*f*(f*(f*6.-15.)+10.);
  vec2 a=h3(wrap(i,n),s).xy*2.-1., b=h3(wrap(i+ivec2(1,0),n),s).xy*2.-1., c=h3(wrap(i+ivec2(0,1),n),s).xy*2.-1., d=h3(wrap(i+ivec2(1,1),n),s).xy*2.-1.;
  return mix(mix(dot(a,f),dot(b,f-vec2(1,0)),u.x),mix(dot(c,f-vec2(0,1)),dot(d,f-vec2(1,1)),u.x),u.y);
}
// tileable fbm in 0..1, base frequency per axis
float fbm(vec2 uv, ivec2 b, int oct, int s){ float a=.5,r=0.; ivec2 f=b; for(int i=0;i<8;i++){ if(i>=oct) break; r+=a*gn(uv*vec2(f),f,s+i*17); a*=.5; f*=2; } return clamp(r*1.25+.5,0.,1.); }
float fbm(vec2 uv, int b, int oct, int s){ return fbm(uv,ivec2(b),oct,s); }
// tileable cells: x=F1 y=F2 zw=cell id ; q = vector to nearest point
vec4 wor(vec2 uv, ivec2 n, int s, float jit, out vec2 q){
  vec2 p=uv*vec2(n); ivec2 i=ivec2(floor(p)); vec2 f=fract(p); float d1=9.,d2=9.; ivec2 id=ivec2(0); q=vec2(0);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ ivec2 o=ivec2(x,y); vec2 r=h3(wrap(i+o,n),s).xy; vec2 v=vec2(o)+mix(vec2(.5),r,jit)-f; float d=dot(v,v); if(d<d1){d2=d1;d1=d;id=wrap(i+o,n);q=v;} else if(d<d2) d2=d; }
  return vec4(sqrt(d1),sqrt(d2),vec2(id));
}
// distance to the border between two cells
float edgeD(vec2 uv, ivec2 n, int s, float jit){
  vec2 p=uv*vec2(n); ivec2 i=ivec2(floor(p)); vec2 f=fract(p); vec2 mr; float md=9.; ivec2 mg=ivec2(0);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ ivec2 o=ivec2(x,y); vec2 v=vec2(o)+mix(vec2(.5),h3(wrap(i+o,n),s).xy,jit)-f; float d=dot(v,v); if(d<md){md=d;mr=v;mg=o;} }
  md=9.; for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ ivec2 o=mg+ivec2(x,y); vec2 v=vec2(o)+mix(vec2(.5),h3(wrap(i+o,n),s).xy,jit)-f; if(dot(mr-v,mr-v)>1e-5) md=min(md,dot(.5*(mr+v),normalize(v-mr))); }
  return md;
}
float sat(float x){ return clamp(x,0.,1.); }
`;

// each painter fills: c linear colour, h height in metres, r roughness, o cavity
const PAINTERS = [
/* 0 brick: English garden wall bond, 24 courses in 1.8 m */`
  float cy=uv.y*24.; int row=int(floor(cy)); float fy=fract(cy); bool hd=(row%4)==3; float n=hd?16.:8.;
  float off=hd?.5:((row%4)==1?.5:0.); float cx=uv.x*n+off; int col=int(floor(cx))%int(n); vec2 sz=vec2(hd?.1125:.225,.075);
  vec2 q=vec2(fract(cx),fy)*sz, d=min(q,sz-q); vec3 k=h3(ivec2(col+(hd?64:0),row),7), k2=h3(ivec2(col+(hd?64:0),row),23);
  float wob=(fbm(uv,48,4,11)-.5)*.007; float e=min(d.x,d.y)+wob; float m=smoothstep(.0035,.0085,e);
  float sp=fbm(uv,90,4,31), st=fbm(uv,ivec2(30,60),4,41), big=fbm(uv,5,3,51);
  vec3 a=vec3(.46,.150,.074), b=vec3(.40,.122,.063), br=vec3(.29,.098,.060), pl=vec3(.19,.082,.062), li=vec3(.54,.222,.118);
  vec3 bc=k.x<.40?a:k.x<.68?b:k.x<.84?li:k.x<.95?br:pl; bc=mix(bc,a,.22);
  bc*=.85+.30*k.y; bc*=.82+.36*st; bc=mix(bc,vec3(.10,.055,.045),smoothstep(.62,.86,sp)*.65); bc=mix(bc,li*1.05,smoothstep(.66,.9,fbm(uv,40,3,61))*.35);
  vec3 mc=mix(vec3(.30,.225,.165),vec3(.17,.125,.10),fbm(uv,24,4,71)); mc*=.8+.4*sp;
  c=mix(mc,bc,m); c*=.90+.2*big;
  float chip=smoothstep(.70,.80,fbm(uv,36,4,81))*smoothstep(.022,.0,min(d.x,d.y));
  h=m*(.0085+(k2.x-.5)*.0030-chip*.006)+(sp-.5)*.0022*m+(st-.5)*.0018+(1.-m)*(fbm(uv,80,3,91)-.5)*.0025;
  r=mix(.96,.86,m); o=mix(.62,1.,smoothstep(-.002,.012,e));`,
/* 1 stone / concrete */`
  float f=fbm(uv,6,6,3), g=fbm(uv,90,3,9), s2=fbm(uv,28,4,17); vec2 q; vec4 w=wor(uv,ivec2(70),5,1.,q);
  float pit=smoothstep(.20,.08,w.x)*step(.72,h3(ivec2(w.zw),3).x);
  float cr=smoothstep(.028,.0,abs(fbm(uv+.03*vec2(s2,f),3,5,77)-.5))*smoothstep(.52,.62,fbm(uv,2,2,78));
  c=vec3(.60,.575,.53)*(.62+.46*f)*(.86+.28*g); c*=1.-.45*pit-.38*cr; h=(f-.5)*.006+(g-.5)*.0018-pit*.0035-cr*.003; r=.90; o=1.-.5*pit-.4*cr;`,
/* 2 painted steel */`
  float f=fbm(uv,ivec2(14,3),5,3), g=fbm(uv,60,3,5), s2=fbm(uv,4,4,6); c=vec3(.93)*(.86+.18*f)*(.93+.12*s2); float dr=smoothstep(.60,.78,fbm(uv,ivec2(34,3),4,9)); c*=1.-.13*dr;
  h=(g-.5)*.0009+(f-.5)*.0009; r=.50+.20*s2+.1*dr; o=1.;`,
/* 3 rusty steel */`
  float f=fbm(uv,7,6,3), g=fbm(uv,40,4,5), k=fbm(uv,3,4,8); vec2 q; vec4 w=wor(uv+.02*vec2(g,f),ivec2(26),5,1.,q); float fl=h3(ivec2(w.zw),1).x;
  c=mix(vec3(.058,.042,.036),vec3(.170,.084,.046),smoothstep(.32,.68,f)); c=mix(c,vec3(.255,.132,.064),smoothstep(.62,.84,g)*.70); c=mix(c,vec3(.052,.050,.052),smoothstep(.55,.75,k)*.7); c*=.72+.5*fl;
  h=(f-.5)*.0035+(g-.5)*.0022+fl*.0011; r=.86-.22*smoothstep(.55,.75,k); o=.86+.14*f;`,
/* 4 timber: grain along u */`
  float w0=fbm(uv,ivec2(2,5),4,3); float ring=fbm(vec2(uv.x,uv.y+.035*w0),ivec2(2,34),5,9), fine=fbm(uv,ivec2(7,190),3,13), ck=fbm(vec2(uv.x,uv.y+.01*w0),ivec2(3,70),4,21);
  vec2 q; vec4 k=wor(uv,ivec2(2,5),31,1.,q); float kn=smoothstep(.16,.05,length(q*vec2(.55,1.)))*step(.62,h3(ivec2(k.zw),7).x);
  c=mix(vec3(.125,.082,.052),vec3(.33,.225,.135),smoothstep(.30,.72,ring)); c=mix(c,vec3(.24,.215,.185),.32*fbm(uv,ivec2(3,8),4,33)); c*=.82+.36*fine; float cr=smoothstep(.71,.77,ck); c*=1.-.72*cr; c=mix(c,vec3(.075,.040,.024),kn*.85);
  h=(ring-.5)*.0036+(fine-.5)*.0014-cr*.0048; r=.86; o=1.-.6*cr;`,
/* 5 roof: corrugated sheets, ribs run along v */`
  float x=uv.x*14.; float s0=.5+.5*cos(x*6.28318); float lap=fract(uv.y+.03*floor(mod(uv.x*2.,2.))*.0); float lp=smoothstep(.012,.0,lap)+smoothstep(.985,1.,lap)*.6;
  float f=fbm(uv,5,6,3), g=fbm(uv,50,3,5), sk=fbm(uv,ivec2(26,2),5,7); c=mix(vec3(.105,.094,.086),vec3(.150,.132,.115),sk); c*=.80+.36*g;
  c=mix(c,vec3(.165,.125,.052),smoothstep(.50,.78,f)*.62); c*=.80+.40*fbm(uv,ivec2(7,1),4,27); c=mix(c,vec3(.080,.085,.045),smoothstep(.62,.84,fbm(uv,9,5,15))*.5); c*=1.-.4*lp; c*=.88+.14*s0;
  h=s0*.020+(g-.5)*.0014-lp*.004; r=.93; o=.72+.28*s0;`,
/* 6 yard dirt and gravel */`
  float f=fbm(uv,4,6,3), g=fbm(uv,42,4,5); vec2 q,q2; vec4 a=wor(uv,ivec2(46),5,1.,q), b=wor(uv,ivec2(110),6,1.,q2); vec3 k=h3(ivec2(a.zw),2), k2=h3(ivec2(b.zw),4);
  float s1=smoothstep(.42,.24,a.x+.10*(g-.5))*step(.55,k.x), s2=smoothstep(.46,.26,b.x)*step(.45,k2.x);
  c=mix(vec3(.118,.092,.064),vec3(.205,.165,.115),f)*(.72+.56*g); c=mix(c,vec3(.24,.22,.19)*(.45+.8*k2.y),s2*.7); c=mix(c,vec3(.27,.245,.21)*(.4+.85*k.y),s1*.85);
  h=(f-.5)*.03+(g-.5)*.008+s1*.011*(1.-a.x)+s2*.0045; r=.95; o=.72+.28*max(s1,g);`,
/* 7 rough turf: layers of short blades lying every way */`
  float f=fbm(uv,3,5,3), p=fbm(uv,9,4,13), g=fbm(uv,64,3,5), top=0., tone=.5;
  for(int l=0;l<4;l++){ int n=25+l*12; vec2 P=uv*float(n); ivec2 i=ivec2(floor(P)); vec2 q=fract(P);
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ ivec2 o=ivec2(x,y), w=wrap(i+o,ivec2(n)); vec3 a=h3(w,l*7+1), b=h3(w,l*7+2); float th=a.z*6.2832, len=.55+.42*b.x; vec2 d=vec2(cos(th),sin(th)), v=q-vec2(o)-a.xy; float t=dot(v,d); if(abs(t)>len) continue; float u=t/len*.5+.5, wd=.095*(1.-.8*u)+.012, s=abs(dot(v,vec2(-d.y,d.x))+(b.z-.5)*.35*u*u); float hh=(.22+.78*u)*(.45+.55*b.y)+float(l)*.05; if(s<wd&&hh>top){ top=hh; tone=b.z*(.7+.3*(1.-s/wd)); } } }
  c=mix(vec3(.040,.046,.016),mix(vec3(.088,.118,.026),vec3(.175,.196,.052),tone),smoothstep(.05,.8,top)); c=mix(c,vec3(.350,.255,.115)*(.45+.75*tone)*(.35+.75*top),smoothstep(.42,.62,f*.62+tone*.38)); c=mix(c,vec3(.085,.060,.035)*(.6+.8*g),smoothstep(.70,.86,p)*.6);
  h=top*.040+(g-.5)*.010; r=.97; o=.48+.52*sat(top);`,
/* 8 shale, bedded: v is vertical */`
  float wv=(fbm(uv,ivec2(3,4),4,3)-.5)*.030; float y=uv.y+wv; float cum=0.,y0=0.,y1=1.; int bed=0; float tot=0.; for(int i=0;i<30;i++) tot+=.35+h3(ivec2(i,0),5).x*h3(ivec2(i,0),5).y*3.2; y=fract(y);
  for(int i=0;i<30;i++){ float t=(.35+h3(ivec2(i,0),5).x*h3(ivec2(i,0),5).y*3.2)/tot; if(y>=cum&&y<cum+t){ bed=i; y0=cum; y1=cum+t; } cum+=t; }
  vec3 k=h3(ivec2(bed,1),9); int nj=5+int(k.x*9.); float jx=uv.x*float(nj)+k.y*7.; int jc=int(floor(jx)); float jf=fract(jx); vec3 kb=h3(ivec2(((jc%nj)+nj)%nj,bed),13);
  float split=.12+.76*kb.z; float side=step(split,jf); vec3 ks=h3(ivec2(((jc%nj)+nj)%nj+(side>.5?40:0),bed),15); float ed=min(min(jf,1.-jf),abs(jf-split))*4./float(nj); float by=min(y-y0,y1-y)*4.;
  float fr=fbm(uv,14,6,21), fn=fbm(uv,ivec2(22,120),4,25); float er=min(ed*.8,by)+(fr-.5)*.030; float joint=smoothstep(.0,.016,er);
  c=mix(vec3(.062,.060,.062),vec3(.135,.128,.122),k.z); c=mix(c,vec3(.175,.112,.066),smoothstep(.80,.92,k.y)*.8); c*=.68+.46*ks.x; c*=.74+.5*fr; c*=.86+.26*fn; c*=.45+.55*joint;
  h=(k.x-.5)*.050+(ks.y-.5)*.048+(fr-.5)*.040+(fn-.5)*.006-(1.-joint)*.020; r=.92; o=.45+.55*joint;`,
/* 9 coal: bright and dull bands, blocky cleat */`
  float wv=(fbm(uv,ivec2(3,3),4,3)-.5)*.020; vec2 p=uv+vec2(wv*.5,wv); vec2 q,q2,q3; vec4 a=wor(p,ivec2(11,19),5,.92,q), b=wor(p,ivec2(29,46),6,.95,q2), e=wor(p,ivec2(80,120),8,1.,q3);
  vec3 k=h3(ivec2(a.zw),2), k2=h3(ivec2(b.zw),4), k3=h3(ivec2(e.zw),6); float bn=fbm(vec2(uv.x,p.y),ivec2(1,17),4,9); float br=smoothstep(.44,.60,bn);
  float ea=edgeD(p,ivec2(11,19),5,.92), eb=edgeD(p,ivec2(29,46),6,.95);
  c=mix(vec3(.040,.0385,.0385),vec3(.020,.020,.0225),br); c*=.62+.75*k.x; c*=.8+.4*k2.x; c+=vec3(.030,.028,.026)*smoothstep(.62,.85,fbm(uv,24,4,31))*(1.-br*.7);
  float tilt=dot(q,(k.yz-.5)*2.)*.050+dot(q2,(k2.yz-.5)*2.)*.017+dot(q3,(k3.yz-.5)*2.)*.0042; h=(k.x-.5)*.040+(k2.x-.5)*.012+tilt-(1.-smoothstep(.0,.07,ea))*.014-(1.-smoothstep(.0,.09,eb))*.005;
  r=mix(.62,.24,br*step(.30,k2.y))+.22*k3.x; o=.40+.60*smoothstep(.0,.10,min(ea,eb*.8));`,
/* 10 mine floor: stone dust, slack coal, small stones */`
  float f=fbm(uv,4,6,3), g=fbm(uv,40,5,5); vec2 q,q2; vec4 a=wor(uv,ivec2(34),5,1.,q), b=wor(uv,ivec2(95),6,1.,q2); vec3 k=h3(ivec2(a.zw),2), k2=h3(ivec2(b.zw),4);
  float s1=smoothstep(.40,.27,a.x+.16*(g-.5))*step(.70,k.x), s2=smoothstep(.44,.26,b.x)*step(.50,k2.x);
  c=mix(vec3(.060,.053,.047),vec3(.128,.114,.100),f)*(.66+.62*g); c=mix(c,mix(vec3(.016),vec3(.14,.13,.12),step(.60,k2.y)),s2*.72); c=mix(c,mix(vec3(.018),vec3(.15,.14,.13),step(.55,k.y)),s1*.9);
  h=(f-.5)*.045+(g-.5)*.010+s1*.017*(1.-a.x)+s2*.0065; r=.93; o=.66+.34*max(s1,g);`,
/* 11 parted slab: roof of the seam, slip planes and cracks */`
  vec2 q; vec2 p=uv+.022*vec2(fbm(uv,5,4,2)-.5,fbm(uv,5,4,4)-.5); vec4 a=wor(p,ivec2(5,4),5,1.,q); vec3 k=h3(ivec2(a.zw),2); float ed=edgeD(p,ivec2(5,4),5,1.); float f=fbm(uv,7,6,3), g=fbm(uv,40,4,5), sl=fbm(uv,ivec2(5,60),3,8);
  c=vec3(.112,.107,.105)*(.62+.5*k.x)*(.68+.60*f)*(.84+.3*g); c=mix(c,vec3(.150,.110,.076),smoothstep(.62,.82,fbm(uv,3,4,12))*.35); float cr=(1.-smoothstep(.0,.026,ed+(g-.5)*.045))*(.35+.65*fbm(uv,6,3,19)); c*=1.-.48*cr;
  h=(k.y-.5)*.050+dot(q,(k.xz-.5))*.020+(f-.5)*.026+(g-.5)*.006+(sl-.5)*.003-cr*.016; r=.90; o=1.-.55*cr;`,
/* 12 conveyor belting */`
  float f=fbm(uv,6,5,3), g=fbm(uv,70,3,5); c=vec3(.030)*(.7+.7*f); c=mix(c,vec3(.085,.078,.070),smoothstep(.50,.80,f)*.55); h=(g-.5)*.0012+.0006*sin(uv.x*6.28318*64.)*sin(uv.y*6.28318*64.); r=.82; o=1.;`,
/* 13 heaped coal lumps */`
  vec2 q,q2,q3; vec4 a=wor(uv,ivec2(17),5,1.,q), b=wor(uv,ivec2(34),6,1.,q2), e=wor(uv,ivec2(90),7,1.,q3); vec3 k=h3(ivec2(a.zw),2), k2=h3(ivec2(b.zw),4), k3=h3(ivec2(e.zw),6);
  float A=k.x*.55+.45-a.x*1.05+dot(q,k.yz-.5)*.9, B=k2.x*.45+.18-b.x*.9+dot(q2,k2.yz-.5)*.7, C=k3.x*.25-.10-e.x*.4; float top=max(A,max(B,C)); bool ia=A>=top-1e-4, ib=!ia&&B>=top-1e-4;
  float v=ia?k.y:ib?k2.y:k3.y*.7; c=vec3(.0160,.0156,.0160)*(.55+1.5*v); float fq=fbm(uv,60,4,9); c+=vec3(.020,.018,.016)*smoothstep(.55,.8,fq); h=top*.060+(fq-.5)*.004; r=(ia?.28+.36*k.z:ib?.34+.36*k2.z:.86); o=smoothstep(-.35,.45,top)*.9+.1;`,
/* 14 quarry tiles */`
  vec2 p=uv*8.; ivec2 i=ivec2(floor(p)); vec2 q=fract(p), d=min(q,1.-q)*.15; float e=min(d.x,d.y); float m=smoothstep(.0025,.0048,e); vec3 k=h3(i,3); float f=fbm(uv,6,5,3), g=fbm(uv,80,3,5);
  vec3 t=mix(vec3(.215,.062,.034),vec3(.150,.046,.030),k.x); t*=.80+.35*f; t*=.92+.16*g; c=mix(vec3(.075,.066,.058),t,m); h=m*.0028+(k.y-.5)*.0009*m+(g-.5)*.0004; r=mix(.92,.34+.3*f,m); o=mix(.7,1.,m);`,
/* 15 checker plate */`
  vec2 p=uv*8.; ivec2 i=ivec2(floor(p)); vec2 q=fract(p)-.5; bool z=((i.x+i.y)&1)==0; vec2 u=z?vec2(q.x+q.y,q.x-q.y):vec2(q.x-q.y,q.x+q.y); u*=.7071; float l=length(vec2(u.x/.40,u.y/.115)); float m=smoothstep(1.06,.80,l); float f=fbm(uv,4,5,3), g=fbm(uv,46,4,5);
  c=vec3(.105,.103,.102)*(.7+.5*f); c=mix(c,vec3(.150,.080,.045),smoothstep(.56,.82,g)*.7); c=mix(c,vec3(.27,.265,.26),m*.75); h=m*.0030+(g-.5)*.0007; r=mix(.72,.34,m)+.12*(g-.5); o=mix(.84,1.,m);`,
];

// where the browser can compile many programs side by side, start them all and wait without blocking the page
const waits = (renderer) => renderer.extensions.has('KHR_parallel_shader_compile');
async function programsReady(renderer, show) { const P = renderer.info.programs, t0 = performance.now(); while (performance.now() - t0 < 60000) { const n = P.filter((q) => q.isReady()).length; show(n / P.length); if (n === P.length) return; await new Promise((r) => setTimeout(r, 40)); } }

// tick(share done) is awaited after every layer so that the page stays alive and shows how far it is
async function buildTextures(renderer, size, tick) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const VS = 'varying vec2 vq; void main(){ vq=uv; gl_Position=vec4(position.xy,0.,1.); }';
  const eqOpt = { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, colorSpace: THREE.NoColorSpace };
  const run = (mat, target, layer = 0) => { quad.material = mat; renderer.setRenderTarget(target, layer); renderer.render(scene, cam); };
  const mk = (fs, uniforms = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });

  const work = new THREE.WebGLRenderTarget(size, size, { ...eqOpt, count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const arr = () => { const t = new THREE.WebGLArrayRenderTarget(size, size, LAYER_COUNT, { ...eqOpt, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true }); t.texture.anisotropy = min(8, renderer.capabilities.getMaxAnisotropy()); return t; };
  const alb = arr(), det = arr();
  const slope = mk(`precision highp float; varying vec2 vq; uniform sampler2D t; uniform float px, metres; void main(){ vec2 e=vec2(px,0.); float a=texture2D(t,vq+e.xy).x-texture2D(t,vq-e.xy).x, b=texture2D(t,vq+e.yx).x-texture2D(t,vq-e.yx).x; vec3 s=texture2D(t,vq).xyz; vec3 n=normalize(vec3(-vec2(a,b)/(2.*px*metres),1.)); gl_FragColor=vec4(n.xy*.5+.5,s.y,s.z); }`, { t: { value: work.textures[0] }, px: { value: 1 / size }, metres: { value: 1 } });

  const copy = mk('precision highp float; varying vec2 vq; uniform sampler2D t; void main(){ gl_FragColor=texture2D(t,vq); }', { t: { value: work.textures[1] } });

  // one program per layer writes relief and colour together
  const paint = PAINTERS.map((src) => Object.assign(mk(`precision highp float; precision highp int; layout(location=0) out vec4 outA; layout(location=1) out vec4 outB; varying vec2 vq; ${GLSL_NOISE} void main(){ vec2 uv=vq; vec3 c=vec3(0); float h=0.,r=.9,o=1.; ${src} outA=vec4(h,clamp(r,.03,1.),clamp(o,0.,1.),1.); outB=vec4(sqrt(clamp(c,0.,1.)),clamp(h*8.+.5,0.,1.)); }`), { glslVersion: THREE.GLSL3 }));
  if (waits(renderer)) { const all = new THREE.Scene(); for (const m of paint) { const q = new THREE.Mesh(quad.geometry, m); q.frustumCulled = false; all.add(q); } renderer.setRenderTarget(work); renderer.compile(all, cam); await programsReady(renderer, (f) => tick(f * .8)); }
  const names = Object.keys(LAYER);
  for (let i = 0; i < LAYER_COUNT; i++) {
    const last = i === LAYER_COUNT - 1;   // build the mip chain once, after the final layer
    run(paint[i], work); alb.texture.mipmapsAutoUpdate = last; run(copy, alb, i);
    slope.uniforms.metres.value = LAYER[names[i]][1]; det.texture.mipmapsAutoUpdate = last; run(slope, det, i);
    await tick(waits(renderer) ? .8 + .2 * (i + 1) / LAYER_COUNT : (i + 1) / LAYER_COUNT);
  }
  for (const m of paint) m.dispose(); copy.dispose();

  // soft tileable noise used for large scale weathering
  const noise = new THREE.WebGLRenderTarget(256, 256, { ...eqOpt, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
  noise.texture.anisotropy = 4;
  const mN = mk(`precision highp float; precision highp int; varying vec2 vq; ${GLSL_NOISE} void main(){ vec2 uv=vq; gl_FragColor=vec4(fbm(uv,4,6,3),fbm(uv,9,5,13),fbm(uv,ivec2(24,3),5,23),fbm(uv,20,4,33)); }`);
  run(mN, noise);
  renderer.setRenderTarget(null); mN.dispose(); slope.dispose(); work.dispose(); quad.geometry.dispose();
  return { albedo: alb.texture, detail: det.texture, noise: noise.texture };
}
