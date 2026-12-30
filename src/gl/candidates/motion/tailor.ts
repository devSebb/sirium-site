import { type BufferAttribute, DynamicDrawUsage, DoubleSide, Group, Mesh, Quaternion, SphereGeometry, Vector3 } from 'three';
import { finish, TONE } from '../kit';
import { add, bell, cos, cut, limit, pi, piping, sin, type Section } from './form';
import type { Finish } from './projection';

export type Cut = 'mantle' | 'coat' | 'tunic' | 'blazer' | 'shirt' | 'split' | 'cape' | 'pleat';
export function wardrobe(style:Cut, robot:boolean, m:Finish) {
  const fabric = style==='tunic'?0x543627:style==='blazer'?0xb5895a:0x212f42;
  return {
    cloth:robot?finish(fabric,.8,.06,fabric,.18):m.cloth,
    dark:robot?finish(0x44362f,.76,.06,0x59443c,.28):m.hair,
    hem:robot?finish(TONE.brass,.25,.64,0xffbc6b,.25):m.hem,
    skin:robot?finish(0xc0b299,.32,.74,TONE.brass,.18):m.face,
    cable:robot?finish(TONE.bronze,.42,.55):m.cloth,
  };
}
type Fabric=ReturnType<typeof wardrobe>;

export function coat(parent: Group, style: Cut, slim: boolean, mat: Fabric) {
  const long=['coat','mantle','pleat','cape','split'].includes(style);
  const wrap=style==='mantle'||style==='coat';
  const high=wrap||style==='tunic'||style==='cape';
  const hem = !long ? (style==='tunic'?.825:.853) : style==='split'?.51:style==='cape'?.205:.32;
  const width = !long ? (style==='tunic'?.171:.184) : style==='mantle'?.282:style==='cape'?.316:.248;
  const back = style==='mantle'?.105:style==='cape'?.15:long?.05:0;
  const waist = slim?.128:.146;
  const shoulder = slim?.179:.202;
  const rows: Section[] = [
    [hem,width,.137+back*.64,-back],[hem+.011,width,.137+back*.64,-back],
    [hem+(.931-hem)*.48,(width+.191)/2,.142+back*.31,-back*.43],
    [.927,.185,.145,-.007],[1.027,.153,.112,-.009],[1.092,waist,.101,-.009],
    [1.176,waist+.009,.111,-.002],[1.29,shoulder*.87,.128,.006],
    [1.383,shoulder,.111,0],[1.43,shoulder-.007,.087,-.014],
    [1.453,.148,.08,-.019],[1.487,.067,.063,-.021],[1.49,.012,.012,-.017],
  ];
  const pleats=style==='pleat'?22:style==='cape'?11:7;
  const geometry=cut(rows,(p,a)=>{
    const flare=limit((.945-p.y)/(.945-hem));
    const r=1+flare*(style==='pleat'?.049:.027)*cos(pleats*a);
    p.x*=r;
    p.z*=r;
    p.z+=.053*flare*cos(a);
    if (style==='mantle'){
      p.x-=.069*flare*flare;
      p.z-=.055*flare*flare*(1-cos(a));
    }
    const opening=style==='split'?.29:style==='cape'?.28:style==='mantle'?.31:long?.044:0;
    p.y+=opening*flare**3*bell((Math.atan2(sin(a),cos(a))+(wrap?.09:0))/.53);
    p.z+=.0018*cos(92*p.y+38*p.x)*bell((p.y-1.089)/.072);
  },80,4);
  const body=add(parent,geometry,mat.cloth);
  // Trace each seam on the actual cut, including the raised edge of the walking slit.
  function trace(angles: number[]) {
    const pts:number[][]=[];
    const point=new Vector3();
    for(let row=angles.length===12?0:24;row<=44;row++) {
      const k=row/4, i=Math.floor(k);
      const a=angles[i]+((angles[i+1]??angles[i])-angles[i])*(k-i);
      const index=(a/(2*pi)+2)*80;
      const start=Math.floor(index);
      const pos=geometry.getAttribute('position');
      point.fromBufferAttribute(pos,row*80+start%80);
      point.lerp(new Vector3().fromBufferAttribute(pos,row*80+(start+1)%80),index-start);
      pts.push([point.x,point.y,point.z+.002]);
    }
    piping(parent,mat.hem,.0022,...pts);
  }
  if (wrap) trace([-.79,-.79,-.65,-.48,-.42,-.35,-.19,.18,.45,.57,.63,.65]);
  else if (style!=='shirt') trace(new Array(12).fill(style==='tunic'?-.17:0));
  if (style==='blazer'||style==='split'||style==='pleat'){
    for(const side of [-1,1]) trace([0,0,0,0,0,0,0,.26,.48,.57,.52,.63].map(x=>x*side).concat(0));
  }
  if(high) {
    const lining = mat.cloth.clone();
    lining.side = DoubleSide;
    if ('uniforms' in lining && 'uniforms' in mat.cloth) lining.uniforms = mat.cloth.uniforms;
    add(parent,cut([[1.423,.09,.095,-.008],[1.475,.086,.087,-.018],[1.52,.095,.095,-.018],
      [1.527,.096,.096,-.018]],(p,a)=>p.y-=.068*bell((cos(a)-1)/.24)),lining);
    add(parent,cut([[1.523,.097,.097,-.018],[1.528,.097,.097,-.018]],
      (p,a)=>p.y-=.068*bell((cos(a)-1)/.24)),mat.hem);
  }else{
    add(parent,cut([[1.445,.081,.07,-.017],[1.478,.07,.07,-.019],[1.493,.068,.068,-.019]]),mat.dark);
  }
  add(parent,cut([[1.426,.084,.067,-.019],[1.46,.062,.06,-.022],[1.505,.047,.05,-.027],
    [1.553,.048,.052,-.023],[1.601,.058,.065,-.023]]),mat.skin);
  return body;
}

const up=new Vector3(0,1,0);
const wristAxis=new Vector3(), delta=new Vector3(), plane=new Vector3(), wrist=new Vector3(), elbow=new Vector3();
const rotation=new Quaternion();

function link(mesh:Mesh, start:Vector3, end:Vector3) {
  delta.subVectors(end,start);
  mesh.position.copy(start);
  mesh.scale.y=delta.length();
  mesh.quaternion.setFromUnitVectors(up,delta.normalize());
}

/** Palm centre is pinned to a moving task, so a book stays on both hands while the
 * shoulders breathe. Use a two-bone solve with a down-and-out elbow pole. */
export function arm(parent:Group,side:number,robot:boolean,slim:boolean,mat:Fabric) {
  const shoulder=new Vector3(side*(slim?.153:.173),1.39,-.012);
  const sleeve=add(parent,cut([[-.155,0,0],[-.091,.042,.047],[0,.06,.066],[.24,.064,.065],
    [.57,.055,.057],[.84,.051,.052],[.97,.048,.053],[1.07,.039,.042],[1.1,0,0]],
    (p,a)=>p.x*=1+.03*bell((p.y-.9)/.18)*cos(60*p.y+a*2),24),mat.cloth);
  const lower=add(parent,cut([[-.13,0,0],[-.07,.039,.041],[.02,.049,.05],[.26,.047,.047],
    [.58,.043,.044],[.87,.036,.038],[.936,.039,.04],[1,.038,.038],[1.012,0,0]],undefined,24),robot?mat.skin:mat.cloth);
  const cuff=add(parent,cut([[.932,.04,.041],[.95,.04,.041]],undefined,24,1),mat.hem);
  const knuckle=add(parent,new SphereGeometry(.042,18,10),mat.cable);
  const hand = new Group();
  parent.add(hand);
  add(hand,cut([[-.023,.017,.014],[.002,.028,.018],[.044,.04,.017],
    [.077,.037,.012],[.09,.03,.009],[.092,0,0]],undefined,18),mat.skin);
  for(let i=0;i<4;i++){
    const x=(i-1.5)*.018*side;
    const length=[.074,.081,.075,.059][i];
    const finger=add(hand,cut([[0,.009,.009],[.024,.009,.008,.003],[.049,.0076,.007,.009],
      [.067,.006,.006,.015],[.072,0,0,.017]],undefined,10,2),mat.skin,x,.079,0);
    finger.scale.y=length/.072;
    finger.rotation.z=-x*2.4;
  }
  piping(hand,mat.skin,.011,[-side*.022,.022,.004],[-side*.043,.051,.019],[-side*.05,.092,.03]);
  return (palm:Vector3,hip=false)=>{
    const lift=limit((palm.y-.81)*4.5+palm.z*.6);
    wristAxis.set(hip?-side*.74:side*.32*lift,hip?-.6:-1+1.04*lift,hip?.12:.085+lift).normalize();
    wrist.copy(palm).addScaledVector(wristAxis,-.051);
    delta.subVectors(wrist,shoulder);
    const reach=delta.length();
    delta.normalize();
    plane.set(side*(hip?1.1:.62),-1,-.57);
    plane.addScaledVector(delta,-plane.dot(delta)).normalize();
    const upper=Math.max(.29,reach*.522);
    const fore=Math.max(.266,reach*.483);
    const offset=(upper*upper-fore*fore+reach*reach)/(2*reach);
    elbow.copy(shoulder).addScaledVector(delta,offset).addScaledVector(plane,Math.sqrt(Math.max(0,upper*upper-offset*offset)));
    link(sleeve,shoulder,elbow);
    link(lower,elbow,wrist);
    cuff.position.copy(elbow);
    cuff.scale.copy(lower.scale);
    cuff.quaternion.copy(lower.quaternion);
    knuckle.position.copy(elbow);
    hand.position.copy(wrist);
    hand.quaternion.setFromUnitVectors(up,wristAxis);
    rotation.setFromAxisAngle(up,side*(1.5+1.64*lift));
    hand.quaternion.multiply(rotation);
  };
}

export function leg(parent:Group,side:number,wide:boolean,mat:Fabric) {
  // One continuous trouser leg. Bend each section around the knee and gather
  // a little cloth at the inner knee, leaving no hard joint across the fabric.
  const width = wide ? .075 : .056;
  const trouser = cut([[.065,width,.069],[.078,width+.002,.073],[.132,width,.071],
    [.34,.067,.079,-.01],[.421,.065,.07],[.46,.066,.074],[.487,.067,.072],
    [.519,.066,.077],[.65,.075,.088],[.78,.081,.087],[.868,.077,.083],
    [.91,.063,.069],[.925,0,0]],(p,a)=>{
      const s=sin(a);
      p.x+=.0025*s*bell((p.y-.115)/.053)*sin(130*p.y+3*a);
      p.z+=.003*bell((p.y-.48)/.069)*sin(148*p.y+3*s);
      p.z+=.003*bell(s/.14);
    },24,2);
  add(parent,trouser,mat.dark);
  const positions=trouser.getAttribute('position') as BufferAttribute;
  positions.setUsage(DynamicDrawUsage);
  const rest=positions.array.slice();
  const foot=add(parent,cut([[0,0,0,.038],[.004,.045,.115,.045],[.016,.049,.122,.045],
    [.034,.048,.118,.043],[.055,.047,.098,.019],[.08,.041,.063,-.005],[.108,.04,.053,-.006],
    [.127,0,0]], (p,a)=>p.x*=1+.16*cos(a)),mat.skin);
  return (stride:number,ground:number,bend:number,stance:number)=>{
    const lift=.049*ground;
    const strideZ=side*stance+stride*.117;
    const strideX=side>0?.121:-.083;
    for(let j=0;j<positions.count;j+=24) {
      const y=rest[3*j+1];
      const top=limit((y-.073)/.825);
      const knee=sin(pi*top);
      const x=side*.079*top+strideX*(1-top)+.005*side*knee;
      const z=strideZ*(1-top)+(.022+ground*.085+bend*.036)*knee;
      for(let i=j*3;i<(j+24)*3;i+=3){
        positions.array[i]=rest[i]+x;
        positions.array[i+1]=rest[i+1]+lift*(1-top);
        positions.array[i+2]=rest[i+2]+z;
      }
    }
    positions.needsUpdate=true;
    foot.position.set(strideX,.003+lift,strideZ);
    foot.rotation.set(ground*.21,.17*side,0);
  };
}
