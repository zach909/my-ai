/**
 * The AI's face as a 3D human head (owner, 2026-12-31: "3d human like"). It is sculpted in code: smooth solid shapes
 * joined into a skull, jaw, nose, lips, lids, ears, hair and shoulders, lit and drawn by the graphics card in one WebGL
 * shader. No model file, no picture, no library, and nobody real: the face is made up.
 *
 * Colour: skin and hair are the natural exception to the grey palette (AGENTS.md, VISUAL STYLE), because a grey face
 * read as a statue. The skin is a muted tan (SKIN in the shader), the eyes are the house green, the rest is grey.
 *
 * Two ways of showing it, picked by timing the machine:
 *   live   the avatar window on a computer with a graphics card: it breathes, blinks, looks at the pointer and talks.
 *   still  everywhere else (small faces, no graphics card, reduced motion): each mood is drawn once, a strip at a time
 *          so the page never stalls, kept, and swapped in. It costs nothing between changes.
 * Where WebGL is missing altogether, the drawn creature (avatar-character.ts) stands in.
 */

export const AVATAR_HEAD_SHADER = String.raw`
precision highp float;
uniform vec2 uRes; uniform float uOpen, uSmile, uBrow, uSad, uBlink; uniform vec2 uLook, uTurn; uniform vec3 uView;
float ell(vec3 p, vec3 r){ float k0=length(p/r), k1=length(p/(r*r)); return k0*(k0-1.0)/k1; }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.0)/k; return min(a,b)-h*h*k*0.25; }
float smax(float a,float b,float k){ return -smin(-a,-b,k); }
float cap(vec3 p, vec3 a, vec3 b, float ra, float rb){ vec3 pa=p-a, ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.0,1.0); return length(pa-ba*h)-mix(ra,rb,h); }
float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
const vec3 EYE=vec3(0.265,0.03,0.545);
const float ER=0.160;
vec3 headSpace(vec3 p){
  p.y+=0.55;
  float c=cos(uTurn.x), s=sin(uTurn.x); float w=smoothstep(-1.1,-0.35,p.y);
  vec3 q=p; q.xz=mat2(c,s,-s,c)*q.xz; c=cos(uTurn.y); s=sin(uTurn.y); q.yz=mat2(c,-s,s,c)*q.yz;
  p=mix(p,q,w); p.y-=0.55; return p;
}
// x: distance, y: material (1 skin, 2 eye, 3 hair, 4 cloth, 5 mouth inside, 6 teeth)
vec2 map(vec3 p0){
  vec3 p=headSpace(p0);
  vec3 q=vec3(abs(p.x),p.y,p.z);
  // skull, face, jaw
  float d=ell(p-vec3(0,0.30,-0.14),vec3(0.70,0.76,0.84));
  d=smin(d,ell(p-vec3(0,-0.16,0.10),vec3(0.545,0.70,0.60)),0.22);
  float jaw=uOpen*0.10;
  d=smin(d,cap(q,vec3(0.41,-0.36,0.02),vec3(0.0,-0.735-jaw,0.42),0.14,0.13),0.24);
  d=smin(d,length(q-vec3(0.0,-0.745-jaw,0.475))-0.115,0.16);
  d=smin(d,ell(q-vec3(0.36,-0.15,0.42),vec3(0.17,0.13,0.17)),0.20);
  d=smin(d,cap(q,vec3(0.0,0.175,0.640),vec3(0.38,0.20,0.52),0.055,0.05),0.13);
  d=smin(d,ell(q-vec3(0.27,-0.36,0.33),vec3(0.19,0.21,0.20)),0.22);
  // eye sockets
  d=smax(d,-ell(q-vec3(0.265,0.03,0.77),vec3(0.185,0.115,0.17)),0.13);
  // nose
  d=smin(d,cap(p,vec3(0,0.13,0.665),vec3(0,-0.19,0.845),0.040,0.062),0.10);
  d=smin(d,length(p-vec3(0,-0.215,0.845))-0.070,0.05);
  d=smin(d,ell(q-vec3(0.078,-0.235,0.765),vec3(0.052,0.045,0.07)),0.045);
  d=smax(d,-ell(q-vec3(0.042,-0.292,0.80),vec3(0.024,0.028,0.045)),0.025);
  // mouth: a soft muzzle, then two lips
  d=smin(d,ell(p-vec3(0,-0.44,0.50),vec3(0.27,0.20,0.20)),0.16);
  vec3 m=p; m.y-= (uSmile*0.85-uSad*0.55)*m.x*m.x*2.2; m.z+=m.x*m.x*1.15; float mw=0.205+uSmile*0.045-uOpen*0.035;
  float taper=clamp(1.0-abs(m.x)/mw,0.0,1.0); float tp=sqrt(taper);
  float o=uOpen*0.062*tp;
  float cup=0.012*(1.0-smoothstep(0.0,0.05,abs(m.x)));
  float up=ell(vec3(m.x,m.y+0.424-o*0.45+cup,m.z-0.690),vec3(mw,0.044,0.066));
  float lo=ell(vec3(m.x,m.y+0.482+o*1.5,m.z-0.680),vec3(mw*0.90,0.056,0.072));
  float cav=ell(vec3(m.x,m.y+0.452+o*0.5,m.z-0.70),vec3(mw*0.90,0.004+o*1.25,0.16));
  d=smin(d,up,0.05); d=smin(d,lo,0.05);
  d=smax(d,-cav,0.014*tp+0.001);
  // ears
  vec3 e=q-vec3(0.700,-0.02,-0.10); e.xz=mat2(0.90,0.43,-0.43,0.90)*e.xz;
  float ear=ell(e-vec3(0.03,0,0),vec3(0.055,0.175,0.115)); ear=smax(ear,-ell(e-vec3(0.085,0.02,0.015),vec3(0.05,0.115,0.07)),0.03);
  d=smin(d,ear,0.05);
  // neck
  float neck=cap(p0,vec3(0,-0.55,-0.16),vec3(0,-1.45,-0.24),0.335,0.37);
  d=smin(d,neck,0.14);
  d=smin(d,cap(vec3(abs(p0.x),p0.yz),vec3(0.36,-0.55,-0.10),vec3(0.07,-1.36,0.13),0.05,0.055),0.13);
  // eyelids round the ball
  vec3 ep=q-EYE; float lid=length(ep)-(ER+0.020);
  float squint=uSmile*0.018;
  float topY=mix(0.058+uBrow*0.016,-0.060,uBlink)-ep.x*ep.x*2.5+ep.x*0.10;
  float botY=mix(-0.066+squint,-0.066,uBlink)+ep.x*ep.x*2.2+ep.x*0.10;
  float slit=max(ep.y-topY,botY-ep.y);
  lid=max(lid,-max(slit,-ep.z));
  d=smax(d,-(length(ep)-(ER+0.004)),0.01);
  d=smin(d,lid,0.055);
  vec2 r=vec2(d,1.0);
  float eye=length(ep)-ER; if(eye<r.x) r=vec2(eye,2.0);
  // teeth
  if(uOpen>0.02||uSmile>0.5){ float t=max(ell(p-vec3(0,-0.425,0.52),vec3(0.17,0.045,0.125)),0.0); if(t<r.x) r=vec2(t+0.0005,6.0); }
  // hair: a shell over the skull, cut at the hairline, swept to one side
  vec3 h=p-vec3(0,0.36,-0.17);
  float sweep=0.5+0.5*sin(p.x*2.2+0.6);
  float hair=ell(h-vec3(0.03,0.03,0),vec3(0.785,0.845+0.03*sweep,0.905));
  float strands=noise(vec2(atan(p.x-0.28,p.y+0.4)*26.0,p.z*2.0))*0.5+noise(vec2(atan(p.x-0.28,p.y+0.4)*60.0,p.z*3.0))*0.3;
  hair-=0.030*strands;
  float line=0.60-0.10*smoothstep(-0.1,0.6,abs(p.x))+0.035*sin(p.x*7.0+1.0);
  float front=max(p.y-line, min((0.13-p.z)*1.2+ (p.y+0.02)*0.35, 0.6));
  front=max(front, (-0.20-p.z)*1.2);
  hair=smax(hair,-front,0.07);
  hair=max(hair,-(p.y+0.62+0.25*(p.z)));
  // fringe volume
  float fr=cap(p,vec3(0.30,0.80,0.46),vec3(-0.42,0.66,0.44),0.14,0.10)-0.020*strands; hair=smin(hair,fr,0.16);
  if(hair<r.x) r=vec2(hair,3.0);
  // clothes: shoulders and a round collar
  vec3 b=vec3(abs(p0.x),p0.yz);
  float sh=smin(ell(p0-vec3(0,-2.10,-0.25),vec3(1.10,0.72,0.50)),length((b-vec3(0.98,-1.90,-0.25)))-0.34,0.45);
  sh=smin(sh,ell(p0-vec3(0,-1.75,-0.05),vec3(0.62,0.50,0.38)),0.3); sh=smin(sh,cap(b,vec3(0.2,-1.30,-0.28),vec3(0.95,-1.68,-0.27),0.16,0.22),0.25);
  float cloth=max(sh-0.02,-(cap(p0,vec3(0,-0.9,-0.05),vec3(0,-1.22,-0.02),0.42,0.42)));
  vec3 c=p0-vec3(0,-1.335,-0.10); c.y-=c.z*-0.32; float col=length(vec2(length(c.xz)-0.42,c.y))-0.055; cloth=smin(cloth,col,0.05);
  d=sh; if(sh<r.x) r=vec2(sh,1.0);
  if(cloth<r.x) r=vec2(cloth,4.0);
  return r;
}
vec3 nor(vec3 p,float e){ vec2 k=vec2(1,-1); return normalize(k.xyy*map(p+k.xyy*e).x+k.yyx*map(p+k.yyx*e).x+k.yxy*map(p+k.yxy*e).x+k.xxx*map(p+k.xxx*e).x); }
float shadow(vec3 ro, vec3 rd){ float r=1.0,t=0.04; for(int i=0;i<14;i++){ float h=map(ro+rd*t).x; r=min(r,6.0*h/t); t+=clamp(h,0.03,0.22); if(r<0.01||t>2.2) break; } return clamp(r,0.0,1.0); }
float ao(vec3 p, vec3 n){ float o=0.0,s=1.0; for(int i=1;i<5;i++){ float h=0.045*float(i); o+=(h-map(p+n*h).x)*s; s*=0.72; } return clamp(1.0-2.6*o,0.0,1.0); }
const vec3 SKIN=vec3(0.300,0.186,0.130);
void main(){
  vec2 uv=(gl_FragCoord.xy*2.0-uRes)/uRes.y;
  vec3 ro=vec3(0,-0.10,6.2), rd=normalize(vec3(uv*0.262*uView.z+uView.xy,-1.0));
  float edge=length(uv); if(edge>1.01){ gl_FragColor=vec4(0.0); return; }
  vec3 bg=mix(vec3(0.115),vec3(0.018),smoothstep(0.0,1.15,length(uv-vec2(0.15,0.25))));
  vec3 colr=bg; float t=4.4, m=0.0; bool hit=false; vec3 p;
  for(int i=0;i<72;i++){ p=ro+rd*t; vec2 h=map(p); if(h.x<0.0012){ m=h.y; hit=true; break; } t+=h.x*0.85; if(t>8.2) break; }
  if(hit){
    vec3 n=nor(p,0.0025), hp=headSpace(p), q=vec3(abs(hp.x),hp.yz);
    vec3 key=normalize(vec3(-0.55,0.62,0.75)), fill=normalize(vec3(0.8,0.05,0.6)), rim=normalize(vec3(0.75,0.45,-0.75)), rim2=normalize(vec3(-0.85,0.3,-0.6));
    float a=ao(p,n), sh=shadow(p+n*0.01,key), ndl=dot(n,key), fre=pow(1.0-max(dot(n,-rd),0.0),3.0);
    vec3 alb=SKIN; float spec=0.22, gl=26.0, wrap=0.30;
    if(m<1.5){
      vec2 mu=vec2(hp.x, hp.y-(uSmile*0.85-uSad*0.55)*hp.x*hp.x*2.2);
      float mw=0.215+uSmile*0.045-uOpen*0.035;
      float ly=(mu.y+0.452+uOpen*0.02)/(0.062+uOpen*0.075), lx=mu.x/mw;
      float lips=(1.0-smoothstep(0.72,1.05,lx*lx+ly*ly))*step(0.45,hp.z);
      alb=mix(alb,vec3(0.235,0.090,0.080),lips*0.75); spec=mix(spec,0.55,lips); gl=mix(gl,50.0,lips);
      // brows, painted with fine hairs
      vec2 bp=q.xy-vec2(0.265,0.235+uBrow*0.045); float bend=bp.y+bp.x*bp.x*1.5-bp.x*0.10+uSad*bp.x*0.35;
      float bw=0.034*(1.0-smoothstep(-0.02,0.19,bp.x)*0.65);
      float br=(1.0-smoothstep(bw*0.55,bw,abs(bend)))*(1.0-smoothstep(0.135,0.185,abs(bp.x)))*step(0.3,hp.z);
      br*=0.62+0.38*noise(vec2((q.x*0.9+q.y*1.3)*150.0,q.y*22.0));
      alb=mix(alb,vec3(0.011,0.009,0.008),br*0.95); spec*=1.0-br*0.8;
      // lash line and soft lid shade
      vec3 ep=q-EYE; float topY=mix(0.058+uBrow*0.016,-0.060,uBlink)-ep.x*ep.x*2.5+ep.x*0.10;
      float near=1.0-smoothstep(0.17,0.20,length(ep)); float lash=near*(1.0-smoothstep(0.009,0.024,abs(ep.y-topY-0.006)))*step(0.0,ep.z);
      alb=mix(alb,vec3(0.02),lash*0.95);
      alb*=1.0-0.22*near*smoothstep(0.0,0.1,ep.y);
      alb=mix(alb,vec3(0.05,0.012,0.012),uOpen*(1.0-smoothstep(0.60,0.655,hp.z))*(1.0-smoothstep(0.8,1.0,length(vec2(mu.x/mw,(mu.y+0.46)/0.13)))));
      alb*=0.97+0.05*noise(hp.xy*55.0);
      alb*=mix(1.0,0.80,smoothstep(0.42,0.60,hp.y)*(1.0-smoothstep(0.60,0.75,hp.y)));
    } else if(m<2.5){
      vec3 ep=vec3(hp.x-sign(hp.x)*EYE.x,hp.yz-EYE.yz)/ER;
      vec3 f=normalize(vec3(uLook.x*0.42,uLook.y*0.30,1.0)); float ca=dot(normalize(ep),f), ang=acos(clamp(ca,-1.0,1.0));
      vec3 side=normalize(ep)-f*ca; float th=atan(side.y,side.x);
      float iris=1.0-smoothstep(0.46,0.50,ang), pup=1.0-smoothstep(0.17,0.20,ang), ringd=smoothstep(0.34,0.48,ang)*iris;
      vec3 ic=mix(vec3(0.095,0.185,0.115),vec3(0.028,0.065,0.038),0.5+0.5*noise(vec2(th*9.0,ang*7.0)));
      ic*=1.0+0.7*smoothstep(0.0,-0.4,ep.y); ic=mix(ic,vec3(0.02,0.04,0.03),ringd);
      alb=mix(vec3(0.50),ic,iris); alb=mix(alb,vec3(0.004),pup);
      alb*=mix(0.45,1.0,smoothstep(0.50,0.10,ep.y)); spec=1.2; gl=220.0; wrap=0.45; a=mix(a,1.0,0.6); sh=mix(sh,1.0,0.5);
    } else if(m<3.5){
      float s=noise(vec2(atan(hp.x-0.28,hp.y+0.4)*70.0,hp.z*3.0));
      alb=mix(vec3(0.004,0.0034,0.003),vec3(0.019,0.015,0.012),s); spec=0.0; wrap=0.2;
      vec3 tdir=normalize(cross(n,vec3(0.9,0.2,0.3))); vec3 hv=normalize(key-rd); float th=dot(tdir,hv);
      alb+=vec3(0.062,0.052,0.045)*pow(sqrt(max(0.0,1.0-th*th)),40.0)*(0.3+0.7*s)*max(0.0,ndl+0.2)*sh;
    } else if(m<4.5){ alb=vec3(0.035); alb*=0.85+0.3*noise(p.xy*vec2(90.0,40.0)); spec=0.03; gl=8.0; }
    else { alb=vec3(0.62); spec=0.4; gl=60.0; a=mix(a,1.0,0.6); sh=mix(sh,1.0,0.7); }
    float dif=clamp((ndl+wrap)/(1.0+wrap),0.0,1.0); dif*=mix(1.0,sh,smoothstep(-0.1,0.4,ndl)*0.85);
    vec3 L=vec3(1.75)*dif*mix(vec3(1.25,0.92,0.85),vec3(1.0),smoothstep(0.0,0.45,dif)) + vec3(0.46)*clamp(dot(n,fill)*0.5+0.5,0.0,1.0)*a + vec3(0.20)*(0.5+0.5*n.y)*a;
    colr=alb*L*mix(0.45,1.0,a);
    vec3 hv=normalize(key-rd); colr+=spec*pow(max(dot(n,hv),0.0),gl)*sh*0.7;
    vec3 hf=normalize(fill-rd); colr+=spec*0.25*pow(max(dot(n,hf),0.0),gl)*a;
    float rk=m>2.5&&m<3.5?0.35:1.0; colr+=rk*vec3(0.62)*pow(max(dot(n,rim),0.0),2.0)*fre*a; colr+=rk*vec3(0.30)*pow(max(dot(n,rim2),0.0),2.0)*fre*a;
  }
  colr=colr/(1.0+colr*0.55)*1.25; colr=pow(clamp(colr,0.0,1.0),vec3(0.4545));
  colr=mix(colr,colr*colr*(3.0-2.0*colr),0.35);
  float px=2.0/uRes.y; gl_FragColor=vec4(colr,1.0)*(1.0-smoothstep(1.0-px*1.5,1.0,edge));
}
`;

/** Each mood as a pose: mouth open, smile, brows up, worry, blink, where the eyes look, how the head turns. */
export const AVATAR_POSES = {
  idle: { open: 0, smile: 0.3, brow: 0, sad: 0, look: [0, 0], turn: [0, 0] },
  listening: { open: 0, smile: 0.2, brow: 0.9, sad: 0, look: [0, 0], turn: [0.16, 0.06] },
  thinking: { open: 0, smile: 0.05, brow: 0.5, sad: 0, look: [0.8, 0.8], turn: [-0.2, -0.1] },
  speaking: { open: 0.55, smile: 0.25, brow: 0.2, sad: 0, look: [0, 0], turn: [0, 0] },
  happy: { open: 0.42, smile: 1, brow: 0.5, sad: 0, look: [0, 0], turn: [0.06, -0.03] },
  sorry: { open: 0, smile: 0, brow: 0.2, sad: 1, look: [0, -0.5], turn: [0.05, 0.12] },
};

export const AVATAR_HEAD_CSS = `
  .nc-av3 { display: block; flex: none; position: relative; width: var(--nc-av-size, 200px); height: var(--nc-av-size, 200px); border-radius: 50%; background: #1b1b1b; }
  .nc-av3 > canvas, .nc-av3 > svg { display: block; width: 100%; height: 100%; border-radius: 50%; }
  .nc-av3::after { content: ''; position: absolute; inset: 0; border-radius: 50%; pointer-events: none; box-shadow: inset 0 0 0 max(1px, calc(var(--nc-av-size, 200px) * .012)) #b9b9b9; }
`;

/**
 * The page side: ncAvatar(size, mood, live) -> an element with
 *   ncMood(name, ms)   change mood; with ms it goes back to idle after that long unless something changed it first
 *   ncOpen(0..1)       how far the mouth is open while it speaks
 *   ncLook(x, y)       where it looks, -1 to 1 each way (live only)
 * Needs ncDrawnAvatar (AVATAR_CLIENT_JS) on the page for the stand-in.
 */
export const AVATAR_HEAD_CLIENT_JS = `
var NC_HEAD_SRC = ${JSON.stringify(AVATAR_HEAD_SHADER)};
var NC_HEAD_POSES = ${JSON.stringify(AVATAR_POSES)};
var ncHead = (function () {
  var gl = null, canvas = null, at = {}, state = 'new', stills = {}, queue = [], busy = false, speed = 0;
  function start() {
    if (state !== 'new') return state === 'ready';
    state = 'failed';
    try {
      canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
      gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, premultipliedAlpha: true });
      if (!gl) return false;
      var prog = gl.createProgram();
      [[gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}'], [gl.FRAGMENT_SHADER, NC_HEAD_SRC]].forEach(function (s) {
        var sh = gl.createShader(s[0]); gl.shaderSource(sh, s[1]); gl.compileShader(sh); gl.attachShader(prog, sh);
      });
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      var a = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      ['uRes', 'uOpen', 'uSmile', 'uBrow', 'uSad', 'uBlink', 'uLook', 'uTurn', 'uView'].forEach(function (n) { at[n] = gl.getUniformLocation(prog, n); });
      canvas.addEventListener('webglcontextlost', function () { state = 'failed'; });
      state = 'ready';
    } catch (e) { state = 'failed'; }
    return state === 'ready';
  }
  /* Small faces come in closer, so the features still read. */
  function draw(px, p, close, y0, rows) {
    if (canvas.width !== px) canvas.width = canvas.height = px;
    gl.viewport(0, 0, px, px);
    if (rows) { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y0, px, rows); } else gl.disable(gl.SCISSOR_TEST);
    gl.uniform2f(at.uRes, px, px);
    gl.uniform1f(at.uOpen, p.open); gl.uniform1f(at.uSmile, p.smile); gl.uniform1f(at.uBrow, p.brow);
    gl.uniform1f(at.uSad, p.sad); gl.uniform1f(at.uBlink, p.blink || 0);
    gl.uniform2f(at.uLook, p.look[0], p.look[1]); gl.uniform2f(at.uTurn, p.turn[0], p.turn[1]);
    if (close) gl.uniform3f(at.uView, 0, 0.022, 0.74); else gl.uniform3f(at.uView, 0, 0.002, 0.94);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  var one = new Uint8Array(4);
  function wait() { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); }
  /* Milliseconds for a 128 pixel face; the first draw only warms up. */
  function time() {
    if (speed) return speed;
    draw(128, NC_HEAD_POSES.idle, false); wait();
    var t = performance.now(); draw(128, NC_HEAD_POSES.idle, false); wait();
    return (speed = Math.max(0.05, performance.now() - t));
  }
  /* A finished picture of one pose, drawn a strip at a time (each strip aims at 12 ms) and kept. The one wanted now
     goes before the ones being made ready. */
  function still(key, px, p, close, done, later) {
    key = key + '|' + px;
    if (stills[key]) { done(stills[key]); return; }
    for (var i = 0; i < queue.length; i++) if (queue[i].key === key) {
      var had = queue[i]; had.done.push(done);
      if (!later) { queue.splice(i, 1); queue.unshift(had); }
      return;
    }
    queue[later ? 'push' : 'unshift']({ key: key, px: px, p: p, close: close, y: 0, pic: null, done: [done] });
    if (!busy) { busy = true; setTimeout(step, 0); }
  }
  function step() {
    var j = queue[0];
    if (!j || state !== 'ready') { busy = false; queue = []; return; }
    if (!j.pic) { j.pic = document.createElement('canvas'); j.pic.width = j.pic.height = j.px; }
    var rows = Math.max(4, Math.min(j.px, Math.round(12 / (time() * j.px / 128 / 128))));
    rows = Math.min(rows, j.px - j.y);
    draw(j.px, j.p, j.close, j.y, rows); wait();
    var top = j.px - j.y - rows;
    j.pic.getContext('2d').drawImage(canvas, 0, top, j.px, rows, 0, top, j.px, rows);
    j.y += rows;
    if (j.y >= j.px) { queue.shift(); stills[j.key] = j.pic; j.done.forEach(function (f) { f(j.pic); }); }
    setTimeout(step, 4);
  }
  return { start: start, draw: draw, time: time, wait: wait, still: still, canvas: function () { return canvas; }, ok: function () { return state === 'ready'; } };
})();

function ncAvatar(size, mood, live) {
  var el = document.createElement('span'), pic = document.createElement('canvas'), ctx = pic.getContext('2d');
  el.className = 'nc-av nc-av3'; el.setAttribute('aria-hidden', 'true');
  el.style.setProperty('--nc-av-size', size + 'px');
  el.appendChild(pic);
  var name = '', timer = 0, open = 0, look = [0, 0], drawn = null, running = false, shown = '', blinking = false;
  var close = size < 120, dpr = Math.min(2, window.devicePixelRatio || 1), px = Math.min(640, Math.round(size * dpr));
  pic.width = pic.height = px;
  function calm() {
    var a = null; try { a = JSON.parse(localStorage.getItem('nc_appearance') || 'null'); } catch (e) { a = null; }
    if (a && a.reduceMotion === 'on') return true;
    if (a && a.reduceMotion === 'off') return false;
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function put(from) { ctx.clearRect(0, 0, pic.width, pic.height); ctx.drawImage(from, 0, 0, pic.width, pic.height); }
  /* No WebGL here: the drawn creature stands in. */
  function standIn() {
    if (drawn) return;
    drawn = ncDrawnAvatar(size, name, live);
    el.replaceChild(drawn, pic);
  }
  function show() {
    if (drawn) { drawn.ncMood(name); return; }
    if (running) return;
    var key = name === 'speaking' && open <= 0.35 ? 'speaking-shut' : blinking ? name + '-blink' : name;
    shown = key;
    ncHead.still((close ? 'close-' : '') + key, px, pose(key), close, function (c) { if (shown === key && !running) put(c); });
  }
  function pose(key) {
    var part = key.split('-'), p = NC_HEAD_POSES[part[0]] || NC_HEAD_POSES.idle;
    return part[1] === 'shut' ? Object.assign({}, p, { open: 0.12 }) : part[1] === 'blink' ? Object.assign({}, p, { blink: 1 }) : p;
  }
  /* No moving face on this machine: a smaller picture is quicker to make, and the other moods are made ready. */
  function settle() {
    px = Math.min(px, ncHead.time() > 8 ? 320 : 640);
    show(); blinkStill();
    if (!live) return;
    ['thinking', 'speaking', 'speaking-shut', 'happy', 'sorry', 'listening'].concat(close || calm() ? [] : ['idle-blink', 'listening-blink']).forEach(function (key) {
      if (close && key.indexOf('speaking') === 0) return;
      ncHead.still((close ? 'close-' : '') + key, px, pose(key), close, function () {}, true);
    });
  }
  el.ncMood = function (next, ms) {
    clearTimeout(timer);
    if (next !== name) { name = next; blinking = false; el.setAttribute('data-mood', next); if (ready) show(); }
    if (ms) timer = setTimeout(function () { el.ncMood('idle'); }, ms);
  };
  el.ncOpen = function (v) { open = v; if (drawn) drawn.style.setProperty('--nc-av-open', v.toFixed(2)); else if (ready && !running && name === 'speaking') show(); };
  el.ncLook = function (x, y) { look = [x, y]; if (drawn) { drawn.style.setProperty('--nc-av-x', x.toFixed(2)); drawn.style.setProperty('--nc-av-y', y.toFixed(2)); } };

  /* Live: every part eases toward the mood's pose. About 30 pictures a second, none while the page is hidden. */
  function run(res) {
    var now = Object.assign({ blink: 0 }, NC_HEAD_POSES.idle, { look: [0, 0], turn: [0, 0] }), last = 0, count = 0, nextBlink = 1500;
    running = true; el.setAttribute('data-live', '1');
    function frame(t) {
      if (!running) return;
      if (!el.isConnected && count > 0) { running = false; return; }
      if (!ncHead.ok()) { running = false; standIn(); return; }
      requestAnimationFrame(frame);
      if (document.hidden || t - last < 30) return;
      var dt = Math.min(0.1, (t - last) / 1000), k = 1 - Math.exp(-dt * 7), s = t / 1000; last = t; count++;
      var p = NC_HEAD_POSES[name] || NC_HEAD_POSES.idle, free = name === 'thinking' || name === 'sorry' ? 0 : 1;
      ['smile', 'brow', 'sad'].forEach(function (n) { now[n] += (p[n] - now[n]) * k; });
      now.open += ((name === 'speaking' ? open : p.open) - now.open) * (1 - Math.exp(-dt * 22));
      var goalLook = [p.look[0] + look[0] * free, p.look[1] - look[1] * free];
      if (name === 'thinking') goalLook[0] = 0.8 * Math.sin(s * 1.3);
      var goalTurn = [p.turn[0] + look[0] * 0.28 * free + Math.sin(s * 0.6) * 0.035, p.turn[1] + look[1] * 0.13 * free + Math.sin(s * 0.9) * 0.018 + (name === 'speaking' ? now.open * 0.05 : 0)];
      for (var i = 0; i < 2; i++) { now.look[i] += (goalLook[i] - now.look[i]) * (1 - Math.exp(-dt * 12)); now.turn[i] += (goalTurn[i] - now.turn[i]) * (1 - Math.exp(-dt * 4)); }
      if (t > nextBlink + 190) nextBlink = t + 2200 + Math.random() * 3200;
      now.blink = t > nextBlink ? Math.sin(Math.min(1, (t - nextBlink) / 190) * Math.PI) : 0;
      var began = performance.now();
      ncHead.draw(res, now, close);
      /* Look at the real cost now and then: draw smaller if it is dear, and stop moving if that is not enough. */
      if (count % 45 === 20) {
        ncHead.wait(); var ms = performance.now() - began;
        if (ms > 22) { res = Math.round(res * 0.75); if (res < 200) { running = false; el.removeAttribute('data-live'); settle(); } }
      }
      if (running) put(ncHead.canvas());
    }
    requestAnimationFrame(frame);
  }
  /* A still face blinks too, by swapping two kept pictures. */
  function blinkStill() {
    if (calm() || close) return;
    setTimeout(function again() {
      if (!el.isConnected || running || drawn) return;
      if (!document.hidden && (name === 'idle' || name === 'listening')) {
        blinking = true; show();
        setTimeout(function () { blinking = false; show(); }, 150);
      }
      setTimeout(again, 3000 + Math.random() * 3000);
    }, 2500);
  }
  var ready = false;
  el.ncMood(mood || 'idle');
  setTimeout(function () {
    ready = true;
    if (!ncHead.start()) { standIn(); return; }
    if (!live || close || calm()) { settle(); return; }
    /* The biggest picture that fits in about 14 ms on this machine; under 220 pixels it is better standing still. */
    var fits = Math.min(px, Math.floor(128 * Math.sqrt(14 / ncHead.time())));
    if (fits >= 220) run(fits); else settle();
  }, 0);
  return el;
}
`;
