import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  Points,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, Follow, glow, Spring, TONE, type Candidate } from './kit';

// Lucius. A gentleman engraved in moving light. Pattern dimensions are millimetres.
const { PI, sin, cos, tanh, min, max, abs } = Math;
const tau = 2 * PI;
type P = [number, number, number];
const clamp = (x: number) => max(0, min(1, x));
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const rounded = (v: number, k: number) => Math.sign(v) * abs(v) ** k;
const oval = (x: number, y: number, z: number, n = 16) => new SphereGeometry(1, n, n / 2).scale(x, y, z);
const cord = (points: P[], r: number, n = 20) =>
  new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), n, r, 6);
function pivot(base: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  base.add(g);
  return g;
}
function grid(n: number, m: number, at: (u: number, v: number) => P, wrap = true) {
  const width = wrap ? n : n + 1;
  const p = new Float32Array(width * (m + 1) * 3);
  const indices: number[] = [];
  for (let j = 0; j <= m; j++)
    for (let i = 0; i < width; i++) {
      const k = j * width + i,
        next = j * width + ((i + 1) % width);
      p.set(at(i / n, j / m), 3 * k);
      if (j < m && i < n) indices.push(k, next, k + width, next, next + width, k + width);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(p, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
// Cubic section interpolation, shared by the head, fitted jackets and swept locks.
function sample(rows: number[][], u: number, k: number) {
  const x = u * (rows.length - 1),
    i = Math.floor(x),
    t = x - i;
  const a = rows[max(0, i - 1)][k] ?? 0,
    b = rows[i][k] ?? 0;
  const c = rows[min(rows.length - 1, i + 1)][k] ?? 0,
    d = rows[min(rows.length - 1, i + 2)][k] ?? 0;
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
function loft(rows: number[][], power = 0.88, n = 32, steps = 3) {
  return grid(n, (rows.length - 1) * steps, (v, u) => {
    const a = v * tau;
    return [
      sample(rows, u, 3) + sample(rows, u, 1) * rounded(sin(a), power),
      sample(rows, u, 0),
      sample(rows, u, 4) + sample(rows, u, 2) * rounded(cos(a), power),
    ];
  });
}
// Sweep along a drawn profile in the picture plane. Columns are x,y,z, half-width, depth.
function stroke(rows: number[][], n = 14, m = 28) {
  return grid(n, m, (v, u) => {
    const h = min(1, u + 0.001),
      l = max(0, u - 0.001);
    const a = Math.atan2(sample(rows, h, 1) - sample(rows, l, 1), sample(rows, h, 0) - sample(rows, l, 0));
    const r = sin(v * tau) * sample(rows, u, 3);
    return [
      sample(rows, u, 0) + r * sin(a),
      sample(rows, u, 1) - r * cos(a),
      sample(rows, u, 2) + cos(v * tau) * sample(rows, u, 4),
    ];
  });
}
const enum Ink {
  Coat,
  Satin,
  Vest,
  Linen,
  Hair,
  Face,
  Trim,
  Hot,
  Glove,
  Token,
}
function shade(kind: Ink, ...parts: BufferGeometry[]) {
  for (const g of parts) {
    g.deleteAttribute('uv');
    g.setAttribute('ink', new BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(kind), 1));
  }
  return parts;
}

function projection() {
  const uniforms = {
    origin: { value: new Vector3() },
    time: { value: 0 },
    cut: { value: 0 },
    speed: { value: 0 },
    night: { value: 0 },
    sweep: { value: 0 },
    yes: { value: 0 },
    voice: { value: 0 },
    power: { value: 1 },
    deep: { value: new Color(TONE.ink) },
    base: { value: new Color(TONE.walnut) },
    gold: { value: new Color(TONE.light).lerp(new Color(TONE.gilt), 0.5) },
    hot: { value: new Color(TONE.lightHot) },
    amber: { value: new Color(TONE.amber) },
    mint: { value: new Color(TONE.mint) },
  };
  const vertexShader = `
    attribute float ink;
    flat varying float k;
    varying vec3 n,v,p,local;
    uniform vec3 origin;
    void main(){
      k=ink;
      local=position*.001;
      vec4 w=modelMatrix*vec4(position,1.);
      p=w.xyz-origin;
      n=normalMatrix*normal;
      vec4 view=viewMatrix*w;
      v=-view.xyz;
      gl_Position=projectionMatrix*view;
    }`;
  const header = `
    flat varying float k;
    varying vec3 n,v,p,local;
    uniform float time,cut,speed,night,sweep,yes,voice,power;
    uniform vec3 deep,base,gold,hot,mint,amber;
    float hash(float x){return fract(sin(x*37.27)*15003.219);}
    float edge(){
      float band=hash(floor(p.y*164.-time*1.6));
      float h=p.y-cut+.15*(band-.5);
      if(h<0. || p.y<.044 || band<speed*.13*(1.-smoothstep(.3,1.23,p.y)))discard;
      return 1.-smoothstep(0.,.175,h);
    }`;
  // Resolve only the nearest surface before blending. Otherwise the far lapel
  // shines through the near sleeve, or the eyes show through the hair in reverse.
  const depth = new ShaderMaterial({
    uniforms,
    vertexShader,
    colorWrite: false,
    fragmentShader: header + 'void main(){ float f=edge(); gl_FragColor=vec4(f); }',
  });
  const light = new ShaderMaterial({
    uniforms,
    vertexShader,
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    fragmentShader:
      header +
      `
    float ruling(float d){
      float w=max(fwidth(d),.0001);
      float line=abs(fract(d+.5)-.5);
      return mix(1.-smoothstep(.064-.48*w,.064+.48*w,line),.105,smoothstep(.23,.78,w));
    }
    void main(){
      float rimCut=edge();
      vec3 N=normalize(n);
      float facing=clamp(dot(N,normalize(v)),0.,1.);
      float rim=pow(1.-facing,1.85);
      float key=max(0.,dot(N,normalize(vec3(-.64,.76,.34))));
      float sheen=pow(max(0.,dot(N,normalize(vec3(.67,.23,.72)))),15.);
      float h=p.y;
      float level=h*46.-time*.73;
      float rows=ruling(level+.12*sin(23.*local.x)+.7*local.z);
      float rays=ruling(26.*local.x-11.*local.z+1.6*sin(local.y*6.)+time*.13);
      float pass=pow(.5+.5*cos(11.*h-1.91*time),8.);
      float sparkle=rows*rays*pass;
      float fill=.006+.044*key+.061*sheen;
      float line=.33;
      float outer=1.;
      if(k>.5 && k<1.5){fill=.12+.23*key+.21*sheen; line=.18;}
      if(k>1.5 && k<2.5){fill=.045+.076*key; line=.076;}
      if(k>2.5 && k<3.5){fill=.42+.42*key+.13*sheen; line=.16;}
      if(k>3.5 && k<4.5){fill=.047+.28*key+.24*sheen; line=.105;}
      if(k>4.5 && k<5.5){fill=.003+.012*key; line=.014; outer=.42;}
      if(k>7.5 && k<8.5){fill=.19+.32*key+.16*sheen; line=.22; outer=.69;}
      float stride=(.016+.047*pass)*rays+.025*pass;
      if(k>4.5 && k<5.5){stride=0.; sparkle=0.; rows=0.;}
      // A second, widely spaced ruling keeps the projected sections visible across the hall.
      float section=ruling(h*10.5-.41*time+.13*local.z);
      float intensity=fill+line*rows+outer*(1.76*rim+stride+1.02*sparkle);
      if(k<4.5 || k>7.5) intensity+=section*(.042+.29*pass+.26*rim);
      vec3 c=deep*.48+base*.15+gold*intensity+hot*(.61*smoothstep(.43,.96,rim));
      if(k>5.5 && k<6.5)c=gold*(.66+.35*key)+hot*.27*rim;
      if(k>6.5 && k<7.5)c=mix(mix(hot,gold,.25),mint,yes*(1.-smoothstep(1.22,1.38,h)))*(1.03+.37*rim)+gold*voice;
      if(k>8.5)c=amber*(.92+rows)+hot*(rim+pass);

      float wave=yes*(1.-smoothstep(.02,.18,abs(h-sweep)));
      if(k>4.5 && k<5.5) wave=0.;
      c=mix(c,mint*(.23+.8*intensity+.25*rows),wave);
      float depth=smoothstep(.075,.48,h-speed*.21);
      float fade=depth*(1.-speed*.16)+.17;
      // Let clear strips of the background show between the illuminated sections.
      float opacity=clamp(.89-night*.28+.33*rim+.17*rows-.17*pass*(1.-section),0.,1.);
      if(k>4.5 && k<5.5)opacity=.97;
      if(k>5.5)opacity=.98;
      c+=gold*(rimCut*(.61+rows)+speed*(1.-smoothstep(.22,1.23,h))*(.04+rows*.23));
      gl_FragColor=vec4(c,opacity*min(1.,fade)*power);
      #include <colorspace_fragment>
      gl_FragColor.rgb*=min(1.,fade)*power*min(1.,opacity+.18*rim+.13*night);
    }`,
  });
  const masks: Mesh[] = [];
  function draw(base: Group, g: BufferGeometry) {
    const mask = new Mesh(g, depth),
      mesh = new Mesh(g, light);
    mask.renderOrder = 100;
    mesh.renderOrder = 2;
    masks.push(mask);
    base.add(mask, mesh);
    return mesh;
  }
  function sew(base: Group, ...pieces: BufferGeometry[]) {
    return draw(base, mergeGeometries(pieces));
  }
  return { uniforms, draw, sew, masks };
}
type Suit = ReturnType<typeof projection>;

function emitter(root: Group) {
  const lathe = (p: number[][]) =>
    new LatheGeometry(
      p.map(([r, y]) => new Vector2(r, y)),
      72,
    );
  const base = pivot(root);
  const gold = finish(TONE.gilt, 0.23, 0.79, TONE.brass, 0.18);
  const ink = finish(TONE.ink, 0.24, 0.42);
  const filament = finish(TONE.brass, 0.26, 0.5, TONE.light, 2);
  const brass: BufferGeometry[] = [
    lathe([
      [0, 1],
      [182, 1],
      [193, 4],
      [197, 9],
      [197, 13],
      [193, 17],
      [182, 19],
      [176, 25],
      [164, 28],
      [150, 28],
      [143, 22],
      [0, 14],
    ]),
  ];
  const rings = [
    lathe([
      [140, 24],
      [132, 24],
      [128, 23],
    ]),
    lathe([
      [51, 29],
      [47, 30],
      [41, 28],
    ]),
    oval(22, 7, 22).translate(0, 32, 0),
  ];
  for (let i = 0; i < 36; i++)
    brass.push(
      oval(i % 3 ? 1.6 : 3, 2, i % 3 ? 6 : 10, 8)
        .translate(0, 24, 112)
        .rotateY((i * tau) / 36),
    );
  for (const r of [75, 88, 185])
    brass.push(new TorusGeometry(r, 1.6, 6, 72).rotateX(-PI / 2).translate(0, r > 120 ? 19 : 25, 0));
  base.add(
    new Mesh(mergeGeometries(brass), gold),
    new Mesh(mergeGeometries(rings), filament),
    new Mesh(
      lathe([
        [144, 22],
        [142, 25],
        [84, 25],
        [45, 30],
        [0, 34],
      ]),
      ink,
    ),
  );
  const lamp = glow(TONE.light, 461);
  lamp.position.y = 56;
  base.add(lamp);
  const u = { time: { value: 0 }, power: { value: 1 }, gold: { value: new Color(TONE.light) }, spread: { value: 1 } };
  const shaft = new Mesh(
    new CylinderGeometry(338, 24, 1360, 64, 1, true).translate(0, 714, 0),
    new ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform float time,power; uniform vec3 gold; varying vec2 v;
      void main(){
        float fan=pow(.5+.5*sin(v.x*131.947+time*.51),8.);
        float b=pow(.5+.5*sin(81.*v.y-time*2.7),12.);
        gl_FragColor=vec4(gold,power*(.22+.42*fan+.16*b)*pow(1.-v.y,3.4));
        #include <colorspace_fragment>
      }`,
    }),
  );
  const dust = new BufferGeometry();
  const seed = new Float32Array(175 * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = (1 + 0.21 * sin(i * 4.26) + i * 0.618034) % 1;
  dust.setAttribute('position', new BufferAttribute(seed, 3));
  const sparks = new Points(
    dust,
    new ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `uniform float time,spread; varying float powerAt;
      void main(){
        float h=fract(position.y+time*(.073+.064*position.z)), a=position.x*6.283+.38*time;
        float r=28.+(180.+173.*position.z)*sqrt(h);
        vec4 p=modelViewMatrix*vec4(r*cos(a),48.+1660.*h*spread,r*sin(a),1.);
        powerAt=sin(3.14159*h)*position.z;
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp((9.+14.*position.x)/(-p.z),1.,6.);
      }`,
      fragmentShader: `uniform vec3 gold;uniform float power; varying float powerAt;
      void main(){
        vec2 a=abs(gl_PointCoord-.5);
        gl_FragColor=vec4(gold,power*powerAt*(1.-smoothstep(.07,.46,min(a.x,a.y)*2.+max(a.x,a.y))));
        #include <colorspace_fragment>
      }`,
    }),
  );
  sparks.frustumCulled = false;
  // As he steps the aperture throws a second fan toward the leading knee.
  const fan = new Mesh(new CylinderGeometry(105, 12, 620, 48, 1, true).translate(0, 310, 0), shaft.material);
  base.add(shaft, sparks, fan);
  return { base, filament, lamp, u, shaft, fan };
}
function portrait(parent: Group, suit: Suit) {
  const head = pivot(parent, 0, 495, 12);
  const skull = loft(
    [
      [0, 0, 0, 0, 56],
      [8, 50, 53, 0, 49],
      [34, 91, 89, 0, 31],
      [78, 128, 116, 0, 18],
      [134, 146, 137, 0, 4],
      [188, 144, 139],
      [234, 135, 130],
      [275, 108, 106],
      [301, 58, 54],
      [309, 0, 0],
    ],
    0.83,
    44,
  );
  // Sculpt a hairline around the temples and down to the nape.
  const hairline = (u: number, v: number): P => {
    const a = u * tau;
    const line = 1.78 - 0.81 * cos(a) + 0.26 * Math.exp(-((abs(cos(a)) - 0.18) ** 2) / 0.035);
    const b = line * (1 - v);
    const r = sin(b) * (1 + 0.035 * sin(a * 12 + v * 3.7));
    return [r * 159 * sin(a), 164 + 155 * cos(b), r * 154 * cos(a) - 11];
  };
  const hair = [
    grid(48, 20, hairline),
    stroke(
      [
        [-140, 178, 35, 1, 1],
        [-143, 231, 64, 30, 43],
        [-106, 278, 96, 50, 62],
        [-29, 289, 112, 55, 62],
        [37, 315, 101, 53, 63],
        [84, 335, 60, 33, 44],
        [120, 328, 4, 2, 3],
      ],
      28,
      36,
    ),
    stroke(
      [
        [32, 269, 112, 0, 0],
        [92, 276, 100, 34, 51],
        [141, 246, 62, 35, 45],
        [146, 179, 24, 19, 27],
        [134, 137, 22, 1, 1],
      ],
      20,
    ),
    stroke(
      [
        [-92, 276, 10, 0, 0],
        [-68, 314, 16, 33, 57],
        [3, 334, 3, 34, 68],
        [75, 341, -37, 20, 37],
        [107, 298, -80, 0, 0],
      ],
      20,
    ),
  ];
  for (const s of [-1, 1])
    hair.push(
      stroke(
        [
          [s * 126, 128, 26, 1, 3],
          [s * 139, 174, 35, 17, 44],
          [s * 132, 232, 42, 31, 73],
          [s * 103, 271, 16, 37, 72],
          [s * 54, 296, 0, 12, 44],
          [s * 24, 294, -17, 1, 1],
        ],
        16,
        24,
      ),
    );
  const glints = [
    stroke(
      [
        [-140, 222, 103, 0, 0],
        [-107, 266, 156, 3, 3],
        [-37, 271, 172, 5, 4],
        [29, 295, 163, 5, 4],
        [75, 324, 122, 1, 1],
      ],
      8,
    ),
    stroke(
      [
        [-126, 280, 141, 0, 0],
        [-65, 306, 165, 2, 2],
        [20, 325, 164, 2, 2],
        [72, 351, 109, 0, 0],
      ],
      8,
    ),
    stroke(
      [
        [78, 283, 150, 0, 0],
        [116, 265, 133, 3, 3],
        [145, 222, 103, 2, 2],
        [146, 184, 54, 0, 0],
      ],
      8,
    ),
  ];
  for (const start of [0.31, 0.385, 0.455, 0.55, 0.64, 0.72]) {
    const line = Array.from({ length: 21 }, (_, j): P => {
      const f = j / 20;
      const [x, y, z] = hairline(start - 0.076 * f + 0.018 * sin(f * PI), 0.06 + 0.75 * f);
      return [1.007 * x, y, z * 1.007];
    });
    glints.push(cord(line, 1.35, 24));
  }
  suit.sew(head, ...shade(Ink.Face, skull), ...shade(Ink.Hair, ...hair), ...shade(Ink.Trim, ...glints));
  const details = [-1, 1].map((s) => {
    const moustache = pivot(head, 0, 80, 152);
    const eye = pivot(head, s * 57, 150, 135);
    const brow = pivot(head, s * 60, 200, 131);
    suit.sew(eye, ...shade(Ink.Hot, oval(15, 29, 10, 24)));
    suit.sew(
      brow,
      ...shade(
        Ink.Trim,
        stroke(
          [
            [-29, -4, 0, 0, 0],
            [-9, 4, 2, 5, 5],
            [12, 6, 2, 5, 5],
            [33, 0, -3, 0, 0],
          ],
          10,
          16,
        ),
      ),
    );
    // Two comma strokes. The outer hooks can lift independently when he smiles.
    suit.sew(
      moustache,
      ...shade(
        Ink.Hot,
        stroke(
          [
            [-3, 1, 0, 4, 4],
            [17, 8, 5, 15, 14],
            [40, 7, 4, 20, 17],
            [78, -4, -3, 14, 13],
            [114, -2, -15, 9, 8],
            [143, 14, -29, 6, 5],
            [149, 35, -39, 1, 1],
          ],
          18,
          32,
        ),
      ),
    );
    moustache.scale.x = s;
    brow.scale.x = s;
    const haze = glow(TONE.light, 109);
    haze.position.z = 14;
    haze.renderOrder = 4;
    eye.add(haze);
    return { eye, brow, moustache, s, haze };
  });
  const aura = glow(TONE.light, 583);
  aura.position.set(0, 178, -67);
  head.add(aura);
  return { head, details, aura };
}

function tailor(waist: Group, suit: Suit) {
  const rows = [
    [-87, 0, 0],
    [-76, 118, 86],
    [-57, 144, 101],
    [25, 130, 91, 0, -3],
    [92, 128, 89],
    [160, 154, 109, 0, 9],
    [248, 199, 131, 0, 16],
    [318, 231, 132, 0, 10],
    [373, 239, 110],
    [400, 212, 97],
    [422, 132, 78],
    [451, 78, 67],
    [468, 0, 0],
  ];
  const coat = loft(rows, 0.85, 48, 4);
  const dark = [coat];
  const white = [
    loft([
      [403, 62, 53],
      [425, 68, 63],
      [460, 71, 69],
      [486, 80, 72],
      [493, 79, 73],
      [495, 62, 50],
      [516, 52, 46],
      [537, 0, 0],
    ]),
    loft(
      [
        [274, 0, 0, 0, 149],
        [303, 29, 14, 0, 151],
        [360, 43, 25, 0, 132],
        [399, 28, 25, 0, 117],
        [426, 47, 31, 0, 102],
        [448, 42, 25, 0, 90],
        [455, 0, 0, 0, 81],
      ],
      0.72,
      24,
    ),
  ];
  const thread: BufferGeometry[] = [],
    satin: BufferGeometry[] = [],
    vest: BufferGeometry[] = [],
    light: BufferGeometry[] = [];
  // Draft the facings flat and wrap them on the fitted coat. The edge cords
  // follow the same pattern so they never cut into the chest or float off it.
  function cloth(x: number, y: number, lift: number, side = 1): P {
    let lo = 0,
      hi = 1;
    for (let i = 0; i < 13; i++) {
      const t = (hi + lo) / 2;
      if (sample(rows, t, 0) < y) lo = t;
      else hi = t;
    }
    const w = sample(rows, lo, 1),
      d = sample(rows, lo, 2);
    return [x, y, sample(rows, lo, 4) + side * (lift + d * max(0.03, 1 - (abs(x) / w) ** (2 / 0.85)) ** (0.85 / 2))];
  }
  function panel(side: number, pattern: number[][], lift: number, out: BufferGeometry[], edge: boolean) {
    const at = (u: number, v: number): P => {
      const a = side === 1 ? u : 1 - u;
      const i = min(pattern.length - 2, Math.floor(v * (pattern.length - 1)));
      const f = v * (pattern.length - 1) - i;
      const [y, x, r] = pattern[i],
        [yy, xx, rr] = pattern[i + 1];
      return cloth(
        side * ((x * (1 - a) + r * a) * (1 - f) + (xx * (1 - a) + rr * a) * f),
        y + (yy - y) * f,
        lift + 6 * sin(a * PI),
      );
    };
    out.push(grid(9, (pattern.length - 1) * 4, at, false));
    if (edge)
      for (const j of [0, 1]) {
        const path = Array.from({ length: (pattern.length - 1) * 4 + 1 }, (_, i) =>
          at(j, i / ((pattern.length - 1) * 4)),
        );
        thread.push(cord(path, j ? 2 : 2.3, 32));
      }
  }
  for (const s of [-1, 1]) {
    panel(
      s,
      [
        [-75, 32, 34],
        [-48, 0, 91],
        [15, 0, 73],
        [130, 0, 65],
        [232, 0, 104],
        [330, 0, 111],
        [382, 0, 72],
      ],
      7,
      vest,
      false,
    );
    panel(
      s,
      [
        [69, 51, 52],
        [150, 46, 86],
        [227, 63, 128],
        [308, 81, 171],
        [365, 90, 203],
        [359, 89, 139],
        [382, 82, 155],
        [422, 65, 110],
        [445, 60, 75],
      ],
      18,
      satin,
      true,
    );
    panel(
      s,
      [
        [247, 0, 1],
        [358, 0, 71],
        [422, 0, 65],
      ],
      13,
      white,
      false,
    );
    panel(
      s,
      [
        [382, 51, 54],
        [438, 26, 87],
        [464, 48, 76],
      ],
      29,
      white,
      false,
    );
    thread.push(
      cord(
        [
          [s * 66, 401, 117],
          [s * 45, 387, 135],
          [s * 18, 390, 145],
          [s * 3, 420, 140],
        ],
        2.2,
      ),
    );
    const seam: P[] = [
      [s * 75, 434, 0],
      [s * 174, 383, 0],
      [s * 135, 266, 0],
      [s * 81, 122, 0],
      [s * 65, 31, 0],
    ];
    const path = Array.from({ length: 45 }, (_, i): P => {
      const x = sample(seam, i / 44, 0),
        y = sample(seam, i / 44, 1);
      return cloth(x, y, 1, -1);
    });
    thread.push(cord(path, 1.7, 44));
    light.push(oval(10, 10, 6).translate(s * 65, 31, -87));
  }
  thread.push(
    cord(
      [
        [0, 440, -76],
        [0, 387, -106],
        [0, 316, -124],
        [0, 235, -117],
        [0, 106, -92],
        [0, 30, -96],
      ],
      1.9,
    ),
  );
  thread.push(
    cord(
      [
        [-85, -48, 98],
        [-34, -75, 99],
        [0, -48, 113],
        [34, -75, 99],
        [85, -48, 98],
      ],
      2.3,
    ),
  );
  for (const y of [-30, 28, 86, 144, 202]) light.push(oval(8.6, 8.6, 6).translate(...cloth(0, y, 12)));
  thread.push(
    cord(
      [
        [0, 142, 145],
        [38, 111, 127],
        [81, 116, 108],
        [111, 158, 104],
      ],
      2.6,
    ),
  );
  white.push(
    stroke(
      [
        [154, 279, 132, 0, 0],
        [169, 289, 122, 9, 6],
        [182, 296, 109, 13, 5],
        [201, 316, 92, 0, 0],
      ],
      8,
      15,
    ),
  );
  thread.push(
    cord(
      [
        [151, 275, 134],
        [177, 283, 115],
        [199, 291, 92],
      ],
      3,
    ),
  );
  light.push(oval(11, 13, 8).translate(0, 407, 146));
  suit.sew(
    waist,
    ...shade(Ink.Coat, ...dark),
    ...shade(Ink.Linen, ...white),
    ...shade(Ink.Satin, ...satin),
    ...shade(Ink.Vest, ...vest),
    ...shade(Ink.Trim, ...thread),
    ...shade(Ink.Hot, ...light),
  );
}

function train(hips: Group, suit: Suit, s: number) {
  const coat = pivot(hips, s * 75, 0, -56);
  const rows = [
    [-543, 0, 0, 2, -155],
    [-480, 25, 7, 19, -132],
    [-384, 61, 20, 47, -104],
    [-266, 94, 33, 42, -75],
    [-146, 97, 42, 35, -46],
    [-56, 85, 49, 7, -23],
    [33, 59, 36, -7, 0],
    [52, 0, 0, -4, 0],
  ];
  const panel = loft(rows, 0.81, 28).rotateY(-0.24);
  const edge = [-1, 1].map((side) =>
    cord(
      Array.from({ length: 24 }, (_, i): P => {
        const u = 0.03 + (i * 0.85) / 23;
        return [sample(rows, u, 3) + side * sample(rows, u, 1), sample(rows, u, 0), sample(rows, u, 4)];
      }),
      2.8,
      25,
    ).rotateY(-0.24),
  );
  suit.sew(coat, ...shade(Ink.Coat, panel), ...shade(Ink.Trim, ...edge));
  coat.scale.x = s;
  const leg = pivot(hips, 74 * s, -15, 0);
  const trouser = loft(
    [
      [-841, 0, 0, -49, 2],
      [-758, 19, 24, -42, 0],
      [-609, 35, 46, -26, -2],
      [-439, 47, 59, -10, 9],
      [-363, 55, 63, -8, 13],
      [-211, 70, 80, 1, 7],
      [-82, 80, 90, 3, 0],
      [-6, 75, 82, 1, 0],
      [43, 36, 40, -9, 0],
      [48, 0, 0],
    ],
    0.87,
    30,
  );
  suit.sew(
    leg,
    ...shade(Ink.Coat, trouser),
    ...shade(
      Ink.Trim,
      cord(
        [
          [72, -63, 14],
          [62, -240, 29],
          [38, -407, 25],
          [12, -604, 8],
          [-23, -763, 4],
        ],
        2.8,
      ),
    ),
  );
  leg.scale.x = s;
  return { coat, leg, s };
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

// One continuous sleeve from the shoulder crown to the linen cuff. Transport a
// section frame down a rounded elbow instead of hinging two rigid shell pieces.
function sleeve(waist: Group, suit: Suit, side: number) {
  const n = 22,
    m = 34;
  const shape = grid(n, m, () => [0, 0, 0]);
  const recalculate = ringNormals(shape, n, m);
  const vertices = shape.getAttribute('position');
  const bands = new Float32Array(n * (m + 1));
  for (let j = 0; j <= m; j++) {
    const ink = j >= 31 ? Ink.Linen : j === 29 || j === 30 ? Ink.Trim : Ink.Coat;
    bands.fill(ink, n * j, n * (j + 1));
  }
  shape.setAttribute('ink', new BufferAttribute(bands, 1));
  // These vertices move outside their initial bounds as soon as a hand lifts.
  suit.draw(waist, shape).frustumCulled = false;
  suit.masks[suit.masks.length - 1].frustumCulled = false;
  const shoulder = new Vector3(side * 205, 335, 0),
    elbow = new Vector3(),
    wrist = new Vector3();
  const axis = new Vector3(),
    a = new Vector3(),
    b = new Vector3(),
    up = new Vector3();
  const x = new Vector3(),
    z = new Vector3(),
    pos = new Vector3(),
    basis = new Matrix4();
  const hand = pivot(waist);
  const button = pivot(waist);
  suit.sew(button, ...shade(Ink.Hot, oval(7, 7, 7, 12)));
  const fingers: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const d = 1.5 - i,
      l = [139, 146, 138, 119][i];
    fingers.push(
      loft(
        [
          [46, 0, 0],
          [56, 12, 15],
          [85, 11.7, 14, 0, 2],
          [l - 15, 10, 11, 0, 13],
          [l - 5, 8, 8, 0, 18],
          [l, 0, 0, 0, 21],
        ],
        0.84,
        12,
        2,
      )
        .rotateZ(-0.045 * d)
        .translate(18 * d, 0, 0),
    );
  }
  fingers.push(
    loft(
      [
        [-9, 0, 0],
        [0, 29, 20],
        [31, 38, 24],
        [59, 42, 21],
        [75, 37, 16],
        [82, 0, 0],
      ],
      0.72,
      20,
    ),
    stroke(
      [
        [16, 12, 4, 0, 0],
        [30, 30, 13, 15, 14],
        [50, 52, 17, 13, 12],
        [61, 74, 19, 10, 10],
        [63, 83, 21, 0, 0],
      ],
      12,
      16,
    ),
  );
  suit.sew(hand, ...shade(Ink.Glove, ...fingers), ...shade(Ink.Linen, oval(40, 19, 40, 18).translate(0, -3, 0)));
  hand.scale.x = -side;
  const cuff = [49, 49, 42, 41, 40, 39];
  function pose(
    ex: number,
    ey: number,
    ez: number,
    wx: number,
    wy: number,
    wz: number,
    dx: number,
    dy: number,
    dz: number,
    px: number,
    py: number,
    pz: number,
  ) {
    elbow.set(ex, ey, ez);
    wrist.set(wx, wy, wz);
    a.subVectors(elbow, shoulder);
    b.subVectors(wrist, elbow);
    x.set(1, 0, 0);
    for (let j = 0; j <= m; j++) {
      // Quadratic fillet across the central third of the sleeve.
      const t = (j - 5) / (m - 5),
        k = clamp((t - 0.32) / 0.36);
      const lower = t < 0.32 ? 0 : t > 0.68 ? 2 * t - 1 : 0.36 * k * k;
      const upper = 2 * t - lower;
      pos.copy(shoulder).addScaledVector(a, max(0, upper)).addScaledVector(b, lower);
      axis.lerpVectors(a, b, k).normalize();
      if (j < 5) pos.addScaledVector(axis, -69 * cos((j * PI) / 10));
      x.addScaledVector(axis, -x.dot(axis)).normalize();
      z.crossVectors(x, axis);
      let r = j < 5 ? 72 * sin((j * PI) / 10) : 72 - 20 * ease(t * 2.18) - 6 * ease((t - 0.57) * 2);
      if (j >= 29) r = cuff[j - 29];
      for (let i = 0; i < n; i++) {
        const u = r * sin((tau * i) / n),
          v = r * cos((tau * i) / n);
        vertices.setXYZ(j * n + i, pos.x + u * x.x + v * z.x, pos.y + u * x.y + v * z.y, pos.z + u * x.z + v * z.z);
      }
    }
    vertices.needsUpdate = true;
    recalculate();
    button.position.copy(wrist).addScaledVector(axis, -31);
    button.position.addScaledVector(z, -side * 40);
    hand.position.copy(wrist);
    up.set(dx, dy, dz).normalize();
    z.set(px, py, pz);
    x.crossVectors(up, z).normalize();
    z.crossVectors(x, up);
    hand.quaternion.setFromRotationMatrix(basis.makeBasis(x, up, z));
  }
  return { pose, side };
}

function invitation(base: Group, suit: Suit) {
  const card = pivot(base);
  // A brass calling card with a raised four-ray seal.
  const frame = loft(
    [
      [-60, 0, 0],
      [-60, 74, 5],
      [-56, 84, 6],
      [-48, 89, 6],
      [-37, 90, 6],
      [37, 90, 6],
      [48, 89, 6],
      [56, 84, 6],
      [60, 74, 5],
      [60, 0, 0],
    ],
    0.33,
    28,
    1,
  );
  const border = cord(
    [
      [-74, -49, 7],
      [0, -49, 7],
      [73, -49, 7],
      [82, -40, 7],
      [82, 40, 7],
      [72, 49, 7],
      [0, 49, 7],
      [-72, 49, 7],
      [-82, 40, 7],
      [-82, -40, 7],
      [-74, -49, 7],
    ],
    2.7,
    50,
  );
  const seal = grid(44, 3, (v, u) => [
    32 * sin(v * tau) ** 3 * sin(u * PI),
    7 + u * 8,
    36 * cos(v * tau) ** 3 * sin(u * PI),
  ]).rotateX(PI / 2);
  suit.sew(card, ...shade(Ink.Vest, frame), ...shade(Ink.Token, border), ...shade(Ink.Hot, seal));
  const light = glow(TONE.amber, 348);
  light.renderOrder = 4;
  light.position.z = 18;
  card.add(light);
  return { card, light };
}

export function lucius(): Candidate {
  const root = new Group(),
    rig = pivot(root);
  rig.scale.setScalar(0.001);
  const suit = projection(),
    u = suit.uniforms;
  const projector = emitter(rig);
  const hips = pivot(rig, 0, 924),
    waist = pivot(hips);
  tailor(waist, suit);
  const { head, details, aura } = portrait(waist, suit);
  const legs = [train(hips, suit, -1), train(hips, suit, 1)];
  const arms = [sleeve(waist, suit, -1), sleeve(waist, suit, 1)];
  const { card, light } = invitation(waist, suit);
  const yaw = new Follow(),
    pitch = new Follow(),
    words = new Follow(0, 0.067);
  const curl = new Spring(0, 161, 12),
    trailing = new Spring(0, 65, 11);
  let first = true,
    approvedAt = 0,
    wasApproved = false,
    askingAt = 0,
    wasAsking = false;
  return {
    root,
    update(frame) {
      const { weight: w, night, presence, travel, look, reduced } = frame;
      const { listening: listen, thinking: think, speaking: say, 'needs-you': ask, approved: yes, unbound: off } = w;
      const live = 1 - off;
      const t = reduced ? 0 : frame.time,
        dt = reduced ? 0 : frame.dt,
        beat = reduced ? 0 : frame.beat;
      const v = words.to(reduced ? say * 0.54 : frame.voice, dt);
      const x = yaw.to(look.yaw * live, dt),
        y = pitch.to(look.pitch * live, dt);
      const drift = reduced ? 0 : tanh(travel.x),
        rush = reduced ? 0 : tanh(travel.z);
      const speed = reduced ? 0 : tanh(Math.hypot(travel.x, travel.y, travel.z) * 1.74);
      const swing = trailing.to(drift, dt);
      const breath = sin(t * 1.93) * live;
      if (!wasAsking && frame.mood === 'needs-you') askingAt = frame.time;
      wasAsking = frame.mood === 'needs-you';
      if (!wasApproved && frame.mood === 'approved') approvedAt = frame.time;
      wasApproved = frame.mood === 'approved';
      // Shift the weight back, then step through and settle. Approval reverses
      // that rhythm, lifting the chin before the hand reaches the heart.
      const stepTime = !dt || !wasAsking ? 1 : frame.time - askingAt;
      const bowTime = !dt || !wasApproved ? 1 : frame.time - approvedAt;
      const preload = ask * ease(stepTime / 0.09) * (1 - ease((stepTime - 0.105) / 0.125));
      const step = ask * ease((stepTime - 0.09) / 0.23) * (1.24 - 0.24 * ease((stepTime - 0.32) / 0.31));
      const bow = yes * (-0.135 + 0.74 * ease((bowTime - 0.095) / 0.235) - 0.17 * ease((bowTime - 0.33) / 0.4));
      const stroke = think * sin(t * 3.7);
      const lift = curl.to(0.16 * yes + 0.14 * v + 0.08 * beat + 0.044 * ask, dt);
      // A hologram has no shadow of its own, including its depth-only prepass.
      if (first) {
        for (let i = 0; i < suit.masks.length; i++) suit.masks[i].castShadow = false;
        first = false;
      }
      root.visible = presence > 0.002;
      root.getWorldPosition(u.origin.value);
      u.time.value = t;
      u.cut.value = (1 - presence) * 2.21 - 0.21;
      u.night.value = night;
      u.speed.value = speed;
      u.yes.value = yes;
      u.voice.value = v;
      u.power.value = live;
      u.sweep.value = 0.12 + min(2.1, bowTime * 2.51);
      projector.base.scale.setScalar(max(0.001, ease(presence * 4)));
      projector.u.time.value = t;
      projector.u.power.value = (0.25 + 0.75 * live) * presence * (0.93 + 0.47 * night + 0.28 * speed);
      projector.u.spread.value = 0.11 + 0.89 * live;
      projector.fan.visible = ask > 0.01;
      projector.fan.scale.set(ask, ask, ask);
      projector.fan.rotation.set(0.59, 0.35 * x, 0.21, 'YXZ');
      projector.fan.position.y = 37;
      projector.shaft.scale.y = 0.14 + 0.86 * live;
      projector.lamp.material.opacity = presence * (0.16 + 0.72 * live + 0.12 * beat);
      projector.filament.emissiveIntensity = 0.12 + live * 1.91;
      hips.visible = live > 0.002;
      hips.position.set(0, 43 + 5 * breath + 881 * live ** 0.55, step * 87 - 88 * preload - 161 * bow);
      hips.rotation.y = 0.35 * x;
      hips.scale.setScalar(max(0.001, live ** 0.55));
      waist.rotation.set(
        bow + 0.126 * listen + 0.042 * think + 0.053 * step - 0.12 * preload + 0.069 * rush * (1 - yes),
        0.16 * x - 0.193 * ask + 0.052 * say * sin(t * 2.7),
        -0.076 * drift + 0.046 * listen - 0.053 * think + 0.013 * breath,
        'YXZ',
      );
      head.rotation.set(
        0.92 * y + 0.11 * yes + 0.035 * listen - 0.096 * think + 0.063 * beat - 0.078 * v,
        0.49 * x + 0.193 * ask + 0.137 * listen - 0.163 * think,
        0.21 * listen - 0.191 * think + 0.068 * ask + 0.026 * breath,
        'YXZ',
      );
      const blink = reduced ? 0 : max(0, 1 - abs(((t + 1.6) % 4.71) - 2.18) * 12);
      const shown = ease((presence - 0.25) * 5) * live;
      aura.material.opacity = (0.16 + 0.22 * night + 0.09 * v) * shown;
      for (let i = 0; i < 2; i++) {
        const { eye, brow, moustache, s, haze } = details[i];
        eye.scale.set(
          1 + 0.27 * yes + 0.19 * think,
          (1 + 0.21 * listen - 0.72 * yes - 0.47 * think + s * 0.25 * think) * (1 - 0.91 * blink),
          1,
        );
        eye.position.set(s * 55 + 11 * x, 149 - 11 * y + 6 * listen - 4 * yes, 135);
        brow.rotation.z = s * (0.07 + 0.23 * listen - 0.24 * think + 0.05 * v);
        brow.position.y = 198 + 9 * listen + think * (s * 9 - 7) + 8 * beat;
        moustache.rotation.z = s * (lift + 0.05 * stroke + 0.018 * breath);
        moustache.position.y = 78 + 8 * v + 3 * stroke;
        haze.material.opacity = shown * (0.19 + 0.12 * night + 0.09 * v);
        const { leg, coat } = legs[i];
        leg.rotation.x = -(s < 0 ? 0.29 : -0.17) * step + 0.074 * rush;
        leg.rotation.z = -0.08 * drift + (0.018 + 0.091 * step) * s;
        coat.rotation.set(
          0.06 + 0.105 * rush + 0.04 * speed + 0.028 * sin(t * 2 + s),
          -0.09 * s - 0.17 * swing,
          0.032 * s - 0.19 * swing + 0.026 * s * breath,
        );
        const right = i === 0;
        const ear = right ? listen : 0,
          chin = right ? 0 : think,
          offer = right ? ask : 0,
          heart = right ? yes : 0;
        const rest = 1 - ear - chin - offer - heart - say;
        const phase = sin(4.1 * t + s * 1.6);
        const speak = v * 0.75 + say * (0.18 + 0.16 * phase);
        const around = rest * (1 - rest);
        // Clear the hip on the way from the small of the back to the front.
        arms[i].pose(
          s * (283 * rest + 354 * ear + 339 * chin + 294 * offer + 306 * heart + 319 * say + 323 * around),
          70 * rest + 221 * ear + 128 * chin + 162 * offer + 43 * heart + 108 * say + 61 * speak,
          -111 * rest + 42 * ear + 184 * chin + 94 * offer + 76 * heart + 83 * say,
          s * (83 * rest + 245 * ear + 138 * chin + 277 * offer + 87 * heart + 323 * say + 36 * speak + 663 * around) +
            18 * stroke,
          (-16 + s * 29) * rest +
            (488 + 17 * beat) * ear +
            467 * chin +
            8 * stroke +
            (306 + 14 * beat) * offer +
            201 * heart +
            (192 - 39 * s) * say +
            106 * speak,
          (-229 + s * 26) * rest + 44 * ear + 224 * chin + 176 * offer + 199 * heart + 212 * say + 232 * around,
          -s * (rest + 0.23 * ear + 0.68 * chin + 0.87 * heart) + s * (0.23 * offer + 0.61 * say),
          -0.19 * rest + ear + 0.91 * chin + 0.07 * offer + 0.63 * heart + (0.36 - 0.21 * s) * say + 0.37 * speak,
          -0.2 * rest - 0.21 * ear - 0.46 * chin + offer - 0.03 * heart + 0.67 * say,
          0.82 * ear - 0.24 * chin - s * 0.24 * say,
          -0.18 * rest + 0.1 * ear + offer + 0.6 * say,
          rest + 0.66 * ear - chin - heart + 0.45 * say,
        );
      }
      card.visible = ask > 0.02;
      card.scale.setScalar(max(0.001, 1.14 * ease((step - 0.18) * 1.19)));
      card.position.set(-303, 427 + 7 * sin(t * 3) + 14 * beat - 52 * preload, 244 + 16 * step);
      card.rotation.set(-0.15, 0.365 + 0.1 * sin(t * 1.94), 0.08 + 0.1 * beat);
      light.material.opacity = ask * presence * (0.32 + 0.14 * sin(t * 3) + 0.25 * beat);
    },
  };
}
