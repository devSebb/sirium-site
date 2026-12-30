import {
  BoxGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, MathUtils, Mesh,
  Object3D, SphereGeometry, Vector3,
} from 'three';
import { finish, TONE as T, type Candidate, type Mood } from '../kit';
import { Engraving, Hair } from './etch';
import { add, bell, cut, piping, type Section } from './form';
import { ink, light } from './instrument';
import { projection } from './projection';
import { sculpt } from './sculpt';
import { arm, leg } from './tailor';

const up = new Vector3(0, 1, 0);
const box = new BoxGeometry();
const joint = new SphereGeometry(1, 16, 10);
const skinTone = 0x875637;
const indigo = 0x292c3a;

function headModel(head: Group) {
  const pen = new Engraving();
  const bust = sculpt('atrium', pen);
  pen.patch(Hair, 168, 53, (u, v) => {
    const angle = u * 2 * Math.PI;
    const hairline = 148 + 47 * Math.cos(angle) - 5 * Math.sin(3 * angle);
    const rise = Math.sin(v * Math.PI / 2);
    const y = MathUtils.lerp(hairline, bust.height, rise);
    const [x, , z] = bust.skull(angle, y);
    const curl = 2.4 + 2.1 * Math.sin(47 * angle + 13 * v) * Math.cos(69 * v + 9 * angle)
      + 1.1 * Math.sin(61 * angle - 42 * v);
    const bulk = (4 + curl) * Math.cos(v * Math.PI / 2);
    return [x + bulk * Math.sin(angle), y + (6 + curl) * rise, z + bulk * Math.cos(angle)];
  }, 1, true);
  pen.mount(head, projection('silk', .02), 5, false);
  const face = head.children[0] as Mesh;
  head.remove(head.children[1]);
  const geo = face.geometry;
  const pattern = geo.getAttribute('pattern');
  const uv = geo.getAttribute('uv');
  const position = geo.getAttribute('position');
  const beard = new Color(0x4e392e);
  const colors = new Float32Array(pattern.count * 3);
  const tint = new Color();
  const palette = [skinTone, 0xc5a477, T.brass, 0x403027, 0x30231f, T.lightHot, 0x221810];
  for (let i = 0; i < pattern.count; i++) {
    const kind = pattern.getX(i);
    tint.setHex(palette[kind] ?? skinTone);
    if (kind === Hair) tint.multiplyScalar(.86 + .25 * Math.sin(uv.getX(i) * 221 + uv.getY(i) * 161) ** 2);
    if (kind === 0 && position.getZ(i) > .017) {
      const x = Math.abs(position.getX(i));
      const y = position.getY(i);
      const edge = .071 + .60 * x - .017 * bell((x-.025)/.011);
      const stubble = MathUtils.smoothstep(y,.038,.058) *
        (1-MathUtils.smoothstep(y,edge-.014,edge)) *
        (.64+.26*Math.sin(x*2437+y*3131)**2);
      tint.lerp(beard,stubble);
    }
    tint.toArray(colors, i * 3);
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors,3));
  const material = finish(0xffffff, .67, .03, 0x86654b, .16);
  material.vertexColors = true;
  material.side = DoubleSide;
  face.material = material;
}

function costume(body: Group) {
  const cloth = finish(indigo, .87, .04, indigo, .28);
  const skin = finish(skinTone, .66, .03, skinTone, .20);
  const stitch = finish(0x9c7650, .68, .26, T.brass, .12);
  const shoes = finish(0x442721, .38, .1, 0x442721, .18);
  const profile = (p: Vector3, a: number, y: number, ease: number) => {
    const side = Math.sin(a);
    const above = MathUtils.smoothstep(y, 1.09, 1.39);
    const below = 1 - MathUtils.smoothstep(y, .86, 1.09);
    const crown = MathUtils.smoothstep(y, 1.40, 1.53);
    p.set(side * (.132 + .052 * above + .024 * below - .133 * crown + ease),
      y, Math.cos(a) * (.100 + .015 * above + .003 * below - .064 * crown + ease) - .008*crown);
  };
  const torso: Section[] = [[.90,0,0],[1.0,0,0],[1.12,0,0],[1.25,0,0],
    [1.36,0,0],[1.42,0,0],[1.48,0,0],[1.53,0,0],[1.587,0,0]];
  add(body, cut(torso, (p,a) => profile(p,a,p.y,0), 64, 4), skin);
  const hem = (a: number) => 1.352 + .091 * Math.sin(a) + .026 * Math.cos(a);
  const fabric = (p: Vector3, a: number) => {
    const side = Math.sin(a);
    const v = p.y;
    const y = MathUtils.lerp(.855 - .057 * side, hem(a), v);
    const highShoulder = MathUtils.smoothstep(side, .43, .84);
    const pleat = .021 * (.5+.5*Math.sin(13 * a + 2.1 * v)) ** 3 * (1 - .48 * v);
    const shoulder = .029 * highShoulder * v ** 7;
    profile(p,a,y,.005+pleat+shoulder);
  };
  add(body, cut([[0,0,0],[.18,0,0],[.52,0,0],[.82,0,0],[1,0,0]], fabric, 112, 8), cloth);
  const p = new Vector3();
  for (const v of [.973, .995]) {
    const edge = Array.from({length: 65}, (_, i) => {
      fabric(p.set(0,v,0), i * Math.PI / 32);
      return [p.x * 1.007, p.y, p.z * 1.009];
    });
    piping(body, stitch, .0009, ...edge);
  }
  for (const a of [-.72, .56, .92]) {
    const seam = Array.from({length: 14}, (_, i) => {
      const v = i / 13;
      fabric(p.set(0,v,0), a + .23 * v);
      return [p.x * 1.008, p.y, p.z + .0013];
    });
    piping(body, stitch, .00115, ...seam);
  }
  const handFabric = { cloth: skin, skin, dark: cloth, hem: stitch, cable: finish(T.bronze, .43, .65) };
  const right = new Group();
  body.add(right);
  const rightHand = arm(right, 1, false, false, handFabric);
  const sleeve = right.children[0] as Mesh;
  sleeve.material = cloth;
  const shoulderFold = new Group();
  right.add(shoulderFold);
  add(shoulderFold, cut([
    [-.10,.035,.042],[0,.067,.073],[.14,.076,.077],[.22,.075,.076],[.29,.064,.068],
  ], (p, a) => {
    const fold = .004 * Math.sin(5 * a + 3 * p.y);
    p.x += Math.sin(a) * fold;
    p.z += Math.cos(a) * fold;
  }, 40), cloth);
  const leftHand = arm(body, -1, false, false, handFabric);
  return {
    pose(rightTarget: Vector3, leftTarget: Vector3) {
      rightHand(rightTarget);
      leftHand(leftTarget);
      shoulderFold.position.copy(sleeve.position);
      shoulderFold.quaternion.copy(sleeve.quaternion);
      shoulderFold.scale.copy(sleeve.scale);
    },
    pants: { ...handFabric, skin: shoes },
  };
}

function city(tray: Group) {
  const stone = finish(0xffffff, .68, .14, 0xb59d80, .16);
  const pieces = new InstancedMesh(box, stone, 240);
  const stamp = new Object3D(), color = new Color();
  pieces.count = 0;
  tray.add(pieces);
  function block(tint: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    stamp.position.set(x,y,z);
    stamp.scale.set(w,h,d);
    stamp.updateMatrix();
    pieces.setMatrixAt(pieces.count, stamp.matrix);
    pieces.setColorAt(pieces.count++, color.setHex(tint));
  }
  const deck: Section[] = [
    [-.031,.211,.101],[-.028,.234,.116],[-.013,.239,.119],[-.009,.239,.119],
    [0,.231,.115],[.001,0,0],
  ];
  const shape = (p: Vector3, a: number) => {
    p.x = Math.sign(p.x) * Math.abs(p.x / (Math.sin(a) || 1)) * Math.sqrt(Math.abs(Math.sin(a)));
    p.z = Math.sign(p.z) * Math.abs(p.z / (Math.cos(a) || 1)) * Math.sqrt(Math.abs(Math.cos(a)));
  };
  add(tray, cut(deck, shape, 64, 1), finish(T.walnut,.58,.14,T.walnut,.25));
  add(tray, cut([[-.012,.2395,.1195],[-.009,.2395,.1195]], shape, 64, 1), finish(T.gilt,.31,.64,T.brass,.25));
  block(T.travertine, 0,.003,0,.421,.006,.193);
  for (let i = 0; i < 5; i++) {
    block(i % 2 ? T.ceramicShade : T.ceramic, 0,.005+i*.0015,.091-i*.006,.147,.003,.009);
  }
  for (const [x,z,w,d,h,floors] of [
    [-.138,.028,.065,.060,.104,7], [0,-.027,.095,.080,.191,13], [.132,.018,.078,.070,.147,10],
  ]) {
    block(T.travertine,x,.01,z,w+.01,.01,d+.01);
    block(T.ink,x,.012+h/2,z,w-.008,h,d-.008);
    for (let floor = 1; floor <= floors; floor++) {
      block(T.ceramicShade,x,.012+h*floor/floors,z,w,.0025,d);
    }
    for (let i = 0; i <= 6; i++) {
      block(T.ceramic,x+w*(i/6-.5),.011+h/2,z,.0026,h,d+.001);
    }
    for (let i = 1; i < 5; i++) {
      const depth = z+d*(i/5-.5);
      block(T.ceramic,x,.012+h/2,depth,w+.001,h,.0026);
    }
    if (x) block(T.ceramic,x,.014+h,z,w+.008,.006,d+.008);
  }
  for (const x of [-.199,-.087,.084,.19]) {
    block(T.bronze,x,.015,.066,.013,.017,.013);
    block(0x626b4a,x,.024,.066,.018,.019,.016);
    block(T.gilt,x,.029,.064,.010,.012,.010);
  }
  const roof = new Group();
  const slab = finish(T.ceramic,.43,.30,T.light,.12);
  tray.add(roof);
  add(roof, new BoxGeometry(.107,.007,.091), slab);
  add(roof, new BoxGeometry(.085,.003,.070), finish(T.brass,.31,.64));
  return { roof, slab };
}

function linkage(parent: Group, side: number) {
  const ceramic = finish(T.ceramic,.37,.15,T.ceramic,.19);
  const bronze = finish(T.bronze,.32,.72,T.light,.10);
  const gold = finish(T.gilt,.28,.63,T.light,.22);
  function housing(radius: number) {
    const bearing = new Group();
    parent.add(bearing);
    const shell = add(bearing,joint,bronze);
    shell.scale.set(radius,radius,radius*.69);
    const cap = add(bearing,joint,gold,0,0,radius*.53);
    cap.scale.set(radius*.67,radius*.67,radius*.24);
    const screw = add(bearing,joint,bronze,0,0,radius*.73);
    screw.scale.set(radius*.25,radius*.25,radius*.14);
    return bearing;
  }
  function spar(width: number) {
    const link = new Group();
    parent.add(link);
    add(link,cut([
      [0,width*.60,width*.54],[.10,width,width*.70],[.26,width*.78,width*.57],
      [.72,width*.52,width*.63],[.93,width*.71,width*.65],[1,width*.6,width*.48],
    ], (p,a) => { p.x += .008 * Math.sin(Math.PI*p.y); p.z *= 1+.13*Math.cos(4*a); },24),ceramic);
    piping(link,gold,.0011,[0,.11,width*.71],[.007,.39,width*.59],[.002,.78,width*.62]);
    return link;
  }
  const base = housing(.026), elbow = housing(.020), wrist = housing(.015);
  const upper = spar(.015), fore = spar(.011);
  const claw = new Group();
  parent.add(claw);
  const fingers = [-1,1].map(j => {
    const finger = new Group();
    claw.add(finger);
    piping(finger,gold,.0028,[0,0,0],[j*.006,.022,0],[j*.004,.047,0],[j*.001,.053,0]);
    return finger;
  });
  const mount = new Vector3(side*.174,1.117,.061);
  const hinge = new Vector3(), knuckle = new Vector3(), axis = new Vector3(), pole = new Vector3();
  const toolDirection = new Vector3();
  function span(link: Group, from: Vector3, to: Vector3) {
    axis.subVectors(to,from);
    link.position.copy(from);
    link.scale.y=axis.length();
    link.quaternion.setFromUnitVectors(up,axis.normalize());
  }
  return (tip: Vector3, fold: number, open: number) => {
    toolDirection.set(-side*(.80-.62*fold),-.58+.51*fold,.22).normalize();
    knuckle.copy(tip).addScaledVector(toolDirection,-.053);
    axis.subVectors(knuckle,mount);
    const reach = axis.length();
    axis.normalize();
    pole.set(side*.96,.55-fold,.19).addScaledVector(axis,-pole.dot(axis)).normalize();
    const length = Math.max(.166,reach*.506);
    hinge.copy(mount).addScaledVector(axis,reach/2)
      .addScaledVector(pole,Math.sqrt(Math.max(0,length*length-reach*reach/4)));
    span(upper,mount,hinge);
    span(fore,hinge,knuckle);
    base.position.copy(mount);
    elbow.position.copy(hinge);
    wrist.position.copy(knuckle);
    claw.position.copy(knuckle);
    claw.quaternion.setFromUnitVectors(up,toolDirection);
    fingers[0].rotation.z = open;
    fingers[1].rotation.z = -open;
  };
}

export function create(): Candidate {
  const root = new Group(), figure = new Group(), body = new Group(), head = new Group(), tray = new Group();
  root.add(figure);
  figure.add(body);
  body.add(head,tray);
  head.position.set(0,1.496,-.006);
  headModel(head);
  const suit = costume(body);
  const walkRight = leg(figure,1,true,suit.pants), walkLeft = leg(figure,-1,true,suit.pants);
  const rightLink = linkage(body,1), leftLink = linkage(body,-1);
  const { roof, slab } = city(tray);
  const pulse = light(.008,T.mint);
  roof.add(pulse);
  pulse.position.y = .009;
  const seam = add(tray,box,ink(T.mint),0,.205,-.027);
  seam.scale.set(.103,.002,.088);
  const right = new Vector3(), left = new Vector3(), tipR = new Vector3(), tipL = new Vector3();
  let previous: Mood = 'idle', elapsed = 0, walk = 0;
  return {root, update(f) {
    if (f.mood !== previous) elapsed = 0;
    previous = f.mood;
    elapsed += f.dt;
    const t = f.reduced ? 0 : f.time;
    const w = f.weight, wait = w['needs-you'], away = w.unbound;
    const arrive = MathUtils.smoothstep(f.presence,0,1);
    const yes = w.approved;
    const fold = Math.max(away,1-arrive);
    const drift = Math.sin(t*1.55) * Number(!f.reduced);
    const speed = f.reduced ? 0 : Math.min(1,Math.hypot(f.travel.x,f.travel.z)*1.8+.52*(1-arrive)+.45*away);
    walk += f.dt * speed * 8;
    const stride = Math.sin(walk)*speed;
    root.visible = f.presence > .003;
    figure.scale.setScalar(.97*(.86+.14*arrive));
    figure.position.z = -.17*(1-arrive)-.13*away;
    figure.rotation.y = -.13 + .48*w.listening*f.look.yaw - 1.30*away + .27*(1-arrive);
    body.rotation.set(.027+.07*w.thinking-.04*w.listening,.028*drift,-.014+.014*drift-.036*wait);
    body.position.set(.005*drift+.012*stride,.003*drift+.008*stride*stride,-.036*w.thinking);
    walkRight(stride,Math.max(0,Math.cos(walk))*speed,.2*w.thinking,.045);
    walkLeft(-stride,Math.max(0,-Math.cos(walk))*speed,.2*w.thinking,.045);
    const nod = f.reduced ? .024 : .052*Math.sin(4*t)*f.voice;
    head.rotation.set(.10+.25*w.thinking-.15*w.listening+nod*w.speaking+f.look.pitch*.33,
      f.look.yaw*(.32+.50*w.listening)+.16*wait-.19*away,.02+.06*wait-.08*w.listening,'YXZ');
    tray.position.set(-.014*wait,.976+.022*w.listening-.033*away,.279-.035*away);
    right.set(tray.position.x+.221,tray.position.y-.020,tray.position.z+.008);
    left.set(tray.position.x-.221,tray.position.y-.020,tray.position.z+.008);
    suit.pose(right,left);
    const press = f.reduced ? 1 : MathUtils.smoothstep(elapsed,.05,.54);
    const release = f.reduced ? .55 : MathUtils.smoothstep(elapsed,.54,1.28);
    const flash = f.reduced ? .45 : Math.max(0,1-Math.abs(elapsed-.60)*5);
    roof.position.set(.164*wait,.207+.080*wait+.035*yes*(1-press),-.027+.038*wait);
    slab.emissive.setHex(wait > .05 ? T.amber : T.mint);
    slab.emissiveIntensity = .06+.62*wait+.72*yes*flash;
    pulse.visible = wait > .17 || yes*flash > .16;
    pulse.signal(wait,yes);
    seam.visible = yes*press > .85;
    tipR.copy(roof.position).add(tray.position);
    tipL.copy(tipR);
    tipR.x += .048;
    tipL.x -= .048+.088*wait;
    tipL.y -= .057*wait;
    const measure = .044*w.thinking*(1+.09*drift);
    tipR.x += measure+.076*w.idle+.051*yes*release;
    tipL.x -= measure+.076*w.idle+.051*yes*release;
    tipR.y += .047*w.listening+.038*w.thinking+.014*w.idle+.026*yes*release;
    tipL.y += .047*w.listening+.038*w.thinking+.014*w.idle+.026*yes*release;
    tipL.x += .083*w.speaking*(1+.5*Math.sin(t*2.7));
    tipL.y -= .106*w.speaking;
    tipL.z += .103*w.speaking;
    tipR.lerp(right,.76*fold);
    tipL.lerp(left,.76*fold);
    rightLink(tipR,fold,.04+.14*yes*release+.09*w.thinking);
    leftLink(tipL,fold,.04+.14*yes*release+.09*w.thinking);
  }};
}
