import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage,
  ExtrudeGeometry, Group, Mesh, ShaderMaterial, Shape, SphereGeometry, TorusGeometry, Vector3,
  MathUtils,
} from 'three';
import { finish, TONE, type Candidate } from '../kit';
import { Engraving } from './etch';
import { sculpt } from './sculpt';
import { coiffure } from './locks';
import { perform } from './perform';

const brass = () => finish(TONE.gilt, .33, .61, TONE.brass, .33);
const points = (coordinates: number[][]) => coordinates.map(([x,y,z]) => new Vector3(x,y,z));

function sheet(parent: Group, tail: boolean, material: ShaderMaterial) {
  const rows = 52, columns = 12;
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array((rows+1)*(columns+1)*3),3);
  position.setUsage(DynamicDrawUsage);
  const uv = [], indices = [];
  for (let i=0; i<=rows; i++) for (let j=0; j<=columns; j++) {
    uv.push(i/rows,j/columns);
    if (i===rows || j===columns) continue;
    const a=i*(columns+1)+j, b=a+columns+1;
    indices.push(a,b,a+1,a+1,b,b+1);
  }
  geometry.setAttribute('position',position);
  geometry.setAttribute('uv',new BufferAttribute(new Float32Array(uv),2));
  geometry.setIndex(indices);
  const mesh = new Mesh(geometry,material);
  mesh.frustumCulled=false;
  parent.add(mesh);

  // Both sheets pinch at the clasp. One breaks toward the palm while the
  // other drops behind the back and opens into a weighted cloak hem.
  const curve = new CatmullRomCurve3(points(tail
    ? [[-.145,.381,-.025],[-.235,.27,-.119],[-.275,.053,-.211],[-.315,-.23,-.236],[-.225,-.46,-.25],[-.073,-.66,-.181]]
    : [[-.145,.381,-.025],[-.181,.535,-.142],[-.115,.693,-.116],[.087,.735,-.084],[.305,.659,.012],[.397,.482,.104],[.365,.305,.194],[.345,.214,.237]]));
  const origin = curve.points[0];
  const end = curve.points[curve.points.length-1].clone();
  const p = new Vector3();
  const spine = Array.from({length:rows+1},(_,i)=>curve.getPoint(i/rows));
  const across = spine.map((_,i)=>{
    const tangent = spine[Math.min(rows,i+1)].clone().sub(spine[Math.max(0,i-1)]);
    return new Vector3(tangent.y,-tangent.x,tail ? -.32*tangent.length():0).normalize();
  });

  function sample(u: number, t: number, fold: number, hand: Vector3, pulse: number, target: Vector3) {
    const i=Math.min(rows-1,Math.floor(u*rows));
    target.copy(spine[i]).lerp(spine[i+1],u*rows-i);
    const tip=MathUtils.smoothstep(u,.46,1);
    if (!tail) target.addScaledVector(hand,tip).addScaledVector(end,-tip);
    target.x += .014*Math.sin(3*t-13*u)*Math.sin(Math.PI*u);
    target.z += (.02*Math.sin(2*t-11*u)+.036*pulse*Math.sin(19*u-7*t))*Math.sin(Math.PI*u);
    target.x=MathUtils.lerp(target.x,origin.x+.047*Math.sin(u*5),fold);
    target.y=MathUtils.lerp(target.y,origin.y-.91*u,fold);
    target.z=MathUtils.lerp(target.z,-.035-.16*Math.sin(u*1.75),fold);
    return target;
  }

  return {
    sample,
    update(t: number, fold: number, hand: Vector3, pulse: number) {
      for (let i=0; i<=rows; i++) {
        const u=i/rows;
        sample(u,t,fold,hand,pulse,p);
        const normal=across[i];
        const width=(.009+(tail?.174:.102)*Math.pow(Math.sin(Math.PI*u),.85))*(1-.76*fold);
        for (let j=0; j<=columns; j++) {
          const v=2*j/columns-1;
          const w=v*width*(1+.12*Math.sin(19*u+3*v-t*2));
          const roll=width*(.68*v*v+.15*Math.sin(v*11+16*u-t*3));
          position.setXYZ(i*(columns+1)+j,p.x+w*MathUtils.lerp(normal.x,1,fold),
            p.y+w*normal.y*(1-fold),p.z+roll+w*normal.z);
        }
      }
      position.needsUpdate=true;
    },
  };
}

function pearl() {
  return new ShaderMaterial({
    side:DoubleSide, transparent:true, depthWrite:false,
    uniforms:{ clock:{value:0}, flash:{value:0}, dusk:{value:0} },
    vertexShader:`
      varying vec2 flow;
      varying vec3 eye;
      void main(){
        flow=uv;
        vec4 p=modelViewMatrix*vec4(position,1.);
        eye=p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 flow;
      varying vec3 eye;
      uniform float clock,flash,dusk;
      void main(){
        vec3 n=normalize(cross(dFdx(eye),dFdy(eye)));
        float rim=pow(1.-clamp(abs(dot(n,normalize(eye))),0.,1.),2.);
        float twist=flow.y+.034*sin(flow.x*38.-clock*2.)+.012*sin(flow.x*89.+flow.y*12.);
        float filament=pow(.5+.5*sin(twist*56.+2.4*sin(flow.x*13.)),13.);
        float edge=smoothstep(.42,.5,abs(flow.y-.5));
        float spec=pow(abs(dot(n,normalize(vec3(-.36,.64,.68)))),20.);
        float ripple=pow(.5+.5*sin(flow.x*29.-clock*8.),9.)*flash;
        vec3 color=mix(vec3(.25,.14,.29),vec3(.67,.56,.71),.55+.42*sin(twist*18.+rim*2.));
        color += (rim*.28+spec*.57+edge*.38+filament*.29+ripple*.43)*vec3(1.,.88,.74);
        color+=dusk*vec3(.09,.105,.16);
        gl_FragColor=vec4(color,.4+.39*max(rim,edge)+.16*filament);
        #include <colorspace_fragment>
      }`,
  });
}

function keys(metal: ReturnType<typeof brass>) {
  const pair = new Group();
  const loop = new Mesh(new TorusGeometry(.015,.0021,8,28),metal);
  pair.add(loop);
  const outline=new Shape();
  outline.moveTo(-.013,0);
  outline.quadraticCurveTo(-.02,.022,0,.024);
  outline.quadraticCurveTo(.02,.022,.013,0);
  outline.lineTo(.005,-.006);
  outline.lineTo(.005,-.042);
  outline.lineTo(.012,-.042);
  outline.lineTo(.012,-.049);
  outline.lineTo(.005,-.049);
  outline.lineTo(.005,-.056);
  outline.lineTo(-.005,-.056);
  outline.lineTo(-.005,-.006);
  outline.closePath();
  const blank=new ExtrudeGeometry(outline,{depth:.003,bevelThickness:.001,bevelSize:.001,bevelSegments:2});
  for(const side of [-1,1]){
    const key=new Mesh(blank,metal);
    key.position.set(side*.009,-.023,side*.008);
    key.rotation.set(.11*side,.43*side,.33*side);
    key.scale.setScalar(side===1?.81:1);
    pair.add(key);
  }
  return pair;
}

export function create(): Candidate {
  const metal=brass();
  return perform({
    balance: -0.67,
    sitter:'murmuration', cut:'split', finish:'silk', anchor:'orbit', hip:true, bearing:.25,
    stride:.129, scale:.955, tone:0x57253e, trim:0xe7bfa8,
    headpiece(head,finish) {
      const pen=new Engraving();
      const bust=sculpt('murmuration',pen);
      coiffure('atrium',bust,pen);
      const expression=pen.mount(head,finish,3,false);
      return g=>{ expression.value=.54*g.weight.thinking+.3*g.weight.listening; };
    },
    fittings({body,head,figure,finish: projection}) {
      const velvet=finish(0x3b172b,.89,.06,0x461832,.31);
      const piping=finish(0x6d3a53,.76,.07,0x552b41,.3);
      const skin=finish(0x7b4833,.67,.02,0x49291f,.46);
      function dress(node: Group) {
        for(const part of node.children) if(part instanceof Mesh){
          if(part.material===projection.cloth || part.material===projection.hair) part.material=velvet;
          else if(part.material===projection.hem || part.material===projection.edge) part.material=piping;
          else if(part.material===projection.face) part.material=skin;
        }
      }
      dress(body);
      dress(figure);
      const boot=finish(0x281820,.55,.08,0x35212a,.27);
      for(const part of figure.children) if(part instanceof Mesh && part.material===skin) part.material=boot;
      const portrait=head.children[0];
      if(portrait instanceof Mesh && portrait.material instanceof ShaderMaterial){
        const shader=portrait.material;
        shader.fragmentShader=shader.fragmentShader
          .replace('vec3 tint = mix(mix(gold,vec3(1.,.29,.042),.76),mix(body,vec3(.38,.42,1.),.47),deep);',
            'vec3 tint = vec3(.59,.246,.136);')
          .replace('vec3 glint = mix(straw, vec3(.69,.8,1.),deep*.78);','vec3 glint = vec3(.27,.15,.12);')
          .replace('float edge = .175*grazing + 1.73*rim;', 'float edge = .11*grazing + .31*rim;')
          .replace('glint*line*','glint*line*.11*')
          .replace('pearl*(.4+.6*access)*pow(1.-facing,12.)','pearl*.16*access*pow(1.-facing,12.)')
          .replace('hair = mix(c, hair*vec3(1.17,.99,.72),.15+.77*crop);','hair = mix(c, hair*.21,.13+.86*crop);');
      }
      for(const child of body.children) if(child instanceof Group && child.position.y===0 && child.children.length) dress(child);
      const clasp=new Mesh(new SphereGeometry(.026,24,12),metal);
      clasp.position.set(-.153,1.414,.086);
      clasp.scale.set(1,1,.43);
      body.add(clasp);
    },
  }, root=>{
    const material=pearl();
    const cape=sheet(root,true,material), curl=sheet(root,false,material);
    const charm=keys(metal);
    const beadMaterial=finish(TONE.amber,.19,.04,TONE.amber,.7);
    beadMaterial.transparent=true;
    beadMaterial.depthWrite=false;
    const bead=new Mesh(new SphereGeometry(.055,24,16),beadMaterial);
    root.add(charm,bead);
    const paper=new BufferGeometry();
    paper.setAttribute('position',new BufferAttribute(new Float32Array([
      -.041,.002,0, .044,.013,0, -.013,.005,.013, -.02,-.024,-.006,
    ]),3));
    paper.setIndex([0,1,2,2,1,3,0,2,3]);
    paper.computeVertexNormals();
    const paperMaterial=finish(0xffead7,.78,.05,0xe3c6a2,.28);
    paperMaterial.side=DoubleSide;
    const plane=new Mesh(paper,paperMaterial);
    const spectacles=new Group();
    const bronze=finish(TONE.bronze,.35,.55,TONE.brass,.21);
    const lens=new TorusGeometry(.021,.0026,8,24);
    for(const side of [-1,1]){
      const frame=new Mesh(lens,bronze);
      frame.scale.y=.75;
      frame.position.x=side*.023;
      spectacles.add(frame);
    }
    root.add(plane,spectacles);
    const tip=new Vector3(), transit=new Vector3(), restingHand=new Vector3(.258,.819,.054);
    const amber=new Color(TONE.amber), mint=new Color(TONE.mint);
    return g=>{
      const w=g.weight, wait=w['needs-you'], approve=w.approved;
      const circle=g.t*2;
      g.right.set(.339+.072*wait+.035*w.thinking*Math.cos(circle)-.167*w.listening,
        1.175+.078*w.speaking+.305*w.listening+.07*wait+.036*w.thinking*Math.sin(circle),
        .22+.16*wait-.18*w.listening+.035*w.speaking);
      g.right.lerp(restingHand,w.unbound);
      g.left.set(-.188-.106*(1-w.idle),1.035-.185*(1-w.idle),.073+.055*w.thinking);
      g.yaw=.31+.35*wait;
      g.pitch=.12+.09*w.thinking-.23*w.speaking+.22*g.beat*approve;
      tip.copy(g.right).sub(root.position);
      tip.y+=.08+.033*wait;
      tip.z+=.023;
      const fold=Math.max(w.unbound,1-MathUtils.smoothstep(g.presence,.48,.96));
      const pulse=g.voice+.26*g.beat;
      material.uniforms.clock.value=g.t;
      material.uniforms.flash.value=pulse;
      material.uniforms.dusk.value=g.night;
      cape.update(g.t,fold,tip,pulse);
      curl.update(g.t,fold,tip,pulse);
      const orbit=w.thinking*Math.sin(circle);
      curl.sample(.91-.23*orbit,g.t,fold,tip,pulse,transit);
      const release=g.reduced?1:MathUtils.smoothstep(g.phase,.22,.78);
      charm.position.copy(transit).lerp(tip,Math.max(wait,approve));
      charm.position.y+=.031*wait-.036*approve*release;
      charm.rotation.set(.14+.37*approve*release,.31*Math.sin(g.t*1.7)*(1-wait),-.12+.24*orbit+.85*approve*release);
      bead.position.copy(charm.position);
      bead.position.y-=.016;
      bead.scale.set(1,1.25,1);
      beadMaterial.color.copy(amber).lerp(mint,approve);
      beadMaterial.emissive.copy(beadMaterial.color);
      beadMaterial.opacity=.31*wait+.24*approve*(1-release);
      bead.visible=beadMaterial.opacity>.012;
      curl.sample(.49+.17*orbit,g.t,fold,tip,pulse,plane.position);
      curl.sample(.66+.13*orbit,g.t,fold,tip,pulse,spectacles.position);
      plane.rotation.set(.36,.7*g.t,-.36+orbit);
      spectacles.rotation.set(.22,g.t*.63,-.38-orbit);
      plane.scale.setScalar(1-.65*(wait+approve));
      spectacles.scale.copy(plane.scale);
      charm.visible=fold<.77;
      plane.visible=spectacles.visible=fold<.46;
    };
  });
}
