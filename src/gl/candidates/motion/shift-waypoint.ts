import {
  BoxGeometry, BufferGeometry, Float32BufferAttribute, CatmullRomCurve3, ConeGeometry, ExtrudeGeometry,
  Group, MathUtils, Mesh, Points, ShaderMaterial, Shape, SphereGeometry, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, type Candidate } from '../kit';
import { ink, light, type Instrument } from './instrument';
import { perform } from './perform';
import { portrait } from './portrait';

const stone = finish(0xd7b992, .79, .06);
const roof = finish(0x9e4e37, .66, .08);
const brass = finish(0xbd8950, .42, .52);
const garden = finish(0x365c3d, .86, .02);
const blossom = finish(0xd37751, .76, .02);
const wood = finish(0x493126, .72, .05);
const cobalt = finish(0x22686c, .55, .19);
const lit = ink(0xffc979);
const box = new BoxGeometry(1, 1, 1);
const tree = new ConeGeometry(1, 1, 7, 2);
const crown = new SphereGeometry(1, 8, 5);

type Material = typeof stone | typeof lit;

// Bake the district's finishes into one painted mesh. Windows retain their own light.
const enamel = finish(0xffffff, .61, .12);
enamel.vertexColors = true;
function mason(parent: Group) {
  const batches = new Map<Material, BufferGeometry[]>();
  function add(material: Material, geometry: BufferGeometry) {
    const solid = geometry.index ? geometry.toNonIndexed() : geometry;
    if (solid !== geometry) geometry.dispose();
    if (material !== lit) {
      const colors = new Float32Array(solid.getAttribute('position').count * 3);
      for (let i = 0; i < colors.length; i += 3) material.color.toArray(colors, i);
      solid.setAttribute('color', new Float32BufferAttribute(colors, 3));
      material = enamel;
    }
    const batch = batches.get(material);
    if (batch) batch.push(solid);
    else batches.set(material, [solid]);
  }
  function stamp(material: Material, x: number, y: number, z: number,
    width: number, height: number, depth: number, geometry: BufferGeometry = box, yaw = 0, pitch = 0) {
    add(material, geometry.clone().scale(width, height, depth).rotateX(pitch).rotateY(yaw).translate(x, y, z));
  }
  function build() {
    for (const [material, parts] of batches) {
      const geometry = mergeGeometries(parts);
      parent.add(new Mesh(geometry, material));
      for (const part of parts) part.dispose();
    }
  }
  return { add, stamp, build };
}

function arch(x: number, y: number, z: number, r: number, spring: number, depth: number, rim = 0) {
  const shape = new Shape();
  const outer = r + rim;
  shape.moveTo(-outer, 0);
  shape.lineTo(-outer, spring);
  shape.absarc(0, spring, outer, Math.PI, 0, true);
  shape.lineTo(outer, 0);
  if (rim) {
    shape.lineTo(r, 0);
    shape.lineTo(r, spring);
    shape.absarc(0, spring, r, 0, Math.PI, false);
    shape.lineTo(-r, 0);
  }
  shape.closePath();
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 }).translate(x, y, z);
}

function neighborhood(parent: Group, seed: number) {
  const { stamp, add, build } = mason(parent);
  stamp(cobalt, 0, -.017, 0, .226, .027, .11);
  stamp(stone, 0, .002, .003, .237, .013, .119);
  stamp(brass, 0, .009, .062, .232, .0025, .004);
  for (let i = -1; i <= 1; i++) {
    const x = i * .073;
    add(stone, arch(x, -.065, .031, .022, .018, .026, .009));
    const h = .044 + .017 * ((seed + i + 2) % 3);
    const z = i === 0 ? -.020 : -.006;
    stamp(stone, x, .009 + h / 2, z, .052, h, .047);
    stamp(roof, x, .012 + h, z, .060, .012, .052, box, 0, -.12);
    stamp(roof, x, .026 + h * .43, z + .033, .058, .005, .025, box, 0, .26);
    for (const side of [-1, 1]) {
      add(lit, arch(x + side * .012, .039, z + .024, .003, .009, .001));
      add(lit, arch(x + side * .012, .036, z - .025, .003, .010, .001));
    }
    stamp(garden, x + .026, .017, .043, .019, .016, .019, crown);
    stamp(blossom, x + .023, .027, .043, .015, .010, .014, crown);
    const tall = .046 + .012 * ((seed + i + 4) % 3);
    stamp(garden, x + .029, .009 + tall / 2, -.043, .011, tall, .011, tree);
  }
  build();
}

const stairCount = 15;
function stairPosition(u: number, target: Vector3) {
  return target.set(.217 + .218 * Math.sin(u * 1.67), -.276 + u * .36, .29 - .10 * u + .076 * Math.sin(Math.PI * u));
}

const city: Instrument = root => {
  const terraces = [
    [-.282, .085, .103, -.62], [-.321, -.127, .125, -.24],
    [-.365, -.341, .114, -.61], [.225, -.170, .008, .43],
    [-.053, -.302, -.269, Math.PI], [.135, -.453, -.19, 2.18],
  ].map(([x, y, z, yaw], i) => {
    const district = new Group();
    neighborhood(district, i);
    root.add(district);
    return { district, x, y, z, yaw };
  });

  const doorway = new Group();
  const gate = mason(doorway);
  gate.stamp(stone, 0, -.011, -.007, .143, .021, .095);
  gate.add(stone, arch(0, 0, -.023, .043, .075, .043, .018));
  gate.add(brass, arch(0, 0, .020, .043, .075, .004, .003));
  gate.add(lit, arch(0, 0, -.019, .043, .075, .002));
  for (let i = 0; i < 13; i++) {
    const a = i * .242;
    gate.stamp(garden, .061 * Math.cos(a), .075 + .061 * Math.sin(a), .015,
      .018, .016, .017, crown);
    if (i % 2 === 0) gate.stamp(blossom, .062 * Math.cos(a), .079 + .063 * Math.sin(a), .024,
      .012, .011, .010, crown);
  }
  gate.build();
  const hinge = new Group();
  hinge.position.set(.042, .001, .012);
  doorway.add(hinge);
  const leaf = mason(hinge);
  leaf.add(wood, arch(-.042, 0, 0, .040, .074, .007));
  for (let i = 0; i < 5; i++) {
    leaf.stamp(brass, -.074 + i * .015, .047, .007, .001, .091 + .012 * Math.sin(i * .78), .001);
  }
  leaf.stamp(brass, -.072, .047, .012, .009, .009, .009, crown);
  leaf.build();
  const lamp = light(.017, 0xffb557);
  lamp.position.set(-.05, .068, .034);
  doorway.add(lamp);
  root.add(doorway);

  const stepModel = new Group();
  const tread = mason(stepModel);
  tread.stamp(stone, 0, 0, 0, .078, .016, .048);
  tread.stamp(brass, 0, .008, .022, .073, .002, .002);
  tread.build();
  const steps = Array.from({ length: stairCount }, () => {
    const step = stepModel.clone();
    root.add(step);
    return step;
  });
  const railway = new Group();
  const viaduct = mason(railway);
  for (let i = 0; i < 5; i++) {
    const x = i * .047 - .094;
    viaduct.add(stone, arch(x, -.042, -.015, .018, .013, .03, .006));
  }
  viaduct.stamp(stone, 0, .004, 0, .241, .010, .038);
  viaduct.stamp(brass, 0, .011, .011, .241, .002, .002);
  viaduct.stamp(brass, 0, .011, -.011, .241, .002, .002);
  viaduct.build();
  const tram = new Group();
  const car = mason(tram);
  car.stamp(brass, 0, .008, 0, .032, .013, .018);
  car.stamp(cobalt, 0, .019, 0, .031, .006, .020);
  for (const x of [-.009, 0, .009]) car.stamp(lit, x, .011, .010, .006, .006, .001);
  car.build();
  railway.add(tram);
  root.add(railway);

  const fork = new Group();
  const forkInk = ink(0xffad49);
  for (const side of [-1, 1]) {
    const path = new CatmullRomCurve3([
      new Vector3(0, 0, .039), new Vector3(0, .003, .002),
      new Vector3(side * .018, .006, -.026), new Vector3(side * .040, .009, -.048),
    ]);
    fork.add(new Mesh(new TubeGeometry(path, 12, .0035, 5, false), forkInk));
  }
  root.add(fork);

  const finalSpan = new Mesh(new BoxGeometry(.094, .005, .052), ink(0x9cf8c7));
  root.add(finalSpan);
  const point = new Vector3();
  const rest = new Vector3(.153, -.306, .106);
  return g => {
    const w = g.weight;
    const listen = w.listening;
    const wait = w['needs-you'];
    const yes = w.approved;
    const speak = w.speaking;
    const think = w.thinking;
    const unfolding = MathUtils.smoothstep(g.presence, .28, .94) * (1 - w.unbound);
    const testing = g.reduced ? .8 : Math.sin(g.t * 1.8);
    for (let i = 0; i < terraces.length; i++) {
      const { district, x, y, z, yaw } = terraces[i];
      const wave = g.reduced ? (i % 2 ? .15 : 1) : .5 + .5 * Math.sin(3 * g.t - .9 * i);
      const open = unfolding * (1 - listen * (i === 0 || i === 3 ? .81 : .29));
      district.position.set(x * (.73 + .27 * open), y + speak * .042 * wave, z * (.73 + .27 * open));
      district.rotation.set(-1.37 * (1 - open), yaw, .03 * Math.sin(g.t * 1.5 - i) * open);
      district.scale.set(.48 + .52 * open, .24 + .76 * open, .34 + .66 * open);
    }
    railway.position.set(-.143 + .081 * think * testing, -.036 + .043 * think, .141 - .06 * listen);
    railway.rotation.set(0, -.26 + .43 * think * testing, .24 - .18 * think);
    railway.scale.setScalar(Math.max(.001, unfolding * (1 - listen * .71)));
    const progress = g.reduced ? .65 : .5 + .45 * Math.sin(g.t * .81);
    tram.position.set(-.101 + .202 * progress, .012, 0);

    const extend = unfolding * (1 - .72 * listen - .38 * wait);
    for (let i = 0; i < stairCount; i++) {
      const u = i / stairCount;
      const open = MathUtils.smoothstep(extend, .06 + u * .37, .60 + u * .37);
      const step = steps[i];
      stairPosition(u, point);
      step.position.copy(rest).lerp(point, open);
      step.position.x -= .054 * think * testing * u;
      step.rotation.set(-1.2 * (1 - open), -.48 + 1.25 * u + .33 * think * testing, .16 * (1 - open));
      step.scale.setScalar(Math.max(.001, open));
    }
    stairPosition(1, point);
    doorway.position.copy(rest).lerp(point, extend);
    doorway.position.x -= .054 * think * testing;
    doorway.rotation.y = -.23 + .20 * think * testing;
    doorway.scale.setScalar(Math.max(.001, extend));
    hinge.rotation.y = .72 + .82 * yes;
    lamp.signal(wait, yes * .35);
    finalSpan.position.copy(doorway.position);
    finalSpan.position.y -= .009;
    finalSpan.position.z += .031;
    finalSpan.rotation.y = doorway.rotation.y;
    finalSpan.scale.setScalar(extend * yes);
    finalSpan.visible = yes > .015;

    const trace = speak * (.55 + .45 * g.voice);
    const reach = Math.max(wait, trace, .67 * yes, .56 * w.idle);
    const sweep = g.reduced ? .56 : .5 + .5 * Math.sin(g.t * 2.5);
    g.right.z -= .18 * w.idle;
    g.right.lerp(point.set(.322 + .074 * sweep * speak, 1.098 + .102 * trace * sweep, .244), reach);
    g.left.set(-.155, 1.133, .208);
    g.left.x -= .024 * think;
    g.left.y += .13 * think;
    g.left.z += .068 * think;
    fork.position.set(g.right.x, g.right.y - 1.03 + .045, g.right.z + .019);
    fork.rotation.x = -.35;
    fork.scale.setScalar(wait * unfolding);
    fork.visible = wait > .012;
    g.yaw += .23 * trace * sweep - .30 * think;
    g.pitch += .085 * (trace + wait) + .16 * yes * (g.reduced ? .45 : Math.exp(-g.phase * 1.55));
  };
};

export function create(): Candidate {
  return perform({
    fittings({ body, finish: fabric }) {
      // The arcades grow out of a fluted cape with an asymmetric mountain hem.
      const cloth = new BufferGeometry();
      const vertices = [], triangles = [];
      for (let j = 0; j <= 30; ++j) {
        const v = j / 30;
        for (let i = 0; i <= 48; ++i) {
          const u = i / 48, arc = (u-.5) * 3.9;
          const fold = .014 * Math.cos(arc*15 + v);
          const spread = Math.sin(arc) * (.097 + .12*Math.min(1,v*7) + .14*v + fold);
          vertices.push(spread-.045*v, 1.46-v*(1.06+.105*Math.sin(arc*1.5)),
            -(.102 + .131*v + fold)*Math.cos(arc) - .058*v);
          const k = j*49+i;
          if (i && j) triangles.push(k-50,k-49,k,k,k-1,k-50);
        }
      }
      cloth.setAttribute('position', new Float32BufferAttribute(vertices,3));
      cloth.setIndex(triangles);
      cloth.computeVertexNormals();
      const cape = new Mesh(cloth, cobalt);
      body.add(cape);
      const shade = (material: ShaderMaterial, code: string) => {
        material.fragmentShader = material.fragmentShader.replace(
          'gl_FragColor=vec4', code + '\n          gl_FragColor=vec4',
        );
        material.needsUpdate = true;
      };
      const shaded = new Set<ShaderMaterial>();

      body.traverse(part => {
        if (!(part instanceof Mesh) || !(part.material instanceof ShaderMaterial)) return;
        const material = part.material;
        if (shaded.has(material)) return;
        shaded.add(material);

        if (material === fabric.cloth || material.uniforms.weave?.value === 1) {
          shade(material, `
            float field = 94.*objectPoint.y + 17.*theta + 1.7*sin(6.*theta + 8.*objectPoint.y);
            float scroll = stripe(field + 2.4*cos(9.*theta - 14.*objectPoint.y));
            float brocade = scroll * pow(.5+.5*cos(9.*theta-14.*objectPoint.y), 6.);
            c = vec3(.019,.144,.153)*(.58+.89*noon+.31*glint)
              + vec3(.3,.19,.065)*(.39*brocade+.08*thread+.23*fres);
            if (!gl_FrontFacing) c *= .60;
          `);
        }
      });
      shade(fabric.hair, 'c = vec3(.05,.038,.035)*(.6+noon+.25*fres);');
      shade(fabric.face, 'c = mix(vec3(.375,.18,.107),vec3(.087,.037,.021),1.-smoothstep(.15,.35,p.y))*(.69+.68*noon+.22*fres);');
      shade(fabric.hem, 'c = vec3(.47,.263,.084)*(.61+.75*noon+.32*fres);');
    },
    headpiece(head, fabric) {
      const animate = portrait(head, 'survey', fabric);
      head.traverse(part => {
        if (part instanceof Points) part.visible = false;
        if (!(part instanceof Mesh) || !(part.material instanceof ShaderMaterial)) return;
        const shader = part.material;
        shader.fragmentShader = shader.fragmentShader.replace(
          'c += pearl*exp(-abs(level-top)*78.)*1.6;',
          `
          float key = max(0., dot(n, normalize(vec3(-.43,.66,.61))));
          if (kind < .5) {
            c = vec3(.45,.218,.133)*(.48+.67*key+.14*bounce)*occlusion;
            c *= 1.-.21*features;
            c += vec3(.055,.023,.013)*satin;
          } else if (kind < 1.5) {
            float silver = dot(c, vec3(.28,.62,.10));
            c = vec3(.69,.735,.76)*(.14+.58*silver+.27*key);
          } else if (kind > 5.5) {
            c *= vec3(.57,.47,.43);
          }
          `);
      });
      return animate;
    },
    cut: 'mantle', sitter: 'survey', finish: 'silk', anchor: 'orbit',
    tone: 0x19575b, trim: 0xe7ac66, bearing: .19, stride: .107,
  }, city);
}
