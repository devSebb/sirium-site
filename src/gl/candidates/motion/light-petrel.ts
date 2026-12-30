import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, DoubleSide,
  Float32BufferAttribute, Group, Matrix4, Mesh, ShaderMaterial, Vector3,
} from 'three';
import { glow, TONE, type Candidate } from '../kit';
import { add, cos, cut, limit, pi, piping, sin } from './form';
import { Engraving, Hair, Shade, type Point } from './etch';
import { sculpt } from './sculpt';
import { leg } from './tailor';

const point = (p: Point) => new Vector3(...p);
const curve = (path: Point[]) => new CatmullRomCurve3(path.map(point));
const ease = (x: number) => { const t = limit(x); return t*t*(3-2*t); };

// Each sheet of paper has a direction of cut and its own registration across the fold.
class Paper {
  xyz: number[] = [];
  uv: number[] = [];
  ink: number[] = [];
  indices: number[] = [];

  strip(n: number, code: Point, draw: (u: number, edge: number) => Vector3) {
    for (let i = 0; i <= n; i++) {
      const k = this.xyz.length / 3;
      for (let j = 0; j <= 1; j++) {
        const p = draw(i/n, j);
        this.xyz.push(p.x,p.y,p.z);
        this.uv.push(i/n,j);
        this.ink.push(...code);
      }
      if (i < n) this.indices.push(k,k+2,k+3,k,k+3,k+1);
    }
  }

  triangle(a: Point, b: Point, c: Point, value: number, fold = 0) {
    const k = this.xyz.length / 3;
    this.xyz.push(...a,...b,...c);
    this.uv.push(0,0, 1,0, 0,1);
    for (let j = 0; j < 3; j++) this.ink.push(value,fold,0);
    this.indices.push(k,k+1,k+2);
  }

  mount(parent: Group, mat: ShaderMaterial, shaded = true) {
    const geo = new BufferGeometry();
    geo.setAttribute('position',new Float32BufferAttribute(this.xyz,3));
    geo.setAttribute('uv',new Float32BufferAttribute(this.uv,2));
    geo.setAttribute('ink',new Float32BufferAttribute(this.ink,3));
    geo.setIndex(this.indices);
    if(shaded)geo.computeVertexNormals();
    return add(parent,geo,mat);
  }
}

const lines = /* glsl */ `
  float engrave(float s, float w){
    float f = max(.001,fwidth(s));
    float d = abs(fract(s+.5)-.5);
    float a = sqrt(w*w+.18*f*f);
    return mix(w/a*exp(-d*d/(a*a)),1.77*w,smoothstep(.29,.73,f));
  }
  float border(float s){
    return 1.-smoothstep(.0,max(.0001,1.38*fwidth(s)),abs(s));
  }
  float pulse(float s){
    float d = abs(fract(s)-.5);
    return exp(-d*d*340.);
  }
`;

function palette() {
  const uniforms = {
    toRig:{value:new Matrix4()}, clock:{value:0}, voice:{value:0}, top:{value:2}, dusk:{value:0},
    tide:{value:0}, lift:{value:0}, roll:{value:0}, ebb:{value:0},
    signal:{value:new Color(0xffb55d)}, answer:{value:0}, fold:{value:1},
    berth:{value:new Vector3()}, trail:{value:new Vector3()},
  };
  const vertexShader = /* glsl */ `
    uniform mat4 toRig;
    uniform float clock,tide,roll,ebb,lift,fold;
    uniform vec3 berth,trail;
    varying vec3 pos,eye,n,grain;
    varying vec2 st;
    #ifdef PAPER
      attribute vec3 ink;
    #endif
    void main(){
      vec3 p=position;
      st=uv;
      grain=vec3(0.);
      #ifdef PAPER
        grain=ink;
      #endif
      #ifdef MANTLE
        float fall=smoothstep(.0,.55,1.075-position.y);
        p.xz+=fall*vec2(.022*sin(3.*position.x+clock*1.3)+trail.x,.036*cos(8.*position.x+clock)+trail.z);
        p.y+=fall*.026*sin(position.z*7.+clock*1.3);
      #endif
      #ifdef BOAT
        p.y*=mix(.055,1.,fold);
        p.z*=mix(.13,1.,fold);
        p.x*=mix(1.13,1.,fold);
      #endif
      #ifdef CURRENT
        float high=smoothstep(.055,1.35,p.y);
        float crest=smoothstep(.91,1.43,p.y);
        float ripple=sin(9.*p.y-2.3*clock+grain.x*1.6);
        float fleck=step(2.5,grain.z);
        float fork=step(1.5,grain.z)*(1.-fleck);
        float thread=fork*smoothstep(.27,1.,st.x);
        float arc=sin(3.14159*st.x);
        high*=1.-thread;
        p.y+=high*(tide*.034+lift*crest+.012*ripple);
        p.x+=high*(.016*ripple+crest*roll);
        p.z+=high*(.034*sin(6.*p.y-1.3*clock+grain.x*3.)+trail.z);
        p.x+=trail.x*high;
        p+=fleck*vec3(.023*cos(clock*1.5+grain.y),.035*sin(clock*1.2+grain.y),.024*sin(clock+grain.y));
        p+=thread*(berth-vec3(.29,1.32,.265));
        p.y+=fork*arc*.014*sin(clock*2.+grain.x*4.);
        p.y=mix(p.y,.018+.043*p.y,ebb);
        p.xz*=1.-.23*ebb;
        p.xz*=.587/max(.587,length(p.xz));
      #endif
      vec4 v=modelViewMatrix*vec4(p,1.);
      eye=-v.xyz;
      n=normalMatrix*normal;
      pos=(toRig*modelMatrix*vec4(p,1.)).xyz;
      gl_Position=projectionMatrix*v;
    }
  `;
  const common = /* glsl */ `
    varying vec3 pos,eye,n,grain;
    varying vec2 st;
    uniform float clock,voice,top,dusk,answer,ebb,fold;
    uniform vec3 signal;
    const vec3 deep=vec3(.003,.012,.053);
    const vec3 teal=vec3(.006,.264,.51);
    const vec3 ice=vec3(.39,1.,.98);
    const vec3 pearl=vec3(1.,.95,.82);
    ${lines}
  `;
  const fabric = /* glsl */ `
    uniform float stock;
    void main(){
      vec3 p=pos;
      if(p.y>top) discard;
      vec3 N=normalize(n);
      if(dot(N,eye)<0.)N=-N;
      float rim=pow(clamp(1.-dot(N,normalize(eye)),0.,1.),2.);
      float sun=max(0.,dot(N,vec3(-.59,.75,.3)));
      float east=max(0.,dot(N,vec3(.79,.51,.31)));
      float sweep=pulse(.42*p.y-clock*.115);
      float cut=p.y-.41*p.x+.12*p.z+.028*sin(8.*p.x+5.*p.y-.48*clock);
      float water=length(vec2(p.x+.36,p.y-1.26)*vec2(1.35,.84))+.17*p.z;
      float q=mix(cut,-water,.41*smoothstep(.77,1.41,p.y));
      float line=engrave(78.*q,.053);
      float wash=engrave(13.*q,.082);
      float sky=.22+.78*smoothstep(.14,1.51,p.y);
      float seam=exp(-abs(top-p.y)*82.);
      float key=smoothstep(.12,.22,sun)*.24+smoothstep(.49,.53,sun)*.61+.15*sun;
      vec3 c=deep+teal*(.056+.31*key)+vec3(.019,.042,.18)*east;
      c+=ice*(.16*rim+.032*east+line*(.11+.34*key)+wash*(.013+.09*key));
      float alpha=1.;
      #ifdef MANTLE
        vec3 bary=vec3(st,1.-st.x-st.y);
        float edge=max(max(border(bary.x),border(bary.y)),border(bary.z));
        float w=grain.x;
        float h=engrave((st.y+.08*st.x)*31.,.08);
        float flashes=pulse((st.y+.26*st.x)*.8-.12*clock-w);
        c=c*.35+teal*w*w*.93+ice*(.17*h*w+.18*flashes*w);
        c=mix(c,pearl*vec3(.81,.99,1.),smoothstep(.86,1.18,w)*(.61+.34*key));
        c+=mix(ice,signal,grain.y)*edge*(.39+.86*w);
        alpha=clamp(.43+.51*w+.53*edge+rim,.1,1.);
        if(grain.y>.9) c=mix(c,signal*(.57+.9*w)+pearl*.27,.94);
      #else
        if(stock<1.5){
          if(!gl_FrontFacing)discard;
          // Voids between the projected cuts get wider toward the waterline.
          float gap=fract(38.*p.y+1.2*p.x+.65*p.z+.17*sin(17.*p.x-clock));
          float depth=.051+.39*(1.-smoothstep(.06,.84,p.y));
          if(gap<depth && rim<.23 && p.y<1.24 && fwidth(p.y)<.011) discard;
          c+=teal*border(gap-depth)*.36;
          float band=pulse(q*4.9-clock*.069);
          c+=ice*band*(.029+line*.28)+vec3(.027,.017,.12)*wash;
          if(stock>.5)c=c*.32+.6*deep+.21*teal*line;
          c*=.48+.45*sky;
        }else if(stock<2.5){
          c=vec3(.22,.073,.09)+vec3(.62,.37,.18)*(.17+.79*sun+.24*east);
          c+=ice*(.24*east+.23*rim)+signal*(.21*line+.15*sweep);
          if(p.y<.39){
            float sole=border(st.y-.258);
            c=.58*deep+teal*(.05+.16*key+line*.13)+ice*.061*east+signal*sole*.61;
          }
        }else if(stock<3.5)c=signal*1.14+pearl*.17;
        else c=deep+teal*(.07+.46*key)+ice*(.21*line+.046*east);
      #endif
      c+=ice*(rim*(.51+sky*.62)+sweep*(.034+.25*line));
      c+=signal*seam*2.1;
      gl_FragColor=vec4(c*(1.-.12*dusk),alpha);
      #include <colorspace_fragment>
    }
  `;
  const cloth = (stock:number, mantle=false) => new ShaderMaterial({
    side:DoubleSide, transparent:mantle, forceSinglePass:true,
    uniforms:{...uniforms,stock:{value:stock}}, defines:mantle?{PAPER:1,MANTLE:1}:{},
    vertexShader,fragmentShader:common+fabric,
  });
  const current = new ShaderMaterial({
    uniforms,side:DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,
    defines:{PAPER:1,CURRENT:1},vertexShader,
    fragmentShader:common+ /* glsl */ `
      void main(){
        float x=st.x,b=grain.x,id=grain.y,type=grain.z;
        float a=sin(3.14159*x);
        float flare=pulse(1.91*x-.18*clock+.06*b+.027*sin(id));
        float foam=smoothstep(1.39,1.59,pos.y)+.11*smoothstep(.0,.5,b);
        foam=max(foam,.83*smoothstep(.4,.66,pos.y)*smoothstep(.28,.452,pos.x));
        float sound=voice*pulse(x*2.-.39*clock);
        float front=1.-smoothstep(top+.02,top+.19,pos.y);
        float alpha=.97;
        float gap=sin(x*53.+id*9.-clock*1.2)+.6*sin(x*105.+id*5.+clock);
        float variation=.5+.5*sin(id*4.9);
        float spine=1.-abs(st.y*2.-1.);
        vec3 tint=mix(vec3(.005,.14,.51),ice,.054+.69*variation);
        vec3 c=tint*(.52+.68*b+.45*spine+.29*sound);
        if(type<.5){
          c=deep*.47+vec3(.001,.103,.276)*(.052+.96*b*b);
          c+=ice*(.04*engrave(22.*b+x*2.,.083)+.045*flare+.18*foam);
          alpha=.83;
        }else if(type<1.5){
          alpha*=smoothstep(-1.36,-.87,gap)*(.82+.18*spine);
          c+=ice*(.87*flare+.62*foam);
          c+=pearl*(.58*foam+.56*flare)*variation;
          c=mix(c,signal*(1.16+1.7*flare)+pearl*.23,.89*step(.973,variation));
        }else if(type<2.5){
          alpha*=smoothstep(-1.46,-1.02,gap);
          c=mix(ice,signal,smoothstep(.3,.86,x))*(.67+.86*spine+1.4*flare);
        }else{
          alpha*=.84+.16*pulse(.13*clock+id*.41);
          c=pearl*.6+ice*(1.45+flare);
        }
        c=mix(c,c*signal*(1.47+flare)+signal*.46,answer*.85);
        c+=ice*(.13+.53*flare)*exp(-abs(pos.y-top)*14.);
        gl_FragColor=vec4(c*(1.-.14*dusk),front*alpha*(.82+.18*a));
        #include <colorspace_fragment>
      }
    `,
  });
  const ship = new ShaderMaterial({
    uniforms,side:DoubleSide,defines:{PAPER:1,BOAT:1},vertexShader,
    fragmentShader:common+ /* glsl */ `
      void main(){
        float edge=max(max(border(st.x),border(st.y)),border(1.-st.x-st.y));
        float wash=engrave((st.x-.22*st.y)*17.,.038);
        vec3 paper=mix(pearl,signal,.48+.47*answer);
        vec3 c=mix(deep+signal*.086,paper*1.28,grain.x);
        c+=signal*(wash*.18+edge*.8+.24*pulse(2.*pos.x-clock*.3)+.29*voice);
        c+=edge*pearl*.41;
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }
    `,
  });
  return {uniforms, current, ship, mantle:cloth(0,true),
    outfit:{cloth:cloth(0),dark:cloth(1),skin:cloth(2),hem:cloth(3),cable:cloth(4)}};
}
type Palette = ReturnType<typeof palette>;

// The two banks of the long stroke cross in depth at the waist. Its lip rolls
// towards us over an open pocket of air, then breaks into smaller hooked cuts.
function breaker(root: Group, m: Palette) {
  const sea = new Paper();
  function bank(a: Point[], b: Point[], count: number, steps: number, seed: number) {
    // Reuse the two banks across every stroke in the fan.
    const inner=curve(a).getPoints(steps), outer=curve(b).getPoints(steps);
    const p=new Vector3(), q=new Vector3();
    const path=(u:number,k:number) => {
      const i=Math.min(steps-1,Math.floor(u*steps)), f=u*steps-i;
      p.lerpVectors(inner[i],inner[i+1],f);
      q.lerpVectors(outer[i],outer[i+1],f);
      p.lerp(q,k);
      p.z+=sin(pi*k)*(.037*sin(u*9.+seed)+.012*cos(k*14.))*sin(pi*u);
      return p;
    };
    for(let i=0;i<5;i++)sea.strip(steps,[(i+.5)/5,seed,0],(t,j)=>path(t,(i+j)/5));
    for(let i=0;i<count;i++){
      const ratio=(i+.5)/count;
      const start=.049*(1+sin(i*1.74+seed));
      const end=.021*(1+cos(i*4.062+seed));
      const width=.36+.68*(.5+.5*sin(i*2.72+seed+.3))+.51*(i%4===0?1:0);
      sea.strip(steps,[ratio,i+seed,1],(v,j)=>{
        const t=start+(1-start-end)*v;
        const offset=.13*sin(i*4.31+15*t);
        const w=width*sin(pi*v)**.31*(.87+.39*sin(i+13*t));
        const p=path(t,ratio+((j-.5)*w+offset)/count);
        p.z+=.011+.012*cos(i*3.2);
        return p;
      });
    }
  }
  bank([
    [-.47,.025,.14],[-.14,.054,.34],[.239,.125,.282],[.327,.29,.21],
    [.157,.447,.215],[-.106,.545,.17],[-.359,.722,.078],[-.49,.948,-.022],
    [-.516,1.234,-.084],[-.46,1.487,-.085],[-.324,1.634,-.073],
    [-.18,1.596,.017],[-.181,1.488,.075],[-.231,1.445,.103],
  ],[
    [-.293,.015,-.091],[.074,.019,-.237],[.371,.086,-.129],[.459,.298,-.03],
    [.388,.57,.078],[.144,.758,.131],[-.114,.851,.035],[-.337,1.01,.075],
    [-.408,1.235,.068],[-.376,1.363,.096],[-.306,1.433,.128],
    [-.254,1.41,.128],[-.249,1.366,.148],[-.302,1.341,.176],
  ],23,128,1.2);
  // A further swell bends the other way, behind her legs.
  bank([[-.443,.014,.154],[-.31,.049,-.121],[-.219,.158,-.203],[-.11,.197,-.235],[.185,.178,-.243],[.384,.29,-.146],[.429,.462,-.074],[.378,.532,.002],[.30,.532,.039],[.302,.472,.087]],
    [[-.419,.023,.161],[-.281,.025,.113],[-.172,.055,-.091],[.025,.072,-.114],[.293,.104,-.126],[.473,.207,-.096],[.522,.462,-.079],[.431,.634,-.025],[.293,.632,.034],[.231,.523,.107]],
    11,81,4.21);
  // Woodcut foam. Leave the underside of each tongue clear of its neighbour.
  const tongue=(x:number,y:number,z:number,r:number,k:number)=>{
    bank([[x-r,y-r*1.2,z-.047],[x-r*.81,y-r*.28,z-.023],[x-r*.21,y,z],[x+r*.33,y-.14*r,z+.021],[x+.47*r,y-.55*r,z+.057],[x+.27*r,y-.69*r,z+.069]],
      [[x-r,y-r*1.2,z-.026],[x-.59*r,y-.59*r,z+.018],[x-r*.19,y-r*.41,z+.03],[x+r*.11,y-.46*r,z+.047],[x+.18*r,y-.74*r,z+.07],[x+.05*r,y-.87*r,z+.084]],
      6,29,k);
  };
  tongue(-.353,1.623,-.011,.129,3.87);
  tongue(-.216,1.58,.033,.107,4.81);
  tongue(-.299,1.502,.098,.09,7.06);
  tongue(-.203,1.64,-.024,.081,2.88);
  tongue(-.413,1.474,.061,.092,8.35);
  tongue(-.364,1.56,.078,.093,5.63);
  tongue(-.288,1.623,.002,.108,1.65);
  tongue(.373,.617,.046,.067,2.95);
  tongue(.301,.639,.047,.074,5.32);
  // Strands pass through the turned-back lapel and draw the hull in the air.
  for(let i=0;i<10;i++){
    const f=i/9, z=.045*sin(5.24*i);
    const c=curve([[-.39,1.472+f*.093,z],[-.253,1.459+f*.075,.086+z],
      [-.14,1.36+f*.066,.123+z],[-.018,1.279+f*.05,.158+z],
      [.102,1.256+f*.042,.237+z],[.182,1.291+f*.041,.256+z],[.294,1.32+f*.023,.265]]);
    sea.strip(64,[f,i,2],(t,j)=>{
      const p=c.getPoint(t);
      p.y+=(j-.5)*(.002+.005*sq(cos(i*1.3)))*sin(pi*t)**.35;
      return p;
    });
  }
  // Thin crescents at the feet are the source of the light.
  for(let i=0;i<12;i++){
    const r=.233+i*.025;
    sea.strip(64,[i/11,i+.17,1],(u,j)=>{
      const a=(i*2.44+u*(1.61+.95*sin(i*4.)));
      const d=r+j*(i%4===0?.016:.005)*sin(pi*u);
      return new Vector3(d*cos(a),.009+i*.0011+.004*sin(5*a),d*sin(a)*.83);
    });
  }
  for(let i=0;i<86;i++){
    const f=i*.61803399%1, k=i*2.3999;
    const base=i<57
      ? new Vector3(-.307+.19*cos(k),1.404+.229*f+.074*sin(k),.153*sin(i*1.62))
      : new Vector3(.312+.149*cos(k),.433+.227*f+.064*cos(k),.169*sin(i*.76));
    const w=.0016+.0042*sq(sin(41*i));
    sea.strip(5,[f,i,3],(u,j)=>{
      const v=(u-.5)*w*4, d=w*(2*j-1)*sin(u*pi)**.55;
      return new Vector3(base.x+v*cos(k)+d*sin(k),base.y+v*sin(k)-d*cos(k),base.z+d*.54);
    });
  }
  const mesh=sea.mount(root,m.current,false);
  mesh.renderOrder=3;
  mesh.frustumCulled=false;

  const rays = new Paper();
  for(let i=0;i<44;i++){
    const a=i*2.3999, r=.02+.098*(i*.381966%1);
    const z=.13*sin(a), x=.147*cos(a);
    rays.strip(12,[i*.61%1,i,0],(v,j)=>{
      const w=(j-.5)*(.004+.021*sq(sin(i*.7)))*(.3+v);
      return new Vector3(x+(r*cos(a)+w)*v,.014+v*(.35+.76*sq(cos(i))),z+(r*sin(a)+w*.45)*v);
    });
  }
  const shafts=rays.mount(root,new ShaderMaterial({
    uniforms:m.uniforms,defines:{PAPER:1},vertexShader:m.current.vertexShader,
    transparent:true,blending:AdditiveBlending,side:DoubleSide,depthWrite:false,forceSinglePass:true,
    fragmentShader:`
      varying vec3 pos,grain;
      varying vec2 st;
      uniform float clock,top;
      void main(){
        if(pos.y>top)discard;
        float intensity=.31+.28*sin(clock*1.41+grain.y-st.x*3.);
        gl_FragColor=vec4(.12,.87,1.,intensity*(1.-st.y)*st.y*pow(1.-st.x,1.27));
      }`,
  }),false);
  shafts.renderOrder=4;
  return shafts;
}
const sq = (x: number) => x*x;

function boat(parent: Group, m: Palette) {
  const keel = new Group();
  parent.add(keel);
  const paper=new Paper();
  const bow:Point=[.152,.085,0], stern:Point=[-.145,.082,0];
  const peak:Point=[-.012,.149,0], base:Point=[-.003,.012,0];
  for(const s of [-1,1]){
    const rim:Point=[.011,.057,s*.058];
    const fore:Point=[.089,0,s*.018], aft:Point=[-.079,0,s*.018];
    const fold:Point=[.001,.045,s*.032];
    paper.triangle(peak,[-.094,.042,s*.021],fold,.98);
    paper.triangle(peak,[.088,.04,s*.019],fold,.46);
    paper.triangle(peak,[-.083,.035,0],[-.094,.042,s*.021],.6);
    paper.triangle(peak,[.072,.031,0],[.088,.04,s*.019],.84);
    paper.triangle(bow,base,rim,.14);
    paper.triangle(stern,base,rim,.22);
    paper.triangle(fore,aft,rim,.65);
    paper.triangle(stern,aft,rim,.91);
    paper.triangle(bow,rim,fore,1.08);
    paper.triangle([.094,.017,s*.028],rim,bow,.78);
    paper.triangle(fore,aft,base,.26);
  }
  paper.mount(keel,m.ship,false);
  const halo=glow(TONE.light,.368,.44);
  halo.position.set(.008,.057,-.012);
  keel.add(halo);
  return {keel,halo};
}

// Sample the broad relief less densely than the eyelids and pen strokes.
class Portrait extends Engraving {
  readonly paper = new Paper();
  override patch(kind: number, cols: number, rows: number,
    draw: (u: number, v: number) => Point, grooves = 1, loop = false) {
    const head=cols>100;
    if (head) { cols=72; rows=80; }
    if (kind===Hair && cols<=14) { cols=9; rows=13; }
    const {xyz,uv,ink,indices}=this.paper;
    const stride=cols+Number(!loop);
    for(let j=0;j<=rows;j++)for(let i=0;i<stride;i++){
      const u=i/cols,v=j/rows;
      // Keep fine sampling across the nose and mouth, coarser at the nape.
      const [x,y,z]=draw(head?u-.059*sin(2*pi*u):u,v);
      const a=xyz.length/3,b=loop&&i===cols-1?a-i:a+1;
      xyz.push(.001*x,.001*(y+(1-this.stretch)*Math.max(0,138-y)),z<0?.000806*z:.001*z);
      uv.push(u,v);
      ink.push(kind,grooves,this.motion);
      if(j<rows&&i<cols)indices.push(a,b,b+stride,a,b+stride,a+stride);
    }
  }
}

// A close silver crop with long windswept planes over the parting. The pen works
// in millimetres, in the same coordinates as the relief of the face.
function navigator(head: Group, m: Palette) {
  const pen=new Portrait();
  const {surface,span}=sculpt('index',pen);
  for(const s of [-1,1]){
    const trace=(fn:(u:number)=>Point)=>Array.from({length:15},(_,i)=>fn(i/14));
    pen.stroke(Shade,trace(u=>surface(s*(15+36*u),147+5*sin(2.8*u)+2*u,1.05)),2.03,1.1,.54);
    pen.stroke(Shade,trace(u=>surface(s*(span-15+34*u),129.6+3.9*u+3.85*sin(pi*u),1.83)),1.3,.99,.5);
    pen.patch(6,22,7,(u,v)=>surface(s*(span-15+30*u),
      131+4*(u-.5)+(-3.91+8.54*v)*sin(pi*u),1.15+1.68*sin(pi*u)*sin(pi*v)));
    pen.stroke(Shade,trace(u=>surface(s*21*u,70+4.1*u*u+.58*sin(pi*u*2),1.7)),1.13,.76,.45);
    pen.stroke(2,[[s*71,109,5],[s*76,99,4],[s*76,83,1]],2.4,2.4,.75,[s,0,0]);
  }
  const cap=(a:number,v:number):Point=>{
    const edge=1.11+.69*(1-cos(a))+.19*sq(sin(a))+.06*sin(3*a);
    const u=edge*(1-v);
    return [81*sin(u)*sin(a)-6*v,153+105*cos(u),-21+119*sin(u)*cos(a)];
  };
  pen.patch(Hair,64,20,(u,v)=>cap(u*2*pi-.5*v,v),74,true);
  const lock=(path:Point[],r:number,d:number,normal:Point,flow=0)=>{
    pen.motion=flow;
    pen.stroke(Hair,path,r,d,.57,normal,r*.64,17);
  };
  for (const s of [-1,1]){
    for(let i=0;i<9;i++){
      const k=i/8,a=s*(1.27+k*1.67);
      const start=cap(a,.67), middle=cap(a+.04*s,.21);
      lock([start,cap(a,.47),middle,cap(a,.055),[middle[0]*.92-11,69+44*(1-k),-62-39*k]],
        17,9,[s,0,0],.16);
    }
    lock([[53*s,219,26],[72*s,184,40],[73*s,148,32],[65*s,105,29]],14,8,[s,0,0],.32);
    lock([[52*s,205,74],[67*s,170,64],[67*s,149,53],[60*s,128,44]],8,4,[s,0,0],.26);
  }
  // A few separated blades lift away from the solid crop like flying spindrift.
  for(let i=0;i<8;i++){
    const k=i/7;
    lock([[35,211+17*k,61-103*k],[13,228+27*k,76-104*k],
      [-27,217+41*k,84-107*k],[-67,187+47*k,69-127*k],
      [-88-6*k,158+55*k,22-139*k],[-93-22*k-7*sin(i*4.02),148+71*k+10*sin(i*2.63),-47-117*k]],
      18-3*k,8+3*k,[0,.61,.76],.48+k*.61);
  }
  for(let i=0;i<5;i++){
    const k=i/4;
    lock([[29,224,54-93*k],[57,214+16*k,62-113*k],[73,180+17*k,49-133*k],
      [80,159+13*k,8-101*k],[85,146+21*k,-68-56*k]],16,8,[1,0,0],.47);
  }
  lock([[35,216,71],[8,210,90],[-19,189,92],[-49,171,79],[-81,168,53]],12,5,[0,0,1],.84);
  lock([[25,222,79],[6,209,93],[-11,183,96],[-27,164,86]],6,3,[0,0,1],.94);
  lock([[31,223,57],[51,203,78],[55,175,74],[69,159,60]],8,4,[0,0,1],.91);
  lock([[33,230,48],[3,259,50],[-45,266,17],[-92,239,-33],[-131,229,-104]],4.6,3,[0,1,0],1.53);
  lock([[23,238,29],[-19,266,-17],[-61,249,-47],[-87,248,-106]],2.4,1.8,[0,1,0],1.8);
  pen.motion=0;
  const blink={value:0};
  const focus={value:0};
  const portrait=new ShaderMaterial({side:DoubleSide,uniforms:{...m.uniforms,blink,focus}});
  portrait.vertexShader= /* glsl */ `
    attribute vec3 ink;
    uniform mat4 toRig;
    uniform float clock,blink,voice;
    varying vec2 st;
    varying vec3 p,eye,n,code;
    varying float y;
    void main(){
      vec3 pattern=ink;
      vec3 q=position;
      if(pattern.z>0.){
        float loose=pattern.z*uv.y*uv.y;
        q+=loose*vec3(-.003*cos(clock*1.2),.005*sin(clock*1.8+pattern.z),.005*cos(clock*1.66));
      }
      p=q*1000.;
      if(p.z>30.&&pattern.x!=1.){
        float lid=p.y-131.5-.134*(abs(p.x)-32.);
        float w=1.-smoothstep(5.2,11.,abs(lid));
        q.y-=w*blink*(lid+1.)*.00092;
        float lip=p.y-77.-.007*p.x*p.x;
        q.y-=voice*.004*(1.-smoothstep(-4.,1.,lip))*(1.-smoothstep(15.,25.,abs(p.x)));
        if(pattern.x==3. && abs(lip)<3.)q.y-=voice*.0017;
      }
      vec4 v=modelViewMatrix*vec4(q,1.);
      y=(toRig*modelMatrix*vec4(q,1.)).y;
      n=normalMatrix*normal;
      eye=-v.xyz;
      code=pattern;
      st=uv;
      gl_Position=projectionMatrix*v;
    }
  `;
  portrait.fragmentShader= /* glsl */ `
    varying vec2 st;
    varying vec3 p,eye,n,code;
    varying float y;
    uniform float top,dusk,clock,voice,blink,focus;
    uniform vec3 signal;
    ${lines}
    void main(){
      if(y>top)discard;
      vec3 N=normalize(n);
      if(dot(N,eye)<0.)N=-N;
      float rim=pow(clamp(1.-dot(N,normalize(eye)),0.,1.),2.4);
      float sun=max(0.,dot(N,normalize(vec3(-.66,.74,.48))));
      float fill=max(0.,dot(N,normalize(vec3(.83,.41,.32))));
      float occ=smoothstep(64.,183.,p.y+.22*p.z);
      if(code.x<.5){
        vec2 orbit=vec2((abs(p.x)-32.)/22.,(p.y-136.)/9.);
        occ=.88-.72*exp(-dot(orbit,orbit))-.19*smoothstep(150.,188.,p.y);
      }
      float hue=pulse(y*.61-clock*.12);
      float gr=engrave((p.y+.18*p.z+1.8*sin(.043*p.x+.026*p.y))/5.7,.049);
      vec3 ink=vec3(.009,.013,.047);
      vec3 foam=vec3(.49,1.,1.);
      vec3 white=vec3(1.,.95,.83);
      vec3 c=ink;
      if(code.x<.5){
        float lit=.45*sun+.28*smoothstep(.21,.32,sun)+.18*fill+.12;
        c+=vec3(.21,.064,.057)+vec3(.78,.53,.3)*lit;
        c+=vec3(.074,.29,.42)*fill*fill;
        float cheek=length(vec2((abs(p.x)-39.)*.53,p.y-113.));
        c+=vec3(.13,-.025,-.01)*exp(-cheek*cheek*.004);
        float lip=length(vec2(p.x*.36,p.y-77.-.006*p.x*p.x));
        c=mix(c,c*vec3(.75,.36,.41),1.-smoothstep(4.,9.,lip));
        if(p.z>53. && abs(p.y-77.-.006*p.x*p.x)<.5+1.88*voice && abs(p.x)<18.)c=ink;
        c*=.64+.385*occ;
        c+=foam*(.022*gr+.19*rim+.071*hue*gr);
      }else if(code.x<1.5){
        float crest=smoothstep(86.,250.,p.y);
        float u=st.x*code.y+.23*sin(st.y*7.+st.x);
        float thread=engrave(u*1.86,.09);
        float glint=pow(max(0.,dot(N,normalize(vec3(-.41,.71,.52)))),8.);
        float band=pow(.5+.5*cos(.114*p.y+.029*p.x+.062*p.z),5.);
        c+=vec3(.128,.323,.53)*(.22+.69*crest)+white*(.43*sun+.209*fill+.153*crest);
        c*=.32+.69*occ;
        c+=foam*(.19*glint+.44*thread*occ+.2*band*crest+.29*rim);
        c+=white*(.13*thread+.19*sun)*crest;
      }else if(code.x<2.5)c=signal*1.4;
      else if(code.x<3.5)c=ink+vec3(.044,.002,.005)*sun;
      else if(code.x<5.5)c=white*1.41;
      else {
        vec2 gaze=vec2(abs(p.x)-32.-sign(p.x)*focus,p.y-132.6);
        float d=length(gaze);
        c=mix(white*.76,vec3(.01,.22,.24),1.-smoothstep(4.,5.,d));
        c=mix(c,ink,1.-smoothstep(2.,3.4,d));
        c+=white*1.5*exp(-dot(gaze-vec2(-1.8,1.2),gaze-vec2(-1.8,1.2))*.7);
        c=mix(c,ink,smoothstep(.57,.98,blink));
      }
      c+=foam*(.64*rim+.067*gr*hue);
      c+=white*2.*exp(-abs(y-top)*78.);
      gl_FragColor=vec4(c*(1.-.11*dusk),1.);
      #include <colorspace_fragment>
    }
  `;
  pen.paper.mount(head,portrait);
  return {blink,focus};
}

// The jacket is scored across the grain. Its back opens into a fan of long
// triangular coat tails, leaving the narrow trousers visible through the cuts.
function jacket(body: Group,m: Palette) {
  const {cloth,skin,hem,dark}=m.outfit;
  add(body,cut([[.839,.172,.123],[.945,.169,.127],[1.017,.141,.1],[1.094,.118,.082],
    [1.158,.124,.095],[1.279,.144,.124,.009],[1.329,.157,.119,.01],[1.396,.186,.093,-.003],
    [1.431,.18,.078,-.01],[1.447,.139,.074,-.011],[1.471,.063,.055,-.014],[1.475,.043,.042,-.014]],
    (p,a)=>{p.z+=.005*cos(a*9.+p.y*18)*sq(sin(p.y*19));},40),cloth);
  add(body,cut([[1.431,.099,.064,-.01],[1.456,.071,.061,-.014],[1.49,.054,.052,-.012],
    [1.54,.044,.046,-.008],[1.576,.043,.04,-.008],[1.605,.032,.027,-.003]]),skin);
  add(body,cut([[1.38,.119,.092,.026],[1.457,.075,.071,-.01],[1.512,.069,.066,-.014]],
    (p,a)=>p.y-=.061*Math.max(0,cos(a))**4),dark);
  // Cut both gold lines from the same tapered sash so they follow its slope.
  for(const j of [0,1,2]){
    add(body,cut([[1.021,.156,.116],[1.094,.133,.099]],(p,a,t)=>{
      const y=1.021+(j?(j-1)*.068+.005*t:.073*t)-.048*sin(a+.59);
      const width=.135+.312*(1.094-y)+(j?.0015:0);
      p.set(sin(a)*width,y,cos(a)*width*.766);
    },48,1),j?hem:dark);
  }
  // Model each fold once with two colours meeting on the same ridge.
  const coat=new Paper();
  for(let i=0;i<12;i++){
    const a=.33+i*(2*pi-.67)/12;
    const b=.33+(i+1)*(2*pi-.67)/12;
    const pleat=(theta:number,k:number,tip:number):Point=>{
      const back=.5-.5*cos(theta);
      const drop=.199+.098*sq(sin(3*theta))+.422*back-.122*sin(theta);
      return [( .137+k*(.102+.042*tip))*sin(theta)-k*k*.14*back,
        1.052-.052*sin(theta+.59)-k*(drop+.09*tip),
        (.101+k*(.106+.055*tip))*cos(theta)-.141*k*back];
    };
    const l=pleat(a,0,0), r=pleat(b,0,0), tail=pleat((a+b)/2,1,1);
    const left=pleat(a,.83,0),right=pleat(b,.83,0);
    coat.triangle(l,left,tail,.09);
    coat.triangle(l,r,tail,.19+.25*sq(sin(i*3.72)));
    coat.triangle(r,right,tail,.58);
  }
  for(const s of [-1,1]){
    const collar:Point=[.131*s,1.534-.01*s,-.115];
    const pointA:Point=[s*.071,1.473,.081], blade:Point=[s*.251,1.475-.009*s,-.018];
    const waist:Point=[-.04*s,1.065+.011*s,.111];
    const breast:Point=[s*.095,1.323,.137];
    const shoulder:Point=[s*.171,1.429,.097];
    const fall:Point=[s*.197,1.263,-.093];
    const nape:Point=[0,1.518,-.112];
    const back:Point=[.106*s,1.339,-.143];
    const hip:Point=[-.108*s,1.05,-.119];
    const seam:Point=[s*.054,1.258,.156];
    coat.triangle(nape,pointA,collar,.74);
    coat.triangle(nape,collar,back,.37);
    coat.triangle(collar,pointA,shoulder,.8);
    coat.triangle(collar,shoulder,blade,1.02);
    coat.triangle(shoulder,blade,fall,.37);
    coat.triangle(blade,back,collar,.18);
    coat.triangle(fall,back,blade,.54);
    coat.triangle(back,nape,hip,.64);
    coat.triangle(hip,back,fall,.12);
    coat.triangle(pointA,shoulder,breast,.5);
    coat.triangle(shoulder,breast,seam,.96);
    coat.triangle(shoulder,seam,waist,.17);
    coat.triangle(breast,seam,waist,.69);
    coat.triangle(pointA,seam,breast,1.12);
    coat.triangle(pointA,[-s*.026,1.29,.15],seam,s===1?.27:.95);
    coat.triangle(waist,[-s*.026,1.29,.15],seam,s===1?.4:.84);
    coat.triangle([.056*s,1.293,.16],[.09*s,1.325,.149],[.054*s,1.279,.16],.58,1);
  }
  const facet=coat.mount(body,m.mantle);
  facet.renderOrder=1;
  // Eight points of a small wind rose on the front of the sash.
  const clasp=new Paper();
  for(let i=0;i<8;i++){
    const a=i*pi/4,r=i%2?.022:.04;
    const at=(d:number,t:number,z:number):Point=>[.043+d*sin(t),1.019+d*cos(t),z];
    clasp.triangle(at(.014,a-.41,.125),at(r,a,.127),at(0,0,.145),.94,1);
    clasp.triangle(at(.014,a+.41,.125),at(r,a,.127),at(0,0,.145),.47);
  }
  clasp.mount(body,m.mantle).renderOrder=2;
  piping(body,hem,.0017,[.05,1.451,.06],[.019,1.413,.083],[.001,1.401,.094],[-.026,1.421,.08],[-.048,1.451,.062]);
}

const up=new Vector3(0,1,0);
function arm(body: Group, m: Palette, s: number) {
  const {cloth,skin,hem,cable}=m.outfit;
  const upper=add(body,cut([[-.16,0,0],[-.1,.047,.053],[.07,.069,.071],[.31,.064,.067],
    [.52,.06,.059],[.87,.051,.049],[1,.048,.049],[1.11,.029,.033],[1.13,0,0]],
    (p,a)=>p.x*=1+.049*cos(a*7+p.y*6),24),cloth);
  const forearm=add(body,cut([[-.13,0,0],[-.08,.035,.038],[.07,.051,.051],[.31,.047,.05],
    [.64,.04,.04],[.87,.03,.032],[.995,.029,.028],[1.031,0,0]],undefined,24),cable);
  const cuff=add(body,cut([[.675,.043,.042],[.723,.042,.042],[.742,.046,.046],[.939,.037,.036],
    [.96,.029,.028]],(p,a)=>p.y+=.083*cos(a),24,1),cloth);
  const braid=add(body,cut([[.897,.04,.039],[.914,.04,.039]],(p,a)=>p.y+=.083*cos(a),24,1),hem);
  const hand=new Group();
  body.add(hand);
  add(hand,cut([[-.025,.013,.01],[0,.024,.017],[.026,.031,.018],[.056,.037,.014],
    [.078,.034,.01],[.086,.024,.007],[.091,0,0]],undefined,16),skin);
  for(let i=0;i<4;i++){
    const x=s*(1.5-i)*.017;
    const length=[.077,.082,.072,.059][i];
    const finger=add(hand,cut([[0,.009,.007],[.026,.0082,.007,-.002],[.05,.007,.0063,-.008],
      [.065,.0064,.0058,-.014],[.071,0,0,-.016]],
      p=>{if(s<0&&i===0)p.z*=.21;},10,2),skin,x,.075,.001);
    finger.scale.y=length/.071;
    finger.rotation.z=-x*(s>0?2:4);
    finger.rotation.x=-.023*(i+1)*(s>0?1:3);
  }
  piping(hand,skin,.01,[s*.018,.014,.001],[s*.034,.037,-.012],[s*.043,.068,-.029],[s*.038,.086,-.037]);
  const shoulder=new Vector3(s*.153,1.389,-.009),delta=new Vector3(),pole=new Vector3();
  const elbow=new Vector3(),wrist=new Vector3();
  const link=(mesh: Mesh,start: Vector3,end: Vector3)=>{
    delta.subVectors(end,start);
    mesh.position.copy(start);
    mesh.scale.y=delta.length();
    mesh.quaternion.setFromUnitVectors(up,delta.normalize());
  };
  return (palm:Vector3,pitch:number,yaw:number,roll:number)=>{
    hand.rotation.set(pitch,yaw,roll,'YXZ');
    wrist.copy(up).applyQuaternion(hand.quaternion).multiplyScalar(-.061).add(palm);
    hand.position.copy(wrist);
    delta.subVectors(wrist,shoulder);
    const dist=delta.length();
    delta.normalize();
    pole.set(s*.71,-1,-.51);
    pole.addScaledVector(delta,-pole.dot(delta)).normalize();
    const l=Math.max(.289,.523*dist),r=Math.max(.265,.479*dist);
    const offset=(l*l-r*r+dist*dist)/(2*dist);
    elbow.copy(shoulder).addScaledVector(delta,offset).addScaledVector(pole,Math.sqrt(Math.max(0,l*l-offset*offset)));
    link(upper,shoulder,elbow);
    link(forearm,elbow,wrist);
    link(cuff,elbow,wrist);
    link(braid,elbow,wrist);
  };
}

export function create(): Candidate {
  const root=new Group(), tide=new Group(), body=new Group(), head=new Group();
  const m=palette(), u=m.uniforms;
  root.add(tide);
  tide.add(body);
  body.add(head);
  head.position.set(0,1.495,.006);
  const face=navigator(head,m);
  jacket(body,m);
  const port=arm(body,m,-1),starboard=arm(body,m,1);
  const portLeg=leg(tide,-1,false,m.outfit),starboardLeg=leg(tide,1,false,m.outfit);
  const shafts=breaker(tide,m);
  const {keel,halo}=boat(tide,m);
  const wash=glow(0x55caff,.94,.44),foam=glow(0x8bfaff,.52,.43);
  const lantern=glow(0x50ddff,.75,.54), hair=glow(0xb9eaff,.39,.25);
  wash.position.set(-.038,.36,-.17);
  foam.position.set(-.334,1.383,-.055);
  lantern.position.set(.023,.044,.02);
  hair.position.set(-.038,.18,-.047);
  tide.add(wash,foam,lantern);
  head.add(hair);
  const toRig=()=>{ u.toRig.value.copy(root.matrixWorld).invert(); };
  root.traverse(node=>{if(node instanceof Mesh)node.onBeforeRender=toRig;});
  const hull=new Vector3(),hand=new Vector3(),guide=new Vector3();
  const warm=new Color(0xffb55d),amber=new Color(0xff8115),mint=new Color(TONE.mint);
  let phase=0;
  return {
    root,
    update(f){
      const {weight:w,reduced}=f;
      const t=reduced?0:f.time, beat=reduced?0:f.beat, voice=reduced?.34*w.speaking:f.voice;
      const ask=w['needs-you'],yes=w.approved,hear=w.listening,plan=w.thinking,say=w.speaking;
      const present=ease(f.presence),away=ease(w.unbound);
      const drift=sin(t*1.4+.31),swell=sin(t*1.18-.52);
      const ride=.5+.5*cos(t*1.18-.52);
      const wind=reduced?0:Math.tanh(f.travel.x*1.62),forward=reduced?0:Math.tanh(f.travel.z*1.62);
      const speed=Math.min(1,Math.hypot(wind,forward));
      phase+=f.dt*speed*7.4;
      const step=sin(phase)*speed;
      const y=1.93*present*(1-away);
      const forming=w.idle*(1-ease((present*(1-away)-.48)/.38));
      root.visible=present>.0001;
      head.visible=y>1.49;
      body.visible=y>.19;
      shafts.visible=away<.98;
      u.top.value=y;
      u.clock.value=t;
      u.dusk.value=f.night;
      u.voice.value=voice;
      u.ebb.value=away;
      u.lift.value=.044*yes+.043*voice-.086*plan-.084*hear;
      u.roll.value=.015*drift+.041*plan-.03*hear;
      u.tide.value=swell;
      u.trail.value.set(-.035*wind,0,-.053*forward);
      u.signal.value.copy(warm).lerp(amber,ask).lerp(mint,yes);
      u.answer.value=ask+yes;
      tide.rotation.y=.022*drift-.51*(1-present)-.79*away;
      body.rotation.set(.028+.068*hear+.053*plan+.049*beat*yes+.03*forward,
        -.067+.052*drift+.065*step+.23*plan-.18*ask+.12*hear*(reduced?0:f.look.yaw),
        .019+.014*drift-.042*wind+.026*hear-.056*plan);
      body.position.set(-.022+sin(body.rotation.z),.006*drift+.011*step*step-.014*beat*yes,-sin(body.rotation.x));
      body.updateMatrix();
      portLeg(-step,Math.max(0,-cos(phase))*speed,plan*.28,.074);
      starboardLeg(step,Math.max(0,cos(phase))*speed,plan*.28,.115);
      const look=reduced?0:.24+.63*hear+.27*say+.42*ask;
      head.rotation.set(.126+.061*drift+.31*plan-.113*hear+.243*beat*yes-.09*yes-.054*voice+look*f.look.pitch,
        .532+.081*sin(t*.71)-.52*hear-.35*ask-.36*say-.3*plan+look*f.look.yaw,
        -.04+.034*drift-.152*hear+.09*plan,'YXZ');
      face.blink.value=reduced?0:Math.exp(-sq((t%5.37-4.87)*17));
      face.focus.value=.63+.74*drift+look*2.8*f.look.yaw;
      hand.set(.294+.019*drift-.141*plan-.177*ask+.012*say,
        1.232+.027*swell-.171*hear-.074*plan-.055*ask+.056*yes+.033*beat+.028*voice,
        .222+.033*ride+.052*plan+.107*ask-.043*hear);
      starboard(hand,1.43-.109*yes-.061*swell,.34-.26*ask-.79*plan,.042+.082*drift);
      guide.set(-.278-.021*swell*(1-hear)+.172*hear+.307*plan+.216*ask+.092*say-.072*voice-.035*yes,
        .966+.045*drift+.584*hear-.041*drift*hear+.264*plan+.216*ask+.197*say+.128*voice+.187*yes+.31*forming,
        .158+.038*drift-.052*hear+.126*plan+.166*ask+.103*say);
      port(guide,2.12-.5*ask-2.54*hear-1.14*plan-.65*say-.48*yes-.8*forming,
        -.46+.68*ask-.49*hear+1.67*plan+.57*say,.21-.72*ask-.21*hear-.31*plan-.12*say);
      hull.copy(hand).applyMatrix4(body.matrix);
      hull.y+=.044+.025*ride+.08*yes+.055*beat*yes+.017*voice;
      hull.z+=.023+.026*yes;
      hull.x+=.011-.074*ask+.03*yes;
      const radius=Math.hypot(hull.x,hull.z);
      if(radius>.409){
        hull.x*=.409/radius;
        hull.z*=.409/radius;
      }
      u.berth.value.copy(hull);
      keel.position.copy(hull);
      keel.position.y+=away*(.118-hull.y);
      keel.position.x*=1-.84*away;
      keel.position.z*=1-.43*away;
      keel.rotation.set(.06+.107*drift+.11*say,-.17+.168*swell+.85*plan-.43*yes-.22*ask+.95*away,
        .049+.09*swell+.066*voice+.16*beat*yes-.08*ask,'YXZ');
      const launch=ease((present-.61)/.26);
      const tuck=sq(Math.max(0,cos(t*.77+1.47)))*w.idle;
      u.fold.value=launch*(1-.62*tuck-.32*plan*(.55+.45*drift)-.19*say+.19*voice);
      keel.visible=launch>.015;
      keel.scale.setScalar(launch*(1+.056*voice-.17*tuck+.16*away));
      halo.material.color.copy(u.signal.value);
      halo.material.opacity=.44+.16*ride+.2*voice+.27*yes;
      lantern.material.opacity=present*(.55+.17*swell);
      wash.material.opacity=.35*ease(y*2);
      foam.position.y=1.4+.031*swell+u.lift.value;
      foam.material.opacity=ease((y-1.11)*3)*(.39+.106*drift);
      hair.material.opacity=.24*ease((y-1.53)*6);
    },
  };
}
