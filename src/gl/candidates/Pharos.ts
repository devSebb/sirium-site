import {
  AdditiveBlending,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Points,
  Quaternion,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { concreteTexture } from '../world/concrete';
import { Follow, Spring, TONE, finish, glow, glowTexture, type Candidate } from './kit';

// Dimensions below the stage transform are millimetres. +Z out through the lamp.
const { sin, cos, PI, abs, min, max, sqrt, hypot, exp } = Math;
const tau = PI * 2;
const sat = (v: number) => min(1, max(0, v));
const smooth = (v: number) => sat(v) ** 2 * (3 - 2 * sat(v));
const turned = (profile: [number, number][], sides = 64) =>
  new LatheGeometry(
    profile.map((p) => new Vector2(...p)),
    sides,
  );
const lip = (r: number, thickness: number, y: number, n = 64) =>
  new TorusGeometry(r, thickness, 8, n).rotateX(PI / 2).translate(0, y, 0);
const ring = (r: number, d: number, z: number) => new TorusGeometry(r, d, 8, 56).translate(0, 0, z);
const pane = (points: [number, number, number][], width: number, n = 24) =>
  new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), n, width, 8);
const bead = (r: number, x: number, y: number, z: number) => new SphereGeometry(r, 16, 10).translate(x, y, z);

function joint(parent: Group, y = 0, z = 0) {
  const g = new Group();
  parent.add(g);
  g.position.set(0, y, z);
  return g;
}
function batch(parent: Group, material: Material, ...parts: BufferGeometry[]) {
  const geometries = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  parent.add(new Mesh(mergeGeometries(geometries), material));
  for (const g of geometries) g.dispose();
}
function arch(radius: number, wall: number, base: number, z: number, d: number) {
  const s = new Shape();
  s.moveTo(-radius, 0);
  s.lineTo(-radius, wall);
  s.absarc(0, wall, radius, PI, 0, true);
  s.lineTo(radius, 0);
  s.closePath();
  return new ExtrudeGeometry(s, { depth: d, bevelSize: 1.7, bevelThickness: 1.5, bevelSegments: 3, curveSegments: 16 })
    .rotateX(-0.157)
    .translate(0, base, z);
}

// The cone is a carrier for a radial density profile. The ray nearest its
// axis is hottest; axial falloff dissolves it before it reaches the envelope.
// When aimed at the floor it instead ends at the plane of the pool.
function lanternBeam(origin: Group) {
  const shared = {
    toStage: { value: new Matrix4() },
    tint: { value: new Color(TONE.light) },
    level: { value: 1 },
    width: { value: 100 },
    reach: { value: 360 },
    time: { value: 0 },
    land: { value: 0 },
    day: { value: 1 },
  };
  // The outer penumbra and dust fade at the same stage limits as the beam.
  const bounds = /* glsl */ `
    uniform mat4 toStage;
    float envelope(vec3 p) {
      vec3 s=(toStage*vec4(p,1.)).xyz;
      return (1.-smoothstep(555.,598.,length(s.xz)))*
        smoothstep(0.,10.,s.y)*(1.-smoothstep(1795.,1848.,s.y));
    }`;
  const beam = new ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    vertexShader: /* glsl */ `
      uniform float reach,width;
      varying vec3 ray; varying vec3 eye;
      void main(){
        ray=vec3(position.xy*mix(30.,width,position.z),position.z*reach);
        vec4 view=modelViewMatrix*vec4(ray,1.);
        eye=-view.xyz*mat3(modelViewMatrix);
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float level,width,reach,land,day;
      ${bounds}
      varying vec3 ray; varying vec3 eye;
      void main(){
        vec3 d=normalize(eye);
        // Integrate between the two intersections with the closed cone.
        // A cap matters when looking directly into a wide flare.
        float slope=(width-30.)/reach;
        float size=30.+slope*ray.z;
        float A=dot(d.xy,d.xy)-slope*slope*d.z*d.z;
        float B=dot(ray.xy,d.xy)-size*d.z*slope;
        float C=min(0.,dot(ray.xy,ray.xy)-size*size);
        float span=d.z>0.?ray.z/max(.0001,d.z):(reach-ray.z)/max(.0001,-d.z);
        if(A>.00001 || (A<-.00001 && B<0.)){
          float farSide=(B+sqrt(max(0.,B*B-A*C)))/A;
          if(farSide>0.) span=min(span,farSide);
        }
        float a=0.;
        for(int i=0;i<12;i++){
          vec3 q=ray-d*span*((float(i)+.5)/12.);
          float t=clamp(q.z/reach,0.,1.);
          float w=mix(30.,width,t);
          float r2=dot(q.xy,q.xy)/(w*w);
          float edge=1.-smoothstep(mix(.27,.94,land),1.,t);
          a+=(.39*exp(-3.2*r2)+.85*exp(-36.*r2))*edge*(1.-(.5-.38*land)*t)*envelope(q)/w;
        }
        a=min(.94,a*level*span/12.);
        gl_FragColor=vec4(tint,1.);
        #include <colorspace_fragment>
        gl_FragColor*=vec4(vec3(a),(.28+.4*day)*a);
      }`,
  });
  const tube = new CylinderGeometry(1, 1, 1, 48, 1, false).translate(0, 0.5, 0).rotateX(PI / 2);
  const light = new Mesh(tube, beam);
  light.frustumCulled = false;
  origin.add(light);

  const dust = new BufferGeometry(),
    seeds = new Float32Array(3 * 36);
  for (let i = 0; i < 36; i++) {
    const a = i * 2.399963,
      r = 0.8 * sqrt(((i * 17) % 37) / 37);
    seeds[i * 3] = r * cos(a);
    seeds[i * 3 + 1] = r * sin(a);
    seeds[i * 3 + 2] = i / 36;
  }
  dust.setAttribute('position', new Float32BufferAttribute(seeds, 3));
  const motes = new Points(
    dust,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: shared,
      vertexShader: /* glsl */ `
      uniform float width,reach,time;
      ${bounds}
      varying float pulse;
      void main(){
        float t=fract(position.z+time*.126);
        vec2 p=position.xy+vec2(.12*sin(time+t*15.),.08*cos(time*1.4+t*11.));
        vec3 xyz=vec3(p*mix(26.,width,t),reach*t);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(xyz,1.);
        pulse=sin(3.14159*t)*(1.-t*.7)*envelope(xyz);
        gl_PointSize=1.+pulse*2.;
      }`,
      fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float level;
      varying float pulse;
      void main(){
        gl_FragColor=vec4(tint,level*pulse*(1.-smoothstep(.1,.5,length(gl_PointCoord-.5))));
        #include <colorspace_fragment>
      }`,
    }),
  );
  motes.frustumCulled = false;
  origin.add(motes);
  const pool = new Mesh(
    new CircleGeometry(1, 64).rotateX(-PI / 2),
    new ShaderMaterial({
      uniforms: shared,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      vertexShader: /* glsl */ `
      varying vec2 circle;
      void main(){
        circle=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float land,day;
      varying vec2 circle;
      void main(){
        float r=length(circle);
        float edge=1.-smoothstep(.025,.065,abs(r-.73));
        float disc=1.-smoothstep(.62,.94,r);
        float a=exp(-3.8*r*r)+.55*exp(-34.*r*r)+.65*edge+.26*disc;
        gl_FragColor=vec4(tint,1.);
        #include <colorspace_fragment>
        gl_FragColor*=vec4(vec3(a*(1.-smoothstep(.8,1.,r))),day*.72*disc)*land;
      }`,
    }),
  );
  return { shared, pool };
}

export function pharos(): Candidate {
  const root = new Group(),
    stage = joint(root),
    tower = joint(stage),
    head = joint(tower, 543);
  const eye = joint(head, 0, 137),
    wheel = joint(eye),
    source = joint(eye, 0, 106);
  const gold = finish(TONE.gilt, 0.25, 0.72, TONE.brass, 0);
  const brass = finish(TONE.brass, 0.32, 0.64, TONE.brass, 0);
  const bronze = finish(TONE.bronze, 0.34, 0.55);
  const clay = finish(TONE.ceramic, 0.31, 0.05, TONE.ceramic, 0);
  const stone = finish(TONE.travertine, 0.54, 0.04, TONE.travertine, 0);
  const mineral = concreteTexture('stone', 491);
  stone.map = mineral;
  stone.bumpMap = mineral;
  stone.bumpScale = 0.45;
  const glass = finish(TONE.ink, 0.19, 0.35, TONE.light, 0);
  glass.envMapIntensity = 0.52;
  const core = finish(TONE.gilt, 0.2, 0.27, TONE.light);
  const glowGlass = finish(TONE.walnut, 0.21, 0.36, TONE.light);
  const beam = lanternBeam(source);
  stage.add(beam.pool);

  // Bent entasis on the battered stone shaft. Horizontal joints die into
  // the reveal around the arched walnut door.
  const profile: [number, number][] = [
    [0, -27],
    [144, -27],
    [157, -20],
    [161, -6],
    [160, 15],
  ];
  for (let i = 1; i <= 20; i++) {
    const t = i / 20,
      r = 160 - 67 * t + 13 * t * t,
      y = 15 + t * 285;
    if (i % 5 === 0) profile.push([r + 0.4, y - 2], [r - 2, y - 0.5], [r - 2, y + 0.5], [r, y + 1.5]);
    else profile.push([r, y]);
  }
  profile.push([108, 312], [111, 316], [122, 319], [0, 319]);
  batch(tower, stone, turned(profile, 80).rotateY(PI));
  const mouldings = [
    turned([
      [0, -49],
      [118, -49],
      [143, -45],
      [158, -35],
      [167, -21],
      [170, -10],
      [169, -1],
      [164, 3],
      [150, 4],
    ]),
    turned([
      [96, 280],
      [110, 282],
      [115, 286],
      [115, 295],
      [120, 304],
      [137, 316],
      [161, 323],
      [178, 325],
      [182, 330],
      [182, 341],
      [179, 345],
      [0, 345],
    ]),
    arch(37, 68, 18, 147, 12),
  ];
  const rails: BufferGeometry[] = [
    lip(167, 4, -19),
    lip(161, 3, 6),
    lip(111, 3, 282),
    lip(121, 4, 305),
    lip(181, 4, 336),
    lip(172, 3, 390),
    lip(172, 1.7, 367),
    ring(12, 2.4, 0).rotateX(-0.16).translate(0, 155, 136),
  ];
  const recess: BufferGeometry[] = [
    turned([
      [0, -56],
      [111, -56],
      [125, -51],
      [126, -46],
      [0, -46],
    ]),
    turned([
      [0, 344],
      [172, 344],
      [177, 348],
      [176, 353],
      [0, 353],
    ]),
    arch(29, 66, 18, 157, 6),
  ];
  const portal = finish(TONE.walnut, 0.41, 0.15);
  batch(tower, portal, arch(23, 65, 18, 161, 6));
  for (const side of [-1, 1]) {
    rails.push(
      pane(
        [
          [side * 27, 18, 167],
          [side * 27, 84, 156],
          [side * 20, 103, 153],
          [0, 111, 152],
        ],
        2,
      ),
      bead(3.2, side * 6, 55, 163),
    );
  }
  for (let i = 0; i < 14; i++) {
    const a = ((i + 0.5) * tau) / 14;
    rails.push(
      turned(
        [
          [0, 351],
          [4, 351],
          [4, 357],
          [2.5, 361],
          [2.5, 387],
          [4, 389],
          [3, 391],
          [0, 391],
        ],
        10,
      )
        .translate(0, 0, 172)
        .rotateY(a),
    );
    recess.push(
      pane(
        [
          [0, 290, 111],
          [0, 308, 127],
          [0, 318, 150],
          [0, 326, 162],
        ],
        3.4,
        10,
      ).rotateY(a),
    );
  }
  for (let i = 0; i < 7; i++) {
    const a = (i * tau) / 7;
    recess.push(arch(12, 20, 199, 115, 6).rotateY(a));
    rails.push(arch(8, 19, 201, 120, 3).rotateY(a));
  }
  // Maintenance ladder on the sea side, fastened into the stone courses.
  for (const side of [-1, 1]) {
    rails.push(
      pane(
        [
          [side * 21, 10, -151],
          [side * 21, 30, -174],
          [side * 21, 157, -148],
          [side * 21, 279, -129],
          [side * 21, 304, -113],
        ],
        3.1,
      ),
    );
  }
  for (let i = 0; i < 10; i++) {
    const y = 32 + i * 27,
      z = -174 + 0.215 * (y - 30) - 0.00016 * (y - 30) ** 2;
    recess.push(new CylinderGeometry(2.8, 2.8, 47, 10).rotateZ(PI / 2).translate(0, y, z));
  }

  // Swivelling lamp pedestal, two exposed steps in the brass neck.
  recess.push(
    turned([
      [0, 350],
      [78, 351],
      [79, 364],
      [58, 374],
      [56, 488],
      [0, 492],
    ]),
  );
  rails.push(lip(74, 4, 366), lip(57, 3, 381), lip(57, 3, 402));
  batch(tower, clay, ...mouldings);
  batch(tower, bronze, ...recess);
  batch(tower, gold, ...rails);
  batch(tower, core, arch(6, 4, 87, 156, 2), bead(5, 0, 155, 136), lip(177, 1.8, 347));

  // The cupola has a rolled brim, sixteen raised seams and a little spindle.
  const roof = [
    turned(
      [
        [0, 114],
        [192, 114],
        [195, 120],
        [184, 126],
        [174, 138],
        [157, 158],
        [136, 177],
        [113, 191],
        [86, 202],
        [54, 210],
        [23, 214],
        [0, 215],
      ],
      80,
    ),
    turned([
      [0, -117],
      [91, -117],
      [129, -109],
      [155, -99],
      [166, -91],
      [168, -78],
      [164, -73],
      [0, -73],
    ]),
  ];
  const cage: BufferGeometry[] = [
    lip(166, 5, -84),
    lip(172, 4, 87),
    lip(198, 5, 113),
    turned(
      [
        [0, 209],
        [32, 209],
        [36, 214],
        [32, 220],
        [17, 225],
        [11, 236],
        [8, 262],
        [0, 267],
      ],
      32,
    ),
    bead(15, 0, 255, 0),
    lip(26, 3, 220),
    turned(
      [
        [0, 262],
        [8, 263],
        [7, 270],
        [0, 292],
      ],
      24,
    ),
  ];
  const bars: BufferGeometry[] = [
    turned([
      [0, 82],
      [166, 82],
      [175, 89],
      [176, 99],
      [196, 104],
      [201, 109],
      [198, 115],
      [0, 115],
    ]),
    lip(165, 4, -72),
    lip(158, 4, 75),
  ];
  for (let i = 0; i < 16; i++) {
    const a = (i * tau) / 16;
    cage.push(
      pane(
        [
          [0, 118, 192],
          [0, 138, 174],
          [0, 177, 136],
          [0, 202, 86],
          [0, 214, 23],
        ],
        2.7,
        18,
      ).rotateY(a),
    );
    if (i >= 2 && i <= 14) {
      bars.push(
        turned(
          [
            [0, -76],
            [8, -76],
            [8, -65],
            [5, -59],
            [5, 65],
            [9, 77],
            [8, 85],
            [0, 85],
          ],
          12,
        )
          .translate(0, 0, 155)
          .rotateY(a),
      );
      cage.push(
        pane(
          [
            [0, -65, 160],
            [0, 0, 160],
            [0, 75, 160],
          ],
          2.4,
          4,
        ).rotateY(a),
      );
    }
  }
  batch(head, clay, ...roof);
  batch(head, gold, ...cage);
  batch(head, bronze, ...bars);
  batch(
    head,
    glass,
    turned(
      [
        [0, -81],
        [148, -81],
        [155, -66],
        [155, 71],
        [149, 86],
        [0, 86],
      ],
      80,
    ),
  );
  const panes = [],
    filaments: BufferGeometry[] = [];
  for (let i = 2; i < 14; i++) {
    const a = ((i + 0.5) * tau) / 16;
    panes.push(new LatheGeometry([new Vector2(155.5, -59), new Vector2(155.5, 67)], 8, a - 0.145, 0.29));
    filaments.push(
      pane(
        [
          [0, -44, 156],
          [0, 0, 156],
          [0, 51, 156],
        ],
        1.65,
        4,
      ).rotateY(a),
    );
  }
  batch(head, glowGlass, ...panes);
  batch(head, core, ...filaments, lip(155.8, 2.25, -56), lip(155.8, 2.25, 63), lip(12, 2.5, 235));

  // Concentric bevels share a centre of curvature with the hinged shutters.
  const housing = turned([
    [0, -38],
    [78, -33],
    [97, -17],
    [105, 0],
    [104, 15],
    [98, 25],
    [86, 31],
    [0, 31],
  ]).rotateX(PI / 2);
  batch(eye, bronze, housing, ring(100, 4, 19));
  batch(eye, gold, ring(99, 5, 22), ring(94, 3, 30), ring(102, 2, 12));
  batch(wheel, glass, new SphereGeometry(96, 64, 28, 0, tau, 0, 1.24).rotateX(PI / 2));
  const prisms: BufferGeometry[] = [],
    brights: BufferGeometry[] = [];
  for (let j = 0; j < 5; j++) {
    const r = 34 + j * 13,
      z = sqrt(96 * 96 - r * r);
    prisms.push(ring(r, 4, z));
    brights.push(ring(r - 2, 1.3, z + 4));
  }
  for (let j = 0; j < 3; j++) {
    const a = (j * tau) / 3;
    brights.push(bead(5, 70 * cos(a), 70 * sin(a), 69));
  }
  batch(wheel, glowGlass, ...prisms);
  batch(wheel, core, ...brights, new SphereGeometry(1, 40, 20).scale(31, 31, 11).translate(0, 0, 92));
  const shutters = [0, PI].map((angle) => {
    const lid = joint(eye);
    lid.rotation.order = 'ZXY';
    lid.rotation.z = angle;
    batch(lid, brass, new SphereGeometry(103, 24, 48, PI / 2, 1.28).rotateZ(PI / 2));
    batch(lid, gold, new TorusGeometry(103, 3, 8, 48, PI).rotateX(PI / 2));
    return lid;
  });
  const halo = glow(TONE.light, 310),
    spill = glow(TONE.light, 455);
  source.add(halo);
  head.add(spill);

  // A little drafting compass in each of three directions. Each bone's Y
  // axis runs from its socket to its distal pin. The shoe stays vertical.
  const legs = [1.01, -1.01, PI].map((angle) => {
    const upper = joint(stage),
      lower = joint(stage),
      shoe = joint(stage);
    batch(
      upper,
      brass,
      turned(
        [
          [0, -12],
          [18, -9],
          [24, 0],
          [23, 21],
          [17, 33],
          [12, 72],
          [10, 177],
          [15, 204],
          [0, 210],
        ],
        28,
      ),
    );
    batch(
      upper,
      clay,
      turned(
        [
          [16, 34],
          [20, 38],
          [21, 48],
          [19, 65],
          [13, 113],
          [11, 121],
          [10, 122],
        ],
        28,
      ),
    );
    batch(upper, gold, lip(19, 2.4, 36, 24), lip(12, 2, 118, 24), lip(12, 2, 183, 24));
    batch(
      lower,
      bronze,
      bead(24, 0, 0, 0),
      turned(
        [
          [0, 0],
          [16, 0],
          [15, 38],
          [8, 140],
          [6, 216],
          [0, 222],
        ],
        24,
      ),
    );
    batch(
      lower,
      gold,
      turned(
        [
          [11, 17],
          [16, 20],
          [17, 33],
          [15, 49],
          [10, 144],
          [8, 202],
          [0, 211],
        ],
        28,
      ),
      lip(15, 2, 24, 24),
      lip(9, 1.8, 159, 24),
      lip(23, 2.3, 0, 24),
    );
    batch(
      lower,
      clay,
      turned(
        [
          [9, 61],
          [15, 63],
          [14, 79],
          [10, 120],
          [9, 123],
        ],
        24,
      ),
    );
    batch(
      shoe,
      brass,
      turned(
        [
          [0, 0],
          [4, 0],
          [8, 4],
          [17, 17],
          [18, 24],
          [16, 29],
          [11, 34],
          [10, 44],
          [0, 46],
        ],
        24,
      ),
    );
    batch(shoe, gold, lip(17, 2.4, 24, 20), lip(11, 2, 39, 20));
    const radial = new Vector3(sin(angle), 0, cos(angle));
    const home = radial.clone().multiplyScalar(257);
    const contact = new Mesh(
      new CircleGeometry(51, 24).rotateX(-PI / 2),
      new MeshBasicMaterial({
        map: glowTexture(),
        transparent: true,
        depthWrite: false,
        color: TONE.graphite,
      }),
    );
    stage.add(contact);
    return { upper, lower, shoe, contact, radial, home, foot: home.clone(), from: home.clone(), to: home.clone() };
  });
  const up = new Vector3(0, 1, 0),
    hip = new Vector3(),
    knee = new Vector3(),
    ankle = new Vector3();
  const vertical = new Vector3(),
    across = new Vector3();
  const homeFold = new Vector3(),
    axis = new Vector3(),
    pole = new Vector3(),
    move = new Vector3(),
    target = new Vector3();
  const goldLight = new Color(TONE.light),
    amber = new Color(TONE.amber),
    mint = new Color(TONE.mint);
  const yaw = new Follow(0, 0.085),
    pitch = new Follow(0, 0.09),
    bob = new Spring(0, 190, 17);
  const forward = new Spring(0, 115, 14),
    turn = new Spring(0, 130, 17);
  let stepping = -1,
    stride = 0,
    spin = 0,
    previous = '',
    elapsed = 0;
  const optic = new Vector3(),
    aim = new Vector3(),
    orientation = new Quaternion();
  return {
    root,
    update(f) {
      const { weight: w, presence: p, reduced, night, travel } = f;
      const {
        idle,
        listening: ear,
        thinking: think,
        speaking: talk,
        approved: yes,
        unbound: off,
        'needs-you': ask,
      } = w;
      const t = reduced ? 0 : f.time,
        dt = reduced ? 0 : f.dt,
        beat = reduced ? 0 : f.beat,
        v = reduced ? 0.58 * talk : f.voice;
      const active = 1 - off;
      if (previous !== f.mood) {
        elapsed = 0;
        previous = f.mood;
      }
      elapsed = dt > 0 ? elapsed + dt : 10;
      const emerge = smooth(p * 1.35);
      stage.scale.setScalar(0.001 * max(0.001, emerge));
      stage.visible = p > 0.001;
      const fold = max(off, 1 - smooth((p - 0.25) / 0.75));
      const speed = reduced ? 0 : hypot(travel.x, travel.z);
      const walk = sat(speed * 3) * active;
      const vx = reduced ? 0 : travel.x * min(1, 0.74 / max(0.001, speed)) * active;
      const vz = reduced ? 0 : travel.z * min(1, 0.74 / max(0.001, speed)) * active;
      move.set(vx * dt * 1000, 0, vz * dt * 1000);
      const x = yaw.to(f.look.yaw * active, dt),
        y = pitch.to(f.look.pitch * active, dt);
      const rise = sin(1.85 * t),
        sway = sin(1.19 * t),
        nod = bob.to(beat * (-23 * ear + 27 * ask + 13 * think) + 22 * v, dt);
      const hop = yes * max(0, 1 - ((elapsed - 0.45) / 0.238) ** 2) * 94;
      const crouch = yes * 35 * (exp(-(((elapsed - 0.15) / 0.08) ** 2)) + exp(-(((elapsed - 0.72) / 0.087) ** 2)));
      // Draw back, then bow over the light. The projected spot stays still.
      const dip = ask * (exp(-(((elapsed - 0.43) / 0.13) ** 2)) - exp(-(((elapsed - 0.135) / 0.078) ** 2)));
      const lean = forward.to(32 * ear + 26 * ask + beat * 12 + 26 * dip - 10 * think, dt);
      tower.position.set(
        17 * sway * idle + 12 * think + vx * 33,
        56 +
          (1 - fold) *
            (263 +
              9 * rise * idle -
              88 * ear +
              20 * think +
              32 * talk +
              27 * yes +
              ask * 10 - 28 * dip +
              nod +
              hop -
              crouch -
              27 * walk),
        lean + vz * 34,
      );
      tower.rotation.set(
        (0.123 * ear + 0.055 * ask + 0.032 * dip - 0.055 * think + 0.04 * v + vz * 0.11) * (1 - fold),
        0.28 * x,
        (-0.043 * sway * idle + 0.055 * ear + 0.044 * v - 0.085 * yes - vx * 0.1) * (1 - fold),
        'YXZ',
      );

      // Move the support points back by the distance travelled. Only the
      // swinging toe is free to change its world-space position.
      let next = -1,
        error = walk > 0 ? 38 : 16;
      const duration = 0.205 - 0.087 * walk;
      for (let i = 0; i < 3; i++) {
        const leg = legs[i];
        leg.foot.sub(move);
        target.copy(leg.home);
        if (i < 2) target.z -= 48 * ask;
        if (!dt) leg.foot.copy(target);
        const miss = target.distanceTo(leg.foot);
        if (miss > error) {
          error = miss;
          next = i;
        }
      }
      if (!dt) stepping = -1;
      if (stepping < 0 && next >= 0 && hop < 1) {
        stepping = next;
        const leg = legs[next];
        leg.from.copy(leg.foot);
        leg.to.copy(leg.home);
        leg.to.x += vx * duration * 2100;
        leg.to.z += vz * duration * 2100 + (next < 2 ? -48 : 0) * ask;
        stride = 0;
      }
      if (stepping >= 0) {
        const leg = legs[stepping];
        stride = min(1, stride + dt / duration);
        leg.from.sub(move);
        leg.to.sub(move);
        leg.foot.lerpVectors(leg.from, leg.to, smooth(stride));
        if (stride === 1) stepping = -1;
      }

      // Project the outward knee direction onto the hip/ankle plane,
      // then intersect the two circles for the pin between the two bones.
      for (let i = 0; i < 3; i++) {
        const { radial, upper, lower, shoe, contact, foot } = legs[i];
        hip.copy(radial).multiplyScalar(121).applyQuaternion(tower.quaternion).add(tower.position);
        const tap = i === 1 ? think * (17 + 17 * sin(13 * t)) * (1 - walk) : 0;
        // A long hop can interrupt a step. Rein in the trailing foot
        // before the next stride is chosen, including its contact shadow.
        const limit = 545 / max(545, hypot(foot.x, foot.z));
        foot.multiplyScalar(limit);
        shoe.position.lerpVectors(foot, homeFold.copy(radial).multiplyScalar(394), smooth(fold));
        shoe.position.y = hop + tap + (i === stepping ? sin(PI * stride) * 55 : 0);
        contact.position.copy(shoe.position);
        contact.position.y = 3;
        contact.material.opacity = 0.88 * exp(-shoe.position.y / 27);
        ankle.copy(shoe.position);
        ankle.y += 26;
        axis.subVectors(ankle, hip);
        const d = max(1, axis.length());
        axis.multiplyScalar(1 / d);
        pole.copy(radial).addScaledVector(axis, -radial.dot(axis)).normalize();
        const lift = min(1, max(0, (164 - hip.y) / 105));
        pole.x += radial.z * 0.82 * lift;
        pole.z -= radial.x * 0.82 * lift;
        pole.addScaledVector(axis, -pole.dot(axis)).normalize();
        const run = (d * d + 210 * 210 - 222 * 222) / (2 * d);
        const radius = sqrt(max(0, 210 * 210 - run * run));
        knee.copy(hip).addScaledVector(axis, run);
        // If the knee would touch down, swivel it around the hip-to-foot
        // axis instead of shortening the strut or sliding the planted toe.
        if (knee.y + radius * pole.y < 28 && radius > 0) {
          vertical.copy(up).addScaledVector(axis, -axis.y).normalize();
          across.crossVectors(axis, vertical);
          const c = max(-1, min(1, (28 - knee.y) / (radius * max(0.0001, vertical.y))));
          const side = pole.dot(across) < 0 ? -1 : 1;
          pole
            .copy(vertical)
            .multiplyScalar(c)
            .addScaledVector(across, side * sqrt(1 - c * c));
        }
        knee.addScaledVector(pole, radius);
        upper.position.copy(hip);
        lower.position.copy(knee);
        axis.subVectors(knee, hip);
        upper.scale.y = axis.length() / 210;
        upper.quaternion.setFromUnitVectors(up, axis.normalize());
        axis.subVectors(ankle, knee);
        lower.scale.y = axis.length() / 222;
        lower.quaternion.setFromUnitVectors(up, axis.normalize());
      }

      const sweep = 0.85 * sin(0.82 * t) * idle - 0.98 * sin(1.43 * t) * talk;
      const arc = turn.to(0.72 * x + sweep + think * 0.35 + ear * 0.1 - 0.4 * yes + beat * 0.15, dt);
      const look = 0.14 * idle - 0.04 * talk + 0.34 * v - 0.33 * think - 0.15 * ear + 0.25 * ask - 0.16 * yes;
      head.position.set(0, 543 + 31 * ear + 27 * ask + 9 * v - 33 * fold, 54 * ear + 28 * ask);
      head.rotation.set(
        look + 0.44 * y * (1 - ask),
        arc,
        0.32 * ear - 0.13 * think + talk * (0.14 * sin(4 * t) - 0.16) - 0.29 * yes - 0.05 * sway * idle,
        'YXZ',
      );
      // For handoff, aim through a point at the user's feet. Solving in
      // head space keeps the end of the light fixed through a weight shift.
      optic
        .copy(eye.position)
        .applyQuaternion(head.quaternion)
        .add(head.position)
        .applyQuaternion(tower.quaternion)
        .add(tower.position);
      aim
        .set(208 * sin(x), 3, 208 * cos(x))
        .sub(optic)
        .applyQuaternion(orientation.copy(tower.quaternion).invert())
        .applyQuaternion(orientation.copy(head.quaternion).invert());
      const targetPitch = Math.atan2(-aim.y, hypot(aim.x, aim.z));
      // Acquire the floor before the pool fades up, so the landing point
      // does not creep back over the edge of the stone during the bow.
      const locked = smooth(ask / 0.84);
      eye.rotation.set(
        (0.56 * y - 0.87 * think - 0.09 * ear - 0.1 * yes) * (1 - locked) + targetPitch * locked,
        Math.atan2(aim.x, aim.z) * locked,
        0,
        'YXZ',
      );
      if (!dt) spin = 0;
      spin += dt * (think * 8 + idle * 0.3 + talk * 1.7);
      wheel.rotation.z = spin;
      const blink = reduced ? 0 : idle * (1 - walk) * smooth(1 - abs(((t + 0.47) % 5) - 2.75) * 8);
      const open = (1 - blink) * active * (1.16 - 0.73 * ear - 0.21 * think + 0.09 * v);
      shutters[0].rotation.x = shutters[1].rotation.x = -open;

      // The three flashes are one short identifying signal on entry.
      const flash =
        yes *
        (exp(-(((elapsed - 0.2) / 0.056) ** 2)) +
          exp(-(((elapsed - 0.44) / 0.056) ** 2)) +
          exp(-(((elapsed - 0.68) / 0.056) ** 2)));
      const lit = active * emerge * (1 - 0.83 * blink);
      const power = lit * (1 + 0.41 * night + 0.65 * v + 1.65 * flash + 0.25 * beat);
      const tint = core.emissive.copy(goldLight).lerp(amber, ask).lerp(mint, yes);
      core.color.copy(tint).multiplyScalar(0.15 + 0.85 * active);
      core.emissiveIntensity = power * 1.7;
      glowGlass.emissive.copy(tint);
      glowGlass.emissiveIntensity = power * (0.23 - 0.13 * ear);
      glass.emissive.copy(tint);
      glass.emissiveIntensity = 0.01 * power;
      gold.emissiveIntensity = 0.38 * night * active;
      brass.emissiveIntensity = 0.36 * night * active;
      clay.emissiveIntensity = 0.16 * night * active;
      stone.emissiveIntensity = 0.13 * night * active;
      halo.material.color.copy(tint);
      spill.material.color.copy(tint);
      halo.material.opacity = power * (0.54 - 0.26 * ear);
      spill.material.opacity = power * (0.18 + 0.23 * night);
      halo.scale.setScalar(265 + 150 * v + 210 * flash);

      // Evaluate the optical axis in stage space, independent of the host's
      // world transform. Clip at the cylinder wall, ceiling or floor.
      optic
        .copy(source.position)
        .applyQuaternion(eye.quaternion)
        .add(eye.position)
        .applyQuaternion(head.quaternion)
        .add(head.position)
        .applyQuaternion(tower.quaternion)
        .add(tower.position);
      aim
        .set(0, 0, 1)
        .applyQuaternion(eye.quaternion)
        .applyQuaternion(head.quaternion)
        .applyQuaternion(tower.quaternion);
      const a = aim.x ** 2 + aim.z ** 2,
        b = optic.x * aim.x + optic.z * aim.z;
      const wall =
        a < 0.00001
          ? 1e6
          : (-b + sqrt(max(0, b * b + a * (560 ** 2 - optic.x ** 2 - optic.z ** 2)))) / max(0.00001, a);
      const floor = aim.y < -0.001 ? (optic.y - 3) / -aim.y : 1e6;
      const sky = aim.y > 0.001 ? (1810 - optic.y) / aim.y : 1e6;
      const u = beam.shared;
      orientation.copy(tower.quaternion).multiply(head.quaternion).multiply(eye.quaternion);
      u.toStage.value.makeRotationFromQuaternion(orientation).setPosition(optic);
      const range = min(wall, floor, sky, 1900 - 1560 * think);
      const land = smooth((wall - floor) / 90) * smooth((ask - 0.8) / 0.145) * lit;
      u.tint.value.copy(tint);
      u.level.value = power * (1.09 - 1.03 * ear + 0.54 * think + 0.37 * talk + 0.65 * v + 0.96 * ask);
      u.width.value = 129 + 72 * talk + 54 * v - 84 * think + 46 * ask;
      u.time.value = t;
      u.reach.value = max(1, range);
      u.land.value = land;
      u.day.value = 1 - night;
      beam.pool.visible = land > 0.001;
      beam.pool.position.copy(optic).addScaledVector(aim, range);
      beam.pool.position.y = 4;
      // Keep the illuminated oval on the 300 mm stone drum in the hall.
      const poolSize = sat((300 - hypot(beam.pool.position.x, beam.pool.position.z)) / 85);
      beam.pool.scale.set(184 * poolSize, 1, 85 * poolSize);
      beam.pool.rotation.y = Math.atan2(aim.x, aim.z);
    },
  };
}
