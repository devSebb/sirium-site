import { BufferGeometry, Float32BufferAttribute, type BufferAttribute, DynamicDrawUsage, DoubleSide, Group, Mesh, Quaternion, SphereGeometry, Vector3 } from 'three';
import { finish, TONE } from '../kit';
import { add, bell, cos, cut, limit, pi, piping, sin, type Section } from './form';
import type { Finish } from './projection';

export type Cut = 'mantle' | 'coat' | 'tunic' | 'blazer' | 'shirt' | 'split' | 'cape' | 'pleat';
export function wardrobe(style:Cut, robot:boolean, m:Finish) {
  const fabric = style==='tunic'?0x391f18:style==='blazer'?0xb5895a:0x212f42;
  const cloth=robot?finish(fabric,.8,.06,fabric,.18):m.cloth;
  if (style==='tunic') cloth.userData.knit=true;
  return {
    cloth,
    dark:robot?finish(0x44362f,.76,.06,0x59443c,.28):m.hair,
    hem:robot?finish(TONE.brass,.25,.64,0xffbc6b,.25):m.hem,
    skin:robot?finish(0xc0b299,.32,.74,TONE.brass,.18):m.face,
    cable:robot?finish(TONE.bronze,.42,.55):m.cloth,
  };
}
type Fabric=ReturnType<typeof wardrobe>;

/** A folded front panel follows the cut of the chest at its outside edge.
 * The inside edge lifts away, with a narrow turned return at the crease. */
function lapel(parent:Group, side:number, coat:BufferGeometry, mat:Fabric, slim:boolean, shirt:boolean) {
  const rows=shirt?9:30, cols=12;
  const positions:number[]=[], index:number[]=[], selvedge:number[][]=[];
  const surface=coat.getAttribute('position');
  const p=new Vector3(), other=new Vector3();
  for(let j=0;j<=rows;j++){
    const t=j/rows;
    const row=shirt?35+j:14+j;
    const bend=limit((row-27)/17);
    const seam = shirt ? .035 + .46*bend : .095 + .47*t*t;
    const breadth = (shirt?.34:.41) * (.025+.975*sin(pi*t)**.61);
    for(let i=0;i<=cols;i++){
      const u=i/cols, a=side*(seam+u*breadth);
      const k=(1+a/(2*pi))*80, s=Math.floor(k);
      p.fromBufferAttribute(surface,row*80+s%80);
      other.fromBufferAttribute(surface,row*80+(s+1)%80);
      p.lerp(other,k-s);
      const roll = .5+.5*cos(u*pi);
      const height = (.004+.013*sin(pi*u)+.009*roll)*sin(pi*t)**.52;
      p.z+=height*cos(a)+.001;
      p.x+=height*sin(a);
      p.y+=height*bend;
      if (shirt) {
        p.x+=side*.009*u*sin(pi*t);
        p.y-=.018*u*sin(pi*t);
      }
      if (i===0 || (shirt && i===cols)) {
        if (i===0) selvedge.push(p.toArray());
        else selvedge.unshift(p.toArray());
      }
      positions.push(p.x,p.y,p.z);
      if (i===cols || j===rows) continue;
      const v=j*(cols+1)+i;
      const [left,right]=side>0?[v,v+1]:[v+1,v];
      index.push(left,right,right+cols+1,left,right+cols+1,left+cols+1);
    }
  }
  const flap=new BufferGeometry();
  flap.setAttribute('position',new Float32BufferAttribute(positions,3));
  flap.setIndex(index);
  flap.computeVertexNormals();
  add(parent,flap,mat.cloth);
  piping(parent,mat.hem,slim?.0012:.0015,...selvedge);
}

export function coat(parent: Group, style: Cut, slim: boolean, mat: Fabric) {
  const long=['coat','mantle','pleat','cape','split'].includes(style);
  const wrap=style==='mantle'||style==='coat';
  const high=style==='cape';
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
    [1.383,shoulder+.016,.111,0],[1.42,shoulder+.006,.092,-.01],
    [1.446,shoulder-.026,.081,-.013],[1.481,.067,.061,-.015],[1.486,.012,.012,-.017],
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
    for(let row=angles.length===12||wrap?0:24;row<=(wrap?32:44);row++) {
      const k=row/4, i=Math.floor(k);
      const a=angles[i]+((angles[i+1]??angles[i])-angles[i])*(k-i);
      const index=(a/(2*pi)+2)*80;
      const start=Math.floor(index);
      const pos=geometry.getAttribute('position');
      point.fromBufferAttribute(pos,row*80+start%80);
      point.lerp(new Vector3().fromBufferAttribute(pos,row*80+(start+1)%80),index-start);
      pts.push([point.x,point.y,point.z+.002]);
    }
    piping(parent,mat.hem,.00142,...pts);
  }
  if (wrap) trace([-.79,-.79,-.65,-.48,-.42,-.35,-.25,-.172,.015]);
  if (style==='split'||style==='blazer'||style==='pleat'||style==='shirt') {
    for (const side of [-1,1]) lapel(parent,side,geometry,mat,slim,style==='shirt');
  }
  if (style==='shirt') {
    trace(new Array(12).fill(0));
    piping(parent,mat.hem,.001,[.056,1.325,.123],[.1,1.319,.099],[.142,1.314,.078]);
    for (const y of [1.172,1.252,1.33]) {
      const button=add(parent,new SphereGeometry(.0058,12,8),mat.hem,0,y,y>1.2?.133:.118);
      button.scale.z=.48;
    }
  }
  if (wrap || style==='shirt') {
    // An open, bias-cut stand. The two ends fold forward at the throat and
    // separate below the ear. No ring passes in front of the neck.
    const stand = style==='mantle', shirt = style==='shirt';
    const lining = mat.cloth.clone();
    lining.side = DoubleSide;
    if ('uniforms' in lining && 'uniforms' in mat.cloth) lining.uniforms = mat.cloth.uniforms;
    const field: number[] = [], indices: number[] = [], top: number[][] = [];
    const cols = 72, rows = 15;
    for(let j=0; j<=rows; j++) {
      const v=j/rows;
      const gap=(shirt?.09:.12)+v*(stand?.63:.55);
      for(let i=0;i<=cols;i++) {
        const a=gap+(2*pi-2*gap)*i/cols;
        const chest=Math.max(0,cos(a))**3;
        const radius=(shirt?.077:.085)+(stand?.023:.012)*v*v;
        const x=sin(a)*radius-(shirt?0:.009)*chest*(1-v);
        const z=-.018+cos(a)*(radius+.007) + chest*.056*(1-v)**2;
        const y=1.452 + (stand?.088:shirt?.041:.054)*v - chest*(1-v)*.056 - .015*cos(a);
        field.push(x,y,z);
        if (j===rows) top.push([x,y,z]);
        if (i===cols || j===rows) continue;
        const k=j*(cols+1)+i;
        indices.push(k,k+1,k+cols+2, k,k+cols+2,k+cols+1);
      }
    }
    const band = new BufferGeometry();
    band.setAttribute('position',new Float32BufferAttribute(field,3));
    band.setIndex(indices);
    band.computeVertexNormals();
    add(parent,band,lining);
    piping(parent,mat.hem,.00138,...top);
    for (const i of [0,cols]) {
      const edge:number[][]=[];
      for(let j=0;j<=rows;j++){
        const k=(j*(cols+1)+i)*3;
        edge.push(field.slice(k,k+3));
      }
      if (!shirt && i===0) edge[0]=[.003,1.383,.113];
      piping(parent,mat.hem,i===0?.00185:.001,...edge);
    }
  } else if (style==='tunic') {
    add(parent,cut([[1.412,.14,.088,-.015],[1.466,.081,.068,-.019],[1.5,.064,.063,-.018],
      [1.528,.059,.061,-.017]],(p,a)=>{p.x*=1+.012*cos(64*a);p.z*=1+.012*cos(64*a);},160,4),mat.cloth);
  } else if(high) {
    const lining = mat.cloth.clone();
    lining.side = DoubleSide;
    if ('uniforms' in lining && 'uniforms' in mat.cloth) lining.uniforms = mat.cloth.uniforms;
    add(parent,cut([[1.423,.09,.095,-.008],[1.475,.086,.087,-.018],[1.52,.095,.095,-.018],
      [1.527,.096,.096,-.018]],(p,a)=>p.y-=.068*bell((cos(a)-1)/.24)),lining);
    add(parent,cut([[1.523,.097,.097,-.018],[1.528,.097,.097,-.018]],
      (p,a)=>p.y-=.068*bell((cos(a)-1)/.24)),mat.hem);
  }else{
    add(parent,cut([[1.433,.082,.078,-.015],[1.463,.075,.073,-.014],[1.478,.063,.062,-.012]],
      (p,a)=>p.y-=.014*Math.max(0,cos(a))**2),mat.cloth);
  }
  const widthFactor=slim?.87:style==='mantle'?1.08:.98;
  add(parent,cut([[1.417,.13,.076,-.016],[1.453,.092,.065,-.023],[1.488,.062,.058,-.022],
    [1.519,.053,.055,-.014],[1.558,.051,.049,-.008],[1.58,.049,.046,-.003],
    [1.601,.034,.031,.003]],(p,a,v)=>{
    // The two sternomastoid ridges angle back from the clavicles.
    const muscle=bell((Math.abs(Math.atan2(sin(a),cos(a)))-.3-1.5*v)/.27);
    p.x*=widthFactor*(1+.068*muscle);
    p.z+=.004*muscle;
  },56,5),style==='tunic'?mat.cloth:mat.skin);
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
  const shoulder=new Vector3(side*(slim?.151:.171),1.39,-.012);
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
  return (stride:number,ground:number,bend:number,stance:number,shift=0)=>{
    const lift=.049*ground;
    const strideZ=side*stance+stride*.117;
    const strideX=(side>0?.121:-.083)+shift*side*.55;
    for(let j=0;j<positions.count;j+=24) {
      const y=rest[3*j+1];
      const top=limit((y-.073)/.825);
      const knee=sin(pi*top);
      const x=(side*.079+shift)*top+strideX*(1-top)+.005*side*knee;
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
