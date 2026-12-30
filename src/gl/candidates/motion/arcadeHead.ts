import {
  BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial, ShaderMaterial,
  type Group, type Material,
} from 'three';
import { finish, TONE } from '../kit';
import type { Gesture } from './instrument';
import type { Finish } from './projection';

type Point = [number, number, number];
type Course = [radius: number, spring: number, sill: number, depth: number, heel: number];
type Row = [Point[], Color | Color[]];
const { cos, sin, PI } = Math;
const shade = (value: number) => new Color().multiplyScalar(value);
const white = shade(1);
const tint = (hex: number, value = 1) => new Color(hex).multiplyScalar(value);

// Sections in millimetres, clockwise from the foot of the left jamb.
function arch(r: number, h: number, y: number, z: number, rise = r) {
  const points: Point[] = [[-r, y, z]];
  for (let i = 0; i <= 32; i++) {
    const a = PI * i / 32;
    points.push([-r * cos(a), h + rise * sin(a), z]);
  }
  points.push([r, y, z]);
  return points;
}

function section([r, h, y, z, heel]: Course, rise = r) {
  const points = arch(r, h, y + heel, z, rise);
  for (const s of [1, -1]) {
    for (let i = 0; i <= 6; i++) {
      if ((s === 1 && !i) || (s === -1 && i === 6)) continue;
      const a = PI * (s === 1 ? i : 6 - i) / 12;
      points.push([s * (r - heel + heel * cos(a)), y + heel * (1 - sin(a)), z]);
    }
  }
  points.push(points[0]);
  return points;
}

// Each material gets one indexed mesh. Strips share normals across a fillet
// and start a fresh row at every sharp step of the moulding.
function batch(material: Material) {
  const vertices: number[] = [], colors: number[] = [], indices: number[] = [];
  function distinct(row: Point[], i: number) {
    const p = row[i], q = row[i - 1];
    return p[0] !== q[0] || p[1] !== q[1] || p[2] !== q[2];
  }
  function strip(...rows: Row[]) {
    const n = rows[0][0].length;
    for (let j = 0; j < rows.length; j++) {
      const [points, color] = rows[j];
      for (let i = 0; i < n; i++) {
        const [x, y, z] = points[i], k = vertices.length / 3;
        const c = Array.isArray(color) ? color[i] : color;
        vertices.push(x * .001, y * .001, z * .001);
        colors.push(c.r, c.g, c.b);
        if (!i || !j) continue;
        // A section may close to a point (end cap) or a square corner.
        if (distinct(rows[j - 1][0], i)) indices.push(k - n - 1, k - n, k);
        if (distinct(points, i)) indices.push(k - n - 1, k, k - 1);
      }
    }
  }
  function mount(head: Group) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    material.vertexColors = true;
    head.add(new Mesh(geometry, material));
  }
  return { strip, mount };
}

export function arcadeHead(head: Group, m: Finish): (g: Gesture) => void {
  const stone = batch(finish(TONE.travertine, .43, .09, TONE.ceramicShade, .08));
  const brass = batch(finish(TONE.gilt, .25, .68, TONE.brass, .16));
  const wood = batch(finish(TONE.walnut, .37, .19, TONE.bronze, .12));
  const bounce = batch(new MeshBasicMaterial({ toneMapped: false }));
  const shadow = tint(TONE.walnut, .65), honey = tint(TONE.gilt), cream = tint(TONE.lightHot);
  const patina = tint(TONE.bronze);
  const lip: Course = [87, 172, 32, 110, 26];
  const front: Course = [86, 177, 27, 72, 35];
  const back: Course = [76, 168, 50, -63, 43];
  const band = (course: Course, value = 1): Row => [section(course), shade(value)];

  // A rolled stone surround, a walnut shadow joint, then the long barrel.
  stone.strip(band(lip), band([92, 172, 28, 108, 29]), band([94, 171, 26, 104, 31]),
    band([94, 171, 26, 92, 31]), band([92, 172, 28, 89, 30], .78));
  brass.strip(band([92, 172, 28, 89, 30]), band([91, 172, 29, 86, 30]), band([85, 172, 35, 85, 31], .5));
  wood.strip(band([85, 172, 35, 85, 31]), band([85, 172, 35, 77, 31], .65), band(front));
  const a = section(front), b = section(back);
  stone.strip([a.slice(1, 5), white], [b.slice(1, 5), white]);
  stone.strip([a.slice(30, 34), white], [b.slice(30, 34), white]);
  stone.strip([a.slice(34), white], [b.slice(34), white]);
  for (const i of [4, 29]) brass.strip([a.slice(i, i + 2), white], [b.slice(i, i + 2), white]);

  // Long walnut staves set into the crown, picked out at the spring by
  // a brass fillet. Use the same end sections so the join stays flush.
  for (let i = 5; i < 29; i += 2) {
    const grain = shade(1.5 + .19 * cos(3 * i));
    function stave(row: Point[]): Row {
      const [x, y, z] = row[i + 1];
      const bevel = ([u, v]: Point): Point => [.82 * u + .18 * x, .82 * v + .18 * y, z];
      return [[row[i], bevel(row[i]), row[i + 1], bevel(row[i + 2]), row[i + 2]],
        [shade(.51), grain, grain, grain, shade(.51)]];
    }
    wood.strip(stave(a), stave(b));
  }

  // Open the straight walls of the barrel into paired loggias. Each bay runs
  // continuously from the stone spandrel to the deep, sunlit window return.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      function windowRow(r: number, inset: number, low: number, high: number, rise: number) {
        const points = section([r, high - rise, low, 0, Math.min(low, 4)], rise);
        return points.map(([u, v]): Point => {
          const z = 49.5 - i * 45 - side * u;
          const t = (72 - z) / 135;
          const floor = 62 + 31 * t;
          return [side * (86 - 10 * t - inset), floor + (115 - 40 * t) * v / 100, z];
        });
      }
      const outside = windowRow(22.5, 0, 0, 100, 0);
      const edge = windowRow(17.5, 0, 3, 96, 17);
      const well = windowRow(15, 3, 6, 93, 15);
      const bead = windowRow(13, 9, 8, 91, 13);
      const light = windowRow(10, 11, 10, 88, 10);
      stone.strip([well, shade(.74)], [edge, white], [outside, white]);
      wood.strip([bead, white], [well, shade(1.45)]);
      brass.strip([light, white], [bead, white]);
      const centre: Point = [side * (70 - i * 10 / 3), 107 + 5 * i, 49.5 - 45 * i];
      bounce.strip([light.map(() => centre), cream],
        [light, light.map(([, y]) => honey.clone().lerp(patina, Math.max(0, (y - 92) / 83)))]);
    }
  }
  stone.strip(band(back), band([74, 167, 53, -69, 43], .86));
  brass.strip(band([74, 167, 53, -69, 43]), band([71, 166, 56, -72, 42]));
  const nape: Course = [29, 152, 105, -109, 24];
  const napeCentre: Point = [0, 145, -110];
  wood.strip(band([71, 166, 56, -72, 42]), band([68, 165, 59, -83, 41]),
    band([58, 163, 69, -96, 38]), band([44, 158, 84, -105, 33]), band(nape),
    [section(nape).map(() => napeCentre), white]);

  // Diminishing bays converge on a point above the neck. The rising floor
  // compresses several storeys of perspective into the front 67 mm.
  const radii = [78, 62, 48, 36, 26, 19];
  const depth = (r: number) => 105 - (78 - r) * 1.12;
  const sill = (r: number) => 141 - 1.2 * r;
  // Let the jambs run below the staircase and return the tread ends into
  // the walls. Otherwise turning the head opens slivers of light at the joins.
  const portal = (r: number, z: number) => arch(r, 141 + .35 * r, Math.max(sill(78), sill(r) - 7), z);
  const mouth: Course = [78, 168.3, sill(78), 105, 0];
  brass.strip(band(mouth), band([81, 170, 41, 109, 10]), band(lip));
  const lights = radii.slice(1).map((next, index) => {
    const radius = radii[index], gap = radius - next;
    const material = new MeshBasicMaterial({ toneMapped: false });
    const lamp = batch(material);
    function rib(x: number, z: number, color: Color): Row {
      return [portal(radius - gap * x, depth(radius) - gap * z), color];
    }
    const crown = rib(0, 0, white), rim = rib(.11, .08, white);
    const cove = rib(.34, .11, white), bevel = rib(.44, .25, white);
    brass.strip(rim, crown);
    lamp.strip(cove, rim);
    lamp.mount(head);
    brass.strip(bevel, cove);
    bounce.strip(rib(1, 1.12, tint(TONE.brass)), rib(.78, .95, shadow),
      rib(.55, .68, patina), rib(.44, .25, honey.clone().multiplyScalar(.64)));

    // Polished treads catch a broken path of sunlight under the vanishing point.
    function tread(f: number, h: number, z: number, value: number): Row {
      const r = radius - f * gap;
      const xs = [-1, -.84, -.8, -.42, -.12, 0, .12, .42, .8, .84, 1];
      const points = xs.map((x): Point => [
        x * (Math.abs(x) === 1 ? radius : r), sill(radius - h * gap), depth(radius - z * gap),
      ]);
      const colors = xs.map(x => {
        const c = tint(TONE.travertine, .61).lerp(honey, .16).lerp(cream, Math.exp(-16 * x * x));
        if (Math.abs(x) > .81) c.copy(Math.abs(x) === 1 ? patina : honey);
        return c.multiplyScalar(value * (1.22 - .006 * r));
      });
      return [points, colors];
    }
    for (const j of [0, .5]) {
      bounce.strip(tread(j, j, j, .37), tread(j + .22, j + .41, j + .05, .52),
        tread(j + .25, j + .45, j + .09, 1.3), tread(j + .5, j + .5, j + .5, 1.04));
    }
    return material;
  });

  const sky = new ShaderMaterial({
    uniforms: {
      sunrise: { value: 0 }, strength: { value: 1 }, dusk: m.shared.dusk,
      gold: { value: honey }, hot: { value: cream }, bronze: { value: patina },
    },
    vertexShader: /* glsl */ `
      varying vec2 p;
      void main() {
        p = position.xy * 1000.0 - vec2(0., 141.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 p;
      uniform float sunrise, strength, dusk;
      uniform vec3 gold, hot, bronze;
      void main() {
        vec2 q = p - vec2(0., sunrise);
        float d = length(q);
        float ray = pow(.5 + .5 * cos(24. * atan(q.y, q.x + .00001)), 4.);
        vec3 sky = mix(gold, bronze, smoothstep(0., 31., abs(p.y)));
        sky += gold * (.58 + .14 * ray) * exp(-.073 * d) * strength;
        float edge = max(.35, fwidth(d) * .5);
        float disc = 1. - smoothstep(9.5 - edge, 9.5 + edge, d);
        gl_FragColor = vec4(mix(sky * (1. - .18 * dusk), hot * 1.45, disc), 1.);
        #include <colorspace_fragment>
      }`,
  });
  const end = batch(sky), far = portal(19, depth(19));
  far.push(far[0]);
  const horizon: Point = [0, 141, depth(19)];
  end.strip([far.map(() => horizon), white], [far, white]);
  for (const part of [end, bounce, wood, stone, brass]) part.mount(head);

  return g => {
    const w = g.weight, t = g.reduced ? 0 : g.t;
    const voice = w.speaking * (g.reduced ? .42 : g.voice);
    const lift = 8 * w.listening + 5 * w.approved - 6 * w['needs-you'] - 11 * w.unbound;
    sky.uniforms.sunrise.value = lift + 2 * Math.sin(.84 * t) * w.idle + 3 * voice;
    sky.uniforms.strength.value = 1 + .6 * voice + .35 * w.approved;
    for (let i = 0; i < lights.length; i++) {
      const wave = .5 + .5 * Math.cos(2.9 * t + i * 1.24);
      const flash = wave ** 3 * w.thinking + voice * (.4 + .6 * wave);
      lights[i].color.copy(honey).lerp(cream, .22 + .1 * i + .33 * flash + .12 * w.listening)
        .multiplyScalar(1 + .24 * flash - .36 * w.unbound);
    }
  };
}
