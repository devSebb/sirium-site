import { perform } from './perform';
import { BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  InstancedMesh, MathUtils, Object3D } from 'three';
import { TONE } from '../kit';
import { amber, gold, ink, ivory, light, mint, type Instrument } from './instrument';

const { sin, cos, PI } = Math;
const { lerp, smoothstep } = MathUtils;
const count = 49;

export const instrument: Instrument = root => {
  // Half a folded sheet, nose along +X. The bright leading fold turns over a bronze keel.
  const points = [
    .66,.08,0, .22,.06,.08, -.55,-.12,0, -.28,.03,.14,
    -.63,.23,1, -.05,.18,.55, -.76,.05,.29, .12,-.16,0,
  ];
  const triangles = [0,1,7, 7,1,2, 1,3,2, 2,3,6, 1,5,3, 5,4,3, 3,4,6];
  const colors: number[] = [];
  for (const tint of [ivory,TONE.bronze,TONE.gilt,gold,ivory,gold,TONE.brass]) {
    const c = new Color(tint);
    for (let j = 0; j < 3; j++) colors.push(c.r,c.g,c.b);
  }
  const material = ink(0xffffff);
  material.vertexColors = true;
  material.side = DoubleSide;
  const wings = [1,-1].map(side => {
    const geo = new BufferGeometry();
    const xyz = triangles.flatMap(i => [points[i*3], points[i*3+1], side * points[i*3+2]]);
    geo.setAttribute('position', new Float32BufferAttribute(xyz, 3));
    geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    const wing = new InstancedMesh(geo, material, count);
    wing.instanceMatrix.setUsage(DynamicDrawUsage);
    wing.setColorAt(0, new Color());
    wing.instanceColor!.setUsage(DynamicDrawUsage);
    wing.frustumCulled = false;
    root.add(wing);
    return wing;
  });
  const bird = new Object3D(), heart = light(.014);
  const tint = new Color(), honey = new Color(amber), jade = new Color(mint);
  root.add(heart);

  return g => {
    const w = g.weight, t = g.t, ask = w['needs-you'], yes = w.approved, down = w.unbound;
    const listen = w.listening, think = w.thinking, talk = w.speaking;
    const lift = g.mood === 'approved' ? yes * smoothstep(g.phase,.03,.34)
      * (1 - smoothstep(g.phase,.34,1.12)) : 0;
    const cue = sin(1.36*t), voice = talk * g.voice;
    const start = .83 + .09*cue*(1-ask) + .36*listen - .83*ask + .24*yes;
    const height = .26 + .025*cue - .09*listen + .065*think + .09*voice + .08*yes + .045*lift;
    g.right.set(.29 + .024*cue - .205*ask + .058*listen, 1.03+height-.125-.25*down, .273+.066*ask);
    g.left.set(-.265+.18*ask-.07*listen, .96+.12*listen+.215*ask+.14*yes+.07*think-.13*down,
      .19+.15*ask+.09*listen+.055*yes);
    g.yaw += .065*cue + .085*think*sin(t*2);
    heart.signal(ask, lift);
    for (let i = 0; i < count; i++) {
      const u = i/count, lane = i%2 ? 1 : -1, trail = Math.min(1,i*.25);
      const wave = 1.36*t - 10*u, weave = 2.1*t - 15*u;
      const spread = trail*(.045*sin(i*2.4) + .024*cos(weave));
      const arc = 9.4 - 7*listen - 2.8*yes - 4*talk + 2*down;
      let angle = start - arc*u + trail*(.16*sin(wave)+.07*sin(i*5.1));
      angle += think*lane*trail*(PI/2 + .35*sin(weave));
      angle = lerp(angle, lane*(.36+1.94*u), ask*trail);
      const radius = .386 + spread + .026*ask + .018*lift;
      const drift = trail*(.042*sin(i*3.7)+.055*sin(wave));
      let y = height - .86*u + drift + think*.09*lane*trail*cos(weave);
      y += listen*(.86*u-.19*sin(PI*u)) + yes*(.86*u-.05+.055*cos(PI*4*u));
      y += talk*(.61*u+(.06+.095*g.voice)*sin(weave)*trail);
      y = lerp(y, .26-.54*u+.45*drift, ask);
      y = lerp(y, -.65-.26*u+.25*drift, down);
      bird.position.set(radius*sin(angle), Math.min(.425,y), radius*cos(angle));
      const rise = smoothstep(g.presence,.05+.55*u,.44+.55*u);
      const size = (i ? .041+.009*sin(i*4.3) : .069+.009*ask)*rise*(1-.55*down);
      bird.scale.setScalar(size);
      const bank = .49*sin(wave)+.22*think*cos(weave)+.32*lift;
      const fold = .28+.34*sin(t*4.4-13*u+.45*sin(i))+.72*down+.24*ask;
      tint.setScalar(i ? .83+.18*cos(i*2.7) : 1.65).lerp(honey,ask).lerp(jade,lift);
      for (let j = 0; j < 2; j++) {
        bird.rotation.set(bank+(j ? fold : -fold), angle, .16+.19*cos(wave)+.24*voice, 'YZX');
        bird.updateMatrix();
        wings[j].setMatrixAt(i,bird.matrix);
        wings[j].setColorAt(i,tint);
      }
      if (!i) {
        heart.position.copy(bird.position);
        heart.scale.setScalar(size*.22);
      }
    }
    for (const wing of wings) {
      wing.instanceMatrix.needsUpdate = true;
      wing.instanceColor!.needsUpdate = true;
    }
  };
};

export const create = () => perform({
  cut: 'pleat', sitter: 'murmuration', finish: 'porcelain', anchor: 'orbit',
  spacing: 0.022, slim: true,
}, instrument);
