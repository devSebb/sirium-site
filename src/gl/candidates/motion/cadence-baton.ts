import { perform } from './perform';
import { BackSide, LatheGeometry, MathUtils, Mesh, TubeGeometry, Vector2, Vector3, QuadraticBezierCurve3, type Material } from 'three';
import { finish, TONE } from '../kit';
import { gold, ink, light, type Instrument } from './instrument';

export const instrument: Instrument = root => {
  const brass = finish(TONE.gilt, .23, .68, TONE.brass, .65);
  const bronze = finish(TONE.bronze, .32, .56, TONE.bronze, .28);
  const edge = ink(gold);
  // Turn the handle and ferrules around X, then bow the tapered shaft upwards.
  const bow = (x: number) => .28 * Math.max(0, x - .05) ** 2;
  function turn(material: Material, ...profile: [number, number][]) {
    const geo = new LatheGeometry(profile.map(([x, r]) => new Vector2(r, x)), 24);
    geo.rotateZ(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + bow(p.getX(i)));
    geo.computeVertexNormals();
    root.add(new Mesh(geo, material));
  }
  turn(bronze, [-.09, 0], [-.084, .012], [-.068, .019], [-.05, .018],
    [-.024, .014], [.021, .012], [.042, .016], [.05, 0]);
  turn(brass, [-.094, 0], [-.091, .011], [-.082, .018], [-.071, .02], [-.069, 0]);
  turn(brass, [.031, 0], [.033, .018], [.041, .019], [.047, .015], [.057, .012],
    [.082, .009], [.115, .007], [.15, .006], [.18, .005], [.21, .004], [.232, .003], [.234, 0]);
  for (const [x, r] of [[-.072, .02], [-.058, .019], [.036, .019], [.049, .015]]) {
    turn(edge, [x - .002, r - .003], [x, r + .001], [x + .003, r + .001], [x + .004, r - .003]);
  }
  const spine = new QuadraticBezierCurve3(new Vector3(.05, .011, .006),
    new Vector3(.14, .004, .005), new Vector3(.232, .011, .002));
  root.add(new Mesh(new TubeGeometry(spine, 20, .002, 8), edge));

  const rim = ink(TONE.gilt);
  rim.side = BackSide;
  const agents = [0, 1, 2, 3].map(() => {
    const orb = light(.019);
    const border = new Mesh(orb.geometry, rim);
    border.scale.setScalar(1.09);
    orb.add(border);
    root.add(orb);
    return orb;
  });

  const { smoothstep, lerp } = MathUtils;
  return g => {
    const w = g.weight, wait = w['needs-you'], talk = w.speaking;
    const flash = g.mood === 'approved' ? w.approved * smoothstep(g.phase, .06, .46)
      * (1 - smoothstep(g.phase, .55, 1.08)) : 0;
    const sweep = Math.sin(g.t * 2.1);
    const tilt = -.14 * w.listening + (.15 + .06 * sweep) * w.thinking
      + talk * (.055 + .13 * g.voice) + .19 * wait + .27 * w.approved - .28 * flash;
    root.rotation.set(0, .08 + .32 * wait, tilt, 'YXZ');
    root.position.y += -.032 * w.listening + .034 * w.thinking + .02 * talk
      + .04 * wait + .025 * w.approved + .014 * flash;
    root.position.z += .077 * wait;
    g.right.set(0, -.025, 0).applyQuaternion(root.quaternion).add(root.position);
    g.yaw += .055 * w.thinking * sweep;
    g.pitch += .04 * w.thinking * Math.cos(g.t * 2.1);

    const exchange = w.thinking * Math.PI * (.5 + .5 * sweep);
    for (let i = 0; i < agents.length; i++) {
      const orb = agents[i], tip = i === 3;
      const side = i === 1 ? -1 : i === 2 ? 1 : 0;
      const rise = smoothstep(g.presence, .22 + .09 * i, .7 + .09 * i);
      const fold = smoothstep(w.unbound, .16 * (3 - i), .51 + .16 * (3 - i));
      const slot = i + side * .5 * (Math.cos(exchange) - 1);
      const x = -.017 + .074 * slot + (tip ? .023 : 0) * wait;
      const y = .065 + slot * (.048 - .008 * slot) + side * .043 * Math.sin(exchange)
        + .003 * Math.sin(1.55 * g.t - i) + (tip ? wait * .056 + talk * (.015 + .05 * g.voice) : 0);
      orb.position.set(lerp(lerp(x, .119, flash), .232, fold),
        lerp(lerp(bow(x) + .014, lerp(y, .14, flash), rise), .023, fold), 0);
      orb.signal(tip ? wait : 0, .26 * w.approved + .74 * flash);
      orb.scale.setScalar((.018 + .001 * i + (tip ? .007 : -.005) * wait + .01 * flash)
        * rise * (1 - .86 * fold));
    }
  };
};

export const create = () => perform({
  cut: 'pleat', sitter: 'baton', finish: 'silk', anchor: 'rail',
  spacing: 0.018, slim: true,
}, instrument);
