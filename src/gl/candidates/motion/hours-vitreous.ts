import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group,
  MathUtils, Mesh, NormalBlending, ShaderMaterial,
} from 'three';
import type { Candidate } from '../kit';
import { Engraving } from './etch';
import type { Point } from './etch';
import { coiffure } from './locks';
import { perform } from './perform';
import { sculpt } from './sculpt';

function ribbon(rows: number, sample: (u: number, v: number) => Point) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const u = i / rows;
    for (const v of [0, 1]) {
      positions.push(...sample(u, v));
      uv.push(u, v);
    }
    const a = i * 2;
    if (i < rows) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geometry = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('uv', new Float32BufferAttribute(uv, 2))
    .setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function dispersion(glass = false) {
  return new ShaderMaterial({
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: glass ? NormalBlending : AdditiveBlending,
    uniforms: {
      center: { value: .5 }, strength: { value: 0 }, width: { value: .2 },
      amber: { value: 0 }, mint: { value: 0 },
    },
    vertexShader: `
      varying vec2 st;
      varying vec3 eye, facet;
      void main() {
        st = uv;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        eye = -p.xyz;
        facet = normalMatrix * normal;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec2 st;
      varying vec3 eye, facet;
      uniform float center, strength, width, amber, mint;
      void main() {
        float v = st.y + .13 * sin(6.283 * st.x);
        vec3 spectrum = clamp(1.52 - abs(3.4 * v - vec3(.58,1.62,2.68)), 0., 1.);
        spectrum += vec3(.48,.04,1.) * smoothstep(.70,1.,v);
        spectrum = mix(spectrum, vec3(1.,.34,.045), amber);
        spectrum = mix(spectrum, vec3(.29,1.,.68), mint);
        float envelope = exp(-pow((st.x-center)/width,2.));
        float band = strength * envelope * smoothstep(0.,.23,st.y) * (1.-smoothstep(.72,1.,st.y));
        ${glass ? `
          vec3 n = normalize(facet), view = normalize(eye);
          float grazing = pow(1.-abs(dot(n,view)),2.);
          vec3 reflected = reflect(-view,n);
          float angle = reflected.x + .62*reflected.y;
          float window = exp(-75.*pow(angle-.22,2.)) + .35*exp(-160.*pow(angle+.39,2.));
          float edge = 1.-smoothstep(.009,.047,min(min(st.x,1.-st.x),min(st.y,1.-st.y)));
          vec3 surface = vec3(.21,.013,.051) + vec3(.14,.19,.29)*grazing;
          surface += vec3(.78,.69,.89)*(.59*window + .62*edge);
          gl_FragColor = vec4(surface + 1.4*spectrum*band, min(.92,.39+.25*grazing+.40*edge+.35*band));
        ` : `
          gl_FragColor = vec4(spectrum, band);
        `}
        #include <colorspace_fragment>
      }`,
  });
}

function foldedLapel(side: number, body: Group, material: ShaderMaterial) {
  const hinge = new Group();
  hinge.position.set(side * .075, 1.452, .035);
  body.add(hinge);
  const rim: Point[] = [
    [-.029,-.272,.103], [.114,-.083,.122], [.077,-.072,.108],
    [.169,-.023,.030], [.142,.016,-.045], [.055,.012,-.10],
    [-.024,.066,-.051], [-.025,.013,.031],
  ];
  const keel: Point = [.009,-.062,.103];
  const positions: number[] = [], uv: number[] = [];
  for (let i = 0; i < rim.length; i++) {
    const next = rim[(i + 1) % rim.length];
    for (const [x,y,z] of [keel, rim[i], next]) positions.push(x * side,y,z);
    uv.push(.47,.53, 0,0, 1,1);
  }
  const geometry = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  hinge.add(new Mesh(geometry, material));
  return hinge;
}

export function create(): Candidate {
  const jaw = dispersion();
  const floor = dispersion();
  const lapels = [dispersion(true), dispersion(true)];
  const actor = perform({
    balance: 0.86,
    cut: 'blazer', sitter: 'atrium', finish: 'glass', anchor: 'orbit',
    tone: 0x982444, trim: 0xffb593, stride: .113, bearing: .28, lean: -.15,
    headpiece(head, finish) {
      const pen = new Engraving();
      const bust = sculpt('atrium', pen);
      coiffure('atrium', bust, pen);
      const portraitFinish = { ...finish, shared: { ...finish.shared, deep: { value: .17 },
        gold: { value: new Color(0xffbd78) } } };
      const expression = pen.mount(head, portraitFinish, 5, false);
      const trace = ribbon(48, (u, v) => {
        const angle = (u - .5) * 3.8;
        const height = 40 + 23 * Math.abs(Math.sin(angle)) + (v - .5) * 14;
        const [x, y, z] = bust.skull(angle, height);
        return [
          (x + 1.1 * Math.sin(angle)) * .001,
          (y - (pen.stretch - 1) * (138 - y)) * .001,
          ((z < 0 ? z * .806 : z) + 1.3 * Math.cos(angle)) * .001,
        ];
      });
      head.add(new Mesh(trace, jaw));
      return g => { expression.value = g.weight.thinking + .58 * g.weight['needs-you']; };
    },
    fittings({ body, finish }) {
      finish.cloth.fragmentShader = finish.cloth.fragmentShader.replace('if (!gl_FrontFacing) c *= .57;', `
          float panel = dot(n,normalize(vec3(-.66,.23,.72))) + .13*p.y;
          float caustic = exp(-94.*pow(abs(panel-.57),2.));
          c *= vec3(2.3,.62,.92);
          c += caustic * (.3+.32*fres) * mix(vec3(.31,.09,.08),vec3(.37,.2,.64),.5+.5*sin(panel*82.));
          if (!gl_FrontFacing) c *= .57;`);
      const left = foldedLapel(-1, body, lapels[0]);
      const right = foldedLapel(1, body, lapels[1]);
      return g => {
        const wait = g.weight['needs-you'];
        left.rotation.y = -.04 * Math.sin(g.t * 1.6) + .12 * g.weight.thinking;
        right.rotation.y = .045 * Math.sin(g.t * 1.6) - .26 * wait;
        right.rotation.z = .075 * wait;
        const entry = MathUtils.smoothstep(g.presence, .37, .76);
        left.visible = right.visible = entry > .03 && g.weight.unbound < .63;
        const dance = .5 + .5 * Math.sin(g.t * 1.6 - .37);
        const flash = g.weight.approved * (g.reduced ? .54 : g.beat);
        const thinking = g.weight.thinking;
        for (let i = 0; i < lapels.length; i++) {
          const light = lapels[i].uniforms;
          const sweep = i === 0 ? dance : 1 - dance;
          light.center.value = MathUtils.lerp(.16 + .68 * sweep, .48, thinking);
          light.width.value = .11 + .13 * thinking + .10 * flash;
          light.strength.value = entry * (.29 + .26 * sweep + .30 * g.voice + .65 * flash);
          light.amber.value = wait;
          light.mint.value = flash;
        }
        jaw.uniforms.center.value = .48 + .24 * g.look.yaw + .2 * (dance - .5) * g.weight.idle;
        jaw.uniforms.width.value = .20 + .22 * g.weight.listening + .18 * flash;
        jaw.uniforms.strength.value = entry * (.66 * g.weight.listening + .34 * thinking +
          .47 * g.voice + .34 * dance ** 5 * g.weight.idle + .74 * flash);
        jaw.uniforms.amber.value = wait;
        jaw.uniforms.mint.value = flash;
      };
    },
  }, () => g => {
    const { idle, listening, thinking, speaking, approved, unbound } = g.weight;
    const wait = g.weight['needs-you'];
    const arrive = 1 - g.presence;
    const hold = .71 * idle + .84 * thinking + .58 * listening + .83 * wait;
    g.right.set(
      .245 - .10 * hold - .04 * thinking,
      .81 + .45 * hold + .13 * wait + .24 * speaking,
      .06 + .14 * hold + .08 * speaking,
    );
    g.left.x += -.15 * wait - .092 * arrive - .085 * speaking;
    g.left.y += .17 * wait + .18 * arrive + .13 * speaking + .065 * listening;
    g.left.z += .14 * wait + .11 * speaking - .13 * unbound;
    g.yaw += .34 * wait - .22 * unbound - .22 * arrive;
    g.pitch += .095 * thinking - .085 * speaking * g.voice + .10 * approved * g.beat;
  });

  const caustic = new Mesh(ribbon(64, (u, v) => {
    const angle = -.93 + 2.35 * u;
    const radius = .235 + .30 * u + (v - .5) * (.025 + .065 * u);
    return [Math.sin(angle) * radius, .014, Math.cos(angle) * radius];
  }), floor);
  caustic.renderOrder = 2;
  actor.root.add(caustic);
  return {
    root: actor.root,
    update(f) {
      actor.update(f);
      const t = f.reduced ? 0 : f.time;
      const w = f.weight;
      const wait = w['needs-you'];
      const flash = w.approved * (f.reduced ? .54 : f.beat);
      const sweep = .5 + .5 * Math.sin(t * 1.6 - .37);
      const entry = MathUtils.smoothstep(f.presence, 0, 1);
      caustic.rotation.y = -.55 + .67 * sweep + .58 * wait - .7 * w.unbound - .84 * (1-entry);
      floor.uniforms.center.value = .22 + .56 * (1-sweep) + .35 * w.unbound + .3 * (1-entry);
      floor.uniforms.width.value = .21 + .14 * wait + .12 * flash;
      floor.uniforms.strength.value = entry * (.43 + .53 * (1-sweep) * w.idle +
        .51 * wait + .55 * flash + .8 * (1-entry)) *
        (1 - .67 * w.listening - .82 * w.unbound);
      floor.uniforms.amber.value = wait;
      floor.uniforms.mint.value = flash;
    },
  };
}
