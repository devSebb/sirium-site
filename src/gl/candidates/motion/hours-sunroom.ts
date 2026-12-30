import {
  BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, InstancedMesh,
  Matrix4, Mesh, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { finish as metal, TONE, type Candidate } from '../kit';
import { Engraving, Hair } from './etch';
import { add, cut, piping, pi } from './form';
import { ring } from './instrument';
import { coiffure } from './locks';
import { perform } from './perform';
import { sculpt } from './sculpt';

const radius = .087;
const latitude = 40 * pi / 180;
const foot = -.023;
const run = .052;
const rise = run * Math.tan(latitude);
const touch = new Vector3(-.026,.143,.018);

export function create(): Candidate {
  const reflection = {value: 0};
  const sweep = {value: 0};
  const brass = metal(TONE.brass,.33,.72,TONE.bronze,.42);
  let hand!: Group;
  let dial!: Group;
  let azimuth = 0;
  const candidate = perform({
    cut: 'blazer', sitter: 'baton', finish: 'slice', anchor: 'orbit',
    spacing: .013, slim: true, hip: true, bearing: .24, tone: TONE.bronze, trim: TONE.light,
    headpiece(head, finish) {
      const pen = new Engraving();
      const bust = sculpt('baton',pen);
      coiffure('baton',bust,pen);
      for (let i=0; i<12; i++) {
        const points: [number,number,number][] = [];
        for (let j=0; j<=22; j++) {
          const u=j/22, curl=u*(14+i*.34)+i*.71;
          points.push([
            -25-73*Math.sin(u*2.4)-i*1.15+(4+9*u)*Math.sin(curl),
            246-u*(151+6*i)+(4+5*u)*Math.cos(curl),
            49-i*7+u*(30+i*.9)+(3+7*u)*Math.cos(curl+.6),
          ]);
        }
        pen.stroke(Hair,points,6.6,4.6,.5,[-1,.3,.5],25);
      }
      const action = pen.mount(head,finish,0,false);
      const mesh = head.children[0] as Mesh<BufferGeometry,ShaderMaterial>;
      mesh.material.uniforms.reflection = reflection;
      mesh.material.uniforms.sweep = sweep;
      mesh.material.fragmentShader = 'uniform float reflection, sweep;\n' + mesh.material.fragmentShader.replace(
        'gl_FragColor =',
        `float band = exp(-pow((p.x-.55*(p.y-116.)-sweep)/6.5,2.));
         float cheek = smoothstep(26.,57.,p.z)*smoothstep(66.,88.,p.y)*(1.-smoothstep(147.,172.,p.y));
         if (kind < .5) c += vec3(1.,.55,.14)*band*cheek*reflection;
         gl_FragColor =`,
      );
      return g => { action.value = .3*g.weight.thinking; };
    },
    fittings({body,finish}) {
      hand = body.children.filter((child): child is Group => child instanceof Group)[2];
      hand.clear();
      add(hand,cut([[-.011,.013,.013],[.018,.023,.016],[.048,.03,.018],[.078,.028,.016],[.085,.015,.009],[.09,0,0]],undefined,24),finish.face);
      add(hand,cut([[.064,.009,.01,.006,-.022],[.083,.009,.009,.018,-.026],
        [.111,.007,.007,.016,-.029],[.133,.006,.006,.017,-.027],
        [touch.y,0,0,touch.z,touch.x]],undefined,16),finish.face);
      for (let i=0; i<3; i++) {
        const x=-.007+i*.015, y=.075-i*.006;
        piping(hand,finish.face,.008,[x,y,0],[x,y+.014,.014],[x-.005,y+.006,.026],[x-.008,y-.012,.024]);
      }
      piping(hand,finish.face,.01,[-.018,.025,.006],[-.038,.048,.012],[-.036,.064,.024],[-.016,.068,.031]);

      add(body,cut([[.736,.193,.146,-.012],[.745,.194,.146,-.012],
        [.84,.188,.141,-.012],[.927,.184,.143,-.007],[1.022,.151,.109,-.009]],
      (p,a) => {
        const hem = Math.max(0,1-(p.y-.736)*5);
        p.z += hem*.015*Math.cos(a*3);
        p.y += hem*.029*Math.exp(-24*(Math.abs(a-pi)-pi)**2);
      },56,4),finish.cloth);
      const collarFinish=finish.cloth.clone();
      collarFinish.side=DoubleSide;
      collarFinish.uniforms={...finish.cloth.uniforms,reflection,sweep};
      collarFinish.fragmentShader='uniform float reflection, sweep;\n'+collarFinish.fragmentShader.replace(
        'gl_FragColor=',
        `float seam=objectPoint.x-.42*(objectPoint.y-1.49)-.0008*sweep;
         c+=vec3(1.,.57,.18)*.72*reflection*exp(-seam*seam/.000082)*smoothstep(.007,.055,objectPoint.z);
         gl_FragColor=`,
      );
      add(body,cut([[1.46,.082,.069,-.011],[1.482,.072,.061,-.009],
        [1.548,.083,.076,-.014]],(p,a) => {
        p.y -= .045*Math.max(0,Math.cos(a))**7;
      },56,4),collarFinish);
      const studs = new InstancedMesh(new SphereGeometry(.0065,12,8),brass,8);
      const transform = new Matrix4();
      for (let i=0; i<8; i++) {
        const row=Math.floor(i/2);
        transform.makeScale(1,1,.53).setPosition(i%2 ? .051 : -.051,1.284-row*.099,[.138,.119,.109,.121][row]);
        studs.setMatrixAt(i,transform);
      }
      body.add(studs);
    },
  }, prop => {
    dial = new Group();
    prop.add(dial);
    add(dial,cut([[0,0,0],[0,.024,.024],[.002,.075,.075],[.004,radius,radius],
      [.008,radius,radius],[.009,.083,.083],[.009,.001,.001]],undefined,80,1),brass);
    const rim = ring(radius,.00155,TONE.light);
    rim.position.y=.008;
    dial.add(rim);
    const glint = ring(radius+.001,.0021,TONE.mint,.30);
    glint.position.y=.009;
    glint.rotation.order='YXZ';
    glint.material.transparent=true;
    dial.add(glint);

    const blade = new BufferGeometry();
    blade.setAttribute('position',new Float32BufferAttribute([0,.009,foot,0,.009,foot+run,0,.009+rise,foot+run],3));
    blade.computeVertexNormals();
    const bladeFinish=brass.clone();
    bladeFinish.side=DoubleSide;
    add(dial,blade,bladeFinish);

    const hour = {value: 0};
    const face = new ShaderMaterial({
      uniforms:{hour},
      vertexShader: `
        varying vec2 plate;
        void main(){
          plate=position.xz;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        varying vec2 plate;
        uniform float hour;
        void main(){
          vec2 p=plate-vec2(0.,${foot});
          float lat=${latitude};
          float angle=atan(p.x,p.y);
          float hours=atan(sin(angle),sin(lat)*cos(angle))*3.8197186;
          float ticks=1.-smoothstep(.022,.082,abs(fract(hours+.5)-.5));
          float r=length(plate);
          float chapter=ticks*smoothstep(.062,.066,r)*(1.-smoothstep(.080,.082,r));
          float ruled=(1.-smoothstep(.0004,.0012,abs(r-.064)))+(1.-smoothstep(.0004,.0012,abs(r-.081)));
          vec3 sun=vec3(sin(hour),cos(lat)*cos(hour),-sin(lat)*cos(hour));
          // Trace from the brass towards the sun. The gnomon is a triangle in x=0.
          vec2 zHeight=vec2(p.y,0.)-p.x*sun.zy/(sun.x+(sun.x<0.?-.0001:.0001));
          float shadow=step(0.,zHeight.y)*step(zHeight.x,${run})*
            smoothstep(-.0009,.0009,zHeight.x*tan(lat)-zHeight.y);
          vec3 c=mix(vec3(.22,.105,.029),vec3(.63,.36,.104),.45+.23*sin(76.*r+angle)+.17*cos(angle+.3));
          c+=vec3(.8,.53,.22)*(.51*chapter+.21*ruled);
          gl_FragColor=vec4(c*(1.-.83*shadow),1.);
          #include <colorspace_fragment>
        }`,
    });
    add(dial,new CylinderGeometry(.083,.083,.0002,80,1),face,0,.0092,0);

    return g => {
      const w=g.weight;
      const waiting=w['needs-you'], leaving=w.unbound;
      const breath=Math.sin(g.t*1.79+.5);
      const arriving=1-g.presence;
      g.right.set(.305+.104*waiting-.084*leaving-.031*w.listening,
        1.309+.008*breath-.078*arriving-.145*leaving+.022*w.thinking+.039*(g.voice+g.beat*w.speaking),
        .217+.018*breath+.023*w.thinking-.039*waiting-.049*leaving);
      azimuth=.23+.19*Math.sin(g.t*.88)*(1-w.listening)+w.thinking*(.51+.31*Math.sin(g.t*.71))-.41*leaving;
      hour.value=.32+azimuth;
      sweep.value=32+86*(azimuth-.23)+8*breath;
      reflection.value=(.79+.21*breath)*(1-leaving)*g.presence;
      rim.material.color.setHex(waiting>.45 ? TONE.amber : TONE.light);
      glint.visible=w.approved>.15 && (g.reduced || g.phase<1.8);
      glint.rotation.y=-g.phase*2*pi/1.8;
      glint.material.opacity=w.approved*(g.reduced?.75:Math.max(0,1-g.phase/1.8));
      g.yaw=.22+.42*w.thinking+.20*waiting;
      g.pitch=.015+.23*w.thinking-.04*w.listening+.05*leaving;
    };
  });
  const contact = new Vector3();
  const update = candidate.update;
  return {root:candidate.root,update(frame) {
    update(frame);
    hand.rotation.set(.11-.14*frame.weight.thinking, -.22, -.13+.18*frame.weight['needs-you']);
    contact.copy(touch).applyQuaternion(hand.quaternion).add(hand.position);
    dial.position.copy(contact).sub(dial.parent!.position).divideScalar(dial.parent!.scale.x);
    dial.rotation.y=azimuth;
    dial.rotation.x=.06*(1-frame.weight.listening);
  }};
}
