import {
  Bone,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  ShaderMaterial,
  Skeleton,
  SkinnedMesh,
  TorusGeometry,
  Uint16BufferAttribute,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

const { PI, sin, cos, sqrt, abs, min, max, exp } = Math;
const turn = PI * 2;
const clamp = (x: number) => min(1, max(0, x));
function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
const sq = (a: number) => a * a;
const bell = (a: number) => exp(-a * a);
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z);
function group(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function fit(parent: Group, m: Material, ...parts: BufferGeometry[]) {
  for (const g of parts) g.deleteAttribute('uv');
  const mesh = new Mesh(parts.length === 1 ? parts[0] : mergeGeometries(parts), m);
  parent.add(mesh);
  return mesh;
}

function surface(n: number, rows: number, point: (u: number, v: number) => Vector3, closed = true) {
  const p: number[] = [],
    index: number[] = [];
  const stride = closed ? n : n + 1;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < stride; i++) {
      const a = p.length / 3,
        b = j * stride + ((i + 1) % stride);
      const v = point(i / n, j / rows);
      p.push(v.x, v.y, v.z);
      if (j && i < n) index.push(a - stride, b - stride, b, a - stride, b, a);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Each station is [height, half width, half depth, fore/aft, lateral offset].
function loft(rows: number[][], n = 64, carve?: (p: Vector3, a: number, v: number) => void) {
  return surface(n, rows.length - 1, (u, v) => {
    const [y, w, d = w, z = 0, x = 0] = rows[Math.round(v * (rows.length - 1))];
    const a = u * turn,
      p = vec(x + w * sin(a), y, z + d * cos(a));
    carve?.(p, a, v);
    return p;
  });
}

function cord(points: Vector3[], radius: number | ((t: number) => number), steps = 36, facets = 8) {
  const path = new CatmullRomCurve3(points);
  const { normals, binormals } = path.computeFrenetFrames(steps, false);
  const centres = path.getSpacedPoints(steps);
  return surface(facets, steps, (u, v) => {
    const i = Math.round(v * steps),
      r = typeof radius === 'number' ? radius : radius(v);
    return centres[i]
      .clone()
      .addScaledVector(normals[i], r * cos(turn * u))
      .addScaledVector(binormals[i], r * sin(turn * u));
  });
}
const ring = (r: number, t: number) => new TorusGeometry(r, t, 8, 80);

// Object-space strata flow uninterrupted across the turned sections. Sporadic
// lens-shaped vugs are shaded darker along the top lip, like undercut stone.
function limestone(base: number) {
  const m = finish(base, 0.64, 0.025, TONE.travertine, 0);
  if (base === TONE.concrete) m.color.lerp(new Color(TONE.walnut), 0.42);
  m.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 quarry;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n quarry = position;');
    shader.fragmentShader =
      /* glsl */ `
      varying vec3 quarry;
      float hashRock(vec2 p) {
        vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float grain(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hashRock(i),hashRock(i+vec2(1,0)),f.x),
          mix(hashRock(i+vec2(0,1)),hashRock(i+1.),f.x),f.y);
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
      #include <color_fragment>
      vec2 s=vec2(quarry.x+.72*quarry.z,quarry.y+.13*quarry.x-.055*quarry.z);
      s.y+=.057*grain(s*6.)+.009*grain(s*29.);
      float bed=grain(s*vec2(6.,78.));
      float grit=grain(s*420.);
      vec2 cell=s*vec2(94.,151.);
      float seed=hashRock(floor(cell));
      vec2 delta=fract(cell)-.5;
      float pit=(1.-smoothstep(.04,.225,length(delta)))*smoothstep(.87,.99,seed);
      float fade=1.-smoothstep(.4,1.2,length(fwidth(cell)));
      diffuseColor.rgb*=.8+.12*bed+.102*grain(s*vec2(26.,350.))+.07*grit
        -fade*pit*(.31+delta.y*2.5);
    `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `
      #include <emissivemap_fragment>
      // By night she is lit by her own halo: high and to one side, so the carving still models.
      totalEmissiveRadiance *= .3 + 1.25 * pow(max(0., dot(normal, normalize(vec3(-.42,.5,.76)))), 1.6);
      totalEmissiveRadiance += diffuseColor.rgb * (.028 + .12 * pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),3.));
    `,
        );
  };
  return m;
}

// A carved mask. The bridge, brow arches, sockets, cheeks and lips are
// displacements of the same ovoid. All inlay is sampled on that surface.
function portrait(head: Group, stone: Material, hair: Material, gold: Material, incised: Material) {
  const width = (y: number) => 0.202 * sqrt(max(0, 1 - sq(y / 0.25))) * (1 + (0.15 * y) / 0.25);
  const depth = (y: number) => 0.201 * sqrt(max(0, 1 - sq(y / 0.25)));
  const offset = (y: number) => -0.009 + 0.083 * smooth(0.045, -0.255, y);
  function relief(x: number, y: number) {
    const a = abs(x),
      e = a - 0.084;
    const bridge =
      0.055 *
      smooth(-0.103, -0.071, y) *
      smooth(0.125, -0.098, y) *
      sq(max(0, 1 - a / (0.048 + 0.04 * smooth(-0.048, 0.072, y))));
    const brow = 0.015 * bell((y - 0.02 + 0.014 * sq(e / 0.067)) / 0.024) * bell(e / 0.079);
    const cheek = 0.012 * bell((y + 0.081) / 0.054) * bell((a - 0.106) / 0.059);
    const socket = 0.016 * bell((y + 0.022 - e * 0.11) / 0.04) * bell(e / 0.056);
    const lips =
      0.005 * (bell((y + 0.13 - 0.004 * sq(a / 0.04)) / 0.009) + bell((y + 0.146) / 0.009)) * bell(x / 0.037);
    return bridge + brow + cheek - socket + lips;
  }
  const zAt = (x: number, y: number) => offset(y) + depth(y) * sqrt(max(0, 1 - sq(x / width(y)))) + relief(x, y);
  const face = surface(168, 100, (u, v) => {
    const y = -0.25 * cos(PI * v);
    const a = turn * u - 0.54 * sin(turn * u);
    const x = width(y) * sin(a);
    return vec(x, y, offset(y) + depth(y) * cos(a) + max(0, Math.sign(cos(a))) * relief(x, y));
  });
  fit(head, stone, face);
  const cuts: BufferGeometry[] = [];
  const eyes: Mesh[] = [];
  const shine = finish(TONE.lightHot, 0.25, 0.08, TONE.light);
  const sparks: ReturnType<typeof glow>[] = [];
  for (const s of [-1, 1]) {
    const lid = (open: number, inner: boolean) =>
      surface(
        40,
        8,
        (u, v) => {
          const t = (u * 2 - 1) * (inner ? 0.87 : 1);
          const x = s * 0.085 + t * 0.054;
          const w = 1 - t * t;
          const y =
            -0.019 -
            0.001 * t * s -
            0.013 * w +
            open * 0.013 * w +
            (v * 2 - 1) * (inner ? 0.001 + 0.016 * open : 0.0048 + 0.0195 * open) * sin(PI * u) ** 0.77;
          return vec(x, y, zAt(x, y) + (inner ? 0.0023 : 0.0011) + 0.003 * sin(PI * v) * w);
        },
        false,
      );
    for (const inside of [false, true]) {
      const g = lid(0, inside);
      const raised = lid(1, inside);
      g.morphAttributes.position = [raised.getAttribute('position')];
      g.morphAttributes.normal = [raised.getAttribute('normal')];
      eyes.push(fit(head, inside ? shine : incised, g));
    }
    const spark = glow(TONE.light, 0.137);
    spark.position.set(s * 0.085, -0.023, zAt(0.085, -0.023) + 0.009);
    head.add(spark);
    sparks.push(spark);
    cuts.push(
      surface(
        32,
        2,
        (u, v) => {
          const t = (2 * u - 1) * s,
            x = s * (0.09 + 0.061 * t);
          const y = 0.024 + 0.012 * (1 - t * t) - 0.009 * t + (v - 0.5) * 0.0064 * sin(u * PI) ** 0.6;
          return vec(x, y, zAt(x, y) + 0.00135);
        },
        false,
      ),
    );
  }
  cuts.push(
    surface(
      44,
      4,
      (u, v) => {
        const t = u * 2 - 1,
          x = t * 0.043,
          y = -0.137 + 0.011 * t * t + 0.006 * (v - 0.5) * (1 - t * t);
        return vec(x, y, zAt(x, y) + 0.00085);
      },
      false,
    ),
  );
  fit(head, incised, ...cuts);

  // Centre part swept back over both temples. The lower wave curls under
  // the cap, so its edge has substance even when seen from below.
  function wave(a: number, v: number) {
    const phi = -0.43 + 0.76 * cos(a) + 0.21 * abs(sin(a * 2)) - 0.054 * cos(a * 4);
    const h = phi + (PI / 2 - phi) * v;
    const spiral = 5 * a + 3.8 * v * Math.sign(sin(a)) * sin(a) ** 2;
    const r = 1 + 0.029 * cos(spiral * 2) + 0.011 * cos(spiral * 4);
    return vec(0.229 * r * sin(a) * cos(h), 0.285 * sin(h), -0.024 + 0.242 * r * cos(a) * cos(h));
  }
  fit(
    head,
    hair,
    surface(160, 36, (u, v) => {
      const w = wave(turn * u, max(0, (v * 36 - 2) / 34));
      if (v < 0.055) {
        w.multiplyScalar(v === 0 ? 0.75 : 0.956);
        w.y -= 0.014;
      }
      return w;
    }),
  );
  const curl: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const path = [];
      for (let i = 0; i <= 28; i++) {
        const t = i / 28,
          a = s * PI * t;
        const p = wave(a, 0.034 + k * 0.112 + 0.083 * sin(t * turn) + 0.33 * smooth(0.77, 1, t));
        p.y += 0.018 * k * sin(PI * t);
        path.push(p);
      }
      curl.push(cord(path, (t) => (0.012 + 0.018 * sin(t * PI) ** 0.6) * (1 - 0.1 * k), 48, 12));
    }
  }
  fit(head, hair, ...curl);
  const pins: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const path = [];
    for (let j = 0; j <= 36; j++)
      path.push(
        wave(s * (0.005 + j * 0.0871), 0.32 + 0.084 * sin(j * 0.18) + 0.27 * smooth(27, 36, j)).multiplyScalar(
          1.05,
        ),
      );
    pins.push(cord(path, 0.0035, 56));
    pins.push(
      ring(0.025, 0.005)
        .rotateY(s * 0.78)
        .translate(s * 0.204, -0.092, 0.052),
    );
  }
  fit(head, gold, ...pins);
  return (open: number, night: number) => {
    for (let i = 0; i < eyes.length; i++) {
      eyes[i].morphTargetInfluences![0] = open;
      if (i % 2) eyes[i].visible = open > 0.045;
    }
    shine.emissiveIntensity = open * (1.8 + night);
    for (let i = 0; i < sparks.length; i++) sparks[i].material.opacity = open * (0.25 + 0.59 * night);
  };
}

// Back of hand at -Z. A shallow cup in the palm continues into four
// individually tapered fingers. Their tips make one descending arc.
function palm() {
  const parts = [
    loft(
      [
        [-0.023, 0],
        [-0.014, 0.032, 0.023],
        [0.015, 0.043, 0.023],
        [0.051, 0.057, 0.024],
        [0.079, 0.055, 0.021],
        [0.087, 0.05, 0.017],
        [0.094, 0],
      ],
      32,
      (p) => (p.z += 3.6 * sq(p.x)),
    ),
  ];
  for (let k = 0; k < 4; k++) {
    const x = (k - 1.5) * 0.023,
      l = [0.07, 0.092, 0.101, 0.091][k];
    parts.push(
      surface(12, 14, (u, t) => {
        const r = (0.0125 + k * 0.00052) * (1 - 0.34 * t) * sqrt(max(0, 1 - sq(max(0, (t - 0.9) * 10))));
        return vec(
          x * (1 + 0.38 * t) + r * sin(turn * u),
          0.067 + l * t,
          0.004 + 3.6 * x * x + 0.022 * t * t + 0.017 * t * (1 - k / 3) + r * cos(turn * u),
        );
      }),
    );
  }
  parts.push(
    cord(
      [vec(0.018, 0.014, 0.002), vec(0.043, 0.038, 0.015), vec(0.067, 0.065, 0.03), vec(0.075, 0.094, 0.05)],
      (t) => 0.022 * (1 - 0.46 * t) * sqrt(1 - sq(max(0, 8 * t - 7))),
      20,
      12,
    ),
  );
  return mergeGeometries(parts);
}

// Light with a body. A smoked amber veil holds the shape against pale stone, contour lines
// describe it, and the turning edge carries the brightness. `reach` pours a limb out of the
// break in the stone: only the part below it exists, and its leading edge runs hot.
function projection(skinned = false) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    defines: skinned ? { LIMB: '' } : {},
    uniforms: {
      tint: { value: new Color(TONE.light) },
      sun: { value: new Color(TONE.lightHot) },
      smoke: { value: new Color(TONE.bronze) },
      leaf: { value: 0 },
      density: { value: 1 },
      night: { value: 0 },
      time: { value: 0 },
      reach: { value: 2 },
      pulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 N,V;
      varying float h;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 p=modelViewMatrix*vec4(transformed,1.);
        V=-p.xyz;
        N=normalMatrix*objectNormal;
        h=position.y;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float time,density,night,reach,pulse,leaf;
      uniform vec3 tint,sun,smoke;
      varying vec3 N,V;
      varying float h;
      void main() {
        vec3 n=normalize(N);
        float facing=clamp(abs(dot(n,normalize(V))),0.,1.);
        float edge=pow(1.-facing,1.9);
        float body=density;
        #ifdef LIMB
          float q=h*33.;
          float w=fwidth(q);
          float slice=(1.-smoothstep(.03,.03+1.4*w,abs(fract(q-.5)-.5)))*(1.-smoothstep(.35,.8,w))
            *smoothstep(.1,.2,h)*(1.-smoothstep(.42,.46,h));
          float flow=pow(.5+.5*sin(h*19.-time*5.),6.);
          float front=exp(-pow((h-reach+.035)*16.,2.));
          float veil=mix(.42,.84,smoothstep(.02,.4,h));
          float light=.24+.17*n.y+1.3*edge+.3*slice+.22*flow+1.2*front+pulse*.5;
          // Kept below white: this is champagne light, even where it is thickest.
          light=min(light,.92);
          body*=1.-smoothstep(reach-.09,reach+.02,h);
          body*=smoothstep(.045,.17,h);
        #else
          float band=.5+.5*sin(138.*h-4.*time);
          float veil=.95;
          float light=.34+.2*n.y+1.15*edge+.12*pow(band,8.)+pulse*.4;
        #endif
        vec3 glowing=mix(tint,sun,clamp(light*.62,0.,1.))*light;
        vec3 c=mix(mix(smoke*.62,tint*.3,night),tint*.34,leaf)*veil*(.35+.65*facing)+glowing*(.6+.35*night+.2*leaf);
        float cover=clamp(max(veil,light*.8),0.,1.);
        gl_FragColor=vec4(c,cover);
        #include <colorspace_fragment>
        gl_FragColor*=body;
      }`,
  });
}

/** Two bones that never change length. Writes the elbow, and pulls an impossible target into range. */
const along = vec(0, 0, 0),
  out = vec(0, 0, 0);
function bend(shoulder: Vector3, wrist: Vector3, a: number, b: number, pole: Vector3, elbow: Vector3) {
  along.subVectors(wrist, shoulder);
  const d = min((a + b) * 0.995, max(abs(a - b) + 0.02, along.length()));
  along.normalize();
  wrist.copy(shoulder).addScaledVector(along, d);
  const k = (a * a - b * b + d * d) / (2 * d);
  out.copy(pole).addScaledVector(along, -pole.dot(along)).normalize();
  elbow
    .copy(shoulder)
    .addScaledVector(along, k)
    .addScaledVector(out, sqrt(max(0, a * a - k * k)));
}
/** Stand an object at a point with +Y along `up` and +Z as near `front` as it can be. */
const ax = vec(0, 0, 0),
  ay = vec(0, 0, 0),
  az = vec(0, 0, 0),
  frame = new Matrix4();
function stand(o: Object3D, at: Vector3, up: Vector3, front: Vector3) {
  ay.copy(up).normalize();
  az.copy(front).addScaledVector(ay, -front.dot(ay)).normalize();
  ax.crossVectors(ay, az);
  o.position.copy(at);
  o.quaternion.setFromRotationMatrix(frame.makeBasis(ax, ay, az));
}
function mirror(g: BufferGeometry) {
  g.scale(-1, 1, 1);
  const ix = g.index!;
  for (let i = 0; i < ix.count; i += 3) {
    const a = ix.getX(i);
    ix.setX(i, ix.getX(i + 1));
    ix.setX(i + 1, a);
  }
  return g;
}

// The thumb is the last sweep in a hand and stays with the palm when the fingers fold.
const THUMB = 21 * 12;
const UPPER = 0.25,
  FORE = 0.235,
  HAND = 0.95;
/** One limb from inside the broken shoulder to the fingertips, at rest along +Y. */
function limb(side: number) {
  const L = UPPER + FORE;
  const profile = [
    [0, 0.05],
    [0.05, 0.06],
    [0.11, 0.064],
    [0.17, 0.06],
    [0.23, 0.054],
    [0.27, 0.053],
    [0.31, 0.054],
    [0.36, 0.049],
    [0.42, 0.039],
    [0.46, 0.0325],
    [L + 0.02, 0.0325],
  ];
  const sleeve = surface(30, 60, (u, v) => {
    const y = v * profile[profile.length - 1][0];
    let i = 1;
    while (i < profile.length - 1 && profile[i][0] < y) i++;
    const [y0, r0] = profile[i - 1],
      [y1, r1] = profile[i];
    const r = r0 + (r1 - r0) * smooth(y0, y1, y);
    return vec(r * sin(turn * u), y, r * (0.96 - 0.16 * smooth(0.4, L, y)) * cos(turn * u));
  });
  const g = mergeGeometries([sleeve, palm().scale(HAND, HAND, HAND).translate(0, L + 0.012, 0)]);
  if (side > 0) mirror(g);
  const p = g.getAttribute('position'),
    ids: number[] = [],
    amounts: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i),
      knuckle = L + 0.012 + 0.074 * HAND;
    const thumb = i >= p.count - THUMB;
    // upper, elbow, fore, hand, digits: neighbours share a short band.
    const stops = [UPPER - 0.028, UPPER + 0.028, L - 0.002, knuckle + 0.006];
    const widths = [0.026, 0.026, 0.024, 0.012];
    let a = 0,
      w = 0;
    for (let k = 0; k < 4; k++) {
      if (k === 3 && thumb) break;
      const e = smooth(stops[k] - widths[k], stops[k] + widths[k], y);
      if (e > 0) {
        a = k;
        w = e;
      }
    }
    ids.push(a, a + 1, 0, 0);
    amounts.push(1 - w, w, 0, 0);
  }
  g.setAttribute('skinIndex', new Uint16BufferAttribute(ids, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(amounts, 4));
  return g;
}

/** Where a hand goes. x is measured outward from the midline, so one pose serves either side. */
interface Pose {
  wrist: number[];
  fingers: number[];
  palm: number[];
  pole: number[];
  curl: number;
}
const REST: Pose = { wrist: [0.38, -0.66, 0.06], fingers: [0, -1, 0.1], palm: [-1, 0, 0.1], pole: [0.4, 0, -1], curl: 0.3 };
/** Per mood: her right hand, then her left. Nothing listed means it stays in the stone. */
const ACTS: Partial<Record<Mood, [Pose | null, Pose | null]>> = {
  listening: [
    null,
    { wrist: [0.375, -0.02, 0.1], fingers: [-0.22, 1, -0.08], palm: [-0.75, 0, 0.7], pole: [1, -0.7, -0.1], curl: 0.35 },
  ],
  thinking: [
    { wrist: [0.062, -0.1, 0.235], fingers: [-0.3, 0.95, -0.25], palm: [-0.45, 0.1, -0.9], pole: [1, -0.8, 0.3], curl: 0.75 },
    { wrist: [-0.03, -0.41, 0.24], fingers: [-1, 0.1, 0.05], palm: [0, 1, -0.25], pole: [1, -0.7, 0.1], curl: 0.3 },
  ],
  speaking: [
    null,
    { wrist: [0.44, -0.1, 0.13], fingers: [0.62, 0.76, 0.2], palm: [-0.3, 0.3, 0.9], pole: [0.5, -1, -0.6], curl: 0.12 },
  ],
  'needs-you': [
    { wrist: [0.16, -0.3, 0.215], fingers: [-0.85, 0.42, -0.06], palm: [0, 0, -1], pole: [1, -0.6, 0.1], curl: 0.1 },
    { wrist: [0.365, -0.07, 0.19], fingers: [0.72, 0.1, 0.6], palm: [-0.1, 1, 0.12], pole: [0.6, -1, -0.2], curl: 0.22 },
  ],
  approved: [
    { wrist: [0.4, -0.04, 0.12], fingers: [0.28, 1, 0.08], palm: [-0.1, 0, 1], pole: [1, -1, 0], curl: 0.05 },
    { wrist: [0.4, -0.04, 0.12], fingers: [0.28, 1, 0.08], palm: [-0.1, 0, 1], pole: [1, -1, 0], curl: 0.05 },
  ],
};
const MOVES = Object.keys(ACTS) as Mood[];

/** Muse. The stone turns on the neck break. Her lost pieces live in
 * the projection, where the two arms can take independent poses. */
export function muse(): Candidate {
  const root = new Group(),
    float = group(root),
    bust = group(float),
    pivot = group(bust, 0, 0.062, 0);
  const head = group(pivot, 0, 0.155, 0.017);
  const clay = limestone(TONE.travertine),
    mane = limestone(TONE.concrete);
  clay.color.multiplyScalar(0.84);
  const foil = finish(TONE.gilt, 0.29, 0.69, TONE.light, 0),
    cut = finish(TONE.walnut, 0.7);
  const ink = finish(TONE.brass, 0.34, 0.61, TONE.light, 0);
  const seam = finish(TONE.gilt, 0.28, 0.74);
  const eyes = portrait(head, clay, mane, foil, cut);

  // Ribbed knot drawn to a small brass pin at the nape.
  const knot = loft(
    [
      [-0.125, 0],
      [-0.116, 0.072],
      [-0.09, 0.113],
      [-0.045, 0.141],
      [0, 0.15],
      [0.045, 0.143],
      [0.089, 0.117],
      [0.119, 0.068],
      [0.127, 0],
    ],
    96,
    (p, a, v) => {
      p.multiplyScalar(1 + 0.04 * cos(10 * a + 4 * v));
    },
  )
    .scale(1, 0.88, 1)
    .rotateX(-1.01)
    .translate(0, 0.061, -0.237);
  fit(head, mane, knot);
  fit(
    head,
    foil,
    ring(0.094, 0.008).rotateX(0.56).translate(0, 0.11, -0.315),
    ring(0.047, 0.004).rotateX(0.56).translate(0, 0.117, -0.334),
  );

  const rows = [
    [-0.289, 0.0, 0.0],
    [-0.34, 0.275, 0.164],
    [-0.332, 0.291, 0.175],
    [-0.26, 0.313, 0.18],
    [-0.204, 0.309, 0.163],
    [-0.172, 0.293, 0.151],
    [-0.15, 0.269, 0.138],
    [-0.122, 0.211, 0.122],
    [-0.089, 0.145, 0.108],
    [-0.065, 0.119, 0.101],
    [-0.036, 0.108, 0.098],
    [0.02, 0.104, 0.096],
    [0.092, 0.111, 0.103],
    [0.128, 0.124, 0.109],
    [0.134, 0, 0],
  ];
  const scar = (a: number) => 0.028 * sin(3 * a) + 0.017 * cos(a * 7) + 0.009 * sin(a * 14) + 0.006 * cos(a * 23);
  function fault(p: Vector3, a: number) {
    if (p.x || p.z) p.y += (scar(a) + 0.024 * sin(a)) * smooth(-0.16, -0.33, p.y);
  }
  const chest = loft(rows, 160, fault);
  const veins: BufferGeometry[] = [];
  function trace(g: BufferGeometry, n: number, row: number, r: number) {
    const pts = [];
    for (let i = 0; i <= n; i++)
      pts.push(new Vector3().fromBufferAttribute(g.getAttribute('position'), row * n + (i % n)));
    return cord(pts, r, n);
  }
  veins.push(trace(chest, 160, 2, 0.0075), trace(chest, 160, 11, 0.0045));
  const stone = [chest];
  for (const s of [-1, 1]) {
    const shoulder = loft(
      [
        [-0.11, 0],
        [-0.132, 0.087, 0.115],
        [-0.126, 0.096, 0.126],
        [-0.096, 0.1, 0.131],
        [-0.069, 0.101, 0.131],
        [-0.031, 0.098, 0.127],
        [0, 0.095, 0.12],
        [0.034, 0.09, 0.108],
        [0.063, 0.079, 0.09],
        [0.085, 0.06, 0.067],
        [0.099, 0.035, 0.043],
        [0.105, 0],
      ],
      88,
      (p, a) => {
        if (p.x || p.z) p.y += smooth(-0.054, -0.131, p.y) * (scar(a) * 0.38 + 0.044 * smooth(0, -0.076, s * p.x));
      },
    )
      .rotateZ(s * 0.31)
      .translate(s * 0.268, -0.239, -0.012);
    veins.push(trace(shoulder, 88, 2, 0.006));
    stone.push(shoulder);
  }
  // Pick points directly from the loft so that a fork tracks even its steepest ledges.
  function fracture(points: number[][], r: number) {
    const line: Vector3[] = [];
    for (let i = 1; i < points.length; i++) {
      const [a, b] = points[i - 1],
        [c, d] = points[i];
      for (let j = 0; j <= 8; j++) {
        const f = j / 8,
          h = b + (d - b) * f,
          k = Math.floor(h),
          m = h - k;
        const phi = a + (c - a) * f + 0.005 * sin(j * 4 + i);
        const p = vec(0, 0, 0);
        for (let q = 0; q <= 1; q++) {
          const [y, w, z] = rows[k + q];
          const v = vec(w * sin(phi), y, z * cos(phi));
          fault(v, phi);
          p.addScaledVector(v, q ? m : 1 - m);
        }
        line.push(p);
      }
    }
    veins.push(cord(line, (t) => r * (0.83 + 0.16 * cos(t * 27) + 0.13 * sin(t * 65)), line.length));
  }
  fracture(
    [
      [-0.63, 2],
      [-0.56, 3],
      [-0.59, 3.35],
      [-0.41, 4],
      [-0.32, 5],
      [-0.37, 6],
      [-0.24, 7],
      [0.04, 8],
      [0.1, 9],
      [0.25, 10],
      [0.11, 11],
    ],
    0.0065,
  );
  fracture(
    [
      [-0.41, 4],
      [-0.71, 4.6],
      [-0.85, 5.2],
      [-1.08, 5.65],
    ],
    0.0028,
  );
  fracture(
    [
      [0.79, 2],
      [0.68, 3],
      [0.58, 3.3],
      [0.49, 4],
      [0.54, 5],
      [0.67, 6],
      [0.94, 7],
    ],
    0.0052,
  );
  fracture(
    [
      [2.52, 2],
      [2.65, 3],
      [2.53, 4],
      [2.68, 5],
      [2.64, 6],
      [2.94, 7],
      [3.05, 8],
      [3.32, 9],
      [3.23, 10],
      [3.47, 11],
    ],
    0.005,
  );
  fit(bust, clay, ...stone);
  // Gilt edges remain visible around the luminous solder.
  const rims: BufferGeometry[] = [];
  for (const line of veins) {
    const border = line.clone();
    const points = border.getAttribute('position'),
      normals = border.getAttribute('normal');
    for (let i = 0; i < points.count; i++) {
      const p = new Vector3().fromBufferAttribute(points, i);
      const n = new Vector3().fromBufferAttribute(normals, i);
      const inward = vec(-p.x, 0, -1.48 * p.z).normalize();
      p.addScaledVector(n, 0.002);
      p.addScaledVector(inward, 0.00335);
      points.setXYZ(i, p.x, p.y, p.z);
    }
    rims.push(border);
  }
  fit(bust, seam, ...rims);
  fit(bust, ink, ...veins);
  const fork = cord(
    [
      vec(0.133, 0.137, z(0.133, 0.137)),
      vec(0.125, 0.09, z(0.125, 0.09)),
      vec(0.144, 0.067, z(0.144, 0.067)),
      vec(0.142, 0.041, z(0.142, 0.041)),
      vec(0.17, 0.005, z(0.17, 0.005)),
    ],
    0.0027,
  );
  function z(x: number, y: number) {
    return -0.009 + 0.201 * sqrt(1 - sq(y / 0.25) - sq(x / (0.202 * (1 + (0.15 * y) / 0.25))));
  }
  fit(head, ink, fork);

  const dial = group(float, 0, 0.17, -0.185);
  const orbit = projection();
  const rings = [0.389, 0.411].map((r, i) => {
    const path = group(dial);
    const train = group(path);
    const parts: BufferGeometry[] = [ring(r, i ? 0.0045 : 0.0088)];
    for (let j = 0; j < (i ? 3 : 1); j++) {
      const a = (j * turn) / 3;
      const star = loft(
        [
          [-0.032, 0],
          [-0.006, 0.008],
          [0, 0.021],
          [0.006, 0.008],
          [0.032, 0],
        ],
        8,
      );
      parts.push(star.translate(0, r, 0).rotateZ(a));
    }
    fit(train, orbit, ...parts);
    const fire = glow(TONE.light, 0.17);
    fire.position.y = r;
    train.add(fire);
    return { path, train, fire };
  });

  // A garland with a central fold on every lanceolate leaf. Each bough
  // hinges independently, opening like a listening trumpet.
  const laurel = projection();
  const boughs = [-1, 1].map((s) => {
    const branch = group(head, s * 0.191, -0.074, 0.033);
    const twig = (t: number) => vec(0.079 * sin(t * 2.46), 0.34 * t, -0.122 * t);
    const leaves = [
      cord(
        Array.from({ length: 16 }, (_, i) => twig(i / 15)),
        0.004,
      ),
    ];
    for (let i = 0; i < 11; i++) {
      const p = twig(i * 0.083),
        sign = i % 2 ? 1 : -1;
      const l = 0.81 + 0.19 * sin(i * 0.31);
      leaves.push(
        surface(10, 14, (u, t) => {
          const w = sin(t * PI) ** 0.83;
          const x = cos(turn * u) * 0.024 * w;
          return vec(
            p.x + (0.057 * sign - 0.003 * i) * t * l + x,
            p.y + 0.094 * t * l - 0.46 * sign * x,
            p.z + 0.035 * sin(t * PI) + 0.008 * sin(turn * u) * w + 0.024 * sign * t,
          );
        }),
      );
    }
    fit(branch, laurel, ...leaves);
    return branch;
  });

  // Arms. Light needs something solid to hang on, so each wears a real brass armlet and bracelet.
  const jewel = finish(TONE.gilt, 0.27, 0.74, TONE.light, 0);
  const hands = [-1, 1].map((s) => {
    const material = projection(true);
    const bones = Array.from({ length: 5 }, () => new Bone());
    const L = UPPER + FORE;
    [0, UPPER, UPPER, L, L + 0.012 + 0.074 * HAND].forEach((y, i) => {
      bones[i].position.y = y;
      float.add(bones[i]);
    });
    root.updateMatrixWorld(true);
    const mesh = new SkinnedMesh(limb(s), material);
    mesh.frustumCulled = false;
    float.add(mesh);
    mesh.bind(new Skeleton(bones));
    const band = (r: number, tall: number) =>
      loft(
        [
          [-tall, r - 0.003],
          [-tall, r + 0.003],
          [-tall * 0.66, r + 0.006],
          [-tall * 0.4, r + 0.003],
          [tall * 0.4, r + 0.003],
          [tall * 0.66, r + 0.006],
          [tall, r + 0.003],
          [tall, r - 0.003],
          [0, r - 0.0045],
          [-tall, r - 0.003],
        ],
        40,
      );
    const armlet = fit(bones[0] as unknown as Group, jewel, band(0.069, 0.016).translate(0, 0.158, 0));
    const bracelet = fit(
      bones[2] as unknown as Group,
      jewel,
      band(0.037, 0.02).translate(0, FORE - 0.052, 0),
      band(0.043, 0.006).translate(0, FORE - 0.085, 0),
    );
    const fire = glow(TONE.light, 0.3);
    fire.position.y = 0.05;
    bones[3].add(fire);
    return {
      s,
      mesh,
      bones,
      material,
      armlet,
      bracelet,
      fire,
      shoulder: vec(s * 0.283, -0.215, -0.012),
      elbow: vec(0, 0, 0),
      wrist: vec(0, 0, 0),
      goal: vec(0, 0, 0),
      up: vec(0, 0, 0),
      front: vec(0, 0, 0),
      pole: vec(0, 0, 0),
      x: new Spring(0, 130, 13),
      y: new Spring(0, 130, 13),
      z: new Spring(0, 130, 13),
      pour: new Follow(0, 0.1),
    };
  });
  // The decision: a small lit doorway in a dark medal, so it holds its shape in sun.
  const seal = group(float, 0.45, 0.06, 0.235);
  const enamel = finish(TONE.ink, 0.3, 0.3),
    door = finish(TONE.amber, 0.4, 0, TONE.amber, 1.6);
  fit(seal, enamel, loft([[-0.008, 0], [-0.008, 0.07], [0, 0.074], [0.008, 0.07], [0.009, 0]], 56).rotateX(PI / 2));
  fit(seal, jewel, ring(0.075, 0.0075), ring(0.058, 0.0022).translate(0, 0, 0.009));
  const arch = surface(
    28,
    1,
    (u, v) => {
      const k = u * 28;
      const x = k < 7 ? -0.026 : k > 21 ? 0.026 : -0.026 * cos((PI * (k - 7)) / 14);
      const y = k < 7 ? -0.034 + 0.036 * (k / 7) : k > 21 ? 0.002 - 0.036 * ((k - 21) / 7) : 0.002 + 0.03 * sin((PI * (k - 7)) / 14);
      return vec(x * v, v ? y : -0.034, 0.0125);
    },
    false,
  );
  door.side = 2;
  fit(seal, door, arch);
  const sun = glow(TONE.amber, 0.36);
  sun.position.z = 0.03;
  seal.add(sun);
  const aura = glow(TONE.light, 0.96);
  dial.add(aura);

  const ex = vec(0, 0, 0),
    fx = vec(0, 0, 0),
    hint = vec(0, 0, 0),
    ACROSS = vec(1, 0, 0);
  const gold = new Color(TONE.light),
    mint = new Color(TONE.mint),
    amber = new Color(TONE.amber);
  const yaw = new Follow(),
    pitch = new Follow(),
    speech = new Follow(0, 0.07),
    offer = new Spring(0, 170, 13),
    joy = new Spring(0, 120, 9);
  let since = 9,
    last: Mood = 'idle';
  return {
    root,
    update(f) {
      const { weight: w, night, presence: p, reduced } = f;
      const { listening: hear, thinking: think, speaking: say, 'needs-you': ask, approved: yes, unbound: off } = w;
      const dt = reduced ? 0 : f.dt,
        t = reduced ? 1 : f.time,
        b = reduced ? 0 : f.beat;
      if (f.mood !== last) {
        last = f.mood;
        since = 0;
      }
      since = dt <= 0 ? 9 : since + dt;
      // A short breath the other way before the two gestures that matter.
      const wind = (f.mood === 'needs-you' || f.mood === 'approved') && since < 0.17 ? sin((PI * since) / 0.17) : 0;
      // She glances at what she is holding, then back to you.
      const glance = ask * bell((since - 0.42) / 0.2);
      const given = offer.to(f.mood === 'needs-you' ? 1 : 0, dt),
        glad = joy.to(f.mood === 'approved' ? 1 : 0, dt);
      const live = 1 - off,
        v = speech.to(say * (reduced ? 0.55 : f.voice), dt);
      const breath = live * sin(t * 1.62);
      const formed = smooth(0.08, 0.82, p),
        awake = live * smooth(0.52, 0.98, p);
      const x = yaw.to(f.look.yaw * live, dt),
        y = pitch.to(f.look.pitch * live, dt);
      const sway = reduced ? 0 : live * Math.tanh(f.travel.x),
        lean = reduced ? 0 : live * Math.tanh(f.travel.z);
      root.visible = p > 0.001;
      float.position.y =
        1.196 +
        0.011 * breath -
        0.105 * off -
        0.095 * (1 - p) -
        0.02 * wind +
        0.026 * (glad - yes) +
        0.018 * glad +
        (reduced ? 0 : 0.006 * live * Math.tanh(f.travel.y));
      float.rotation.set(0.052 * lean, 0.33 * x, -0.062 * sway, 'YXZ');
      bust.scale.setScalar(formed);
      bust.rotation.y = -0.88 * (1 - formed);
      pivot.rotation.set(
        0.47 * y + 0.32 * off + 0.14 * hear - 0.15 * think + 0.06 * ask + 0.12 * glance - 0.1 * yes + 0.16 * (glad - yes) + 0.09 * wind + 0.03 * b,
        0.57 * x - 0.24 * hear + 0.26 * think - 0.1 * say + 0.05 * ask + 0.4 * glance + 0.038 * breath,
        -0.21 * hear + 0.15 * think + 0.085 * ask + 0.025 * sin(t * 2) * live,
        'YXZ',
      );
      const attention = clamp(1.25 - abs(x) * 0.81 - abs(y) * 0.72);
      const blink = reduced ? 0 : bell((((t + 0.5) % 5.4) - 2.65) / 0.09);
      eyes(awake * attention * (1 - 0.99 * think - 0.99 * yes - 0.23 * w.idle) * (1 - blink), night);
      clay.emissiveIntensity = awake * night * 0.36;
      mane.emissiveIntensity = awake * night * 0.13;
      ink.emissive.copy(gold).lerp(mint, yes);
      seam.emissive.copy(gold);
      seam.emissiveIntensity = 0.14 * awake * night;
      ink.emissiveIntensity = awake * (0.068 + 1.1 * night + 1.18 * yes + 0.16 * v + 0.12 * b);
      foil.emissiveIntensity = 0.3 * awake * night;
      const tint = orbit.uniforms.tint.value as Color;
      tint.copy(gold).lerp(amber, ask).lerp(mint, 0.9 * yes);
      for (let i = 0; i < 2; i++) {
        const { path, train, fire } = rings[i],
          s = i ? 1 : -1;
        path.rotation.set(
          s * (0.09 + 0.775 * think + 0.134 * sin(0.67 * t) + 0.22 * say) + 0.17 * hear,
          s * (0.11 + 0.13 * cos(0.63 * t) + 0.24 * hear),
          s * 0.29 * sin(t * 0.43) + s * think * 0.57,
          'ZXY',
        );
        train.rotation.z = s * t * (0.26 + i * 0.11) + s * think * (1.1 * sin(t * 1.64));
        train.scale.setScalar(
          (i ? 0.993 : 1) * smooth(i * 0.11, 0.54, p) * (1 + 0.031 * v - 0.035 * ask - 0.071 * think),
        );
        fire.material.opacity = 0.84 * live * smooth(0.1, 0.5, p);
        boughs[i].scale.set(s, 1, 1).multiplyScalar(formed * (0.82 + 0.186 * yes + 0.1 * hear + 0.035 * b));
        boughs[i].rotation.z = -s * (0.145 + 0.42 * yes + 0.22 * say + 0.11 * v + 0.18 * hear * (i ? 0 : 1));
        const h = hands[i],
          mirrored = h.s;
        // Blend the poses in space, then let the wrist arrive on a spring.
        h.goal.fromArray(REST.wrist);
        h.up.fromArray(REST.fingers);
        h.front.fromArray(REST.palm);
        h.pole.fromArray(REST.pole);
        let show = 0,
          curl = REST.curl;
        for (const m of MOVES) {
          const act = ACTS[m]![i];
          if (act) show += w[m];
        }
        if (show > 0.001) {
          h.goal.multiplyScalar(1 - min(1, show));
          h.up.multiplyScalar(1 - min(1, show));
          h.front.multiplyScalar(1 - min(1, show));
          h.pole.multiplyScalar(1 - min(1, show));
          curl *= 1 - show;
          for (const m of MOVES) {
            const act = ACTS[m]![i];
            if (!act) continue;
            const k = w[m];
            h.goal.x += k * act.wrist[0];
            h.goal.y += k * act.wrist[1];
            h.goal.z += k * act.wrist[2];
            h.up.x += k * act.fingers[0];
            h.up.y += k * act.fingers[1];
            h.up.z += k * act.fingers[2];
            h.front.x += k * act.palm[0];
            h.front.y += k * act.palm[1];
            h.front.z += k * act.palm[2];
            h.pole.x += k * act.pole[0];
            h.pole.y += k * act.pole[1];
            h.pole.z += k * act.pole[2];
            curl += k * act.curl;
          }
        }
        const lilt = say * (reduced ? 0 : sin(t * 2.6 + i * 2.2));
        h.goal.x += say * 0.02 * lilt - 0.04 * wind;
        h.goal.y += say * ((i ? 0.075 : 0.035) * v + 0.02 * lilt) - 0.09 * wind + 0.012 * breath * show + 0.01 * ask * sin(t * 2.5);
        h.goal.z += 0.02 * v * say;
        h.up.z -= 0.35 * v * say;
        h.wrist.set(mirrored * h.x.to(h.goal.x, dt), h.y.to(h.goal.y, dt), h.z.to(h.goal.z, dt));
        h.up.x *= mirrored;
        h.front.x *= mirrored;
        h.pole.x *= mirrored;
        bend(h.shoulder, h.wrist, UPPER, FORE, h.pole, h.elbow);
        const [upper, mid, fore, palmBone, digits] = h.bones;
        const palmFront = h.front,
          fingers = h.up;
        ex.subVectors(h.elbow, h.shoulder);
        fx.subVectors(h.wrist, h.elbow);
        // The forearm takes up the hand's twist, so the wrist only ever hinges.
        stand(upper, h.shoulder, ex, h.pole);
        stand(palmBone, h.wrist, fingers, palmFront);
        hint.crossVectors(hint.crossVectors(fingers, palmFront), fx);
        stand(fore, h.elbow, fx, hint);
        mid.position.copy(h.elbow);
        mid.quaternion.slerpQuaternions(upper.quaternion, fore.quaternion, 0.5);
        const fold = curl + 0.1 * sin(t * 1.3 + i) * live;
        digits.quaternion.setFromAxisAngle(ACROSS, fold).premultiply(palmBone.quaternion);
        digits.position.set(0, 0.012 + 0.074 * HAND, 0).applyQuaternion(palmBone.quaternion).add(h.wrist);
        // At rest the light has only just begun to leave the stone.
        const wanted = live * smooth(0.6, 1, p);
        const poured = h.pour.to(show, dt);
        const reach = 0.21 + 0.68 * poured + 0.012 * breath;
        h.mesh.visible = wanted > 0.01;
        const full = smooth(0.45, 0.95, poured);
        h.armlet.visible = h.bracelet.visible = full * wanted > 0.02;
        h.armlet.scale.setScalar(max(0.01, smooth(0.3, 0.8, poured) * wanted));
        h.bracelet.scale.set(1, 1, 1).multiplyScalar(max(0.01, full * wanted));
        h.fire.material.opacity = full * (0.1 + 0.3 * night) * wanted;
        const uni = h.material.uniforms;
        uni.reach.value = reach;
        uni.density.value = wanted * (0.86 + 0.14 * poured);
        uni.time.value = t;
        uni.night.value = night;
        uni.pulse.value = v * say + 0.5 * b * poured;
        uni.tint.value.copy(tint);
        uni.leaf.value = yes;
      }
      dial.scale.setScalar(live);
      dial.visible = live > 0.005;
      aura.material.opacity = (0.12 + 0.34 * night + 0.1 * v) * live;
      laurel.uniforms.density.value = awake;
      laurel.uniforms.time.value = t;
      laurel.uniforms.tint.value.copy(tint);
      laurel.uniforms.leaf.value = orbit.uniforms.leaf.value = yes;
      laurel.uniforms.night.value = orbit.uniforms.night.value = night;
      orbit.uniforms.density.value = live * (0.91 + 0.07 * b + 0.075 * v);
      orbit.uniforms.time.value = t;
      // It forms in the palm, so not before there is a palm.
      const held = max(0, given) * awake * smooth(0.55, 0.95, hands[1].pour.value);
      seal.visible = held > 0.02;
      seal.scale.setScalar(max(0.01, held));
      const left = hands[1];
      seal.position.set(
        left.wrist.x + 0.062,
        left.wrist.y + 0.055 + 0.085 * held + 0.009 * sin(t * 2.5) * live,
        left.wrist.z + 0.05,
      );
      seal.rotation.set(0.05, 0.12 * sin(t * 1.5) - 0.1, 0);
      door.emissiveIntensity = 1.5 + 0.5 * sin(t * 3.1) + 0.5 * night;
      sun.material.opacity = held * (0.4 + 0.12 * sin(t * 3.1) + 0.2 * night);
      jewel.emissiveIntensity = 0.2 * night * awake;
    },
  };
}
