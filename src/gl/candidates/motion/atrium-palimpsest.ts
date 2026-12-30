import { perform } from './perform';
import { BoxGeometry, Color, Group, InstancedMesh, Mesh, Object3D, TorusGeometry } from 'three';
import { finish, TONE as T } from '../kit';
import { amber, gold, ink, ivory, light, mint, type Instrument } from './instrument';

const cube = new BoxGeometry();
export const instrument: Instrument = root => {
  const book = new Group(), drum = new Group(), stamp = new Object3D(), tint = new Color();
  book.scale.setScalar(.001);
  root.add(book);
  book.add(drum);
  const foil = ink(0xffffff), metal = finish(0xffffff, .42, .36);
  function batch(parent: Group, lit: boolean, count: number) {
    const mesh = new InstancedMesh(cube, lit ? foil : metal, count);
    mesh.count = 0;
    parent.add(mesh);
    return (c: number, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, roll = 0) => {
      stamp.position.set(x, y, z);
      stamp.rotation.set(0, yaw, roll);
      stamp.scale.set(w, h, d);
      stamp.updateMatrix();
      mesh.setMatrixAt(mesh.count, stamp.matrix);
      mesh.setColorAt(mesh.count++, tint.setHex(c));
    };
  }
  const bind = batch(book, false, 40), sheet = batch(book, true, 32);
  bind(T.bronze, 0, 14, 0, 29, 28, 208);
  for (const s of [-1, 1]) {
    const a = s * .105;
    bind(T.walnut, s * 117, 18, 0, 234, 12, 206, 0, a);
    sheet(gold, s * 117, 24, 0, 233, 2, 207, 0, a);
    bind(T.gilt, s * 114, 31, 0, 224, 15, 196, 0, a);
    for (let i = 0; i < 3; i++) sheet(T.travertine, s * 114, 27 + i * 5, 0, 225, 3, 197, 0, a);
    // Shingled signatures curl back down at the fore-edge.
    for (let i = 0; i < 6; i++) {
      const x = 20 + 37 * i, slope = .245 - .0016 * x;
      sheet(ivory, s * x, 29 + x * (.245 - .0008 * x), 0, 39, 5, 198, 0, s * slope);
    }
    for (const z of [-88, 88]) bind(T.brass, s * 151, 49, z, 127, 2, 2);
    bind(T.bronze, s * 210, 48.5, 0, 2, 2, 177, 0);
    for (let i = -2; i <= 2; i++) bind(T.brass, s * 161, 51, i * 13, 52 - i * i * 6, 1, 2);
    bind(T.brass, s * 219, 30, 99, 29, 14, 10, 0, a);
  }
  const stone = batch(drum, false, 144), line = batch(drum, true, 144);
  const hinges = Array.from({length: 8}, (_, i) => {
    const a = i * Math.PI / 4, x = Math.sin(a), z = Math.cos(a);
    const foot = new Group();
    foot.position.set(83 * Math.sin(a + Math.PI / 8), 51, 83 * Math.cos(a + Math.PI / 8));
    book.add(foot);
    const post = batch(foot, false, 3);
    post(T.bronze, 0, 36, 0, 13, 72, 13);
    post(T.ceramic, 0, 36, 6, 7, 66, 3);
    post(T.gilt, 0, 5, 0, 18, 10, 18);
    bind(T.bronze, foot.position.x, 44, foot.position.z, 19, 15, 19);
    stone(T.bronze, 77*x, 33, 77*z, 66, 12, 15, a);
    line(gold, 77*x, 39, 77*z, 70, 3, 17, a);
    for (let j = -6; j <= 6; j++) {
      const b = j * Math.PI / 13, u = -28 * Math.sin(b), v = 28 * Math.cos(b);
      stone(T.bronze, 77*x+u*z, v, 77*z-u*x, 8, 10, 11, a, b);
      line(ivory, 83*x+u*z, v, 83*z-u*x, 7.5, 3, 2, a, b);
    }
    return foot;
  });
  const rib = new TorusGeometry(77, 2.3, 6, 32, Math.PI);
  const edge = ink(gold), bronze = finish(T.bronze, .35, .52);
  const vault = Array.from({length: 9}, (_, i) => {
    const bow = new Mesh(rib, i % 2 ? bronze : edge);
    bow.position.y = 41;
    drum.add(bow);
    return bow;
  });
  const jewel = light(9);
  drum.add(jewel);
  return g => {
    const w = g.weight, ask = w['needs-you'], yes = w.approved, flash = yes * g.beat;
    const wave = Math.sin(g.t * 1.65), speech = w.speaking * g.voice;
    const lift = .026 * w.listening + .016 * ask - .012 * yes;
    root.position.y += lift;
    g.left.y += lift + .016;
    g.right.y += lift + .016;
    // Parallel hinges keep the cornice level throughout the lateral throw.
    const angle = g.presence * (.41*w.idle + .18*w.listening + .98*wave*w.thinking + .52*w.speaking - .45*speech
      - .82*ask + 1.38*w.unbound) + 1.38*(1 - g.presence);
    for (let i = 0; i < hinges.length; i++) hinges[i]!.rotation.z = angle;
    drum.position.set(-72*Math.sin(angle), 51 + 72*Math.cos(angle), 0);
    const fold = g.presence * (.48*w.idle + (.69 + .55*wave)*w.thinking + .8*w.speaking - .67*speech + .07*ask + 1.5*w.unbound) + 1.5*(1 - g.presence);
    for (let i = 0; i < vault.length; i++) vault[i]!.rotation.x = fold + (i-4)*(1.51-fold)/4;
    jewel.position.set(0, 41 + 77*Math.cos(fold), 77*Math.sin(fold));
    jewel.scale.setScalar(9 + 11*ask + 4*speech + 5*flash);
    jewel.signal(ask, flash);
    edge.color.setHex(gold).lerp(tint.setHex(amber), ask).lerp(tint.setHex(mint), flash);
  };
};

export const create = () => perform({
  cut: 'blazer', hair: 'knot', finish: 'grain', anchor: 'table',
  spacing: 0.014, slim: true, glasses: true,
}, instrument);
