import {
  AdditiveBlending, BackSide, BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, ConeGeometry,
  CylinderGeometry, DoubleSide, Float32BufferAttribute, FrontSide, Group, InstancedBufferAttribute, InstancedMesh,
  MathUtils, Matrix4, Mesh, Object3D, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, Vector3,
  type Side,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glow, TONE, type Candidate, type Mood } from '../kit';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';
import { Engraving, Hair, Shade, type Point } from './etch';
import { projection } from './projection';
import { sculpt } from './sculpt';

/**
 * Citadel. A navigator whose gown is a hill town at blue hour.
 *
 * One street does all the work. It leaves the foot of the hill, climbs seven times around the
 * skirt, tightens into the contour lines of the bodice and crosses the shoulder as a stole. A
 * free stair branches from the hip and lands in the offering hand, where the town's smallest
 * building waits. Everything is projected, so the light has a lit side, holes and a far side.
 */

const TURNS = 7;
const FOOT = .2, WAIST = 1.015;
const smooth = MathUtils.smoothstep;
const random = (n: number) => {
  const q = sin(n * 127.1 + 11.7) * 43758.5453;
  return q - Math.floor(q);
};

/* ---- the hill ---------------------------------------------------------------------------- */

const streetY = (s: number) => FOOT + (WAIST - FOOT) * (1 - Math.max(0, 1 - s / TURNS) ** 1.35);
const gown = [
  [.1, .482], [.2, .458], [.3, .368], [.44, .281], [.6, .222], [.76, .188], [.88, .167], [.96, .134], [1.02, .108], [1.1, .1],
];
function girth(y: number) {
  let i = 0;
  while (i < gown.length - 2 && y > gown[i + 1][0]) i++;
  const [a, b] = [gown[i], gown[i + 1]];
  return MathUtils.lerp(a[1], b[1], limit((y - a[0]) / (b[0] - a[0])));
}
/** The outline of the gown at one height. Its folds are the ridges of the hillside. */
function slope(theta: number, y: number, out: Vector3, inset = 0) {
  const low = limit((1 - y) / .8);
  const w = girth(y) * (1 + low * .088 * cos(5 * theta + 1.1 + 2.1 * low)) - inset;
  return out.set(-.05 * low * low + sin(theta) * w, y, -.04 * low * low + cos(theta) * w * .87);
}

/** Street and retaining wall in one winding section. The wall carries an arcade. */
function hillside() {
  const cols = 150, position: number[] = [], wall: number[] = [], course: number[] = [], index: number[] = [];
  const p = new Vector3(), last = new Vector3();
  for (let n = -1; n < TURNS; n++) {
    const height = n < 0 ? .1 : streetY(n + 1.5) - streetY(n + .5);
    const bay = n < 0 ? .034 : Math.max(.013, height * .4);
    let arc = 0;
    const start = position.length / 3;
    for (let i = 0; i <= cols; i++) {
      const theta = 2 * pi * i / cols, s = n + i / cols;
      const top = streetY(Math.max(0, s + 1)), bottom = n < 0 ? FOOT - .05 : streetY(s);
      slope(theta, top, p);
      if (i) arc += Math.hypot(p.x - last.x, p.z - last.z);
      last.copy(p);
      // Outer kerb, inner kerb, foot of the wall, then the cornice.
      const kerb = new Vector3();
      if (n < 0) kerb.copy(p).setY(bottom);
      else slope(theta, bottom, kerb);
      const rows: [Vector3, number, number][] = [
        [kerb, 0, 0], [new Vector3(p.x, bottom, p.z), 1, 0],
        [new Vector3(p.x, bottom, p.z), 0, 1], [new Vector3(p.x, top, p.z), 1, 1],
      ];
      for (const [q, v, kind] of rows) {
        position.push(q.x, q.y, q.z);
        wall.push(arc / bay, v, bay, Math.max(.001, top - bottom));
        course.push(s + v * kind, kind);
      }
      if (i === cols) continue;
      const a = start + i * 4;
      for (const r of [0, 2]) index.push(a + r, a + r + 4, a + r + 5, a + r, a + r + 5, a + r + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('wall', new Float32BufferAttribute(wall, 4));
  g.setAttribute('course', new Float32BufferAttribute(course, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/* ---- the sitter -------------------------------------------------------------------------- */

const trunkRows: Section[] = [
  [.955, .124, .104, -.004], [.985, .116, .1, -.004], [1.02, .104, .089, -.004], [1.065, .0965, .079, -.003], [1.115, .1015, .081, 0],
  [1.18, .119, .092, .003], [1.24, .134, .1, .004], [1.3, .139, .092, 0], [1.345, .151, .076, -.006],
  [1.378, .142, .062, -.011], [1.394, .104, .052, -.014], [1.407, .064, .049, -.015], [1.424, .046, .046, -.014],
  [1.452, .0405, .043, -.011], [1.50, .0385, .042, -.005], [1.545, .038, .042, .002], [1.565, .03, .03, .004],
];
function trunkShape(p: Vector3) {
  if (p.z > 0) {
    const side = bell((Math.abs(p.x) - .06) / .042);
    p.z += .031 * side * bell((p.y - 1.236) / .052);
    // Collar bones, and the hollow between them.
    p.z += .006 * bell((p.y - 1.388 - .1 * Math.abs(p.x)) / .009) * bell((Math.abs(p.x) - .06) / .045);
    p.z -= .006 * bell(p.x / .016) * bell((p.y - 1.408) / .018);
  } else p.z += .01 * bell(p.x / .025) * bell((p.y - 1.2) / .16);
}

/** A tapering limb of light along a curve, used for fingers, locks and the traced street. */
function reed(points: Vector3[], steps: number, sides: number, width: (t: number) => number, flat = 1,
  facing = new Vector3(0, 0, 1), seed = 0) {
  const curve = new CatmullRomCurve3(points, false, 'centripetal');
  const path = curve.getPoints(steps);
  const face = facing.clone(), across = new Vector3(), tangent = new Vector3();
  const position: number[] = [], strand: number[] = [], normal: number[] = [], index: number[] = [];
  for (let j = 0; j <= steps; j++) {
    const t = j / steps, w = width(t);
    tangent.subVectors(path[Math.min(steps, j + 1)], path[Math.max(0, j - 1)]).normalize();
    across.crossVectors(face, tangent);
    if (across.lengthSq() < 1e-7) across.set(1, 0, 0);
    across.normalize();
    face.crossVectors(tangent, across).normalize();
    for (let i = 0; i < sides; i++) {
      const a = 2 * pi * i / sides, c = cos(a), d = sin(a);
      position.push(path[j].x + w * (c * across.x + flat * d * face.x), path[j].y + w * (c * across.y + flat * d * face.y),
        path[j].z + w * (c * across.z + flat * d * face.z));
      const len = Math.hypot(c * flat, d);
      normal.push((c * flat * across.x + d * face.x) / len, (c * flat * across.y + d * face.y) / len, (c * flat * across.z + d * face.z) / len);
      strand.push(t, i / sides, seed);
      if (j === steps) continue;
      const k = j * sides + i, n = j * sides + (i + 1) % sides;
      index.push(k, n, n + sides, k, n + sides, k + sides);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('strand', new Float32BufferAttribute(strand, 3));
  g.setIndex(index);
  return g;
}
const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
const join = (parts: BufferGeometry[]) => {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
};

/** An open, resting hand. +Y runs to the fingertips and the palm looks along +Z. */
function handGeometry(side: number) {
  const parts = [reed([v3(0, -.03, 0), v3(0, -.004, 0), v3(0, .026, -.001), v3(0, .056, 0), v3(-side * .001, .083, .002)],
    12, 14, t => .0205 + .0165 * smooth(t, .12, .66) - .009 * smooth(t, .86, 1), .43)];
  const lengths = [.064, .073, .068, .052];
  for (let i = 0; i < 4; i++) {
    const x = -side * (1.5 - i) * .0165, l = lengths[i], base = .076 - .004 * Math.abs(i - 1.3);
    const curl = .012 + .005 * i, fan = x * .32;
    parts.push(reed([v3(x * .93, base - .016, 0), v3(x + fan * .3, base + l * .36, curl * .12), v3(x + fan * .7, base + l * .7, curl * .56),
      v3(x + fan, base + l, curl * 1.4)], 9, 8, t => .0083 - .0026 * t - .0052 * smooth(t, .9, 1), .92));
  }
  parts.push(reed([v3(-side * .014, .006, .003), v3(-side * .035, .03, .011), v3(-side * .047, .053, .018), v3(-side * .052, .077, .021)],
    9, 8, t => .0125 - .0052 * t - .0062 * smooth(t, .9, 1), .85));
  return join(parts);
}

/* ---- light ------------------------------------------------------------------------------- */

const PEARL = 'vec3(.83,.9,1.)', GOLD = 'vec3(1.,.56,.19)';
const common = `
  uniform float clock, top, night, voice, listen, think, wait, yes, away, wind, beat;
  uniform mat4 toRig;
`;
const fragmentHead = common + `
  varying vec3 vN, vE, vL;
  varying float vLevel;
  float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  // A drawn line of constant screen weight, with a soft bloom to either side.
  float trace(float q, float w){
    float f=max(1e-4,fwidth(q)), h=abs(fract(q+.5)-.5);
    float lit=1.-smoothstep(w,w+1.3*f,h);
    return mix(lit+.2*exp(-h*h*70.), w*2.6, smoothstep(.25,.7,f));
  }
  float rule(float d, float w){ float f=max(1e-5,fwidth(d)); return 1.-smoothstep(w,w+1.4*f,abs(d)); }
  vec3 signal(vec3 c){ return mix(mix(c,vec3(1.,.43,.055),wait),vec3(.2,1.,.58),yes); }
  // Mother of pearl. The hue slides as the surface turns away.
  vec3 nacre(float facing, float shift){
    return vec3(.79,.8,.86)+.2*cos(6.283*(vec3(.0,.33,.62)+facing*.85+shift));
  }
  void put(vec3 body, float cover, vec3 light){
    float edge=exp(-abs(top-vLevel)*62.);
    // Lights down when the navigator steps away.
    body*=1.-.42*away; light*=1.-.40*away;
    light+=vec3(1.,.8,.52)*edge*1.5;
    gl_FragColor=vec4(body*cover+light, clamp(cover,0.,1.));
    #include <colorspace_fragment>
  }
`;
/** Hill parts share one motion: the skirt swings, and the whole town winds when she is working. */
const swing = `
  vec3 swing(vec3 p){
    float low=clamp((1.-p.y)/.8,0.,1.);
    float a=low*(.045*sin(clock*.7+low*1.9)*wind+.30*think*sin(clock*.85-low*2.4)+.07*beat);
    float r=1.+low*(.020*sin(clock*1.15+3.*atan(p.x,p.z)+3.*low)*wind);
    p.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz*r;
    return p;
  }
`;
const vertexHead = common + 'varying vec3 vN, vE, vL; varying float vLevel;\n' + swing;
const vertexTail = `
  vec4 view=modelViewMatrix*vec4(q,1.);
  vN=normalMatrix*nn; vE=-view.xyz; vL=q;
  vLevel=(toRig*modelMatrix*vec4(q,1.)).y;
  gl_Position=projectionMatrix*view;
`;

export function create(): Candidate {
  const root = new Group(), figure = new Group(), hill = new Group(), torso = new Group(), trunk = new Group();
  const head = new Group(), hold = new Group();
  root.add(figure);
  figure.add(hill, torso, hold);
  torso.position.y = 1;
  torso.add(trunk);
  trunk.position.y = -1;
  trunk.add(head);

  const u = {
    clock: { value: 0 }, top: { value: 2 }, night: { value: 0 }, voice: { value: 0 }, listen: { value: 0 }, think: { value: 0 },
    wait: { value: 0 }, yes: { value: 0 }, away: { value: 0 }, wind: { value: 1 }, beat: { value: 0 }, toRig: { value: new Matrix4() },
  };
  const project = () => { u.toRig.value.copy(root.matrixWorld).invert(); };
  function lightwork(varyings: string, vertex: string, fragment: string, side: Side = FrontSide, more = {}, add = false) {
    return new ShaderMaterial({
      uniforms: { ...u, ...more }, transparent: true, premultipliedAlpha: !add, side, depthWrite: !add,
      ...(add ? { blending: AdditiveBlending } : {}),
      vertexShader: varyings + vertexHead + 'void main(){\n' + vertex + vertexTail + '}',
      fragmentShader: varyings.replace(/attribute [^;]+;/g, '') + fragmentHead + `
        void main(){
          if(vLevel>top) discard;
          vec3 n=normalize(vN), e=normalize(vE);
          if(dot(n,e)<0.) n=-n;
          float facing=clamp(dot(n,e),0.,1.), rim=pow(1.-facing,2.6);
          float key=max(0.,dot(n,normalize(vec3(-.42,.52,.74))));
          float back=max(0.,dot(n,normalize(vec3(.88,.25,-.16))));
          ${fragment}
        }`,
    });
  }
  function show(parent: Object3D, geometry: BufferGeometry, material: ShaderMaterial, order: number) {
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    mesh.onBeforeRender = project;
    parent.add(mesh);
    return mesh;
  }

  /* The retaining walls. Drawn twice, far side first, so the arches open onto a lit interior. */
  const wallVary = 'attribute vec4 wall; attribute vec2 course; varying vec4 vW; varying vec2 vC;\n';
  const wallVertex = 'vec3 q=swing(position), nn=normal; vW=wall; vC=course;';
  const wallLight = (far: boolean) => `
    float bay=vW.z, tall=vW.w, h=vW.y*tall;
    float x=(fract(vW.x)-.5)*bay, id=floor(vW.x);
    float r=bay*.31, spring=tall*.62-r;
    float d=h<spring?abs(x)-r:length(vec2(x,h-spring))-r;
    float isWall=step(.5,vC.y);
    float inside=(1.-smoothstep(-.0005,.0009,d))*isWall;
    float room=hash(vec2(id,floor(vC.x)*7.));
    float awake=.45+.55*smoothstep(.25,.75,sin(clock*(.18+.2*room)+room*41.)*.5+.5);
    awake*=mix(1.,.10,away)*mix(1.,.42,wait);
    float lamp=exp(-h/tall*2.3)*(.5+.8*room)*awake;
    float drawn=rule(d,.0006)*isWall+rule(h-tall*.86,.0005)*isWall*.7+rule(h-tall,.0012)*isWall*1.35;
    vec3 sheen=nacre(facing,vC.x*.13+vW.x*.01);
    float run=exp(-40.*pow(fract(vC.x*.5-clock*.16)-.5,2.));
    vec3 stone=vec3(.022,.052,.118)*(.8+1.6*key)+sheen*(.10*key+.05*back);
    vec3 light=sheen*(.30*drawn+.16*rim*isWall)+sheen*drawn*run*.55;
    light+=signal(${GOLD})*inside*lamp*(.84+.7*voice+.5*listen);
    light+=signal(${GOLD})*isWall*.16*exp(-h*42.)*awake;
    light+=sheen*(1.-isWall)*(.05+.08*key);
    ${far
      ? 'put(stone*.55,.30+.1*isWall,light*.5);'
      : 'put(stone,mix(.70,.18,inside),light);'}
  `;
  const hillGeometry = hillside();
  show(hill, hillGeometry, lightwork(wallVary, wallVertex, wallLight(true), BackSide), 2);
  show(hill, hillGeometry, lightwork(wallVary, wallVertex, wallLight(false), FrontSide), 4);

  /* The underside: three thin leaves of rock, tapering to the projector. */
  const keel: BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const y = FOOT - .05 - k * .035, scale = [.86, .62, .36][k];
    const g = cut([[y - .03, .455 * scale * .62, .395 * scale * .62], [y - .012, .455 * scale * .86, .395 * scale * .86],
      [y, .455 * scale, .395 * scale]], (p, a) => {
      const f = 1 + .088 * cos(5 * a + 3.2);
      p.x = p.x * f - .05;
      p.z = p.z * f - .04;
    }, 80, 3);
    keel.push(g);
  }
  show(hill, join(keel), lightwork('', 'vec3 q=swing(position), nn=normal;', `
    float line=trace(vL.y*160.,.07);
    vec3 sheen=nacre(facing,vL.y*3.);
    put(vec3(.018,.04,.09),.42,sheen*(.20*line+.22*rim)+${GOLD}*.05*back);
  `, DoubleSide), 3);

  /* Houses, towers and gardens. Doorways and windows are cut in the shader, one household each. */
  const part = (g: BufferGeometry, kind: number, x = 0, y = 0, z = 0) => {
    g.translate(x, y, z);
    g.setAttribute('kind', new Float32BufferAttribute(new Array(g.attributes.position.count).fill(kind), 1));
    g.deleteAttribute('uv');
    return g;
  };
  const block = (w: number, h: number, d: number, y: number, x = 0, z = 0) => [
    part(new BoxGeometry(w, h, d), 0, x, y + h / 2, z), part(new BoxGeometry(w + .09, .055, d + .09), 2, x, y + h, z)];
  const dome = (r: number, y: number, x = 0, z = 0, tall = 1.12) => {
    const g = new SphereGeometry(r, 14, 6, 0, 2 * pi, 0, pi / 2);
    g.scale(1, tall, 1);
    return [part(g, 1, x, y, z), part(new ConeGeometry(r * .11, r * .75, 5), 3, x, y + r * (tall + .3), z)];
  };
  const models = [
    [...block(1, .92, .8, 0), ...dome(.39, .95)],
    [...block(.52, 1.5, .52, 0), ...dome(.25, 1.53, 0, 0, 1.45)],
    [...block(1.06, .62, .82, 0), ...block(.54, .5, .6, .62, -.2, -.06), ...dome(.23, .65, .28, .08), ...dome(.21, 1.15, -.2, -.06)],
    [part(new ConeGeometry(.17, 1.05, 7, 2), 4, 0, .56, 0), part(new SphereGeometry(.2, 7, 5), 4, .27, .16, .06)],
  ].map(join);
  const spots: { matrix: Matrix4; seed: number }[][] = [[], [], [], []];
  const place = new Object3D(), here = new Vector3(), inner = new Vector3(), ahead = new Vector3();
  let k = 0;
  for (let s = .03; s < TURNS - .75;) {
    const y = streetY(s), rise = streetY(s + 1) - y, theta = 2 * pi * s;
    const r = random(k), size = Math.min(.082, rise * (.50 + .22 * r));
    slope(theta, y, here);
    slope(theta, streetY(s + 1), inner);
    const w = girth(y);
    const pick = random(k * 3 + 1);
    // Leave landings along the front so the line of the skirt can be read through the town.
    const facing = cos(theta - .25);
    const vacant = random(k * 7 + 5) < .16 + .3 * smooth(facing, .5, 1) + .25 * smooth(s, 3.8, 6.2);
    const type = vacant ? (pick < .55 ? 3 : -1) : pick < .42 ? 0 : pick < .66 ? 1 : 2;
    if (type >= 0) {
      slope(theta + .02, y, ahead);
      place.position.copy(here).lerp(inner, type === 3 ? .5 : .56).setY(y);
      place.rotation.y = Math.atan2(here.x - inner.x, here.z - inner.z);
      place.scale.set(size, size * (.86 + .38 * random(k * 5 + 2)), size * .82);
      place.updateMatrix();
      spots[type].push({ matrix: place.matrix.clone(), seed: random(k * 11 + 3) });
    }
    s += size * (type === 1 ? .82 : type === 3 ? .75 : 1.2) / (2 * pi * w);
    k++;
  }
  const houseLight = lightwork('attribute float kind, seed; varying float vK, vS; varying vec3 vO, vF;\n', `
    vec4 seat=instanceMatrix*vec4(0.,0.,0.,1.);
    float up=smoothstep(0.,.13,top-seat.y);
    // Domes breathe with the voice. On a yes each roof answers in turn.
    vec3 o=position;
    o.y*=up*(1.+.13*voice*sin(clock*5.+seed*19.)+.26*beat*yes);
    vec3 q=swing((instanceMatrix*vec4(o,1.)).xyz);
    vec3 nn=normalize(mat3(instanceMatrix)*(normal/vec3(dot(instanceMatrix[0],instanceMatrix[0]),dot(instanceMatrix[1],instanceMatrix[1]),dot(instanceMatrix[2],instanceMatrix[2]))));
    vK=kind; vS=seed; vO=position; vF=normal;
  `, `
    vec3 sheen=nacre(facing,vS*.35);
    float own=smoothstep(.2,.8,sin(clock*(.22+.2*vS)+vS*57.)*.5+.5);
    own=mix(own,1.,.8*listen);
    float hush=mix(1.,.30,wait)*mix(1.,.04+step(.86,vS),away);
    vec3 warm=signal(mix(${GOLD},vec3(1.,.74,.42),vS));
    if(vK<.5){
      float x=abs(vF.x)>.5?vO.z:vO.x;
      vec2 cell=vec2(x*4.6+.5,vO.y*3.2-.08), g=fract(cell)-vec2(.5,.36);
      float w=.21, d=g.y<.14?max(abs(g.x)-w,-g.y-.2):length(g-vec2(0.,.14))-w;
      float f=max(.001,fwidth(cell.y));
      float pane=(1.-smoothstep(-.02,.02+f,d))*step(abs(vF.y),.5);
      float lit=step(.3,hash(floor(cell)+vS*91.))*(.35+.65*own)*hush;
      pane=mix(pane,.26,smoothstep(.35,1.,f));
      vec3 stone=vec3(.055,.085,.155)*(.7+1.5*key)+sheen*(.23*key*key+.09*back);
      put(stone,.86,sheen*.32*rim+warm*pane*(.10+1.25*lit)*(1.+.8*voice)+warm*.10*exp(-vO.y*4.));
    } else if(vK<1.5){
      float rib=trace(atan(vO.x,vO.z)*1.2732,.045);
      vec3 pearl=sheen*(.12+.62*key*key+.17*back)+vec3(.02,.035,.08);
      float spec=pow(max(0.,dot(n,normalize(vec3(-.42,.62,.66)))),26.);
      put(pearl,.88,sheen*(.62*rim+.10*rib)+vec3(1.,.93,.82)*spec*.8+warm*.15*own*exp(-max(0.,vO.y-1.)*4.));
    } else if(vK<2.5){
      put(sheen*(.16+.5*key),.88,sheen*.38);
    } else if(vK<3.5){
      put(vec3(0.),.8,warm*1.1);
    } else {
      put(vec3(.02,.11,.10)*(.6+2.*key),.74,vec3(.22,.72,.62)*(.42*rim+.05+.10*key));
    }
  `);
  models.forEach((geometry, i) => {
    const mesh = new InstancedMesh(geometry, houseLight, spots[i].length);
    geometry.setAttribute('seed', new InstancedBufferAttribute(new Float32Array(spots[i].map(q => q.seed)), 1));
    spots[i].forEach((q, j) => mesh.setMatrixAt(j, q.matrix));
    mesh.renderOrder = 5;
    mesh.frustumCulled = false;
    mesh.onBeforeRender = project;
    hill.add(mesh);
  });

  /* When she leaves, the great dome closes over the waist of the hill. */
  const crownDome = new Group();
  crownDome.position.y = WAIST - .02;
  hill.add(crownDome);
  const temple = join([
    part(new CylinderGeometry(.112, .122, .06, 40, 1), 0, 0, .03, 0), part(new CylinderGeometry(.122, .122, .008, 40), 2, 0, .062, 0),
    ...dome(.104, .064, 0, 0, 1.12),
  ]);
  show(crownDome, temple, lightwork('attribute float kind; varying float vK;\n', 'vec3 q=position, nn=normal; vK=kind;', `
    vec3 sheen=nacre(facing,.2);
    float a=atan(vL.x,vL.z)*3.8197;
    float rib=trace(a*.5,.03);
    float pane=(vK<.5)?(1.-smoothstep(.2,.26,abs(fract(a)-.5)))*step(.012,vL.y)*step(vL.y,.05):0.;
    put(vec3(.03,.05,.10)+sheen*(.10+.55*key*key),.86,sheen*(.6*rim+.16*rib)+${GOLD}*(pane*.85+(vK>2.5?1.:0.)));
  `), 6);

  /* The one street, traced in light from the gate at the foot to the shoulder. */
  const trunkGeometry = cut(trunkRows, trunkShape, 72, 5);
  const trunkAt = (() => {
    const at = trunkGeometry.attributes.position, rows = at.count / 72;
    return (theta: number, y: number, out: number) => {
      let j = 0;
      while (j < rows - 2 && at.getY((j + 1) * 72) < y) j++;
      const h = ((theta / (2 * pi)) % 1 + 1) % 1 * 72, i = Math.floor(h);
      const t = limit((y - at.getY(j * 72)) / Math.max(1e-5, at.getY((j + 1) * 72) - at.getY(j * 72)));
      const a = v3(0, 0, 0), b = v3(0, 0, 0), c = v3(0, 0, 0);
      a.fromBufferAttribute(at, j * 72 + i % 72).lerp(b.fromBufferAttribute(at, j * 72 + (i + 1) % 72), h - i);
      b.fromBufferAttribute(at, (j + 1) * 72 + i % 72).lerp(c.fromBufferAttribute(at, (j + 1) * 72 + (i + 1) % 72), h - i);
      a.lerp(b, t);
      return a.add(v3(sin(theta) * out, 0, cos(theta) * out)).setY(y);
    };
  })();
  const lane: Vector3[] = [];
  for (let i = 0; i <= 40 * TURNS; i++) lane.push(slope(2 * pi * i / 40, streetY(i / 40) + .002, new Vector3()));
  const laneLight = (hem: string) => lightwork('attribute vec3 strand; varying float vT;\n',
    `vec3 q=${hem}, nn=normal; vT=strand.x;`, `
    float walk=pow(.5+.5*cos(6.283*(vT*26.-clock*.22)),60.);
    float surge=exp(-90.*pow(vT-1.15+1.3*fract(clock*.09),2.));
    float route=think*step(vT,fract(clock*.21))*.9;
    vec3 c=signal(mix(vec3(1.,.8,.55),${PEARL},.35));
    put(vec3(0.),.8,c*(.52+.35*rim+surge*.7+route+.6*yes+.5*voice)+vec3(1.,.72,.36)*walk*1.6);
  `);
  show(hill, reed(lane, 720, 5, () => .0019), laneLight('swing(position)'), 6);
  const upper: Vector3[] = [];
  for (let i = 0; i <= 90; i++) {
    const t = i / 90;
    upper.push(trunkAt(2 * pi * 2.62 * t, 1.0 + .352 * t ** .94, .0025 + .002 * sin(pi * t)));
  }
  show(trunk, reed(upper, 260, 5, () => .0019), laneLight('position'), 12);

  /* The bodice: the last contours of the map, with bare collar bones above the neckline. */
  const skinTone = `
    vec3 skin=mix(vec3(.25,.075,.075),vec3(.80,.40,.27),smoothstep(-.05,.85,key+.22*back));
    skin+=vec3(.26,.24,.2)*pow(key,3.)+vec3(.12,.16,.3)*back*back*.6;
    vec3 aura=vec3(1.,.74,.62)*pow(1.-facing,3.4)*.75;
  `;
  show(trunk, trunkGeometry, lightwork('', 'vec3 q=position, nn=normal;', `
    float front=step(0.,vL.z);
    float neckline=mix(1.372,1.306+1.9*vL.x*vL.x+.12*abs(vL.x)+.17*vL.x,front);
    float bare=smoothstep(neckline-.0006,neckline+.0006,vL.y);
    float theta=atan(vL.x,vL.z)/6.28318;
    // Contours crowd together over the ribs and open out over the heart, like a chart of high ground.
    float relief=.55*sin(vL.x*23.+vL.y*31.)+.42*sin(vL.x*41.-vL.y*27.+vL.z*19.);
    float q=(vL.y-1.)/.034-theta+relief*smoothstep(1.02,1.12,vL.y);
    float major=trace(q,.017), minor=trace(q*4.,.03);
    float along=theta*64.+floor(q+.5)*3.7;
    float sparkle=pow(.5+.5*cos(6.283*along),18.)*step(.45,hash(vec2(floor(along+.5),floor(q+.5))))*exp(-pow((fract(q+.5)-.5)*9.,2.));
    vec3 sheen=nacre(facing,vL.y*2.2);
    float climb=exp(-26.*pow(fract(vL.y*1.4-clock*.13)-.5,2.));
    float heart=exp(-dot((vL-vec3(.0,1.27,.1))*vec3(9.,9.,7.),(vL-vec3(.0,1.27,.1))*vec3(9.,9.,7.)));
    vec3 cloth=vec3(.022,.05,.118)*(.75+1.8*key)+sheen*(.13*key*key+.07*back);
    vec3 light=sheen*(major*(.34+.42*climb)+minor*.10+.62*rim)+signal(vec3(1.,.66,.33))*(sparkle*(.75+.6*voice)+heart*(.12+.42*voice+.25*listen));
    float hem=rule(vL.y-neckline,.0017);
    ${skinTone}
    skin*=1.-.42*smoothstep(1.47,1.53,vL.y);
    float fine=trace(vL.y*150.,.05)*.028*(1.-smoothstep(1.4,1.46,vL.y));
    put(mix(cloth,skin,bare),mix(.66,.86,bare),mix(light,aura*1.05+vec3(1.,.8,.6)*fine,bare)+vec3(1.,.82,.58)*hem);
  `), 10);

  /* The stole. It leaves the shoulder as a street would leave a map, and takes the wind. */
  const veil: number[] = [], veilAt: number[] = [], veilIndex: number[] = [];
  const veilPath = new CatmullRomCurve3([v3(.115, 1.352, -.082), v3(.03, 1.29, -.132), v3(-.09, 1.27, -.145), v3(-.21, 1.225, -.17),
    v3(-.33, 1.17, -.22), v3(-.43, 1.18, -.25), v3(-.515, 1.12, -.23)]);
  const across = 14, along = 90;
  for (let j = 0; j <= along; j++) {
    const t = j / along, c = veilPath.getPoint(t);
    const w = .004 + .089 * smooth(t, .1, .4) + .045 * smooth(t, .4, 1);
    for (let i = 0; i <= across; i++) {
      const s = i / across - .5;
      veil.push(c.x + .1 * s * w, c.y + s * 2 * w + .02 * sin(t * 7) * s, c.z - .25 * s * w - .018 * cos(s * 9 + t * 5));
      veilAt.push(t, i / across);
      if (i === across || j === along) continue;
      const a = j * (across + 1) + i;
      veilIndex.push(a, a + 1, a + across + 2, a, a + across + 2, a + across + 1);
    }
  }
  const veilGeometry = new BufferGeometry();
  veilGeometry.setAttribute('position', new Float32BufferAttribute(veil, 3));
  veilGeometry.setAttribute('run', new Float32BufferAttribute(veilAt, 2));
  veilGeometry.setIndex(veilIndex);
  veilGeometry.computeVertexNormals();
  const veilMesh = show(trunk, veilGeometry, lightwork('attribute vec2 run; varying vec2 vR;\n', `
    vec3 q=position, nn=normal; vR=run;
    float g=run.x*run.x, a=clock*1.7-run.x*8.5;
    q.y+=g*(.035*sin(a)+.018*sin(a*1.7+run.y*3.));
    q.z+=g*(.045*cos(a*.8+run.y*2.));
    nn=normalize(nn+vec3(.35*g*cos(a),0.,.0));
  `, `
    float line=trace(vR.y*7.+.35*sin(vR.x*9.-clock*.6),.05);
    float cells=pow(.5+.5*cos(6.283*(vR.x*34.-clock*.12)),26.)*step(.4,hash(vec2(floor(vR.x*34.-clock*.12+.5),floor(vR.y*7.+.5))));
    float hem=smoothstep(.93,.99,vR.y)+1.-smoothstep(.01,.07,vR.y);
    vec3 sheen=nacre(facing,vR.x*.7);
    float fade=(1.-smoothstep(.5,.985,vR.x))*smoothstep(.10,.24,vR.x);
    put(vec3(.03,.06,.13)+sheen*.08*key,.40*fade,(sheen*(.34*line+.22*rim+.55*hem)+signal(${GOLD})*cells*line*1.5)*fade);
  `, DoubleSide), 8);
  veilMesh.material.depthWrite = false;

  const veilTop = { value: 2 };
  veilMesh.material.uniforms.top = veilTop;

  /* Her face. The bones come from the studio's sculptor; the light is her own. */
  const pen = new Engraving(), bust = sculpt('murmuration', pen);
  const scalp = (a: number, v: number, lift = 0): Point => {
    const arc = Math.abs(a), front = limit((cos(a) + .24) / 1.06);
    const line = 84 + 18 * bell((arc - pi) / .7) + 103 * front + 46 * bell((arc - 1.55) / .35) + 5 * bell((arc - .9) / .3)
      - 9 * bell((arc - 1.2) / .16) + 5 * sin(a * 2 + .23) + 5 * bell((a - .2) / .2);
    const f = sin(v * pi / 2), y = line + (bust.height - line) * f;
    const [x, , z] = bust.skull(a, y), r = (.6 + 7 * (1 - (1 - v) ** 5) + lift) * cos(v * pi / 2);
    return [x + r * sin(a), y + 7 * v + lift * f, z + r * cos(a)];
  };
  pen.patch(Hair, 96, 18, (a, v) => scalp((a * 2 - 1) * pi, v), 90, true);
  pen.patch(Shade, 96, 1, (a, v) => scalp((a * 2 - 1) * pi, 0, -2.4 * v), 1, true);
  const borrowed = new Group();
  pen.mount(borrowed, projection('silk', .02), 0, false);
  const face = (borrowed.children[0] as Mesh).geometry;
  // Soften the studio skull into her own likeness: open eyes, a finer jaw and nose, a fuller mouth.
  const bones = face.attributes.position;
  for (let i = 0; i < bones.count; i++) {
    let x = bones.getX(i) * 1000, y = bones.getY(i) * 1000, z = bones.getZ(i) * 1000;
    const front = smooth(z, 25, 55), s = Math.sign(x), m = Math.abs(x);
    const eye = bell((m - bust.span) / 19) * bell((y - 132) / 10.5) * front;
    y += (y - 131) * .58 * eye + .055 * (m - bust.span) * eye;
    x += s * (m - bust.span) * .09 * eye;
    x *= 1 - .125 * bell((y - 63) / 26) * smooth(z, -40, 20);
    x -= x * .27 * bell(x / 15) * bell((y - 108) / 17) * front;
    z -= 3.6 * bell((m - 27) / 22) * bell((y - 151) / 9) * front;
    y += .34 * (y - 78.4) * bell(x / 21) * bell((y - 78.4) / 9) * front + 1.7 * bell((m - 22) / 7) * bell((y - 80) / 7) * front;
    z += 1.7 * bell(x / 17) * bell((y - 77.5) / 7) * front;
    z -= 2.5 * bell(x / 18) * bell((y - 52) / 12) * front;
    bones.setXYZ(i, x * .001, y * .001, z * .001);
  }
  face.computeVertexNormals();
  for (const child of borrowed.children) ((child as Mesh).material as ShaderMaterial).dispose();
  head.scale.set(.915, .935, .925);
  const eyes = { value: 0 };
  show(head, face, lightwork('attribute vec3 pattern; attribute float exposure; varying vec2 vU, vP; varying float vX; uniform float uGlance;\n', `
    vec3 q=position, nn=normal; vU=uv; vP=pattern.xy; vX=exposure;
  `, `
    vec3 p=vL*1000.;
    float sky=.66+.34*smoothstep(.15,.9,vX);
    ${skinTone}
    skin*=sky;
    float cheek=exp(-dot(vec2(abs(p.x)-42.,p.y-104.)/vec2(19.,14.),vec2(abs(p.x)-42.,p.y-104.)/vec2(19.,14.)));
    skin=mix(skin,skin*vec3(1.22,.78,.74),.30*cheek*step(0.,p.z));
    vec2 l=vec2(p.x,p.y-78.5-.0062*p.x*p.x);
    float lip=(1.-smoothstep(.78,1.05,length(l/vec2(21.,l.y>0.?6.4-1.2*exp(-l.x*l.x*.12):7.7))))*step(55.,p.z);
    skin=mix(skin,vec3(.52,.10,.105)*(.5+.9*key)*sky+vec3(.2,.1,.09)*pow(key,6.),.78*lip);
    float bu=(abs(p.x)-33.)/19., by=p.y-150.5+3.1*(bu-.28)*(bu-.28)*step(.28,bu)*2.-1.4*bu+1.6*(bu-.28)*(bu-.28);
    float brow=(1.-smoothstep(.55,1.,abs(by)/(2.15-1.05*max(0.,bu))))*(1.-smoothstep(.72,1.,abs(bu)))*step(20.,p.z);
    skin=mix(skin,vec3(.17,.05,.04)*(.7+key),brow*(.62+.2*sin(p.x*3.+p.y*2.)));
    // The map continues past the cheek, and stays clear of the eyes and mouth.
    float side=smoothstep(38.,66.,abs(p.x))+smoothstep(20.,-30.,p.z);
    float chart=trace((p.y+.12*p.z+3.*sin(p.z*.04))/8.2,.045)*min(1.,side);
    vec3 light=aura+vec3(1.,.82,.62)*chart*.17;
    vec3 c=skin; float cover=.955;
    if(vP.x>.5&&vP.x<1.5){ c=vec3(.085,.020,.026)+vec3(.34,.10,.05)*key*(.8+.2*sin(vU.x*620.)); light=vec3(1.,.6,.34)*rim*.25; }
    else if(vP.x>2.5&&vP.x<3.5){ c=vec3(.10,.028,.032); light=vec3(0.); }
    else if(vP.x>5.5){
      vec2 w=(vU-vec2(.5+uGlance*.13*sign(p.x),.53))*vec2(1.,.36);
      float r=length(w), iris=1.-smoothstep(.145,.165,r), pupil=1.-smoothstep(.055,.07,r);
      vec3 white=vec3(.62,.50,.46)*(.62+.38*smoothstep(.95,.4,vU.y));
      float spoke=.75+.25*sin(atan(w.y,w.x)*19.);
      c=mix(white,mix(vec3(.05,.21,.23)*spoke+vec3(.12,.38,.33)*smoothstep(.06,.15,r),vec3(.008,.012,.02),pupil),iris);
      c=mix(c,vec3(.10,.03,.035),smoothstep(.40,.5,abs(vU.x-.5))*.7+smoothstep(.80,.98,vU.y)*.6);
      light=vec3(1.,.93,.8)*exp(-dot(w-vec2(-.05,.05),w-vec2(-.05,.05))*1500.);
    }
    put(c,cover,light);
  `, DoubleSide, { uGlance: eyes }), 14);

  /* Hair with the sea wind in it. Every lock is rooted on the part and released behind the ear. */
  const locks: BufferGeometry[] = [];
  const onSkull = (a: number, y: number, lift: number) => {
    const [x, , z] = bust.skull(a, Math.min(y, bust.height - 2));
    const r = Math.hypot(x, z + 18) || 1, over = limit((y - 190) / 55);
    const zz = z + lift * (z + 18) / r * (1 - over * .5);
    return v3((x + lift * x / r * (1 - over * .5)) * .001, (y + lift * over) * .001, (zz < 0 ? zz * .806 : zz) * .001);
  };
  const LOCKS = 150;
  for (let i = 0; i < LOCKS; i++) {
    // Neighbours follow one another, so the hair moves as a sheet and only its edges come loose.
    const side = i % 5 < 3 ? -1 : 1, f = (i + .8 * random(i * 3 + 2)) / LOCKS, g = random(i * 5 + 7), h = random(i * 9 + 4);
    const layer = 5 + 12 * h;
    const points: Vector3[] = [v3(.021 - .014 * f, .199 + .05 * sin(pi * Math.min(1, f * .86)) ** .8 + layer * .0004, .080 - .148 * f)];
    // The front locks cross the temple and cover the ear. The crown follows above them.
    const a0 = side * MathUtils.lerp(.34, 1.2, f), a1 = side * (side < 0 ? MathUtils.lerp(1.8, 2.8, f) : MathUtils.lerp(2.0, 3.0, f));
    const y0 = MathUtils.lerp(199, 240, f ** .6), y1 = MathUtils.lerp(100, 142, f);
    for (let j = 0; j < 4; j++) {
      const t = (j + .35) / 3.35;
      points.push(onSkull(MathUtils.lerp(a0, a1, t), MathUtils.lerp(y0, y1, t ** 1.12), layer + 11 * sin(pi * Math.min(1, t * .8 + .1))));
    }
    const o = points[4], long = (side < 0 ? .27 : .25) * (.80 + .42 * g), spread = (.55 - f) * .12 + (h - .5) * .03;
    for (let j = 1; j <= 6; j++) {
      const t = j / 6;
      points.push(v3(o.x - long * t ** 1.12, o.y - .045 * t - spread * t + .042 * sin(t * 5.6 + f * 1.6) * t ** .8,
        o.z - (.055 - .05 * t) * sin(pi * t * .8) - .03 * t * (1 + f)));
    }
    const w = .0062 + .005 * h;
    locks.push(reed(points, 26, 4, t => w * (.25 + .75 * smooth(t, 0, .25)) * (1 - t ** 3.2) + .0004, .3,
      v3(side * .5, .75, .4).normalize(), random(i)));
  }
  show(head, join(locks), lightwork('attribute vec3 strand; varying vec3 vT;\n', `
    vec3 q=position, nn=normal; vT=strand;
    float free=smoothstep(.45,1.,strand.x); free*=free;
    float a=clock*2.1-strand.x*5.2+strand.z*2.8;
    q+=free*wind*vec3(.012*sin(a*.7),.026*sin(a)+.010*sin(a*2.1+strand.z*9.),.018*cos(a*.83));
  `, `
    float sheen=pow(max(0.,1.-abs(dot(n,normalize(vec3(-.25,.7,.62)))-.86)*3.4),2.);
    float fibre=.72+.28*sin(vT.y*43.+vT.z*70.);
    float tip=smoothstep(.62,1.,vT.x);
    vec3 c=mix(vec3(.105,.022,.03),vec3(.62,.185,.085),smoothstep(0.,.9,key+.25*back))*fibre;
    c=mix(c,vec3(.82,.36,.21)*(.4+.6*key),tip*.6);
    float spark=exp(-160.*pow(fract(vT.x-clock*.12+vT.z*3.)-.5,2.))*step(.72,vT.z);
    vec3 light=vec3(1.,.62,.36)*(sheen*.42*fibre+rim*.24)+vec3(1.,.70,.48)*(tip*.10+spark*.5);
    float cover=.95*(1.-.72*tip);
    put(c,cover,light*(1.-.35*tip));
  `, DoubleSide), 13);

  /* Arms. Real bone lengths, so the elbow finds its own place. */
  const limbs = { top: { value: 2 } };
  const armLight = lightwork('', 'vec3 q=position, nn=normal;', `
    float hills=.5*sin(vL.y*37.+atan(vL.x,vL.z)*2.)+.3*sin(vL.y*71.);
    float line=trace(vL.y*21.+atan(vL.x,vL.z)/6.28318+hills,.016), fine=trace(vL.y*84.+hills*4.,.03);
    vec3 sheen=nacre(facing,vL.y*1.5);
    float climb=exp(-30.*pow(fract(vL.y*1.5-clock*.17)-.5,2.));
    put(vec3(.022,.05,.118)*(.75+1.8*key)+sheen*(.13*key*key+.07*back),.66,sheen*(line*(.30+.40*climb)+fine*.09+.62*rim));
  `, FrontSide, limbs);
  const handLight = lightwork('', 'vec3 q=position, nn=normal;', `${skinTone} float scan=trace(vL.y*170.,.05); put(skin,.88,aura*1.05+vec3(1.,.8,.6)*scan*.05);`, FrontSide, limbs);
  const hemLight = lightwork('', 'vec3 q=position, nn=normal;', 'put(vec3(0.),.8,vec3(1.,.8,.55)*(.75+.4*rim));', FrontSide, limbs);
  const UPPER = .252, FORE = .222;
  const upArm = cut([[-.034, 0, 0], [-.026, .022, .022], [-.004, .037, .039], [.03, .0415, .043], [.09, .038, .041], [.16, .034, .037], [.225, .031, .033],
    [.262, .029, .03], [.276, .016, .016], [.28, 0, 0]], undefined, 24, 3);
  const foreArm = cut([[-.026, 0, 0], [-.018, .02, .02], [0, .030, .031], [.045, .0325, .033], [.11, .028, .028], [.17, .0225, .021], [.205, .021, .018], [.21, .0205, .0175]],
    undefined, 24, 3);
  const up = v3(0, 1, 0), d = v3(0, 0, 0), pole = v3(0, 0, 0), elbow = v3(0, 0, 0), wrist = v3(0, 0, 0);
  const basis = new Matrix4(), bx = v3(0, 0, 0), turn = new Quaternion();
  function arm(side: number) {
    const shoulder = v3(side * .137, 1.343, -.008);
    const upperMesh = show(trunk, upArm, armLight, 11), foreMesh = show(trunk, foreArm, armLight, 11);
    const cuff = show(trunk, cut([[.196, .0245, .0215], [.2, .0255, .0225], [.204, .0245, .0215]], undefined, 24, 2), hemLight, 11);
    const hand = show(trunk, handGeometry(side), handLight, 12);
    return (palm: Vector3, fingers: Vector3, normal: Vector3) => {
      fingers.normalize();
      normal.addScaledVector(fingers, -normal.dot(fingers)).normalize();
      wrist.copy(palm).addScaledVector(fingers, -.055);
      d.subVectors(wrist, shoulder);
      const reach = Math.min(d.length(), (UPPER + FORE) * .995);
      d.normalize();
      wrist.copy(shoulder).addScaledVector(d, reach);
      pole.set(side * .62, -1, -.5).addScaledVector(d, -pole.dot(d));
      pole.normalize();
      const a = (UPPER * UPPER - FORE * FORE + reach * reach) / (2 * reach);
      elbow.copy(shoulder).addScaledVector(d, a).addScaledVector(pole, Math.sqrt(Math.max(0, UPPER * UPPER - a * a)));
      upperMesh.position.copy(shoulder);
      upperMesh.quaternion.setFromUnitVectors(up, d.subVectors(elbow, shoulder).normalize());
      foreMesh.position.copy(elbow);
      foreMesh.quaternion.setFromUnitVectors(up, d.subVectors(wrist, elbow).normalize());
      cuff.position.copy(elbow);
      cuff.quaternion.copy(foreMesh.quaternion);
      bx.crossVectors(fingers, normal);
      hand.position.copy(wrist);
      hand.scale.setScalar(.92);
      hand.quaternion.copy(turn.setFromRotationMatrix(basis.makeBasis(bx, fingers, normal)));
    };
  }
  const offer = arm(1), rest = arm(-1);

  /* The free stair, and the smallest house in town. */
  const STEPS = 30;
  const tread = join([part(new BoxGeometry(1, .15, .42), 0, 0, 0, 0), part(new BoxGeometry(1.02, .035, .04), 1, 0, .075, .2),
    part(new BoxGeometry(.028, .62, .028), 2, -.48, .36, 0), part(new BoxGeometry(.028, .62, .028), 2, .48, .36, 0),
    part(new SphereGeometry(.045, 6, 4), 3, -.48, .7, 0), part(new SphereGeometry(.045, 6, 4), 3, .48, .7, 0)]);
  const order = new InstancedBufferAttribute(new Float32Array(STEPS), 1);
  for (let i = 0; i < STEPS; i++) order.setX(i, i / (STEPS - 1));
  tread.setAttribute('order', order);
  const stair = new InstancedMesh(tread, lightwork('attribute float kind, order; varying float vK, vO;\n', `
    vec3 q=(instanceMatrix*vec4(position,1.)).xyz, nn=normalize(mat3(instanceMatrix)*normal); vK=kind; vO=order;
  `, `
    float step1=exp(-70.*pow(fract(vO*.9-clock*.23)-.5,2.));
    float down=exp(-60.*pow(vO-1.+1.2*fract(clock*.5),2.))*yes;
    vec3 sheen=nacre(facing,vO*.6), warm=signal(vec3(1.,.72,.42));
    float lit=.5+.9*step1+1.2*down+.9*wait+.5*voice;
    if(vK<.5) put(vec3(.05,.08,.15)+sheen*(.12+.4*key),.74,sheen*.12+warm*.18*lit);
    else if(vK<1.5) put(vec3(0.),.85,warm*lit);
    else if(vK<2.5) put(vec3(0.),.55,sheen*.42);
    else put(vec3(0.),.8,warm*(.7+lit*.6));
  `), STEPS);
  stair.renderOrder = 16;
  stair.frustumCulled = false;
  stair.onBeforeRender = project;
  figure.add(stair);

  const petals: BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const rows = 9, cols = 4, pos: number[] = [], ix: number[] = [], hinge: number[] = [];
    const mid = 2 * pi * (i + .5) / 8;
    for (let j = 0; j <= rows; j++) for (let c = 0; c <= cols; c++) {
      const t = j / rows, a = mid + (c / cols - .5) * pi / 4 * .985;
      const r = .043 * Math.max(.0, cos(t * pi / 2) ** .8 * (1 + .16 * sin(t * pi)));
      pos.push(sin(a) * r, .062 * sin(t * pi / 2) ** .92 + .008 * t ** 5, cos(a) * r);
      hinge.push(mid);
      if (j < rows && c < cols) { const k0 = j * (cols + 1) + c; ix.push(k0, k0 + 1, k0 + cols + 2, k0, k0 + cols + 2, k0 + cols + 1); }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('hinge', new Float32BufferAttribute(hinge, 1));
    g.setIndex(ix);
    g.computeVertexNormals();
    petals.push(g);
  }
  const bloom = { value: 0 };
  const lid = show(hold, join(petals), lightwork('attribute float hinge; uniform float bloom;\n', `
    vec3 r=vec3(sin(hinge),0.,cos(hinge)), t=vec3(cos(hinge),0.,-sin(hinge));
    vec3 c=position-r*.043; float a=bloom*1.75;
    float out1=dot(c,r), tan1=dot(c,t);
    vec3 q=r*(.043+out1*cos(a)+c.y*sin(a))+t*tan1+vec3(0.,c.y*cos(a)-out1*sin(a),0.);
    float no=dot(normal,r);
    vec3 nn=r*(no*cos(a)+normal.y*sin(a))+t*dot(normal,t)+vec3(0.,normal.y*cos(a)-no*sin(a),0.);
  `, `
    vec3 sheen=nacre(facing,.15);
    put(vec3(.05,.07,.13)+sheen*(.07+.34*key*key),.74,sheen*.7*rim+signal(vec3(1.,.7,.4))*(.16+.25*exp(-vL.y*30.)+.42*wait+.34*yes));
  `, DoubleSide, { bloom }), 18);
  lid.position.y = .058;
  const pavilion: BufferGeometry[] = [
    part(new CylinderGeometry(.052, .056, .006, 32), 1, 0, .003, 0), part(new CylinderGeometry(.046, .046, .006, 32), 0, 0, .009, 0),
    part(new CylinderGeometry(.047, .047, .006, 32), 1, 0, .055, 0)];
  for (let i = 0; i < 8; i++) {
    const a = 2 * pi * i / 8;
    pavilion.push(part(new CylinderGeometry(.0026, .0032, .042, 7), 0, .041 * sin(a), .032, .041 * cos(a)));
  }
  show(hold, join(pavilion), lightwork('attribute float kind; varying float vK;\n', 'vec3 q=position, nn=normal; vK=kind;', `
    vec3 sheen=nacre(facing,.3), warm=signal(vec3(1.,.7,.38));
    if(vK<.5) put(vec3(.06,.08,.14)+sheen*(.2+.45*key),.84,sheen*.3*rim+warm*.22);
    else put(sheen*.25,.86,warm*(.42+.5*rim));
  `), 17);
  const flame = glow(TONE.light, .17, .8), core = glow(TONE.lightHot, .05, 1);
  flame.position.y = core.position.y = .036;
  flame.renderOrder = core.renderOrder = 19;
  hold.add(flame, core);

  /* The projector: a compass on the floor and slow shafts rising into the hill. */
  const floor = new PlaneGeometry(1.1, 1.1);
  floor.rotateX(-pi / 2);
  const rose = show(root, floor, lightwork('', 'vec3 q=position, nn=normal;', `
    float r=length(vL.xz), a=atan(vL.x,vL.z), on=smoothstep(0.,.1,top);
    float ring=rule(r-.43,.0014)+.5*rule(r-.405,.0006)+.6*rule(r-.17,.0008);
    float ticks=trace(a*11.459,.05)*step(.405,r)*step(r,.43);
    float star=0.;
    for(int i=0;i<2;i++){ float m=float(i)*.7854+clock*.03, k=abs(fract((a+m)/1.5708+.5)-.5)*1.5708;
      star+=rule(k*r-(.32-.08*float(i)-r)*.12,.0007)*step(r,.32-.08*float(i))*step(.06,r); }
    float sweep=pow(.5+.5*cos(a-clock*.55),14.);
    float pool=exp(-r*r*15.)*.18;
    vec3 c=signal(vec3(1.,.68,.36));
    put(vec3(.01,.02,.05),.22*on*(1.-smoothstep(.36,.5,r)),on*c*(ring*(.42+.7*sweep)+ticks*(.2+.5*sweep)+star*.36+pool));
  `), 0);
  rose.position.y = .006;
  rose.material.depthWrite = false;
  const shaft = new CylinderGeometry(.40, .055, .19, 64, 1, true);
  shaft.translate(-.02, .1, -.02);
  show(root, shaft, lightwork('', 'vec3 q=position, nn=normal;', `
    float a=atan(vL.x,vL.z), h=vL.y/.19;
    float ray=pow(.5+.5*sin(a*9.+clock*.4),3.)+.6*pow(.5+.5*sin(a*14.-clock*.27),5.);
    gl_FragColor=vec4(signal(vec3(1.,.66,.36))*(ray*.26+.05)*(1.-h)*smoothstep(0.,.12,h)*smoothstep(0.,.2,top),1.);
  `, DoubleSide, {}, true), 1);
  // Inside the gown a column of light keeps the arches warm.
  const well = glow(0xffa65c, .8, .3), bodyHalo = glow(0x7f9cff, 1.05, .16), hairHalo = glow(0xffa070, .62, .16);
  well.position.set(-.02, .45, -.02);
  bodyHalo.position.set(0, 1.2, -.2);
  hairHalo.position.set(-.05, 1.6, -.14);
  well.renderOrder = 1;
  bodyHalo.renderOrder = hairHalo.renderOrder = 1;
  figure.add(well, bodyHalo, hairHalo);

  /* ---- performance ----------------------------------------------------------------------- */

  type Trio = [number, number, number];
  interface Pose { hand: Trio; tip: Trio; palm: Trio; other: Trio; otherTip: Trio; otherPalm: Trio; lean: Trio; look: Trio }
  // Offering hand, free hand, then the turn of the waist and the head as pitch, yaw and roll.
  const poses: Record<Mood, Pose> = {
    idle: { hand: [.318, 1.105, .2], tip: [.5, .1, .86], palm: [0, 1, 0], other: [-.262, .915, .055], otherTip: [-.42, -.88, .24], otherPalm: [.5, -.1, -.8],
      lean: [0, .06, -.025], look: [.05, .3, -.05] },
    listening: { hand: [.285, 1.06, .2], tip: [.5, 0, .86], palm: [0, 1, .1], other: [-.012, 1.262, .147], otherTip: [.88, .42, .06], otherPalm: [0, .05, -1],
      lean: [.085, -.03, .03], look: [.05, 0, .15] },
    thinking: { hand: [.25, 1.17, .245], tip: [.25, .12, .95], palm: [-.1, 1, 0], other: [-.034, 1.392, .152], otherTip: [.42, .86, .02], otherPalm: [.3, -.1, -.92],
      lean: [.035, .14, -.03], look: [.24, .42, -.07] },
    speaking: { hand: [.345, 1.2, .2], tip: [.6, .34, .72], palm: [-.2, 1, 0], other: [-.315, 1.13, .2], otherTip: [-.55, .24, .8], otherPalm: [.2, .95, .1],
      lean: [-.01, 0, .01], look: [-.02, .04, .03] },
    'needs-you': { hand: [.165, 1.17, .335], tip: [.06, .06, 1], palm: [0, 1, 0], other: [.075, 1.105, .265], otherTip: [.62, .1, .78], otherPalm: [.1, .95, -.1],
      lean: [.07, -.1, .015], look: [.05, .06, -.09] },
    approved: { hand: [.32, 1.29, .19], tip: [.42, .5, .74], palm: [-.2, .9, -.2], other: [-.012, 1.262, .147], otherTip: [.88, .42, .06], otherPalm: [0, .05, -1],
      lean: [-.02, .05, -.02], look: [.07, .05, .06] },
    unbound: { hand: [.22, .98, .15], tip: [.3, -.5, .7], palm: [0, 1, 0], other: [-.22, .95, .1], otherTip: [-.2, -.9, .2], otherPalm: [.5, 0, -.8],
      lean: [.1, 0, 0], look: [.3, 0, 0] },
  };
  const names = Object.keys(poses) as Mood[];
  const hand = v3(0, 0, 0), tip = v3(0, 0, 0), palm = v3(0, 0, 0), other = v3(0, 0, 0), otherTip = v3(0, 0, 0), otherPalm = v3(0, 0, 0);
  const lean = v3(0, 0, 0), look = v3(0, 0, 0), landing = v3(0, 0, 0);
  const parts: [Vector3, keyof Pose][] = [[hand, 'hand'], [tip, 'tip'], [palm, 'palm'], [other, 'other'], [otherTip, 'otherTip'],
    [otherPalm, 'otherPalm'], [lean, 'lean'], [look, 'look']];
  const a0 = slope(.62, .885, v3(0, 0, 0)), a1 = v3(0, 0, 0), a2 = v3(0, 0, 0);
  const at = v3(0, 0, 0), next = v3(0, 0, 0), step = new Object3D();
  const bezier = (t: number, out: Vector3) => {
    const s = 1 - t, b0 = s * s * s, b1 = 3 * s * s * t, b2 = 3 * s * t * t, b3 = t * t * t;
    return out.set(a0.x * b0 + a1.x * b1 + a2.x * b2 + landing.x * b3, a0.y * b0 + a1.y * b1 + a2.y * b2 + landing.y * b3,
      a0.z * b0 + a1.z * b1 + a2.z * b2 + landing.z * b3);
  };
  const warm = new Color(TONE.light), ask = new Color(0xffa52e), agree = new Color(TONE.mint);
  let mood: Mood = 'idle', phase = 9, sway = 0, drag = 0;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, t = live ? f.time : 2.4;
    const voice = live ? f.voice : .5 * w.speaking;
    if (mood !== f.mood) phase = 0;
    mood = f.mood;
    phase = live ? phase + f.dt : 9;
    root.visible = f.presence > .001;
    const gone = smooth(w.unbound, .05, .98);
    const come = smooth(f.presence, 0, 1);
    const stay = come * (1 - gone);
    // The town is drawn first, then the person stands up out of it.
    u.top.value = come < .5 ? come * 2.16 : 1.08 + (come - .5) * 1.7;
    const bodyTop = MathUtils.lerp(u.top.value, .98, gone);
    trunk.visible = bodyTop > 1.0;
    // Arms and stole draw themselves only once there are shoulders to hang from.
    limbs.top.value = veilTop.value = MathUtils.lerp(.72, 1.62, smooth(come, .70, .97)) - gone * .5;
    // The person can fold away while the hill below keeps its lights.
    u.top.value = gone > 0 ? Math.max(bodyTop, 1.16) : u.top.value;
    const fold = 1 - gone;
    trunk.scale.setScalar(Math.max(.001, fold));
    trunk.position.y = -1 * fold - .05 * gone;

    u.clock.value = t; u.night.value = f.night; u.voice.value = voice;
    u.listen.value = w.listening; u.think.value = w.thinking; u.wait.value = w['needs-you']; u.yes.value = w.approved;
    u.away.value = gone; u.wind.value = live ? 1 - .6 * w.listening : 1; u.beat.value = live ? f.beat : 0;

    for (const [v, key] of parts) {
      v.set(0, 0, 0);
      for (const name of names) {
        const q = poses[name][key], k1 = w[name];
        v.x += q[0] * k1; v.y += q[1] * k1; v.z += q[2] * k1;
      }
    }
    const breath = sin(t * 1.5), slow = sin(t * .62), talk = sin(t * 2.6), nod = live ? Math.exp(-phase * 2.1) * sin(phase * 7.2) : 0;
    const ease = live ? 1 - Math.exp(-6 * f.dt) : 1;
    sway += (MathUtils.clamp(f.travel.x, -1, 1) - sway) * ease;
    drag += (MathUtils.clamp(f.travel.z, -1, 1) - drag) * ease;
    if (!live) sway = drag = 0;

    hand.y += .007 * breath + .034 * talk * w.speaking * (.4 + voice) + .03 * w.thinking * sin(t * .9);
    hand.x += .018 * slow * w.idle + .02 * talk * w.speaking;
    other.y += .005 * breath + .032 * sin(t * 2.6 + 1.9) * w.speaking * (.4 + voice);
    other.x -= .016 * slow * w.idle;
    otherTip.x += .12 * slow * w.idle;
    torso.rotation.set(lean.x + .008 * breath + .05 * drag, lean.y + .035 * slow + .3 * f.look.yaw * (w.listening + w['needs-you']),
      lean.z + .012 * slow - .07 * sway);
    head.position.set(0, 1.44 + .002 * breath, .002);
    const attend = .3 + .6 * w.listening + .5 * w.speaking + .4 * w['needs-you'];
    head.rotation.set(look.x + f.look.pitch * attend + .22 * nod * w.approved - .04 * voice * talk,
      look.y * (1 + .22 * slow) + f.look.yaw * attend, look.z + .016 * slow, 'YXZ');
    eyes.value = MathUtils.clamp(-look.y * .6 + .5 * sin(t * .37) * w.idle, -.6, .6);
    offer(hand, tip, palm);
    rest(other, otherTip, otherPalm);

    // The hill hovers, swings against her turn and settles low when she has gone.
    hill.position.y = .006 * sin(t * .9) + .01 * voice;
    hill.scale.set(1 - .16 * gone, 1 - .32 * gone, 1 - .16 * gone);
    hill.rotation.y = -.05 * slow - .06 * w.speaking * talk + (live ? .5 * (1 - come) : 0);
    hill.rotation.z = .05 * sway;
    crownDome.scale.setScalar(Math.max(.001, gone));
    crownDome.visible = gone > .01;
    figure.position.y = .008 * sin(t * .9 + .6);

    // Stair and pavilion follow the palm in the figure's own space.
    torso.updateMatrix();
    at.copy(palm).normalize();
    landing.copy(hand).addScaledVector(at, .02);
    landing.y -= 1;
    landing.applyMatrix4(torso.matrix);
    const built = smooth(come, .8, 1) * (1 - smooth(gone, 0, .4));
    const size = 1 + .55 * w['needs-you'] + .28 * w.approved + .22 * w.thinking + .16 * voice;
    hold.position.copy(landing);
    hold.position.y += .012 + .006 * sin(t * 1.3) + .02 * w.thinking;
    hold.rotation.y = .25 * t * Number(live) * (1 - w['needs-you']) + .4;
    hold.scale.setScalar(Math.max(.001, built * size));
    hold.visible = stair.visible = built > .01;
    bloom.value = MathUtils.clamp(.92 * w.approved + .12 * voice + .07 * w['needs-you'] * (1 + breath), 0, 1);
    const hue = flame.material.color.copy(warm).lerp(ask, w['needs-you']).lerp(agree, w.approved);
    core.material.color.copy(hue).lerp(warm, .35);
    flame.scale.setScalar(.17 + .07 * w['needs-you'] * (1 + .4 * breath) + .1 * w.approved + .06 * voice);
    flame.material.opacity = .62 + .3 * (w['needs-you'] + w.approved);

    const near = w['needs-you'];
    a1.set(a0.x + .20 + .03 * slow + .03 * near, a0.y - .085 - .03 * w.thinking * talk, a0.z + .13 + .1 * near);
    a2.set(landing.x + .155 + .05 * near, landing.y - .16 + .012 * slow, landing.z + .03 - .02 * near);
    // The last step touches the near rim of the palm.
    landing.y -= .012; landing.x += .022;
    for (let i = 0; i < STEPS; i++) {
      const q = i / (STEPS - 1), grown = smooth(built, q * .7, q * .7 + .3);
      bezier(q * .985, at);
      bezier(Math.min(1, q * .985 + .015), next);
      step.position.copy(at);
      step.position.y += .009 * sin(q * 9 - t * 2.6) * w.thinking + .006 * voice * sin(q * 16 - t * 9);
      step.rotation.set(0, Math.atan2(next.x - at.x, next.z - at.z), 0);
      step.scale.setScalar(Math.max(.0001, grown * (.086 - .036 * q)));
      step.updateMatrix();
      stair.setMatrixAt(i, step.matrix);
    }
    stair.instanceMatrix.needsUpdate = true;

    well.material.opacity = (.30 + .16 * voice + .1 * w.listening - .16 * near) * smooth(come, .1, .5) * (1 - .55 * gone);
    bodyHalo.material.opacity = .17 * stay;
    hairHalo.material.opacity = (.15 + .1 * voice) * stay;
  } };
}
