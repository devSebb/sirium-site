import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, MathUtils,
  Mesh, ShaderMaterial, Vector3,
} from 'three';
import { finish, TONE, type Candidate, type Frame } from '../kit';
import { add, cut } from './form';
import { Engraving, Hair } from './etch';
import { coiffure } from './locks';
import { sculpt } from './sculpt';
import { projection } from './projection';
import { arm } from './tailor';

// Each station has a valley and a raised ridge, so the surf has an actual
// folded profile and alternates vermilion paper with indigo transmission.
type Station = [x: number, y: number, z: number, dx: number, dy: number, dz: number];
const crest: Station[] = [
  [-.105,.15,.04,.014,.023,.024], [-.24,.29,-.036,.091,.052,.035],
  [-.33,.46,-.17,.113,.054,.051], [-.23,.63,-.28,.116,.104,.061],
  [.02,.82,-.24,.087,.125,.068], [.23,.99,-.09,.062,.092,.052],
  [.16,1.11,-.189,.055,.087,.043], [-.06,1.19,-.207,.051,.079,.045],
  [-.28,1.26,-.128,.09,.084,.055], [-.397,1.36,-.148,.088,.089,.066],
  [-.368,1.55,-.247,.089,.078,.076], [-.235,1.705,-.238,.074,.083,.046],
  [-.074,1.771,-.215,.044,.05,.038], [.055,1.736,-.195,.008,.013,.017],
];

function surf(parent: Group, stations: Station[], offset: number) {
  const points: number[] = [], corner: number[] = [], sheet: number[] = [];
  const folds = stations.map(([x,y,z,dx,dy,dz], i) => [
    [x-dx,y-dy,z-dz],
    [x+.18*dx,y+.013*Math.sin(i*2),z+dz],
    [x+dx,y+dy,z-dz*.55],
  ]);
  for (let i=1; i<folds.length; i++) {
    for (let side=0; side<2; side++) {
      const a=folds[i-1][side], b=folds[i][side];
      const c=folds[i][side+1], d=folds[i-1][side+1];
      const faces=i%2 ? [[a,b,c],[a,c,d]] : [[a,b,d],[b,c,d]];
      for (const [j,face] of faces.entries()) {
        face.forEach((point,k) => {
          points.push(...point);
          corner.push(Number(k===0),Number(k===1),Number(k===2));
          sheet.push(i+offset, side, j);
        });
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(points,3));
  geometry.setAttribute('corner',new Float32BufferAttribute(corner,3));
  geometry.setAttribute('sheet',new Float32BufferAttribute(sheet,3));
  geometry.computeVertexNormals();
  const material = new ShaderMaterial({
    side:DoubleSide,
    uniforms:{
      clock:{value:0}, opened:{value:1}, phrase:{value:0}, night:{value:0},
      unfolding:{value:1}, attention:{value:0},
    },
    vertexShader:`
      attribute vec3 corner, sheet;
      uniform float clock, opened, phrase, unfolding, attention;
      varying vec3 vCorner, vSheet, p, n, view;
      void main() {
        vec3 q = position;
        float top = smoothstep(1.22,1.77,q.y);
        q.x -= .064 * attention * top;
        q.y += .011 * sin(clock*2.1-q.y*7.) * top;
        q.z += (.021*sin(clock*2.1-q.y*6.) + .072*phrase) * smoothstep(.8,1.45,q.y) * opened;
        float fold = 1.-opened;
        q.x = mix(q.x,-.065+(q.x+.08)*.29,fold);
        q.z = mix(q.z,-.19+(q.z+.15)*.24,fold);
        q.y = mix(.16+(q.y-.16)*.43,q.y,unfolding);
        vec4 pos = modelViewMatrix*vec4(q,1.);
        vCorner=corner; vSheet=sheet; p=q; n=normalMatrix*normal; view=-pos.xyz;
        gl_Position=projectionMatrix*pos;
      }`,
    fragmentShader:`
      uniform float clock, night, unfolding;
      varying vec3 vCorner, vSheet, p, n, view;
      void main() {
        if (p.y > .20 + 1.66*unfolding) discard;
        vec3 N = normalize(n) * (gl_FrontFacing ? 1. : -1.);
        float rim = pow(1.-abs(dot(N,normalize(view))),2.);
        float light = .48+.52*max(0.,dot(N,normalize(vec3(-.55,.7,.4))));
        float red = step(.5,mod(vSheet.x+vSheet.y+step(.5,vSheet.z)*2.,3.));
        vec3 lapis = vec3(.028,.073,.29);
        vec3 lacquer = vec3(.58,.037,.028);
        vec3 base = mix(lapis,lacquer,red);
        vec3 ink = mix(vec3(.13,.54,1.),vec3(1.,.31,.13),red);
        vec3 width = fwidth(vCorner);
        vec3 edge = 1.-smoothstep(width*.25,width*1.48,vCorner);
        float crease = max(edge.x,max(edge.y,edge.z));
        float flow = p.y*49. + 2.7*sin(17.*p.x+8.*p.y) + 1.6*sin(p.z*22.);
        float comb = pow(.5+.5*cos(flow),13.) * (1.-smoothstep(.4,2.9,fwidth(flow)));
        float foam = pow(.5+.5*cos(p.y*17.+p.x*12.+2.3*sin(p.x*20.+p.z*11.)),14.);
        float print = comb*.24 + foam*.39;
        float sweep = pow(.5+.5*sin(18.*p.y-2.7*clock+5.*p.z),15.);
        vec3 color = base*light*(1.-.24*night) + ink*(.052+.12*rim+.08*sweep);
        color += mix(ink,vec3(1.,.8,.51),.65)*(crease*(.36+.27*night)+print);
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=add(parent,geometry,material);
  mesh.frustumCulled=false;
  return material.uniforms;
}

function plate(parent: Group, points: number[], color: number) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(points,3));
  geometry.computeVertexNormals();
  const material = finish(color,.71,.06,color,.36);
  material.side=DoubleSide;
  return add(parent,geometry,material);
}

function letter(parent: Group, width: number, height: number) {
  const x=width/2, y=height/2;
  const envelope=new Group();
  parent.add(envelope);
  plate(envelope,[-x,-y,0,x,-y,0,x,y,0,-x,-y,0,x,y,0,-x,y,0],0xffe8bc);
  plate(envelope,[-x,-y,.001,x,-y,.001,0,y*.36,.003],0xf8d79f);
  plate(envelope,[-x,y,.003,0,-y*.25,.007,x,y,.003],0xffefd5);
  return envelope;
}

function leg(parent:Group, side:number) {
  const fabric=finish(0x182049,.72,.14,0x27397a,.22);
  const shoeMat=finish(0x10162e,.43,.24,0x344477,.25);
  const geometry=cut([[0,.081,.09],[.16,.081,.086],[.33,.072,.077],[.48,.061,.067],
    [.57,.058,.064],[.69,.048,.056],[.85,.037,.047],[1,.031,.038]],(p,a)=>{
    const pleat=.0029*Math.sin(a*8+p.y*21);
    p.x+=pleat*Math.sin(a); p.z+=pleat*Math.cos(a);
  },24,2);
  const trouser=add(parent,geometry,fabric);
  trouser.frustumCulled=false;
  const positions=geometry.getAttribute('position');
  const rest=positions.array.slice();
  const shoe=add(parent,cut([
    [-.064,0,0,.068],[-.058,.036,.086,.045],[-.042,.043,.107,.042],
    [-.018,.04,.09,.038],[.021,.034,.062,.012],[.049,.029,.041],[.058,0,0],
  ],undefined,24,2),shoeMat);
  const hip=new Vector3(),knee=new Vector3(),ankle=new Vector3(), center=new Vector3();
  const tangent=new Vector3(), lateral=new Vector3(), front=new Vector3();
  const xAxis=new Vector3(1,0,0);
  return (swing:number,lift:number,lean:number) => {
    hip.set(.081*side+.04*lean,.907,.01);
    knee.set(side*(.083+.167*lift),.488+.222*lift,.01+.215*lift+.058*swing);
    ankle.set(side*(.098-.06*lift),.075+.347*lift,-.02-.181*lift+.139*swing);
    shoe.position.copy(ankle);
    shoe.rotation.set(.47*lift-.02+swing*.14,side*.23,-side*.28*lift);
    for(let i=0;i<positions.count;i+=24){
      const u=rest[i*3+1];
      // Smooth the bend through the gathered knee, keeping each pleat in its section.
      const a=center.copy(hip).lerp(knee,u/.5);
      tangent.copy(knee).sub(hip);
      if(u>.38){
        const blend=MathUtils.smoothstep(u,.38,.62);
        front.copy(knee).lerp(ankle,(u-.5)/.5);
        a.lerp(front,blend);
        front.copy(ankle).sub(knee);
        tangent.lerp(front,blend);
      }
      tangent.normalize();
      front.crossVectors(tangent,xAxis).normalize();
      lateral.crossVectors(front,tangent);
      for(let j=i;j<i+24;j++){
        const x=rest[j*3],z=rest[j*3+2];
        positions.setXYZ(j,a.x+lateral.x*x+front.x*z,a.y+lateral.y*x+front.y*z,a.z+lateral.z*x+front.z*z);
      }
    }
    positions.needsUpdate=true;
    geometry.computeVertexNormals();
  };
}

export function create(): Candidate {
  const root=new Group(), figure=new Group(), body=new Group(), head=new Group();
  root.add(figure);
  figure.add(body);
  body.add(head);
  head.position.set(0,1.472,0);
  head.scale.setScalar(.94);
  const projectionFinish=projection('copper',.017,.7);
  projectionFinish.shared.gold.value.setHex(0xffb397);
  projectionFinish.shared.deep.value=.012;
  const pen=new Engraving();
  const bust=sculpt('concourse',pen);
  coiffure('concourse',bust,pen);
  // Wind combs the bob back over the crest, with separate tapered locks
  // whose ends can be read against the stone from the stage and profile.
  for (let i=0;i<8;i++){
    pen.motion=1+i*.19;
    pen.stroke(Hair,[
      [41-i*7,226+i*1.9,48-i*13],
      [-22-i*5,248-i*1.2,63-i*14],
      [-72-i*4,222-i*5.7,47-i*15],
      [-106-i*2,198-i*8,19-i*15],
      [-120+i*2,205-i*8,-5-i*14],
    ],13-i*.5,7,1.07,[.22,.31,1],8,20);
  }
  const faceAction=pen.mount(head,projectionFinish,3,false);
  head.traverse(node=>{
    if(node instanceof Mesh) node.onBeforeRender=()=>{
      projectionFinish.shared.toRig.value.copy(root.matrixWorld).invert();
    };
  });

  const cloth=finish(0x1c2448,.78,.15,0x30407e,.24);
  const skin=finish(0x9c6649,.72,.09,0x9f5a3b,.24);
  const trim=finish(0xbe795f,.37,.42,0xe39876,.49);
  add(body,cut([
    [.855,.145,.108],[.909,.166,.111],[1.009,.13,.087],
    [1.105,.117,.09],[1.202,.133,.108],[1.297,.157,.125,.012],
    [1.375,.156,.095],[1.42,.141,.073],[1.471,.055,.058],[1.485,.054,.056],
  ],(p,a)=>{
    p.x*=1+.024*Math.sin(14*a+5*p.y);
    p.z+=.003*Math.sin(34*p.y+10*a);
  },48,3),cloth);
  add(head,cut([
    [-.033,.048,.043,-.011],[0,.046,.04,-.008],
    [.032,.048,.047,.008],[.059,.046,.047,.009],[.073,0,0,.016],
  ],undefined,32,2),skin);
  add(body,cut([[1.45,.06,.06],[1.479,.057,.057],[1.484,.054,.053]],undefined,32,1),trim);
  const armFabric={cloth:skin,dark:cloth,hem:trim,skin,cable:skin};
  const offer=arm(body,1,true,true,armFabric), gather=arm(body,-1,true,true,armFabric);
  const planted=leg(figure,-1), lifted=leg(figure,1);
  const wave=surf(figure,crest,0);
  const cuff=surf(body,[
    [-.23,1.032,-.044,.025,.038,.02],[-.12,1.025,.104,.042,.058,.031],
    [.03,1.11,.144,.037,.07,.027],[.173,1.24,.137,.048,.05,.035],
    [.273,1.31,.11,.028,.029,.02],[.358,1.333,.087,.01,.011,.01],
  ],4);

  const packet=letter(body,.142,.093);
  const wax=finish(TONE.brass,.39,.4,TONE.brass,.66);
  add(packet,cut([[-.012,0,0],[-.01,.008,.006],[0,.014,.01],[.011,.007,.005],[.012,0,0]],
    (p,a)=>p.x*=1+.09*Math.cos(a*6),16,1),wax,0,-.008,.011);
  const slips=Array.from({length:3},()=>letter(body,.052,.031));
  const honey=new Color(TONE.amber), jade=new Color(TONE.mint), bronze=new Color(TONE.brass);
  const right=new Vector3(), left=new Vector3();
  let phase=0, gait=0;
  let previous: Frame['mood']='idle';

  return {root,update(frame){
    const {weight:w,reduced,look}=frame;
    const time=reduced?0:frame.time, beat=reduced?0:frame.beat, voice=reduced?.34:frame.voice;
    const away=w.unbound, wait=w['needs-you'], approved=w.approved;
    const arrival=MathUtils.smoothstep(frame.presence,0,1);
    const move=reduced?0:Math.min(1,Math.hypot(frame.travel.x,frame.travel.z)*1.7);
    if(frame.mood!==previous) phase=0;
    previous=frame.mood;
    phase=reduced?1:phase+frame.dt;
    gait+=reduced?0:frame.dt*(2.1+move*6);
    const breath=Math.sin(time*2.2), stride=reduced?0:Math.sin(gait);
    const rollout=MathUtils.smoothstep(phase,.29,1.31)*approved;
    const scale=.76+.24*arrival;
    root.visible=frame.presence>.001;
    figure.scale.setScalar(scale);
    figure.rotation.y=.18-(1-arrival)*Math.PI*1.6*(reduced?0:1)+2.55*away+.08*stride*move;
    const lean=.093+.023*breath-.054*wait-.1*away;
    body.rotation.set(.061*w.thinking-.031*wait,-.16-.23*w.listening+.18*w.speaking, -lean);
    body.position.set(-.063-.93*lean,.006*breath,.015);
    planted(-stride*(move+away*.52),Math.max(0,-stride)*(move+away*.5)*.21,-1);
    lifted(stride*(move+away*.52),Math.max(0,.70-.53*away-.37*move+.044*breath+
      Math.max(0,stride)*(move+away*.48)*.27),-1);

    right.set(.378+.047*wait-.07*away,1.286+.018*breath-.092*w.thinking-.24*away,
      .149+.102*wait+.034*approved);
    left.set(-.387+.191*w.listening+.22*w.thinking+.345*approved+.19*w.speaking+.13*away,
      .963+.565*w.listening+.165*w.thinking+.278*approved+.295*w.speaking-.079*away+
      .024*breath+.035*beat*approved,
      .051-.025*w.listening+.26*w.thinking+.198*approved+.16*w.speaking);
    offer(right);
    gather(left);
    head.rotation.set(-.047+.15*w.thinking+.17*beat*approved+.46*look.pitch,
      .14+.52*look.yaw+.19*w.listening-.26*away,-.078-.17*w.listening,'YXZ');
    faceAction.value=.13+.31*w.listening+.29*move+.28*voice*w.speaking;
    projectionFinish.shared.clock.value=time;
    projectionFinish.shared.dusk.value=frame.night;

    packet.visible=away<.97 && arrival>.32;
    packet.position.copy(right);
    packet.position.x+=.022-.073*rollout;
    packet.position.y+=.06+.026*Math.sin(Math.PI*.67*rollout);
    packet.position.z+=.036+.152*rollout;
    packet.rotation.set(-.12+.24*rollout,-.16+.21*wait,-.11+.11*wait+.14*rollout);
    packet.scale.setScalar((1-.48*away)*(.91+.09*arrival));
    wax.color.copy(bronze).lerp(honey,wait).lerp(jade,approved);
    wax.emissive.copy(wax.color);

    for (const [i,slip] of slips.entries()){
      const cycle=reduced?.23+i*.19:((time*.68+i*.27)%1);
      const strength=w.thinking*Math.sin(Math.PI*cycle);
      slip.visible=strength>.06;
      slip.scale.setScalar(strength);
      slip.position.set(-.37+.54*cycle,1.02+.28*Math.sin(cycle*1.52),.21-.09*Math.sin(cycle*Math.PI));
      slip.rotation.set(cycle*1.8,i*.9+cycle*2.8,-.6+cycle*1.9);
    }

    cloth.emissiveIntensity=.24+.18*frame.night;
    skin.emissiveIntensity=.33+.15*frame.night;
    wave.clock.value=cuff.clock.value=time;
    wave.night.value=cuff.night.value=frame.night;
    wave.opened.value=arrival*(1-.96*away);
    cuff.opened.value=1-.89*away;
    wave.unfolding.value=MathUtils.smoothstep(arrival,0,.9);
    cuff.unfolding.value=MathUtils.smoothstep(arrival,.34,.89);
    wave.attention.value=w.listening;
    wave.phrase.value=w.speaking*(.25+.75*voice);
    cuff.phrase.value=w.speaking*(.55+.45*voice);
  }};
}
