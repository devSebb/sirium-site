import { perform } from './perform';
import { BoxGeometry, Color, Group, InstancedMesh, Object3D } from 'three';
import { finish, TONE as T } from '../kit';
import { ink, light, mint, ring, type Instrument } from './instrument';

const cube = new BoxGeometry();
export const instrument: Instrument = root => {
  // Model dimensions in millimetres. Each assembly has a solid and a luminous inlay pass.
  const model = new Group(), choir = new Group(), room = new Group();
  model.scale.setScalar(.001);
  root.add(model);
  model.add(choir, room);
  const stamp = new Object3D(), tint = new Color();
  function assembly(parent: Group, capacity: number) {
    const body = new InstancedMesh(cube, finish(0xffffff, .39, .22), capacity);
    const trim = new InstancedMesh(cube, ink(0xffffff), capacity);
    body.count = trim.count = 0;
    parent.add(body, trim);
    function block(color: number, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0) {
      const batch = color === T.light || color === T.lightHot ? trim : body;
      stamp.position.set(x, y, z);
      stamp.scale.set(w, h, d);
      stamp.rotation.z = angle;
      stamp.updateMatrix();
      batch.setMatrixAt(batch.count, stamp.matrix);
      batch.setColorAt(batch.count++, tint.setHex(color));
    }
    return { block, body };
  }
  const { block } = assembly(model, 160);
  block(T.bronze, 0, 5, 0, 440, 10, 182);
  block(T.light, 0, 10, 0, 456, 2, 194);
  block(T.walnut, 0, 18, 0, 460, 14, 198);
  block(T.brass, 0, 26, 0, 464, 3, 202);
  block(T.walnut, 0, 28, 0, 454, 2, 192);
  for (let i = -7; i <= 7; i++) block(T.gilt, i * 30, 29, 0, 1.4, 1, 190);
  for (let i = -3; i <= 3; i++) block(T.gilt, 0, 29, i * 30, 450, 1, 1.4);
  for (const s of [-1, 1]) {
    block(T.gilt, s * 209, 18, 0, 15, 17, 201);
    block(T.light, s * 209, 18, 101, 7, 7, 2, Math.PI / 4);
    block(T.brass, 129 + s * 30, 31, 65, 4, 4, 72);
  }
  // Concentric archivolts, with a projecting keystone at the crown.
  function arch(r: number, width: number, depth: number, z: number, color: number) {
    for (const s of [-1, 1]) block(color, s * r, 74, z, width, 88, depth);
    for (let i = -10; i <= 10; i++) {
      const a = i * Math.PI / 21;
      block(color, -r * Math.sin(a), 118 + r * Math.cos(a), z, (r + width / 2) * .153, width, depth, a);
    }
  }
  arch(59, 32, 96, -22, T.bronze);
  arch(58, 24, 9, 29, T.gilt);
  arch(46, 4, 5, 35, T.lightHot);
  arch(73, 3, 4, 28, T.light);
  block(T.gilt, 0, 180, 36, 16, 36, 10);
  block(T.lightHot, 0, 182, 43, 9, 9, 5, Math.PI / 4);
  for (const s of [-1, 1]) {
    block(T.brass, 59 * s, 38, -19, 40, 16, 116);
    block(T.light, 59 * s, 117, -19, 38, 4, 113);
  }
  const row = assembly(choir, 64), drawer = assembly(room, 24);
  function tower(parent: Group, build: typeof block, x: number, z: number, w: number, h: number) {
    build(T.bronze, x, 36, z, w + 6, 10, 61);
    build(T.ceramicShade, x, 40 + h / 2, z, w, h, 52);
    for (let i = -2; i <= 2; i++) build(T.ceramic, x + i * w / 5, 40 + h / 2, z, w * .14, h, 59);
    build(T.brass, x, h + 41, z, w + 6, 7, 64);
    build(T.light, x, h + 45, z, w + 3, 2, 61);
    build(T.ceramic, x, h + 49, z, w - 8, 6, 45);
    build(T.bronze, x, h + 55, z, 17, 7, 17);
    const lamp = light(7);
    lamp.position.set(x, h + 64, z);
    parent.add(lamp);
    return lamp;
  }
  tower(choir, row.block, -125, -44, 72, 87);
  tower(choir, row.block, 137, -44, 86, 68);
  tower(model, block, -163, 43, 88, 40);
  const beacon = tower(room, drawer.block, 129, 54, 78, 46);
  for (const s of [-1, 1]) drawer.block(T.gilt, 129 + s * 30, 31, 22, 5, 5, 66);
  const trace = light(9), seal = ring(84, 3, mint, Math.PI);
  // Reveal complete tube sections from both jambs toward the keystone.
  const indices = seal.geometry.index!.array, source = indices.slice();
  for (let i = 0; i < 72; i++) {
    const section = i % 2 ? 71 - (i >> 1) : i >> 1;
    for (let j = 0; j < 7; j++) {
      const start = (j * 72 + section) * 6;
      indices.set(source.subarray(start, start + 6), i * 42 + j * 6);
    }
  }
  seal.rotation.x = 0;
  seal.position.set(0, 118, 39);
  model.add(trace, seal);
  return g => {
    const w = g.weight, wait = w['needs-you'], yes = w.approved;
    const lift = .023 * w.listening + .014 * yes;
    root.rotation.x=.11*w.thinking-.035*wait;
    root.rotation.y=.19*w.thinking*Math.sin(g.t*1.65);
    root.position.y += lift;
    g.left.y += lift;
    g.right.y += lift + .008 * w.speaking * g.voice;
    choir.position.y = w.speaking * (6 + 25 * g.voice);
    room.position.set(0, wait * 14, wait * 78);
    drawer.body.material.emissive.setHex(T.amber).multiplyScalar(wait * .76);
    beacon.signal(wait, yes);
    beacon.scale.setScalar(7 + 6 * wait + 3 * yes);
    const u = Math.sin(g.t * 1.65);
    trace.visible = w.thinking > .01;
    trace.scale.setScalar(9 * w.thinking);
    trace.position.set(157 * u, 51 + 27 * (1 - u * u), 85);
    const closure = g.mood === 'approved' ? Math.min(1, g.phase * 1.45) : 1;
    seal.visible = yes > .01;
    seal.geometry.setDrawRange(0, Math.floor(72 * closure) * 42);
    seal.scale.setScalar(.91 + .09 * yes + .06 * yes * g.beat);
    seal.material.color.setHex(T.bronze).lerp(tint.setHex(mint), yes);
  };
};

export const create = () => perform({
  cut: 'mantle', sitter: 'atrium', finish: 'slice', anchor: 'table',
  spacing: 0.022, stride: 0.135, lean: 0.035,
}, instrument);
