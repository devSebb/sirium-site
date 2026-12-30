import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide,
  DynamicDrawUsage, Float32BufferAttribute, Group, MathUtils, Matrix4, Mesh, ShaderMaterial,
  SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { finish, glow, TONE, type Candidate, type Frame } from '../kit';
import { Engraving, Hair, type Point } from './etch';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';
import { light } from './instrument';
import { projection } from './projection';
import { sculpt, type Bust } from './sculpt';

/** Downbeat: a full length ivory conductor. Her right hand (-X) carries the baton across the
 * body, her left offers the phrase, and four lights climb on from the brass tip. */

const { smoothstep, lerp } = MathUtils;
const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

// ---------------------------------------------------------------- materials

type Shared = Record<'top' | 'clock' | 'dusk' | 'voice', { value: number }> & { toRig: { value: Matrix4 } };

/** Woven light. weave 0 runs flutes along the sweep of a part, 1 radiates the jacket's
 * pleats from the pinch at her waist, 2 is skin, cut in fine level sections. */
function silk(shared: Shared, weave: number, count: number, base = 0xf1d9b4) {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: { ...shared, weave: { value: weave }, count: { value: count }, base: { value: new Color(base) } },
    vertexShader: /* glsl */ `
      uniform mat4 toRig;
      varying vec3 vN, vEye, vObj;
      varying vec2 vUv;
      varying float vLevel;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vObj = position;
        vUv = uv;
        vLevel = (toRig * modelMatrix * vec4(position, 1.0)).y;
        vN = normalMatrix * normal;
        vEye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float top, clock, dusk, voice, weave, count;
      uniform vec3 base;
      varying vec3 vN, vEye, vObj;
      varying vec2 vUv;
      varying float vLevel;
      float thread(float s) {
        float fw = max(0.001, fwidth(s));
        float t = abs(fract(s) - 0.5);
        float spread = 0.09 + fw;
        return mix(exp(-t*t/(spread*spread)), 0.18, smoothstep(0.25, 0.7, fw));
      }
      void main() {
        if (vLevel > top) discard;
        vec3 n = normalize(vN), view = normalize(vEye);
        if (dot(n, view) < 0.0) n = -n;
        float facing = clamp(dot(n, view), 0.0, 1.0);
        float s = vUv.x * count + 0.9 * sin(vUv.y * 5.0 + vUv.x * 12.566);
        if (weave > 0.5) {
          vec2 d = vObj.xy - vec2(0.047, 1.075);
          float r = length(d);
          s = atan(d.y, d.x) * count / 6.28318 + 1.6 * r * sin(r * 9.0) + vObj.z * 14.0;
        }
        if (weave > 1.5) s = (vObj.y + 0.1 * vObj.z + 0.06 * vObj.x) * count;
        float line = thread(s);
        float groove = thread(s + 0.34);
        float key = max(0.0, dot(n, normalize(vec3(-0.65, 0.55, 0.52))));
        float fill = max(0.0, dot(n, normalize(vec3(0.85, 0.15, 0.25))));
        float rim = pow(1.0 - facing, 2.6);
        float sheen = pow(max(0.0, dot(n, normalize(vec3(-0.35, 0.45, 0.82)))), 18.0);
        vec3 gold = vec3(1.0, 0.57, 0.17);
        vec3 shade = vec3(0.2, 0.09, 0.028);
        vec3 c = mix(shade, base * 0.79, clamp(0.11 + 0.72 * key + 0.3 * fill + 0.13 * facing, 0.0, 1.0));
        c *= 1.0 - (weave > 1.5 ? 0.07 : weave > 0.5 ? 0.24 : 0.14) * groove;
        c += vec3(1.0, 0.82, 0.52) * line * (0.07 + 0.17 * key + 0.24 * rim);
        c += gold * (0.62 * rim) + vec3(1.0, 0.86, 0.62) * (0.11 * sheen + 0.5 * pow(1.0 - facing, 7.0));
        float breathLight = exp(-pow((vLevel - fract(clock * 0.09) * 2.3 + 0.2) * 7.0, 2.0));
        c += gold * (breathLight * 0.07 * (0.4 + line) + voice * 0.12 * exp(-abs(vLevel - 1.36) * 9.0));
        c *= 1.0 - 0.1 * dusk;
        c += dusk * vec3(0.07, 0.085, 0.16) * rim;
        c += vec3(1.0, 0.8, 0.5) * exp(-abs(top - vLevel) * 70.0) * 1.5;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- geometry

/** A round, tapering part along a smooth path: fingers, seams, piping. */
function cord(points: number[][], radii: number[], sides = 8, steps = points.length * 5) {
  const curve = new CatmullRomCurve3(points.map(([x, y, z]) => v3(x, y, z)));
  const frames = curve.computeFrenetFrames(steps, false);
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  const p = v3();
  for (let j = 0; j <= steps; j++) {
    const v = j / steps, k = v * (radii.length - 1), i = Math.max(0, Math.min(radii.length - 2, Math.floor(k)));
    const r = lerp(radii[i], radii[i + 1] ?? radii[i], k - i);
    curve.getPoint(v, p);
    for (let h = 0; h <= sides; h++) {
      const a = (h / sides) * 2 * pi;
      const n = frames.normals[j], b = frames.binormals[j];
      pos.push(p.x + r * (cos(a) * n.x + sin(a) * b.x), p.y + r * (cos(a) * n.y + sin(a) * b.y),
        p.z + r * (cos(a) * n.z + sin(a) * b.z));
      uv.push(h / sides, v);
      if (h === sides || j === steps) continue;
      const q = j * (sides + 1) + h;
      index.push(q, q + 1, q + sides + 2, q, q + sides + 2, q + sides + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function sheet(cols: number, rows: number, draw: (u: number, v: number) => number[]) {
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      pos.push(...draw(i / cols, j / rows));
      uv.push(i / cols, j / rows);
      if (i === cols || j === rows) continue;
      const k = j * (cols + 1) + i;
      index.push(k, k + 1, k + cols + 2, k, k + cols + 2, k + cols + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const edgeOf = (cols: number, draw: (u: number) => number[]) => Array.from({ length: cols + 1 }, (_, i) => draw(i / cols));

/** The jacket: a fitted bodice with a structured, lifted shoulder line. */
const bodice: Section[] = [
  [.955, .128, .09, -.004], [1.02, .112, .082, -.004], [1.07, .099, .076, 0], [1.13, .106, .083, .002],
  [1.21, .125, .1, .008], [1.275, .139, .11, .013], [1.34, .156, .096, .002], [1.39, .184, .08, -.01],
  [1.418, .184, .066, -.014], [1.438, .13, .06, -.015], [1.462, .066, .052, -.014], [1.468, .02, .02, -.014],
];

/** Where the front of the bodice lies, so seams can be drawn on it. */
function chest(x: number, y: number) {
  let i = 0;
  while (i < bodice.length - 2 && y > bodice[i + 1][0]) i++;
  const a = bodice[i], b = bodice[i + 1], t = limit((y - a[0]) / (b[0] - a[0]));
  const w = lerp(a[1], b[1], t), d = lerp(a[2], b[2], t);
  return (a[3] ?? 0) * (1 - t) + (b[3] ?? 0) * t + d * Math.sqrt(Math.max(0, 1 - (x / w) ** 2)) + bust(x, y) + .0025;
}
const bust = (x: number, y: number) => .016 * bell((Math.abs(x) - .064) / .045) * bell((y - 1.262) / .048);

function jacket(body: Group, cloth: ShaderMaterial, trim: ShaderMaterial) {
  body.add(new Mesh(cut(bodice, (p, a) => {
    if (cos(a) > 0) p.z += bust(p.x, p.y) * cos(a);
  }, 56, 5), cloth));

  // The peplum sweeps low over her right hip and lifts at the crossing in front.
  const hem = (a: number) => .925 - .09 * bell((a + 1.7) / .9) - .035 * bell((a - 2.3) / 1.2)
    - .05 * bell((a - .42) / .28) + .03 * bell((a + .2) / .25);
  const skirt = (u: number, v: number) => {
    const a = (u - .5) * 2 * pi + .0001;
    const flare = v ** 1.35, fold = 1 + .045 * sin(9 * a + 1) * flare;
    const w = lerp(.1005, .178 + .022 * bell((a + 1.6) / .8), flare) * fold;
    const d = lerp(.0775, .128, flare) * fold;
    return [sin(a) * w, lerp(1.072, hem(a), v), cos(a) * d + .001];
  };
  body.add(new Mesh(sheet(96, 14, skirt), cloth));

  // Raised seams: hem, the crossing closure, its partner and two princess lines.
  const seams: BufferGeometry[] = [cord(edgeOf(64, u => skirt(u, 1)), [.0032], 6, 128)];
  const seam = (width: number, ...xy: [number, number][]) => seams.push(cord(xy.map(([x, y]) => [x, y, chest(x, y)]),
    [width * .5, width, width, width * .6], 6, 40));
  seam(.0038, [-.06, 1.43], [-.035, 1.34], [.002, 1.23], [.03, 1.14], [.047, 1.075]);
  seam(.0028, [.058, 1.43], [.03, 1.37], [.004, 1.3], [-.016, 1.245]);
  seam(.0015, [-.14, 1.39], [-.09, 1.29], [-.055, 1.18], [.01, 1.1], [.047, 1.075]);
  seam(.0015, [.14, 1.39], [.11, 1.27], [.08, 1.16], [.047, 1.075]);
  seams.push(cord([[.047, 1.075, .084], [.052, 1.02, .103], [.06, .95, .122], [.07, .87, .132]], [.003, .0034, .002], 6, 24));
  body.add(new Mesh(mergeGeometries(seams), trim));

  // A tall open collar: wings at the sides, falling to a deep V at the throat.
  const stand = (side: number) => (u: number, v: number) => {
    const a = side * lerp(.2 + .6 * v, pi, u);
    const front = Math.max(0, cos(a)) ** 2;
    const r = .061 + .024 * v * v + .008 * v * bell((Math.abs(a) - 1.2) / .5);
    const rise = .07 + .028 * bell((Math.abs(a) - 1.35) / .65);
    return [sin(a) * (r + .004), 1.44 - .045 * front * (1 - v) + rise * v - .016 * cos(a) * v,
      -.016 + cos(a) * (r - .003) + .025 * front * (1 - v)];
  };
  const rims: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    body.add(new Mesh(sheet(40, 8, stand(side)), cloth));
    rims.push(cord(edgeOf(30, u => stand(side)(u, 1)), [.0024], 6, 80));
    rims.push(cord(edgeOf(10, v => stand(side)(0, v)), [.0026], 6, 24));
  }
  body.add(new Mesh(mergeGeometries(rims), trim));
}

/** One long wide trouser leg hung from a hip pivot, with a pressed crease and a low heel. */
function leg(figure: Group, side: number, cloth: ShaderMaterial, shoeMat: ShaderMaterial, trim: ShaderMaterial) {
  const hip = v3(side * .062, .99, -.006);
  const foot = side < 0 ? v3(-.215, 0, .075) : v3(.155, 0, -.035);
  const group = new Group();
  group.position.copy(hip);
  figure.add(group);
  const at = (y: number) => limit((.99 - y) / .92);
  const cx = (y: number) => lerp(hip.x, foot.x, at(y)) - hip.x;
  const cz = (y: number) => lerp(hip.z, foot.z - .006, at(y)) - hip.z;
  const rows: Section[] = [
    [.064, .083, .09], [.072, .084, .092], [.2, .074, .081], [.36, .064, .071], [.52, .059, .068],
    [.66, .063, .073], [.8, .072, .083], [.89, .078, .088], [.95, .072, .083], [1.0, .05, .062], [1.02, .0, .0],
  ];
  const drape = (p: Vector3, a: number) => {
    const y = p.y;
    const low = limit((.8 - y) / .7);
    const crease = .009 * bell(Math.atan2(sin(a), cos(a)) / .16) + .005 * bell((Math.abs(a - pi)) / .2);
    const fold = 1 + low * (.065 * sin(3 * a + 7 * y) + .03 * sin(7 * a - 11 * y));
    p.x = p.x * fold + cx(y);
    p.z = p.z * fold + cz(y) + crease + .006 * sin(a) * bell((y - .5) / .08) * sin(70 * y);
    p.y = y - hip.y + .012 * low ** 4 * -cos(a);
  };
  group.add(new Mesh(cut(rows, drape, 48, 5), cloth));
  const hemPath = edgeOf(32, u => {
    const p = v3(sin(u * 2 * pi) * .0845, .068, cos(u * 2 * pi) * .0925);
    drape(p, u * 2 * pi);
    return p.toArray();
  });
  group.add(new Mesh(cord(hemPath, [.0022], 6, 72), trim));

  const shoe = new Group();
  shoe.position.set(foot.x - hip.x, -hip.y, foot.z - hip.z);
  shoe.rotation.y = side * .33;
  group.add(shoe);
  // Cross sections from heel to toe: z, half width, underside, instep.
  const last = [[-.058, .001, .045, .075], [-.048, .025, .037, .088], [-.02, .033, .034, .095],
    [.025, .033, .018, .09], [.07, .039, .006, .062], [.11, .031, .005, .043], [.142, .012, .007, .025], [.151, .001, .011, .016]];
  const upper = sheet(32, last.length - 1, (u, v) => {
    const [z, w, lo, hi] = last[Math.round(v * (last.length - 1))];
    const a = u * 2 * pi;
    return [sin(a) * w, (lo + hi) / 2 + cos(a) * (hi - lo) / 2, z];
  });
  shoe.add(new Mesh(upper, shoeMat));
  const heel = new CylinderGeometry(.021, .017, .042, 14);
  heel.translate(0, .021, -.032);
  shoe.add(new Mesh(heel, shoeMat));
  shoe.add(new Mesh(cord([[.02, .085, .02], [.038, .045, .06], [.022, .037, .11], [0, .032, .135]], [.0017], 5, 20), trim));
  return group;
}

/** A whole sleeve from shoulder to wrist, re-laid each frame along the solved arm. */
function sleeve(body: Group, cloth: ShaderMaterial, trim: ShaderMaterial) {
  const sides = 28, rows = 36;
  const geo = sheet(sides, rows, () => [0, 0, 0]);
  const pos = geo.getAttribute('position') as BufferAttribute;
  pos.setUsage(DynamicDrawUsage);
  const mesh = new Mesh(geo, cloth);
  mesh.frustumCulled = false;
  body.add(mesh);
  const cuffGeo = cord(edgeOf(24, u => [sin(u * 2 * pi) * .033, 0, cos(u * 2 * pi) * .028]), [.0035], 6, 48);
  const cuff = new Mesh(cuffGeo, trim);
  body.add(cuff);
  const p = v3(), tangent = v3(), across = v3(), other = v3(), a = v3(), b = v3(), up = v3(0, 1, 0);
  const radius = [.028, .044, .046, .043, .039, .037, .033, .033];
  return (shoulder: Vector3, elbow: Vector3, wrist: Vector3) => {
    across.set(0, 0, 1);
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      // Two straight bones with a soft quadratic bend through the elbow.
      if (v < .38) p.lerpVectors(shoulder, elbow, v / .5);
      else if (v > .62) p.lerpVectors(elbow, wrist, (v - .5) / .5);
      else {
        const t = (v - .38) / .24;
        a.lerpVectors(shoulder, elbow, .76).lerp(elbow, t);
        b.copy(elbow).lerp(wrist, .24 * t);
        p.copy(a).lerp(b, t);
      }
      if (v < .5) tangent.subVectors(elbow, shoulder).normalize();
      else tangent.subVectors(wrist, elbow).normalize();
      const blend = limit((v - .38) / .24);
      a.subVectors(elbow, shoulder).normalize();
      b.subVectors(wrist, elbow).normalize();
      tangent.copy(a).lerp(b, blend).normalize();
      across.addScaledVector(tangent, -across.dot(tangent)).normalize();
      other.crossVectors(tangent, across);
      const k = v * (radius.length - 1), i = Math.min(radius.length - 2, Math.floor(k));
      let r = lerp(radius[i], radius[i + 1], k - i);
      r += .006 * bell((v - .985) / .045);
      for (let h = 0; h <= sides; h++) {
        const q = (h / sides) * 2 * pi;
        // Gathered cloth inside the elbow.
        const f = r * (1 + .09 * sin(v * 82 + 2 * q) * bell((v - .5) / .12));
        pos.setXYZ(j * (sides + 1) + h, p.x + f * (cos(q) * across.x + sin(q) * other.x),
          p.y + f * (cos(q) * across.y + sin(q) * other.y), p.z + f * (cos(q) * across.z + sin(q) * other.z));
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    cuff.position.copy(wrist);
    cuff.quaternion.setFromUnitVectors(up, tangent.subVectors(wrist, elbow).normalize());
  };
}

/** Hand space: fingers along +Y, palm facing +Z, the thumb on the side given. */
function hand(body: Group, skin: ShaderMaterial, thumb: number, grip: boolean) {
  const parts: BufferGeometry[] = [];
  parts.push(cut([[-.022, .022, .017], [.008, .025, .017], [.04, .037, .016], [.068, .038, .012],
    [.08, .03, .008], [.084, 0, 0]], undefined, 24, 4));
  for (let i = 0; i < 4; i++) {
    // Index first, on the thumb side.
    const x = thumb * (.027 - .018 * i);
    const len = [.074, .082, .077, .061][i];
    const curl = grip ? [.62, .9, 1.04, 1.16][i] : [.1, .22, .34, .48][i];
    const pts = [[x, .062, -.001]];
    let y = .072, z = -.001, a = curl * .45;
    pts.push([x * 1.02, y, z]);
    for (const part of [.45, .32, .26]) {
      y += cos(a) * len * part;
      z += sin(a) * len * part;
      pts.push([x * (grip ? 1 : 1.1 + part * .1), y, z]);
      a += curl * .9;
    }
    parts.push(cord(pts, [.0105, .0094, .0086, .0075, .0058], 10, 28));
    const [tx, ty, tz] = pts[pts.length - 1];
    const tip = new SphereGeometry(.0058, 8, 6);
    tip.translate(tx, ty, tz);
    parts.push(tip);
  }
  const t = thumb;
  parts.push(cord(grip
    ? [[t * .018, .008, .004], [t * .038, .036, .018], [t * .036, .064, .034], [t * .023, .083, .039]]
    : [[t * .018, .008, .004], [t * .042, .034, .01], [t * .058, .062, .019], [t * .063, .088, .03]],
  [.016, .013, .0092, .0062], 10, 24));
  const group = new Group();
  group.add(new Mesh(mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g)), skin));
  body.add(group);
  const x = v3(), y = v3(), z = v3(), m = new Matrix4();
  return {
    group,
    aim(fingers: Vector3, palm: Vector3) {
      y.copy(fingers).normalize();
      z.copy(palm).addScaledVector(y, -palm.dot(y)).normalize();
      x.crossVectors(y, z);
      group.quaternion.setFromRotationMatrix(m.makeBasis(x, y, z));
    },
  };
}

/** Silver-gold hair: a lifted forelock wave, combed sides and a coiled bun at the nape. */
function coiffure(bust: Bust, pen: Engraving) {
  const { skull, height } = bust;
  const hairline = (a: number) => {
    const arc = Math.abs(a);
    return 86 + 108 * limit((cos(a) + .25) / 1.1) + 40 * bell((arc - 1.55) / .5)
      + 8 * bell((arc - .9) / .35) - 8 * bell((arc - 1.15) / .25);
  };
  const crown = (a: number, v: number, lift = 0): Point => {
    const h = hairline(a), t = v * pi * .5;
    const y = h + (height - h) * sin(t);
    const [x, , z] = skull(a, y);
    const r = (1 + 5 * (1 - (1 - v) ** 4) + lift) * cos(t);
    return [x + r * sin(a), y + 6 * v + lift * sin(t), z + r * cos(a) - 2 * v];
  };
  pen.patch(Hair, 96, 20, (u, v) => crown((u * 2 - 1) * pi, v), 100, true);

  const bun: Point = [0, 128, -122];
  // Every comb line runs from the hairline back into the knot.
  for (let i = 0; i < 46; i++) {
    const a = ((i + .5) / 46 * 2 - 1) * pi;
    const side = Math.sign(a);
    const path: Point[] = [crown(a, .02, 1.5)];
    for (let j = 1; j <= 3; j++) {
      const t = j / 4;
      const q = a + side * (pi - Math.abs(a)) * t;
      path.push(crown(q, .08 + .5 * sin(pi * t * .8) * cos(a / 2) ** 2 + .03 * sin(i * 3 + j * 2), 4 + 2.5 * sin(i * 1.7 + j * 2.4)));
    }
    path.push([side * 20, bun[1] + 24 * cos(a / 2), -108]);
    pen.stroke(Hair, path, 4.6, 2.7, .42, [sin(a), .5, cos(a)], 4, 22);
  }
  // The forelock rises from a part above her left brow and rolls over to the right.
  for (let i = 0; i < 13; i++) {
    const t = i / 12, ripple = sin(i * 2.3);
    pen.stroke(Hair, [
      [34 - 16 * t, 205 + 22 * t, 70 - 30 * t],
      [20 - 30 * t, 238 + 20 * t + 5 * ripple, 90 - 34 * t],
      [-12 - 26 * t, 250 + 18 * t - 3 * ripple, 80 - 46 * t],
      [-52 - 12 * t, 219 + 30 * t, 66 - 56 * t],
      [-76 + 4 * t, 195 + 27 * t + 6 * ripple, 26 - 68 * t],
      [-69 + 8 * t, 169 + 18 * t, -44 - 48 * t],
      [-28, 137 + 14 * t, -114],
    ], 7.5 - 3 * t * (i % 2), 4.4, .5, [0, .7, 1], 6, 34);
  }
  // A smaller return wave on the other side of the part.
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    pen.stroke(Hair, [[31 - 8 * t, 205 + 24 * t, 70 - 28 * t], [56 - 8 * t, 217 + 24 * t, 62 - 42 * t],
      [74 - 8 * t, 188 + 30 * t + 4 * sin(i * 2), 20 - 46 * t], [70 - 8 * t, 162 + 24 * t, -48 - 34 * t], [30, 133 + 14 * t, -114]],
    6, 3.8, .5, [1, .4, .3], 5, 26);
  }
  // Fine loose curls at the temple and nape keep the outline alive.
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const y = 208 - 118 * t, z = 45 - 118 * t;
    const [x] = skull(s * lerp(.75, 2.6, t), Math.max(110, y));
    pen.stroke(Hair, [[x, y + 6, z], [x + s * 13, y + 13 * sin(i * 2), z - 14], [x + s * 10, y - 9, z - 24],
      [x + s * 3, y - 6, z - 14]], .85, .85, .5, [s, 0, .3], 1, 18);
  }
  // The bun: an ellipsoid wound with three crossing coils.
  const knot = (u: number, v: number, k = 1): Point => {
    const a = u * 2 * pi, b = (v - .5) * pi;
    return [bun[0] + 43 * k * cos(b) * sin(a), bun[1] + 37 * k * sin(b), bun[2] - 32 * k * cos(b) * cos(a)];
  };
  pen.patch(Hair, 40, 20, (u, v) => knot(u, v, .94), 36, true);
  for (let i = 0; i < 18; i++) {
    const phase = i / 18;
    const path = Array.from({ length: 12 }, (_, j): Point => {
      const t = j / 11;
      return knot(phase + .42 * t, .12 + .76 * t + .08 * sin(t * pi * 2 + i), 1.02 + .03 * sin(i + t * 6));
    });
    pen.stroke(Hair, path, 6.2, 3.8, .46, [0, .2, -1], 4, 28);
  }
}

// ---------------------------------------------------------------- performance

export function create(): Candidate {
  const root = new Group(), figure = new Group(), body = new Group(), head = new Group();
  root.add(figure);
  figure.add(body);
  body.add(head);

  const skinFinish = projection('slice', .019);
  const hairFinish = projection('porcelain', .019);
  hairFinish.shared.body.value.setHex(0xf0d3a4);
  hairFinish.shared.gold.value.setHex(0xfff0cf);
  skinFinish.shared.body.value.setHex(0xe8a65c);
  const shared: Shared = skinFinish.shared;
  hairFinish.shared.top = skinFinish.shared.top;
  hairFinish.shared.clock = skinFinish.shared.clock;
  hairFinish.shared.dusk = skinFinish.shared.dusk;
  hairFinish.shared.voice = skinFinish.shared.voice;
  hairFinish.shared.toRig = skinFinish.shared.toRig;

  const cloth = silk(shared, 0, 34);
  const radiate = silk(shared, 1, 62);
  const skin = silk(shared, 2, 230, 0xdca05c);
  const trim = silk(shared, 0, 2, 0xffe2b0);
  const shoeMat = silk(shared, 0, 3, 0xf6ddb6);

  jacket(body, radiate, trim);
  body.add(new Mesh(cut([[1.4, .07, .048, -.016], [1.445, .047, .042, -.015], [1.49, .037, .038, -.012],
    [1.545, .036, .038, -.007], [1.595, .034, .033, 0], [1.615, .016, .015, .003]], (p, a) => {
    p.z += .003 * bell((Math.abs(Math.atan2(sin(a), cos(a))) - .7) / .25) * bell((p.y - 1.49) / .05);
  }, 40, 5), skin));

  head.position.set(0, 1.51, .002);
  head.scale.set(.97, .955, .97);
  const face = new Engraving();
  const bust = sculpt('baton', face);
  face.mount(head, skinFinish, 0, false);
  // A conductor's face is lit from the podium: softer sections and a warm fill.
  const portraitMaterial = (head.children[0] as Mesh).material as ShaderMaterial;
  portraitMaterial.fragmentShader = portraitMaterial.fragmentShader
    .replace('c += glint*line*(', 'c += glint*line*.42*(')
    .replace('if (mode==4.) c *= .53;', 'c += vec3(.3,.15,.05)*(.35+.65*facing)*(1.-.45*features);\n          if (mode==4.) c *= .53;');
  const hair = new Engraving();
  hair.stretch = face.stretch;
  coiffure(bust, hair);
  hair.mount(head, hairFinish, 1, false);
  // Small pearl studs at the lobes.
  const studs = finish(TONE.lightHot, .25, .4, TONE.light, .7);
  const stud = new SphereGeometry(.0058, 10, 8);
  for (const s of [-1, 1]) {
    const m = new Mesh(stud, studs);
    m.position.set(s * .074, .096, .002);
    head.add(m);
  }

  const legs = [leg(figure, -1, cloth, shoeMat, trim), leg(figure, 1, cloth, shoeMat, trim)];
  // Trouser waist, hidden under the peplum.
  figure.add(new Mesh(cut([[.875, .085, .07, -.006], [.93, .132, .092, -.006], [1.0, .11, .08, -.004], [1.05, .095, .07]], undefined, 40, 4), cloth));

  const sleeves = [sleeve(body, cloth, trim), sleeve(body, cloth, trim)];
  const batonHand = hand(body, skin, 1, true);
  const openHand = hand(body, skin, -1, false);

  // Brass baton along +Y from the butt: pear grip, ferrule and a long fine taper.
  const baton = new Group();
  body.add(baton);
  const brass = finish(TONE.gilt, .24, .7, TONE.brass, .8);
  const LENGTH = .39;
  baton.add(new Mesh(mergeGeometries([
    cord([[0, -.006, 0], [0, .012, 0], [0, .035, 0], [0, .062, 0]], [.004, .0105, .009, .005], 14, 24),
    cord([[0, .06, 0], [0, .17, 0], [0, .28, 0], [0, LENGTH, 0]], [.0038, .003, .0022, .0012], 8, 16),
    cord(edgeOf(16, u => [sin(u * 2 * pi) * .0062, .062, cos(u * 2 * pi) * .0062]), [.0022], 6, 32),
  ]), brass));
  const tipGlow = glow(TONE.light, .045, .7);
  tipGlow.position.y = LENGTH;
  baton.add(tipGlow);

  const lights = [0, 1, 2, 3].map(() => {
    const dot = light(.0095);
    body.add(dot);
    return dot;
  });
  // Needs-you: a second, slow breathing amber halo round the single held light.
  const call = glow(TONE.amber, .2, 0);
  body.add(call);
  const floor = glow(TONE.light, .001, .3);
  floor.position.y = .01;
  root.add(floor);

  const project = () => { shared.toRig.value.copy(root.matrixWorld).invert(); };
  root.traverse(node => {
    if (node instanceof Mesh && node.material instanceof ShaderMaterial) node.onBeforeRender = project;
  });

  const grip = v3(), dir = v3(), tip = v3(), wrist = v3(), palm = v3(), fingers = v3(), normal = v3();
  const shoulder = v3(), elbow = v3(), reach = v3(), pole = v3(), goal = v3(), offset = v3(), up = v3(0, 1, 0);

  function solve(side: number, target: Vector3, out: number, lay: ReturnType<typeof sleeve>) {
    shoulder.set(side * .15, 1.39, -.016);
    reach.subVectors(target, shoulder);
    const upper = .262, fore = .245;
    const d = Math.min(reach.length(), upper + fore - .002);
    reach.normalize();
    target.copy(shoulder).addScaledVector(reach, d);
    pole.set(side, out, -.35).addScaledVector(reach, -pole.dot(reach)).normalize();
    const along = (upper * upper - fore * fore + d * d) / (2 * d);
    elbow.copy(shoulder).addScaledVector(reach, along).addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - along * along)));
    lay(shoulder, elbow, target);
  }

  let phase = 0, previous = '', walk = 0, speed = 0;

  return {
    root,
    update(f: Frame) {
      const w = f.weight, wait = w['needs-you'], away = w.unbound, listen = w.listening, think = w.thinking, talk = w.speaking;
      const live = !f.reduced;
      const t = live ? f.time : 0;
      if (previous !== f.mood) phase = 0;
      previous = f.mood;
      phase = live ? phase + f.dt : .34;
      const voice = live ? f.voice : .5 * talk;
      const breath = sin(t * 1.55 + (live ? 0 : 1));
      const presence = limit(f.presence);
      root.visible = presence > 0;
      shared.top.value = presence >= 1 ? 3 : smoothstep(presence, 0, .78) * 1.9;
      shared.clock.value = t;
      shared.dusk.value = f.night;
      shared.voice.value = voice * talk;
      const lifted = smoothstep(presence, .55, 1);
      // The downbeat: a quick fall, then an easy recovery.
      const down = f.mood === 'approved' ? smoothstep(phase, .08, .34) * (1 - .65 * smoothstep(phase, .7, 1.7)) * w.approved : 0;
      const flash = f.mood === 'approved' ? smoothstep(phase, .22, .36) * (1 - smoothstep(phase, .75, 1.35)) * w.approved : 0;
      const beat = live ? f.beat : 0;

      const moving = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.8) : 0;
      speed = live && f.dt > 0 ? MathUtils.damp(speed, moving, 12, f.dt) : moving;
      walk += speed * f.dt * 6.6;
      const step = sin(walk) * speed;
      legs[0].rotation.x = .2 * step;
      legs[1].rotation.x = -.2 * step;
      legs[0].position.y = 1.008 + .018 * Math.max(0, cos(walk)) * speed;
      legs[1].position.y = 1.008 + .018 * Math.max(0, -cos(walk)) * speed;

      // She steps back and turns away when unbound.
      figure.position.set(.04 * away, 0, -.17 * away);
      figure.rotation.y = .95 * away - .3 * (1 - lifted) + .012 * sin(t * .6) + .1 * listen;
      body.position.set(.006 * sin(t * .62) * (1 - listen), .004 * breath - .012 * down, 0);
      body.rotation.set(.025 * listen + .03 * down + .05 * speed, .05 * think - .06 * wait + .022 * talk * sin(t * 2.6) + .14 * listen * f.look.yaw,
        .009 * sin(t * .62) - .025 * think - .02 * f.travel.x * Number(live));

      // Grip and aim of the baton in body space.
      const pulse = live ? sin(t * 4.6) : .5;
      const arc = live ? t * 1.7 : .8;
      grip.set(-.165, 1.215 + .006 * breath, .21);
      dir.set(.86, .4, .17);
      grip.y += .025 * listen + .055 * think + talk * (.075 + .035 * pulse * (.35 + voice)) - .1 * down + .05 * beat * (1 - w.approved);
      grip.x += .01 * think * cos(arc);
      dir.x += -.06 * listen;
      dir.y += -.04 * listen + think * (.1 + .2 * sin(arc)) + talk * (.14 + .22 * pulse * (.35 + voice)) - .72 * down;
      dir.z += think * .2 * cos(arc) + .35 * down;
      // Amber waits: the baton goes up and out, away from the shoulder.
      grip.lerp(goal.set(-.27, 1.31, .235), wait);
      dir.lerp(goal.set(-.27, .9, .34), wait);
      // Arriving lifts the wrist; leaving lets it fall.
      grip.lerp(goal.set(-.245, .98, .11), Math.max(1 - lifted, away));
      dir.lerp(goal.set(.22, -.9, .38), Math.max(1 - lifted, away));
      dir.normalize();
      baton.position.copy(grip);
      baton.quaternion.setFromUnitVectors(up, dir);
      tip.copy(grip).addScaledVector(dir, LENGTH);

      // The fingers wrap the grip: thumb and index meet just behind the ferrule.
      fingers.set(.6, .06, -.35).lerp(goal.set(.1, .55, .45), wait).lerp(goal.set(-.1, -1, .15), Math.max(away, 1 - lifted)).normalize();
      normal.set(.18, -.55, -.8);
      batonHand.aim(fingers, normal);
      offset.set(.017, .079, .033).applyQuaternion(batonHand.group.quaternion);
      wrist.copy(grip).addScaledVector(dir, .035).sub(offset);
      solve(-1, wrist, -.12 - .3 * Math.max(away, 1 - lifted), sleeves[0]);
      batonHand.group.position.copy(wrist);
      // Keep the baton in the fingers even if the reach was clamped.
      baton.position.copy(wrist).add(offset).addScaledVector(dir, -.035);
      tip.copy(baton.position).addScaledVector(dir, LENGTH);

      // Her other hand holds the phrase open.
      palm.set(.351, 1.105 + .009 * sin(t * 1.55 - .7), .13);
      palm.x += .012 * think * sin(t * 1.1) - .09 * listen - .03 * wait;
      palm.y += -.08 * listen + .025 * think + talk * (.055 + .045 * (live ? sin(t * 2.3) : .6)) - .09 * wait - .03 * down;
      palm.z += .02 * listen + .08 * talk;
      palm.lerp(goal.set(.235, .9, .02), Math.max(away, 1 - lifted));
      palm.z += .048 * step;
      fingers.set(.82, .12 + .14 * talk, .5).lerp(goal.set(.14, -1, .1), Math.max(away, 1 - lifted)).normalize();
      normal.set(-.2, .93, .2).lerp(goal.set(-1, 0, 0), Math.max(away, 1 - lifted));
      openHand.aim(fingers, normal);
      solve(1, palm, -.85, sleeves[1]);
      openHand.group.position.copy(palm);

      // The four lights: a rising diagonal that carries on from the tip.
      for (let i = 0; i < 4; i++) {
        const dot = lights[i];
        const rise = smoothstep(presence, .6 + .07 * i, .79 + .07 * i);
        const drift = live ? sin(t * 1.3 - i * .9) : 0;
        const k = i + 1;
        dot.position.set(tip.x + .043 * k, tip.y + .026 * k + .0025 * drift, tip.z + .002 * k);
        dot.position.y += think * .032 * (live ? sin(t * 2.2 - i * 1.25) : sin(i * 1.7));
        dot.position.x += think * .01 * (live ? cos(t * 2.2 - i * 1.25) : 0);
        dot.position.y += talk * .03 * voice * (live ? Math.max(0, sin(t * 6 - i * 1.1)) : i % 2);
        dot.position.y -= down * .014 * k;
        dot.position.lerp(tip, 1 - rise);
        const lead = i === 0;
        if (lead) dot.position.lerp(goal.copy(tip).addScaledVector(dir, .018), wait);
        else dot.position.lerp(tip, wait);
        const fade = 1 - smoothstep(away, .05 + .12 * (3 - i), .5 + .12 * (3 - i));
        const size = rise * fade * (lead ? 1 + 1.5 * wait : 1 - wait);
        dot.visible = size > .02;
        dot.scale.setScalar(.0082 * size * (1 + .08 * i + .7 * flash + .2 * talk * voice));
        dot.signal(lead ? wait : 0, Math.min(1, flash * 1.4));
      }
      call.position.copy(lights[0].position);
      call.material.opacity = wait * (.4 + .22 * (live ? sin(t * 2.4) : 1));
      call.scale.setScalar(.15 + .03 * (live ? sin(t * 2.4) : 0));
      tipGlow.material.opacity = .65 * lifted * (1 - away);
      floor.scale.set(.9, .09, 1);
      floor.material.opacity = .2 * presence * (1 - .7 * away);

      // Head: chin up toward her own lights, turning to you to listen.
      const attend = listen + .65 * talk + .5 * wait + .25 * w.approved;
      const own = w.idle + think + .35 * talk + .5 * wait + .75 * w.approved;
      const yaw = .5 * own + .1 * listen + .05 * think * sin(t * 1.3) - .35 * away * .3 + f.look.yaw * attend
        - .12 * wait - figure.rotation.y * listen - body.rotation.y * listen;
      const pitch = -.085 * w.idle - .11 * think + .05 * think * cos(t * 2.2) + .025 * listen + .2 * down + .22 * away
        - .035 * voice * talk + f.look.pitch * attend;
      head.rotation.set(pitch - .006 * breath, yaw, -.04 * w.idle + .09 * listen - .04 * think, 'YXZ');
      head.visible = shared.top.value > 1.56;
    },
  };
}
