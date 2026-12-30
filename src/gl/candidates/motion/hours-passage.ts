import {
  Color, Curve, Group, MathUtils, Mesh, ShaderMaterial, TubeGeometry, Vector3,
} from 'three';
import { TONE, type Candidate, type Frame } from '../kit';
import { Engraving } from './etch';
import type { Gesture, Instrument } from './instrument';
import { perform } from './perform';
import type { Finish } from './projection';
import { sculpt } from './sculpt';

const thread = new Color(TONE.light);
const amber = new Color(TONE.amber);
const mint = new Color(TONE.mint);

class Archivolt extends Curve<Vector3> {
  constructor(private readonly width = 1, private readonly rise = 1.32, private readonly depth = 0) {
    super();
  }

  override getPoint(t: number, out = new Vector3()) {
    const span = 2 * this.rise + Math.PI * this.width;
    const distance = t * span;
    if (distance < this.rise) return out.set(-this.width, distance, this.depth);
    if (distance > span - this.rise) return out.set(this.width, span - distance, this.depth);
    const angle = (distance - this.rise) / this.width;
    return out.set(-this.width * Math.cos(angle), this.rise + this.width * Math.sin(angle), this.depth);
  }
}

function filament() {
  return new ShaderMaterial({
    uniforms: {
      tint: { value: thread.clone() },
      power: { value: 1 },
      glint: { value: -1 },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 surface;
      varying vec3 axis, eye;
      void main() {
        surface = uv;
        axis = normalMatrix * normal;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec2 surface;
      varying vec3 axis, eye;
      uniform vec3 tint;
      uniform float power, glint;
      void main() {
        float facing = max(0., dot(normalize(axis), normalize(eye)));
        float seam = .82 + .18 * cos(surface.x * 283.);
        float flash = exp(-110. * pow(surface.x - glint, 2.));
        vec3 light = tint * (.34 + .75 * facing * facing + .9 * flash);
        gl_FragColor = vec4(light, clamp(power * seam * (.55 + .45 * facing), 0., 1.));
        #include <colorspace_fragment>
      }`,
  });
}

function velvet(finish: Finish) {
  // Short nap changes sheen with the viewing angle and quiets the scanlines on fabric.
  finish.cloth.fragmentShader = finish.cloth.fragmentShader.replace(
    'gl_FragColor=vec4(c*(1.-.15*dusk),1.);',
    `
      float fibre = sin(1900. * objectPoint.y + 1.7 * sin(1230. * objectPoint.x));
      float detail = 1. - smoothstep(.25, 1.3, fwidth(objectPoint.y) * 1900.);
      vec3 pile = vec3(.021,.152,.111) * (.28 + .53*noon + .58*soft);
      pile *= 1. + .13 * fibre * detail;
      c = pile + vec3(.037,.105,.083)*reflectance + edge*(.22*fres + .083*line);
      c += edge*exp(-abs(top-p.y)*72.)*.87;
      gl_FragColor=vec4(c*(1.-.16*dusk),1.);
    `,
  );
}

function embroider({ body, finish }: { body: Group; finish: Finish }, source: Vector3) {
  velvet(finish);
  finish.hair.fragmentShader = finish.cloth.fragmentShader.replace(
    "c = pile +", "c = pile * .19 +",
  ).replace(".22*fres + .083*line", ".073*fres + .021*line");
  const lapel = body.children[3] as Mesh;
  const surface = lapel.geometry.getAttribute('position');
  const point = new Vector3(), corner = new Vector3(), upper = new Vector3();
  const stitch = filament();
  for (let i = 0; i < 4; i++) {
    const profile = new Archivolt();
    const size = 1 - i * .17;
    const curve = new class extends Curve<Vector3> {
      override getPoint(t: number, out = new Vector3()) {
        profile.getPoint(t, point);
        const u = 4.7 + i * 1.65 + point.x * 1.22 * size;
        const v = 16.7 + point.y * 2.3 * size;
        const col = Math.floor(u), row = Math.floor(v);
        out.fromBufferAttribute(surface, row * 13 + col);
        corner.fromBufferAttribute(surface, row * 13 + col + 1);
        out.lerp(corner, u - col);
        upper.fromBufferAttribute(surface, (row + 1) * 13 + col);
        corner.fromBufferAttribute(surface, (row + 1) * 13 + col + 1);
        upper.lerp(corner, u - col);
        out.lerp(upper, v - row);
        out.z += .0023;
        return out;
      }
    }();
    if (i === 3) curve.getPoint(.5, source);
    body.add(new Mesh(new TubeGeometry(curve, 32, .00082, 5), stitch));
  }
  return (g: Gesture) => {
    stitch.uniforms.power.value = (.77 + .14 * Math.sin(g.t * 1.79) - .49 * g.weight.listening)
      * MathUtils.smoothstep(g.presence, .62, .94);
    stitch.uniforms.tint.value.copy(thread).lerp(mint, g.weight.approved * g.beat);
  };
}

const aisle = (source: Vector3): Instrument => root => {
  const ribs = new TubeGeometry(new Archivolt(), 48, .062, 7);
  const bead = new TubeGeometry(new Archivolt(.89, 1.32, .052), 48, .022, 5);
  const portals = Array.from({ length: 8 }, () => {
    const arch = new Group(), material = filament();
    arch.add(new Mesh(ribs, material), new Mesh(bead, material));
    root.add(arch);
    return { arch, material };
  });
  const landing = new Vector3();
  const origin = new Vector3();

  return g => {
    const w = g.weight, wait = w['needs-you'], away = w.unbound;
    const breath = Math.sin(g.t * 1.79 + .5);
    const offer = .98 - .33 * w.listening - .2 * w.thinking - .87 * away;
    const talk = w.speaking * g.voice;
    g.right.set(.29 + .072 * offer + .014 * wait,
      1.04 + .087 * offer + .053 * talk + .009 * breath,
      .19 + .109 * offer + .035 * wait);
    g.right.lerp(landing.set(.26, .83, .06 - .065 * Math.sin(g.t * 7.4)), away);
    g.yaw += .3 * wait + w.thinking * (.24 - .22 * Math.sin(g.t * 1.35));
    g.pitch += .16 * wait + .05 * w.thinking * Math.cos(g.t * 1.35);
    g.pitch += w.approved * (g.reduced ? .12 : .32 * Math.sin(Math.PI * Math.min(1, g.phase / .8)));
    const arrival = MathUtils.smoothstep(g.presence, .57, .99);
    g.yaw -= .66 * (1 - arrival);
    origin.copy(source);
    origin.y -= 1.03;
    landing.copy(g.right);
    landing.x += .023;
    landing.y += .063;
    landing.z += .028;
    landing.y -= 1.03;
    const focus = g.reduced ? .56 : 1 - (g.t * .61 % 1);
    for (let i = 0; i < portals.length; i++) {
      const { arch, material } = portals[i];
      const u = i / (portals.length - 1);
      const scan = Math.exp(-41 * (u - focus) ** 2) * w.thinking;
      const pulse = w.approved * Math.exp(-48 * (u - (g.reduced ? .58 : g.phase * 1.12)) ** 2);
      const isolate = i === portals.length - 1 ? 1 : 1 - .96 * wait;
      const reveal = MathUtils.smoothstep(arrival * 1.26 - .26 * u, .03, .88);
      arch.position.lerpVectors(origin, landing, u);
      arch.position.y += Math.sin(u * Math.PI) * (.025 + .009 * breath);
      arch.position.x -= .025 * Math.sin(u * Math.PI);
      arch.position.z += .049 * Math.sin(u * Math.PI);
      arch.rotation.y = -.65 + .77 * u + .18 * w.thinking;
      arch.rotation.z = -.21 * (1 - u);
      const expanse = .013 + .052 * Math.sin(Math.PI * u ** .92);
      const size = (expanse * (1 - .17 * w.listening) + .015 * wait * u ** 8)
        * (.92 + .08 * breath + .17 * talk);
      arch.scale.setScalar(size * (.55 + .45 * reveal));
      arch.visible = reveal * isolate > .015;
      material.uniforms.power.value = reveal * isolate * (1 - .71 * w.listening) *
        (1 - away * u) * (.73 + .23 * talk + .46 * scan + .29 * pulse + .3 * wait * u ** 8);
      material.uniforms.tint.value.copy(thread).lerp(amber, wait).lerp(mint, pulse);
      material.uniforms.glint.value = scan > .14 ? .16 + .62 * (1 - focus) : -1;
    }
  };
};

export function create(): Candidate {
  const source = new Vector3();
  const candidate = perform({
    cut: 'blazer', sitter: 'atrium', finish: 'slice', anchor: 'orbit',
    bearing: .36, spacing: .0125, stride: .09,
    fittings: rig => embroider(rig, source),
    headpiece(head, finish) {
      const pen = new Engraving();
      sculpt('atrium', pen);
      const expression = pen.mount(head, finish, 4, false);
      return g => { expression.value = g.weight.thinking + .4 * g.weight['needs-you']; };
    },
  }, aisle(source));
  const figure = candidate.root.children[0];
  const travel = { x: 0, y: 0, z: 0 };
  const staging = { travel } as Frame;
  return {
    root: candidate.root,
    update(frame) {
      const retreat = MathUtils.smoothstep(frame.weight.unbound, .02, .96);
      travel.x = frame.travel.x + .23 * retreat;
      travel.y = frame.travel.y;
      travel.z = frame.travel.z - .54 * retreat;
      Object.assign(staging, frame);
      staging.travel = travel;
      candidate.update(staging);
      figure.position.set(.15 * retreat, 0, -.24 * retreat);
    },
  };
}
