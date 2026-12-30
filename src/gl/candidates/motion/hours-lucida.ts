import {
  Color, DoubleSide, ExtrudeGeometry, Group, MathUtils, Mesh, Path, PlaneGeometry,
  ShaderMaterial, Shape, SphereGeometry, Vector3,
} from 'three';
import { TONE, type Candidate } from '../kit';
import { ink, type Instrument } from './instrument';
import { perform } from './perform';

export function create(): Candidate {
  const sun = new Color(0xffbf63), amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  const light = { value: sun.clone() };
  const sweep = { value: 0 };
  const flash = { value: 0 };
  const archDistance = `
    float arch(vec2 p, float r, float sill, float spring) {
      if (p.y > spring) return abs(length(p - vec2(0., spring)) - r);
      return min(length(vec2(abs(p.x) - r, min(0., p.y-sill))),
                 length(vec2(max(abs(p.x)-r,0.), p.y-sill)));
    }`;

  const card: Instrument = parent => {
    const pivot = new Group();
    parent.add(pivot);
    const outline = new Shape();
    outline.moveTo(-.045,-.061);
    outline.lineTo(.045,-.061);
    outline.lineTo(.045,.061);
    outline.lineTo(-.045,.061);
    outline.closePath();
    const aperture = new Path();
    aperture.moveTo(-.019,-.034);
    aperture.lineTo(-.019,.012);
    aperture.absarc(0,.012,.019,Math.PI,0,true);
    aperture.lineTo(.019,-.034);
    aperture.closePath();
    outline.holes.push(aperture);
    const plate = new ExtrudeGeometry(outline,{
      depth:.0026, bevelThickness:.0013, bevelSize:.0012, bevelSegments:2, curveSegments:24,
    });
    const face = new ShaderMaterial({
      uniforms: { light, sweep, flash },
      vertexShader: `
        varying vec2 p;
        varying vec3 n, eye;
        void main() {
          p=position.xy;
          vec4 view=modelViewMatrix*vec4(position,1.);
          n=normalMatrix*normal;
          eye=-view.xyz;
          gl_Position=projectionMatrix*view;
        }`,
      fragmentShader: `
        uniform vec3 light;
        uniform float sweep, flash;
        varying vec2 p;
        varying vec3 n, eye;
        ${archDistance}
        void main() {
          float hole=arch(p,.019,-.034,.012);
          float edge=min(.045-abs(p.x),.061-abs(p.y));
          float rail=1.-smoothstep(.0005,.0015,abs(edge-.0045));
          float etched=1.-smoothstep(.0004,.0012,abs(hole-.0037));
          float metal=.25+.65*pow(abs(dot(normalize(n),normalize(vec3(-.55,.5,.67)))),4.);
          float grain=.5+.5*sin(p.y*3800.+.55*sin(p.x*690.));
          float sheen=exp(-pow((p.y+.6*p.x-.031*sweep)/.014,2.));
          float rim=pow(1.-clamp(dot(normalize(n),normalize(eye)),0.,1.),2.);
          vec3 c=vec3(.34,.145,.043)*(metal+.07*grain+.39*sheen);
          c+=light*(rail*.34+etched*.17+rim*.1);
          c+=light*exp(-hole*590.)*(.82+1.6*flash*sheen);
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    });
    pivot.add(new Mesh(plate,face));
    const grasp = new Vector3();
    return g => {
      const w = g.weight;
      const hold = 1-w.listening;
      const drift = Math.sin(g.t*1.7)*hold;
      const roll = g.reduced ? .63 : Math.sin(g.t*1.27);
      const speech = w.speaking*(.65*g.voice+.35*g.beat);
      const lift = MathUtils.smoothstep(g.presence,.46,1);
      const beat = g.reduced ? .57 : MathUtils.clamp(g.phase/1.18,0,1);
      const nod = w.approved*Math.sin(Math.PI*beat);
      sweep.value = .31*drift*(1-w.thinking)+w.thinking*roll+.72*speech;
      flash.value = nod;
      light.value.copy(sun).lerp(amber,w['needs-you']).lerp(mint,nod);
      pivot.position.set(
        -.265-.104*w['needs-you']+.036*w.thinking+.032*(1-lift),
        .484+.013*drift-.245*(1-lift)-.219*w.unbound-.048*w.thinking+.018*speech,
        .195+.051*w.thinking+.025*speech-.088*w.unbound,
      );
      pivot.rotation.set(.05+.18*w.thinking*roll-.22*speech, -.14+.69*w.thinking*roll,
        .08-.19*w.thinking+.14*w['needs-you']-.09*speech);
      grasp.set(.018,-.076,-.061).applyEuler(pivot.rotation).add(pivot.position);
      g.left.set(grasp.x,grasp.y+1.03,grasp.z);
      g.right.set(.23+.025*w['needs-you'],.805+.079*w.thinking+.026*speech,.082+.067*w.thinking);
      g.yaw -= .41*w.thinking;
      g.pitch += .12*w.thinking-.09*speech+.21*nod;
    };
  };

  function glass(lens: boolean, reflection: number) {
    return new ShaderMaterial({
      uniforms: { light, sweep, flash, lens:{value:Number(lens)}, reflection:{value:reflection} },
      transparent:true, side:DoubleSide, depthWrite:false,
      vertexShader: `
        varying vec2 glassUV;
        varying vec3 n,eye;
        void main() {
          glassUV=uv;
          vec4 p=modelViewMatrix*vec4(position,1.);
          n=normalMatrix*normal;
          eye=-p.xyz;
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader: `
        uniform vec3 light;
        uniform float sweep, flash, lens, reflection;
        varying vec2 glassUV;
        varying vec3 n, eye;
        ${archDistance}
        void main() {
          vec2 uv=glassUV;
          float facing=abs(dot(normalize(n),normalize(eye)));
          float silver=pow(1.-facing,2.);
          float window=exp(-pow((uv.x+.42*uv.y-.7-.15*sweep)*9.,2.));
          float edge=1.-smoothstep(.015,.045,min(uv.x,1.-uv.x));
          vec2 p=uv-vec2(.53+.12*sweep+.22*lens,.67+.13*sweep-.26*lens);
          p.x*=mix(.83,1.,lens); p.y*=mix(2.8,1.,lens);
          float d=arch(p,mix(.13,.105,lens),-.16,.025);
          float line=exp(-d*d*2600.)*reflection;
          vec3 c=vec3(.91,.66,.38)*(.17+.54*window+.39*silver)+light*(line*(1.45+flash)+edge*.42*(1.-lens));
          float opacity=mix(.28,.035,lens)+.15*window+.15*silver+.78*line+edge*.15*(1.-lens);
          gl_FragColor=vec4(c,clamp(opacity,0.,1.));
          #include <colorspace_fragment>
        }`,
    });
  }

  return perform({
    cut:'blazer', sitter:'index', finish:'slice', anchor:'orbit', slim:true,
    tone:0x92522d, trim:0xffba64, bearing:.16, lean:.20, stride:.10, spacing:.009,
    fittings({body,head}) {
      const collar = new Group();
      body.add(collar);
      for (const side of [-1,1]) {
        const surface = new PlaneGeometry(1,1,16,28);
        const points = surface.attributes.position;
        const uvs = surface.attributes.uv;
        for (let i=0; i<points.count; i++) {
          const u=uvs.getX(i), v=uvs.getY(i);
          const breadth=(.008+.091*Math.sin(Math.PI*v)**.78)
            *(1-.28*MathUtils.smoothstep(v,.72,.78));
          const x=.008+.052*v+.015*Math.sin(Math.PI*v);
          const z=.112+.043*Math.sin(Math.PI*v)-.055*v**6;
          points.setXYZ(i,side*(x+breadth*u),1.142+.342*v-.045*u*Math.sin(Math.PI*v),
            z-.046*u*Math.sin(Math.PI*v)+.013*Math.sin(Math.PI*u)*Math.sin(Math.PI*v));
        }
        surface.computeVertexNormals();
        collar.add(new Mesh(surface,glass(false,side === 1 ? 1 : .28)));
      }
      const lens = glass(true,.48);
      const lensGeometry = new SphereGeometry(1,28,14,0,Math.PI*2,0,Math.PI/2);
      lensGeometry.rotateX(Math.PI/2);
      const uv = lensGeometry.attributes.uv;
      const pos = lensGeometry.attributes.position;
      for (let i=0; i<uv.count; i++) uv.setXY(i,.5+.5*pos.getX(i),.5+.5*pos.getY(i));
      for (const side of [-1,1]) {
        const eye = new Mesh(lensGeometry,lens);
        eye.scale.set(.022,.022,.003);
        eye.position.set(side*.033,.1334,.0965);
        eye.rotation.y=side*.158;
        head.add(eye);
      }
      const button=new Mesh(new SphereGeometry(.007,12,8),ink(0xffb961));
      button.scale.z=.38;
      button.position.set(.012,1.117,.106);
      body.add(button);
      return g => {
        collar.visible=g.presence>.64 && g.weight.unbound<.78;
      };
    },
  },card);
}
