import { perform } from './perform';
import { BoxGeometry, BufferGeometry, CircleGeometry, Color, Float32BufferAttribute, Group,
  LineBasicMaterial, LineSegments, Mesh } from 'three';
import { TONE } from '../kit';
import { amber, gold, ink, ivory, light, mint, ring, type Instrument } from './instrument';

export const instrument: Instrument = root => {
  const plan = new Group();
  root.add(plan);
  const glass = ink(TONE.bronze);
  glass.transparent = true;
  glass.opacity = .55;
  glass.depthWrite = false;
  const plate = new Mesh(new CircleGeometry(.108, 72), glass);
  plate.rotation.x = -Math.PI / 2;
  const lip = ring(.108, .0028, TONE.bronze);
  lip.position.y = -.003;
  plan.add(plate, lip, ring(.108, .0016), ring(.098, .0008, TONE.gilt));

  const lines = (points: number[], color: number) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    plan.add(new LineSegments(geometry, new LineBasicMaterial({ color, toneMapped: false })));
  };
  const grid: number[] = [];
  for (let i = -6; i <= 6; i++) {
    const a = i * .015, b = Math.sqrt(.098 ** 2 - a * a);
    grid.push(a,.001,-b, a,.001,b, -b,.001,a, b,.001,a);
  }
  lines(grid, TONE.brass);

  const elevations: number[] = [];
  const crystal = ink(TONE.gilt);
  crystal.transparent = true;
  crystal.opacity = .48;
  crystal.depthWrite = false;
  function tower(x: number, z: number, levels: number) {
    const h = levels * .014;
    const block = new Mesh(new BoxGeometry(.03, h, .03), crystal);
    block.position.set(x, h / 2, z);
    plan.add(block);
    for (const s of [-.015, .015]) {
      for (const t of [-.015, .015]) elevations.push(x+s,0,z+t, x+s,h,z+t);
      for (let i = 0; i <= levels; i++) {
        const y = i * .014;
        elevations.push(x+s,y,z-.015, x+s,y,z+.015, x-.015,y,z+s, x+.015,y,z+s);
      }
    }
  }
  tower(-.06, -.03, 3);
  tower(.045, -.045, 5);
  tower(.075, 0, 2);
  lines(elevations, gold);

  // Two concentric reveals frame the central aisle.
  for (const radius of [.029, .036]) {
    const width = radius === .029 ? .0034 : .0015;
    const arch = ring(radius, width, gold, Math.PI);
    arch.rotation.x = 0;
    arch.position.set(0, .047, -.03);
    plan.add(arch);
    for (const side of [-1, 1]) {
      const post = new Mesh(new BoxGeometry(width * 2, .047, width * 2), arch.material);
      post.position.set(side * radius, .0235, -.03);
      plan.add(post);
    }
  }

  const chosen = light(.011), center = light(.008), east = light(.008);
  const seal = ring(.02, .002, mint);
  chosen.position.set(-.06, .025, .045);
  center.position.set(0, .023, 0);
  east.position.set(.045, .019, .06);
  seal.position.copy(chosen.position);
  plan.add(chosen, center, east, seal);
  const warm = new Color(ivory), request = new Color(amber);

  return g => {
    const w = g.weight, wait = w['needs-you'], focus = w.thinking + wait + w.approved;
    const lift = .028 * w.listening + .018 * wait;
    root.position.y += lift + .003 * Math.sin(g.t * 1.3);
    g.right.y += lift;
    root.position.z += .032 * wait;
    g.right.z += .032 * wait;
    root.rotation.x = .39 + .19 * w.thinking - .12 * wait;
    plan.rotation.y = .927 * focus + (1 - focus) * .09 * Math.sin(g.t * .65);
    plan.scale.y = 1 - .94 * w.unbound;
    plan.scale.x = plan.scale.z = 1 - .7 * w.unbound;
    center.position.y = .023 + .035 * w.listening + .019 * g.voice;
    chosen.position.y = .025 + .045 * wait + .012 * w.thinking;
    chosen.scale.setScalar(.011 + .005 * wait + .003 * g.voice);
    chosen.signal(wait, w.approved);
    lip.material.color.setHex(TONE.bronze).lerp(request, wait);
    center.material.color.copy(warm).lerp(request, g.voice);
    const close = g.mood === 'approved' ? Math.min(1, g.phase / .72) : 1;
    seal.visible = w.approved > .01;
    seal.scale.setScalar(w.approved * (1.6 - .6 * close));
    seal.position.y = .004 + .04 * (1 - close);
    seal.geometry.setDrawRange(0, 42 * Math.ceil(72 * Math.min(1, close * 1.6)));
  };
};

export const create = () => perform({
  cut: 'tunic', sitter: 'dial', finish: 'slice', anchor: 'palm',
  spacing: 0.02, slim: true,
}, instrument);
