import {
  AdditiveBlending, BackSide, BufferGeometry, CatmullRomCurve3, DoubleSide, Euler,
  Float32BufferAttribute, Group, MathUtils, Matrix4, Mesh, Points, Quaternion, ShaderMaterial,
  Vector2, Vector3,
} from 'three';
import type { Candidate } from '../kit';
import { bell, limit, pi, sin, cos } from './form';

type P = [number, number, number];
type Surface = (u: number, v: number) => P;
const { abs, max, min, sqrt, pow } = Math;
const tau = 2 * pi;
const ease = MathUtils.smoothstep;
const mix = MathUtils.lerp;
const soft = (n: number, k: number) => Math.sign(n) * pow(abs(n), k);
const samples = (count: number, f: (t: number) => P) => Array.from({ length: count + 1 }, (_, i) => f(i / count));
const Ink = 0, Porcelain = 1, Rice = 2, Wash = 3, Sumi = 4, Gold = 5, Ice = 6,
  Pencil = 7, Hair = 8, Iris = 9, Wood = 10, Cushion = 11, Plan = 12, Filament = 13, Prism = 14;

// The brush, cloth and joinery share a millimetre grid. Keep a separate index
// for the big masses so only they need a silhouette pass.
class Drawing {
  private p: number[] = [];
  private uv: number[] = [];
  private pigment: number[] = [];
  private faces: number[] = [];
  private edge: number[] = [];

  patch(kind: number, cols: number, rows: number, fn: Surface, loop = false, trim = false) {
    const base = this.p.length / 3, stride = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) for (let i = 0; i < stride; i++) {
      const u = i / cols, v = j / rows;
      const point=fn(u,v);
      this.p.push(point[0],point[1],point[2]);
      this.uv.push(u, v);
      this.pigment.push(kind);
      if (j === rows || i === cols) continue;
      const a = base + j * stride + i, b = base + j * stride + (i + 1) % stride;
      this.faces.push(a, b, b + stride, a, b + stride, a + stride);
      if (trim) this.edge.push(a, b, b + stride, a, b + stride, a + stride);
    }
  }

  // An elliptical brush with a transported nib. Flat strokes can turn a cuff,
  // follow the planes of a cheek or widen into a solid ribbon of bent wood.
  stroke(kind: number, path: P[], width: number, depth = width, taper = .52,
    ref: P = [0, 0, 1], steps = path.length * 2, sides = 5, corner = 1) {
    const knots = path.map(p => new Vector3(...p));
    const curve = steps === knots.length-1 ? knots : new CatmullRomCurve3(knots).getPoints(steps);
    const span = Array.from({length:sides},(_,i) => width*soft(cos(tau*i/sides),corner));
    const lift = Array.from({length:sides},(_,i) => depth*soft(sin(tau*i/sides),corner));
    const front = new Vector3(...ref), side = new Vector3(), tangent = new Vector3();
    let q = curve[0], r = 1;
    this.patch(kind, sides, steps, (u, v) => {
      if (!u) {
        const k = Math.round(v * steps);
        q = curve[k];
        tangent.subVectors(curve[min(k + 1, steps)], curve[max(k - 1, 0)]).normalize();
        side.crossVectors(front, tangent);
        if (side.lengthSq() < .000001) side.set(1, 0, 0);
        side.normalize();
        front.crossVectors(tangent, side).normalize();
        r = .018 + .982 * pow(max(0, sin(pi * v)), taper);
      }
      const idx = Math.round(u*sides), a=span[idx]*r, b=lift[idx]*r;
      return [q.x + side.x*a + front.x*b, q.y + side.y*a + front.y*b, q.z + side.z*a + front.z*b];
    }, true);
  }

  line(kind: number, path: P[], w: number, taper = 0) {
    this.stroke(kind, path, w, w, taper, [0, 0, 1], path.length - 1, 4);
  }

  oval(kind: number, [x,y,z]: P, w: number, h: number, d: number, cols = 14) {
    this.patch(kind, cols, 8, (u,v) => [x+w*sin(tau*u)*sin(pi*v), y-h*cos(pi*v), z+d*cos(tau*u)*sin(pi*v)], true);
  }

  // Each station gives height, half width, half depth and optional depth and side offsets.
  form(kind: number, rows: number[][], sides = 36, detail = 2,
    shape?: (p: P, angle: number, v: number) => void, trim = true) {
    const last = rows.length - 1;
    let w = 0, d = 0, x = 0, y = 0, z = 0;
    this.patch(kind, sides, detail * last, (u,v) => {
      if (!u) {
        const i = min(last - 1, Math.floor(v * last)), t = last * v - i;
        const at = (n: number) => {
          const a = rows[max(0,i-1)][n] ?? 0, b = rows[i][n] ?? 0;
          const c = rows[i+1][n] ?? 0, e = rows[min(last,i+2)][n] ?? 0;
          return b + .5*t*(c-a + t*(2*a-5*b+4*c-e + t*(3*(b-c)+e-a)));
        };
        y = at(0); w = at(1); d = at(2); z = at(3); x = at(4);
      }
      const a = tau*u, p: P = [x+w*sin(a), y, z+d*cos(a)];
      shape?.(p,a,v);
      return p;
    }, true, trim);
  }

  build() {
    const surface = new BufferGeometry();
    surface.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    surface.setAttribute('pigment', new Float32BufferAttribute(this.pigment, 1));
    surface.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    surface.setIndex(this.faces);
    surface.computeVertexNormals();
    const outline = new BufferGeometry();
    outline.attributes = { ...surface.attributes };
    outline.setIndex(this.edge);
    return { surface, outline };
  }
}

function studio(root: Group) {
  const uniforms = {
    clock:{value:0}, dusk:{value:0}, reveal:{value:1}, fill:{value:0}, speech:{value:0},
    wait:{value:0}, yes:{value:0}, gone:{value:0}, blink:{value:0}, glance:{value:0},
    toDesk:{value:new Matrix4()}, pixels:{value:new Vector2()},
  };
  const vertexShader = /* glsl */`
    uniform mat4 toDesk;
    uniform float blink, speech;
    attribute float pigment;
    varying vec3 n, eye, desk, p;
    varying vec2 st;
    varying float k;
    void main(){
      k=pigment; st=uv;
      p=position;
      #ifdef BUST
        if (p.z>40. && abs(p.x)<55.) {
          float lid=123.+.085*(abs(p.x)-32.);
          p.y-=blink*(p.y-lid)*.97*(1.-smoothstep(6.,12.,abs(p.y-lid)));
          p.y-=speech*4.3*(1.-smoothstep(53.,72.,p.y))*smoothstep(20.,45.,p.y);
        }
      #endif
      n=normalMatrix*normal;
      #ifdef OUTLINE
        float wide=2.45+1.15*sin(.042*p.y+.06*p.x)+.54*cos(.092*p.z);
        p+=normal*wide;
      #endif
      desk=(toDesk*modelMatrix*vec4(p,1.)).xyz*1000.;
      vec4 q=modelViewMatrix*vec4(p,1.);
      eye=-q.xyz;
      gl_Position=projectionMatrix*q;
    }`;
  const fragmentShader = /* glsl */`
    varying vec3 n,eye,desk,p;
    varying vec2 st;
    varying float k;
    uniform float clock,dusk,reveal,fill,speech,wait,yes,gone,glance;
    float smoothCut(float x,float c){
      float w=clamp(.65*fwidth(x),.018,.11);
      return smoothstep(c-w,c+w,x);
    }
    float rule(float x,float w){
      float d=abs(fract(x+.5)-.5);
      float aa=max(.001,fwidth(x)*.56);
      return (1.-smoothstep(w-aa,w+aa,d))*(1.-smoothstep(.35,1.3,aa));
    }
    void main(){
      vec3 carbon=vec3(.026,.048,.10), lapis=vec3(.073,.154,.264);
      vec3 lake=vec3(.184,.46,.64), sky=vec3(.47,.835,.986);
      vec3 frost=vec3(.86,.995,1.), white=vec3(1.,.997,.924);
      vec3 gilt=mix(vec3(1.,.79,.42),vec3(1.,.60,.10),wait);
      gilt=mix(gilt,vec3(.38,1.,.799),yes);
      vec3 light=mix(sky,gilt,.90*(yes+wait));
      float t=clock, x=desk.x, y=desk.y, z=desk.z;
      vec3 N=normalize(n), V=normalize(eye);
      if(dot(N,V)<0.) N=-N;
      float facing=max(0.,dot(N,V));
      float rim=1.-smoothCut(facing,.275);
      float key=dot(N,normalize(vec3(-.61,.72,.36)));
      float hot=smoothCut(key,.56), mid=smoothCut(key,.045);
      float scratch=p.y*.075-p.x*.089+.033*p.z+.19*sin(p.x*.033);
      float tooth=rule(scratch,.081);
      float split=x+231.+.097*z+25.*sin(.009*y+.8*sin(t*.65))+14.*sin(.022*y);
      float sweep=abs(fract(.00052*y-.156*t+.00013*x+.11)-.5);
      float pass=exp(-sweep*35.);
      float wet=exp(-.026*abs(split-17.));
      float draft=1.-smoothstep(-24.,44.,split+32.*pass);
      float boundary=reveal*1390.-730.-x+.13*y-.28*z+262.*sin(3.14159*reveal);
      float alpha=1.;
      vec3 c=carbon;
      #ifdef FRAME
        float line=fract(y*.00036+x*.00031-.134*t);
        c=mix(gilt,white,.85*exp(-47.*abs(line-.5)));
        alpha=(k>6.? .43 : .96)*smoothstep(0.,.18,reveal);
        if(k>6.) c=mix(c,sky,.32);
      #else
        #ifdef CHAIR
          float cut=fill*1.28-.13-(.00075*p.y-.00092*p.x+.00025*p.z+.256);
          float front=exp(-74.*abs(cut));
          if(k<11.5 && cut<0.) discard;
          if(k>11.5){
            c=mix(light,white,.48+.48*cos(15.*cut+2.*t));
            c=mix(c,gilt,smoothstep(-.23,.015,cut)+.15);
            alpha=mix(.92,.49,smoothstep(-.01,.05,cut));
            if(k>12.5) alpha*=.47*(1.-smoothstep(-.04,0.,cut));
          }else{
            if(k<10.5){
              float grain=.5+.5*sin(1.46*p.x+.36*p.y+p.z+.77*sin(.16*p.y));
              c=mix(vec3(.17,.07,.084),vec3(.502,.227,.134),mid);
              c=mix(c,vec3(.825,.459,.217),hot);
              c+=.043*grain;
            }else{
              c=mix(vec3(.325,.19,.186),vec3(.89,.68,.428),mid);
              c=mix(c,white,hot);
              c-=.112*tooth*(1.-hot);
            }
            c=mix(c,gilt,rim*.68);
          }
          c+=front*gilt*.71;
          alpha*=smoothstep(.21,.79,reveal);
        #else
          if(boundary< -185. || gone>.998) discard;
          #ifdef BUST
            draft*=smoothstep(54.,113.,-p.x);
          #endif
          #ifdef OUTLINE
            c=mix(carbon,light,.93*smoothstep(.07,.70,-N.x+.27*N.y)*(.9+.1*cos(t+y*.034)));
            c=mix(c,light,draft*.77);
            alpha=1.-draft*.54;
          #else
            if(k<.5) c=carbon;
            else if(k<1.5){
              c=mix(vec3(.247,.466,.636),vec3(.704,.884,.94),smoothCut(key,-.22));
              c=mix(c,vec3(.994,.98,.88),smoothCut(key,.23));
              c=mix(c,sky,rim*.76);
              #ifdef BUST
                float hat=smoothstep(130.,133.,p.y-.12*p.x);
                c=mix(c,c*vec3(.52,.74,.88),hat*.82);
              #endif
            }else if(k<2.5){
              c=mix(lake,vec3(.68,.886,.955),mid);
              c=mix(c,frost,hot);
              c-=.2*tooth*(1.-mid);
            }else if(k<3.5){
              c=mix(lapis,vec3(.168,.48,.69),mid);
              c=mix(c,vec3(.52,.867,.98),hot);
              c=mix(c,carbon,.37*(1.-hot)*tooth);
            }else if(k<4.5 || (k>7.5 && k<8.5)){
              c=mix(carbon,lapis,mid);
              c=mix(c,vec3(.163,.355,.526),hot);
              c+=tooth*sky*.086*(1.-hot);
              if(k>7.5) c*=.77;
            }else if(k<5.5) c=mix(gilt,white,hot*.74);
            else if(k<6.5) c=mix(light,frost,.45+.39*sin(y*.024-t*1.8));
            else if(k<7.5) {
              float pulse=fract(.16*t-.0012*y-.0007*x);
              float lead=exp(-110.*abs(pulse-.32));
              c=mix(sky,frost,max(pass,lead));
              alpha=(.47+.32*pass)*(.42+.58*smoothstep(.22,.32,pulse))+.47*lead;
            }else if(k<9.5){
              vec2 uv=st-vec2(.51+glance,.52);
              float pupil=length(uv*vec2(1.,.38));
              c=mix(frost,carbon,1.-smoothstep(.158,.19,pupil));
              if(pupil<.146 && uv.y<.04) c=mix(lake,sky,-uv.y*1.8);
              if(pupil<.091) c=carbon;
              if(length((uv-vec2(-.05,.145))*vec2(1.,.39))<.045) c=white;
            }else c=mix(gilt,white,hot*.81);
            if (k>1.5 && k<4.5) {
              float beam=rule(.068*y+.013*x-.45*t,.042);
              c=mix(c,light,(1.-smoothCut(facing,.36))*.81);
              c+=.166*beam*light+.165*pass*sky;
              alpha=.91+.09*rim;
            }
            // Beyond the wet margin only the sections and grazing edges remain.
            if(draft>.001 && k<5.){
              float course=rule((y+.12*z)/54.,.017);
              float warp=rule(st.x*9.+.2*st.y,.018);
              float construction=max(max(course,warp*.75),rim);
              c=mix(c,mix(lake,light,construction),draft);
              alpha*=mix(1.,.063+.77*construction+.15*pass,draft);
              if(alpha<.14 && draft>.94) discard;
            }
            if(k>.5 && k<8.) c+=light*(.45*wet+.13*pass);
          #endif
          if(boundary<0.){
            float strokes=rule(y/26.-x/47.,.049);
            float trace=max(strokes,.85*rim);
            if(trace<.24) discard;
            c=mix(light,gilt,.85);
            alpha=trace*smoothstep(-185.,0.,boundary);
          }
          c+=gilt*exp(-.078*abs(boundary));
          alpha*=1.-smoothstep(.16,1.,gone);
        #endif
      #endif
      if(alpha<.01) discard;
      gl_FragColor=vec4(pow(max(c,vec3(0.)),vec3(2.2))*(1.-.115*dusk),alpha);
      #include <colorspace_fragment>
    }`;
  const mat = (defines: Record<string,number>) => {
    const m = new ShaderMaterial({
      uniforms, vertexShader, fragmentShader, defines, transparent:true, depthWrite:true,
      side: defines.OUTLINE ? BackSide : DoubleSide,
    });
    m.forceSinglePass = true;
    return m;
  };
  const paint = mat({}), face = mat({BUST:1}), chair = mat({CHAIR:1}), frame = mat({FRAME:1});
  const line = mat({OUTLINE:1}), profile = mat({OUTLINE:1,BUST:1});
  const sync = () => uniforms.toDesk.value.copy(root.matrixWorld).invert();
  function add(parent: Group, drawing: Drawing, kind: 'face'|'frame'|'chair'|'cloth' = 'cloth') {
    const {surface, outline} = drawing.build();
    const mesh = new Mesh(surface, kind === 'face' ? face : kind === 'chair' ? chair : kind === 'frame' ? frame : paint);
    mesh.onBeforeRender = sync;
    mesh.renderOrder = kind === 'frame' ? 0 : 2;
    parent.add(mesh);
    if (outline.index!.count) {
      const hull = new Mesh(outline, kind === 'face' ? profile : line);
      hull.onBeforeRender = sync;
      hull.renderOrder = 3;
      parent.add(hull);
    }
    return surface;
  }
  return { uniforms, add };
}
type Studio = ReturnType<typeof studio>;
function pivot(parent: Group, x=0, y=0, z=0) {
  const part = new Group();
  part.position.set(x,y,z);
  parent.add(part);
  return part;
}

// A modeller's section and a brush share the very same cheek and brow relief.
// This keeps the creases and the eyelids on the face even in a grazing view.
function portrait(head: Group, studio: Studio) {
  const pen = new Drawing();
  const jaw = [
    [18,2,65,64],[22,19,78,35],[31,34,83,9],[47,51,82,-31],[67,61,82,-66],
    [89,67,81,-89],[107,72,80,-98],[124,73,78,-102],[145,74,83,-104],
    [169,76,80,-103],[192,75,74,-99],[216,63,59,-81],[235,29,21,-44],[240,2,-9,-14],
  ];
  function section(y: number, n: number) {
    let i=0;
    while(i<jaw.length-2 && jaw[i+1][0]<y) i++;
    const a=jaw[max(i-1,0)], b=jaw[i], c=jaw[i+1], d=jaw[min(i+2,jaw.length-1)];
    const h=c[0]-b[0], t=limit((y-b[0])/h);
    const m=h*(c[n]-a[n])/(c[0]-a[0]), l=h*(d[n]-b[n])/(d[0]-b[0]);
    return mix(b[n],c[n],t*t*(3-2*t)) + t*(1-t)*(m*(1-t)-l*t);
  }
  let height=-1, front=0, back=0, side=0, width=0;
  function depth(x: number, y: number, c: number) {
    if(y!==height) {
      height=y; front=section(y,2); back=section(y,3);
      side=mix((front+back)/2,-4,ease(y,20,86)*(1-ease(y,171,229)));
    }
    if(c<0) return side+(side-back)*c;
    x=abs(x);
    const cheek=5.4*bell((x-43)/18)*bell((y-104-.2*x)/14)-3*bell((x-48)/16)*bell((y-83)/16);
    const eye=(x-32)/16;
    const orbit=bell(eye)*(-5*bell((y-123)/11)+4*bell((y-123)/6)+5*bell((y-141)/6));
    const nose=bell(x/10)*(18*bell((y-112)/25)+16*bell((y-93)/9))+
      7*bell((x-11)/5)*bell((y-88)/4)+5*bell(x/6)*bell((y-87)/4);
    const lips=bell(x/19)*(3.6*bell((y-67)/4)+4.8*bell((y-59)/4)+2*bell((y-72)/13));
    return side+c*(front-side+(1-c*c)*27*bell((y-106)/84)+cheek+orbit+nose+lips+3*bell((y-36)/9)*bell(x/26));
  }
  const skin=(x:number,y:number,r=0):P=>[x,y,depth(x,y,sqrt(max(0,1-(x/section(y,1))**2)))+r];
  pen.patch(Porcelain,84,68,(u,v)=>{
    const y=v<.75?18+v*180:153+(v-.75)*348;
    if(!u) width=section(y,1);
    const x=width*sin(tau*u), z=depth(x,y,cos(tau*u));
    return [x,y+17*ease(-z,0,70)*bell((y-60)/35),z];
  },true,true);
  for(const s of [-1,1]){
    const lid=(u:number,v:number,r:number) => {
      const x=15+u*34;
      return skin(x*s,123+.085*(x-32)+sin(pi*u)*(v*10-4.2),r);
    };
    pen.patch(Iris,20,6,(u,v)=>lid(u,v,.91+1.3*sin(pi*u)*sin(pi*v)));
    pen.stroke(Ink,samples(10,u=>lid(u,1,1.57)),1.87,1.3,.36);
    pen.stroke(Ink,samples(10,u=>lid(u,0,1.31)),.79,.82);
    pen.stroke(Ink,samples(10,u=>lid(u,1.45,1)),.58,.84);
    pen.stroke(Ink,samples(12,t=>skin(s*(12+44*t),138.5+6*sin(2.7*t)-t*3+s*1.2,1.65)),3.25,2,.47);
    pen.stroke(Ink,samples(8,t=>skin(s*(34+18*t),114+4*t*t,1)),.67,.66);
    pen.stroke(Ink,samples(8,t=>skin(s*(5+10*t),86+1.8*sin(t*pi),1.5)),1.13,1.1);
    for (let i=0;i<6;i++) {
      const x=41+i*3;
      pen.line(i<3?Wash:Ink,samples(3,t=>skin(s*(x-5*t),109+i*.72-8*t,.83)),.52,.42);
    }
    pen.oval(Porcelain,[s*72,107,1],10,21,14);
    pen.stroke(Ink,[[s*75,91,9],[s*79,111,10],[s*78,120,8],[s*81,116,-5],[s*81,106,-8]],1.27,1.5);
    pen.oval(Gold,[s*77,90,7],3.3,4,3.3);
  }
  pen.stroke(Ink,samples(8,t=>skin(-7+t*3,119-24*t,1)),.87,1.06);
  pen.stroke(Ink,samples(18,t=>skin((t-.5)*48,63+4.5*(2*t-1)**2+1.12*t+.49*sin(4*pi*t),1.29)),1.24,1.42,.34);
  pen.stroke(Ink,samples(8,t=>skin(t*17-9,54-.8*sin(t*pi),1)),.78,.95);
  // A cropped salt and pepper beard, swept outwards along the jaw.
  for (const s of [-1,1]) {
    pen.patch(Hair,26,6,(u,v)=>{
      const y=22+49*u**1.7+v*(18+3*cos(7*u)-8*sin(pi*u));
      return skin(s*(section(y,1)-1)*sin(1.57*u), y, 1.72);
    });
    for(let i=0;i<12;i++){
      const x=i*3.6+2, y=41+13*(i/12)**3;
      pen.line(i%3===2?Ice:Ink,samples(4,t=>skin(s*(x+3*t),y-9*t,2.1)),.75,.61);
    }
  }
  pen.form(Hair,[[56,35,33,-48],[79,65,53,-46],[128,78,70,-35],[170,81,90,-17],[205,76,78,-13],[232,1,1,-11]],
    40,2,(p,a)=>{p[1]+=56*max(0,cos(a))**2*(1-ease(p[1],128,183));},false);
  for (const s of [-1,1]) {
    for (let i=0;i<6;i++){
      const a=1.27+i*.33, x=s*sin(a), z=cos(a);
      const lock:P[]=[[77*x,181,94*z-7],[82*x,142,101*z-9],[82*x,108+8*cos(i),104*z-15],[(86+7*sin(i*3))*x,78+22*z+14*sin(i*1.73),112*z-24]];
      if(i===0) lock[3]=[s*64,86,35];
      pen.stroke(Hair,lock,17,8,.62,[x,0,z],10,8);
      pen.stroke(i%2===0?Ice:Wash,lock.map(([u,v,w])=>[u+8*x,v+4,w+8*z]),1.39,1,.58,[x,0,z]);
    }
  }
  for(let i=0;i<4;i++){
    const x=i*9;
    const lock:P[]=[[-23+x,188,82],[-43+x,166,78+x*.35],[-60+x,151,61+x*.7],[-62+x,122+6*i,48+x*.94]];
    pen.stroke(Hair,lock,10,5,.87,[0,0,1],10,8);
    pen.stroke(i===1?Ice:Wash,lock.map(([u,v,w])=>[u-2,v,w+5]),1.33,1);
  }
  studio.add(head,pen,'face');
  const hat=pivot(head,0,176,-8), felt=new Drawing();
  // The turned-up brim and the double dent of a pinched felt crown.
  const brim=(u:number,v:number):P=>{
    const a=tau*u, w=74+112*v, d=90+100*v;
    return [w*sin(a),-4*cos(a)+v*v*(25*sin(a)**2-14*cos(a)+8*sin(a)),d*cos(a)+6*v];
  };
  felt.patch(Sumi,72,8,brim,true);
  felt.line(Ink,samples(80,t=>brim(t,1)),3.82);
  felt.line(Ice,samples(80,t=>{const p=brim(t,1);p[1]+=3;return p;}),1.9);
  felt.line(Gold,samples(46,t=>{const p=brim(t*.56+.61,.93);p[1]-=1.2;return p;}),1.2);
  felt.form(Sumi,[[-4,90,107],[22,92,110],[49,89,106],[86,84,100],[103,77,94],
    [108,64,80],[97,48,64],[89,9,12],[88,0,0]],56,3,(p,a,v)=>{
    p[0]*=1-.22*bell((cos(a)-.71)/.27)*bell((v-.36)/.18);
    p[1]-=cos(a)*(6+5*sin(pi*v));
    p[2]-=8*v;
  },false);
  felt.form(Ink,[[1,94,112],[11,95,113],[32,93,111]],56,2,(p,a)=>{p[1]-=6*cos(a);},false);
  for(const h of [4,28]) felt.line(Gold,samples(72,t=>[95*sin(tau*t),h-6*cos(tau*t),113*cos(tau*t)]),h===4?2.4:1.54);
  for (let i=0;i<16;i++){
    const a=1.34+i*.045;
    felt.line(Pencil,samples(6,t=>[-(93-t*8)*sin(a+.28*t),36+55*t,-(110-t*9)*cos(a+.28*t)]),.95,.44);
  }
  // A split brass nib pinned to the band.
  felt.stroke(Gold,[[-81,10,63],[-99,40,46],[-126,82,21]],10,3,.81,[-.8,0,.6],10,7);
  felt.stroke(Ink,[[-88,22,61],[-102,41,48],[-124,77,26]],1.6,1.7);
  felt.oval(Gold,[-87,18,58],8,8,7);
  studio.add(hat,felt,'face');
  return hat;
}

function costume(parent:Group, studio:Studio) {
  const cut=new Drawing();
  cut.form(Porcelain,[[1388,65,52],[1446,54,57,-6],[1500,49,51,-6],[1552,53,56,-3]],28);
  cut.form(Rice,[[938,148,103],[1030,134,98],[1090,139,103],[1190,158,112],
    [1310,193,125,5],[1373,205,111],[1414,178,79],[1440,89,59],[1449,55,54]],40,2,(p,a)=>{
    p[2]+=bell((p[1]-1080)/81)*sin(a*8+.051*p[1])*6;
  });
  const stand=(u:number,v:number):P=>{
    const a=u*tau, radius=84-21*v;
    return [radius*sin(a),1417+46*v-11*cos(a),radius*cos(a)-4];
  };
  cut.patch(Rice,36,4,stand,true);
  cut.line(Ink,samples(40,t=>stand(t,1)),1.7);
  cut.line(Gold,samples(40,t=>stand(t,.89)),1.19);
  cut.form(Sumi,[[841,136,95,-2],[900,167,122,-6],[1002,151,116,-8],[1040,138,103]],32,2,undefined,false);
  cut.form(Wash,[[990,157,122,-6],[1013,151,120,-5],[1052,145,112,-3]],36,2,(p,a)=>{
    p[1]+=8*sin(2*a);p[2]+=2.3*sin((p[1]+9*sin(a))*.31);
  },false);
  cut.stroke(Ink,[[-116,1047,76],[-44,1019,118],[35,1014,119],[113,1012,75]],6,4,.36);
  cut.stroke(Gold,[[-26,1028,120],[1,1024,127],[29,1025,120]],4,2,.12);

  // One open panel around the back. The tails swing away from the forward
  // thigh, leaving a deep V of light from the throat down to the cummerbund.
  const cloth=(u:number,v:number,lift=0):P=>{
    const chest=bell((v-.882)/.112), skirt=pow(1-v,2), neck=ease(v,.9,1);
    const gap=.25+.46*skirt+.11*chest-.06*neck;
    const a=gap+(tau-2*gap)*u;
    const edge=cos(a), s=sin(a);
    const flute=(9*sin(9*a-5*v)+5*sin(15*a+7*v))*(.22+skirt);
    const w=156+48*chest+78*skirt-111*neck;
    const d=126+16*chest+54*skirt-84*neck;
    const x=(w+lift+flute)*s-6*skirt;
    const y=543+914*v+skirt*(54+130*edge+94*s+85*edge**4)+10*chest*cos(a*2);
    const z=(d+lift+flute)*edge-73*skirt-8+chest*10-12*neck;
    return [x,y,z];
  };
  cut.patch(Wash,56,26,cloth);
  cut.line(Ice,samples(78,t=>cloth(t,0,1)),2.4);
  cut.line(Pencil,samples(78,t=>cloth(t,.015,2)),1.2);
  for (const s of [-1,1]){
    const edge=s<0?1:0;
    const panel=(u:number,v:number):P=>cloth(edge+s*(.044+.028*sin(pi*v))*u,v,5+6*sin(pi*u));
    cut.patch(Sumi,7,26,panel);
    cut.line(Ink,samples(31,v=>panel(0,v)),3.3);
    cut.line(Gold,samples(31,v=>panel(.105,v)),1.6);
    cut.line(Ice,samples(31,v=>panel(.97,v)),1.3);
    for(const f of [.12,.17,.35,.42]){
      cut.line(f===.17?Ice:Ink,samples(24,v=>cloth(edge+s*(f+.023*sin(4*v)),v*.92,3)),f===.17?1.7:2.8,.69);
    }
    for(let i=0;i<19;i++){
      const a=.056+i*.009;
      cut.line(i%4?Pencil:Ink,samples(5,t=>cloth(edge+s*(a+.026*t),.07+t*(.12+.06*sin(i*.32)),4)),1.06,.51);
    }
    // Sculpted rolled collar facing the shirt, joined to the dark stole.
    const collar=(u:number,v:number):P=>{
      const spread=sin(pi*v);
      return [s*(18+42*v+u*(22+45*spread)),1268+188*v-73*u*(1-v),
        143-66*v*v+17*spread+9*sin(pi*u)-u*(8+19*v)];
    };
    cut.patch(Rice,8,12,collar);
    cut.line(Ink,samples(16,t=>collar(0,t)),2.1);
    cut.line(Ice,samples(16,t=>collar(1,t)),1.6);
    cut.line(Ink,samples(9,t=>collar(t,1)),1.5);
    cut.line(Ink,samples(9,t=>collar(t,0)),1.5);
    cut.stroke(Ink,[[s*55,1442,89],[s*32,1403,126],[0,1385,133]],11,6,.11);
    cut.stroke(Wash,[[s*39,1310,137],[s*29,1182,122],[s*36,1097,113]],1.8,1.4);
  }
  cut.stroke(Sumi,[[0,1386,138],[-7,1306,153],[1,1176,129],[11,1107,113]],21,9,.26,[0,0,1],12,8);
  cut.oval(Ink,[0,1380,140],25,21,17);
  cut.line(Gold,[[-10,1382,156],[0,1392,158],[10,1382,156],[0,1370,157],[-10,1382,156]],2.9);
  cut.stroke(Gold,[[-20,1255,149],[0,1262,151],[13,1268,146]],3,2,.12);
  studio.add(parent,cut);
}

// A leg is carried from ankle to hip. The pressed crease sweeps off centre
// across the lifted knee while the slipper keeps its own line of travel.
function leg(parent:Group,s:number,studio:Studio) {
  const trouser=pivot(parent), shoe=pivot(parent);
  const a=new Drawing(), b=new Drawing();
  a.form(Sumi,[[0,48,46],[13,58,63],[44,62,71],[68,66,64],[135,63,73],[294,77,84,11],
    [407,82,91,16],[444,79,85,17],[535,90,99,10],[706,103,112],[835,87,103],[872,52,69]],32,2,
  (p,r,v)=>{
    const flute=(5*sin(8*r+v*.8)+3*sin(13*r+v*3))*sin(pi*v);
    p[0]+=flute*sin(r); p[2]+=flute*cos(r);
    p[1]+=sin(r*2+v*3)*12*bell((p[1]-49)/44);
  });
  a.stroke(Ice,[[s*5,3,50],[s*12,114,78],[s*23,414,110],[s*12,526,107],[s*31,742,113],[s*20,859,81]],1.9,1.4,.25);
  a.stroke(Wash,[[s*58,24,26],[s*66,175,16],[s*82,410,34],[s*108,737,6]],4.9,3.1);
  a.stroke(Ink,[[s*47,51,54],[s*51,215,63],[s*58,402,88],[s*56,577,90],[s*70,775,85]],4.2,3);
  for(let j=0;j<10;j++){
    const y=345+8*j;
    a.line(Pencil,[[s*56,y,86],[s*42,y+14,98],[s*26,y+28,109]],1.1,.4);
  }
  a.line(Ice,samples(30,t=>[52*sin(tau*t),4,56*cos(tau*t)]),1.5);
  b.form(Ink,[[3,51,119,58],[10,57,124,59],[22,55,121,59],[25,50,120,59]],32,1,undefined,false);
  b.form(Sumi,[[21,53,119,59],[37,54,118,59],[54,52,107,48],[71,48,78,23],[91,43,53,1],[146,41,46]],32,2);
  b.line(Gold,samples(33,t=>[56*sin(tau*t),20,60+124*cos(tau*t)]),1.7);
  b.stroke(Ice,[[-47,49,81],[-26,65,72],[0,66,76],[26,65,72],[47,49,81]],2,1.8,.14);
  b.stroke(Ink,[[-48,44,92],[-24,59,95],[0,62,96],[27,59,95],[48,44,92]],5,3,.14);
  studio.add(shoe,b);
  studio.add(trouser,a);
  const axis=new Vector3(0,1,0), hip=new Vector3();
  return (step:number, lift:number, entrance:number) => {
    shoe.position.set(s===1?61:-123, lift, (s===1?95:-101)+step+entrance);
    shoe.rotation.y=s===1?.064:-.43;
    shoe.rotation.x=-.002*lift;
    trouser.position.copy(shoe.position);
    trouser.position.y+=114;
    hip.set(78*s,953,-4).sub(trouser.position);
    trouser.scale.y=hip.length()/867;
    trouser.quaternion.setFromUnitVectors(axis,hip.normalize());
  };
}

function arm(body:Group,s:number,studio:Studio) {
  const upper=pivot(body,s*187,1373,0), fore=pivot(body), palm=pivot(body);
  const sleeve=new Drawing(), cuff=new Drawing(), hand=new Drawing();
  const fold=(p:P,a:number,v:number)=>{
    const r=sin(pi*v)*(5*sin(8*a+v*2)+4*cos(5*a-v*6)+3*sin(11*a+v*4));
    p[0]+=sin(a)*r; p[2]+=cos(a)*r;
    p[1]+=12*sin(pi*v)*sin(a*2+v*7);
  };
  sleeve.form(Wash,[[-366,14,17],[-352,63,61],[-317,85,85],[-272,89,89],[-228,81,85],
    [-126,77,84],[-53,85,94],[5,78,87],[39,48,57],[54,7,9]],32,2,fold);
  for (let i=0;i<5;i++) {
    const a=s*(i*.76+.13);
    sleeve.stroke(i%2?Ink:Ice,samples(10,t=>{
      const r=83+10*cos(2*pi*t);
      return [sin(a+t*.13)*r,-331+334*t,cos(a+t*.13)*r];
    }),i%2?4:1.56,2.1,.47);
  }
  for(let i=0;i<12;i++) {
    sleeve.line(i%4?Pencil:Ink,samples(6,t=>{
      const a=s*(.24+i*.096+.42*t);
      return [88*sin(a),-268+14*i+58*t,91*cos(a)];
    }),1.36,.59);
  }
  cuff.form(Wash,[[-243,41,45],[-210,56,59],[-184,78,81],[-151,85,89],[-126,79,83],
    [-84,92,93],[-26,91,91],[16,75,78],[42,35,39],[49,1,1]],32,2,fold);
  cuff.form(Sumi,[[-240,48,51],[-235,54,56],[-201,65,68],[-195,64,67]],28,1,undefined,false);
  cuff.form(Rice,[[-265,39,39],[-260,43,45],[-233,47,49]],24,1,undefined,false);
  for (const [y,r,paint] of [[-258,45,Ink],[-231,57,Gold],[-202,68,Ice],[-196,69,Ink]]){
    cuff.line(paint,samples(33,t=>[sin(t*tau)*r,y,cos(t*tau)*(r+1)]),2);
  }
  for (let i=0;i<7;i++){
    const r=tau*i/7;
    cuff.stroke(i%2?Sumi:Ice,samples(8,t=>{
      const a=r+.43*sin(t*2), radius=68+22*sin(2.3*t);
      return [radius*sin(a),-203+203*t,radius*cos(a)];
    }),i%2?4.5:1.5,2.3,.59);
  }
  // Metacarpals fan across the palm. The little finger bends first.
  hand.stroke(Porcelain,[[0,0,-21],[0,0,15],[0,-4,58],[0,-2,88],[0,0,98]],
    40,21,.3,[0,1,0],14,12,.74);
  for (let i=0;i<4;i++){
    const x=s*(27-18*i), h=164-6*(i-1)**2, rise=4+4*i;
    const digit:P[]=[[x*.83,0,69],[x,-2,94],[x*1.24,2,h-30],[x*1.36,rise,h-10],[x*1.38,rise+6,h]];
    hand.stroke(Porcelain,digit,9.2-.51*i,9,.24,[0,1,0],11,8);
    hand.stroke(Ink,digit.map(([a,b,c])=>[a-7*s,b+2,c]),1.15,1,.44);
    hand.line(Wash,[[x*1.18-5,10,h-32],[x*1.18,11,h-34],[x*1.18+5,10,h-32]],.9,.29);
  }
  hand.stroke(Porcelain,[[s*13,1,11],[s*31,4,39],[s*48,15,55],[s*56,27,74],[s*58,33,91]],14,12,.41,[0,1,0],13,8);
  hand.stroke(Ink,[[s*18,20,36],[s*11,18,55],[s*26,16,78]],1.1,1.1);
  hand.stroke(Wash,[[-25,14,71],[0,16,68],[19,16,62]],1.5,1.2);
  studio.add(upper,sleeve);
  studio.add(fore,cuff);
  studio.add(palm,hand);
  const inv=new Quaternion(), down=new Vector3(0,-1,0), delta=new Vector3(), bend=new Vector3(), tmp=new Vector3();
  function point(part:Group, end:Vector3, length:number){
    tmp.subVectors(end,part.position);
    part.scale.y=tmp.length()/length;
    part.quaternion.setFromUnitVectors(down,tmp.normalize());
  }
  function solve(raised:number) {
    delta.subVectors(palm.position,upper.position);
    const len=max(1,delta.length()), a=min(len*.75,len*.5+13000/len);
    delta.normalize();
    bend.set(s*(.61-.3*raised),-1,-.49+.86*raised);
    bend.addScaledVector(delta,-bend.dot(delta)).normalize();
    fore.position.copy(upper.position).addScaledVector(delta,a).addScaledVector(bend,sqrt(max(0,307**2-a*a)));
    if (s<0) {
      // Let the sleeve fold back on itself when the brim follows a side glance.
      const waist=body.parent!, figure=waist.parent!;
      tmp.copy(fore.position).add(body.position).applyQuaternion(waist.quaternion)
        .add(waist.position).applyQuaternion(figure.quaternion).add(figure.position);
      const r=Math.hypot(tmp.x,tmp.z);
      if(r>462) {
        tmp.x*=462/r;
        tmp.z*=462/r;
        fore.position.copy(tmp).sub(figure.position).applyQuaternion(inv.copy(figure.quaternion).invert())
          .sub(waist.position).applyQuaternion(inv.copy(waist.quaternion).invert()).sub(body.position);
      }
    }
    point(upper,fore.position,307);
    point(fore,palm.position,265);
  }
  return {palm,solve};
}

function bentwood(desk:Group,studio:Studio) {
  const seat=pivot(desk,252,0,94), pen=new Drawing();
  // An ash frame with a continuous bent crest. Each rail carries two fine
  // arrises, visible as the original drawing ahead of the advancing finish.
  function rail(path:P[], width:number, depth:number, ref:P, steps:number, taper=.085) {
    pen.stroke(Wood,path,width,depth,taper,ref,steps,12,.64);
    const curve=new CatmullRomCurve3(path.map(q=>new Vector3(...q)));
    const up=new Vector3(...ref), a=new Vector3(), b=new Vector3(), p=new Vector3();
    for(const s of [-1,1]){
      pen.line(Plan,samples(steps,t=>{
        curve.getPoint(t,p); curve.getTangent(t,a);
        b.crossVectors(up,a).normalize();
        const r=.12+.88*pow(max(.0001,sin(pi*t)),taper);
        return [p.x+b.x*s*width*r,p.y+b.y*s*width*r,p.z+b.z*s*width*r];
      }),2.2);
    }
    pen.line(Filament,samples(steps,t=>curve.getPoint(t,p).toArray()),.77);
  }
  for (const s of [-1,1]){
    for (const j of [-1,1]){
      rail([[184*s,4,164*j],[158*s,247,134*j],[148*s,424,124*j]],17,18,[0,0,1],14,.104);
      pen.line(Plan,[[s*198,5,j*164],[s*171,5,j*164]],1.33);
    }
    rail([[s*150,392,-115],[s*164,508,-102],[s*182,632,-80],[s*179,753,-74]],15,19,[0,0,1],15);
    rail([[s*35,419,-148],[s*39,543,-158],[s*64,672,-173],[s*136,801,-145]],22,13,[0,0,1],19);
    rail([[s*150,389,-119],[s*159,382,9],[s*150,389,129]],17,12,[1,0,0],9);
  }
  const crest=(u:number,v:number):P=>{
    const a=3.59*(v-.5), r=1-.38*abs(v*2-1)**5;
    const radius=201+16*soft(sin(tau*u),.54)*r;
    return [radius*sin(a),691+125*cos(a)+32*soft(cos(tau*u),.59)*r,9-radius*cos(a)];
  };
  pen.patch(Wood,16,44,crest,true);
  for(const u of [0,.5]) pen.line(Plan,samples(48,v=>crest(u,v)),2.42);
  for(const v of [0,1]) {
    const [x,y,z]=crest(.25,v);
    const [q,h,w]=crest(.75,v);
    pen.patch(Wood,16,1,(u,t)=>t?crest(u,v):[(x+q)/2,(y+h)/2,(z+w)/2],true);
    pen.line(Plan,samples(16,u=>crest(u,v)),1.83);
  }
  rail([[-163,391,123],[0,382,139],[163,391,123]],16,15,[0,0,1],11);
  rail([[-157,389,-125],[0,386,-149],[157,389,-125]],13,14,[0,0,1],11);
  const pad=(u:number,h:number,w:number,d:number):P=>{
    const a=tau*u;
    return [w*soft(sin(a),.61),h-7*cos(2*a),d*soft(cos(a),.61)+10];
  };
  for(const [kind,rows] of [
    [Wood,[[394,154,147],[400,189,171],[423,194,177],[432,174,163]]],
    [Cushion,[[423,166,154],[431,194,177],[451,193,176],[469,164,149],[474,112,105],[469,1,1]]],
  ] as const){
    pen.patch(kind,52,rows.length-1,(u,v)=>{
      const [h,w,d]=rows[Math.round(v*(rows.length-1))];
      return pad(u,h,w,d);
    },true);
    for (const [h,w,d] of [rows[1],rows[2]]) pen.line(Plan,samples(72,t=>pad(t,h,w,d)),1.91);
  }
  for(let i=-3;i<=3;i++) {
    const x=47*i;
    pen.line(Filament,[[x,443,-157],[x,471,-119],[x,476,0],[x,471,140],[x,443,172]],.94);
  }
  studio.add(seat,pen,'chair');
  return seat;
}

function gate(desk:Group,studio:Studio) {
  const frame=pivot(desk,-125,0,-225), pen=new Drawing();
  const line=(x:number,y:number,u:number,v:number,r=2.14,z=0)=>{
    pen.line(r<1.5?Pencil:Gold,[[x,y,z],[u,v,z]],r);
  };
  line(-336,14,-336,1342); line(-336,1402,-336,1809);
  line(-336,1808,-107,1808); line(31,1808,348,1808);
  line(348,1809,348,1497);
  line(-336,14,-73,14);
  line(-323,1,-323,1829,1,9); line(-361,1795,376,1795,1,9);
  line(334,1832,334,1228,1,9); line(-357,24,174,24,1.2,9);
  for (let i=0;i<22;i++) {
    const y=60+79*i;
    line(-347,y,-334+(i%4===0?19:0),y,1.12,11);
  }
  for(const s of [-1,1]){
    const x=s<0?-336:348;
    pen.line(Gold,[[x,1795,4],[x+13,1808,4],[x,1821,4],[x-13,1808,4],[x,1795,4]],1.68);
  }
  studio.add(frame,pen,'frame');
  // Light fans out from the uninked edge at different depths.
  const rays=new Drawing();
  for(let j=0;j<4;j++){
    rays.patch(j,24,2,(u,v)=>[-334+(455+38*j)*u,24+1770*v,26+j*48+u*99]);
  }
  const beam=new ShaderMaterial({
    uniforms:studio.uniforms, transparent:true, depthWrite:false, side:DoubleSide, blending:AdditiveBlending,
    vertexShader:`
      attribute float pigment;
      varying float layer;
      varying vec2 st;
      uniform float clock;
      void main(){
        layer=pigment; st=uv;
        vec3 q=position;
        q.x+=uv.x*22.*sin(clock*.72+2.*layer+uv.y*3.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);
      }`,
    fragmentShader:`
      varying float layer;
      varying vec2 st;
      uniform float clock, reveal, gone;
      void main(){
        float x=st.x,y=st.y;
        float a=x*(1.48-y*.98)+.4*layer+.031*sin(clock+layer*.73);
        float shaft=pow(.5+.5*sin(a*32.+layer*1.2),9.);
        float thread=pow(.5+.5*sin(a*89.+33.*layer),54.);
        float flow=fract(.15*clock+3.4*layer+.23*x-y);
        float edge=exp(-x*49.)*(1.-smoothstep(.0,.5,layer));
        float wide=sin(3.14159*x)*(.46+.54*pow(y,2.));
        float energy=(.032+shaft*.108+thread*(.058+.45*exp(-19.*flow)))*wide;
        gl_FragColor=vec4(mix(vec3(.21,.70,1.),vec3(1.,.68,.18),edge),
          (energy+.35*edge)*smoothstep(.0,.5,reveal)*(1.-.82*gone));
      }`,
  });
  beam.forceSinglePass=true;
  const projection=new Mesh(rays.build().surface,beam);
  projection.renderOrder=4;
  frame.add(projection);
  return frame;
}

// Small, depth-tested pools of spill on the actual projected seams. Sampling
// in local cells keeps the line weight independent of tessellation density.
function spill(desk:Group,studio:Studio) {
  const m=new ShaderMaterial({
    uniforms:studio.uniforms, transparent:true, depthWrite:false, blending:AdditiveBlending,
    vertexShader:`
      attribute float pigment;
      uniform mat4 toDesk;
      uniform vec2 pixels;
      uniform float clock, reveal, gone, fill;
      varying float energy;
      varying float warm;
      void main(){
        vec4 q=modelViewMatrix*vec4(position,1.);
        vec3 loc=(toDesk*modelMatrix*vec4(position,1.)).xyz*1000.;
        float weight=.65+.35*sin(clock*1.84+.012*loc.y+.01*loc.x);
        warm=1.-step(5.5,pigment);
        float diameter=108.*pixels.y*projectionMatrix[1][1]*length(modelViewMatrix[0].xyz)/(-2.*q.z);
        gl_PointSize=min(163.,diameter);
        float edge=reveal*1390.-730.-loc.x+.13*loc.y-.28*loc.z+262.*sin(3.14159*reveal);
        energy=weight*step(0.,edge)*(1.-gone);
        if (pigment>11.5) energy=weight*(.87-.7*fill)*smoothstep(.43,.86,reveal);
        if (loc.z< -192. && warm>.5) energy=weight*smoothstep(0.,.24,reveal);
        q.z+=.005;
        gl_Position=projectionMatrix*q;
      }`,
    fragmentShader:`
      varying float energy, warm;
      uniform float wait, yes;
      void main(){
        vec2 q=gl_PointCoord-.5;
        float r=dot(q,q);
        vec3 c=mix(vec3(.135,.672,1.),vec3(1.,.57,.135),max(warm,wait));
        gl_FragColor=vec4(mix(c,vec3(.28,1.,.69),yes),energy*(.068*exp(-r*29.)+.32*exp(-r*300.)));
      }`,
  });
  const pieces:Mesh[]=[];
  desk.traverse(obj=>{ if(obj instanceof Mesh && obj.renderOrder<=2) pieces.push(obj); });
  for(const mesh of pieces){
    const vertices:number[]=[], tint:number[]=[], used=new Set<number>();
    const {position,pigment}=mesh.geometry.attributes;
    for(let i=0;i<position.count;i+=4){
      const k=pigment.array[i];
      if(k!==Ice && k!==Gold && k!==Plan) continue;
      const x=position.array[3*i], y=position.array[3*i+1], z=position.array[3*i+2];
      const cell=Math.round(x/14)+256*Math.round(y/14)+65536*Math.round(z/14);
      if(used.has(cell)) continue;
      used.add(cell);
      vertices.push(x,y,z); tint.push(k);
    }
    if(!vertices.length) continue;
    const g=new BufferGeometry();
    g.setAttribute('position',new Float32BufferAttribute(vertices,3));
    g.setAttribute('pigment',new Float32BufferAttribute(tint,1));
    const points=new Points(g,m);
    points.renderOrder=5;
    points.onBeforeRender=renderer=>{renderer.getDrawingBufferSize(studio.uniforms.pixels.value);};
    mesh.add(points);
  }
}

export function create(): Candidate {
  const root=new Group(), tools=studio(root), desk=pivot(root);
  desk.scale.setScalar(.001);
  const portal=gate(desk,tools), chair=bentwood(desk,tools);
  const figure=pivot(desk), waist=pivot(figure,0,987), body=pivot(waist,0,-987);
  costume(body,tools);
  const head=pivot(body,0,1461,11), hat=portrait(head,tools);
  const left=arm(body,-1,tools), right=arm(body,1,tools);
  const back=leg(figure,-1,tools), front=leg(figure,1,tools);
  const nib=pivot(body), mark=new Drawing();
  mark.patch(Prism,4,3,(u,v)=>{
    const r=[0,21,31,0][Math.round(v*3)];
    return [r*sin(tau*u),v*98-42,r*cos(tau*u)*.42];
  },true);
  mark.line(Ice,[[0,-48,0],[-39,20,0],[0,65,0],[39,20,0],[0,-48,0]],1.8);
  mark.line(Ink,[[0,-42,0],[0,17,15]],2.1);
  mark.oval(Ink,[0,17,14],4,4,4);
  tools.add(nib,mark);
  spill(desk,tools);
  const u=tools.uniforms, point=new Vector3();
  const tip=new Quaternion().setFromEuler(new Euler(-1.135,2.326,.201,'YXZ'));
  const touch=new Quaternion();
  let gait=0;
  return { root,update(f) {
    const w=f.weight, hear=w.listening, think=w.thinking, wait=w['needs-you'], yes=w.approved, away=w.unbound;
    const t=f.reduced?0:f.time, key=f.reduced?0:f.beat, talk=w.speaking;
    const syllable=f.reduced?.42*talk:f.voice, a=ease(f.presence,0,1);
    const breathe=sin(t*1.63+.3), drift=sin(.93*t), bow=.13+.026*breathe+.092*hear+.075*think+.154*yes+.052*key;
    const move=f.reduced?0:min(1,Math.hypot(f.travel.x,f.travel.z)*1.74);
    gait+=move*f.dt*6.8;
    const foot=sin(gait)*move;
    root.visible=a>.001;
    figure.visible=away<.999;
    u.clock.value=t;
    u.reveal.value=a;
    u.dusk.value=f.night;
    u.wait.value=wait;
    u.yes.value=yes;
    u.speech.value=syllable;
    u.gone.value=away;
    u.blink.value=max(bell(18*(t%4.93-3.81)),.86*yes*key);
    const look=f.reduced?0:f.look.yaw;
    u.glance.value=.081*look;
    const draw=.5+.5*sin(.77*t+.97);
    u.fill.value=limit((.32+.68*draw)*w.idle+.44*hear+(.82+.15*syllable)*talk+.58*wait+yes)*ease(a,.52,.98);
    portal.position.z=-221+11*drift;
    portal.rotation.y=-.049+.024*breathe;
    chair.rotation.y=-.33+.17*yes-.24*think+.09*wait+.045*drift;
    chair.position.set(282+6*drift,0,111+30*yes+23*talk-43*think-49*away-62*(1-a));
    figure.position.set(-106+6*drift,3*foot*foot,-31-64*(1-a)-27*away);
    figure.rotation.y=.106+.037*drift+.051*foot+.024*think;
    waist.position.y=983+3*breathe-9*yes;
    waist.rotation.set(bow,.069+.066*think+.02*breathe,-.067-.019*breathe-.062*think+.025*hear-.028*foot,'YXZ');
    const pitch=f.reduced?0:f.look.pitch;
    head.rotation.set(-.14-.039*hear+.18*think+.095*yes-.05*syllable+.39*pitch+.025*drift,
      -.027+.059*drift+.57*look+.28*think-.11*hear,.086+.07*hear-.055*think,'YXZ');
    hat.rotation.set(-.042-.126*hear+.07*yes,0,.033+.022*drift);
    front(67*foot, max(0,cos(gait))*move*39+sin(pi*a)*67,-145*(1-a));
    back(-67*foot,max(0,-cos(gait))*move*39,17*(1-a));

    // Near hand to the heart, then two fingertips to the brim. Both targets
    // follow the head through the bow before solving the elbow triangle.
    const l=left.palm, r=right.palm;
    point.set(-166,-157,126).applyQuaternion(hat.quaternion).add(hat.position)
      .applyQuaternion(head.quaternion).add(head.position);
    l.position.set(-112,1186+5*breathe+33*yes,171+8*drift);
    l.position.lerp(point,hear);
    l.position.lerp(point.set(-91,1377,136),think);
    l.rotation.set(-.58-.41*think,1.36+.83*think,-1.41+.37*think,'YXZ');
    touch.copy(head.quaternion).multiply(hat.quaternion).multiply(tip);
    l.quaternion.slerp(touch,hear);
    left.solve(hear+think);
    const phrase=sin(t*2.35)*talk;
    r.position.set(304+18*drift+33*phrase-24*wait-64*think,
      1010+19*breathe+84*talk+72*syllable+105*wait-88*yes+75*think+21*key,
      137+21*drift+61*wait+41*talk+36*think);
    r.rotation.set(.054+.11*drift-.23*talk-.24*syllable+.26*yes,.92+.12*drift-.155*wait+.22*phrase,.15+.21*talk-.19*yes,'YXZ');
    right.solve(0);
    nib.position.set(0,110+8*breathe,78).applyQuaternion(r.quaternion).add(r.position);
    nib.rotation.set(-bow,.43*sin(t*1.48)-.18,.1*drift);
    nib.visible=wait>.015;
    nib.scale.setScalar(wait*(1.16+.19*key));
  }};
}
