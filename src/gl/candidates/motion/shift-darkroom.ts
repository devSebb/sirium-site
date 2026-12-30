import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, Group, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3,
  type Object3D, type ShaderMaterialParameters,
} from 'three';
import { Follow, glow, TONE, type Candidate, type Frame, type Mood } from '../kit';
import { Engraving, Enamel, Hair, Shade, type Point } from './etch';
import { bell, limit, pi } from './form';
import { light } from './instrument';
import { projection } from './projection';
import { sculpt } from './sculpt';

/**
 * Darkroom. An architect drawn in navy ink walks out of his own blueprint and draws a chair for you.
 *
 * One pen shader draws everything: hatching, halftone and contour on the inked side, cloth, leather
 * and walnut on the real side. A field in rig space decides which side a point is on. On the way in,
 * the vertex stage lifts the flat print off the sheet, polished loafer first. The chair is cut by a
 * moving plane, with solid timber on one side and its construction lines on the other.
 */

const { sin, cos, abs, min, max, sqrt, PI } = Math;

// Materials, in the order the pen shader reads them.
const Linen = 0, Satin = 1, Flesh = 2, Shirt = 3, Wool = 4, Leather = 5, Brass = 6, Curl = 7,
  Straw = 8, Eye = 9, Walnut = 10, Cushion = 11, Pen = 12, Line = 13, Swatch = 14;

const SHEET = -.365;
const STAND = -.105;
const HIP = .95;
const UP = new Vector3(0, 1, 0);

/** Collects parametric surfaces into one buffer, so a whole garment is one draw. */
class Pattern {
  private p: number[] = [];
  private u: number[] = [];
  private c: number[] = [];
  private i: number[] = [];

  patch(id: number, cols: number, rows: number, draw: (u: number, v: number) => Point, loop = false) {
    const start = this.p.length / 3, n = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) for (let k = 0; k < n; k++) {
      this.p.push(...draw(k / cols, j / rows));
      this.u.push(k / cols, j / rows);
      this.c.push(id, 1);
      if (j === rows || k === cols) continue;
      const a = start + j * n + k, b = start + j * n + (k + 1) % n;
      this.i.push(a, b, b + n, a, b + n, a + n);
    }
  }

  /** A bar with a softened rectangular section, carried along a curve. Returns its four arrises. */
  bar(id: number, path: Point[], size: (t: number) => [number, number], ref: Point, closed = false, steps = 40, square = .55) {
    const curve = new CatmullRomCurve3(path.map(q => new Vector3(...q)), closed);
    const face = new Vector3(...ref), side = new Vector3(), up = new Vector3();
    const arris: Point[][] = [[], [], [], []];
    const at = new Vector3(), tangent = new Vector3();
    let w = 0, h = 0;
    const soft = (n: number) => Math.sign(n) * abs(n) ** square;
    this.patch(id, 16, steps, (u, v) => {
      if (u === 0) {
        curve.getPoint(v, at);
        curve.getTangent(v, tangent);
        side.crossVectors(tangent, face).normalize();
        up.crossVectors(side, tangent).normalize();
        [w, h] = size(v);
        for (let k = 0; k < 4; k++) {
          const a = k === 0 || k === 3 ? 1 : -1, b = k < 2 ? 1 : -1;
          arris[k].push([at.x + .92 * (a * w * side.x + b * h * up.x), at.y + .92 * (a * w * side.y + b * h * up.y),
            at.z + .92 * (a * w * side.z + b * h * up.z)]);
        }
      }
      const a = w * soft(cos(2 * PI * u)), b = -h * soft(sin(2 * PI * u));
      return [at.x + a * side.x + b * up.x, at.y + a * side.y + b * up.y, at.z + a * side.z + b * up.z];
    }, true);
    return arris;
  }

  /** A round wire through the given points. */
  wire(id: number, points: Point[], r: number) {
    const at = new Vector3(), t = new Vector3(), a = new Vector3(), b = new Vector3();
    this.patch(id, 5, points.length - 1, (u, v) => {
      if (u === 0) {
        const j = Math.round(v * (points.length - 1));
        at.set(...points[j]);
        t.set(...points[min(points.length - 1, j + 1)]).sub(a.set(...points[max(0, j - 1)])).normalize();
        a.set(abs(t.y) > .8 ? 1 : 0, abs(t.y) > .8 ? 0 : 1, 0).cross(t).normalize();
        b.crossVectors(t, a);
      }
      const x = r * cos(2 * PI * u), y = r * sin(2 * PI * u);
      return [at.x + a.x * x + b.x * y, at.y + a.y * x + b.y * y, at.z + a.z * x + b.z * y];
    }, true);
  }

  bead(id: number, x: number, y: number, z: number, rx: number, ry: number, rz: number) {
    this.patch(id, 12, 7, (u, v) => {
      const s = sin(PI * v);
      return [x + rx * s * cos(2 * PI * u), y - ry * cos(PI * v), z - rz * s * sin(2 * PI * u)];
    }, true);
  }

  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('rest', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.u, 2));
    g.setAttribute('code', new Float32BufferAttribute(this.c, 2));
    g.setIndex(this.i);
    g.computeVertexNormals();
    return g;
  }
}

/** Smooth interpolation through a table of stations keyed on the first column. */
function station(rows: number[][], y: number) {
  let k = 0;
  while (k < rows.length - 2 && y > rows[k + 1][0]) k++;
  const a = rows[max(0, k - 1)], b = rows[k], c = rows[k + 1], d = rows[min(rows.length - 1, k + 2)];
  const t = limit((y - b[0]) / (c[0] - b[0]));
  return b.map((_, n) => {
    const m0 = (c[n] - a[n]) * (c[0] - b[0]) / (c[0] - a[0]), m1 = (d[n] - b[n]) * (c[0] - b[0]) / (d[0] - b[0]);
    return b[n] + t * (m0 + t * (3 * (c[n] - b[n]) - 2 * m0 - m1 + t * (2 * (b[n] - c[n]) + m0 + m1)));
  });
}

const PEN = /* glsl */ `
  #ifndef NIB
  #define NIB 3.0
  #endif
  float grain(vec2 q) { return fract(sin(dot(q, vec2(41.7, 289.3))) * 4371.55); }
  float rule(float s, float duty) {
    float d = abs(fract(s) - .5) * 2., fw = fwidth(s) * 2.;
    return clamp((duty - d) / max(fw, .02) + .5, 0., 1.) * step(.001, duty);
  }
  // Keep the pen's line spacing steady on screen by crossing between octaves.
  float hatch(vec3 p, vec3 d, float duty, float px) {
    duty *= mix(1., .72, smoothstep(.0018, .0040, px));
    float lod = log2(1. / (px * NIB)), f = exp2(floor(lod) - 1.), k = fract(lod);
    float s = dot(p, d);
    return max(rule(s * f, duty), rule(s * f * 2. , duty * k));
  }`;

function ink(shared: ShaderMaterialParameters['uniforms'], chair: boolean) {
  return new ShaderMaterial({
    side: DoubleSide,
    defines: chair ? { CHAIR: 1 } : {},
    uniforms: shared,
    vertexShader: /* glsl */ `
      attribute vec3 rest;
      attribute vec2 code;
      uniform mat4 toRig, fromRig;
      uniform float emerge, jaw;
      varying vec3 vRest, vRig, vN, vEye;
      varying vec2 vUv, vCode;
      varying float vOut;
      void main() {
        vec3 q = position;
        vRest = rest;
        #ifdef HEAD
          q.y -= .0062 * jaw * smoothstep(.069, .060, q.y) * smoothstep(.0, .05, q.z);
        #endif
        vec3 r = (toRig * modelMatrix * vec4(q, 1.)).xyz;
        vOut = 1.;
        #ifndef CHAIR
          // The loafer leaves the paper first, then the open hand. The hat is last.
          float late = .9 * clamp(.05 + .28 * r.y + .5 * smoothstep(-.42, .2, r.x), 0., 1.);
          vOut = smoothstep(0., 1., emerge * 1.9 - late);
          r.z = mix(${SHEET.toFixed(3)} + .022 + r.z * .03, r.z, vOut);
        #endif
        vRig = r;
        vec4 p = viewMatrix * fromRig * vec4(r, 1.);
        vN = normalMatrix * normal;
        vEye = -p.xyz;
        vUv = uv;
        vCode = code;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float dusk, drawn, real, wipe, fill, clock, blink, jaw, mint, amber;
      uniform vec2 gaze;
      varying vec3 vRest, vRig, vN, vEye;
      varying vec2 vUv, vCode;
      varying float vOut;
      ${PEN}
      void main() {
        int id = int(vCode.x + .5);
        vec3 p = vRest;
        float px = max(1e-5, min(length(dFdx(p)), length(dFdy(p))));
        vec3 navy = vec3(.010, .018, .072), paper = vec3(.86, .71, .49), gilt = vec3(1., .68, .30);
        vec3 seam = mix(gilt, vec3(.20, .92, .56), mint);
        float cut = 1.;
        #ifdef CHAIR
          float across = p.x + .22 * p.z - .10 * p.y;
          float edge = (id == ${Cushion} ? fill : wipe) - across;
          if (id == ${Line}) {
            if (edge > .004 && mint < .04) discard;
            vec3 pencil = mix(vec3(.055, .15, .62), vec3(.62, .70, 1.), .30 + .5 * dusk);
            pencil = mix(pencil, seam * 1.3, max(exp(-abs(edge) * 26.), mint));
            gl_FragColor = vec4(pencil, 1.);
            #include <colorspace_fragment>
            return;
          }
          if (edge < 0.) discard;
          cut = edge;
        #else
          vec2 cell = vRig.xy * 95.;
          if (grain(floor(cell)) * .55 + .9 * length(fract(cell) - .5) > drawn * 1.25) discard;
        #endif
        vec3 n = normalize(vN), v = normalize(vEye);
        bool inside = !gl_FrontFacing;
        if (dot(n, v) < 0.) n = -n;
        float facing = dot(n, v);
        float lit = dot(n, normalize(vec3(-.56, .62, .55)));
        float tone = clamp(.5 + .5 * lit, 0., 1.);
        float spec = pow(max(0., dot(n, normalize(vec3(-.36, .42, .83)))), 26.);
        float ao = vCode.y;
        tone *= mix(.62, 1., ao);

        // Garment details that are cut rather than modelled.
        bool dark = id == ${Satin} || id == ${Wool} || id == ${Curl} || id == ${Pen};
        vec3 dye = vec3(.80, .66, .45);
        float mark = 0.;
        if (id == ${Satin}) dye = vec3(.022, .034, .115);
        if (id == ${Flesh}) dye = vec3(.62, .335, .19);
        if (id == ${Shirt}) {
          dye = vec3(.88, .78, .62);
          float open = (p.y - .215) * .36 - abs(p.x);
          if (p.y < .115) {
            dark = true; dye = vec3(.022, .034, .115);
            tone *= .72 + .5 * abs(fract(p.y * 46.) - .5);
            mark = -rule(p.y * 46., .16);
          } else if (open > 0.) dye = vec3(.62, .335, .19);
          mark += p.y > .115 ? 1. - smoothstep(.0012, .0012 + px * 1.3, abs(open)) : 0.;
          if (p.y > .115 && p.y < .215) mark = max(mark, 1. - smoothstep(.0006, .0006 + px, abs(p.x - .004)));
        }
        if (id == ${Wool}) dye = vec3(.017, .024, .070);
        if (id == ${Leather}) dye = vec3(.062, .008, .007);
        if (id == ${Brass}) dye = vec3(.72, .42, .13);
        if (id == ${Curl} || id == ${Pen}) dye = navy;
        if (id == ${Straw}) dye = vec3(.84, .70, .47);
        if (id == ${Walnut}) {
          float ring = p.x * 55. + 3. * sin(p.y * 11. + p.z * 7.) + p.z * 70. + p.y * 9.;
          float vein = .5 + .5 * sin(ring + 1.7 * sin(ring * .37));
          dye = mix(vec3(.105, .031, .013), vec3(.33, .115, .042), vein * .8 + .2 * sin(ring * 4.3));
        }
        if (id == ${Cushion}) dye = vec3(.82, .68, .47);
        #ifdef HEAD
          if (id == ${Flesh}) {
            // The mouth opens along the drawn line. Its corners stay up.
            float x = abs(p.x), smile = .0672 + 7.2 * x * x;
            float lip = abs(p.y - smile + .0024 * jaw) - .00055 - .0036 * jaw * (1. - x * x / .0005);
            if (p.z > .04 && x < .0265) mark = max(mark, 1. - smoothstep(0., px * 1.2, lip));
          }
          if (id == ${Eye}) {
            vec2 e = (vUv - vec2(.5 + gaze.x, .52 + gaze.y)) * vec2(3.45, 1.);
            float iris = length(e);
            dye = vec3(.93, .86, .73);
            dye = mix(dye, vec3(.10, .045, .02), 1. - smoothstep(.50, .56, iris));
            dye = mix(dye, vec3(.004, .005, .014), 1. - smoothstep(.24, .29, iris));
            dye = mix(dye, vec3(1.), 1. - smoothstep(.10, .17, length(e - vec2(-.19, .24))));
            dye *= .62 + .38 * smoothstep(1., .68, vUv.y);
            if (vUv.y > 1. - blink) dye = paper * .86;
            gl_FragColor = vec4(dye, 1.);
            #include <colorspace_fragment>
            return;
          }
        #endif

        // The inked man.
        float line = 1. - smoothstep(.20, .30, facing);
        // The lining of the brim stays solid ink, even edge on.
        if (id == ${Satin} && vRig.y > 1.56) line = 0.;
        vec3 h1 = vec3(.62, .70, .28), h2 = vec3(-.66, .62, .38);
        float shade = 1. - tone - (id == ${Flesh} ? .10 : 0.);
        float strokes = hatch(p, h1, clamp((shade - .27) * 1.25, 0., .72), px);
        strokes = max(strokes, hatch(p, h2, clamp((shade - .47) * 1.4, 0., .75), px));
        float solid = smoothstep(.80, .84, shade);
        vec3 drawing;
        if (dark) {
          float glint = hatch(p, h1, clamp((tone - .72) * 1.7, 0., .5), px);
          drawing = mix(navy, paper, max(glint, .82 * line));
          if (mark < 0.) drawing = mix(drawing, paper, -mark * .85);
        } else {
          // Halftone sits under the pen and follows the same light.
          float f = exp2(floor(log2(1. / (px * 5.)))) ;
          vec2 dots = fract(mat2(.8, .6, -.6, .8) * (p.xy + p.z * vec2(.5, .3)) * f) - .5;
          float dot_ = 1. - smoothstep(-.09, .09, length(dots) - .44 * smoothstep(.20, .62, shade));
          float inked = max(max(strokes, solid), max(line, max(mark, 0.)));
          if (id != ${Flesh}) inked = max(inked, dot_ * .72 * step(.2, shade));
          vec3 ground = id == ${Flesh} ? vec3(.88, .69, .46) : paper;
          if (id == ${Leather} || id == ${Brass} || id == ${Walnut}) ground = mix(paper, dye, .72);
          drawing = mix(ground, navy, inked);
        }

        // The same man in cloth and leather.
        float thread = 1.;
        if (px < .0011) {
          float a = sin(p.x * 2100. + p.z * 1200.), b = sin(p.y * 2300.);
          float woven = id == ${Linen} || id == ${Cushion} || id == ${Wool} || id == ${Straw} ? 1. : 0.;
          thread += .13 * woven * a * b * (1. - smoothstep(.0004, .0011, px));
        }
        float gloss = id == ${Leather} ? .34 : id == ${Walnut} ? .55 : id == ${Brass} ? 1.1 : id == ${Satin} ? .20 : .07;
        vec3 body = dye * thread * (.16 + .98 * tone * tone + .16 * tone);
        body += vec3(1., .84, .6) * gloss * spec;
        body += mix(vec3(1., .66, .34), vec3(.36, .50, 1.), .5 + .5 * n.x) * pow(1. - facing, 3.) * (.17 + .26 * dusk);
        vec3 score = dark ? mix(body, body * 2.1 + vec3(.02, .022, .03), .55) : mix(body, navy, .62);
        body = mix(body, score, .74 * (dark ? hatch(p, h1, clamp((tone - .66) * 1.1, 0., .38), px) : strokes));
        body = mix(body, dark ? body : navy, .7 * max(mark, 0.));
        if (mark < 0.) body *= 1. + .5 * mark;
        body = mix(body, navy, .5 * line * (dark ? 0. : 1.));

        #ifdef CHAIR
          float side = 1.;
          if (inside) body = mix(seam * .9, vec3(.12, .04, .02), hatch(p, h1, .5, px));
          body += seam * (1.15 * exp(-cut * 130.) + .16 * exp(-cut * 20.));
        #else
          float field = real - (vRig.x + .125) - .30 * (vRig.y - 1.) + .42 * vRig.z + .012 * sin(vRig.y * 31.)
            - .8 * smoothstep(1.41, 1.56, vRig.y - 3. * max(0., -.24 - vRig.x));
          float side = smoothstep(-.006, .006, field) * smoothstep(.55, .95, vOut);
          if (id == ${Swatch}) {
            side = 1.;
            float border = step(.09, min(min(vUv.x, 1. - vUv.x), min(vUv.y, 1. - vUv.y)));
            body = mix(vec3(1., .86, .58), vec3(1., .47, .055), border) * (.86 + .24 * amber);
          }
        #endif
        vec3 c = mix(drawing, body, side);
        #ifndef CHAIR
          c += gilt * .85 * exp(-abs(field) * 260.) * smoothstep(.6, 1., vOut) * (id == ${Swatch} ? 0. : 1.);
          c += gilt * .9 * (1. - abs(2. * vOut - 1.)) * line;
        #endif
        c *= mix(vec3(1.), vec3(.74, .76, .86), dusk);
        c += vec3(1., .68, .34) * dusk * .30 * pow(1. - facing, 2.6);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** The blueprint he comes from. Its two long edges roll, so it can open and close like a scroll. */
function blueprint(shared: ShaderMaterialParameters['uniforms']) {
  const geometry = new PlaneGeometry(1.06, 1.77, 110, 24);
  geometry.translate(0, .905, 0);
  return new Mesh(geometry, new ShaderMaterial({
    side: DoubleSide,
    uniforms: shared,
    vertexShader: /* glsl */ `
      uniform float open, clock;
      varying vec2 q;
      varying vec3 vN, vEye;
      varying float roll;
      void main() {
        q = position.xy;
        float s = sign(position.x), d = abs(position.x), flat_ = .012 + .435 * open;
        float over = max(0., d - flat_), r = .021 + .004 * (over / .5);
        float a = over / r;
        vec3 p = vec3(s * (min(d, flat_) + r * sin(a)), position.y, r * (1. - cos(a)));
        p.z += .006 * sin(position.y * 3.1 + clock * .8) * open * smoothstep(0., .3, d);
        roll = clamp(a, 0., 1.);
        vN = normalMatrix * vec3(-s * sin(a), 0., cos(a));
        vec4 e = modelViewMatrix * vec4(p, 1.);
        vEye = -e.xyz;
        gl_Position = projectionMatrix * e;
      }`,
    fragmentShader: /* glsl */ `
      uniform float dusk, emerge, drawn, clock, plan;
      varying vec2 q;
      varying vec3 vN, vEye;
      varying float roll;
      ${PEN}
      float px;
      float stroke(float d, float w) { return 1. - smoothstep(w, w + px * 1.25, abs(d)); }
      float solid(float d) { return 1. - smoothstep(0., px * 1.2, d); }
      float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
      float limb(vec2 p, vec2 a, vec2 b, float ra, float rb) {
        vec2 d = b - a; float t = clamp(dot(p - a, d) / dot(d, d), 0., 1.);
        return length(p - a - d * t) - mix(ra, rb, t);
      }
      float join(float a, float b) { float h = max(.05 - abs(a - b), 0.) / .05; return min(a, b) - h * h * .0125; }
      // The place in the drawing that he has just left.
      float figure(vec2 p) {
        p.x -= ${STAND.toFixed(3)};
        float d = limb(p, vec2(.0, 1.34), vec2(0., .95), .165, .14);
        d = join(d, limb(p, vec2(-.07, .9), vec2(-.12, .09), .095, .05));
        d = join(d, limb(p, vec2(.07, .9), vec2(.10, .09), .095, .05));
        d = join(d, limb(p, vec2(-.16, 1.38), vec2(-.24, .98), .06, .045));
        d = join(d, limb(p, vec2(.16, 1.38), vec2(.27, .98), .06, .045));
        d = join(d, limb(p, vec2(0., 1.56), vec2(0., 1.66), .072, .08));
        vec2 h = p - vec2(0., 1.685); h.y -= h.x * .1;
        return min(d, (length(h / vec2(.19, .035)) - 1.) * .035);
      }
      void main() {
        px = max(1e-5, length(vec2(length(dFdx(q)), length(dFdy(q)))) * .7);
        vec3 n = normalize(vN), v = normalize(vEye);
        bool back = !gl_FrontFacing;
        if (dot(n, v) < 0.) n = -n;
        float lamp = .72 + .34 * dot(n, normalize(vec3(-.5, .55, .66)));
        vec3 blue = vec3(.010, .029, .125), chalk = vec3(.80, .78, .68);
        float fine = max(rule(q.x * 20. + .5, .035), rule(q.y * 20. + .5, .035)) * (1. - smoothstep(.002, .006, px));
        float bold = max(rule(q.x * 4. + .5, .012), rule(q.y * 4. + .5, .012));
        float art = 0.;
        // Arcs and stepped bars behind the shoulder.
        vec2 a = q - vec2(.02, .98);
        float sweep_ = smoothstep(.0, .02, -a.x + .10) * step(0., a.y);
        art = max(art, sweep_ * (solid(abs(length(a) - .455) - .011) + stroke(length(a) - .425, .003) + stroke(length(a) - .485, .002)));
        vec2 a2 = q - vec2(-.02, .66);
        art = max(art, step(0., a2.y) * step(a2.x, 0.) * (solid(abs(length(a2) - .405) - .007) + stroke(length(a2) - .38, .002)));
        for (int i = 0; i < 3; i++) {
          float k = float(i);
          art = max(art, .92 * solid(box(q - vec2(-.405 + .052 * k, 1.13 + .055 * k), vec2(.017, .11 + .055 * k))));
        }
        // The chair in elevation, with its centre line and two dimensions.
        vec2 c = q - vec2(.265, 0.);
        float hoop = c.y > .66 ? length((c - vec2(0., .66)) / vec2(.165, .19)) - 1. : abs(c.x) / .165 - 1.;
        art = max(art, .8 * step(.45, c.y) * stroke(hoop * .165, .0018));
        art = max(art, .8 * step(.45, c.y) * stroke((hoop + .2) * .165, .0012));
        art = max(art, .8 * stroke(box(c - vec2(0., .425), vec2(.18, .024)), .0015));
        art = max(art, .8 * step(c.y, .4) * step(.03, c.y) * stroke(abs(c.x) - .165 - .02 * (1. - c.y / .4), .0018));
        float dash = step(.35, fract(q.y * 17.));
        art = max(art, .6 * dash * stroke(c.x, .0008) * step(c.y, 1.0));
        art = max(art, .7 * stroke(c.y - .93, .0009) * step(abs(c.x), .175));
        art = max(art, .7 * stroke(abs(c.x) - .165, .0009) * step(abs(c.y - .93), .022));
        // Title block and margin.
        art = max(art, .55 * stroke(box(q - vec2(0., .905), vec2(.425, .85)), .0012));
        art = max(art, .5 * stroke(box(q - vec2(-.32, .115), vec2(.09, .042)), .001));
        art = max(art, .5 * stroke(q.y - .115, .0007) * step(abs(q.x + .32), .09));
        // An empty, hatched outline waits for him.
        float f = figure(q), away = clamp(emerge * 1.4 - .2, 0., 1.);
        art *= mix(1., smoothstep(-.004, .004, f), away);
        float vacancy = max(.8 * stroke(f, .0014), .15 * step(f, 0.) * hatch(vec3(q, 0.), vec3(.7, .7, 0.), .28, px));
        art = max(art, vacancy * max(away, .12 * (1. - drawn)));
        float pulse = exp(-pow((fract(clock * .07) * 2.3 - .25 - q.y) * 15., 2.));
        vec3 col = blue * lamp + chalk * (.055 * fine + .10 * bold);
        col = mix(col, chalk * (.72 + .28 * lamp), clamp(art, 0., 1.) * plan);
        col += vec3(1., .68, .32) * pulse * (.035 + .34 * art);
        if (back) {
          float ghost = clamp(art, 0., 1.);
          col = mix(vec3(.66, .54, .38), vec3(.26, .29, .40), .12 + .62 * ghost) * lamp;
        }
        col *= 1. - .20 * roll;
        col *= mix(vec3(1.), vec3(.86, .90, 1.12), dusk);
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  }));
}

/** The shadow is drawn too: crosshatched ink on the floor, under the shoes and the four legs. */
function inkShadow(shared: ShaderMaterialParameters['uniforms']) {
  const geometry = new PlaneGeometry(1.16, 1.16);
  geometry.rotateX(-PI / 2);
  return new Mesh(geometry, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: shared,
    vertexShader: `varying vec2 q; void main(){ q = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: /* glsl */ `
      uniform float emerge, drawn, solidity, dusk;
      varying vec2 q;
      ${PEN}
      float pool(vec2 c, vec2 r) { return exp(-1.7 * dot((q - c) / r, (q - c) / r)); }
      void main() {
        float px = max(1e-5, min(length(dFdx(q)), length(dFdy(q))));
        float man = pool(vec2(-.10, .02), vec2(.20, .24)) * emerge * drawn;
        float chair = pool(vec2(.30, .08), vec2(.24, .24)) * (.25 + .75 * solidity);
        float d = max(man, chair) * (1. - smoothstep(.50, .57, length(q)));
        float a = max(hatch(vec3(q, 0.), vec3(.8, .6, 0.), d * .55, px), hatch(vec3(q, 0.), vec3(-.6, .8, 0.), max(0., d - .4) * .8, px));
        gl_FragColor = vec4(vec3(.012, .020, .075), a * .62 + .24 * d);
        gl_FragColor.a *= 1. - .35 * dusk;
        #include <colorspace_fragment>
      }`,
  }));
}

const TORSO: number[][] = [
  [.79, .196, .138, -.012], [.87, .184, .131, -.010], [.97, .164, .119, -.008], [1.07, .158, .113, -.006],
  [1.18, .172, .119, -.001], [1.29, .188, .124, .003], [1.37, .195, .112, -.003], [1.415, .178, .094, -.010],
  [1.447, .128, .076, -.016], [1.475, .083, .066, -.018], [1.49, .070, .062, -.018],
];
const OPENING: number[][] = [[.79, .74], [.90, .52], [.99, .40], [1.1, .45], [1.25, .57], [1.38, .66], [1.44, .74], [1.49, .95]];

/** Shirt, cummerbund, neck and an open dinner jacket with one unbroken shawl collar. */
function jacket() {
  const cloth = new Pattern();
  const at = (y: number, a: number, off: number): Point => {
    const [, w, d, z] = station(TORSO, y);
    const back = max(0, -cos(a));
    const drape = .0045 * sin(5 * a + 9 * y) * bell((y - .84) / .11) + .0028 * sin(80 * y + 5 * a) * bell((y - 1.06) / .07);
    return [sin(a) * (w + off + drape), y - HIP, z + cos(a) * (d + off + drape) - .012 * back * bell((y - 1.29) / .12)];
  };
  cloth.patch(Shirt, 64, 44, (u, v) => {
    const y = .88 + .60 * v, p = at(y, 2 * PI * u, -.013);
    // A cummerbund stands slightly proud of the shirt.
    const band = .006 * limit((1.068 - y) / .006);
    p[0] += band * sin(2 * PI * u);
    p[2] += band * cos(2 * PI * u);
    return p;
  }, true);
  cloth.patch(Flesh, 40, 20, (u, v) => {
    const a = 2 * PI * u;
    const [, w, d, z] = station([[1.42, .10, .070, -.016], [1.455, .070, .062, -.018], [1.50, .056, .056, -.012],
      [1.55, .053, .052, -.004], [1.60, .048, .044, .002]], 1.42 + .18 * v);
    const tendon = bell((abs(Math.atan2(sin(a), cos(a))) - .3 - 1.4 * v) / .25);
    return [sin(a) * w * (1 + .06 * tendon), 1.42 + .18 * v - HIP, z + cos(a) * d + .004 * tendon];
  }, true);
  cloth.patch(Linen, 72, 52, (u, v) => {
    const y = .79 + .695 * v, gap = station(OPENING, y)[1];
    const a = gap + (2 * PI - 2 * gap) * u;
    const p = at(y, a, .004);
    // Rounded quarters and one vent at the back.
    p[1] += .055 * bell((min(a, 2 * PI - a) - .5) / .3) * bell(v / .12);
    p[2] -= .010 * bell((a - PI) / .10) * bell(v / .22);
    return p;
  });
  for (const s of [-1, 1]) {
    cloth.patch(Satin, 12, 40, (u, v) => {
      const y = .965 + .515 * v, gap = station(OPENING, y)[1];
      const broad = .52 * sin(PI * min(1, .04 + .80 * v)) ** .8;
      const t = s > 0 ? u : 1 - u;
      const p = at(y, s * (gap - .015 + broad * t), .007 + .012 * sin(PI * t) + .008 * (1 - t));
      return p;
    });
    // The dark shirt collar lies open outside the V.
    const inner = [new Vector3(s * .058, 1.505, -.006), new Vector3(s * .046, 1.44, .062), new Vector3(s * .012, 1.30, .125)];
    const outer = [new Vector3(s * .073, 1.495, -.012), new Vector3(s * .092, 1.435, .066), new Vector3(s * .066, 1.335, .134)];
    const a = new CatmullRomCurve3(inner), b = new CatmullRomCurve3(outer), p = new Vector3(), q = new Vector3();
    cloth.patch(Satin, 6, 14, (u, v) => {
      const t = s > 0 ? u : 1 - u;
      a.getPoint(v, p); b.getPoint(v, q);
      p.lerp(q, t);
      return [p.x, p.y - HIP, p.z + .007 * sin(PI * t) + .002];
    });
  }
  // The shawl carries on around the nape, over a folded stand.
  cloth.patch(Satin, 40, 10, (u, v) => {
    const a = .95 + (2 * PI - 1.9) * u, fold = PI * v;
    const r = .072 + .020 * v, lift = .030 * sin(fold) - .024 * v;
    return [sin(a) * (r + .004), 1.478 + lift - HIP, -.018 + cos(a) * (r - .003)];
  });
  // Pocket square, breast welt and one covered button.
  for (let i = 0; i < 3; i++) cloth.patch(Satin, 4, 6, (u, v) => {
    const p = at(1.272 + v * (.034 + .010 * (i % 2)), .98 + i * .07 + (u - .5) * .12 * (1 - v), .010);
    return p;
  });
  cloth.patch(Linen, 8, 3, (u, v) => at(1.262 + .014 * v, .92 + .30 * u, .008 + .004 * sin(PI * v)));
  for (const s of [-1, 1]) cloth.patch(Linen, 10, 4, (u, v) => at(.905 + .030 * v, s * (1.02 + .46 * (s > 0 ? u : 1 - u)), .0055 + .003 * sin(PI * v)));
  const [bx, by, bz] = at(.985, -.47, .011);
  cloth.bead(Brass, bx, by, bz, .008, .008, .005);
  return cloth.build();
}

/** A pleated high waist, fixed to the pelvis. */
function waist() {
  const cloth = new Pattern();
  cloth.patch(Wool, 48, 14, (u, v) => {
    const a = 2 * PI * u, y = .735 + .265 * v;
    const [, w, d] = station([[.735, .020, .040], [.775, .105, .088], [.825, .156, .114], [.875, .167, .119], [.93, .160, .113], [1.0, .143, .100]], y);
    const pleat = 1 + .02 * cos(18 * a) * bell((cos(a) - 1) / .5);
    return [sin(a) * w * pleat, y, cos(a) * d * pleat - .006];
  }, true);
  return cloth.build();
}

function loafer(s: number) {
  const shoe = new Pattern();
  const plan = (z: number) => .043 * sqrt(max(0, 1 - ((z - .045) / .137) ** 4)) * (1 - .17 * bell((z + .005) / .05));
  const last = (z: number) => .034 + .044 * limit((.075 - z) / .11) ** 1.2 - .016 * limit((z - .10) / .08) ** 2;
  shoe.patch(Pen, 40, 3, (u, v) => {
    const a = 2 * PI * u, z = .045 + .139 * cos(a), w = plan(z * .985 + .0007) + .003;
    return [Math.sign(sin(a)) * w * min(1, abs(sin(a)) * 3), v < .9 ? .014 * v * 1.5 : .014, z];
  }, true);
  // The upper closes over the toe, with a raised apron seam and a penny strap.
  shoe.patch(Leather, 28, 40, (u, v) => {
    const z = -.090 + .272 * v, a = PI * u, w = plan(z), h = last(z);
    const puff = .0032 * bell((abs(cos(a)) - .58) / .13) * limit((z - .035) / .03);
    const strap = .0040 * bell((z - .060) / .016) ** 2;
    return [-cos(a) * (w + strap), .013 + (h - .006 + puff + strap) * sin(a) ** .62 + s * .001 * cos(a), z];
  });
  shoe.wire(Pen, Array.from({ length: 21 }, (_, i): Point => {
    const a = PI * (i / 20), z = .048 + .092 * sin(a);
    return [-cos(a) * .026, last(z) + .0085 - .006 * bell(sin(a) / .5), z];
  }), .0013);
  shoe.patch(Pen, 20, 5, (u, v) => {
    const a = 2 * PI * u;
    return [sin(a) * .036, .055 + .07 * v, -.022 + cos(a) * .043];
  }, true);
  return shoe.build();
}

/** Cloth over a two-bone limb. One continuous tube bends through the joint and gathers there. */
class Limb {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly end = new Vector3();
  readonly bend = new Vector3();
  private readonly rest: Float32Array;
  private readonly turn: Float32Array;
  private readonly dir = new Vector3();
  private readonly f = new Vector3();
  private readonly r = new Vector3();
  private readonly t = new Vector3();
  private readonly c = new Vector3();

  constructor(id: number, material: ShaderMaterial, rows: number[][], private readonly upper: number,
    private readonly lower: number, private readonly cols = 26, private readonly steps = 40) {
    const g = new Pattern(), total = upper + lower, joint = upper / total;
    g.patch(id, cols, steps, (u, v) => {
      const a = 2 * PI * u, [, w, d, z] = station(rows, v);
      // Compression folds inside the joint, longer pulls above the hem.
      const inner = .5 - .5 * cos(a);
      const fold = 1 + (id === Linen ? .085 : .045) * sin(78 * v + 2 * sin(a)) * bell((v - joint) / .10) * (.3 + inner)
        + .035 * sin(52 * v + 3 * a) * bell((v - .90) / .09);
      const crease = id === Wool ? .006 * bell(sin(a) / .16) * abs(cos(a)) : 0;
      return [sin(a) * w * fold, v * total, cos(a) * d * fold + Math.sign(cos(a)) * crease + z];
    }, true);
    const geometry = g.build();
    this.rest = (geometry.getAttribute('position').array as Float32Array).slice();
    this.turn = (geometry.getAttribute('normal').array as Float32Array).slice();
    (geometry.getAttribute('position') as BufferAttribute).setUsage(DynamicDrawUsage);
    (geometry.getAttribute('normal') as BufferAttribute).setUsage(DynamicDrawUsage);
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  /** Solve from the root to the target. `pole` is where the joint should point. */
  pose(root: Vector3, target: Vector3, pole: Vector3) {
    const { dir, f, r, t, c, bend, end, upper, lower, cols } = this;
    dir.subVectors(target, root);
    const reach = max(abs(upper - lower) + .06, min(upper + lower - .002, dir.length()));
    dir.normalize();
    end.copy(root).addScaledVector(dir, reach);
    const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
    f.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
    bend.copy(root).addScaledVector(dir, along).addScaledVector(f, sqrt(max(0, upper * upper - along * along)));
    r.crossVectors(dir, f).normalize();
    const geometry = this.mesh.geometry;
    const pos = geometry.getAttribute('position') as BufferAttribute, nor = geometry.getAttribute('normal') as BufferAttribute;
    const P = pos.array, N = nor.array, soft = .055, total = upper + lower;
    for (let j = 0; j <= this.steps; j++) {
      const s = this.rest[j * cols * 3 + 1];
      // A short quadratic turn replaces the hard corner at the joint.
      const k = limit((s - upper + soft) / (2 * soft));
      const a = min(s, upper - soft) / upper, b = max(0, s - upper - soft) / lower + soft / lower;
      if (k <= 0) c.lerpVectors(root, bend, a);
      else if (k >= 1) c.lerpVectors(bend, end, min(1, b));
      else {
        const u = 1 - k, i = 1 - soft / upper, o = soft / lower;
        c.set(0, 0, 0).addScaledVector(root, u * u * (1 - i)).addScaledVector(bend, u * u * i + 2 * u * k + k * k * (1 - o))
          .addScaledVector(end, k * k * o);
      }
      t.subVectors(bend, root).normalize().multiplyScalar(1 - k);
      dir.subVectors(end, bend).normalize();
      t.addScaledVector(dir, k).normalize();
      f.crossVectors(t, r).multiplyScalar(-1).normalize();
      // Keep the cloth's own forward side towards the joint.
      for (let i = j * cols * 3; i < (j + 1) * cols * 3; i += 3) {
        const x = this.rest[i], z = this.rest[i + 2], nx = this.turn[i], ny = this.turn[i + 1], nz = this.turn[i + 2];
        P[i] = c.x - r.x * x + f.x * z;
        P[i + 1] = c.y - r.y * x + f.y * z;
        P[i + 2] = c.z - r.z * x + f.z * z;
        N[i] = -r.x * nx + t.x * ny + f.x * nz;
        N[i + 1] = -r.y * nx + t.y * ny + f.y * nz;
        N[i + 2] = -r.z * nx + t.z * ny + f.z * nz;
      }
    }
    if (total) pos.needsUpdate = nor.needsUpdate = true;
  }
}

/** Fingers run along +Y and the palm faces +Z. Each finger has two working joints. */
class Hand {
  readonly root = new Group();
  private readonly fingers: { base: Group; tip: Group }[] = [];
  private readonly thumb = new Group();
  private readonly thumbTip = new Group();
  private readonly m = new Matrix4();
  private readonly x = new Vector3();
  private readonly y = new Vector3();
  private readonly z = new Vector3();

  constructor(side: number, material: ShaderMaterial) {
    const palm = new Pattern();
    palm.patch(Flesh, 22, 18, (u, v) => {
      const a = 2 * PI * u;
      const [, w, d] = station([[0, .020, .017], [.25, .025, .018], [.5, .038, .0165], [.8, .041, .0135], [.95, .036, .010], [1, .004, .003]], v);
      const x = sin(a) * w;
      // Heel, thumb mound and a hollow in the middle of the palm.
      const mound = .009 * bell((x + side * .024) / .015) * bell((v - .42) / .22) - .005 * bell(x / .017) * bell((v - .6) / .2);
      const knuckles = .0022 * cos(x * 330) * bell((v - .88) / .1);
      return [x, -.012 + .104 * v, cos(a) * d + (cos(a) > 0 ? mound : -knuckles)];
    }, true);
    // Shirt cuff, then the three brass buttons of the sleeve.
    palm.patch(Shirt, 24, 4, (u, v) => {
      const a = 2 * PI * u, r = .0325 + .002 * v;
      return [sin(a) * r, -.040 + .042 * (1 - v), cos(a) * (r - .003)];
    }, true);
    this.root.add(new Mesh(palm.build(), material));

    const phalanx = (length: number, a: number, b: number, tip: boolean) => {
      const g = new Pattern();
      g.patch(Flesh, 12, 10, (u, v) => {
        const t = 2 * PI * u, end = tip ? sqrt(max(0, 1 - max(0, (v - .72) / .28) ** 2)) : 1 - .55 * max(0, (v - .85) / .15) ** 2;
        const r = (a + (b - a) * v + .0007 * bell((v - (tip ? .32 : .95)) / .12)) * max(.02, end) * (v === 0 ? .6 : 1);
        return [sin(t) * r, -.004 + (length + .004) * v, cos(t) * r * .92];
      }, true);
      // A nail, held in ink.
      if (tip) g.wire(Pen, [[-b * .55, length * .72, -b * .84], [-b * .5, length * .89, -b * .66], [b * .5, length * .89, -b * .66], [b * .55, length * .72, -b * .84]], .0005);
      return g.build();
    };
    const root = phalanx(.042, .0094, .0083, false), end = phalanx(.041, .0083, .0068, true);
    [[.030, .080, .95], [.011, .085, 1.06], [-.009, .083, 1], [-.0275, .075, .80]].forEach(([x, y, k]) => {
      const base = new Group(), tip = new Group();
      base.position.set(-side * x, y, 0);
      base.rotation.z = side * x * 2.6;
      base.scale.setScalar(k);
      tip.position.y = .042;
      base.add(new Mesh(root, material), tip);
      tip.add(new Mesh(end, material));
      this.root.add(base);
      this.fingers.push({ base, tip });
    });
    this.thumb.position.set(-side * .024, .022, .006);
    this.thumb.scale.setScalar(1.08);
    this.thumbTip.position.y = .042;
    this.thumb.add(new Mesh(root, material), this.thumbTip);
    this.thumbTip.add(new Mesh(end, material));
    this.thumb.rotation.set(.35, 0, side * .72);
    this.root.add(this.thumb);
  }

  /** Curl runs from index to little finger. */
  pose(wrist: Vector3, along: Vector3, palm: Vector3, curl: readonly number[], thumb: number) {
    this.y.copy(along).normalize();
    this.z.copy(palm).addScaledVector(this.y, -palm.dot(this.y)).normalize();
    this.x.crossVectors(this.y, this.z);
    this.root.position.copy(wrist);
    this.root.quaternion.setFromRotationMatrix(this.m.makeBasis(this.x, this.y, this.z));
    this.fingers.forEach(({ base, tip }, i) => {
      base.rotation.x = curl[i] * .86;
      tip.rotation.x = curl[i] * 1.12 + .06;
    });
    this.thumb.rotation.x = .25 + thumb * .55;
    this.thumbTip.rotation.x = thumb * .7;
  }
}

/** The sculpted head from the studio, given a moustache, brows, temple curls and open eyes. */
function likeness(material: ShaderMaterial) {
  const pen = new Engraving(), bust = sculpt('ephemeris', pen), { surface, skull, span } = bust;
  const trace = (kind: number, w: number, d: number, taper: number, n: number, at: (t: number) => Point) =>
    pen.stroke(kind, Array.from({ length: n }, (_, i) => at(i / (n - 1))), w, d, taper, [0, 0, 1], 1, n * 3);
  for (const s of [-1, 1]) {
    pen.patch(Enamel, 28, 10, (u, v) => surface(s * (span + 29 * (u - .5)), 131 + 3 * (u - .5) + (-3.5 + 8.3 * v) * sin(pi * u) ** .8,
      1.5 + 1.5 * sin(pi * u) * sin(pi * v)));
    trace(Shade, 1.25, .8, .35, 11, t => surface(s * (span + 32 * (t - .47)), 131.4 + 3.4 * (t - .5) + 5.2 * sin(pi * t) ** .8, 2.6));
    trace(Shade, .5, .4, .5, 9, t => surface(s * (span + 25 * (t - .45)), 131 + 3 * (t - .5) - 3.9 * sin(pi * t), 1.8));
    // His left brow asks the question.
    const ask = s > 0 ? 4.2 : 0;
    trace(Hair, 2.9, 1.7, .42, 11, t => surface(s * (span - 17 + 37 * t), 147.5 + ask * (.5 + .5 * t) + 5.6 * sin(pi * min(1, t * .82)) - 3 * t * t, 1.6));
    trace(Hair, 3.0, 2.0, .5, 11, t => surface(s * (1.6 + 28 * t), 82.8 - 3.4 * sin(pi * t * .75) + 3.6 * t * t * t, 1.7));
    trace(Shade, .62, .45, .7, 9, t => surface(s * (23 + 11 * t + 2 * sin(pi * t)), 97 - 19 * t, .5));
    trace(Shade, .45, .4, .7, 7, t => surface(s * (span + 18 + 7 * t), 134 + 5 * t - 9 * t * (s > 0 ? 0 : .2), .5));
    if (s > 0) trace(Shade, .8, .5, .6, 11, t => surface(8.5 + 2.5 * t * t, 131 - 27 * t, .5));
    // Close, dark curls between the brim and the ear.
    for (let k = 0; k < 15; k++) {
      const row = k % 5, col = Math.floor(k / 5);
      const y0 = 124 + row * 11 + col * 4, z0 = 25 - col * 19 - row * 1.5, r = 5.6 + (k * 7 % 4) * .6, turn = k % 2 ? 1 : -1;
      pen.stroke(Hair, Array.from({ length: 10 }, (_, i): Point => {
        const a = turn * (i * .72) + k, q = r * (1 - i * .065);
        return [s * (74 + 3 * sin(i * .5) + (row > 2 ? -1 : 0)), y0 + q * sin(a), z0 + q * cos(a)];
      }), 2.5, 2.1, .4, [s, 0, 0], 1, 24);
    }
  }
  // The back of the head, cut short in soft waves over the nape.
  pen.patch(Hair, 48, 24, (u, v) => {
    const a = 1.72 + (2 * pi - 3.44) * u, y = 76 + 112 * v, [x, , z] = skull(a, y);
    const off = (4.6 + 1.6 * sin(9 * a + y * .16) + 1.1 * sin(y * .42 + 3 * a)) * min(1, 6 * v) * min(1, 9 * min(u, 1 - u) + .2);
    return [x + sin(a) * off, y, z + cos(a) * off];
  });
  const holder = new Group();
  pen.mount(holder, projection('slice', .02), 0, false);
  for (const child of holder.children) ((child as Mesh).material as ShaderMaterial).dispose();
  const source = (holder.children[0] as Mesh).geometry;
  const geometry = new BufferGeometry();
  const position = source.getAttribute('position') as BufferAttribute;
  const kind = source.getAttribute('pattern'), sky = source.getAttribute('exposure') as BufferAttribute | undefined;
  const code = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const k = kind.getX(i), x = abs(position.getX(i)), y = position.getY(i), z = position.getZ(i);
    code[i * 2] = k === Hair ? Curl : k === Shade ? Pen : k === Enamel ? Eye : Flesh;
    code[i * 2 + 1] = sky ? limit(sky.getX(i)) : 1;
    if (z < .03) continue;
    // A half smile lifts the corners and rounds the cheeks above them.
    const corner = bell((x - .025) / .011) * bell((y - .069) / .012), cheek = bell((x - .040) / .016) * bell((y - .098) / .016);
    position.setXYZ(i, position.getX(i) * (1 + .05 * corner), y + .0036 * corner + .0012 * cheek, z + .0030 * cheek - .0008 * corner);
  }
  geometry.setAttribute('position', position);
  geometry.setAttribute('rest', position);
  geometry.setAttribute('uv', source.getAttribute('uv'));
  geometry.setAttribute('code', new BufferAttribute(code, 2));
  geometry.setIndex(source.index);
  geometry.computeVertexNormals();
  return new Mesh(geometry, material);
}

/** A panama: pinched crown, navy ribbon, a wide brim that dips at the front and lifts at the sides. */
function panama() {
  const hat = new Pattern();
  const crown = (u: number, v: number): Point => {
    const a = 2 * PI * u, side = min(1, v / .68), top = max(0, (v - .68) / .32);
    const r = (1 - .10 * side ** 2) * cos(top * PI / 2) ** .62;
    const front = max(0, cos(a));
    const pinch = 1 - .15 * front * side * bell((abs(sin(a)) - .5) / .3);
    const x = sin(a) * .0835 * r * pinch, z = -.008 + cos(a) * .101 * r;
    const crease = .024 * bell(x / .020) * top ** .5 * (.7 + .3 * cos(a));
    return [x, .088 * side ** .92 + .020 * sin(top * PI / 2) + .006 * front * side - crease, z];
  };
  hat.patch(Straw, 56, 34, crown, true);
  hat.patch(Satin, 56, 5, (u, v) => {
    const p = crown(u, .02 + .235 * v), a = 2 * PI * u, off = .0032 * sin(PI * v) ** .3;
    return [p[0] + sin(a) * off, p[1], p[2] + cos(a) * off];
  }, true);
  // The ribbon's flat bow sits over his left ear.
  for (const s of [-1, 1]) hat.patch(Satin, 8, 5, (u, v) => [.0885 + .004 * sin(PI * u), .003 + .023 * v + s * .002 * u, -.012 + s * .027 * u]);
  const brim = (a: number, t: number, lower: number): Point => {
    const reach = 1.03 + t * (1.16 + .06 * cos(a));
    const x = sin(a) * .0835 * reach * (1 + .10 * t), z = -.008 + cos(a) * .101 * (1 + (reach - 1) * .90);
    const lift = .030 * t * t * sin(a) ** 2 + .012 * t * t * max(0, cos(a)) + .010 * t * t * max(0, -cos(a)) + .002 * sin(3 * a + 1) * t;
    return [x, .002 + lift - lower * .0034 * (1 - t * .5), z];
  };
  hat.patch(Straw, 72, 12, (u, v) => brim(2 * PI * u, 1 - v, 0), true);
  hat.patch(Satin, 72, 12, (u, v) => brim(2 * PI * u, v, 1), true);
  hat.wire(Straw, Array.from({ length: 73 }, (_, i) => brim(2 * PI * i / 72, 1, .5)), .0026);
  return hat.build();
}

const HOOP: Point[] = [[-.178, .425, .150], [-.196, .450, .055], [-.200, .520, -.060], [-.190, .650, -.135], [-.158, .778, -.172],
  [-.085, .842, -.190], [0, .858, -.195], [.085, .842, -.190], [.158, .778, -.172], [.190, .650, -.135], [.200, .520, -.060],
  [.196, .450, .055], [.178, .425, .150]];

/** Timber, cushion and every construction line of the chair, in one buffer. */
function chair() {
  const g = new Pattern(), wires: Point[][] = [];
  const draw = (...a: Parameters<Pattern['bar']>) => wires.push(...g.bar(...a));
  draw(Walnut, HOOP, t => [.0125 + .0045 * sin(PI * t), .017 + .011 * sin(PI * t) ** 2], [0, .35, 1], false, 72);
  const seat = (a: number, k: number): Point => {
    const c = cos(a), s = sin(a);
    return [Math.sign(s) * abs(s) ** .62 * .180 * k, 0, .002 + Math.sign(c) * abs(c) ** .66 * (c > 0 ? .172 : .166) * k];
  };
  const rail = Array.from({ length: 28 }, (_, i): Point => { const p = seat(i * PI / 14, 1); return [p[0], .408, p[2]]; });
  draw(Walnut, rail, () => [.011, .026], [0, 1, 0], true, 84, .4);
  for (const s of [-1, 1]) {
    draw(Walnut, [[s * .160, .430, .150], [s * .164, .30, .158], [s * .171, .14, .166], [s * .176, .001, .172]],
      t => [.021 - .010 * t, .021 - .010 * t], [0, 0, 1], false, 16, .42);
    draw(Walnut, [[s * .150, .430, -.140], [s * .150, .30, -.150], [s * .156, .14, -.172], [s * .164, .001, -.205]],
      t => [.019 - .009 * t, .021 - .010 * t], [0, 0, 1], false, 18, .42);
  }
  // A tight, hand-stitched cushion with a welt.
  const pad = (a: number, v: number): Point => {
    const k = v < .22 ? .99 + .035 * sin(PI * v / .44) : 1.025 * cos((v - .22) / .78 * PI / 2) ** .7;
    const p = seat(a, k * .97);
    return [p[0], v < .22 ? .432 + .022 * v / .22 : .454 + .038 * sin((v - .22) / .78 * PI / 2) ** 1.1, p[2]];
  };
  g.patch(Cushion, 72, 22, (u, v) => pad(2 * PI * u, v), true);
  g.wire(Cushion, Array.from({ length: 73 }, (_, i) => pad(i * PI / 36, .23)), .0030);
  wires.push(Array.from({ length: 73 }, (_, i) => pad(i * PI / 36, .2)));
  for (const x of [-.09, 0, .09]) wires.push(Array.from({ length: 17 }, (_, i): Point => {
    const z = .160 * (1 - i / 8), q = limit(1 - (z / .172) ** 2) * limit(1 - (x / .19) ** 4);
    return [x, .452 + .038 * q ** .45, z];
  }));
  // Dimension lines run past the object they measure.
  const straight = (a: Point, b: Point, n = 8) => wires.push(Array.from({ length: n + 1 }, (_, i): Point =>
    [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, a[2] + (b[2] - a[2]) * i / n]));
  straight([.02, .905, -.195], [.206, .905, -.195]);
  straight([.200, .93, -.195], [.200, .60, -.195]);
  straight([.194, .899, -.195], [.206, .911, -.195], 2);
  straight([.224, .03, .172], [.224, .47, .172]);
  for (const y of [.03, .408, .47]) straight([.212, y - .006, .172], [.236, y + .006, .172], 2);
  for (let i = 0; i < 9; i++) straight([.06, .50 + i * .044, -.19], [.06, .522 + i * .044, -.19], 2);
  for (const w of wires) g.wire(Line, w, .00165);
  return g.build();
}

interface Pose { at: Vector3; along: Vector3; palm: Vector3; pole: Vector3; curl: number[]; thumb: number }
const pose = (at: Point, along: Point, palm: Point, pole: Point, curl: number[], thumb = .2): Pose =>
  ({ at: new Vector3(...at), along: new Vector3(...along), palm: new Vector3(...palm), pole: new Vector3(...pole), curl, thumb });

export function create(): Candidate {
  const root = new Group(), figure = new Group(), torso = new Group(), head = new Group(), hat = new Group(), seat = new Group();
  root.add(figure, seat);
  const v = (value: number) => ({ value });
  const shared = {
    toRig: { value: new Matrix4() }, fromRig: { value: new Matrix4() }, gaze: { value: new Vector2() },
    emerge: v(1), drawn: v(1), real: v(0), wipe: v(0), fill: v(0), dusk: v(0), clock: v(0), blink: v(0), jaw: v(0),
    mint: v(0), amber: v(0), open: v(1), plan: v(1), solidity: v(1),
  };
  const cloth = ink(shared, false), timber = ink(shared, true), portrait = ink(shared, false);
  portrait.defines = { HEAD: 1, NIB: '2.3' };

  figure.position.x = STAND;
  torso.position.y = HIP;
  figure.add(torso, new Mesh(waist(), cloth));
  torso.add(new Mesh(jacket(), cloth), head);
  head.position.set(0, 1.497 - HIP, .004);
  head.scale.setScalar(.985);
  head.add(likeness(portrait), hat);
  hat.position.set(0, .176, 0);
  hat.add(new Mesh(panama(), cloth));

  const sleeve = [[0, .030, .034, 0], [.05, .058, .062, 0], [.14, .066, .069, 0], [.30, .058, .061, 0], [.52, .053, .056, 0],
    [.72, .048, .050, 0], [.92, .043, .045, 0], [.985, .043, .045, 0], [1, .036, .038, 0]];
  const trouser = [[0, .040, .050, 0], [.05, .070, .083, -.002], [.12, .080, .094, -.004], [.24, .077, .090, -.002], [.40, .064, .075, .002],
    [.52, .057, .066, .002], [.66, .054, .064, -.006], [.80, .048, .057, -.004], [.93, .045, .056, .004], [.99, .046, .060, .010], [1, .041, .054, .010]];
  const arms = [-1, 1].map(() => new Limb(Linen, cloth, sleeve, .288, .270));
  const legs = [-1, 1].map(() => new Limb(Wool, cloth, trouser, .412, .408));
  const hands = [-1, 1].map(s => new Hand(s, cloth));
  const shoes = [-1, 1].map(s => new Mesh(loafer(s), cloth));
  // Three brass buttons follow the forearm, not the hand.
  const buttons = [-1, 1].map(s => {
    const g = new Pattern();
    for (let i = 0; i < 3; i++) g.bead(Brass, s * .0425, .020 + i * .017, 0, .005, .0068, .0068);
    return new Mesh(g.build(), cloth);
  });
  const fasten = (i: number) => {
    buttons[i].position.copy(arms[i].end);
    buttons[i].quaternion.setFromUnitVectors(UP, joint.subVectors(arms[i].bend, arms[i].end).normalize());
  };
  figure.add(...arms.map(a => a.mesh), ...legs.map(l => l.mesh), ...hands.map(h => h.root), ...shoes, ...buttons);

  const card = new Pattern();
  card.patch(Swatch, 6, 8, (x, y) => [(x - .5) * .078, y * .112, .006 * sin(PI * x)]);
  const swatch = new Mesh(card.build(), cloth), warm = glow(TONE.amber, .34, 0);
  swatch.position.set(.008, .105, .022);
  swatch.add(warm);
  warm.position.set(0, .056, .01);
  hands[0].root.add(swatch);

  seat.position.set(.292, 0, .094);
  seat.rotation.y = -.20;
  seat.add(new Mesh(chair(), timber));
  seat.updateMatrix();
  const sheet = blueprint(shared), shade = inkShadow(shared);
  sheet.position.z = SHEET;
  shade.position.y = .002;
  root.add(sheet, shade);

  // Two points of light sit where the cutting plane crosses the hoop and the front rail.
  const crest = light(.0062), nose = light(.0052), press = light(.0078);
  seat.add(crest, nose);
  root.add(press);
  const hoop = new CatmullRomCurve3(HOOP.map(p => new Vector3(...p))).getPoints(180);
  // He draws the back of the chair in the air before he commits it to timber.
  const air = new Pattern(), AIR: Point[] = Array.from({ length: 49 }, (_, i) => {
    const a = PI * (1.12 - 1.24 * i / 48);
    return [-.235 + .098 * cos(a), 1.270 + .135 * max(-.4, sin(a)), .335];
  });
  air.wire(Line, AIR, .0034);
  const stroke = new Mesh(air.build(), new ShaderMaterial({
    uniforms: { ...shared, reach: v(0), show: v(0) }, transparent: true, depthWrite: false,
    vertexShader: `varying vec2 q; void main(){ q=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 q; uniform float reach, show;
      void main(){ float d=reach-q.y; if(d<0.) discard;
        gl_FragColor=vec4(mix(vec3(.93,.36,.05),vec3(1.,.86,.58),exp(-d*9.)), show*(.72+.28*exp(-d*3.)));
        #include <colorspace_fragment>
      }`,
  }));
  figure.add(stroke);
  const spark = light(.0075);
  figure.add(spark);

  const align = () => {
    shared.fromRig.value.copy(root.matrixWorld);
    shared.toRig.value.copy(root.matrixWorld).invert();
  };
  root.traverse((node: Object3D) => {
    if (!(node instanceof Mesh)) return;
    if (node.material === cloth || node.material === portrait || node.material === timber) {
      node.onBeforeRender = align;
      node.frustumCulled = false;
    }
  });

  // The hand finds the crest of the chair, wherever the chair has been placed.
  const grip = hoop[70].clone().applyMatrix4(seat.matrix);
  const g: Point = [grip.x - STAND, grip.y, grip.z];
  const down: Point = [-.62, -.72, -.38];
  const RIGHT: Record<Mood, Pose> = {
    idle: pose([-.285, .985, .175], [-.26, -.22, .92], [-.06, .97, .22], down, [.22, .28, .36, .46], .05),
    listening: pose([-.240, 1.530, .150], [.30, .92, .02], [.72, -.22, -.60], [-.62, -.70, .30], [.12, .20, 1.45, 1.55], .75),
    thinking: pose([-.2, 1.1, .24], [.10, .72, .68], [.25, -.68, .68], [-.75, -.65, 0], [.06, 1.35, 1.5, 1.55], .85),
    speaking: pose([-.165, 1.010, .235], [.30, -.12, .92], [.02, .98, .12], down, [.10, .15, .22, .32], .0),
    'needs-you': pose([-.215, 1.205, .335], [.06, .90, .40], [.05, -.40, .90], [-.6, -.75, -.1], [.42, .50, .62, .74], .55),
    approved: pose([-.150, 1.170, .185], [.84, .50, .06], [.06, .02, -1], [-.70, -.62, .1], [.10, .10, .13, .18], .1),
    unbound: pose([-.250, .900, .060], [-.10, -.98, .16], [.95, -.10, .1], down, [.3, .35, .4, .45], .2),
  };
  const rest = pose([g[0] - .062, g[1] + .066, g[2] - .036], [.72, -.42, .52], [-.18, -.88, -.44], [.45, -.42, -.70], [.52, .62, .70, .78], .5);
  const point = pose([g[0] - .070, g[1] + .160, g[2] + .010], [.40, -.90, .05], [-.45, -.24, -.80], [.70, -.35, -.55], [.05, 1.25, 1.45, 1.5], .8);
  const LEFT: Record<Mood, Pose> = {
    idle: rest, listening: rest, thinking: rest, speaking: rest, 'needs-you': rest, approved: point,
    unbound: pose([.250, .900, .060], [.10, -.98, .16], [-.95, -.10, .1], [.62, -.72, -.38], [.3, .35, .4, .45], .2),
  };

  const slow = { away: new Follow(0, .30), wipe: new Follow(.6, .24), fill: new Follow(.6, .20), walk: new Follow(0, .12), sweep: new Follow(0, .16) };
  const mix = pose([0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0, 0]);
  const joint = new Vector3(), foot = new Vector3(), knee = new Vector3(), tip = new Vector3(), pelvis = new Vector3();
  const moods = Object.keys(RIGHT) as Mood[];
  const blend = (set: Record<Mood, Pose>, w: Frame['weight']) => {
    mix.at.set(0, 0, 0); mix.along.set(0, 0, 0); mix.palm.set(0, 0, 0); mix.pole.set(0, 0, 0);
    mix.curl.fill(0); mix.thumb = 0;
    for (const m of moods) {
      const p = set[m], k = w[m];
      if (k < .0005) continue;
      mix.at.addScaledVector(p.at, k);
      mix.along.addScaledVector(p.along, k);
      mix.palm.addScaledVector(p.palm, k);
      mix.pole.addScaledVector(p.pole, k);
      for (let i = 0; i < 4; i++) mix.curl[i] += p.curl[i] * k;
      mix.thumb += p.thumb * k;
    }
  };
  const ease = (x: number) => { const t = limit(x); return t * t * (3 - 2 * t); };
  let stride = 0;

  return {
    root,
    update(f) {
      const w = f.weight, still = f.reduced, t = still ? 1.4 : f.time, dt = still ? 0 : f.dt;
      const voice = still ? .35 * w.speaking : f.voice;
      root.visible = f.presence > .002;
      if (!root.visible) return;

      const moving = still ? 0 : min(1, Math.hypot(f.travel.x, f.travel.z) * 1.7);
      const walk = slow.walk.to(moving, dt);
      const away = slow.away.to(w.unbound, dt);
      // Unroll, print, then step out. Leaving plays the same three beats in reverse.
      const open = ease(f.presence / .36), print = ease((f.presence - .16) / .30);
      const out = min(ease((f.presence - .38) / .62), 1 - ease(away / .72));
      shared.open.value = open * (1 - .80 * walk);
      shared.plan.value = ease((f.presence - .1) / .3);
      shared.drawn.value = min(print, 1 - ease((away - .62) / .36));
      shared.emerge.value = out;
      shared.dusk.value = f.night;
      shared.clock.value = t;
      shared.jaw.value = voice * w.speaking;
      shared.amber.value = w['needs-you'];
      shared.mint.value = w.approved;
      figure.visible = shared.drawn.value > .01;

      const breath = sin(t * 1.55), sway = sin(t * .61);
      const nod = f.beat * (w.approved + .4 * w.speaking);

      // The drawing line patrols the figure. More of him becomes real as he speaks or agrees.
      shared.real.value = .015 + .030 * sin(t * .43) + .16 * w.speaking + .42 * w.approved + .05 * w['needs-you'] - .14 * w.thinking;

      const built = w.idle * (.60 + .055 * sin(t * .52)) + w.listening * .56 + w.thinking * (.24 + .07 * sin(t * 1.1))
        + w.speaking * (.68 + .04 * voice) + w['needs-you'] * .50 + w.approved * 1.12 - .12 * w.unbound;
      const k = slow.wipe.to(built * (1 - .75 * walk) * ease((f.presence - .45) / .5) - .06 * (1 - f.presence), dt);
      const sweep = slow.sweep.to(w.speaking * (.5 - .5 * cos(t * 1.25)), dt);
      const soft = slow.fill.to(k + w.speaking * (.10 + .36 * sweep) - .30 * w['needs-you'] * .3, dt);
      shared.wipe.value = -.30 + .55 * k;
      shared.fill.value = -.27 + .50 * soft;
      shared.solidity.value = limit(k);
      seat.visible = f.presence > .28;
      seat.scale.setScalar(.9 + .1 * ease((f.presence - .28) / .3));
      seat.position.y = .020 * walk;

      // Find both crossings of the cutting plane.
      const cut = shared.wipe.value;
      let hit = -1;
      for (let i = 1; i < hoop.length; i++) {
        const p = hoop[i];
        if (p.x + .22 * p.z - .10 * p.y >= cut) { hit = i; break; }
      }
      crest.visible = nose.visible = hit > 1 && k > .03 && k < 1;
      if (hit > 0) crest.position.copy(hoop[hit]);
      nose.position.set(Math.max(-.17, min(.17, cut - .038 + .041)), .436, .186);
      const pulse = 1 + .16 * sin(t * 2.6);
      crest.scale.setScalar(.0062 * pulse);
      nose.scale.setScalar(.0052 * (2.1 - pulse));
      crest.signal(w['needs-you'], w.approved);
      nose.signal(w['needs-you'], w.approved);

      // Weight on the forward leg, a small bow from the waist, one hand always on the work.
      stride += walk * dt * 7.2;
      const step = sin(stride) * walk;
      const lean = .175 * w.idle + .060 * w.listening + .050 * w.thinking +   .185 * w.speaking + .090 * w['needs-you'] + .130 * w.approved;
      pelvis.set(.006 * sway - .010 * w.listening - .022 * (1 - w.unbound) * (1 - walk), -.034 + .004 * breath - .012 * (1 - cos(2 * stride)) * walk * .5 - .012 * nod, -.012 + .016 * w.speaking);
      torso.position.set(pelvis.x, HIP + pelvis.y, pelvis.z);
      figure.children[1].position.copy(pelvis);
      torso.rotation.set(lean * (1 - .5 * walk) + .010 * breath + .070 * nod + .05 * walk,
        .10 * w.idle + .07 * w.speaking * (2 * sweep - .4) + .40 * w.listening * f.look.yaw - .08 * w['needs-you'] + .14 * w.approved + .10 * w.thinking + .05 * step,
        -.085 * (1 - w.unbound) * (1 - .7 * walk) + .010 * sway + .035 * w.listening - .03 * w.approved);
      torso.scale.set(1 + .004 * breath, 1, 1 + .010 * breath);
      torso.updateMatrix();

      // He lifts his face out of the bow so the eyes stay under the brim and on you.
      const toYou = .35 * w.idle + .92 * w.listening + .70 * w.speaking + .85 * w['needs-you'] + .7 * w.approved;
      const toWork = w.approved * (.28 + .5 * f.beat) * .8;
      const yaw = toYou * f.look.yaw - torso.rotation.y * .8 + .06 * sway * w.idle - .16 * w.thinking + toWork;
      head.rotation.set(-lean * .92 + toYou * f.look.pitch + .05 * w.thinking + .10 * nod - .03 * voice * w.speaking - .035 * w.listening,
        yaw, .115 * w.idle + .06 * w.speaking - .06 * w.listening + .06 * w['needs-you'] + .02 * breath + .045 * w.thinking, 'YXZ');
      hat.rotation.set(-.20 - .13 * w.listening - .02 * w.speaking, 0, -.085 + .05 * w.listening, 'YXZ');
      head.updateMatrix();
      shared.gaze.value.set(limit(.5 + .16 * sin(t * .37) * w.idle + .3 * f.look.yaw * (1 - w.thinking)) * .16 - .08 - .06 * w.thinking,
        .04 * w.thinking - .03 * w.approved);
      const cycle = (t + .6) % 4.7;
      shared.blink.value = still ? 0 : max(bell((cycle - .12) / .06), .2 * w.approved);

      // Legs. The front knee gives, the back heel stays close to the page.
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1, swing = i ? -step : step;
        const lifted = max(0, i ? -cos(stride) : cos(stride)) * walk;
        const stance = i ? -.125 : .205;
        foot.set(s * .098 + (i ? -.006 : -.026) * (1 - walk), .088 + .055 * lifted, stance * (1 - walk) * (1 - .6 * w.unbound) + swing * .19 - .02);
        joint.set(s * .078, .915, -.004).add(pelvis);
        knee.set(s * .14, .05, 1);
        legs[i].pose(joint, foot, knee);
        const shoe = shoes[i];
        shoe.position.copy(legs[i].end);
        shoe.position.y = max(0, shoe.position.y - .088);
        shoe.rotation.set(.30 * lifted, s * .17, 0);
      }

      // The offering hand.
      blend(RIGHT, w);
      const drift = 1 - w.listening - w.approved;
      mix.at.x += .012 * sway * drift + w.speaking * (.20 * sweep - .10) - w.unbound * .02;
      mix.at.y += .009 * breath * drift + w.speaking * (.018 * voice - .035 * sweep);
      mix.at.z += w.speaking * .022 * sin(PI * sweep);
      mix.along.x += w.speaking * (.62 * sweep - .3);
      mix.at.z += .025 * (step - 1) * walk;
      // Trace out and back along the curve, resting a little at each end.
      const course = ease(.5 - .62 * cos(t * 1.15)), n = course * 48, a = min(47, Math.floor(n)), b = n - a;
      tip.set(AIR[a][0] + (AIR[a + 1][0] - AIR[a][0]) * b, AIR[a][1] + (AIR[a + 1][1] - AIR[a][1]) * b, AIR[a][2]);
      if (w.thinking > .001) {
        joint.copy(RIGHT.thinking.along).normalize().multiplyScalar(-.168).add(tip);
        mix.at.addScaledVector(joint.sub(RIGHT.thinking.at), w.thinking);
      }
      joint.set(-.166, 1.385 - HIP, -.004).applyMatrix4(torso.matrix);
      arms[0].pose(joint, mix.at, mix.pole);
      fasten(0);
      hands[0].pose(arms[0].end, mix.along, mix.palm, mix.curl, mix.thumb);
      stroke.visible = spark.visible = w.thinking > .02 && figure.visible;
      const line = stroke.material as ShaderMaterial;
      line.uniforms.reach.value = course;
      line.uniforms.show.value = w.thinking;
      spark.position.copy(tip);
      spark.scale.setScalar(max(.0001, .0075 * w.thinking));

      // The hand on the chair. It taps once to approve.
      blend(LEFT, w);
      mix.at.y += .010 * w.approved * (1 - 2.2 * f.beat) + .002 * breath * (1 - w.unbound) + .020 * walk;
      mix.curl[0] += .10 * max(0, sin(t * 2.1)) * w.idle;
      joint.set(.166, 1.385 - HIP, -.004).applyMatrix4(torso.matrix);
      arms[1].pose(joint, mix.at, mix.pole);
      fasten(1);
      hands[1].pose(arms[1].end, mix.along, mix.palm, mix.curl, mix.thumb);
      press.visible = w.approved > .02;
      press.position.set(grip.x, grip.y + .024, grip.z + .012);
      press.scale.setScalar(max(.0001, (.0082 + .006 * f.beat) * w.approved));
      press.signal(0, 1);

      const offer = w['needs-you'];
      swatch.visible = offer > .02;
      swatch.scale.setScalar(max(.001, ease(offer)));
      warm.material.opacity = offer * (.36 + .12 * sin(t * 2.2));
    },
  };
}
