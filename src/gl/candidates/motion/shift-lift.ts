import {
  BoxGeometry, Color, Group, MathUtils, Mesh, MeshStandardMaterial, ShaderMaterial, SphereGeometry,
  type Material,
} from 'three';
import { TONE, type Candidate } from '../kit';
import { add, cut, piping, type Section } from './form';
import { type Instrument } from './instrument';
import { perform } from './perform';
import { portrait } from './portrait';

const metal = (color: number) => new MeshStandardMaterial({
  color, metalness: .58, roughness: .28, emissive: color, emissiveIntensity: .14,
});
const satin = (color: number, roughness = .65) => new MeshStandardMaterial({
  color, roughness, emissive: color, emissiveIntensity: .14,
});
const brass = metal(0xc49347);
const gold = metal(0xf0cc84);
const walnut = satin(0x583021);
const pearl = satin(0xf1dfc3, .43);
const porcelain = satin(0xfaf2dd, .24);
const velvet = satin(0x273347);
const leather = satin(0x4d1b25, .39);

function block(parent: Group, material: Material, x: number, y: number, z: number,
  width: number, height: number, depth: number) {
  return add(parent, new BoxGeometry(width, height, depth), material, x, y, z);
}

function tray(parent: Group) {
  const group = new Group();
  parent.add(group);
  const outline: Section[] = [
    [-.023, 0, 0], [-.022, .082, .067], [-.016, .099, .078],
    [-.010, .145, .107], [-.004, .164, .118], [.010, .164, .118],
    [.012, .160, .114], [.006, .154, .108], [.000, .149, .104], [0, 0, 0],
  ];
  add(group, cut(outline, undefined, 64, 1), brass);
  add(group, cut([[.001, .155, .110], [.003, .157, .112], [.005, .155, .110]],
    undefined, 64, 1), gold);
  add(group, cut([[.001, .150, .105], [.002, .148, .103], [.002, 0, 0]],
    undefined, 56, 1), walnut);
  return group;
}

function furnishRoom(parent: Group) {
  const room = new Group();
  parent.add(room);
  const stone = satin(0xaa8870);
  const dusk = satin(0x668794, .29);
  const shade = new MeshStandardMaterial({ color: 0xffe6b6, emissive: 0xffbb63, emissiveIntensity: .62 });
  block(room, stone, 0, .008, 0, .222, .012, .153);
  block(room, walnut, 0, .075, -.072, .223, .133, .011);
  block(room, walnut, -.106, .075, -.023, .010, .133, .101);
  block(room, dusk, .047, .092, -.065, .104, .087, .004);
  for (const x of [-.006, .047, .100]) block(room, gold, x, .093, -.061, .003, .089, .004);
  block(room, gold, .047, .047, -.061, .108, .003, .005);
  block(room, gold, .047, .136, -.061, .108, .003, .005);
  block(room, walnut, -.037, .023, .009, .106, .023, .105);
  add(room, cut([[.034, .052, .051], [.042, .054, .052], [.057, .047, .048],
    [.058, 0, 0]], undefined, 32, 1), pearl, -.037, 0, .009);
  const cushion = cut([[.056, .019, .013], [.063, .021, .014], [.073, .017, .011],
    [.075, 0, 0]], undefined, 20, 1);
  add(room, cushion, porcelain, -.062, 0, -.026);
  add(room, cushion, porcelain, -.015, 0, -.026);
  block(room, velvet, -.037, .059, .035, .101, .005, .033);
  block(room, walnut, .075, .025, -.023, .045, .023, .040);
  block(room, brass, .075, .052, -.023, .004, .036, .004);
  add(room, cut([[.066, .017, .014], [.088, .011, .010], [.089, 0, 0]],
    undefined, 24, 1), shade, .075, 0, -.023);
  return room;
}

function furnishCoffee(parent: Group) {
  add(parent, cut([[.003, .045, .045], [.009, .064, .064], [.016, .067, .067],
    [.019, .064, .064], [.010, .038, .038], [.010, 0, 0]], undefined, 40, 1), porcelain);
  add(parent, cut([[.011, .025, .025], [.020, .027, .027], [.044, .038, .038],
    [.071, .042, .042], [.074, .041, .041], [.072, .037, .037], [.041, .031, .031],
    [.025, .024, .024], [.025, 0, 0]], undefined, 40, 1), porcelain);
  add(parent, cut([[.065, .037, .037], [.066, 0, 0]], undefined, 40, 1), satin(0x975123, .23));
  piping(parent, porcelain, .0045, [.039, .062, 0], [.057, .066, 0],
    [.067, .055, 0], [.058, .037, 0], [.031, .028, 0]);
  const spoon = add(parent, new SphereGeometry(1, 14, 8), gold, -.049, .020, .028);
  spoon.scale.set(.008, .002, .015);
  piping(parent, gold, .002, [-.049, .021, .022], [-.059, .021, .003], [-.063, .020, -.011]);
}

function furnishScarf(parent: Group) {
  for (let layer = 0; layer < 3; layer++) {
    const height = .006 + layer * .012;
    const cloth = add(parent, cut([[0, .106, .066], [.008, .114, .070], [.016, .102, .065],
      [.019, 0, 0]], (p, a) => {
      const square = 1 / Math.sqrt(Math.sqrt(Math.abs(Math.sin(a)) ** 4 + Math.abs(Math.cos(a)) ** 4));
      p.x *= square;
      p.z *= square;
      p.y += .007 * Math.sin(a * 2 + layer) * Math.abs(p.x) / .112;
    }, 48, 2), velvet, 0, height, -.012);
    cloth.rotation.y = -.16 + layer * .15;
    piping(parent, gold, .0014, [-.104, height + .010, .021], [-.056, height + .014, .046],
      [.011, height + .013, .056], [.070, height + .011, .052], [.106, height + .008, .024]);
  }
  const key = new Group();
  parent.add(key);
  key.position.set(.079, .054, .038);
  key.rotation.y = -.36;
  const signal = metal(TONE.amber);
  add(key, cut([[0, .027, .019], [.003, .032, .022], [.009, .032, .022],
    [.012, .026, .018], [.012, 0, 0]], undefined, 24, 1), brass);
  block(key, signal, .004, .012, 0, .026, .003, .009);
  return { key, signal };
}

const mint = new Color(TONE.mint);
const amber = new Color(TONE.amber);
const service: Instrument = parent => {
  const stack = [tray(parent), tray(parent), tray(parent)];
  const room = furnishRoom(stack[0]);
  furnishCoffee(stack[1]);
  const { key, signal } = furnishScarf(stack[2]);

  return g => {
    const w = g.weight;
    const wait = w['needs-you'];
    const still = 1 - w.listening;
    const salute = w.approved * (g.reduced ? .82 : Math.sin(Math.PI * MathUtils.smoothstep(g.phase, 0, .62)));
    const offer = wait + .18 * salute;
    const bob = Math.sin(2.0 * g.t) * .009 * still;
    const travel = g.reduced ? 0 : Math.min(1, Math.hypot(g.travel.x, g.travel.z));

    for (let i = 0; i < stack.length; i++) {
      const item = stack[i];
      const rise = MathUtils.smoothstep(g.presence, .44 + i * .068, .85 + i * .045);
      item.visible = rise > .025;
      item.scale.setScalar(Math.max(.01, rise));
      item.position.set(
        -.355 + .062 * w.thinking * (i - 1) + (.08 + .068 * i) * w.unbound,
        .232 - .199 * i + bob - (1 - rise) * (.14 + i * .028),
        -.079 - .045 * travel + .065 * w.thinking * (1 - Math.abs(i - 1))
          - (.105 + .071 * i) * w.unbound + .048 * w.listening,
      );
      item.rotation.y = .1 + (i - 1) * .27 * w.thinking - .20 * w.listening;
    }
    stack[2].position.x += .017 * offer;
    stack[2].position.y += .220 * offer;
    stack[2].position.z += .312 * offer;
    room.rotation.y = -.16 - .62 * w.speaking;
    key.visible = offer > .04 || salute > .025;
    signal.color.copy(amber).lerp(mint, Math.min(1, salute * 1.5));
    signal.emissive.copy(signal.color);
    signal.emissiveIntensity = .26 + .75 * wait + 2.6 * salute;

    const clasp = .75 * w.unbound;
    g.left.set(-.227 + .166 * clasp, .855 + .10 * clasp, .040 - .224 * clasp);
    g.right.set(.225 - .163 * clasp, .846 + .111 * clasp, .047 - .245 * clasp);
    g.right.set(MathUtils.lerp(g.right.x, .398, w.speaking),
      MathUtils.lerp(g.right.y, 1.112 + .022 * g.voice, w.speaking),
      MathUtils.lerp(g.right.z, .205, w.speaking));
    g.right.x += .068*w.idle;
    g.right.y += .202*w.idle;
    g.right.z += .191*w.idle;
    g.left.x += (-.128) * offer;
    g.left.y += .186 * offer;
    g.left.z += .229 * offer;
    const tap = (Math.sin(g.t * 11) + Math.sin(g.t * 22) * .32) * .008 * w.thinking;
    g.left.x += .083 * w.thinking;
    g.left.y += .196 * w.thinking;
    g.left.z += .155 * w.thinking;
    g.right.x -= .313 * w.thinking;
    g.right.y += .221 * w.thinking + tap;
    g.right.z += .181 * w.thinking;
    g.yaw -= .53 * w.unbound;
    g.pitch += .21 * salute;
  };
};

export function create(): Candidate {
  return perform({
    balance: 0.64,
    sitter: 'concourse', cut: 'blazer', finish: 'silk', anchor: 'orbit',
    slim: true, stride: .087, bearing: -.42, tone: 0x8b293d, trim: 0xffcda0,
    headpiece(head, finish) {
      const animate = portrait(head, 'concourse', finish);
      // Keep the engraved relief and expression while giving skin and hair
      // separate reflected colours.
      const bust = head.children[0];
      if (bust instanceof Mesh && bust.material instanceof ShaderMaterial) {
        const shader = bust.material;
        shader.fragmentShader = shader.fragmentShader.replace(
          'c += pearl*exp(-abs(level-top)*78.)*1.6;',
          `if (kind < .5) {
            vec3 skin = vec3(.46,.223,.134) * (.43 + .76*sun + .28*bounce);
            float lipsMask = exp(-dot(lips,lips)*1.7)*smoothstep(54.,73.,p.z);
            skin = mix(skin, vec3(.27,.072,.067), .50*lipsMask);
            c = mix(skin*(.84+.16*access), c, .19 + .24*rim);
          }
          if (kind > .5 && kind < 1.5) {
            vec3 ash = vec3(.095,.082,.079) * (.33 + .67*sun);
            c = mix(ash + .19*c, .79*c + .04, .38*smoothstep(.25,.83,(.5+.5*sin(.089*p.y+.023*p.x+.032*p.z))));
          }
          c += pearl*exp(-abs(level-top)*78.)*1.6;`,
        );
      }
      const silver = satin(0xb0a398, .54);
      const hair = satin(0x403335);
      const coil = add(head, cut([[.147, 0, 0], [.157, .038, .022], [.190, .050, .038],
        [.227, .050, .037], [.257, .029, .024], [.265, 0, 0]], (p, a) => {
        p.y += .003 * Math.sin(a * 15);
        p.z -= .007 * Math.cos(a * 3 + p.y * 45);
      }, 48, 3), hair, -.019, 0, -.078);
      coil.rotation.z = -.22;
      coil.position.y = .033;
      coil.scale.x = 1.19;
      for (let i = 0; i < 5; i++) {
        const offset = (i - 2) * .006;
        piping(head, silver, .0015, [-.055, .189 + offset, .053],
          [-.030, .227 + offset, .067], [.023, .244 + offset, .040],
          [.068, .212 + offset, -.013], [.047, .174 + offset, -.082],
          [-.023, .179 + offset, -.117]);
      }
      const stud = new SphereGeometry(.009, 12, 8);
      add(head, stud, gold, -.076, .087, -.007);
      add(head, stud, gold, .076, .087, -.007);
      return animate;
    },
    fittings({ body, figure, finish }) {
      finish.cloth.fragmentShader = finish.cloth.fragmentShader.replace(
        'gl_FragColor=vec4(c*(1.-.15*dusk),1.);',
        `vec3 wool = vec3(.21,.027,.047) * (.38 + .86*noon + .23*glint);
        c = wool * (.89+.22*line) + c*(.14+.14*fres)
          + gold*.43*exp(-abs(top-p.y)*67.);
        gl_FragColor=vec4(c*(1.-.23*dusk),1.);`,
      );
      finish.face.fragmentShader = finish.face.fragmentShader.replace(
        'gl_FragColor=vec4(c*(1.-.15*dusk),1.);',
        `vec3 skin = vec3(.46,.223,.134) * (.43+.76*noon+.14*reflectance);
        gl_FragColor=vec4(mix(skin,c,.16+.25*fres)*(1.-.20*dusk),1.);`,
      );
      const buckle = add(body, cut([[0, .028, .005], [.006, .032, .006],
        [.017, .028, .006], [.021, .020, .004], [.021, 0, 0]],
      (p, a) => { p.y += .007 * Math.sin(a); }, 24, 1), gold, .056, 1.091, .106);
      buckle.rotation.z = -.16;
      for (const mesh of figure.children) {
        if (mesh instanceof Mesh) mesh.material = mesh.material === finish.hair ? pearl : leather;
      }
      return g => {
        const w = g.weight;
        body.rotation.y += .48 - .44 * w.listening + .20 * w.speaking + .42 * w.unbound;
        figure.position.y = (.014 + .023 * (1 - g.presence)) + .005 * Math.sin(g.t * 1.8);
      };
    },
  }, service);
}
