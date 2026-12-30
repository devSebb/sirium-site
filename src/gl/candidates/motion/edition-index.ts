import { perform } from './perform';
import { BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, MathUtils, Mesh } from 'three';
import { glow, TONE } from '../kit';
import { amber, gold, ink, ivory, mint, type Instrument } from './instrument';

export const instrument: Instrument = root => {
  // Section the glass vertically so both faces and the cut edges flex together.
  const points: number[] = [], colors: number[] = [], bent: number[] = [];
  const hot = new Color(ivory), honey = new Color(gold), shade = new Color(TONE.bronze);
  const tint = new Color();
  function vertex(x: number, y: number, z: number, edge: boolean) {
    points.push(x, y, z);
    bent.push(x, y, z + .48 * (x + .078) ** 2);
    tint.copy(honey).lerp(shade, .27 - 1.9 * y + .13 * Math.sin(38 * x));
    if (edge) tint.copy(hot);
    colors.push(tint.r, tint.g, tint.b);
  }
  const d = .0025, h = .058, r = .031, sill = -.037;
  const quad = [0, 1, 2, 2, 1, 3];
  function wall(x: number, low: number, high: number) {
    for (const i of quad) vertex(x, i & 1 ? high : low, i < 2 ? -d : d, true);
  }
  function strip(a: number, b: number, low: number, high: number, rise = 0) {
    for (const side of [-d, d]) {
      for (let row = 0; row < 3; row++) {
        for (const i of quad) {
          const y0 = low + (i & 1 ? rise : 0);
          const line = row + (i < 2 ? 0 : 1);
          const y = line < 2 ? y0 + line * .003 : high - (3 - line) * .003;
          vertex(i & 1 ? b : a, y, side, row !== 1);
        }
      }
    }
    for (const upper of [false, true])
      for (const i of quad)
        vertex(i & 1 ? b : a, upper ? high : low + (i & 1 ? rise : 0), i < 2 ? -d : d, true);
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 10; i++) strip(sign * (r + i * .007), sign * (r + (i + 1) * .007), -h, h);
    wall(sign * r, sill, .007);
    wall(sign * .101, -h, h);
  }
  for (let i = 0; i < 24; i++) {
    const u = i * Math.PI / 24, v = (i + 1) * Math.PI / 24;
    const a = -r * Math.cos(u), b = -r * Math.cos(v);
    strip(a, b, -h, sill);
    strip(a, b, .007 + r * Math.sin(u), h, r * (Math.sin(v) - Math.sin(u)));
  }
  const glass = new BufferGeometry();
  glass.setAttribute('position', new Float32BufferAttribute(points, 3));
  glass.setAttribute('color', new Float32BufferAttribute(colors, 3));
  glass.morphAttributes.position = [new Float32BufferAttribute(bent, 3)];
  const card = new Mesh(glass, ink(0xffffff));
  card.material.vertexColors = true;
  card.material.side = DoubleSide;
  const seal = new Mesh(new BoxGeometry(.064, .005, .006), ink(mint));
  root.add(card, seal);
  const halos = [-1, 1].map(sign => {
    const halo = glow(gold, .15, .38);
    halo.position.set(.067 * sign, 0, .004);
    root.add(halo);
    return halo;
  });
  const waitColor = new Color(amber), clear = new Color(0xffffff), yes = new Color(mint);
  let approvalTime = 0, thoughtTime = 0;
  return g => {
    const { listening, thinking, speaking, 'needs-you': wait, approved } = g.weight;
    if (g.mood === 'approved') approvalTime = g.phase;
    if (g.mood === 'thinking') thoughtTime = g.phase;
    const pocket = approved * MathUtils.smoothstep(approvalTime, .58, 1.48);
    const turn = thinking * MathUtils.smoothstep(thoughtTime, .18, 1.55);
    const lift = listening * .65 + thinking + speaking + wait + approved - pocket;
    const stress = speaking * g.voice;
    root.rotation.set(-.12 * listening, -1.43 * (1 - lift) - 1.55 * turn + .07 * speaking,
      -.19 * (1 - lift) + .045 * stress, 'YXZ');
    root.scale.setScalar(Math.max(.0001, 1 - pocket));
    card.visible = pocket < .999;
    g.right.set(.224 + .006 * lift - .055 * pocket, .89 + .318 * lift + .077 * pocket + .01 * stress,
      .04 + .198 * lift + .05 * wait + .054 * pocket);
    root.position.set(.078, .039, .002).multiplyScalar(root.scale.x).applyQuaternion(root.quaternion).add(g.right);
    card.morphTargetInfluences![0] = stress;
    card.material.color.copy(clear).lerp(waitColor, wait).lerp(yes, approved);
    const close = MathUtils.smoothstep(approvalTime, .12, .56);
    seal.visible = approved > .01 && close < 1;
    seal.position.y = .038 - .075 * close;
    seal.scale.x = approved * Math.sqrt(1 - MathUtils.clamp((seal.position.y - .007) / r, 0, 1) ** 2);
    for (let i = 0; i < 2; i++) {
      const halo = halos[i]!;
      halo.material.color.copy(honey).lerp(waitColor, wait).lerp(yes, approved);
      halo.visible = card.visible;
      halo.material.opacity = .24 + .26 * lift + .15 * stress;
    }
  };
};

export const create = () => perform({
  cut: 'blazer', hair: 'bob', finish: 'glass', anchor: 'palm',
  spacing: 0.021, glasses: true, slim: true,
}, instrument);
