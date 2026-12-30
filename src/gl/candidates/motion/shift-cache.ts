import {
  BoxGeometry, CapsuleGeometry, Color, DoubleSide, ExtrudeGeometry, Float32BufferAttribute,
  Group, InstancedMesh, MathUtils, Mesh, Object3D, Shape,
} from 'three';
import { finish } from '../kit';
import type { Gesture, Instrument } from './instrument';
import { perform } from './perform';
import { portrait } from './portrait';

type Point = [number, number];

function outline(points: Point[]) {
  const shape = new Shape();
  points.forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y));
  shape.closePath();
  return shape;
}

const bevel = (shape: Shape, depth: number, edge: number) => new ExtrudeGeometry(shape, {
  depth, bevelEnabled: true, bevelSize: edge, bevelThickness: edge, bevelSegments: 2, curveSegments: 12,
});

function maple() {
  const material = finish(0xdca263, .51, .06, 0xa16937, .19);
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 timber;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\ntimber = position;');
    shader.fragmentShader = 'varying vec3 timber;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      float wave = sin(timber.x * 57. + timber.y * 92.) * 1.1;
      float grain = timber.y * 820. + wave + .35 * sin(timber.x * 186.);
      float curl = sin(timber.y * 141. + .8 * sin(timber.x * 120.));
      diffuseColor.rgb *= .94 + .062 * sin(grain) + .09 * curl;
      `);
  };
  return material;
}

function catalogue(root: Group) {
  const wood = maple();
  const walnut = finish(0x352218, .55, .11, 0x43291b, .18);
  const brass = finish(0xc48d43, .34, .63, 0xc4914a, .24);
  const stone = finish(0xe6c09b, .59, .03, 0xc19062, .22);
  const lamp = finish(0xffde9a, .33, .24, 0xffb64c, 1.15);
  const shell: Point[] = [[-.162,.352],[-.138,.414],[-.083,.445],[0,.321],[.083,.445],
    [.138,.414],[.162,.352],[.139,.177],[.134,-.059],[.105,-.117],[0,-.171],
    [-.105,-.117],[-.134,-.059],[-.139,.177]];
  const vest = new Mesh(bevel(outline(shell), .029, .008), walnut);
  vest.position.z = .133;
  root.add(vest);
  for (const side of [-1, 1]) {
    const panel: Point[] = [[.009,-.156],[.106,-.104],[.123,-.059],[.128,.174],[.15,.353],
      [.128,.407],[.085,.426],[.009,.313]];
    const facing = new Mesh(bevel(outline(panel.map(([x,y]) => [side*x,y])), .009, .003), wood);
    facing.position.z = .161;
    root.add(facing);
  }
  const grip = new CapsuleGeometry(.0025,.024,4,8);
  function drawer(x: number, y: number, width: number, height: number) {
    const box = new Group();
    box.position.set(x,y,.176);
    root.add(box);
    const w = width/2, h = height/2, notch = .011;
    const shape = new Shape();
    shape.moveTo(-w,-h);
    shape.lineTo(w,-h);
    shape.lineTo(w,h);
    shape.lineTo(notch,h);
    shape.absellipse(0,h,notch,.008,0,-Math.PI,true);
    shape.lineTo(-w,h);
    shape.closePath();
    const rebate = new Mesh(new BoxGeometry(width+.003,height+.003,.004),walnut);
    rebate.position.set(x,y,.174);
    root.add(rebate);
    box.add(new Mesh(bevel(shape,.009,.0015),wood));
    const pull = new Mesh(grip,brass);
    pull.position.set(0,-h*.43,.013);
    pull.rotation.z = Math.PI/2;
    box.add(pull);
    return box;
  }

  const small = [
    drawer(-.101,.350,.078,.061), drawer(.101,.350,.078,.061),
    drawer(-.095,.277,.072,.059), drawer(0,.277,.106,.059), drawer(.095,.277,.072,.059),
    drawer(-.089,.209,.063,.057), drawer(-.086,.142,.06,.056),
    drawer(-.084,.076,.059,.055), drawer(-.08,.014,.055,.05),
  ];
  const deep = drawer(.039,.09,.155,.071);
  // The floor extends behind the drawer face. The room rises at the back as the runners clear the vest.
  const cube = new BoxGeometry();
  const stamp = new Object3D(), tint = new Color();
  function blocks(parent: Group, capacity: number, material = stone) {
    const batch = new InstancedMesh(cube,material,capacity);
    batch.count = 0;
    parent.add(batch);
    return (color: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0) => {
      stamp.position.set(x,y,z);
      stamp.scale.set(w,h,d);
      stamp.rotation.z = roll;
      stamp.updateMatrix();
      batch.setMatrixAt(batch.count,stamp.matrix);
      batch.setColorAt(batch.count++,tint.setHex(color));
    };
  }
  const tray = blocks(deep,8);
  tray(0xf1b777,0,-.031,-.074,.153,.009,.153);
  for (const side of [-1,1]) {
    tray(0xe1aa69,side*.073,-.021,-.074,.008,.025,.15);
    tray(0x9e612c,side*.059,-.034,-.087,.004,.005,.13);
  }
  tray(0x9a653b,0,-.02,-.148,.148,.025,.008);

  const room = new Group();
  room.position.set(0,-.026,-.081);
  deep.add(room);
  function arch(radius: number, thick: number, depth: number, z: number, material: typeof stone) {
    const spring = .058;
    const shape = new Shape();
    shape.moveTo(-radius-thick,0);
    shape.lineTo(-radius-thick,spring);
    shape.absarc(0,spring,radius+thick,Math.PI,0,true);
    shape.lineTo(radius+thick,0);
    shape.lineTo(radius,0);
    shape.lineTo(radius,spring);
    shape.absarc(0,spring,radius,0,Math.PI,false);
    shape.lineTo(-radius,0);
    shape.closePath();
    const mesh = new Mesh(bevel(shape,depth,.0007),material);
    mesh.position.z = z;
    room.add(mesh);
  }
  arch(.048,.012,.038,-.04,stone);
  arch(.048,.002,.001,-.001,lamp);
  const furnishing = blocks(room,42);
  furnishing(0xa77448,0,.043,.035,.074,.0055,.038);
  for (const side of [-1,1]) {
    for (const z of [.023,.047]) furnishing(0x654127,side*.03,.021,z,.004,.042,.004);
    furnishing(0xa98054,side*.059,.033,-.024,.013,.062,.029);
    for (let i=1; i<=3; i++) furnishing(0x6c513a,side*.052,.018*i,-.022,.017,.002,.026);
    for (let i=0; i<7; i++) {
      furnishing(i%2 ? 0x8c6750 : 0x61756b,side*.055,.017+.018*(i%2),-.034+.0038*i,
        .012,.012,.0026,i%3*.09);
    }
  }
  furnishing(0xf6d394,-.013,.047,.035,.022,.003,.013,-.08);
  furnishing(0xc49157,.024,.052,.032,.008,.014,.007);
  furnishing(0xe9c38a,.028,.065,.032,.0016,.017,.002,-.31);
  furnishing(0xe9c38a,.02,.063,.032,.0016,.016,.002,.28);
  const cardMat = finish(0xffb555,.41,.16,0xe6a44a,.42);
  const card = new Group();
  const paper = new Mesh(bevel(outline([[-.027,0],[.027,0],[.027,.057],[.02,.064],[-.027,.064]]),.0016,.0008),cardMat);
  card.add(paper);
  const mark = blocks(card,3,brass);
  for (let i=0; i<3; i++) mark(0x7b522f,-.004+.003*i,.041-.008*i,.003,.027-.006*i,.0014,.001);
  root.add(card);
  const amber = new Color(0xffb555), mint = new Color(0x8af1bf);
  const ease = MathUtils.smoothstep;

  return (g: Gesture) => {
    const w = g.weight, wait = w['needs-you'], yes = w.approved;
    const tap = (1-ease(g.phase,.78,1.27))*ease(g.phase,.48,.75);
    const greeting = g.reduced ? 0 : ease(g.presence,.53,.78)*(1-ease(g.presence,.89,1))*(1-w.unbound);
    const ripple = g.reduced ? .48 : .5+.5*Math.sin(g.t*2.15);
    let lead = 0;
    for (let i=0; i<small.length; i++) {
      const wave = Math.exp(-.58*(i-ripple*(small.length-1))**2);
      small[i].position.z = .176 + greeting*Math.max(0,.08-.013*i)
        + .045*w.thinking*wave + .005*w.idle*(i===1 ? 1 : 0);
      lead += wave*small[i].position.y;
    }
    const opening = .57*w.idle + .98*w.speaking + .36*w.thinking + .86*wait
      + yes*.86*(1-ease(g.phase,.63,1.09)) + .32*greeting;
    const extension = opening*.164;
    deep.position.z = .176+extension;
    room.visible = opening>.27;
    const rise = ease(opening,.29,.84);
    room.scale.set(1,Math.max(.001,rise),1);
    room.rotation.x = -.25*(1-rise);
    card.visible = wait+yes*(1-ease(g.phase,.47,.77))>.03;
    const offer = wait*(g.reduced ? 1 : ease(g.phase,.14,.98));
    const index = yes*(1-ease(g.phase,.22,.77));
    card.position.set(.041+.19*offer,.093+.094*offer+.041*index,.18+extension+.095*offer);
    card.rotation.set(.12-.22*offer,.15*offer,.17-.3*offer);
    cardMat.color.copy(amber).lerp(mint,yes);
    cardMat.emissive.copy(cardMat.color);
    const guide = w.speaking;
    const support = w.idle+guide+yes+greeting;
    g.left.x += .202*guide+.173*w.thinking+.106*wait+.194*yes;
    g.left.y += guide*(.415+.021*g.voice)+w.thinking*(.225+lead*.71)
      + .237*wait+.301*yes-.029*tap*yes;
    g.left.z += guide*(.115+extension-.02*g.voice)+.197*w.thinking+.116*wait+.12*yes;
    g.right.x -= .135*support+.11*w.unbound;
    g.right.y += support*(.228+.015*guide)+.282*wait+.222*w.unbound;
    g.right.z += support*(.088+extension)+wait*(.12+extension+.095*offer)+.131*w.unbound;
    g.yaw += -.14*guide + .18*w.unbound;
    g.pitch += .08*greeting+.068*guide-.06*wait+.12*tap*yes;
  };
}

export function create() {
  return perform({
    cut: 'shirt', sitter: 'atrium', finish: 'grain', anchor: 'orbit', bearing: .14, stride: .073,
    headpiece(head, surface) {
      portrait(head, 'atrium', surface);
      head.remove(head.children[1]);
      const face = head.children[0] as Mesh;
      const pattern = face.geometry.getAttribute('pattern');
      const position = face.geometry.getAttribute('position');
      const uv = face.geometry.getAttribute('uv');
      const iris = new Color(0x281812), catchlight = new Color(0xc3a179);
      const colors: number[] = [], tint = new Color();
      const palette = [0x916042,0x261a15,0xb5834d,0x472a21,0xceab85,0xe9c4a1,0x765138];
      for (let i=0; i<pattern.count; i++) {
        const y = position.getY(i), kind = pattern.getX(i);
        tint.setHex(palette[kind] ?? palette[0]);
        if (kind === 6) {
          const u = uv.getX(i), v = uv.getY(i);
          tint.setHex(0xa4876a);
          tint.lerp(iris,1-MathUtils.smoothstep(Math.hypot((u-.48)*2.4,(v-.51)*.71),.22,.37));
          tint.lerp(catchlight,1-MathUtils.smoothstep(Math.hypot((u-.424)*2.5,v-.69),.028,.108));
        }
        tint.multiplyScalar(.94+.06*Math.sin(444*y));
        colors.push(tint.r,tint.g,tint.b);
      }
      face.geometry.setAttribute('color',new Float32BufferAttribute(colors,3));
      const walnut = finish(0xffffff,.67,.04,0x73442e,.22);
      walnut.vertexColors = true;
      walnut.side = DoubleSide;
      face.material = walnut;
    },
    fittings({figure, finish: surface}) {
      const twill = finish(0x856044,.83,.03,0x674126,.19);
      const trousers = finish(0x453a31,.86,.02,0x3b2b23,.21);
      const leather = finish(0x66432c,.57,.05,0x523321,.18);
      const braid = finish(0xbd884c,.38,.54,0xa57846,.2);
      figure.traverse(node => {
        if (!(node instanceof Mesh)) return;
        if (node.material===surface.cloth) node.material=twill;
        if (node.material===surface.hair) node.material=trousers;
        if (node.material===surface.face) node.material=leather;
        if (node.material===surface.hem) node.material=braid;
      });
    },
  }, catalogue satisfies Instrument);
}
