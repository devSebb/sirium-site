import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage,
  ExtrudeGeometry, Group, MathUtils, Mesh, Path, ShaderMaterial, Shape, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, TONE, type Candidate } from '../kit';
import { Engraving, Gold, Hair, type Point } from './etch';
import { coiffure } from './locks';
import { sculpt } from './sculpt';
import { perform } from './perform';
import type { Finish } from './projection';
import type { Gesture, Instrument } from './instrument';

const brass = finish(TONE.gilt, .31, .62, TONE.bronze, .28);
const oxide = finish(0x46211f, .43, .32, 0x511a18, .19);
const walnut = finish(0x432620, .64, .11, 0x432620, .25);

function cylinder(radius: number, depth: number) {
  return new CylinderGeometry(radius, radius, depth, 32).rotateX(Math.PI / 2);
}

/** Stamped flanges with three swept apertures, an axle and a dark tape pack. */
function reel(radius: number) {
  const node = new Group();
  const flange = new Shape();
  flange.absarc(0, 0, radius, 0, Math.PI * 2, false);
  for (let i = 0; i < 3; i++) {
    const hole = new Path();
    const angle = i * 2 * Math.PI / 3;
    const point = (r: number, a: number) => [
      radius * r * Math.cos(angle + a), radius * r * Math.sin(angle + a),
    ] as const;
    hole.moveTo(...point(.34, -.63));
    hole.quadraticCurveTo(...point(.72, -.88), ...point(.83, -.62));
    hole.bezierCurveTo(...point(.91, -.25), ...point(.91, .31), ...point(.82, .68));
    hole.quadraticCurveTo(...point(.66, .86), ...point(.34, .59));
    hole.quadraticCurveTo(...point(.24, 0), ...point(.34, -.63));
    flange.holes.push(hole);
  }
  const plate = new ExtrudeGeometry(flange, {
    depth: radius * .035, bevelThickness: radius * .018, bevelSize: radius * .016,
    bevelSegments: 1, curveSegments: 10,
  });
  const rear = plate.clone().translate(0, 0, -radius * .25);
  const axle = cylinder(radius * .19, radius * .42).translate(0, 0, -radius * .05).toNonIndexed();
  node.add(new Mesh(mergeGeometries([plate, rear, axle]), brass));
  for (const part of [plate, rear, axle]) part.dispose();
  const stock = oxide.clone();
  node.add(new Mesh(cylinder(radius * .77, radius * .21).translate(0, 0, -radius * .113), stock));
  return { node, stock };
}

function spoolHead(head: Group, material: Finish) {
  const pen = new Engraving();
  const bust = sculpt('concourse', pen);
  coiffure('concourse', bust, pen);
  // Interleaved coils form the loose knot. Silver strands pick out the swept temples.
  for (let i = 0; i < 10; i++) {
    const path: Point[] = [];
    for (let j = 0; j <= 21; j++) {
      const u = j / 21;
      const a = i * .63 + u * 5.6;
      const r = 11 + 24 * Math.sin(Math.PI * u);
      path.push([19 + r * Math.cos(a), 264 + 1.05 * r * Math.sin(a), -63 - 38 * u + 8 * Math.sin(2 * a)]);
    }
    pen.stroke(Hair, path, 9, 8, .42, [0, 0, -1], 15, 22);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      pen.stroke(Hair, [
        [side * (66 + i), 158 + i * 6, 32 + i * 5],
        [side * (69 - i), 197 + i * 6, 41 + i * 3],
        [side * (55 - i * 3), 232 + i * 3, 16],
        [side * 31, 251, -40],
      ], 2.8, 2, .32, [side, 1, 0], 7, 18);
    }
  }
  for (const r of [14, 20]) {
    const hook: Point[] = Array.from({ length: 22 }, (_, i) => {
      const a = .15 + i * .257;
      return [79 + 2 * Math.cos(a), 125 + r * Math.sin(a), -4 + r * .74 * Math.cos(a)];
    });
    pen.stroke(Gold, hook, 2.2, 1.9, .14, [1, 0, 0], 2, 23);
  }
  const action = pen.mount(head, material, 3, false);
  const surface = (head.children[0] as Mesh<BufferGeometry, ShaderMaterial>).material;
  surface.fragmentShader = surface.fragmentShader.replace('c += pearl*exp', `
    if (kind < .5) c = mix(c, vec3(.52,.274,.20) * (.62 + .58*sun + .15*bounce), .81);
    if (kind > .5 && kind < 1.5) {
      float silver = exp(-pow((abs(p.x)-64.)/10.,2.)) * smoothstep(152.,173.,p.y) * (1.-smoothstep(207.,244.,p.y));
      c = c * vec3(.74,.36,.24) + vec3(.27,.24,.20) * silver;
    }
    if (kind > 5.5) c *= vec3(.62,1.05,.88);
    c += pearl*exp`);
  return (g: Gesture) => {
    action.value = .4 * g.weight.thinking;
  };
}

function wardrobe({ finish: palette, figure }: { finish: Finish; figure: Group }) {
  // Separate the jacket from the charcoal trousers while retaining the rig's woven relief.
  const color = (mat: ShaderMaterial, fragment: string) => {
    mat.fragmentShader = mat.fragmentShader.replace('gl_FragColor=vec4(c', fragment + '\n gl_FragColor=vec4(c');
  };
  color(palette.cloth, `
    vec3 jacket = vec3(.25,.032,.072) * (.42 + .82*noon + .22*soft);
    jacket += vec3(.33,.075,.13)*(.35*line + .58*fres);
    c = mix(c, jacket, .94);`);
  color(palette.face, 'c = mix(c, vec3(.54,.28,.20)*(.66+.49*noon+.22*soft), .86);');
  color(palette.hair, 'c = mix(c, vec3(.043,.037,.038)*(.53+noon)+vec3(.07,.05,.038)*fres, .94);');
  const leather = palette.face.clone();
  leather.uniforms = palette.face.uniforms;
  color(leather, 'c = vec3(.067,.025,.026)*(.56 + 1.5*noon) + vec3(.16,.071,.04)*glint;');
  for (const part of figure.children) {
    if (part instanceof Mesh && part.material === palette.face) part.material = leather;
  }
}

const segments = 48;
function tape() {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array((segments + 1) * 6), 3);
  position.setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', position);
  const uv = [], indices = [];
  for (let i = 0; i <= segments; i++) {
    uv.push(i / segments, 0, i / segments, 1);
    const j = i * 2;
    if (i < segments) indices.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
  }
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setIndex(indices);
  const material = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { scroll: { value: 0 }, level: { value: 0 } },
    vertexShader: `
      varying vec2 strip;
      void main() {
        strip = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float scroll, level;
      varying vec2 strip;
      void main() {
        float edge = smoothstep(.36,.49,abs(strip.y-.5));
        float cell = strip.x*58. - scroll*3.8;
        float gate = .18 + .49*pow(.5+.5*sin(floor(cell)*2.31),2.);
        float mark = (1.-smoothstep(gate,gate+.095,abs(2.*strip.y-1.)))
          * (1.-smoothstep(.26,.43,abs(fract(cell)-.5)));
        vec3 c = mix(vec3(.23,.048,.026),vec3(.92,.43,.17),edge*.85);
        c += vec3(1.,.48,.19)*mark*(.12+level*.82);
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, position, material };
}

const instrument: Instrument = root => {
  const deck = new Group();
  deck.position.set(.197, .151, -.152);
  deck.rotation.y = 1.47;
  root.add(deck);
  const shell = new Shape();
  shell.moveTo(-.108,-.233);
  shell.quadraticCurveTo(-.144,-.213,-.144,-.164);
  shell.lineTo(-.144,.159);
  shell.quadraticCurveTo(-.146,.236,-.073,.244);
  shell.lineTo(.059,.244);
  shell.quadraticCurveTo(.131,.237,.133,.178);
  shell.lineTo(.133,-.183);
  shell.quadraticCurveTo(.129,-.238,.075,-.244);
  shell.lineTo(-.073,-.244);
  shell.quadraticCurveTo(-.096,-.244,-.108,-.233);
  deck.add(
    new Mesh(new ExtrudeGeometry(shell, {
      depth: .044, bevelEnabled: true, bevelThickness: .009, bevelSize: .008, bevelSegments: 2, curveSegments: 7,
    }), walnut),
    new Mesh(new ExtrudeGeometry(shell, {
      depth: .004, bevelEnabled: false, curveSegments: 7,
    }).scale(.91,.95,1).translate(0,0,.054), brass),
  );
  const upper = reel(.108).node;
  const lower = reel(.099).node;
  upper.position.set(-.003,.116,.084);
  lower.position.set(.009,-.111,.083);
  deck.add(upper, lower);
  const guide = new Mesh(cylinder(.019,.031), brass);
  guide.position.set(.183,.39,-.028);
  guide.rotation.y = .57;
  root.add(guide);
  const shoulder = new Vector3(.183,.404,-.023);
  const harness = [-1, 1].map(side => new TubeGeometry(new CatmullRomCurve3([
    new Vector3(side*.103, .36, -.145), new Vector3(side*.122, .421, -.055),
    new Vector3(side*.131, .392, .075), new Vector3(side*.113, .27, .128),
    new Vector3(side*.102, .123, .102), new Vector3(side*.146, .02, .055),
  ]), 22, .009, 6, false));
  root.add(new Mesh(mergeGeometries(harness), walnut));
  harness.forEach(part => part.dispose());
  const leader = oxide.clone();
  leader.side = DoubleSide;
  const lead = new BufferGeometry();
  lead.setAttribute('position', new BufferAttribute(new Float32Array([
    .285,.377,-.153, .285,.393,-.153,
    .232,.398,-.086, .232,.414,-.086,
    .183,.396,-.023, .183,.412,-.023,
  ]), 3));
  lead.setIndex([0,2,1,1,2,3,2,4,3,3,4,5]);
  lead.computeVertexNormals();
  root.add(new Mesh(lead, leader));
  const throat = new Mesh(cylinder(.013,.022), brass);
  throat.position.set(.049,.013,.075);
  deck.add(throat);

  const take = reel(.032);
  const cartridge = new Group();
  take.node.rotation.x = -Math.PI / 2;
  cartridge.add(take.node);
  root.add(cartridge);
  const strip = tape();
  root.add(strip.mesh);
  const palm = new Vector3(), start = new Vector3(), end = new Vector3();
  const a = new Vector3(), b = new Vector3();
  let rotation = 0, feed = 0;
  const waiting = new Vector3(.345, 1.239, .387);
  const offering = new Vector3(.281, 1.161, .367);
  const rewind = new Vector3(.222, 1.279, .176);
  const listening = new Vector3(.286, 1.163, .248);
  const replay = new Vector3(.117, 1.53, .195);
  const thread = new Vector3(.231, 1.397, .086);
  const stow = new Vector3(.165, 1.016, -.042);
  const park = new Vector3(-.126, 1.015, .218);
  return g => {
    const w = g.weight;
    const wait = w['needs-you'], yes = w.approved;
    const arrival = MathUtils.smoothstep(g.presence, .53, .73) *
      (1 - MathUtils.smoothstep(g.presence, .74, .99));
    palm.set(.183, 1.012 + .009 * Math.sin(g.t * 1.75), .208);
    palm.lerp(thread, arrival).lerp(listening,w.listening).lerp(rewind,w.thinking)
      .lerp(replay,w.speaking).lerp(waiting,wait).lerp(offering,yes).lerp(stow,w.unbound);
    palm.y += .01 * w.speaking * g.voice - .012 * yes * g.beat;
    g.right.copy(palm);
    g.left.lerp(park, .76 * w.idle + .45 * w.thinking);
    g.yaw += .29 * w.listening - .19 * w.speaking + .24 * w.thinking;
    g.pitch += .13 * w.idle - .12 * w.speaking - .14 * w.thinking;

    cartridge.position.copy(palm);
    cartridge.position.y += .032 - 1.03;
    cartridge.position.z += .033;
    cartridge.rotation.set(.32 * wait + .29 * w.speaking, -.19, -.17 * yes);
    const speed = 2.5*w.listening - 2.1*w.thinking + 1.75*w.speaking + 4*w.unbound + 1.6*arrival;
    if (!g.reduced) {
      rotation += g.dt * speed;
      feed += g.dt * speed;
    }
    const spin = g.reduced ? .5*w.listening - .4*w.thinking + .9*w.speaking : rotation;
    upper.rotation.z = spin;
    lower.rotation.z = -.87 * spin + .41;
    take.node.rotation.z = .81*spin;
    take.stock.emissive.setHex(0x511a18).lerp(waitColor,wait).lerp(mintColor,yes);
    take.stock.emissiveIntensity = .23 + .53 * (wait + yes);
    take.stock.color.setHex(0x46211f).lerp(waitColor,wait*.68).lerp(mintColor,yes*.75);

    start.copy(shoulder);
    end.copy(cartridge.position);
    end.x -= .024;
    end.y += .008;
    const wind = (1 - MathUtils.smoothstep(w.unbound, .08, .62));
    const cut = 1 - yes * (g.reduced ? 1 : MathUtils.smoothstep(g.phase, .02, .45));
    const length = wind * cut;
    a.set(.236,.305,.076);
    b.copy(end);
    b.x += .039;
    b.y += .088 + .025 * w.thinking;
    b.z += .023;
    const active = w.listening + w.thinking + w.speaking;
    strip.mesh.visible = length > .015;
    strip.material.uniforms.level.value = .16 + .55*active + .2*g.voice;
    strip.material.uniforms.scroll.value = g.reduced ? 0 : feed;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments * length, s = 1-t;
      const x = s*s*s*start.x + 3*s*s*t*a.x + 3*s*t*t*b.x + t*t*t*end.x;
      const y = s*s*s*start.y + 3*s*s*t*a.y + 3*s*t*t*b.y + t*t*t*end.y;
      const z = s*s*s*start.z + 3*s*s*t*a.z + 3*s*t*t*b.z + t*t*t*end.z;
      const arch = Math.sin(t * Math.PI);
      const flutter = Math.sin(t*10 - feed*2) * arch * (.009 + .013*active);
      const roll = .48 + 1.63*t + .37*arch*Math.sin(8*t-feed);
      const width = .0085 * (1 + .15 * active);
      const dy = Math.sin(roll)*width, dx = Math.cos(roll)*width;
      for (let side = -1; side <= 1; side += 2) {
        strip.position.setXYZ(2*i + (side+1)/2, x + side*dx, y + flutter + side*dy, z + side*.46*width);
      }
    }
    strip.position.needsUpdate = true;
  };
};

const waitColor = new Color(TONE.amber);
const mintColor = new Color(TONE.mint);

export function create(): Candidate {
  return perform({
    balance: -0.8,
    cut: 'blazer', sitter: 'concourse', finish: 'silk', anchor: 'orbit',
    tone: 0x9b214e, trim: 0xca9468, spacing: .014, bearing: .38, stride: .087,
    headpiece: spoolHead, fittings: wardrobe,
  }, instrument);
}
