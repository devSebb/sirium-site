import {
  Color, DoubleSide, ExtrudeGeometry, Group, MathUtils, Mesh, MeshBasicMaterial,
  Path, ShaderMaterial, Shape, ShapeGeometry, SphereGeometry, Vector3,
} from 'three';
import { finish, TONE } from '../kit';
import { Engraving, Hair, Shade, type Point } from './etch';
import type { Gesture, Instrument } from './instrument';
import { perform } from './perform';
import type { Finish } from './projection';
import { sculpt } from './sculpt';

const warm = new Color(0xffd888);
const amber = new Color(TONE.amber);
const mint = new Color(TONE.mint);

function lanternHead(head: Group, materials: Finish) {
  const pen = new Engraving();
  const { skull, height } = sculpt('iris', pen);
  // The brow sweep opens above the eyes. Below the temples the shell
  // departs from the skull, hanging in a blunt, turned-under bob.
  function lock(u: number, v: number, inset = 0): Point {
    const angle = (u * 2 - 1) * Math.PI;
    const front = MathUtils.smoothstep(Math.cos(angle), .41, .89);
    const end = 41 + 4 * Math.cos(3 * angle) +
      front * (122 + 18 * Math.sin(2 * angle + .52));
    const theta = v * Math.PI / 2;
    const a = angle + .68 * v * Math.cos(angle / 2) ** 2;
    const y = end + (height - end) * Math.sin(theta);
    const [x,, z] = skull(a, Math.max(y, 105));
    const scallop = 1.2 * Math.cos(27 * angle + 5 * v);
    const loft = (10 + 8 * Math.sin(Math.PI * v) + scallop - inset) * Math.cos(theta);
    const tuck = 1 - .09 * (1 - front) * (1 - v) ** 8;
    return [x * tuck + loft * Math.sin(a) + 10 * v * v,
      y + 10 * v + (1 - v) ** 7 * scallop,
      (z + loft * Math.cos(a) - 4 * v) * tuck];
  }
  pen.patch(Hair, 160, 38, (u, v) => lock(u, v), 106, true);
  pen.patch(Shade, 160, 3, (u, v) => lock(u, 0, v * 19), 1, true);
  pen.mount(head, materials, 1, false);
  const portrait = head.children[0] as Mesh;
  const shader = portrait.material as ShaderMaterial;
  const spot = { value: new Vector3(46, 112, 1) };
  const tint = { value: warm.clone() };
  shader.uniforms.lanternSpot = spot;
  shader.uniforms.lanternTint = tint;
  shader.fragmentShader = 'uniform vec3 lanternSpot, lanternTint;\n' + shader.fragmentShader.replace(
    'c += pearl*exp',
    `if (kind < .5 && p.z > 25.) {
      vec2 q = p.xy - lanternSpot.xy;
      float arch = max(abs(q.x) - 4.4, abs(q.y + 1.5) - 6.6);
      if (q.y > 0.) arch = length(q * vec2(1., .87)) - 4.4;
      float glow = .30 * exp(-dot(q,q) * .019);
      c += lanternTint * lanternSpot.z * (glow + 1.45 * (1. - smoothstep(-.65, 1.8, arch)));
    }
    c += pearl*exp`,
  );
  return (g: Gesture) => {
    const w = g.weight;
    const sway = Math.sin(g.t * 1.8) * w.idle;
    const sweep = w.approved * Math.sin(Math.PI * Math.min(1, g.phase / .95));
    spot.value.set(45 + 2 * sway - 6 * w.thinking + 6 * sweep,
      112 + 3 * sway + 6 * g.voice * w.speaking, g.presence *
      (1 - .87 * w['needs-you']) * (1 - w.unbound) * (.82 + .22 * w.thinking));
    tint.value.copy(warm).lerp(mint, sweep);
  };
}

function arch(path: Path, x: number, y: number, width: number, height: number) {
  path.moveTo(x - width, y);
  path.lineTo(x - width, y + height);
  path.quadraticCurveTo(x - width, y + height + width, x, y + height + width);
  path.quadraticCurveTo(x + width, y + height + width, x + width, y + height);
  path.lineTo(x + width, y);
  path.closePath();
}

const lanternFan: Instrument = root => {
  const blade = new Shape();
  blade.moveTo(-.007, -.015);
  blade.bezierCurveTo(-.009, .07, -.022, .164, -.023, .202);
  blade.bezierCurveTo(-.023, .234, .024, .234, .024, .204);
  blade.bezierCurveTo(.023, .168, .012, .075, .008, -.015);
  blade.closePath();
  const window = new Path();
  arch(window, 0, .191, .008, .014);
  blade.holes.push(window);
  const cut = new ExtrudeGeometry(blade, {
    depth: .0011, bevelThickness: .00065, bevelSize: .00065, bevelSegments: 1, curveSegments: 10,
  });
  const foil = finish(0x70401e, .42, .82, 0x44260e, .19);
  const edge = finish(0xc99a5b, .27, .75, 0x845322, .33);
  const inset = new Shape();
  arch(inset, 0, .192, .0072, .013);
  const glass = new ShapeGeometry(inset, 8);
  const leaves = Array.from({ length: 6 }, (_, i) => {
    const joint = new Group();
    joint.position.z = i * .004;
    const lamp = new Mesh(glass, new MeshBasicMaterial({
      color: warm, side: DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
    }));
    lamp.position.z = .0005;
    joint.add(new Mesh(cut, [foil, edge]), lamp);
    root.add(joint);
    return { joint, lamp };
  });
  const pivot = new Mesh(new SphereGeometry(.013, 16, 10), edge);
  pivot.scale.z = .7;
  pivot.position.z = .024;
  root.add(pivot);
  return g => {
    const w = g.weight;
    const wait = w['needs-you'];
    const closed = MathUtils.smoothstep(g.presence, .51, .94) * (1 - w.unbound);
    const breath = Math.sin(g.t * 1.8) * w.idle;
    const step = g.reduced ? 0 : Math.min(1, Math.hypot(g.travel.x, g.travel.z));
    const align = w.thinking * (.9 + .1 * Math.sin(g.t * 1.4));
    const pulse = w.speaking * (g.voice + .3 * g.beat);
    root.position.set(.257 + .089 * wait - .05 * align,
      1.294 - .11 * w.approved + .009 * breath - .069 * wait - .065 * align - .19 * w.unbound + .036 * pulse,
      .171 + .026 * align - .014 * w.listening);
    root.rotation.set(-.19 + .09 * breath + .39 * pulse + .22 * align,
      -.19 - .34 * wait + .13 * align, -.13 + .38 * w.approved - .28 * wait + .13 * w.listening - .25 * w.unbound);
    g.right.copy(root.position);
    g.right.y -= .013;
    g.right.z -= .044;
    g.left.set(-.223 - .062 * w.speaking, .94 + .11 * pulse, .12 + .03 * step);
    g.yaw += -.31 * align + .23 * wait;
    g.pitch += .08 * align - .05 * pulse;
    for (let i = 0; i < leaves.length; i++) {
      const { joint, lamp } = leaves[i];
      const spacing = i === 5 ? i - .98 * align : i;
      joint.rotation.z = -.038 * i - closed * spacing * (.221 - .072 * align);
      const glint = w.approved * (g.reduced ? 1 : Math.max(0, 1 - Math.abs((g.phase - .1) * 6.7 - i) * 1.3));
      const signal = i === 5 ? wait : 0;
      lamp.material.color.copy(warm).lerp(amber, signal).lerp(mint, glint);
      lamp.material.opacity = closed * (.63 * (1 - wait) + .37 * signal + .34 * glint);
    }
  };
};

export function create() {
  return perform({
    balance: 0.68,
    cut: 'split', sitter: 'iris', anchor: 'orbit', finish: 'silk', slim: true,
    stride: .061, bearing: .22, spacing: .018, headpiece: lanternHead,
    fittings({ body, figure, finish: materials }) {
      // Give the crimson fabric its own palette while preserving the
      // projection cut and the rig's gold skin and hair.
      materials.cloth.uniforms.body = { value: new Color(0xa91224) };
      materials.cloth.uniforms.gold = { value: new Color(0xe65353) };
      materials.cloth.fragmentShader = materials.cloth.fragmentShader
        .replace('vec3(1.,.68,.29)', 'vec3(.9,.12,.095)')
        .replace('1.09*fres', '.31*fres');
      const lining = materials.cloth.clone();
      lining.uniforms = {
        ...materials.cloth.uniforms,
        body: { value: new Color(0x4c0c20) },
        gold: { value: new Color(0x7d3038) },
        weave: { value: .23 },
      };
      for (const object of figure.children) {
        if (object instanceof Mesh && object.material === materials.hair) object.material = lining;
      }
      const skirt = body.children.find((object): object is Mesh =>
        object instanceof Mesh && object.material === materials.cloth);
      if (!skirt) return;
      const cloth = materials.cloth.clone();
      cloth.side = DoubleSide;
      cloth.uniforms = { ...materials.cloth.uniforms, hemSwing: { value: 0 } };
      cloth.vertexShader = 'uniform float hemSwing;\n' + cloth.vertexShader
        .replace('void main(){', `void main(){
          vec3 fabric = position;
          float fall = clamp((.94 - fabric.y) / .43, 0., 1.);
          float drape = fall * fall;
          float angle = atan(fabric.x, fabric.z);
          fabric.x -= (.075 + hemSwing * .043) * drape;
          fabric.z += (.033 * cos(angle * 7. + fall * 2.) + hemSwing * .024) * drape;
          fabric.y -= .19 * drape * (.65 + .35 * cos(angle - 2.2));`)
        .replace('vec4(position,1.)', 'vec4(fabric,1.)')
        .replace('vec4(position,1.)', 'vec4(fabric,1.)');
      skirt.material = cloth;
      return g => {
        const motion = g.reduced ? 0 : Math.min(1, Math.hypot(g.travel.x, g.travel.z) * 2);
        cloth.uniforms.hemSwing.value = Math.sin(g.t * 1.8) * .24 + motion * Math.sin(g.t * 5);
      };
    },
  }, lanternFan);
}
