import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, glowTexture, type Candidate, type Mood } from './kit';

// The tailor's patterns are in mm. +Y runs along a glove, +Z out through its palm.
const { sin, cos, PI, max, min, tanh, abs } = Math;
const tau = PI * 2;
const clamp = (v: number) => max(0, min(1, v));
const ease = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));
/** Rises over a..b, holds, falls over c..d. */
const hold = (a: number, b: number, c: number, d: number, v: number) =>
  ease((v - a) / (b - a)) * (1 - ease((v - c) / (d - c)));
const square = (v: number, power = 0.72) => Math.sign(v) * abs(v) ** power;
type P = [number, number, number];

function group(base: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  base.add(g);
  g.position.set(x, y, z);
  return g;
}
function batch(parent: Group, m: Material, ...parts: BufferGeometry[]) {
  for (const p of parts) p.deleteAttribute('uv');
  const mesh = new Mesh(mergeGeometries(parts), m);
  parent.add(mesh);
  return mesh;
}
const bead = (x: number, y: number, z: number) => new SphereGeometry(1, 24, 16).scale(x, y, z);
const wire = (p: P[], r: number, n = 24) =>
  new TubeGeometry(new CatmullRomCurve3(p.map((a) => new Vector3(...a))), n, r, 8);
const ring = (r: number, w: number, z = 0) => new TorusGeometry(r, w, 10, 64).translate(0, 0, z);
const turn = (rows: number[][]) =>
  new LatheGeometry(
    rows.map(([r, y]) => new Vector2(r, y)),
    80,
  );

// A closed stack of rings with shared normals, also used for the rolled silk loops.
function skin(n: number, steps: number, point: (u: number, a: number) => P) {
  const mesh = new BufferGeometry();
  const coords = new Float32Array((steps + 1) * n * 3);
  const ix: number[] = [];
  for (let j = 0; j <= steps; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i,
        next = j * n + ((i + 1) % n);
      coords.set(point(j / steps, (i * tau) / n), 3 * k);
      if (j < steps) ix.push(k, next, k + n, next, next + n, k + n);
    }
  mesh.setAttribute('position', new BufferAttribute(coords, 3));
  mesh.setIndex(ix);
  mesh.computeVertexNormals();
  return mesh;
}
function loft(rows: number[][], power = 0.72, n = 40) {
  return skin(n, rows.length - 1, (u, a) => {
    const [y, rx, rz, x = 0, z = 0] = rows[Math.round(u * (rows.length - 1))];
    return [x + rx * square(sin(a), power), y, z + rz * square(cos(a), power)];
  });
}

function colours() {
  const silk = new MeshPhysicalMaterial({
    color: TONE.ink,
    sheen: 1,
    sheenColor: TONE.ceramicShade,
    sheenRoughness: 0.38,
    roughness: 0.44,
  });
  const ivory = finish(TONE.ceramic, 0.64, 0, TONE.ceramic, 0);
  // Soft self-light from above keeps the finger modelling visible in the dark. By day the
  // turning edges warm and deepen instead, so white gloves still read against sunlit stone.
  const day = { value: 1 },
    shadeOf = { value: new Color(TONE.brass) };
  ivory.onBeforeCompile = (shader) => {
    shader.uniforms.cuffsDay = day;
    shader.uniforms.cuffsShade = shadeOf;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float cuffsDay; uniform vec3 cuffsShade;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float turned=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.4);
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*cuffsShade,min(1.,cuffsDay*turned*1.15));`,
      )
      .replace(
      '#include <emissivemap_fragment>',
      `
      #include <emissivemap_fragment>
      float top=max(0.,dot(normal,normalize(vec3(-.37,.76,.54))));
      float edge=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
      totalEmissiveRadiance *= (.34+1.2*top+.9*edge);
    `,
    );
  };
  return {
    day,
    silk,
    ivory,
    stitch: finish(TONE.ceramicShade, 0.5, 0, TONE.brass, 0),
    lining: finish(TONE.graphite, 0.44, 0.18),
    gold: finish(TONE.gilt, 0.22, 0.79, TONE.light, 0),
    edge: finish(TONE.brass, 0.26, 0.7, TONE.brass, 0),
    star: finish(TONE.lightHot, 0.24, 0.15, TONE.light, 1),
    walnut: finish(TONE.walnut, 0.46, 0.06, TONE.walnut, 0),
  };
}
type Cloth = ReturnType<typeof colours>;

// A four pointed inlay with inward-curved sides.
function star(size: number) {
  return skin(48, 4, (u, a) => {
    const r = size * [0, 0.92, 1, 0.87, 0][Math.round(u * 4)];
    return [r * sin(a) ** 3, (u - 0.5) * size * 0.17, r * cos(a) ** 3];
  }).rotateX(PI / 2);
}

// Reuse scratch vectors when bending a ring mesh. At a cap, take the
// circumferential tangent from the adjacent ring, where it still has length.
function ringNormals(g: BufferGeometry, n: number, steps: number) {
  const p = g.getAttribute('position'),
    normals = g.getAttribute('normal');
  const along = new Vector3(),
    around = new Vector3(),
    q = new Vector3();
  return () => {
    for (let j = 0; j <= steps; j++) {
      const row = n * min(steps - 1, max(1, j));
      for (let i = 0; i < n; i++) {
        around.fromBufferAttribute(p, row + ((i + 1) % n)).sub(q.fromBufferAttribute(p, row + ((i + n - 1) % n)));
        along.fromBufferAttribute(p, n * min(steps, j + 1) + i).sub(q.fromBufferAttribute(p, n * max(0, j - 1) + i));
        q.crossVectors(around, along).normalize();
        normals.setXYZ(j * n + i, q.x, q.y, q.z);
      }
    }
    normals.needsUpdate = true;
  };
}

// Shape the entire length of each finger along a bending centreline. The distal
// fold follows the middle knuckle. No pivot seams appear as the hand closes.
function digit(parent: Group, cloth: Cloth, id: number) {
  const thumb = id === 4;
  const length = [110, 120, 112, 92, 105][id],
    width = [17.8, 18.2, 17, 15.6, 23][id];
  const x = [48, 15, -17, -47, 41][id],
    y = [83, 86, 82, 75, 11][id];
  const count = 24,
    n = 20;
  const shape = skin(n, count, () => [0, 0, 0]);
  const recalculate = ringNormals(shape, n, count);
  const finger = new Mesh(shape, cloth.ivory);
  finger.frustumCulled = false;
  parent.add(finger);
  let lastCurl = NaN,
    lastFan = NaN,
    lastPoint = NaN;
  const pos = shape.getAttribute('position');
  const cross = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    cross[2 * i] = square(sin((tau * i) / n), 0.9);
    cross[2 * i + 1] = square(cos((tau * i) / n), 0.9);
  }
  function pose(curl: number, point: number, fan: number) {
    if (curl === lastCurl && fan === lastFan && point === lastPoint) return;
    lastCurl = curl;
    lastFan = fan;
    lastPoint = point;
    const close = curl * (id === 0 ? 1 - point : 1);
    const swing = thumb ? -0.75 - 0.21 * fan + 0.28 * close : (id - 1.38) * (0.026 + 0.145 * fan);
    const cs = cos(swing),
      sn = sin(swing);
    let h = 0,
      z = thumb ? 7 : 0;
    let before = 0;
    for (let j = 0; j <= count; j++) {
      // Rings crowd together over the last joint, so that the tip is round and not cut off.
      const u = j < 14 ? (j / 14) * 0.837 : 0.837 + 0.163 * sin(((j - 14) / (count - 14)) * PI * 0.5);
      const angle = thumb
        ? 0.36 + close * 0.43 + (0.28 + close * 0.74) * ease((u - 0.36) / 0.36)
        : 0.045 + 0.035 * id + close * (0.68 + 1.12 * ease((u - 0.31) / 0.23) + 0.67 * ease((u - 0.65) / 0.2));
      const c = cos(angle),
        s = sin(angle);
      if (j) {
        h += length * c * (u - before);
        z += length * s * (u - before);
      }
      before = u;
      const taper = Math.sqrt(max(0, 1 - (max(0, u - 0.837) / 0.163) ** 2));
      const r = width * taper * (1.09 - 0.21 * u + 0.038 * cos(u * 4 * PI) - 0.23 * ease((0.18 - u) / 0.18));
      for (let i = 0; i < n; i++) {
        const dx = cross[2 * i] * r,
          dz = cross[2 * i + 1] * r;
        const a = h - dz * s;
        pos.setXYZ(j * n + i, x + cs * dx - sn * a, y + sn * dx + cs * a, z + c * dz);
      }
    }
    pos.needsUpdate = true;
    recalculate();
  }
  return pose;
}

// The cuff is open at the back. Two rolled hems enclose a dark lining.
// The raised three points on the glove converge towards the wrist.
function glove(base: Group, m: Cloth, side: number) {
  const wrist = group(base);
  const hand = group(wrist);
  hand.scale.x = -side;
  const palm = loft([
    [-19, 0, 0],
    [-17, 39, 27],
    [-6, 45, 31],
    [7, 46, 32],
    [18, 49, 33, 1],
    [34, 55, 34, 2],
    [53, 62, 33, 2],
    [72, 65, 29, 1],
    [88, 64, 25, 2],
    [99, 60, 20, 3],
    [106, 49, 15, 7],
    [111, 30, 9, 10],
    [113, 0, 0, 10],
  ]);
  const band = loft(
    [
      [-80, 72, 58],
      [-80, 74, 60],
      [-77, 75, 61],
      [-72, 75, 61],
      [-44, 67, 52],
      [-17, 59, 44],
      [-6, 57, 43],
      [-2, 55, 41],
      [0, 52, 39],
      [0, 0, 0],
    ],
    0.85,
  );
  const lines: BufferGeometry[] = [];
  const seams: BufferGeometry[] = [];
  for (const s of [-1, 0, 1]) {
    const path: P[] = [
      [s * 12, 12, -32],
      [s * 15, 27, -33],
      [s * 20, 50, -32],
      [s * 25, 70, -28],
      [s * 27, 83 - abs(s) * 4, -25],
    ];
    lines.push(wire(path, 2.45));
    seams.push(wire(path, 1.2).translate(2, 0, -1.15));
  }
  for (const s of [-1, 1])
    seams.push(
      wire(
        [
          [s * 45, 0, 0],
          [s * 52, 26, 0],
          [s * 62, 55, 0],
          [s * 65, 80, 0],
          [s * 60, 94, 0],
        ],
        1.25,
      ),
    );
  batch(hand, m.ivory, palm, band, ...lines, bead(29, 50, 23).rotateZ(-0.39).translate(42, 48, 18));
  batch(
    hand,
    m.stitch,
    ...seams,
    loft(
      [
        [-12, 58.9, 44.8],
        [-10, 58.8, 44.7],
      ],
      0.85,
    ),
  );
  batch(
    hand,
    m.lining,
    loft(
      [
        [-83, 68, 54],
        [-83, 73, 59],
        [-80, 75, 61],
        [-65, 72, 59],
        [-62, 71, 57],
      ],
      0.85,
    ),
    loft(
      [
        [-40, 0, 0],
        [-41, 56, 40],
        [-79, 67, 53],
        [-83, 68, 54],
      ],
      0.85,
    ),
    // The livery band, the same ribbon as the one about his neck.
    loft(
      [
        [-77, 74, 60],
        [-76, 76, 62],
        [-66, 74, 59.6],
        [-65, 71, 57],
      ],
      0.85,
    ),
    bead(15.5, 15.5, 3.5).translate(0, -37, -57),
  );
  // Domed links, rolled bezels and a button on the palm-side vent.
  batch(
    hand,
    m.gold,
    loft(
      [
        [-82, 74, 60],
        [-80, 76, 62],
        [-77, 76, 62],
        [-76, 75, 61],
      ],
      0.85,
    ),
    loft(
      [
        [-66, 73, 59],
        [-63, 73, 59],
        [-61, 71, 58],
      ],
      0.85,
    ),
    bead(20, 20, 6).translate(0, -37, -51),
    ring(16.4, 2.4, -57).translate(0, -37, 0),
    bead(10, 10, 4).translate(0, -31, 50),
    ring(8, 1.4, 53).translate(0, -31, 0),
  );

  batch(hand, m.star, star(15).translate(0, -37, -62));
  const halo = glow(TONE.light, 134);
  halo.position.set(0, -37, -62);
  hand.add(halo);
  const fingers = [0, 1, 2, 3, 4].map((i) => digit(hand, m, i));
  return { wrist, halo, fingers, side };
}

function outfit(head: Group, m: Cloth) {
  // Starched collar, higher at the nape, cut away under the chin.
  const collar = (rows: number[][]) =>
    skin(80, rows.length - 1, (u, a) => {
      const [y, r] = rows[Math.round(u * (rows.length - 1))];
      return [r * sin(a), y - 17 * cos(a) - 15 * Math.pow(max(0, cos(a)), 10), r * 0.81 * cos(a)];
    });
  const ivory = [
    collar([
      [-40, 147],
      [-37, 149],
      [-30, 146],
      [4, 131],
      [35, 127],
      [48, 130],
      [51, 129],
      [51, 125],
      [48, 123],
      [20, 122],
      [-15, 132],
      [-39, 142],
      [-40, 147],
    ]),
  ];
  const trim = [
    collar([
      [40, 129],
      [43, 130],
    ]),
  ];
  const tie = group(head, 0, -32, 139);
  const bows: BufferGeometry[] = [];
  const piping: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    ivory.push(
      loft([
        [-71, 1, 1, 114],
        [-61, 8, 4, 111],
        [-28, 30, 7, 99],
        [10, 46, 10, 78],
        [44, 47, 10, 60],
        [53, 39, 8, 55],
        [55, 0, 0, 50],
      ])
        .rotateY(0.35)
        .translate(0, -8, 113)
        .scale(s, 1, 1),
    );
    // A pinched ribbon. The two ridges die away as it rolls around the free end.
    const loop = (u: number, a: number, back: number): P => {
      const l = 0.5 - 0.5 * cos(PI * u);
      const h = 25 + 38 * l;
      const v = square(sin(a), 0.48);
      const flute = (cos(6 * v) - 0.46 * cos(3 * v)) * (1 - l * 0.83);
      const fold = 10 * flute + (14 + 9 * l) * square(cos(a), 0.67) * Math.pow(max(0, sin(PI * u)), 0.45);
      return [
        s * (11 + 137 * l - 7 * v * v * l - 13 * back),
        h * v + 8 * l - 12 * back,
        fold + 8 * l - 36 * back - 29 * l * l,
      ];
    };
    // Reverse one loop's winding when reflecting the pattern.
    for (const layer of [0, 1]) bows.push(skin(56, 30, (u, a) => loop(u, -a * s, layer)));
    for (const h of [-1, 1])
      piping.push(
        wire(
          Array.from({ length: 18 }, (_, i) => loop(0.12 + (0.85 * i) / 17, h * 1.38, 0)),
          1.45,
        ),
      );
  }
  // Reflecting a pattern reverses winding.
  ivory[1].setIndex(Array.from(ivory[1].index!.array).reverse());
  ivory[1].computeVertexNormals();
  batch(head, m.ivory, ...ivory);
  // Sliding adjuster and keeper on the neck tape at the back.
  batch(
    head,
    m.gold,
    ...trim,
    collar([
      [-39, 149],
      [-35, 150],
    ]),
    wire(
      [
        [-20, -6, -119],
        [-23, 1, -118],
        [-23, 25, -111],
        [-18, 29, -110],
        [18, 29, -110],
        [23, 25, -111],
        [23, -2, -119],
        [17, -6, -119],
        [-20, -6, -119],
      ],
      2.6,
      40,
    ),
    wire(
      [
        [0, -5, -119],
        [0, 12, -116],
        [0, 28, -110],
      ],
      2,
      8,
    ),
  );
  batch(
    head,
    m.lining,
    loft([
      [-7, 5, 2],
      [26, 5, 2],
    ])
      .rotateX(0.24)
      .translate(47, 0, -111),
  );
  batch(
    head,
    m.silk,
    collar([
      [-25, 146],
      [-19, 144],
      [7, 133],
      [12, 132],
    ]),
  );
  batch(
    tie,
    m.silk,
    ...bows,
    loft(
      [
        [-41, 0, 0],
        [-40, 23, 19],
        [-35, 32, 24],
        [-22, 32, 29],
        [0, 29, 31],
        [25, 33, 27],
        [36, 30, 24],
        [40, 22, 16],
        [41, 0, 0],
      ],
      0.54,
    ).translate(0, 0, 9),
  );
  batch(tie, m.edge, ...piping);
  batch(tie, m.gold, ring(16, 2.7, 41), bead(16, 16, 4).translate(0, 0, 40));
  batch(tie, m.star, star(14).translate(0, 0, 46));
  const shine = glow(TONE.light, 200);
  shine.position.z = 48;
  tie.add(shine);
  return { tie, shine };
}
const EYE = 1.16;
function eyeglass(head: Group, m: Cloth) {
  const eye = group(head, 58, 190, 132);
  eye.scale.setScalar(EYE);
  const bezel = (p: number[][]) => turn(p).rotateX(PI / 2);
  // A proper eyepiece, not a flat ring: a stepped brass barrel with a coin edge, a walnut cup
  // turned towards the brow, and a lens that bellies out of both ends. It holds up in profile.
  const coin: BufferGeometry[] = [];
  for (let i = 0; i < 56; i++) {
    const a = (i * tau) / 56;
    coin.push(new SphereGeometry(1, 8, 6).scale(2.3, 2.9, 7.5).translate(0, 74.5, 0).rotateZ(a));
  }
  batch(
    eye,
    m.gold,
    bezel([
      [58, -25],
      [64, -26],
      [67, -23],
      [67.5, -13],
      [71, -10],
      [74, -8],
      [74, 8],
      [71, 11],
      [70, 15],
      [66, 18],
      [61, 17],
      [58, 12],
      [58, -25],
    ]),
    ...coin,
    ring(70.5, 2.2, 11),
    ring(9, 3).translate(70, -40, 0),
    bead(6, 9, 7).translate(63, -35, 0),
  );
  batch(
    eye,
    m.walnut,
    bezel([
      [57, -24],
      [66, -25],
      [70, -31],
      [72, -41],
      [70, -45],
      [65, -44],
      [60, -36],
      [57, -24],
    ]),
  );
  batch(
    eye,
    m.lining,
    bezel([
      [56, -24],
      [59, -24],
      [60, 11],
      [57.5, 13],
      [56, -24],
    ]),
    ring(67.6, 1.5, -18),
  );
  batch(eye, m.star, ring(62.5, 1.5, 17));
  const lens = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      hot: { value: new Color(TONE.lightHot) },
      glass: { value: new Color(TONE.ink) },
      tint: { value: new Color(TONE.light) },
      sweep: { value: 0 },
      night: { value: 0 },
      gaze: { value: new Vector2() },
      size: { value: new Vector2(0.13, 0.27) },
      smile: { value: 0 },
      level: { value: 1 },
    },
    vertexShader: `
      varying vec3 n,v; varying vec2 p; varying float front;
      void main(){
        p=position.xy/60.;
        front=position.z;
        n=normalMatrix*normal;
        vec4 q=modelViewMatrix*vec4(position,1.);
        v=-q.xyz;
        gl_Position=projectionMatrix*q;
      }`,
    fragmentShader: `
      varying vec3 n,v; varying vec2 p; varying float front;
      uniform vec3 tint,glass,hot;
      uniform float sweep,night,smile,level;
      uniform vec2 gaze,size;
      void main(){
        float d=p.x-.52*p.y+.44-sweep+.45*normalize(n).x;
        float stroke=1.-smoothstep(.11,.145,abs(d));
        stroke+=.87*(1.-smoothstep(.024,.043,abs(d+.23)));
        float edge=pow(length(p),6.);
        float fresnel=pow(1.-abs(dot(normalize(n),normalize(v))),2.);
        // The one thing you ever see of him: a steady gold eye, somewhere behind the glass.
        vec2 q=p-gaze;
        q.y-=smile*(.13-.26*pow(min(1.,abs(q.x)/.34),2.));
        float r=min(size.x,size.y);
        vec2 e=abs(q)-size+r;
        float o=length(max(e,0.))+min(max(e.x,e.y),0.)-r;
        float aa=fwidth(o)*.7+.004;
        float ahead=step(0.,front);
        float eye=ahead*(1.-smoothstep(-aa,aa,o));
        float haze=ahead*.3*exp(-max(o,0.)*7.);
        stroke*=.5;
        vec3 body=glass*.7+tint*(.02+.2*edge+.6*fresnel+haze*level)+hot*.5*stroke;
        gl_FragColor=vec4(mix(body,tint*1.05,eye*level),max(mix(.82,.66,night)+.2*stroke+.24*edge,eye*level));
        #include <colorspace_fragment>
      }`,
  });
  eye.add(new Mesh(bead(58, 58, 33).translate(0, 0, 1), lens));
  const flash = group(eye, 53, 55, 17);
  batch(flash, m.star, star(27));
  const glint = glow(TONE.light, 150);
  flash.add(glint);
  const halo = glow(TONE.light, 230);
  eye.add(halo);

  // Alternating oval links. Endpoints are pinned to a swivel and a collar stud,
  // leaving the bight free to swing independently of the eye.
  const count = 44;
  const link = new TorusGeometry(4, 1.3, 6, 12).scale(1, 1.78, 1);
  const chain = batch(head, m.gold, ...Array.from({ length: count }, () => link.clone()));
  chain.frustumCulled = false;
  const links = chain.geometry.getAttribute('position'),
    normals = chain.geometry.getAttribute('normal');
  const original = link.getAttribute('position'),
    normal = link.getAttribute('normal');
  const stud = new Vector3(142, -18, 38);
  batch(head, m.gold, bead(8, 8, 8).translate(stud.x, stud.y, stud.z));
  const hook = new Vector3(),
    p = new Vector3(),
    q = new Vector3(),
    t = new Vector3(),
    attitude = new Quaternion();
  const yAxis = new Vector3(0, 1, 0);
  const roll = new Quaternion().setFromAxisAngle(yAxis, PI * 0.4);
  const arc = new Float32Array(81);
  // Dip and tip are the tilt of the head, undone here so the chain hangs true.
  function drape(bend: number, sway: number, dip: number, tip: number) {
    hook.set(70 * EYE, -44 * EYE, 0).applyQuaternion(eye.quaternion).add(eye.position);
    const sag = 168 + bend * 18;
    // Reparameterise by length so the chain remains linked at the tight turn.
    const dx = 83 + bend * 32 - sag * tip * 0.8,
      dz = sway * 60 - 18 + sag * dip;
    for (let j = 1; j <= 80; j++) {
      const b = PI * cos(((j - 0.5) * PI) / 80);
      arc[j] =
        arc[j - 1] +
        Math.hypot(
          stud.x - hook.x + b * dx + 86 * cos((2 * (j - 0.5) * PI) / 80),
          stud.y - hook.y - b * sag,
          stud.z - hook.z + b * dz,
        ) /
          80;
    }
    let seg = 1;
    for (let i = 0; i < count; i++) {
      const at = ((i + 0.5) * arc[80]) / count;
      while (seg < 80 && arc[seg] < at) seg++;
      const u = (seg - 1 + (at - arc[seg - 1]) / (arc[seg] - arc[seg - 1])) / 80;
      const a = u * PI;
      p.lerpVectors(hook, stud, u);
      p.x += sin(a) * dx + 13.69 * sin(2 * a);
      p.y -= sin(a) * sag;
      p.z += sin(a) * dz;
      t.subVectors(stud, hook);
      t.x += PI * cos(a) * dx + 86 * cos(2 * a);
      t.y -= PI * cos(a) * sag;
      t.z += PI * cos(a) * dz;
      attitude.setFromUnitVectors(yAxis, t.normalize());
      if (i % 2) attitude.multiply(roll);
      for (let j = 0; j < original.count; j++) {
        const k = i * original.count + j;
        q.fromBufferAttribute(original, j).applyQuaternion(attitude).add(p);
        links.setXYZ(k, q.x, q.y, q.z);
        q.fromBufferAttribute(normal, j).applyQuaternion(attitude);
        normals.setXYZ(k, q.x, q.y, q.z);
      }
    }
    links.needsUpdate = normals.needsUpdate = true;
  }
  return { eye, glint, halo, flash, lens, drape };
}

// Each key specifies wrist, direction of the middle finger, palm normal, grip,
// separation of the index, and fan. Blend orientations on the short arc.
function key(x: number, y: number, z: number, dir: P, palm: P, curl: number, point = 0, fan = 0) {
  const d = new Vector3(...dir).normalize();
  const right = new Vector3().crossVectors(d, new Vector3(...palm)).normalize();
  const normal = new Vector3().crossVectors(right, d);
  const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, d, normal));
  return { x, y, z, rotation, curl, point, fan };
}
// Right hand first, as he stands: -x, then +x. The order is the order of WEIGHTS below.
const WEIGHTS: readonly Mood[] = ['idle', 'listening', 'thinking', 'speaking', 'needs-you', 'approved', 'unbound'];
const poses = [
  [
    // One hand laid over the other.
    key(-172, 1040, 262, [1, -0.34, 0.08], [0, -0.48, -1], 0.3),
    // Cupped behind the ear you cannot see.
    key(-252, 1505, 40, [0.2, 1, 0.02], [0.8, -0.05, 0.62], 0.42, 0, 0.05),
    // Holding the other elbow.
    key(-22, 1066, 236, [1, 0.3, -0.12], [0, 0.25, -1], 0.5),
    key(-288, 1262, 180, [-0.5, 0.82, 0.3], [0.2, 0.25, 1], 0.12, 0, 0.8),
    // Pointing out the line that matters.
    key(-66, 1100, 276, [0.9, 0.5, -0.05], [0, -0.2, -1], 0.92, 1, 0),
    // Applause: one palm across the other, never fingertip to fingertip, which is a prayer.
    key(-74, 1104, 200, [0.24, 0.9, 0.45], [0.78, 0.05, -0.6], 0.12, 0, 0.1),
    // Gloves laid one on the other, and the rest of him set down on top.
    key(-140, 872, 196, [1, -0.03, 0], [0, -1, -0.25], 0.12),
  ],
  [
    key(158, 965, 178, [-1, -0.1, 0.07], [0, 0.65, -1], 0.4),
    // Over the heart.
    key(212, 1112, 168, [-0.9, 0.5, 0.2], [0, 0.4, -1], 0.28),
    // Finger and thumb on the rim of the monocle.
    key(262, 1424, 196, [-0.5, 0.88, -0.02], [-0.72, -0.42, -0.62], 0.74, 0.62, 0.2),
    key(276, 1122, 200, [0.62, 0.58, 0.5], [-0.3, 0.75, 0.6], 0.14, 0, 0.55),
    // The card, held up between finger and thumb.
    key(312, 1160, 196, [0.1, 1, -0.06], [-0.2, 0.04, 1], 0.1, 0, 0.04),
    key(108, 1098, 292, [-0.62, 0.72, -0.4], [-0.78, -0.05, 0.6], 0.12, 0, 0.12),
    key(134, 938, 190, [-1, -0.03, 0], [0, -1, -0.25], 0.12),
  ],
];
/** Both hands to the points of a waistcoat that is not there. */
const TUG = [
  key(-138, 1118, 214, [0.42, -0.9, 0.1], [0.2, 0.05, -1], 0.86),
  key(138, 1118, 214, [-0.42, -0.9, 0.1], [-0.2, 0.05, -1], 0.86),
];
/** Two fingers into an inside pocket. */
const POCKET = key(118, 1206, 188, [-0.92, 0.3, 0.05], [0, 0.1, -1], 0.5, 0.6);
const GLOVE = 1.24;
const HEAD = 1.16;
/** Cut a size up, about the chest, so that he carries across the hall. */
const SIZE = 1.1;

// The cut of the coat he would be wearing: lapels down to one button, two points, and away.
function tailoring() {
  const seams: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    seams.push(
      wire(
        [
          [s * 118, 1376, 96],
          [s * 150, 1318, 138],
          [s * 118, 1220, 176],
          [s * 58, 1130, 196],
          [s * 8, 1062, 204],
          [s * 24, 1000, 200],
          [s * 66, 946, 184],
          [s * 122, 984, 146],
          [s * 172, 1040, 84],
          [s * 196, 1120, 10],
        ],
        2.6,
        72,
      ),
      wire(
        [
          [s * 118, 1376, 96],
          [s * 196, 1342, 60],
          [s * 238, 1290, 10],
        ],
        2.6,
        24,
      ),
    );
  }
  return seams;
}

export function cuffs(): Candidate {
  const root = new Group(),
    body = group(root),
    head = group(body);
  body.scale.setScalar(0.001 * SIZE);
  body.position.y = 1.2 * (1 - SIZE) - 0.03;
  const m = colours(),
    { tie, shine } = outfit(head, m);
  const { eye, glint, halo, flash, lens, drape } = eyeglass(head, m);
  const hands = [glove(body, m, -1), glove(body, m, 1)].map((g) => ({
    ...g,
    drift: [0, 1, 2].map(() => new Spring(0, 165, 16)),
  }));

  // Three studs keep the line of his shirt front, each a beat behind the last.
  const studs = [0, 1, 2].map((i) => {
    const stud = group(body);
    batch(stud, m.gold, bead(19, 19, 8), ring(17, 2.6, 4));
    batch(stud, m.lining, bead(14.5, 14.5, 5).translate(0, 0, 5));
    batch(stud, m.star, star(12).translate(0, 0, 10.5));
    return { stud, i, x: new Spring(0, 80 - 16 * i, 7), y: new Spring(0, 90 - 16 * i, 8), z: new Spring(0, 80 - 16 * i, 7) };
  });
  // His coat shows itself only when something pulls on it.
  const thread = finish(TONE.gilt, 0.3, 0.5, TONE.light, 0.4);
  thread.transparent = true;
  thread.depthWrite = false;
  const coat = batch(body, thread, ...tailoring());

  // The decision: an amber card in a dark bezel, the same one the rest of the household carries.
  const card = group(hands[1].wrist, -4, 168, 46);
  const plate = (rows: number[][], w = 84, h = 114) =>
    skin(72, rows.length - 1, (u, a) => {
      const [z, inset] = rows[Math.round(u * (rows.length - 1))];
      return [square(sin(a), 0.34) * max(0, w - inset), -square(cos(a), 0.34) * max(0, h - inset), z];
    });
  const amber = finish(TONE.gilt, 0.5, 0, TONE.amber, 0.1);
  batch(card, m.lining, plate([[-9, 200], [-9, 6], [-6, 0], [4, 0], [7, 4], [7, 200]]),
    star(50).scale(1, 1, 0.5).translate(0, 26, 9), bead(43, 3.6, 1.6).translate(0, -45, 7.8), bead(28, 3.6, 1.6).translate(-15, -64, 7.8));
  batch(card, m.gold, plate([[-3, 1], [-2, -3.5], [1, -3.5], [2, 1]]), star(50).scale(1, 1, 0.5).translate(0, 0, -9.5));
  batch(card, amber, plate([[6, 12.5], [7.6, 13.2], [7.6, 200]]));
  const invitation = glow(TONE.amber, 520);
  invitation.position.z = -30;
  card.add(invitation);

  // Applause throws a little light.
  const spark = glow(TONE.mint, 330);
  body.add(spark);

  // Nothing of him touches the floor. A shadow and a pool of light keep him in the room.
  const flat = (color: number, size: number, additive: boolean) => {
    const plane = new Mesh(
      new PlaneGeometry(size, size),
      new MeshBasicMaterial({
        map: glowTexture(),
        color,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -8,
        ...(additive ? { blending: AdditiveBlending } : {}),
      }),
    );
    plane.rotation.x = -PI / 2;
    plane.position.set(0, additive ? 0.009 : 0.006, 0.06);
    plane.renderOrder = additive ? 2 : 1;
    root.add(plane);
    return plane;
  };
  const shadow = flat(0x000000, 0.95, false),
    pool = flat(TONE.light, 1.2, true);

  const yaw = new Follow(0, 0.1),
    pitch = new Follow(0, 0.1),
    eyeX = new Follow(0, 0.045),
    eyeY = new Follow(0, 0.045),
    syllable = new Follow(0, 0.04);
  const chainSwing = new Spring(0, 52, 6),
    chainDepth = new Spring(0, 69, 7),
    bob = new Spring(0, 132, 12),
    nod = new Spring(0, 120, 11),
    cock = new Spring(0, 90, 8),
    perk = new Spring(0, 150, 9),
    shown = new Spring(0, 190, 14),
    tension = new Follow(0, 0.09);
  const gold = new Color(TONE.light),
    mint = new Color(TONE.mint),
    amberLight = new Color(TONE.amber);
  const blinks = [1.9, 6.4, 6.75, 10.8];
  const turnTo = new Quaternion();
  let age = 9,
    last: Mood = 'idle';
  return {
    root,
    update(frame) {
      const { weight, look, night, presence, reduced, travel } = frame;
      const {
        idle,
        listening: listen,
        thinking: think,
        speaking: say,
        'needs-you': ask,
        approved: yes,
        unbound: sleep,
      } = weight;
      const dt = reduced ? 0 : frame.dt,
        t = reduced ? 0 : frame.time,
        beat = reduced ? 0 : frame.beat;
      const live = 1 - sleep,
        build = ease(presence * 1.6);
      age = reduced ? 9 : frame.mood !== last ? 0 : age + dt;
      last = frame.mood;
      const v = syllable.to(reduced ? 0.55 * say : frame.voice * say, dt);
      const x = yaw.to(look.yaw * live, dt),
        y = pitch.to(look.pitch * live, dt);
      const lean = reduced ? 0 : tanh(travel.x),
        rush = reduced ? 0 : tanh(travel.z);
      const breath = live * sin(t * 1.9);

      // Before he speaks he pulls his waistcoat straight, and for a moment you see it.
      const tug = frame.mood === 'speaking' ? hold(0, 0.13, 0.36, 0.52, age) : 0;
      const pull = frame.mood === 'speaking' ? hold(0.14, 0.24, 0.32, 0.44, age) : 0;
      // Needs you: into the pocket, out with the card in one turn, then point to it.
      const pocket = frame.mood === 'needs-you' ? hold(0, 0.11, 0.2, 0.34, age) : 0;
      const aim = frame.mood === 'needs-you' ? ease((age - 0.42) / 0.22) : 1;
      const out = shown.to(frame.mood === 'needs-you' && age > 0.2 ? 1 : 0, dt);
      // Approved: three claps, and the monocle leaps off his face on the first of them.
      const glad = frame.mood === 'approved' ? 1 : 0;
      const claps = glad * (1 - ease((age - 0.96) / 0.12));
      // Driven outright rather than through the springs, which would swallow a clap whole.
      const apart = claps * ease(age / 0.1) * abs(cos(((age - 0.12) * PI) / 0.28));
      const contact = age < 0.12 ? 0 : claps * (1 - abs(cos(((age - 0.12) * PI) / 0.28))) ** 3;
      const leap = glad * max(0, 1 - ((age - 0.5) / 0.32) ** 2);
      const spin = glad * tau * ease((age - 0.2) / 0.6);

      const toss = bob.to(beat * (18 * listen - 12 * think) + 16 * v - 34 * pull - 22 * pocket + 12 * ask + 20 * yes + 26 * contact, dt);
      root.visible = presence > 0.001;
      body.rotation.y = x * 0.34;
      const dip = nod.to(0.2 * listen + 0.02 * think - 0.05 * ask + 0.05 * yes + 0.3 * sleep + 0.24 * pull + 0.16 * pocket - 0.1 * v + 0.12 * contact, dt);
      const tip = cock.to(0.3 * listen - 0.2 * think - 0.12 * ask + 0.1 * yes + 0.14 * sleep - 0.14 * lean + 0.03 * idle, dt);
      head.position.set(
        -34 * listen + 16 * think + 6 * ask + 37 * lean,
        1424 + 9 * breath + toss - 318 * sleep - 180 * (1 - build) - 16 * listen,
        60 * listen + 26 * ask + 37 * rush,
      );
      head.scale.setScalar(max(0.001, build * HEAD));
      head.rotation.set(
        0.5 * y + dip + 0.12 * rush,
        0.5 * x - 0.16 * think + 0.2 * listen + 0.12 * ask + 0.1 * say * sin(t * 1.3) + 0.54 * (1 - build),
        tip + 0.05 * say * sin(t * 2.3) + 0.02 * breath,
        'YXZ',
      );
      // The bow tie is all the mouth he has: it perks, droops and flaps with the voice.
      const wing = perk.to(0.1 * listen + 0.12 * ask + 0.2 * yes - 0.1 * think + 0.3 * v + 0.2 * contact - 0.2 * sleep, dt);
      tie.position.set(26 * sleep, -32 - 26 * sleep, 139 + 14 * sleep);
      tie.rotation.set(-0.3 * sleep - 0.5 * v * 0.3, 0, -0.3 * sleep + 0.02 * breath + 0.05 * say * sin(t * 9.1) + 0.16 * pull);
      tie.scale.set(1 + 0.34 * wing, 1 + 0.6 * wing, 1);

      eye.position.set(58, 190 + 6 * think + 8 * listen - 84 * sleep + 4 * breath + 40 * leap - 10 * pull, 132 + 26 * listen + 74 * leap);
      eye.rotation.set(
        0.24 * y - 0.22 * listen + 0.05 * think + 0.42 * sleep - dip * 0.5,
        0.22 * x + 0.12 * think - 0.1 * ask + spin,
        -tip * 0.5 - 0.1 + 0.08 * think * sin(t * 1.7),
      );
      drape(
        chainSwing.to(-0.52 * lean + 0.43 * listen - 0.24 * think + 0.24 * beat - 0.24 * sleep + 0.08 * breath - 0.6 * leap, dt),
        chainDepth.to(-rush + 0.31 * beat + 0.3 * v + 0.22 * ask + 0.1 * sin(t * 2) * live, dt),
        dip + 0.5 * y,
        tip,
      );

      const idea = reduced ? 0 : think * (0.5 + 0.5 * cos(2.4 * t)) ** 12;
      const sparkle = live * (0.34 + 0.75 * idea + 0.5 * yes + 0.5 * beat * (1 - think));
      flash.scale.setScalar(0.38 + sparkle);
      const shade = m.star.emissive.copy(gold).lerp(amberLight, ask).lerp(mint, yes);
      m.star.emissiveIntensity = 0.03 + live * (1.05 + 0.57 * night + beat);
      m.silk.emissive.setHex(TONE.graphite);
      m.silk.emissiveIntensity = night * (0.5 + 2.1 * live);
      m.ivory.emissiveIntensity = night * (0.038 + 0.5 * live);
      m.gold.emissiveIntensity = live * (0.08 + 0.34 * night);
      m.edge.emissiveIntensity = live * (0.1 + 0.65 * night);
      m.day.value = 1 - night;
      m.stitch.emissiveIntensity = live * night * 0.9;
      m.walnut.emissiveIntensity = live * night * 0.4;
      amber.emissiveIntensity = 0.12 + 0.75 * night;

      let blink = 0;
      if (!reduced) for (let i = 0; i < blinks.length; i++) blink = max(blink, 1 - abs((t % 12.3) - blinks[i]) * 10);
      blink = max(blink, 0.95 * hold(0, 0.05, 0.07, 0.15, age) * (1 - idle)) * (1 - yes);
      const u = lens.uniforms;
      u.tint.value.copy(shade);
      u.sweep.value = 0.09 * breath + 0.9 * idea + beat * 0.7;
      u.night.value = night;
      u.level.value = live;
      u.smile.value = yes;
      u.size.value.set(
        0.135 + 0.045 * listen + 0.02 * think + 0.15 * yes + 0.015 * ask,
        (0.29 + 0.07 * listen - 0.13 * think - 0.18 * yes + 0.05 * ask - 0.03 * v) * (1 - 0.93 * blink) * (1 - 0.9 * sleep),
      );
      u.gaze.value.set(
        eyeX.to(0.34 * look.yaw * live - 0.16 * think + 0.2 * pocket + 0.1 * listen, dt),
        eyeY.to(-0.4 * look.pitch * live + 0.2 * think - 0.24 * pocket - 0.2 * pull, dt),
      );
      glint.material.color.copy(shade);
      glint.material.opacity = sparkle;
      halo.material.color.copy(shade);
      halo.material.opacity = live * (0.05 + night * 0.36 + 0.15 * beat);
      shine.material.opacity = live * (0.1 + 0.34 * night + 0.3 * v);

      // The coat flashes along its seams, then he is nobody again.
      const shows = tension.to(max(tug, 0.8 * pocket, 0.7 * hold(0.05, 0.2, 0.7, 1.2, age) * glad), dt);
      thread.opacity = live * min(1, shows + (1 - build) * presence * 1.2 + 0.24 - 0.02 * night);
      thread.color.setHex(TONE.brass);
      thread.emissive.copy(shade);
      thread.emissiveIntensity = 0.25 + 0.9 * night + 0.5 * shows;
      coat.position.set(30 * lean, 9 * breath + toss * 0.6 - 26 * pull, 20 * rush);
      coat.visible = thread.opacity > 0.01;

      for (const { stud, i, x: sx, y: sy, z: sz } of studs) {
        const rest = 1250 - 74 * i;
        stud.position.set(
          sx.to(head.position.x * (0.62 - 0.2 * i) + 14 * tip + (sleep * (i - 1) * 62), dt),
          sy.to((rest + 0.7 * toss - 22 * pull * i) * live + 968 * sleep + 6 * breath, dt),
          sz.to(178 + 8 * i - 34 * dip + 20 * rush + 96 * sleep, dt),
        );
        stud.rotation.set(-0.12 + 0.1 * i, 0, 0.5 * tip);
        stud.scale.setScalar(max(0.001, ease((presence - 0.3 - 0.1 * i) * 2.4)));
      }

      for (let i = 0; i < 2; i++) {
        const { wrist, side, halo: light, fingers, drift } = hands[i];
        const appear = ease((presence - 0.1 - 0.1 * i) * 1.7);
        // Pulled on, not grown: near full size from the start, tumbling up into place.
        wrist.scale.setScalar(max(0.001, appear ** 0.25 * GLOVE));
        const special = i && pocket > tug ? POCKET : TUG[i];
        const busy = i ? max(tug, pocket) : tug;
        let px = 0,
          py = 0,
          pz = 0,
          grip = 0,
          point = 0,
          fan = 0,
          total = 0;
        for (let j = -1; j < 7; j++) {
          const a = j < 0 ? busy : weight[WEIGHTS[j]] * (1 - busy),
            k = j < 0 ? special : poses[i][j];
          if (a < 1e-6) continue;
          px += a * k.x;
          py += a * k.y;
          pz += a * k.z;
          grip += a * k.curl;
          point += a * k.point;
          fan += a * k.fan;
          total += a;
          if (total === a) turnTo.copy(k.rotation);
          else turnTo.slerp(k.rotation, a / total);
        }
        wrist.quaternion.copy(turnTo);
        const calm = 1 - tug;
        const phrase = calm * (0.6 * v + 0.4 * say * (0.5 + 0.5 * side * sin(t * 2.6)));
        px += side * 26 * phrase + 65 * side * (1 - appear);
        py += breath * 5 + phrase * 84 - 46 * pull - 170 * (1 - appear);
        pz += v * 24 + 90 * hold(0.14, 0.26, 0.42, 0.62, age) * ask * i;
        if (i) {
          // Turning the rim a hair, the way one does to bring a thing into focus.
          py += think * 6 * sin(t * 1.7);
          py += 40 * hold(0.24, 0.36, 0.44, 0.7, age) * ask;
        } else {
          // Draw the finger back, then put it to the card.
          px -= ask * (150 * (1 - aim) - 26 * hold(0.6, 0.68, 0.7, 0.84, age));
          py -= ask * 60 * (1 - aim);
          px += listen * 5 * sin(t * 2.1);
        }
        wrist.position.set(
          drift[0].to(px, dt) - 34 * lean + side * 112 * apart,
          drift[1].to(py, dt) + 22 * apart,
          drift[2].to(pz, dt) - 30 * rush + side * 40 * apart,
        );
        wrist.rotateZ(side * (0.2 * phrase - 0.35 * (1 - appear)));
        wrist.rotateX(0.12 * listen * beat);
        wrist.rotateY(side * 0.2 * apart);
        for (let j = 0; j < 5; j++) fingers[j](grip + 0.05 * phrase, i ? point : point * aim, fan + 0.16 * phrase + 0.12 * apart);
        light.material.color.copy(shade);
        light.material.opacity = live * (0.12 + 0.4 * night + 0.19 * beat);
      }

      card.visible = out > 0.02;
      card.scale.setScalar(max(0.001, out / 1.06));
      card.rotation.set(0.02, tau * (1 - min(1, out)) * -0.75, -0.06 + 0.5 * (1 - min(1, out)));
      invitation.material.opacity = min(1, out) * (0.26 + 0.4 * night + 0.07 * sin(t * 2.2));
      spark.position.set(0, 1330, 268);
      spark.material.opacity = contact * (0.9 + 0.1 * night) + 0.12 * yes;
      spark.scale.setScalar(200 + 300 * contact);
      shadow.material.opacity = presence * (0.36 - 0.14 * night);
      shadow.scale.setScalar(0.85 + 0.12 * yes);
      pool.material.color.copy(shade);
      pool.material.opacity = presence * live * (0.06 + 0.2 * night + 0.08 * beat);
    },
  };
}
