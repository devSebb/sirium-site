import { perform } from './perform';
import { BackSide, type BufferAttribute, Color, DoubleSide, DynamicDrawUsage, LatheGeometry, MathUtils,
  Mesh, PlaneGeometry, Vector2, Vector3 } from 'three';
import { finish, TONE } from '../kit';
import { amber, gold, ink, ivory, light, mint, ring, type Instrument } from './instrument';

export const instrument: Instrument = root => {
  const bronze = finish(TONE.bronze, .28, .56, TONE.bronze, .35);
  const socket = new LatheGeometry([[0,0],[.028,0],[.037,.006],[.037,.011],
    [.023,.018],[.017,.032],[.012,.036],[0,.036]].map(([r,y]) => new Vector2(r,y)), 32);
  const ends = [-1,1].map(() => {
    const foot = new Mesh(socket, bronze);
    const lip = ring(.036, .002), neck = ring(.017, .0025);
    lip.position.y = .01;
    neck.position.y = .031;
    foot.add(lip, neck);
    root.add(foot);
    return foot;
  });
  const border = ink(TONE.brass);
  border.side = BackSide;
  const notes = [-1,0,1].map(() => {
    const note = light(.023);
    const rim = new Mesh(note.geometry, border);
    rim.scale.setScalar(1.1);
    note.add(rim);
    root.add(note);
    return note;
  });
  const steps = 80;
  const silk = [-3,-2,-1,0,1,2,3].map(index => {
    const material = ink();
    material.side = DoubleSide;
    const strip = new Mesh(new PlaneGeometry(1, 1, steps, 1), material);
    strip.frustumCulled = false;
    root.add(strip);
    const points = strip.geometry.attributes.position as BufferAttribute;
    points.setUsage(DynamicDrawUsage);
    const base = new Color(index === 0 ? ivory : Math.abs(index) === 3 ? TONE.gilt : gold);
    return { points, material, base, offset: index / 3 };
  });
  const request = new Color(amber), accept = new Color(mint), p = new Vector3();
  const { sin, cos, PI } = Math;
  let span = 0, tilt = 0, phase = 0, bow = 0, ripple = 0, fan = 0, twist = 0;
  // A standing envelope pins every travelling harmonic to both ferrules.
  function sample(u: number, s: number, out: Vector3) {
    const a = PI * u, envelope = sin(a), wave = 2.6 * a - phase;
    const y = bow + ripple * sin(wave) + s * fan * cos(2 * a - twist);
    out.set(span * (2*u-1), .036 + tilt * (2*u-1) + envelope * y,
      envelope * (.48 * ripple * cos(wave) + s * .033 * sin(2 * a - twist)));
  }
  return g => {
    const w = g.weight, wait = w['needs-you'], done = w.approved, think = w.thinking;
    const flash = g.mood === 'approved' ? done * g.beat : 0;
    const open = MathUtils.smoothstep(g.presence, .12, .94) * (1 - w.unbound);
    const voice = g.voice, drift = sin(.84 * g.t), search = sin(2.1 * g.t);
    span = .15 + open * (.108 + .018 * done + .018 * voice - .035 * w.listening);
    tilt = open * (.013 * drift * w.idle + .044 * search * think + .033 * wait + .021 * voice);
    root.position.y += .062 * w.listening + .025 * think + .033 * wait + .019 * flash;
    root.position.z += .003 * wait;
    for (let i = 0; i < 2; i++) {
      const sign = 2*i-1;
      ends[i].position.set(sign * span, sign * tilt, 0);
      const palm = i ? g.right : g.left;
      palm.copy(ends[i].position).add(root.position);
      palm.y -= .02;
    }
    phase = .93 * g.t + 1.45 * think * search + 1.1 * voice;
    twist = .82 * drift * (1 - wait - done) + 2.5 * think * search + .85 * voice;
    bow = open * (.105 + .053 * w.listening + .077 * wait - .058 * done + .04 * flash + .027 * voice);
    ripple = open * (.071 * w.idle + .023 * w.listening + .098 * think + .054 * w.speaking + .058 * voice);
    fan = open * (.043 + .019 * think + .038 * voice - .027 * done + .02 * wait);
    for (const strand of silk) {
      const { points, material, base, offset } = strand;
      material.color.copy(base).lerp(request, wait).lerp(accept, flash);
      const width = offset === 0 ? .0036 : .00155;
      for (let j = 0; j <= steps; j++) {
        sample(j / steps, offset, p);
        points.setXYZ(j, p.x, p.y + width, p.z);
        points.setXYZ(j + steps + 1, p.x, p.y - width, p.z);
      }
      points.needsUpdate = true;
    }
    for (let i = 0; i < 3; i++) {
      const note = notes[i], side = i - 1;
      const glide = (.097 + .045 * think) * sin(phase - side * .82) * (1 - wait - done);
      sample(.5 + side * (.276 + .043 * wait - .064 * voice) + glide, 0, note.position);
      note.signal(wait, flash + .22 * (done - flash));
      note.scale.setScalar(open * (.022 + .006 * voice + .005 * flash + (side ? 0 : .004 + .01 * wait)));
    }
  };
};

export const create = () => perform({
  cut: 'split', sitter: 'bridge', finish: 'slice', anchor: 'table',
  spacing: 0.022, stride: 0.09,
}, instrument);
