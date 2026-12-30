import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, DoubleSide,
  Group, MathUtils, Matrix4, Mesh, ShaderMaterial, Vector3,
} from 'three';
import type { Candidate } from '../kit';
import { Engraving, Gold, Hair, Light, Shade, type Point } from './etch';
import { bell, cos, limit, pi, sin } from './form';
import { exposure } from './radiance';
import { sculpt } from './sculpt';

const { smoothstep, lerp } = MathUtils;
const tau = 2 * pi;
const signed = (n: number, power: number) => Math.sign(n) * Math.abs(n) ** power;

// One indexed drawing per moving part. The surface coordinates follow the perimeter
// of a shelf, the fall of a lapel, the length of a book spine or a lock of hair.
type Surface = (u: number, v: number) => Point;
class Drawing {
  private xyz: Float32Array;
  private uv: Float32Array;
  private pattern: Float32Array;
  private faces: Uint16Array;
  private count = 0;
  private indices = 0;
  course = 0;
  travel = 0;

  constructor(capacity=256) {
    this.xyz=new Float32Array(capacity*3);
    this.uv=new Float32Array(capacity*2);
    this.pattern=new Float32Array(capacity*3);
    this.faces=new Uint16Array(capacity*6);
  }

  private reserve(size:number) {
    const needed=this.count+size;
    if(needed<=this.xyz.length/3)return;
    const cap=Math.max(needed,2*this.xyz.length/3);
    const xyz=new Float32Array(3*cap),uv=new Float32Array(2*cap);
    const pattern=new Float32Array(3*cap),faces=new Uint16Array(6*cap);
    xyz.set(this.xyz); uv.set(this.uv); pattern.set(this.pattern); faces.set(this.faces);
    this.xyz=xyz; this.uv=uv; this.pattern=pattern; this.faces=faces;
  }

  private vertex(kind:number,x:number,y:number,z:number,u:number,v:number) {
    const i=this.count++, k=i*3;
    this.xyz[k]=x; this.xyz[k+1]=y; this.xyz[k+2]=z;
    this.uv[i*2]=u; this.uv[i*2+1]=v;
    this.pattern[k]=kind; this.pattern[k+1]=this.course; this.pattern[k+2]=this.travel;
  }

  private quad(a:number,b:number,c:number,d:number) {
    const i=this.indices;
    this.faces[i]=a; this.faces[i+1]=b; this.faces[i+2]=c;
    this.faces[i+3]=a; this.faces[i+4]=c; this.faces[i+5]=d;
    this.indices+=6;
  }

  grid(kind: number, cols: number, rows: number, point: Surface, closed = false) {
    const base = this.count;
    const count = closed ? cols : cols + 1;
    this.reserve(count*(rows+1));
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < count; i++) {
        const u = i / cols, v = j / rows;
        const p = point(u,v);
        this.vertex(kind,p[0],p[1],p[2],u,v);
        if (i === cols || j === rows) continue;
        const a = base + j * count + i, b = base + j * count + (i+1)%count;
        this.quad(a,b,b+count,a+count);
      }
    }
  }

  bar(kind: number, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
    const start = this.count;
    this.reserve(8);
    const c = cos(yaw), s = sin(yaw);
    for(let j=0;j<8;j++){
      const u=((j+1)&2)*.5, v=j>>2;
      const dx=(u-.5)*w, dz=(j&2?-.5:.5)*d;
      this.vertex(kind,x+dx*c+dz*s,y+(v-.5)*h,z+dz*c-dx*s,u,v);
    }
    for (let i = 0; i < 4; i++) {
      const a = start+i, b = start+(i+1)%4;
      this.quad(a,b,b+4,a+4);
    }
    this.quad(start,start+3,start+2,start+1);
    this.quad(start+4,start+5,start+6,start+7);
  }

  rail(kind: number, radius: number, points: Point[], steps = points.length * 2) {
    const path = new CatmullRomCurve3(points.map(p => new Vector3(...p))).getPoints(steps);
    const tangent = new Vector3(), across = new Vector3(), out = new Vector3(0,0,1);
    this.grid(kind,6,steps,(u,v) => {
      const i = Math.round(steps*v), p = path[i];
      if (u === 0) {
        tangent.subVectors(path[Math.min(i+1,steps)],path[Math.max(0,i-1)]).normalize();
        across.crossVectors(tangent,out);
        if (across.lengthSq() < .00001) across.set(1,0,0);
        across.normalize();
        out.crossVectors(across,tangent).normalize();
      }
      const a = radius*cos(tau*u), b = radius*sin(tau*u);
      return [p.x+a*across.x+b*out.x,p.y+a*across.y+b*out.y,p.z+a*across.z+b*out.z];
    },true);
  }

  build() {
    const geo = new BufferGeometry();
    geo.setAttribute('position',new BufferAttribute(this.xyz.subarray(0,this.count*3),3));
    geo.setAttribute('uv',new BufferAttribute(this.uv.subarray(0,this.count*2),2));
    geo.setAttribute('pattern',new BufferAttribute(this.pattern.subarray(0,this.count*3),3));
    geo.setIndex(new BufferAttribute(this.faces.subarray(0,this.indices),1));
    geo.computeVertexNormals();
    return geo;
  }

  mount(parent: Group, mat: ShaderMaterial, order = 1) {
    const mesh = new Mesh(this.build(),mat);
    mesh.renderOrder = order;
    parent.add(mesh);
    return mesh;
  }
}

const Edge = 0, Glass = 1, Deck = 2, Brass = 3, Flame = 4, Ice = 5, Fold = 6,
  Hand = 7, Case = 8, Books = 9, Shaft = 10, Bloom = 11, Leaf = 12, Index = 13;

function lights() {
  const uniforms = {
    toRig: {value:new Matrix4()}, time: {value:0}, top: {value:2}, night: {value:0},
    speak: {value:0}, mint: {value:0}, amber: {value:0}, search: {value:0},
    wake: {value:1}, drift: {value:0},
  };
  const common = /* glsl */`
    uniform float time,top,night,speak,mint,amber,search,wake,drift;
    varying vec3 code, nView, eye, local, p;
    varying vec2 st;
  `;
  const vertex = /* glsl */`
    ${common}
    uniform mat4 toRig;
    attribute vec3 pattern;
    void main() {
      code=pattern;
      st=uv;
      local=position;
      vec3 q=position;
      float row=code.y;
      // Each course slides in its own runners. All its faces, pins and keys
      // move together, including during the upward pass of the projector.
      float h=(toRig*modelMatrix*vec4(q,1.)).y;
      float entering=1.-smoothstep(0.,.29,top-h);
      float leaf=pow(.5+.5*cos(.93*time-.53*row),9.);
      float passage=pow(.5+.5*sin(2.3*time+.41*row),7.);
      if(code.z>0. && code.x<9.5){
        q.x+=code.z*(.007*sin(1.13*time+.34*row)+.069*entering*sin(row*2.)-.022*drift);
        q.z+=code.z*(.016*leaf+.061*search*passage+.066*entering*cos(2.4*row));
        q.y+=code.z*.003*sin(row*.57-time*1.34);
      }
      if(code.x>12.5){
        q.y+=.012*sin(15.*position.y-time*1.4);
        q.z+=.012*cos(19.*position.y-time*1.3);
      }
      vec4 v=modelViewMatrix*vec4(q,1.);
      p=(toRig*modelMatrix*vec4(q,1.)).xyz;
      nView=normalMatrix*normal;
      if(code.x==11. || code.x>12.5){
        v.xy+=(uv-.5)*code.y*length(modelViewMatrix[0].xyz);
      }
      eye=-v.xyz;
      gl_Position=projectionMatrix*v;
    }
  `;
  const paint = /* glsl */`
    ${common}
    const vec3 cream=vec3(1.,.82,.46);
    const vec3 blue=vec3(.14,.82,1.);
    float line(float x,float width){
      float d=abs(fract(x+.5)-.5);
      float fw=max(.001,fwidth(x));
      float w=sqrt(width*width+.21*fw*fw);
      return mix(width/w*exp(-d*d/(w*w)),1.77*width,smoothstep(.25,.8,fw));
    }
    float square(float x){return x*x;}
    float hash(float x){return fract(52.982*fract(x*.06711));}
    vec3 warm(){return mix(mix(vec3(1.,.49,.115),vec3(1.,.245,.028),amber),vec3(.09,1.,.54),mint);}
  `;
  const material = new ShaderMaterial({
    uniforms, vertexShader: vertex, transparent:true, side:DoubleSide, depthWrite:true,
    fragmentShader: /* glsl */`
      ${paint}
      void main(){
        float k=code.x, row=code.y, s=st.x, v=st.y;
        if(p.y>top && wake>.001)discard;
        vec3 n=normalize(nView), view=normalize(eye);
        if(dot(n,view)<0.) n=-n;
        float facing=clamp(dot(n,view),0.,1.);
        float rim=pow(1.-facing,2.4);
        float key=max(0.,dot(n,normalize(vec3(-.71,.66,.32))));
        float pane=pow(max(0.,dot(n,normalize(vec3(-.67,.19,.73)))),20.);
        float east=pow(max(0.,dot(n,normalize(vec3(.83,.14,.52)))),15.);
        float vertical=.5+.5*sin(29.*p.x+13.*p.z-.59*time);
        float wave=exp(-square((fract(time*.098-.43*p.y)-.47)*12.));
        float shine=pow(.5+.5*cos(.53*row-.93*time),8.)+.67*wave;
        float glint=pow(.5+.5*cos(19.*s-.63*row+1.66*time),18.);
        vec3 hot=warm();
        vec3 cool=mix(mix(blue,vec3(.96,.42,.08),.56*amber),vec3(.05,1.,.76),mint);
        vec3 deep=vec3(.003,.018,.034);
        vec3 lamp=mix(hot,cream,.36);
        vec3 c;
        float a=1.;
        if(k<2.5){
          float brass=1.-step(.21,hash(row+.13));
          float corner=pow(.5-.5*cos(25.133*s),18.);
          vec3 colour=mix(cool,hot,max(corner,brass));
          float band=pow(vertical,6.);
          if(k<.5){
            c=colour*(.35+.36*key+1.04*rim+.76*pane+.51*east+.85*shine+glint+.52*corner);
            c+=cream*(.23*glint+.49*corner+.23*shine);
            a=.85+.15*rim;
          }else if(k<1.5){
            float path=s*67.+row*3.;
            float at=hash(floor(path)+row*23.);
            float h=step(.73,at)*smoothstep(.03,.14,v)*(1.-smoothstep(.31,.94,v));
            float window=(1.-smoothstep(.15,.43,abs(fract(path)-.5)))*h;
            float caustic=exp(-v*5.)+.43*exp((v-1.)*11.);
            c=deep+cool*(.016+.073*key+.135*pane+.095*east+.235*rim+.083*band+.083*wave);
            c+=colour*(.046+.23*shine+.11*rim)*caustic;
            c+=lamp*window*(.18+.62*glint+.16*shine)*step(.65,code.z);
            c+=hot*corner*(.025+.11*shine);
            c+=cool*line(s*120.,.057)*(.043+.068*band);
            a=.61+.31*rim+.07*caustic;
          }else{
            float bevel=line(v*3.7,.024);
            c=deep+cool*(.019+.093*rim+.077*pane+.24*shine+.155*bevel);
            c+=hot*(.04+glint*.29)*line(s*32.,.045);
            a=.53+.39*rim;
          }
          if(!gl_FrontFacing){ c*=.50; a*=.77; }
        }else if(k<3.5){
          c=hot*(.22+.52*key+.51*rim+pane*.94+.69*east+.53*glint)+cream*.12;
        }else if(k<4.5){
          c=hot*(1.6+.66*shine+.38*speak)+cream*(.31+.58*glint);
        }else if(k<5.5){
          c=cool*(1.04+.78*shine+.9*rim)+vec3(.15);
        }else if(k<6.5){
          float trim=exp(-s*43.)+exp((s-1.)*49.);
          float crease=pow(sin(s*3.14159),2.);
          float path=s*10.+.08*sin(v*8.);
          c=deep+cool*(.043+.093*key+.18*rim+.18*pane+.061*east+.19*shine);
          c+=hot*(.038+.13*crease+.36*rim+.081*line(path,.052));
          c+=lamp*(1.+.41*wave)*trim;
          a=.91;
        }else if(k<7.5){
          float section=line(local.y*74.+local.z*23.,.052);
          c=mix(vec3(.031,.013,.009),deep,rim)+hot*(.114+.31*key+.34*rim+.26*pane+.16*section);
          c+=cool*(.82*rim+.13*east+.19*wave);
          a=.92;
        }else if(k<8.5){
          c=deep+cool*(.021+.23*key+.19*pane+.21*rim+.066*vertical);
          c+=hot*(.07+.18*glint)*line(v*4.,.06);
          a=.78;
        }else if(k<9.5){
          float u=s*17.;
          float colour=hash(floor(u)*2.1+row*3.);
          float end=smoothstep(.05,.16,fract(u))*(1.-smoothstep(.78,.98,fract(u)));
          float book=end*step(v,.66+colour*.32);
          float gild=line(v*1.32-.17,.04);
          c=deep+mix(cool,hot,step(.36,colour))*(.13+.47*colour+.35*shine+gild)*book;
          a=.75+.23*book;
        }else{
          vec2 d=abs(st-.5);
          float border=smoothstep(.427,.46,max(d.x,d.y));
          float tab=line(v*6.,.075)*step(.13,s)*step(s,.79)*step(v,.61);
          c=hot*(.51+.24*wave)+lamp*(border+tab+.51*speak+.28);
        }
        c+=lamp*exp(-abs(p.y-top)*87.)*1.73*wake;
        gl_FragColor=vec4(c*(1.-.14*night),a);
        #include <colorspace_fragment>
      }
    `,
  });
  material.forceSinglePass=true;
  const air = new ShaderMaterial({
    uniforms, transparent:true, side:DoubleSide, depthWrite:false, blending:AdditiveBlending,
    vertexShader:vertex,
    fragmentShader: /* glsl */`
      ${paint}
      void main(){
        vec3 colour=mix(blue,warm(),code.z);
        float a;
        if(code.x>10.5){
          vec2 d=st-.5;
          float r=dot(d,d);
          a=.27*exp(-19.*r)+.54*exp(-147.*r);
          a+=.21*exp(-square(d.y*170.)-square(d.x*6.));
          if(code.x>12.5){
            float cursor=pow(.5+.5*cos(p.y*13.-time*2.7),11.);
            a=(a+.81*exp(-460.*r))*(.076+cursor*1.87);
          }
        }else{
          float u=st.x,v=st.y;
          float grain=pow(.5+.5*sin(213.*u+sin(time+code.y)),10.);
          float ray=pow(.5+.5*sin(32.*u-.76*time+code.y),4.);
          a=(.025+.09*ray+.095*grain)*pow(1.-v,.93)*(.84+.35*sin(time+code.y));
          a+=.065*line(u*9.,.056)*(1.-v);
        }
        a*=1.-smoothstep(top-.05,top+.038,p.y);
        gl_FragColor=vec4(colour,a*(1.-.12*night));
        #include <colorspace_fragment>
      }
    `,
  });
  air.forceSinglePass = true;
  return {uniforms, material, air};
}
type Projector = ReturnType<typeof lights>;

function flare(d: Drawing, centre: Point, width: number, gold: number, kind=Bloom) {
  d.course=width;
  d.travel=gold;
  d.grid(kind,1,1,()=>centre);
}

function shaft(d: Drawing, x: number, y: number, z: number, r: number, h: number, taper: number, gold: number) {
  d.course=x*134+y*21;
  d.travel=gold;
  d.grid(Shaft,24,1,(u,v)=>{
    const radius = r*lerp(1,taper,v);
    return [x+radius*sin(u*tau),y+h*v,z+.78*radius*cos(u*tau)];
  });
}

// Each plan is a cross section in metres, with an optional offset in depth
// and across the body. Adjacent floors use the same interpolated profile.
type Plan = [y: number, halfWidth: number, halfDepth: number, z?: number, x?: number];
function loft(profile: Plan[], power: number) {
  let last=NaN, width=0, depth=0, x=0, z=0;
  const update=(y:number)=>{
    let i=0;
    while (i<profile.length-2 && y>profile[i+1][0]) i++;
    const a=profile[Math.max(0,i-1)], b=profile[i], c=profile[i+1], d=profile[Math.min(profile.length-1,i+2)];
    const t=limit((y-b[0])/(c[0]-b[0]));
    const at=(k: number) => {
      const l=b[k]??0, r=c[k]??0;
      const dl=(r-(a[k]??0))*(c[0]-b[0])/(c[0]-a[0]);
      const dr=((d[k]??0)-l)*(c[0]-b[0])/(d[0]-b[0]);
      return l+t*(dl+t*(3*(r-l)-2*dl-dr+t*(2*(l-r)+dl+dr)));
    };
    last=y;
    width=at(1); depth=at(2); z=at(3); x=at(4);
  };
  return (y:number,angle:number,scale=1):Point=>{
    if(last!==y)update(y);
    return [x+width*scale*signed(sin(angle),power),y,z+depth*scale*signed(cos(angle),power)];
  };
}

function tiers(d: Drawing, profile: Plan[], count: number, offset: number, style: 'coat'|'leg'|'arm'|'boot'|'neck') {
  const coat=style==='coat', arm=style==='arm', boot=style==='boot', neck=style==='neck';
  const plan=loft(profile,coat?.74:arm?.89:boot?.72:.83);
  const start=profile[0][0], gap=(profile[profile.length-1][0]-start)/count;
  const segments=coat?48:arm?20:28;
  const glass=neck?.83:boot?.74:coat?.63:.68;
  for(let j=0;j<count;j++){
    const y=start+gap*j, e=boot?.0023:coat?.0036:.00265;
    d.course=offset+j;
    d.travel=coat?1:boot?.04:arm?.24:neck?.12:.35;
    // The fronts of the long coat fall away to either side of the knees.
    const opening=coat?1.28*(1-smoothstep(y,.52,.94)):0;
    const shape=(u:number,h:number,r:number):Point=>{
      const a=opening+(tau-2*opening)*u;
      const p=plan(y+h,a,r);
      if(coat){
        const fall=limit((.964-y)/.47);
        p[0]*=1+.033*fall*cos(a*9);
        p[1]+=fall*fall*(.063+.088*cos(a)+.052*sin(a))+.006*sin(2*a)*fall;
        p[2]-=fall**2*(.023+.019*cos(a*7));
      }
      return p;
    };
    d.grid(Deck,segments,1,(u,v)=>shape(u,0,lerp(1,coat&&y<.94?.83:.07,v)));
    d.grid(Edge,segments,1,(u,v)=>shape(u,e*v,1));
    d.grid(Glass,segments,1,(u,v)=>shape(u,e+v*(gap*glass-e),.978-.033*v));
    if (coat || j%4===1 && !neck && !boot) {
      for(const side of [-1,1]){
        const u=(j%2===1?.121:.178)+.01*cos(j*.63);
        const [x,h,z]=shape(side===1?u:1-u,e*.8,1.006);
        const length=coat?j%3===0?.032:.014:.01;
        const angle=side*(opening+(tau-2*opening)*u);
        d.bar(j%3===0?Flame:Brass,x,h,z,length,coat?.006:.004,.006,angle);
        if(coat && j%3===0){
          d.bar(Brass,x,h+.006,z,.005,.016,.005);
          const q=shape(side===1?.377:.623,.002,1.005);
          d.bar(Flame,...q,.017,.0045,.006,side*2.37);
        }
      }
    }
    if(coat && j%3===1 && y>.87 && y<1.4){
      const side=j%2===0?1:-1;
      const u=.048+.023*sin(1.76*j);
      const [x,h,z]=shape(side===1?u:1-u,gap*.32,1.08);
      d.bar(Brass,x,h,z,.046,.014,.007,side*.24);
      d.bar(Flame,x,h,z+.004,.028,.004,.004,side*.24);
    }
  }
  d.course=0;
  d.travel=0;
}

function frock(body:Group, lamp:Projector) {
  const d=new Drawing(10500);
  const profile:Plan[]=[
    [.501,.288,.206,-.112,-.03],[.71,.244,.186,-.066,-.014],[.89,.189,.139,-.016],
    [.97,.174,.129,-.007],[1.079,.147,.109,-.006],[1.17,.157,.115,.001],
    [1.305,.195,.13,.002],[1.394,.218,.115,-.009],[1.43,.204,.092,-.015],
    [1.462,.134,.079,-.018],[1.486,.065,.056,-.012],
  ];
  tiers(d,profile,26,13,'coat');
  tiers(d,[[1.445,.084,.069,-.009],[1.505,.056,.054,-.012],[1.57,.052,.054,-.006]],9,39,'neck');
  d.mount(body,lamp.material);
  const facing=new Drawing();
  const pins=new Drawing();
  // A bias-cut collar rolls into two glass lapels. Each long point meets
  // the fastening over the sternum at the same angle as the small key.
  for(const side of [-1,1]) {
    const lip:Point[]=[];
    const seam:Point[]=[];
    const contour=loft(profile,.74);
    facing.grid(Fold,10,34,(u,v)=>{
      const y=1.085+v*.383;
      const a=side*(.019+.55*v**1.46+u*.31*sin(pi*v)**.66);
      const p=contour(y,a,1.09);
      const roll=.007+.009*sin(pi*u)+.007*(1-u);
      p[2]+=roll+.007*v;
      p[0]+=side*(.023*v**7+.016*sin(pi*u)*v);
      p[1]-=.034*u*sin(pi*v)**2;
      if(u===0)lip.push(p);
      if(u===1)seam.push(p);
      return p;
    });
    facing.rail(Flame,.00245,lip,36);
    facing.rail(Ice,.0014,seam,32);
    const hem:Point[]=[];
    facing.grid(Fold,8,32,(u,v)=>{
      const a=.68+.19*u+(pi-.68-.19*u)*v;
      const p:Point=[side*(.091+.025*u*u)*sin(a),1.429+(.093-.033*cos(a))*u-.023*cos(a),
        -.01+(.104+.016*u)*cos(a)+.036*(1-u)**2*Math.max(0,cos(a))];
      if(u===1)hem.push(p);
      return p;
    });
    facing.rail(Brass,.00275,hem,32);
    // A pair of pendant index pins at the tips of the upturned collar.
    const [x,y,z]=hem[0];
    facing.bar(Flame,x,y,z,.005,.015,.005);
    // A brass-bound return where the lapel meets the collar.
    const tip=lip[lip.length-1];
    const join:Point=[side*.072,1.435,.112];
    facing.rail(Brass,.0022,[[x,y,z],join,tip],9);
    facing.rail(Brass,.0014,[[side*.048,1.47,.096],[side*.034,1.463,.081],[side*.028,1.469,.059]]);
    flare(pins,[x,y,z],.05,1);
    facing.rail(Brass,.0017,[[side*.048,1.47,.096],[side*.018,1.415,.138],[0,1.35,.158]]);
    facing.rail(Flame,.002,[[0,1.381,.161],[side*.015,1.352,.16],[0,1.322,.161]],5);
    facing.rail(Brass,.0018,[[side*.011,1.078,.133],[side*.013,.965,.154],
      [side*.083,.823,.151],[side*.17,.707,.085],[side*.263,.608,-.064]],22);
  }
  // The index in the back seam marks every third shelf.
  const spine=loft(profile,.74);
  for(let i=11;i<26;i++){
    facing.course=13+i;
    facing.travel=1;
    const p=spine(.501+(.985*i)/26,pi,1.04);
    facing.bar(i%3===0?Flame:Brass,...p,i%3===0?.038:.012,.0055,.006);
    facing.bar(Brass,p[0],p[1]+.012,p[2],.002,.024,.003);
  }
  facing.course=0;
  facing.travel=0;
  facing.bar(Flame,0,1.345,.161,.005,.028,.005);
  facing.bar(Brass,0,1.079,.136,.041,.019,.009);
  facing.bar(Flame,0,1.079,.143,.029,.005,.004);
  flare(pins,[0,1.349,.169],.17,1);
  flare(pins,[0,1.085,.15],.093,1);
  facing.mount(body,lamp.material,2);
  pins.mount(body,lamp.air,5);
  // Floating reference points sit just clear of the moving plate corners.
  // A travelling reflection lights them one after another from foot to collar.
  const indices=new Drawing();
  for(let j=0;j<26;j++){
    const y=.501+j*.985/26;
    const side=j%2===0?-1:1;
    const angle=side*(j<10?1.74:.92+.25*cos(j*1.7));
    const q=spine(y,angle,1.12);
    if(j<10)q[1]+=(.064+.05*side)*limit((.95-y)/.45)**2;
    flare(indices,q,.083,side>0?.05:.91,Index);
  }
  indices.mount(body,lamp.air,5);
  const beams=new Drawing();
  shaft(beams,0,.53,-.099,.209,.94,.52,.03);
  shaft(beams,0,.94,.023,.072,.49,.47,1);
  flare(beams,[0,1.34,-.081],.68,.09);
  beams.mount(body,lamp.air,4);
}

function leg(parent:Group,side:number,lamp:Projector){
  const joint=new Group();
  parent.add(joint);
  const d=new Drawing(5700);
  tiers(d,[
    [.095,.063,.071,.002],[.154,.062,.066,-.004],[.29,.058,.072,-.009],[.37,.067,.077,-.007],
    [.499,.068,.075,.016],[.56,.071,.079,.01],[.719,.081,.091],[.91,.089,.103,-.015,-.009*side],
    [.966,.083,.093,-.018,-.008*side],
  ],24,side*3,'leg');
  tiers(d,[
    [0,.062,.134,.055],[.018,.064,.138,.058],[.046,.061,.135,.055],
    [.073,.054,.098,.019],[.108,.052,.072,-.003],[.145,.047,.056,-.008],
  ],7,1,'boot');
  d.grid(Brass,28,1,(u,v)=>[.064*signed(sin(u*tau),.72),.008+v*.0035,.056+.138*signed(cos(u*tau),.72)]);
  d.rail(Brass,.002,[[side*.064,.138,0],[side*.064,.339,-.008],[side*.07,.49,.008],
    [side*.081,.746,0],[side*.084,.93,-.009]]);
  d.mount(joint,lamp.material);
  return (step:number,lift:number) => {
    joint.rotation.set(step*.109-.015*side,side*.226,side*.042,'ZYX');
    joint.position.set(side*.119,.031+.047*lift+.021*Math.abs(step),side*.063-.095*step);
  };
}

// Hand coordinates run along the fingers (+Y), with the palm towards +Z.
function hand(parent:Group,side:number,lamp:Projector) {
  const d=new Drawing();
  const heel=loft([[-.021,.024,.015],[.001,.029,.017],[.043,.042,.018,.002],
    [.072,.039,.012,.002],[.083,.027,.009,.003],[.088,.004,.002]],.78);
  d.grid(Hand,22,11,(u,v)=>heel(-.021+.109*v,tau*u));
  for(let i=0;i<4;i++){
    const x=side*(i-1.5)*.0187;
    const length=[.074,.082,.076,.061][i];
    const bend=side>0?.025:.039;
    d.grid(Hand,10,14,(u,t)=>{
      const a=u*tau;
      const arc=sin(pi*.5*t);
      const r=(.0092-.0022*t+.0006*cos(t*pi*4))*Math.min(1,Math.sqrt(1-t)*2.85);
      return [x*(1+.28*t)+r*sin(a),.069+t*length+.006*arc,
        .002+(bend+.007*i)*t*t+r*cos(a)];
    });
    if(i<2)d.bar(Brass,x*1.23,.120,.009,.008,.0035,.009);
  }
  d.grid(Hand,12,14,(u,v)=>{
    const a=u*tau;
    const r=(.017-.008*v)*Math.min(1,Math.sqrt(1-v)*3.2);
    return [-side*(.022+.037*sin(1.98*v))+r*sin(a),.011+v*.085,
      .008+.038*v+r*cos(a)];
  });
  d.mount(parent,lamp.material,2);
}

function arm(body:Group,side:number,lamp:Projector){
  const shoulder=new Vector3(.196*side,1.394,-.011);
  const sleeve=new Group(), lower=new Group(), palm=new Group();
  body.add(sleeve,lower,palm);
  const d=new Drawing();
  tiers(d,[
    [-.049,.011,.012],[-.029,.051,.05],[.022,.073,.077],[.09,.067,.071],
    [.212,.057,.06],[.297,.053,.054],[.331,.029,.035],
  ],12,32,'arm');
  d.mount(sleeve,lamp.material);
  const fore=new Drawing();
  tiers(fore,[[-.033,.017,.02],[.006,.051,.057],[.081,.057,.06],
    [.171,.042,.046],[.235,.037,.039],[.257,.038,.041],[.268,.027,.031]],10,21,'arm');
  for(const h of [.232,.251]){
    fore.grid(Brass,24,1,(u,v)=>[.039*sin(tau*u),h+.004*v,.042*cos(tau*u)]);
  }
  fore.bar(Flame,.04,.243,0,.005,.011,.025);
  const elbowCap = loft([[-.048,.012,.016],[-.034,.037,.039],[-.012,.049,.052],[.008,.048,.05]],.91);
  fore.grid(Case,22,5,(u,v)=>elbowCap(-.048+.056*v,tau*u));
  fore.mount(lower,lamp.material);
  hand(palm,side,lamp);
  const elbow=new Vector3(), aim=new Vector3(), pole=new Vector3(), delta=new Vector3();
  const across=new Vector3(), along=new Vector3(), normal=new Vector3(), wrist=new Vector3();
  const basis=new Matrix4(), up=new Vector3(0,1,0);
  const link=(node:Group,a:Vector3,b:Vector3,length:number)=>{
    node.position.copy(a);
    delta.subVectors(b,a);
    node.scale.y=delta.length()/length;
    node.quaternion.setFromUnitVectors(up,delta.normalize());
  };
  return (centre:Vector3,direction:Vector3,face:Vector3) => {
    along.copy(direction).normalize();
    across.crossVectors(along,face).normalize();
    normal.crossVectors(across,along);
    palm.quaternion.setFromRotationMatrix(basis.makeBasis(across,along,normal));
    wrist.copy(centre).addScaledVector(along,-.054);
    palm.position.copy(wrist);
    aim.subVectors(wrist,shoulder);
    const reach=aim.length();
    aim.normalize();
    pole.set(side*.47,-1,-.52);
    pole.addScaledVector(aim,-pole.dot(aim)).normalize();
    const span=Math.min(reach,(.298**2-.261**2+reach**2)/(2*reach));
    elbow.copy(shoulder).addScaledVector(aim,span).addScaledVector(pole,Math.sqrt(Math.max(0,.298**2-span*span)));
    link(sleeve,shoulder,elbow,.298);
    link(lower,elbow,wrist,.261);
  };
}

// Use the studio's facial relief. Keep its millimetre drawing coordinates, so
// the lens bridge and hinged temples fit the same surface as the brows and lids.
class Etching extends Engraving {
  drawing=new Drawing(34000);
  override patch(kind:number,cols:number,rows:number,draw:Surface,grooves=1,loop=false) {
    this.drawing.course=grooves;
    // The face is the densest patch and stays below a 16-bit index range.
    if(cols>120){cols=120; rows=104;}
    this.drawing.travel=this.motion;
    this.drawing.grid(kind,cols,rows,(u,v)=>{
      const [x,y,z]=draw(u,v);
      return [x*.001,(y-(this.stretch-1)*Math.max(0,138-y))*.001,z<0?z*.00081:z*.001];
    },loop);
  }
}
function portrait(head:Group,lamp:Projector){
  const pen=new Etching();
  const { skull, surface, span }=sculpt('concourse',pen);
  // A high part, hair combed in overlapping translucent leaves towards the ear.
  const crown=(a:number,v:number,lift:number):Point=>{
    const k=Math.abs(a);
    const start=82+118*limit((cos(a)+.23)/1.12)+39*bell((k-1.55)/.36)
      -18*bell((k-1.2)/.145)+8*sin(a*2.2);
    const r=sin(v*pi*.5);
    const y=lerp(start,241.9,r);
    const [x,,z]=skull(a,y);
    const spread=(1.3+6*Math.sqrt(v)+lift)*cos(v*pi*.5);
    return [x+spread*sin(a)-6*v,y+(12+lift)*r,z+spread*cos(a)-7*v];
  };
  pen.patch(Hair,96,21,(u,v)=>crown((2*u-1)*pi,v,0),106,true);
  for(let i=0;i<14;i++){
    const v=i/13;
    const points:Point[]=[
      [39+11*v,194+25*v,57-28*v],
      [28+13*v,223+22*v,88-55*v],
      [-6+9*v,243+21*v,86-97*v],
      [-43-4*v,240+2*v,65-110*v],
      [-70-3*v,211+8*v,42-96*v],
      [-78+5*v,178+25*v,10-86*v],
      [-61,147+31*v,-54-34*v],
    ];
    pen.stroke(Hair,points,10.5,8.5,.48,[.65,.19,1],7,21);
    if(i%3===1)pen.stroke(7,points.map(([x,y,z])=>[x-2,y+6,z+6]),.75,.56,.51,[.65,.19,1],1,22);
  }
  for(const side of [-1,1]){
    for(let j=0;j<9;j++){
      const v=j/8;
      const a=side*(.66+.78*v);
      pen.stroke(Hair,[crown(a,0,0),crown(a+side*.3,.16,1.4),
        crown(a+side*.71,.34,2),crown(a+side*1.23,.46,2.8),crown(a+side*1.88,.11,1)],
      4.7,3,.54,[side,.42,.1],5,15);
    }
    pen.stroke(Shade,Array.from({length:9},(_,i)=>{
      const x=i/4-1;
      return surface(side*(span+20*x),148+2.25*x-4*x*x,1.17);
    }),2.31,1.2,.44,[0,0,1],1,12);
    // Thin hexagonal reading frames with a heavier dipped lower rim.
    const corners:Point[]=[[10,135,94],[13,141,94],[32,144,92],[60,143,83],
      [63,137,82],[57,117,83],[41,111,87],[25,111,91],[15,117,93],[10,135,94]];
    const rim:Point[]=corners.map(([x,y,z])=>[side*x,y,z]);
    pen.stroke(Gold,rim,1.07,1.11,0,[0,0,1],1,43);
    pen.stroke(7,rim.slice(4),.76,.86,.35,[0,0,1],1,21);
    pen.stroke(Gold,[[side*60,139,83],[side*71,139,69],[side*77,137,37],
      [side*78,138,4],[side*78,129,-14]],1.2,1.13,.08,[side,0,0],1,16);
    pen.stroke(Light,[[side*61,139,84],[side*67,139,79],[side*71,139,70]],1.6,1.62,.19,[0,0,1],1,6);
    // A scale of small lit catalogue tabs at each temple.
    for(let i=0;i<4;i++){
      const a=side*(1.53+.083*i), y=154+i*6;
      const [x,,z]=skull(a,y);
      pen.stroke(i===0?Light:Gold,[[x+side*5,y,z+8],[x+side*6,y,z-5]],1,1,.1,[side,0,0],1,2);
    }
  }
  pen.stroke(Gold,[[-12,132,94],[-9,138,96],[0,140,97],[9,138,96],[12,132,94]],1,.87,.12,[0,0,1],1,12);
  const geometry=pen.drawing.build();
  exposure(geometry);
  const mat=new ShaderMaterial({
    uniforms:lamp.uniforms,transparent:true,side:DoubleSide,
    vertexShader:/* glsl */`
      uniform mat4 toRig;
      uniform float time,speak,mint;
      attribute vec3 pattern;
      attribute float exposure;
      varying vec3 p,n,eye,kind;
      varying vec2 st;
      varying float sky,h;
      void main(){
        p=position*1000.;
        vec3 q=position;
        vec2 delta=vec2(abs(p.x)-33.,p.y-131.);
        float blink=pow(max(0.,cos(1.44*time+.84)),142.);
        if(pattern.x<.5 || pattern.x==3. || pattern.x==6.){
          float front=smoothstep(37.,62.,p.z);
          float amount=pow(abs(delta.x)*.047,2.)+pow(abs(delta.y)*.115,2.);
          float lid=pattern.x==6.?1.:exp(-amount);
          q.y-=.001*(p.y-130.8)*blink*lid*front;
          vec2 chin=vec2(p.x/26.,(p.y-65.)/15.);
          q.y+=front*(mint*.003*exp(-amount*.12)-.006*speak*exp(-dot(chin,chin))+
            .0027*(mint+.52)*exp(-pow(abs(abs(p.x)-22.)*.12,2.)-pow(abs(p.y-75.)*.094,2.)));
        }
        vec4 v=modelViewMatrix*vec4(q,1.);
        h=(toRig*modelMatrix*vec4(q,1.)).y;
        kind=pattern;
        n=normalMatrix*normal;
        eye=-v.xyz;
        st=uv;
        sky=exposure;
        gl_Position=projectionMatrix*v;
      }
    `,
    fragmentShader:/* glsl */`
      uniform float top,time,night,mint,amber,speak;
      varying vec3 p,n,eye,kind;
      varying vec2 st;
      varying float sky,h;
      float band(float x,float width){
        float d=abs(fract(x+.5)-.5),w=max(width,.54*fwidth(x));
        return width/w*exp(-d*d/(w*w));
      }
      void main(){
        if(h>top)discard;
        vec3 N=normalize(n), V=normalize(eye);
        if(dot(N,V)<0.)N=-N;
        float f=clamp(dot(N,V),0.,1.);
        float rim=pow(1.-f,2.8);
        float moon=max(0.,dot(N,normalize(vec3(.84,.21,.25))));
        float sun=max(0.,dot(N,normalize(vec3(-.72,.68,.27))));
        float bright=pow(max(0.,dot(N,normalize(vec3(-.58,.66,.53)))),11.);
        float ao=.43+.57*smoothstep(.14,1.,sky);
        float side=smoothstep(54.,73.,abs(p.x));
        float k=kind.x;
        float sweep=pow(.5+.5*sin(p.y*.051-1.35*time),7.);
        float section=(p.y+.073*p.z)/9.9;
        float cut=band(section,.047);
        float layer=max(side,1.-smoothstep(14.,66.,p.z));
        float lip=1.-smoothstep(43.,67.,p.y);
        vec3 honey=mix(vec3(1.,.45,.105),vec3(.26,1.,.62),mint*.71);
        vec3 gold=mix(vec3(1.,.69,.27),vec3(1.,.44,.085),amber);
        vec3 blue=vec3(.143,.788,1.);
        vec3 nightfall=vec3(.004,.016,.026);
        vec3 tint=mix(honey,blue,.91*layer);
        vec3 c=nightfall+tint*(.193+.27*sun*sun+.047*moon);
        c+=gold*(.151*sun*sun+.077*bright+.105*(1.-f));
        c+=blue*(.24*moon*moon*moon+.64*layer*rim);
        c+=mix(tint,gold,.42)*((.045+layer*.43+.15*lip)*cut+.87*rim);
        c+=gold*(.064*sweep+1.3*pow(1.-f,9.));
        c*=ao;
        float a=.98-.24*layer;
        if(k<.5){
          if(fract(section)>.85 && layer>.78)discard;
          vec2 lips=vec2(p.x/22.,(p.y-71.)/6.);
          c+=honey*.11*speak*exp(-dot(lips,lips))*step(64.,p.z);
        }else if(k<1.5){
          float u=st.x*kind.y+.19*sin(st.y*7.+st.x*5.);
          float fibres=band(u*1.88,.059)+.32*band(u*3.78,.07);
          float crest=smoothstep(123.,254.,p.y);
          float sheen=pow(.5+.5*sin(.082*p.y+.043*p.x+.022*p.z),4.);
          c=nightfall+blue*(.028+.12*moon+.072*sun+.36*rim+.084*crest);
          c+=mix(blue,gold,.53)*(.34*bright+.092*sheen+.42*rim+.19*sun*sun);
          c+=mix(gold,blue,.72)*fibres*(.076+.36*crest+.27*rim+.24*sheen);
          c+=blue*cut*(.14+.27*layer)+gold*crest*(.26*sweep+.13*sheen);
          c*=ao;
          a=.93;
        }else if(k<2.5)c=gold*(.72+.61*sun+rim);
        else if(k<3.5)c=nightfall+honey*(.038+.039*sun+.055*rim);
        else if(k<5.5)c=gold*1.85;
        else if(k<6.5){
          vec2 uv=st-.5;
          float iris=length(uv*vec2(1.,.18));
          float point=exp(-dot(uv-vec2(-.058,.094),uv-vec2(-.058,.094))*199.);
          c=nightfall+gold*(.315*smoothstep(.116,.17,iris)+.039)+gold*point*1.47;
          c+=blue*.12*exp(-abs(iris-.108)*54.);
        }else c=blue*1.53;
        c+=gold*1.8*exp(-abs(h-top)*76.);
        gl_FragColor=vec4(c*(1.-.13*night),a);
        #include <colorspace_fragment>
      }
    `,
  });
  mat.forceSinglePass=true;
  const face=new Mesh(geometry,mat);
  face.renderOrder=3;
  head.add(face);
  const light=new Drawing();
  flare(light,[-.037,.184,-.072],.384,.75);
  flare(light,[.019,.18,-.032],.49,.085);
  for(const s of [-1,1])flare(light,[s*.064,.139,.081],.036,1);
  light.mount(head,lamp.air,5);
}

// A barrel vault, repeated at full height in the two wings and in miniature
// above the chosen drawer. The successive arches line up along a real aisle.
function vault(d:Drawing,x:number,y:number,z:number,r:number,h:number,kind:number,thick:number) {
  d.grid(kind,20,1,(u,v)=>{
    const radius=r+thick*v;
    return [x+radius*cos(u*pi),y+h+radius*sin(u*pi),z];
  });
  for(const side of [-1,1]){
    const foot=x+side*(r+thick*.5);
    d.bar(kind,foot,y+h*.5,z,thick,h,thick);
    d.bar(Brass,foot,y+h,z,thick*2,thick*1.55,thick*2);
    d.bar(Brass,foot,y+.003,z,thick*2,.006,thick*2);
  }
  d.bar(Flame,x,y+h+r,z,thick*1.48,.009,thick*2);
}

function drawer(d:Drawing,x:number,y:number,z:number,w:number,h:number,depth:number){
  const front=z+depth*.5;
  d.bar(Case,x,y,z,w,.005,depth);
  d.bar(Case,x,y+h/2,front,w,h,.006);
  d.bar(Brass,x,y+h*.5,front+.006,w*.31,h*.49,.006);
  d.bar(Flame,x,y+h*.56,front+.01,w*.245,h*.21,.002);
  d.bar(Brass,x,y+h*.28,front+.013,w*.17,.004,.009);
  for(const v of [0,h])d.bar(Ice,x,y+v,front,w,.0026,.006);
  for(const side of [-1,1]){
    d.bar(Case,x+side*w*.493,y+h/2,z,.004,h,depth);
    d.bar(Brass,x+side*w*.488,y+h,front-.012,.008,.005,.027);
    d.bar(Flame,x+side*w*.491,y+h*.5,front+.003,.004,h,.004);
  }
}

function collections(body:Group,lamp:Projector){
  const wings=[-1,1].map(side=>{
    const wing=new Group();
    body.add(wing);
    const d=new Drawing(3600), air=new Drawing(400);
    for(let i=0;i<3;i++){
      const x=side*(i-1)*.105, bottom=i*.045;
      for(let storey=0;storey<2;storey++){
        const y=bottom+.107+storey*.295;
        d.course=i+storey;
        for(let j=0;j<4;j++){
          const h=y+.045*j;
          d.grid(Books,1,1,(u,v)=>[x+.094*(u-.5),h+v*.044,-.049]);
          d.bar(Brass,x,h,-.039,.103,.003,.024);
        }
        for(let j=0;j<2;j++){
          const z=.048-j*.09;
          vault(d,x,y,z,.047,.216,j===0?Brass:Ice,.0031);
          d.bar(Ice,x,y,z,.105,.0028,.003);
        }
        for(const edge of [-1,1]){
          const end=x+edge*.050;
          d.bar(Brass,end,y+.107,0,.002,.214,.002);
          for(let shelf=0;shelf<4;shelf++){
            d.grid(Books,1,1,(u,v)=>[end,y+.045*shelf+.042*v,.054*u-.045]);
            d.bar(Brass,end,y+.045*shelf,-.019,.007,.002,.057);
          }
        }
        d.bar(Case,x,y,0,.106,.009,.116);
        d.bar(Case,x,y+.277,0,.106,.007,.11);
        d.bar(Flame,x,y+.277,.055,.107,.003,.004);
        d.bar(Brass,x,y+.289,.054,.109,.002,.005);
        shaft(air,x,y,.015,.043,.27,.47,.81);
        flare(air,[x,y+.262,.05],.105,.88);
      }
      for(let j=0;j<3;j++){
        d.course=i*3+j;
        d.travel=.84;
        drawer(d,x,bottom+j*.035,.004,.101,.029,.112);
      }
      d.travel=0;
    }
    // The aisles are seen through the spaces between the nearer courses.
    d.mount(wing,lamp.material,2);
    air.mount(wing,lamp.air,4);
    return wing;
  });

  const tray=new Group(), hall=new Group(), card=new Group();
  body.add(tray);
  tray.add(hall,card);
  const d=new Drawing(), atrium=new Drawing(), air=new Drawing();
  drawer(d,0,0,0,.204,.044,.134);
  d.bar(Ice,0,.004,-.065,.211,.003,.006);
  // Receding steps, two low cases of spines and the selected leaf in the light.
  for(let i=0;i<6;i++){
    const h=.045+i*.004, z=.063-.011*i;
    atrium.bar(Case,0,h,z,.077,.005,.013);
    atrium.bar(Brass,0,h+.002,z+.005,.078,.0016,.004);
  }
  for(const s of [-1,1]){
    const x=.078*s;
    for(let i=0;i<4;i++){
      atrium.course=i+s;
      atrium.grid(Books,1,1,(u,v)=>[x+.041*(u-.5),.047+i*.026+.025*v,.056]);
      atrium.bar(Brass,x,.046+i*.026,.01,.045,.0026,.1);
    }
    atrium.bar(Ice,x,.151,.009,.047,.002,.1);
    atrium.bar(Brass,.099*s,.098,.058,.003,.11,.003);
    for(const z of [-.044,.004,.051]) {
      vault(atrium,x,.151,z,.018,.036,Brass,.0024);
    }
    flare(air,[x,.154,.054],.074,.93);
  }
  for(let i=0;i<5;i++){
    const z=.049-i*.026;
    vault(atrium,0,.048,z,.05,.132,i===0?Flame:i%2===1?Brass:Ice,.0036);
    if(i===0)vault(atrium,0,.048,z,.056,.132,Brass,.0018);
  }
  for(let i=0;i<7;i++){
    const a=i*pi/6;
    atrium.bar(i%2===0?Brass:Ice,.052*cos(a),.18+.052*sin(a),-.003,.002,.002,.112);
  }
  shaft(air,0,.068,0,.045,.156,.48,1);
  flare(air,[0,.123,-.013],.27,1);
  flare(air,[0,.23,.049],.101,.66);
  d.mount(tray,lamp.material,2);
  atrium.mount(hall,lamp.material,3);
  air.mount(hall,lamp.air,4);
  const leaf=new Drawing();
  leaf.grid(Leaf,6,4,(u,v)=>[(u-.5)*.044,(v-.5)*.057,.005*sin(pi*u)]);
  leaf.bar(Flame,-.013,.031,0,.018,.006,.003);
  leaf.mount(card,lamp.material,4);
  const ink=new Drawing();
  flare(ink,[0,0,.004],.134,1);
  ink.mount(card,lamp.air,5);
  return {tray,hall,card,wings};
}

function projectionBase(root:Group,lamp:Projector){
  const base=new Group(),d=new Drawing(),air=new Drawing();
  root.add(base);
  // Four clipped register marks frame the two lines of light below his feet.
  for(const side of [-1,1]){
    for(const end of [-1,1]){
      d.rail(Brass,.0021,[[side*.293,.008,end*.086],[side*.293,.008,end*.18],
        [side*.27,.008,end*.216],[side*.114,.008,end*.216]],10);
      d.bar(Flame,side*.289,.009,end*.19,.011,.004,.011);
      flare(air,[side*.289,.012,end*.19],.136,1);
    }
    d.bar(Ice,.16*side,.008,0,.002,.003,.334);
    shaft(air,.112*side,.012,side*.048,.09,.81,.87,.06);
    flare(air,[.112*side,.015,side*.048],.274,.18);
  }
  d.mount(base,lamp.material);
  air.mount(base,lamp.air,4);
  return base;
}

export function create(): Candidate {
  const root=new Group(), figure=new Group(), body=new Group(), head=new Group();
  const lamp=lights();
  root.add(figure);
  figure.add(body);
  body.add(head);
  const base=projectionBase(root,lamp);
  const leftLeg=leg(figure,1,lamp), rightLeg=leg(figure,-1,lamp);
  frock(body,lamp);
  const left=arm(body,1,lamp), right=arm(body,-1,lamp);
  head.position.set(0,1.513,.002);
  portrait(head,lamp);
  const {tray,hall,card,wings}=collections(body,lamp);
  const u=lamp.uniforms;
  const locate=()=>{u.toRig.value.copy(root.matrixWorld).invert();};
  root.traverse(node=>{if(node instanceof Mesh)node.onBeforeRender=locate;});
  const centre=new Vector3(), dir=new Vector3(), normal=new Vector3();
  let previous='', phase=0, extension=0;
  return {root,update(f){
    const w=f.weight, wait=w['needs-you'], listen=w.listening, thinking=w.thinking;
    const speak=w.speaking, yes=w.approved, away=w.unbound;
    const live=!f.reduced, t=live?f.time:0;
    const beat=live?f.beat:0, voice=live?f.voice:.42*speak;
    const dx=live?MathUtils.clamp(f.travel.x,-1,1):0;
    const dz=live?MathUtils.clamp(f.travel.z,-1,1):0;
    const speed=Math.min(1,Math.hypot(dx,dz)*1.57);
    const breath=sin(1.42*t+.3);
    if(previous!==f.mood)phase=0;
    previous=f.mood;
    phase=live?phase+f.dt:2;
    const present=smoothstep(f.presence,0,1)*(1-smoothstep(away,.05,1));
    // The wings open from his back in response to the extended left hand.
    // During a long search they fold in again before the next pass.
    const cycle=phase%8;
    const read=smoothstep(cycle,.12,1.59)*(1-smoothstep(cycle,4.18,6.45));
    const browse=live?Math.max(0,sin(.458*t-2.84))**4:0;
    const opening=thinking*read+w.idle*browse+.32*speak*(.61+.39*sin(t*1.31));
    extension=live&&f.dt>0?MathUtils.damp(extension,opening,7,f.dt):opening;
    const spread=extension*smoothstep(present,.39,.82);
    u.time.value=t;
    u.top.value=.019+1.956*present;
    u.search.value=thinking+.55*spread;
    u.night.value=f.night;
    u.amber.value=wait;
    u.mint.value=yes;
    u.speak.value=voice;
    u.wake.value=present;
    u.drift.value=dx;
    root.visible=f.presence>0;
    base.scale.setScalar(.56+.44*present);
    figure.visible=present>.002;
    figure.rotation.y=.048*sin(t*.59)-.41*(1-present)+.23*dx;
    const step=sin(t*6.3)*speed;
    leftLeg(step,Math.max(0,cos(t*6.3))*speed);
    rightLeg(-step,Math.max(0,-cos(t*6.3))*speed);
    const lean=.051*listen+.034*thinking+.052*yes*beat+.034*dz;
    const tilt=.015*breath-.021*spread+.031*listen-.035*dx;
    body.rotation.set(lean,-.088+.038*breath-.13*wait+.19*thinking+.042*step,tilt,'ZXY');
    body.position.set(-.009+tilt,.006*breath+.007*step*step-.014*yes*beat,-lean);
    head.rotation.set(
      .009+.015*breath+.26*thinking+.14*spread+.072*wait+.13*yes+.19*yes*beat+.055*listen
        +(live?f.look.pitch:0)*(.78*listen+.44*speak)-.052*voice,
      .165+.085*sin(.68*t)+.34*thinking+.24*spread-.097*listen-.13*speak
        +(live?f.look.yaw:0)*(.83*listen+.53*speak+.21*wait+.12*w.idle),
      -.019-.077*listen-.033*wait+.02*breath,'YXZ');
    // Find the wrist from the palm, then solve the two links to the shoulder.
    const reach=.061*spread-.052*listen-.17*yes;
    centre.set(.305+reach+.011*sin(.83*t)-.033*wait,
      1.116+.017*breath+.042*spread+.083*wait+.048*speak+.021*voice-.092*listen-.062*yes,
      .247+.066*wait-.036*spread+.017*cos(t*.84)-.023*listen-.039*yes);
    dir.set(.084-.43*yes,.025+.041*voice,1);
    left(centre,dir,normal.set(.04,1,0));
    tray.position.copy(centre);
    tray.position.y+=.052+.007*sin(2*t)+.008*voice;
    tray.rotation.y=-.22+.14*sin(.65*t)-.28*thinking+.14*yes;
    const reveal=smoothstep(present,.53,.81);
    tray.scale.setScalar(Math.max(.0001,reveal*(.94+.034*breath+.115*wait-.19*yes-.23*listen)));
    tray.visible=reveal>.001;
    hall.scale.y=(.97+.032*breath+.12*voice)*(1-.98*yes);
    hall.position.y=.044*(1-hall.scale.y);
    hall.visible=yes<.94;
    card.position.set(.006*sin(1.5*t),.131+.009*sin(1.77*t)+.041*voice+.047*wait-.105*yes,
      .019+.104*wait+.021*speak-.018*yes);
    card.rotation.set(-.17-.08*sin(1.25*t)-1.38*yes,.24+.45*sin(t*.86),.025*sin(1.47*t));
    card.scale.setScalar(1+.58*wait+.15*voice-.39*yes);
    const lift=listen+.92*speak+.76*thinking+.81*yes;
    centre.set(-.252+.17*lift+.087*speak-.014*spread,
      .854+.426*listen+.28*thinking+.35*speak+.061*voice+.226*yes+.018*breath,
      .075+.112*listen+.178*thinking+.186*speak+.146*yes-.09*step);
    dir.set(.128+lift*.84,-.96+lift*1.29+.11*voice,.18+.054*lift);
    right(centre,dir,normal.set(.7*(1-lift),.44*speak+.72*thinking,-.47-.38*listen));
    for(let i=0;i<2;i++){
      const wing=wings[i], side=i*2-1;
      const open=smoothstep(spread,i*.115,1-i*.16);
      wing.visible=open>.004;
      wing.scale.set(.002+.998*open,.24+.76*open,.37+.63*open);
      wing.position.set(side*(.061+.286*open),.986-.255*open+side*.026,-.151-.013*open);
      wing.rotation.y=-side*(.14+.28*open);
    }
  }};
}
