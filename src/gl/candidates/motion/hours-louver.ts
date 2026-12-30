import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  Group, InstancedMesh, MathUtils, Mesh, Object3D, PlaneGeometry, ShaderMaterial,
  SphereGeometry, Vector3,
} from 'three';
import { finish, TONE, type Candidate, type Frame } from '../kit';
import { Engraving } from './etch';
import { piping } from './form';
import { perform } from './perform';
import { sculpt, type Bust } from './sculpt';
import type { Finish } from './projection';

const count = 6;
const gold = new Color(TONE.gilt);
const amber = new Color(TONE.amber);
const mint = new Color(TONE.mint);

function silverBob({ skull, height }: Bust, finish: Finish) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const sections = 96, rows = 28;
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    for (let i = 0; i <= sections; i++) {
      const u = i / sections;
      const azimuth = (2 * u - 1) * Math.PI;
      const fringe = MathUtils.smoothstep(Math.cos(azimuth + .14), .14, .90);
      const hairline = 56 + 133 * fringe + 16 * fringe * Math.sin(2 * azimuth + .35);
      const theta = v * Math.PI / 2;
      const a = azimuth - .52 * Math.sin(v * Math.PI);
      const y = MathUtils.lerp(hairline, height, Math.sin(theta));
      const [x, , z] = skull(a, y);
      const swing = (1 - fringe) * (1 - v) ** 2;
      const sweep = Math.sin(azimuth * 2 + .8) * Math.sin(Math.PI * v);
      const volume = (9 + 26 * swing + 3 * Math.cos(azimuth * 17 + v * 5)) * Math.cos(theta);
      const wide = x * (1 + .48 * swing) + volume * Math.sin(a) - 7 * sweep;
      const depth = z + volume * Math.cos(a) - 10 * swing;
      const lift = 8 * Math.sin(theta) + 13 * Math.max(0, sweep);
      positions.push(wide * .001, (y + lift) * .001, depth * .001);
      uv.push(u, v);
      if (i < sections && j < rows) {
        const k = j * (sections + 1) + i;
        const next = k + sections + 1;
        indices.push(k, k + 1, next, k + 1, next + 1, next);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new Mesh(geometry, new ShaderMaterial({
    side: DoubleSide,
    uniforms: { toRig: finish.shared.toRig, top: finish.shared.top },
    vertexShader: `
      uniform mat4 toRig;
      varying float level;
      varying vec2 lock;
      varying vec3 n, eye;
      void main() {
        lock = uv;
        level = (toRig * modelMatrix * vec4(position,1.)).y;
        n = normalMatrix * normal;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform float top;
      varying float level;
      varying vec2 lock;
      varying vec3 n, eye;
      void main() {
        if (level > top) discard;
        vec3 normal = normalize(n) * (gl_FrontFacing ? 1. : -1.);
        float diffuse = max(0., dot(normal, normalize(vec3(-.62,.75,.48))));
        float rim = pow(1. - abs(dot(normal,normalize(eye))), 2.5);
        float phase = lock.x * 151. + .22 * sin(lock.y * 8. + lock.x * 20.);
        float fibres = (.5 + .5 * cos(6.28318 * phase)) * (1. - smoothstep(.20,.80,fwidth(phase)));
        float wave = .5 + .5 * cos(110. * lock.x + 3.7 * lock.y);
        vec3 color = vec3(.135,.145,.165) + vec3(.31,.32,.34) * diffuse;
        color += vec3(.54,.56,.59) * (rim * .42 + fibres * (.12 + .22 * diffuse));
        color *= .76 + .24 * wave;
        color += vec3(.22,.14,.08) * pow(max(0., dot(normal,normalize(vec3(.7,.2,.55)))), 6.);
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  }));
}

/** The closed, rolled section has a raised bead on each long edge. */
function bladeGeometry() {
  const positions: number[] = [], uv: number[] = [], index: number[] = [];
  const length = 26, section = 16;
  for (let i = 0; i <= length; i++) {
    const u = i / length;
    const width = MathUtils.lerp(.009, .017, MathUtils.smoothstep(u, 0, .47))
      * (1 - .99 * MathUtils.smoothstep(u, .87, 1));
    for (let j = 0; j <= section; j++) {
      const a = j / section * Math.PI * 2;
      const cross = Math.cos(a);
      const camber = .007 * cross * cross + .0017 * Math.sin(a);
      positions.push(u, width * cross + .015 * u * u, camber + .023 * u * u);
      uv.push(u, cross);
      if (i < length && j < section) {
        const k = i * (section + 1) + j;
        index.push(k, k + 1, k + section + 1, k + 1, k + section + 2, k + section + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function sunshades(body: Group) {
  const wing = new Group();
  wing.position.set(.115, 1.402, -.088);
  body.add(wing);
  const bracket = finish(TONE.bronze, .34, .57, TONE.bronze, .35);
  const trim = finish(TONE.gilt, .26, .56, TONE.gilt, .28);
  const hinge = new InstancedMesh(new SphereGeometry(1, 14, 9), trim, count);
  const blades = new InstancedMesh(bladeGeometry(), new ShaderMaterial({
    side: DoubleSide,
    vertexShader: `
      varying vec2 surface;
      varying vec3 eye, signal;
      void main() {
        surface = uv;
        signal = instanceColor;
        vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        eye = p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec2 surface;
      varying vec3 eye, signal;
      void main() {
        vec3 n = normalize(cross(dFdx(eye),dFdy(eye)));
        vec3 view = normalize(-eye);
        float incidence = abs(dot(n,normalize(vec3(-.57,.78,.44))));
        float reflectance = abs(dot(n,normalize(view + vec3(-.75,.42,.18))));
        float rim = smoothstep(.77,.98,abs(surface.y));
        float reflection = exp(-46. * pow(surface.x - .31 - .27 * n.x - .21 * surface.y, 2.));
        float groove = .50 + .50 * cos(150. * surface.y);
        vec3 brass = vec3(.22,.094,.024) * (.55 + .62 * incidence);
        brass += vec3(.91,.53,.17) * (.18 * pow(reflectance,8.) + .33 * reflection + .13 * rim);
        brass += vec3(.52,.31,.105) * (rim * .36 + groove * .045 + .12 * pow(1. - abs(dot(n, view)), 2.));
        brass += signal * smoothstep(.63,.98,surface.x) * (.24 + .89 * rim);
        gl_FragColor = vec4(brass,1.);
        #include <colorspace_fragment>
      }`,
  }), count);
  blades.instanceMatrix.setUsage(DynamicDrawUsage);
  blades.frustumCulled = false;
  const joint = new Object3D();
  const color = new Color();
  const sockets = Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    return [.049 + .013 * Math.sin(t * 2.8), .033 - .092 * t, -.005 - .037 * t];
  });
  for (let i = 0; i < count; i++) {
    const [x, y, z] = sockets[i];
    joint.position.set(x, y, z);
    joint.scale.set(.012, .010, .009);
    joint.updateMatrix();
    hinge.setMatrixAt(i, joint.matrix);
    blades.setColorAt(i, color.setRGB(0, 0, 0));
  }
  blades.instanceColor?.setUsage(DynamicDrawUsage);
  wing.add(hinge, blades);
  const rail = [[-.045,.033,.03], ...sockets, [.041,-.081,-.044]];
  piping(wing, bracket, .010, ...rail);
  piping(wing, trim, .0032, ...rail.map(([x,y,z]) => [x,y+.004,z+.008]));
  return { wing, blades, sockets };
}

function reflectedLight() {
  const bands = new Float32Array(count);
  const material = new ShaderMaterial({
    uniforms: { bands: { value: bands }, power: { value: 0 }, convergence: { value: 0 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: `
      varying vec2 floorPoint;
      void main() {
        floorPoint = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float bands[6], power, convergence;
      varying vec2 floorPoint;
      void main() {
        vec2 p = floorPoint;
        vec2 q = vec2(dot(p,vec2(.60,.80)),dot(p,vec2(-.80,.60)));
        float light = 0.;
        for (int i = 0; i < 6; i++) {
          float x = float(i) - 2.5;
          float offset = x * mix(.066,.040,convergence) + .026 * bands[i];
          float d = abs(q.x - offset - (.14 + .056 * x) * q.y);
          float strip = 1. - smoothstep(.007,.024 + .008 * bands[i],d);
          float tail = smoothstep(-.33,-.11 + .025*x,q.y) * (1. - smoothstep(.27,.49,q.y));
          light += strip * tail;
        }
        float mask = 1. - smoothstep(.43,.57,length(p));
        gl_FragColor = vec4(.97,.56,.22, min(1.,light) * mask * power);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(1.16, 1.16), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = .012;
  return { mesh, bands, uniforms: material.uniforms };
}

export function create(): Candidate {
  const floor = reflectedLight();
  const hingePose = new Object3D();
  const signal = new Color();
  const highlight = new Color();
  const step = new Vector3();
  let aperture = 0;
  const candidate = perform({
    balance: -0.76,
    cut: 'mantle', sitter: 'murmuration', finish: 'grain', anchor: 'orbit',
    bearing: .17, lean: -.28, slim: true, stride: .092,
    tone: 0xdb5327, trim: 0xffab74,
    headpiece(head, finish) {
      const pen = new Engraving();
      const bust = sculpt('murmuration', pen);
      const expression = pen.mount(head, finish, 0, false);
      head.add(silverBob(bust, finish));
      return g => { expression.value = .7 * g.weight.thinking; };
    },
    fittings({ body }) {
      const { wing, blades, sockets } = sunshades(body);
      return g => {
        const w = g.weight;
        const wait = w['needs-you'];
        const arrival = MathUtils.smoothstep(g.presence, .57, .99);
        const travel = Math.min(1, Math.hypot(g.travel.x, g.travel.z)) * Number(!g.reduced);
        const voice = w.speaking * Math.min(1, .68 * g.voice + .32 * g.beat);
        aperture = arrival * (1 - w.unbound);
        wing.visible = g.presence > .58 && w.unbound < .96;
        wing.rotation.y = -.14 - .15 * travel + .12 * w.listening;
        wing.rotation.z = .038 * w.idle * Math.sin(g.t * .83) + .10 * voice - .11 * w.thinking;
        const focus = g.reduced ? 1 : 1.4 * g.phase;
        const approval = g.reduced ? .83 : 1.28 * g.phase - .11;
        for (let i = 0; i < count; i++) {
          const u = i / (count - 1);
          const [x, y, z] = sockets[i];
          const align = w.thinking * MathUtils.smoothstep(focus - u, .02, .38);
          const tilt = .13 + .31 * u + .14 * w.listening
            + .16 * w.idle * Math.sin(g.t * .83 - .65 * u) + .46 * align + voice * (.30 + .34 * u);
          const fan = -.055 - .62 * u + .12 * align + wait * (i === 0 ? .20 : -.13);
          const spread = MathUtils.smoothstep(aperture - .22 * u, .04, .78);
          hingePose.position.set(x,y,z);
          hingePose.rotation.set(tilt, .08 + .28 * u + .26 * (1 - spread),
            MathUtils.lerp(-1.60 + .052 * i, fan, spread), 'ZYX');
          hingePose.scale.set(.385 - .112 * u, 1, 1);
          hingePose.updateMatrix();
          blades.setMatrixAt(i, hingePose.matrix);
          const glint = w.approved * Math.exp(-58 * (u - approval) ** 2);
          signal.copy(gold).multiplyScalar(.13);
          signal.add(highlight.copy(amber).multiplyScalar(i === 0 ? 1.5 * wait : 0));
          signal.add(highlight.copy(mint).multiplyScalar(1.6 * glint));
          blades.setColorAt(i, signal);
          floor.bands[i] = tilt * spread;
        }
        blades.instanceMatrix.needsUpdate = true;
        if (blades.instanceColor) blades.instanceColor.needsUpdate = true;
        floor.uniforms.convergence.value = w.thinking;
        floor.uniforms.power.value = aperture * aperture * (.59 + .16 * wait + .16 * voice);
      };
    },
  }, () => g => {
    const w = g.weight;
    const speaking = w.speaking * (.45 * g.voice + .55 * g.beat);
    const opening = MathUtils.smoothstep(g.presence, .48, .96);
    g.right.set(.251 + .045 * opening + .024 * w['needs-you'],
      .834 + .185 * w.speaking + .071 * speaking + .105 * w.thinking,
      .049 + .188 * w.speaking + .071 * w.thinking);
    g.left.set(-.237, .834 + .026 * w.listening, .041);
    g.yaw -= .16 * w.thinking + .26 * (1 - opening);
    g.pitch += .13 * w.thinking - .11 * w['needs-you'] + .10 * w.approved * g.beat;
  });
  const figure = candidate.root.children[0];
  candidate.root.add(floor.mesh);
  let posed: Frame | undefined;
  return {
    root: candidate.root,
    update(frame) {
      const retreat = MathUtils.smoothstep(frame.weight.unbound, .05, .96);
      const entry = 1 - MathUtils.smoothstep(frame.presence, .38, .97);
      posed = Object.assign(posed ?? { ...frame }, frame);
      step.set(frame.travel.x + .22 * retreat, frame.travel.y, frame.travel.z - .48 * retreat + .32 * entry);
      posed.travel = step;
      candidate.update(posed);
      figure.position.set(.075 * retreat - .045 * entry, 0, -.115 * retreat - .073 * entry);
      floor.mesh.visible = aperture > .06;
      floor.mesh.rotation.z = -.22 + .20 * frame.weight.thinking - .16 * frame.weight.listening;
    },
  };
}
