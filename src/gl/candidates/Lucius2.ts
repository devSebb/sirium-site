import {
  AdditiveBlending,
  BoxGeometry,
  CylinderGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  OctahedronGeometry,
  Quaternion,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, glow, type Candidate } from './kit';

// Skip. Measurements on the rig are in millimetres.
const { sin, cos, PI, abs, min, max, tanh } = Math;
const TAU = PI * 2;
const sat = (x: number) => min(1, max(0, x));
const smooth = (x: number) => sat(x) ** 2 * (3 - 2 * sat(x));
const sides = [-1, 1];
type Pt = [number, number, number];
function pivot(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
function orb(x: number, y: number, z: number) {
  return new SphereGeometry(1, 24, 16).scale(x, y, z);
}
const ring = (r: number, d: number, arc = TAU) => new TorusGeometry(r, d, 7, 48, arc);
function thread(r: number, ...points: Pt[]) {
  return new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), 22, r, 7);
}
function plate(path: number[][], depth = 6, bevel = 2) {
  const s = new Shape();
  path.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return new ExtrudeGeometry(s, {
    depth,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  }).translate(0, 0, -depth / 2);
}
function tile(w: number, h: number, cut: number, depth = 6) {
  return plate(
    [
      [-w + cut, -h],
      [w - cut, -h],
      [w, -h + cut],
      [w, h - cut],
      [w - cut, h],
      [-w + cut, h],
      [-w, h - cut],
      [-w, -h + cut],
    ],
    depth,
  );
}
// Variable oval sections. Width, depth and the two offsets are independent, so
// the heel, the chin and the padded hem can all turn under their own silhouette.
function form(rows: number[][], curve = 0.84, n = 32) {
  const xyz: number[] = [],
    idx: number[] = [];
  const pow = (n: number) => Math.sign(n) * abs(n) ** curve;
  rows.forEach(([y, w, d, x = 0, z = 0], j) => {
    for (let i = 0; i < n; i++) {
      const a = (TAU * i) / n;
      xyz.push(x + w * pow(sin(a)), y, z + d * pow(cos(a)));
      const k = j * n + i,
        l = j * n + ((i + 1) % n);
      if (j) idx.push(k - n, l - n, k, k, l - n, l);
    }
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// How each surface is lit. Ceramic is sculpted; cloth is built from voxels; Signal, Meter
// and Wave are the projector's own light and take the colour of the state.
enum Dye {
  Ink,
  Walnut,
  Violet,
  Cream,
  Brass,
  Black,
  Signal,
  Hot,
  Gold,
  Quest,
  Prize,
  Edge,
  Block,
  Meter,
  Wave,
}
const { Ink, Walnut, Violet, Cream, Brass, Black, Signal, Hot, Gold, Quest, Prize, Edge, Block, Meter, Wave } = Dye;

const fill = (g: BufferGeometry, name: string, size: number, ...value: number[]) => {
  const { count } = g.getAttribute('position');
  const data = new Float32Array(count * size);
  for (let i = 0; i < data.length; i++) data[i] = value[i % size];
  g.setAttribute(name, new Float32BufferAttribute(data, size));
};
/** `aux` is a drift (mm, phase) for loose pixels, or a centre and an order for blocks and meters. */
function tint(kind: Dye, ...pieces: BufferGeometry[]) {
  for (const g of pieces) {
    g.deleteAttribute('uv');
    fill(g, 'dye', 1, kind);
    if (!g.getAttribute('aux')) fill(g, 'aux', 4, 0, 0, 0, 0);
    fill(g, 'cell', 1, 0);
  }
  return pieces;
}
function mark(g: BufferGeometry, ...aux: number[]) {
  fill(g, 'aux', 4, ...aux);
  return g;
}
/** The selection outline of a game object: an inflated copy of which only the far side is drawn. */
function edge(grow: number, ...pieces: BufferGeometry[]) {
  return tint(
    Edge,
    ...pieces.map((piece) => {
      const bare = new BufferGeometry();
      bare.setAttribute('position', piece.getAttribute('position').clone());
      if (piece.index) bare.setIndex(piece.index.clone());
      const g = mergeVertices(bare, 0.5);
      g.computeVertexNormals();
      const p = g.getAttribute('position'),
        n = g.getAttribute('normal');
      for (let i = 0; i < p.count; i++)
        p.setXYZ(i, p.getX(i) + n.getX(i) * grow, p.getY(i) + n.getY(i) * grow, p.getZ(i) + n.getZ(i) * grow);
      return g;
    }),
  );
}
/** Tint a piece and give it its outline. */
const cased = (kind: Dye, grow: number, ...pieces: BufferGeometry[]) => [...edge(grow, ...pieces), ...tint(kind, ...pieces)];

/** Fill the same oval sections with cubes and keep only the faces that show. */
function voxels(rows: number[][], cell: number, paint: (y: number, x: number, z: number) => Dye | undefined, curve = 0.84) {
  const has = (i: number, j: number, k: number) => {
    const y = (j + 0.5) * cell;
    let n = 1;
    while (n < rows.length && rows[n][0] < y) n++;
    if (n === rows.length || y < rows[0][0]) return false;
    const a = rows[n - 1],
      b = rows[n],
      f = (y - a[0]) / (b[0] - a[0] || 1),
      at = (m: number) => (a[m] ?? 0) + f * ((b[m] ?? 0) - (a[m] ?? 0));
    const x = abs(((i + 0.5) * cell - at(3)) / at(1)),
      z = abs(((k + 0.5) * cell - at(4)) / at(2));
    return x ** (2 / curve) + z ** (2 / curve) < 1 && paint(y, (i + 0.5) * cell, (k + 0.5) * cell) !== undefined;
  };
  const wide = Math.ceil(max(...rows.map((r) => max(r[1] + abs(r[3] ?? 0), r[2] + abs(r[4] ?? 0)))) / cell);
  const position: number[] = [],
    normal: number[] = [],
    dye: number[] = [];
  const low = Math.floor(rows[0][0] / cell),
    high = Math.ceil(rows[rows.length - 1][0] / cell);
  for (let j = low; j < high; j++)
    for (let i = -wide; i < wide; i++)
      for (let k = -wide; k < wide; k++) {
        if (!has(i, j, k)) continue;
        const centre = [i + 0.5, j + 0.5, k + 0.5];
        const color = paint(centre[1] * cell, centre[0] * cell, centre[2] * cell)!;
        for (let axis = 0; axis < 3; axis++)
          for (const way of sides) {
            const next = [i, j, k];
            next[axis] += way;
            if (has(next[0], next[1], next[2])) continue;
            const u = (axis + 1) % 3,
              v = (axis + 2) % 3;
            for (const [p, q] of way > 0 ? QUAD : QUAD_BACK) {
              const c = [...centre];
              c[axis] += way / 2;
              c[u] += p;
              c[v] += q;
              position.push(c[0] * cell, c[1] * cell, c[2] * cell);
              for (let m = 0; m < 3; m++) normal.push(m === axis ? way : 0);
              dye.push(color);
            }
          }
      }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('dye', new Float32BufferAttribute(dye, 1));
  fill(g, 'aux', 4, 0, 0, 0, 0);
  fill(g, 'cell', 1, cell);
  return g;
}
/** A repeatable coin toss per cube, for the ones that have not loaded yet. */
const rand = (x: number, y: number, z: number) => abs(sin(x * 1.37 + y * 7.13 + z * 3.71) * 4371.3) % 1;
const QUAD = [
  [-0.5, -0.5],
  [0.5, -0.5],
  [0.5, 0.5],
  [-0.5, -0.5],
  [0.5, 0.5],
  [-0.5, 0.5],
];
const QUAD_BACK = [...QUAD].reverse();
const cube = (size: number, x: number, y: number, z: number) => new BoxGeometry(size, size, size).translate(x, y, z);
/** A loose pixel that breathes away from the part it belongs to. */
const mote = (size: number, at: Pt, drift: Pt, phase: number) => mark(cube(size, ...at), ...drift, phase);

/** Pixel type and pixel signs, one box per lit cell. */
const GLYPH: Record<string, string> = {
  S: '###/#../###/..#/###',
  K: '#.#/#.#/##./#.#/#.#',
  I: '#/#/#/#/#',
  P: '###/#.#/###/#../#..',
  A: '###/#.#/###/#.#/#.#',
  F: '###/#../##./#../#..',
  Z: '#####/...#./..#../.#.../#####',
};
function bitmap(art: string, size: number, depth: number, gap = 0) {
  const rows = art.split('/'),
    w = rows[0].length;
  return rows.flatMap((row, j) =>
    [...row].flatMap((c, i) =>
      c === '#'
        ? [
            new BoxGeometry(size - gap, size - gap, depth).translate(
              (i + 0.5 - w / 2) * size,
              (rows.length / 2 - j - 0.5) * size,
              0,
            ),
          ]
        : [],
    ),
  );
}
const word = (text: string) =>
  [0, 1, 2, 3, 4].map((j) => [...text].map((c) => GLYPH[c].split('/')[j]).join('.')).join('/');

function projection() {
  const u = {
    origin: { value: new Vector3() },
    t: { value: 0 },
    night: { value: 0 },
    awake: { value: 1 },
    yes: { value: 0 },
    ask: { value: 0 },
    voice: { value: 0 },
    glitch: { value: 0 },
    build: { value: 0 },
    level: { value: 0 },
    wake: { value: new Vector3() },
    mint: { value: new Color(TONE.mint) },
    amber: { value: new Color(TONE.amber) },
    gold: { value: new Color(TONE.light) },
    hot: { value: new Color(TONE.lightHot) },
  };
  const material = new ShaderMaterial({
    uniforms: u,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute float dye,cell;
      attribute vec4 aux;
      uniform vec3 origin,wake;
      uniform float awake,t,glitch,build;
      varying vec3 N,V,P,L,NL;
      flat varying float id,size,order,shift;
      float hash(float n){return fract(sin(n*91.7+4.1)*4373.13);}
      void main(){
        id=dye; size=cell; order=aux.w; L=position; NL=normal;
        vec3 p=position;
        if(id>11.5&&id<12.5){
          // A block pops in above its place, then drops.
          float k=clamp(build-aux.w,0.,1.),d=1.-smoothstep(.25,.8,k);
          p=aux.xyz+(p-aux.xyz)*smoothstep(0.,.22,k);
          p.y+=118.*d*d;
        } else if(id<11.5) p+=aux.xyz*(.5+.5*sin(t*1.7+aux.w));
        vec4 w=modelMatrix*vec4(p,1.);
        // Loose pixels are the first thing left behind when he moves.
        if(id<11.5)w.xyz+=wake*min(1.,length(aux.xyz)*.1)*(.35+.65*hash(aux.w));
        P=w.xyz-origin;
        float seam=1.-smoothstep(.0,.24,abs(P.y+2.37*awake-2.02));
        w.x+=.017*sin(floor(P.y*38.)*13.)*seam*(1.-smoothstep(.83,.98,awake));
        N=normalMatrix*normal;
        vec4 v=viewMatrix*w;
        // Punctuation: a few slices lose registration for a moment, and the outline slips off.
        float band=floor(P.y*26.),tick=floor(t*20.);
        shift=glitch*step(.72,hash(band+tick*3.));
        float room=1.-smoothstep(.36,.54,length(P.xz));
        v.x+=room*shift*.07*(hash(band*7.+tick)-.5);
        if(id==11.)v.x+=room*glitch*.02;
        V=-v.xyz;
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 N,V,P,L,NL;
      flat varying float id,size,order,shift;
      uniform float t,night,awake,yes,ask,voice,level;
      uniform vec3 gold,hot,mint,amber;
      float hash(vec3 p){return fract(sin(dot(p,vec3(71.31,11.6,91.7)))*13537.7);}
      void main(){
        if(id==11.&&gl_FrontFacing)discard;
        float noise=hash(floor(P*21.));
        float phase=awake*2.37+P.y-1.79-.42*noise;
        if(phase<0.)discard;
        vec3 n=normalize(N),v=normalize(V);
        if(dot(n,v)<0.) n=-n;
        float f=abs(dot(n,v));
        float rim=pow(1.-min(1.,f),3.);
        float key=dot(n,normalize(vec3(-.54,.8,.41)));
        float lamp=.34+.43*max(0.,key)+.21*smoothstep(-.05,.08,key);
        float shine=pow(max(0.,dot(n,normalize(vec3(.6,.35,.73)))),32.);
        vec3 violet=vec3(.36,.2,1.);
        vec3 honey=amber*vec3(1.08,.8,.42);
        vec3 signal=mix(mix(violet,honey,ask),mint,yes);
        // The projection has two edges: champagne toward the sun, violet in the shade.
        vec3 halo=mix(mix(mix(gold*1.05,violet,smoothstep(-.05,.6,n.x-n.y*.35)),honey,ask),mint,yes);
        vec3 c=vec3(.021,.02,.036);
        if(id==1.)c=vec3(.17,.071,.03);
        if(id==2.)c=vec3(.27,.115,.86);
        if(id==3.)c=vec3(.97,.83,.65);
        if(id==4.)c=vec3(.88,.49,.17)*(.89+.55*sin(n.y*6.2+1.3))+.27*shine;
        if(id==5.)c=vec3(.008,.006,.018)+vec3(.03,.021,.075)*smoothstep(.26,.31,n.y);
        float glint=0.;
        if(size>0.){
          // Voxel cloth: every cube has its own tone, a bevelled edge and a chance to light up.
          vec3 a=abs(NL),q=L/size;
          vec2 g=a.x>.5?q.yz:a.y>.5?q.xz:q.xy;
          vec2 e=abs(fract(g)-.5);
          float soft=1.-smoothstep(.22,.6,max(fwidth(g.x),fwidth(g.y)));
          vec3 id3=floor(q-NL*.5);
          float own=hash(id3);
          c*=mix(1.,id==3.?.92+.12*own:.82+.36*own,.35+.65*soft);
          float groove=smoothstep(.4,.46,max(e.x,e.y))*soft;
          c*=1.-(id==3.?.42:.6)*groove;
          float spark=smoothstep(.93,1.,sin(t*.9+own*60.))*step(.8,hash(id3+3.));
          glint=spark*(.25+.75*groove)+.1*groove;
        } else if(id==3.){
          // Ceramic shows its tiles only where a patch has just been refreshed.
          vec3 q=L/27.,a=abs(normalize(NL));
          vec2 g=a.x>a.y&&a.x>a.z?q.yz:a.y>a.z?q.xz:q.xy;
          vec2 e=abs(fract(g)-.5);
          float patchy=smoothstep(.55,.95,sin(P.y*7.-t*.55+sin(P.x*9.)*1.2));
          float groove=smoothstep(.43,.48,max(e.x,e.y))*(1.-smoothstep(.2,.5,max(fwidth(g.x),fwidth(g.y))));
          c*=1.-.2*groove*patchy;
          glint=.16*groove*patchy;
        }
        // The reader throws its own light up at him, and at night it is most of what there is.
        vec3 under=mix(mix(gold,honey,ask),mint,yes)*(.05+.95*max(0.,-n.y*.7+.3))*exp(-1.5*max(0.,P.y));
        c=c*(lamp*(1.-night*.36)+under*(.12+.85*night))+shine*(id==5.?.035:size>0.?.03:.19);
        if(id<4.5){
          float scan=.5+.5*cos(P.y*387.-t*3.);
          float band=pow(.5+.5*cos(P.y*17.-t*1.73),14.);
          c+=signal*((.005+.03*band)*scan+glint*(1.+night));
        }
        c+=.5*halo*rim*(1.+night*.8)*(size>0.?.4:id==0.?.3:1.);
        if(id==5.){
          // The visor is a display. Its dead pixels just show.
          vec2 e=abs(fract(L.xy/11.)-.5);
          c+=(.012+.02*night)*signal*step(max(e.x,e.y),.33)*step(.2,f);
        }
        if(id==6.)c=signal*(1.16+voice*.6)+.07;
        if(id==7.)c=mix(hot,mint,yes)*1.24;
        if(id==8.)c=mix(mix(gold,amber,ask),mint,yes)*1.1;
        if(id==9.)c=amber*vec3(1.22,1.02,.52)*(.8+.42*max(0.,key));
        if(id==10.)c=mint*(.74+.4*max(0.,key));
        if(id==11.)c=halo*(1.05+.3*night)+.03;
        if(id==12.)c=(order>7.5?violet*1.5+.1:vec3(1.,.5,.13))*(.3+.85*max(0.,key)+.35*rim);
        if(id==13.)c=order<level?mix(gold,signal,max(ask,yes))*1.1:vec3(.05,.045,.07);
        if(id==14.)c=mix(violet*.5,hot,smoothstep(.1,1.,sin(t*5.2+order*2.1)))*1.15;
        c=mix(c,halo,.2*step(.01,shift)*step(id,4.5));
        c=mix(c,signal+hot*.27,1.-smoothstep(.01,.135,phase));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  function sew(group: Group, ...pieces: BufferGeometry[]) {
    const g = mergeGeometries(pieces.map((p) => (p.index ? p.toNonIndexed() : p)));
    const mesh = new Mesh(g, material);
    group.add(mesh);
    return mesh;
  }
  return { u, sew };
}
type Sew = ReturnType<typeof projection>['sew'];

const chevron = (w: number, y: number, depth: number) =>
  plate(
    [
      [-w, y + 21],
      [0, y],
      [w, y + 21],
      [w * 0.93, y + 7],
      [0, y - 18],
      [-w * 0.93, y + 7],
    ],
    depth,
  );

/** A two-part ear on a brass hinge, so it can stand, swivel or flop. */
function hare(parent: Group, sew: Sew, s: number) {
  const ear = pivot(parent);
  ear.scale.x = s;
  const lower = [
    [-30, -20],
    [31, -10],
    [50, 116],
    [36, 140],
    [-36, 140],
    [-50, 116],
  ];
  sew(
    ear,
    ...cased(Cream, 7, plate(lower, 44, 9)),
    ...tint(Ink, plate(lower, 8, 4).scale(0.68, 0.8, 1).translate(0, 14, 30)),
    ...tint(Violet, plate(lower, 4, 3).scale(0.45, 0.64, 1).translate(0, 22, 37)),
    ...tint(Brass, tile(47, 9, 5, 70).translate(0, 30, 0)),
    ...tint(Brass, new CylinderGeometry(35, 35, 74, 24).rotateX(PI / 2).translate(0, 140, 0)),
    ...tint(Ink, new CylinderGeometry(23, 23, 82, 24).rotateX(PI / 2).translate(0, 140, 0)),
    ...tint(Signal, new CylinderGeometry(10, 10, 88, 16).rotateX(PI / 2).translate(0, 140, 0)),
  );
  const tip = pivot(ear, 0, 140);
  const blade = [
    [-38, 6],
    [38, 6],
    [59, 52],
    [55, 96],
    [36, 142],
    [-34, 126],
    [-57, 78],
    [-55, 40],
  ];
  sew(
    tip,
    ...cased(Cream, 7, plate(blade, 44, 9)),
    ...tint(Ink, plate(blade, 8, 4).scale(0.7, 0.76, 1).translate(0, 17, 30)),
    ...tint(Violet, plate(blade, 4, 3).scale(0.5, 0.6, 1).translate(0, 27, 37)),
    ...tint(Signal, ...[0, 1, 2].map((i) => tile(15 - i * 3, 4, 2, 2).rotateZ(0.3).translate(0, 48 + i * 22, 43))),
    ...tint(Ink, plate(blade, 6).scale(0.6, 0.7, 1).translate(0, 17, -31)),
    // The tips have not finished loading.
    ...tint(Brass, cube(30, -15, 148, 0), cube(30, 15, 152, 0), cube(26, 3, 176, 0), cube(19, 9, 198, 0)),
    ...tint(Gold, mote(12, [12, 219, 0], [3, 12, 0], 1), mote(11, [-22, 184, 5], [-7, 8, 0], 3)),
  );
  return { ear, tip };
}

function helmet(body: Group, sew: Sew) {
  const head = pivot(body, 0, 205, 12);
  const shell = form(
    [
      [-174, 0, 0],
      [-168, 90, 94],
      [-146, 166, 147],
      [-106, 214, 183],
      [-51, 242, 202],
      [21, 244, 204],
      [79, 232, 187],
      [129, 198, 155],
      [164, 141, 111],
      [182, 72, 55],
      [187, 0, 0],
    ],
    0.83,
    52,
  );
  // The bezel is a swept superellipse. Recess its temples into the hood.
  const lens = (rim: boolean) => {
    const coords: number[] = [],
      index: number[] = [];
    const sections = rim
      ? [
          [0, 85],
          [1, 87],
          [1, 141],
          [0.97, 168],
          [0.93, 172],
          [0, 174],
        ]
      : [
          [0, 116],
          [0.957, 137],
          [0.949, 167],
          [0.927, 182],
          [0.85, 203],
          [0.69, 219],
          [0.42, 232],
          [0, 237],
        ];
    const pow = (n: number) => Math.sign(n) * abs(n) ** 0.77;
    const count = 64;
    sections.forEach(([r, z], j) => {
      for (let i = 0; i < count; i++) {
        const a = (TAU * i) / count,
          y = pow(sin(a)),
          x = r * pow(cos(a));
        coords.push((214 + 15 * y * r) * x, -14 + 139 * y * r, z - 45 * x * x);
        const k = j * count + i,
          l = j * count + ((i + 1) % count);
        if (j) index.push(k - count, l - count, k, k, l - count, l);
      }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(coords, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  };
  sew(
    head,
    ...cased(Cream, 7, shell),
    ...tint(Brass, lens(true)),
    ...tint(Black, lens(false)),
    ...tint(Cream, orb(146, 128, 49).translate(0, 2, -160)),
    ...tint(Brass, ring(96, 5).translate(0, 2, -198)),
    ...tint(Signal, ...[-1, 0, 1].map((i) => chevron(58, i * 40 + 4, 6).translate(0, 0, -209 + 5 * abs(i)))),
  );
  // Rank chevrons hover above the helmet.
  const rank = pivot(head, 0, 256, -5);
  sew(
    rank,
    ...tint(Brass, chevron(60, -18, 9)),
    ...tint(Signal, chevron(46, 5, 7)),
    ...tint(Hot, new OctahedronGeometry(17).scale(0.9, 1.24, 0.7).translate(0, 42, 0)),
  );
  const grin = pivot(head, 0, -63, 235);
  sew(grin, ...tint(Hot, thread(5, [-24, 4, -3], [-11, -4, 0], [7, -5, 0], [29, 9, -3])));
  const parts = sides.map((s) => {
    const eye = pivot(head, 85 * s, -6, 226);
    eye.rotation.y = s * 0.34;
    sew(eye, ...tint(Hot, orb(22, 43, 9)));
    const light = glow(TONE.light, 164, 0.35);
    light.position.z = 11;
    eye.add(light);
    const happy = pivot(head, s * 85, -2, 229);
    happy.rotation.y = 0.34 * s;
    sew(happy, ...tint(Hot, thread(7, [-29, -7, -5], [-12, 6, 0], [1, 9, 1], [14, 6, 0], [29, -7, -5])));
    const { ear, tip } = hare(head, sew, s);
    ear.position.set(119 * s, 128, -35);
    const phones = pivot(head, s * 232, -19, -5);
    phones.rotation.y = (s * PI) / 2;
    sew(
      phones,
      ...cased(Ink, 8, orb(98, 101, 39)),
      ...tint(Brass, ring(76, 11).translate(0, 0, 28)),
      ...tint(Cream, orb(70, 70, 17).translate(0, 0, 32)),
      ...tint(Brass, ring(46, 4).translate(0, 0, 45)),
      ...tint(
        Signal,
        tile(21, 21, 3, 3)
          .rotateZ(PI / 4)
          .translate(0, 0, 51),
      ),
    );
    sew(
      head,
      ...tint(
        Signal,
        ...[0, 1, 2].map((i) =>
          tile(4, 9, 2, 2)
            .rotateZ(-0.46)
            .rotateY(s * 0.5)
            .translate(s * (112 + i * 15), -58, 214 - i * 10),
        ),
      ),
    );
    return { s, eye, ear, tip, light, happy };
  });
  return { head, parts, grin, rank };
}

function jacket(body: Group, sew: Sew) {
  // A pixel-knit courier's jersey: ceramic yoke, a brass stripe, ink below.
  const knit = (y: number, x: number, z: number) => {
    // The trailing hem is still arriving.
    if (y < -96 && x < -90 && y > -200 && rand(x, y, z) < 0.5) return undefined;
    if (y > -192) return y > -160 && y < -128 && abs(x) > 64 && z > -40 ? Brass : Cream;
    return y > -224 ? Walnut : Ink;
  };
  sew(
    body,
    voxels(
      [
        [-336, 96, 84],
        [-300, 138, 112],
        [-226, 140, 108],
        [-198, 158, 126],
        [-140, 176, 138],
        [-56, 178, 134],
        [28, 160, 118],
      ],
      32,
      knit,
      0.76,
    ),
    ...tint(
      Cream,
      mote(26, [-188, -118, 10], [-16, 6, 0], 0),
      mote(21, [-196, -170, -44], [-20, -8, -6], 2.2),
      mote(16, [-214, -142, 52], [-22, 4, 8], 4),
    ),
    ...tint(Violet, mote(18, [-206, -194, 24], [-18, -10, 4], 1.2), mote(12, [-236, -160, -10], [-24, 4, 0], 3.1)),
    // Battery, worn on the back.
    ...tint(Brass, tile(88, 52, 13, 12).translate(0, -120, -146)),
    ...tint(Ink, tile(81, 45, 11, 12).translate(0, -120, -150)),
    ...tint(Signal, ...[-2, -1, 0, 1, 2].map((i) => tile(9, 26, 2, 4).translate(i * 28, -120, -158))),
  );
  // The same access card he rides, on a lanyard. It swings.
  const badge = pivot(body, 0, -40, 150);
  sew(
    badge,
    ...cased(Brass, 5, tile(47, 66, 9, 8).translate(0, -90, 14)),
    ...tint(Ink, tile(39, 58, 7, 5).translate(0, -90, 20)),
    ...tint(Violet, tile(39, 9, 2, 4).translate(0, -44, 22)),
    ...tint(Gold, tile(17, 17, 2, 3).rotateZ(PI / 4).translate(0, -80, 26), tile(24, 3, 1, 3).translate(0, -116, 26)),
    ...tint(Gold, tile(15, 3, 1, 3).translate(-9, -128, 26)),
    ...tint(Ink, ...sides.map((s) => thread(5, [84 * s, 10, -10], [46 * s, -6, 4], [8 * s, -24, 14]))),
    ...tint(Brass, tile(11, 9, 3, 16).translate(0, -26, 16)),
  );
  const collar = pivot(body);
  sew(
    collar,
    voxels(
      [
        [-52, 150, 118],
        [-26, 206, 164],
        [2, 222, 180],
        [34, 210, 170],
        [78, 164, 132],
      ],
      30,
      (y, x, z) => (y > -30 && y < 0 && (Math.floor((x + z) / 30) & 3) === 0 ? Gold : Violet),
      0.86,
    ),
  );
  const flap = pivot(body, -150, 0, -120);
  // The scarf ends in whatever has streamed so far.
  const tail: BufferGeometry[] = [];
  for (let i = 0; i < 9; i++)
    for (let j = -2; j < 2; j++) {
      const r = abs(sin(i * 12.9 + j * 78.2) * 43.7) % 1;
      if (i > 3 && r < (i - 3) * 0.17) continue;
      const wave = 15 * sin(i * 0.8);
      const at: Pt = [-26 * i, j * 26 + 8 + wave - i * 3, 0];
      const loose = i > 4;
      const g = loose ? mote(25 - (i - 4) * 2.4, at, [-10, 9 * (r - 0.4), 7 * r], i + j) : cube(26, ...at);
      tail.push(...tint(j === 0 && i % 2 ? Gold : Violet, g));
    }
  sew(flap, ...tail);
  return { flap, collar, badge };
}

function leg(body: Group, sew: Sew, s: number) {
  const thigh = pivot(body, 81 * s, -267);
  sew(
    thigh,
    voxels(
      [
        [-172, 60, 60],
        [-80, 88, 92],
        [0, 78, 80],
        [26, 50, 50],
      ],
      28,
      () => Ink,
      0.8,
    ),
  );
  const calf = pivot(thigh, 0, -164);
  sew(
    calf,
    voxels(
      [
        [-150, 56, 58],
        [-96, 66, 66],
        [0, 62, 64],
        [26, 44, 44],
      ],
      28,
      (y) => (y < -84 && y > -112 ? Brass : Ink),
      0.8,
    ),
    // A ceramic knee pad keeps the joint covered.
    ...cased(Cream, 5, tile(38, 42, 14, 18).translate(0, 6, 72)),
    ...tint(Brass, tile(20, 4, 1, 4).translate(0, 18, 84), tile(20, 4, 1, 4).translate(0, -6, 84)),
  );
  const shoe = pivot(calf, 0, -142);
  sew(
    shoe,
    ...cased(
      Cream,
      7,
      form(
        [
          [-56, 94, 157, 0, 49],
          [-24, 96, 158, 0, 48],
          [-1, 92, 147, 0, 40],
          [22, 83, 116, 0, 14],
          [52, 78, 90, 0, -9],
          [78, 76, 87, 0, -12],
          [89, 55, 63, 0, -13],
          [89, 0, 0],
        ],
        0.72,
      ),
    ),
    ...tint(
      Ink,
      form(
        [
          [-91, 0, 0],
          [-87, 88, 151, 0, 47],
          [-76, 101, 165, 0, 49],
          [-49, 101, 167, 0, 48],
          [-41, 97, 163, 0, 48],
        ],
        0.66,
      ),
    ),
    ...tint(
      Gold,
      form(
        [
          [-70, 103, 168, 0, 49],
          [-60, 103, 169, 0, 49],
        ],
        0.66,
      ),
    ),
    ...tint(
      Violet,
      form([
        [39, 82, 98, 0, -13],
        [63, 84, 100, 0, -13],
        [79, 77, 88, 0, -12],
      ]),
    ),
    ...tint(Brass, tile(35, 16, 6, 10).translate(0, 56, 88)),
    ...tint(
      Ink,
      ...[0, 1, 2].map((i) =>
        thread(7, [-64, 11 + i * 12, 124 - i * 19], [0, 25 + i * 13, 137 - i * 21], [64, 11 + i * 12, 124 - i * 19]),
      ),
    ),
    ...tint(
      Violet,
      ...sides.map((k) =>
        plate(
          [
            [-89, -33],
            [-6, -27],
            [78, 27],
            [37, 24],
            [-16, 1],
          ],
          5,
        )
          .rotateY((k * PI) / 2)
          .translate(92 * k, 0, 13),
      ),
    ),
  );
  return { thigh, calf, shoe, s };
}

function hand(body: Group, sew: Sew, s: number) {
  const shoulder = pivot(body, 165 * s, -48);
  sew(
    shoulder,
    voxels(
      [
        [-150, 66, 66],
        [-104, 80, 82],
        [-40, 82, 86],
        [16, 70, 72],
        [50, 40, 44],
      ],
      28,
      (y, x, z) => (y < -112 ? (rand(x, y, z + s) < 0.42 ? undefined : Ink) : y < -84 ? Brass : Cream),
      0.82,
    ),
    // Where the arm should be there is only signal.
    ...tint(
      Signal,
      mote(18, [18, -170, 10], [3, -12, 4], 0),
      mote(13, [-22, -178, -8], [-4, -16, 0], 2),
      mote(10, [2, -196, -20], [2, -14, -3], 4),
    ),
  );
  const fist = pivot(body);
  fist.scale.x = s;
  fist.rotation.order = 'YXZ';
  sew(
    fist,
    ...tint(
      Ink,
      form([
        [-38, 0, 0],
        [-30, 66, 51],
        [14, 79, 65],
        [61, 70, 58],
        [82, 0, 0],
      ]),
    ),
    ...cased(
      Cream,
      7,
      form([
        [-67, 0, 0],
        [-65, 52, 52],
        [-58, 79, 66],
        [-41, 87, 76],
        [-9, 82, 72],
        [0, 71, 64],
      ]),
    ),
    ...tint(
      Brass,
      form([
        [-65, 52, 52],
        [-57, 79, 67],
        [-47, 86, 73],
      ]),
    ),
    ...tint(
      Gold,
      form([
        [-30, 88, 78],
        [-23, 88, 78],
      ]),
    ),
    ...tint(
      Brass,
      tile(15, 15, 4, 3)
        .rotateZ(PI / 4)
        .translate(0, -31, -79),
    ),
    ...tint(
      Signal,
      tile(8, 8, 2, 3)
        .rotateZ(PI / 4)
        .translate(0, -31, -85),
    ),
    ...cased(Cream, 6, orb(32, 54, 32).rotateZ(0.46).translate(-65, 43, 19)),
  );
  const knuckles = pivot(fist, 0, 57);
  sew(
    knuckles,
    ...cased(
      Cream,
      6,
      ...[-1, 0, 1].map((i) =>
        orb(26, 55 - i * i * 7, 33)
          .rotateZ(-i * 0.09)
          .translate(49 * i, 22 - i * i * 6, 6),
      ),
    ),
  );
  return { shoulder, fist, knuckles, s };
}

const PLAY = [
  [-15, -14],
  [-15, 14],
  [17, 0],
];
/** An access card with a gate, a play mark, or the diamond of the one he recommends. */
function pass(kind: number) {
  const icon = [
    tile(15, 15, 2, 2).rotateZ(PI / 4),
    plate(PLAY, 2),
    plate(
      PLAY.map(([x, y]) => [y, x]).reverse(),
      2,
    ),
  ][kind];
  return [
    ...cased(kind ? Brass : Gold, 6, tile(72, 110, 13, 7)),
    ...tint(Ink, tile(65, 103, 10, 4).translate(0, 0, 7), tile(65, 103, 10, 4).translate(0, 0, -7)),
    ...tint(kind ? Signal : Hot, ring(36, 6).translate(0, 26, 11), ring(36, 6).translate(0, 0, -11)),
    ...tint(Hot, icon.translate(0, 26, 12), tile(41, 5, 2, 2).translate(0, -44, 12)),
    ...tint(Gold, tile(25, 4, 2, 2).translate(-16, -64, 12), tile(33, 4, 2, 2).translate(-8, -81, 12)),
  ];
}

function inventory(body: Group, sew: Sew) {
  const cards = [1, 2, 0, 1, 2].map((kind) => {
    const card = pivot(body);
    card.rotation.order = 'YXZ';
    sew(card, ...pass(kind));
    return card;
  });
  // The card that needs a yes: a slot for it, empty.
  const offer = pivot(body);
  sew(
    offer,
    ...cased(Quest, 7, tile(80, 104, 13, 9)),
    ...tint(Ink, tile(70, 94, 10, 5).translate(0, 0, 8), tile(70, 94, 10, 5).translate(0, 0, -8)),
    ...tint(Quest, ...[0, 1, 2, 3].map((i) => tile(23, 5, 1, 3).translate(0, 37, 0).rotateZ((i * PI) / 2).translate(0, 22, 13))),
    ...tint(Hot, tile(14, 14, 2, 3).rotateZ(PI / 4).translate(0, 22, 13), tile(46, 7, 2, 3).translate(0, -56, 13)),
  );
  // The signs every player knows. Ink behind them, so they survive the sun.
  const sign = (art: string, size: number, kind: Dye) => {
    const g = pivot(body);
    sew(
      g,
      ...tint(kind, ...bitmap(art, size, size * 1.1, 4)),
      ...tint(Ink, ...bitmap(art, size, size * 0.7, -15)),
    );
    return g;
  };
  const alert = sign('###/###/###/###/.#./.../###/###', 41, Quest);
  const tick = sign('......#/.....##/#...##./##.##../.###.../..#....', 39, Prize);
  // What he makes while he waits: an arch, one block at a time.
  const craft = pivot(body);
  const B = 56;
  const plan: number[][] = [];
  for (let y = 0; y < 2; y++) for (const s of sides) plan.push([1.5 * s, y]);
  plan.push([-1.5, 2], [1.5, 2], [-0.5, 2], [0.5, 2], [0, 3]);
  sew(
    craft,
    ...plan.flatMap(([x, y], i) => {
      const at: Pt = [x * B, (y + 0.5) * B, 0];
      const last = i === plan.length - 1;
      const box = tile(B / 2 - 4, B / 2 - 4, 4, B - 12).translate(...at);
      const line = tile(B / 2 - 9, 2, 1, 4).translate(at[0], at[1] + (last ? 0 : 8), B / 2 - 2);
      const pieces = [...tint(last ? Hot : Block, box), ...tint(last ? Signal : Ink, line)];
      // Every piece of a block travels with it.
      for (const g of pieces) {
        mark(g, ...at, i);
        g.setAttribute('cell', new Float32BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(0), 1));
        if (g !== pieces[0] || last) fill(g, 'dye', 1, Block);
      }
      return pieces;
    }),
  );
  const pad = pivot(body);
  sew(
    pad,
    // His drawing of it, standing behind the blocks.
    ...tint(Ink, tile(2 * B + 9, 1.5 * B + 12, 14, 3).translate(0, 1.5 * B + 14, -B / 2 - 6)),
    ...tint(
      Signal,
      tile(1.5, 1.5 * B, 1, 1).translate(-1.02 * B, 1.5 * B + 12, -B / 2 - 2),
      tile(1.5, 1.5 * B, 1, 1).translate(1.02 * B, 1.5 * B + 12, -B / 2 - 2),
      ...[1, 2].map((i) => tile(2 * B, 1.5, 1, 1).translate(0, i * B + 10, -B / 2 - 2)),
    ),
    ...cased(Brass, 5, tile(142, 62, 12, 8).rotateX(PI / 2)),
    ...tint(Ink, tile(134, 54, 10, 8).rotateX(PI / 2).translate(0, 4, 0)),
    ...tint(Signal, ...[-2, -1, 0, 1, 2].map((i) => tile(2, 52, 1, 3).rotateX(PI / 2).translate(i * B, 11, 0))),
  );
  // Sound arriving at the headset, in brackets.
  const waves = pivot(body);
  sew(
    waves,
    ...[0, 1, 2].flatMap((i) =>
      cased(Wave, 5, new TorusGeometry(92 + i * 50, 11, 4, 14, 1.3).rotateZ(PI - 0.65)).map((g) => mark(g, 0, 0, 0, i)),
    ),
  );
  const loot = Array.from({ length: 12 }, (_, i) => {
    const shard = pivot(body);
    sew(
      shard,
      ...tint(
        i % 3 ? Prize : Hot,
        ...(i % 3 ? [cube(30, 0, 0, 0)] : bitmap('.#./###/.#.', 17, 17)),
      ),
    );
    return shard;
  });
  return { cards, offer, alert, tick, craft, pad, waves, loot };
}

/** His nameplate. It belongs to the interface, so it follows the figure but never tilts with it. */
function nameplate(parent: Group, sew: Sew) {
  const tag = pivot(parent);
  const face = (back: boolean) => {
    const pieces = [
      ...tint(Hot, ...bitmap(word('SKIP'), 12.5, 5, 1).map((g) => g.translate(-20, 14, 13))),
      ...Array.from({ length: 10 }, (_, i) => tint(Meter, mark(tile(7.5, 7, 1, 3).translate(-94 + i * 20.8, -37, 12), 0, 0, 0, i / 10))[0]),
      ...tint(Signal, tile(11, 11, 2, 3).rotateZ(PI / 4).translate(88, 14, 12)),
    ];
    if (back) for (const g of pieces) g.rotateY(PI);
    return pieces;
  };
  sew(
    tag,
    ...cased(Brass, 4, tile(120, 60, 12, 7)),
    ...tint(Ink, tile(114, 54, 10, 14)),
    ...face(false),
    ...face(true),
    ...tint(Brass, tile(22, 2.5, 1, 3).translate(-143, 0, 0), cube(11, -168, 0, 0)),
  );
  return tag;
}

// A compressed version of the spawn effect remains in the gap under the deck.
function pixels(parent: Group) {
  const group = pivot(parent);
  const uniforms = {
    t: { value: 0 },
    amount: { value: 0 },
    scatter: { value: 0 },
    tint: { value: new Color() },
    top: { value: 0 },
  };
  const cubes: BufferGeometry[] = [];
  for (let i = 0; i < 148; i++) {
    const box = new BoxGeometry(1, 1, 1);
    box.setAttribute('seed', new Float32BufferAttribute(new Float32Array(24).fill(i), 1));
    cubes.push(box);
  }
  const tiles = new Mesh(
    mergeGeometries(cubes),
    new ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
    uniform float t,amount,top,scatter;
    attribute float seed;
    varying float lit;
    float rand(float n){return fract(sin(n*83.789+8.31)*3189.147);}
    void main(){
      float r=rand(seed),a=6.283*rand(seed+18.3),f=fract(r+t*(.34+.2*rand(seed+3.)));
      float size=(8.+15.*rand(seed+1.5))*sin(f*3.14159);
      vec3 p=vec3(cos(a)*2.,0.,sin(a))*(45.+115.*f)*sqrt(r);
      p.y=43.+f*(top-43.);
      if(seed>42.){
        float y=clamp(1850.-amount*2140.,100.,1670.);
        p=vec3(cos(a)*345.,-480.+f*525.,sin(a)*296.)*(.48+r*.91);
        p.y+=y;
        p=38.*floor(p/38.);
        size*=1.66*scatter*smoothstep(40.,165.,p.y);
      }
      lit=.31+.65*rand(seed+9.);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p+size*position,1.);
    }`,
      fragmentShader: /* glsl */ `
    uniform vec3 tint;
    varying float lit;
    void main(){
      gl_FragColor=vec4(tint*lit,1.);
      #include <colorspace_fragment>
    }`,
    }),
  );
  tiles.frustumCulled = false;
  const light = new Mesh(
    new CylinderGeometry(341, 61, 1, 48, 1, true).translate(0, 0.5, 0).scale(1, 1, 0.55),
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `varying vec2 st;
        void main(){st=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;uniform vec3 tint;uniform float t;
        void main(){
          float rays=pow(.5+.5*cos(st.x*125.66+t*.56),10.);
          gl_FragColor=vec4(tint,(.27+.32*rays)*pow(1.-st.y,1.72));
          #include <colorspace_fragment>
        }`,
    }),
  );
  light.position.y = 32;
  group.add(tiles, light);
  return { group, uniforms, light };
}

/** Where each hand goes in each state: position, turn (yaw, pitch, roll), and how far it closes. */
type Grip = [x: number, y: number, z: number, yaw: number, pitch: number, roll: number, curl: number];
type Pose = 'idle' | 'listening' | 'thinking' | 'speaking' | 'asking' | 'approved';
const POSES: Pose[] = ['idle', 'listening', 'thinking', 'speaking', 'asking', 'approved'];
// The first of each pair is his right hand, on the viewer's left. x runs outward from the body.
const HANDS: Record<Pose, [Grip, Grip]> = {
  idle: [
    [282, -236, 20, -0.5, 2.8, -0.24, 1],
    [318, -158, 104, -0.3, 2.5, -0.5, 0.7],
  ],
  listening: [
    [318, 96, 74, -0.95, 0.05, 0.1, 0.25],
    [246, -222, -60, -0.4, 2.8, -0.2, 1],
  ],
  thinking: [
    [222, -84, 268, -1.3, 0.35, 0, 0.35],
    [222, -84, 268, -1.3, 0.35, 0, 0.35],
  ],
  speaking: [
    [392, -118, 168, -2.2, -1.25, 0, 0.2],
    [392, -118, 168, -2.2, -1.25, 0, 0.2],
  ],
  asking: [
    [262, -92, 330, -2.9, -1.3, 0, 0.1],
    [262, -236, -20, -0.5, 2.7, -0.3, 1],
  ],
  approved: [
    [342, 212, 20, -0.2, 0, -0.3, 1.25],
    [336, 262, 30, -0.2, 0, -0.24, 1.25],
  ],
};
/** Ears: how far each leans out, how far it tips forward, and how far the hinge folds outward. */
const EARS: Record<Pose, [Pt, Pt]> = {
  idle: [
    [0.5, -0.24, 0.12],
    [0.5, -0.1, 1.72],
  ],
  listening: [
    [0.02, 0.16, -0.04],
    [0.26, 0.16, -0.1],
  ],
  thinking: [
    [0.72, -0.1, 1.5],
    [0.72, -0.1, 1.5],
  ],
  speaking: [
    [0.34, -0.1, -0.1],
    [0.52, -0.1, 0.42],
  ],
  asking: [
    [1.12, 0, -1.02],
    [1.12, 0, -1.02],
  ],
  approved: [
    [0.86, -0.25, -0.3],
    [0.86, -0.25, -0.3],
  ],
};

export function lucius2(): Candidate {
  const root = new Group(),
    rig = pivot(root);
  rig.scale.setScalar(0.001);
  const { sew, u } = projection();
  const deck = pivot(rig);
  const reader = projection();
  reader.sew(
    deck,
    ...cased(Brass, 7, tile(461, 184, 56, 34)),
    ...tint(Ink, tile(448, 171, 52, 18).translate(0, 0, 20)),
    ...tint(Ink, tile(448, 171, 52, 18).translate(0, 0, -20)),
    ...tint(Brass, tile(36, 36, 4, 3).rotateZ(PI / 4).translate(372, 0, 32)),
    ...tint(Hot, tile(19, 19, 3, 3).rotateZ(PI / 4).translate(372, 0, 38)),
    ...tint(Violet, tile(26, 171, 2, 3).translate(-262, 0, 31)),
    ...tint(Brass, ...sides.map((k) => tile(300, 3, 2, 2).translate(20, 146 * k, 32))),
    ...tint(Brass, tile(44, 56, 8, 4).translate(-362, 0, 32)),
    ...tint(Ink, ...[-1, 0, 1].map((i) => tile(38, 3, 1, 3).translate(-362, i * 24, 37))),
    ...tint(Signal, ...[-1, 0, 1].map((i) => chevron(64, i * 60, 4).rotateZ(-PI / 2).translate(i, 0, -33))),
  );
  // Logged off, the card stands up and turns out to be him, asleep.
  const doze = pivot(deck, 0, 0, 34);
  doze.rotation.z = -PI / 2;
  reader.sew(
    doze,
    ...tint(Hot, ...sides.map((s) => thread(9, [76 * s - 40, 232, 0], [76 * s - 18, 213, 0], [76 * s + 18, 213, 0], [76 * s + 40, 232, 0]))),
    ...tint(Hot, thread(6, [-17, 166, 0], [-6, 158, 0], [6, 158, 0], [17, 166, 0])),
    ...tint(Signal, ...sides.flatMap((s) => [0, 1, 2].map((i) => tile(4, 10, 2, 2).rotateZ(-0.4).translate(s * 110 + (i - 1) * 14, 180, 0)))),
    ...tint(Gold, ...bitmap(word('AFK'), 23, 9, 2).map((g) => g.translate(0, -62, 0))),
  );
  const naps = sides.map((s) => {
    const { ear, tip } = hare(doze, reader.sew, s);
    ear.position.set(94 * s, 462, -32);
    return { s, ear, tip };
  });
  const snores = [0, 1, 2].map(() => {
    const z = pivot(rig);
    reader.sew(
      z,
      ...tint(Gold, ...bitmap(GLYPH.Z, 15, 15, 2)),
      ...tint(Ink, ...bitmap(GLYPH.Z, 15, 9, -10)),
    );
    return z;
  });

  const base = pivot(rig);
  const plinth = projection();
  plinth.sew(
    base,
    ...tint(
      Brass,
      form(
        [
          [1, 0, 0],
          [1, 148, 148],
          [6, 166, 166],
          [14, 166, 166],
          [22, 144, 144],
          [23, 0, 0],
        ],
        1,
        64,
      ),
    ),
    ...tint(Black, orb(138, 10, 138).translate(0, 22, 0)),
    ...tint(Gold, ring(114, 4).rotateX(PI / 2).translate(0, 29, 0)),
    ...tint(Signal, ring(76, 5).rotateX(PI / 2).translate(0, 31, 0)),
    ...tint(Hot, orb(40, 6, 40).translate(0, 33, 0)),
  );
  const cloud = pixels(rig);
  cloud.group.position.y = 1;
  const projector = glow(TONE.light, 488);
  projector.position.y = 56;
  base.add(projector);
  const body = pivot(rig);
  const { head, parts, grin, rank } = helmet(body, sew);
  const legs = sides.map((s) => leg(body, sew, s));
  const arms = sides.map((s) => hand(body, sew, s));
  const { flap, collar, badge } = jacket(body, sew);
  const { cards, offer, alert, tick, craft, pad, waves, loot } = inventory(body, sew);
  const tag = nameplate(rig, sew);
  // Studio and hall both enable shadow casting on opaque bodies after creation.
  // Keep the emitter grounded, but suppress silhouettes of unspawned fragments.
  const holograms: Mesh[] = [];
  for (const part of [body, deck, cloud.group, tag, ...snores])
    part.traverse((o) => {
      if (o instanceof Mesh) holograms.push(o);
    });

  const yaw = new Follow(),
    pitch = new Follow(),
    talk = new Follow(0, 0.065);
  // Each pose arrives on its own spring, so it runs past its mark and comes back.
  const pose: Record<Pose, number> = { idle: 1, listening: 0, thinking: 0, speaking: 0, asking: 0, approved: 0 };
  const springs = POSES.map((p) => new Spring(p === 'idle' ? 1 : 0, p === 'asking' || p === 'approved' ? 210 : 170, p === 'asking' || p === 'approved' ? 14 : 18));
  const flops = sides.map(() => new Spring(0, 120, 8));
  const trail = new Spring(0, 90, 10),
    surge = new Spring(0, 90, 10);
  let mood = 'idle',
    age = 9;
  // Solve height in rig space using a loop of support points on the sole.
  const contact = Array.from({ length: 24 }, (_, i) => {
    const a = (TAU * i) / 24;
    return new Vector3(88 * sin(a), -87, 47 + 151 * cos(a));
  });
  const sample = new Vector3(),
    up = new Vector3(),
    down = new Vector3(0, -1, 0),
    aim = new Vector3(),
    turn = new Quaternion(),
    flat = new Quaternion(),
    upright = new Quaternion();
  const show = (g: Group, amount: number) => {
    g.visible = amount > 0.01;
    g.scale.setScalar(max(0.001, amount));
  };
  const swell = (x: number) => sin(PI * sat(x));

  return {
    root,
    update(frame) {
      const { weight: w, reduced, night, presence, travel, look } = frame;
      const dt = reduced ? 0 : frame.dt,
        t = reduced ? 0 : frame.time;
      const beat = reduced ? 0 : frame.beat;
      if (frame.mood !== mood) {
        mood = frame.mood;
        age = 0;
      }
      age = dt > 0 ? min(9, age + dt) : 9;
      const x = yaw.to(look.yaw, dt),
        nod = pitch.to(look.pitch, dt);
      const voice = talk.to(reduced ? w.speaking * 0.5 : frame.voice, dt);
      const dx = reduced ? 0 : tanh(travel.x),
        dz = reduced ? 0 : tanh(travel.z);
      const sway = trail.to(dx, dt),
        push = surge.to(dz, dt);
      const away = w.unbound;

      // The two states that matter wait a moment in a crouch before they go.
      const hold = smooth((age - 0.13) / 0.1);
      for (let i = 0; i < POSES.length; i++) {
        const p = POSES[i];
        const goal = p === 'asking' ? w['needs-you'] * (mood === 'needs-you' ? hold : 1) : p === 'approved' ? w.approved * (mood === 'approved' ? hold : 1) : w[p];
        pose[p] = springs[i].to(goal, dt);
      }
      const { idle, listening, thinking, speaking, asking, approved } = pose;
      const loud = mood === 'needs-you' || mood === 'approved';
      const windup = loud ? swell(age / 0.3) : 0;
      const hop = mood === 'approved' ? 4 * sat((age - 0.17) / 0.56) * (1 - sat((age - 0.17) / 0.56)) : 0;
      const wave = sin(2.1 * t) * (1 - 0.7 * sat(listening)) * (1 - away);
      const seat = smooth(thinking);

      if (holograms.length) {
        for (let i = 0; i < holograms.length; i++) holograms[i].castShadow = false;
        holograms.length = 0;
      }
      root.visible = presence > 0.002;
      root.getWorldPosition(u.origin.value);
      root.getWorldQuaternion(turn);
      u.wake.value.set(-0.13 * sway, 0.03 * abs(sway), -0.13 * push).applyQuaternion(turn);
      const awake = presence * (1 - away);
      u.t.value = t;
      u.night.value = night;
      u.awake.value = awake;
      u.yes.value = sat(w.approved);
      u.ask.value = sat(w['needs-you']);
      u.voice.value = voice;
      // A dropped frame at each change of mood, and a hiccup once in a while.
      const hiccup = t % 7.3 > 7.16 && idle > 0.5 ? 0.5 : 0;
      u.glitch.value = reduced ? 0 : max(hiccup, 1 - smooth(age / 0.2));
      const lap = reduced ? 6.62 : (t * 2.3) % 13;
      u.build.value = lap;
      u.level.value =
        0.62 * idle +
        listening * (0.45 + 0.3 * sin(t * 6.1) * sin(t * 2.3)) +
        thinking * sat(lap / 9.4) +
        speaking * (0.15 + 0.95 * voice) +
        asking +
        approved * 1.1;

      body.visible = awake > 0.005;
      body.position.set(
        -30 * listening,
        992 + 13 * wave - 84 * windup + 95 * hop + 34 * approved - 30 * listening - 40 * thinking - 52 * asking,
        14 * listening + 26 * thinking - 34 * windup - 8 * asking,
      );
      body.rotation.set(
        0.05 + 0.17 * listening - 0.05 * thinking + 0.13 * asking - 0.13 * windup - 0.06 * approved + 0.2 * push,
        0.31 * x - 0.37 + 0.16 * thinking + 0.26 * speaking + 0.2 * asking + 0.22 * approved,
        0.1 - 0.03 * listening - 0.27 * sway - 0.1 * (thinking + speaking) - 0.13 * asking - 0.16 * approved,
        'YXZ',
      );
      head.rotation.set(
        nod * 0.72 - 0.05 - 0.12 * listening + 0.27 * thinking - 0.05 * asking - 0.12 * approved - 0.05 * voice,
        0.69 * x + 0.35 - 0.12 * listening - 0.16 * thinking - 0.24 * speaking - 0.17 * asking - 0.2 * approved,
        -0.05 * idle + 0.17 * listening + 0.05 * thinking * sin(t * 1.3) + 0.1 * speaking * sin(t * 1.9) + 0.08 * approved,
        'YXZ',
      );
      flap.rotation.set(0.1 * sin(3 * t), -0.3 - 0.5 * sway, 0.12 + 0.12 * wave + 0.25 * abs(sway) - 0.4 * push + 0.5 * hop - 0.3 * windup);
      collar.rotation.set(0, 0, 0.12 - 0.05 * sway);
      show(badge, 1 - seat * 0.98);
      badge.rotation.set(-body.rotation.x * 0.6 + 0.3 * windup - 0.3 * push, 0, -body.rotation.z * 0.7 + 0.35 * sway + 0.04 * wave);
      collar.position.y = 6 * hop + 3 * wave;
      show(rank, 1 - sat(asking * 1.4) - sat(approved * 1.4));
      rank.position.y = 256 + 8 * wave + 11 * beat;
      grin.scale.set(1 + 0.3 * approved - 0.4 * asking - 0.3 * thinking, max(0.2, 1 + voice * 2.1 - 0.4 * thinking - 0.3 * asking), 1);

      const blink = reduced ? 0 : sat(1 - abs((t % 4.8) - 2.5) * 13);
      for (let i = 0; i < 2; i++) {
        const { s, ear, tip, eye, light, happy } = parts[i];
        const joy = sat(approved);
        show(happy, joy);
        eye.visible = joy < 0.74;
        eye.position.set(85 * s + 9 * x, -6 + 6 * listening - 9 * nod - 20 * thinking, 226);
        eye.scale.set(
          1 + 0.16 * listening + 0.12 * asking,
          max(0.03, (1 - blink * 0.96) * (1 + 0.2 * listening - 0.82 * joy - 0.42 * thinking + 0.14 * asking)),
          1,
        );
        eye.rotation.z = -s * (0.07 + 0.2 * asking);
        light.material.opacity = (0.42 + 0.19 * night) * smooth((awake - 0.4) * 3);
        let out = 0,
          fore = 0,
          fold = 0;
        for (let j = 0; j < POSES.length; j++) {
          const p = POSES[j],
            e = EARS[p][i];
          out += pose[p] * e[0];
          fore += pose[p] * e[1];
          fold += pose[p] * e[2];
        }
        ear.rotation.set(
          fore - 0.2 * push + 0.03 * sin(2 * t + s) * idle - 0.3 * hop,
          0.12 * s,
          -s * (out + 0.25 * hop - 0.12 * windup + 0.04 * wave) + 0.12 * sway,
        );
        // The ear is mirrored with its side, so its hinge always folds the same way.
        const flop = flops[i].to(fold + 0.5 * windup - 0.5 * hop + s * 0.4 * sway + 0.45 * voice * (s > 0 ? 1 : 0.4), dt);
        tip.rotation.z = -min(1.9, max(-1.3, flop + 0.07 * wave));
        tip.rotation.x = -0.25 * push;

        const left = i === 0;
        const { thigh, calf, shoe } = legs[i];
        const up1 = max(0, 1 - seat);
        const bend = left ? 0.72 + 0.16 * abs(dx) : 0.14;
        const kick = left ? 0.6 * approved + 0.7 * hop : 0.3 * approved + 0.85 * hop;
        const crouch = 0.62 * windup + (left ? 0.05 : 0.22) * asking;
        const swing = 0.16 * sin(2.4 * t + i * PI);
        thigh.rotation.set(
          (-bend - 0.18 * listening - kick - crouch) * up1 - 1.44 * seat,
          0.18 * s * up1,
          s * ((left ? 0.38 : 0.08) + 0.12 * approved) * up1 + 0.1 * s * seat,
        );
        calf.rotation.x = (1.54 * bend + 0.24 * listening + 1.1 * kick + 2 * crouch) * up1 + (1.24 + swing) * seat;
        shoe.rotation.set((-0.27 * bend - 0.1 * listening - crouch) * up1 + 0.3 * seat, 0.48 * s * up1 + 0.12 * s * seat, -s * 0.09);

        const { shoulder, fist, knuckles } = arms[i];
        const g = GRIP;
        g.fill(0);
        for (let j = 0; j < POSES.length; j++) {
          const p = POSES[j],
            h = HANDS[p][i];
          for (let k = 0; k < 7; k++) g[k] += pose[p] * h[k];
        }
        const accent = speaking * voice * (left ? 0.6 : 1);
        // Pat each block down as it lands.
        const pat = seat * swell((lap % 2) / 2 - (left ? 0 : 0.5)) * (lap < 9.4 ? 1 : 0);
        fist.position.set(
          s * (g[0] - 12 * pat),
          g[1] + 12 * wave * (1 - seat) + 58 * accent + 60 * hop - 40 * windup - 14 * pat,
          g[2] - 90 * windup * (left ? 1 : 0.3) + 26 * accent,
        );
        fist.rotation.set(g[4] - 0.3 * windup, s * g[3], s * g[5]);
        knuckles.rotation.x = g[6];
        aim.copy(fist.position).sub(shoulder.position).normalize();
        shoulder.quaternion.setFromUnitVectors(down, aim);
      }

      base.scale.setScalar(max(0.001, smooth(presence * 6)));
      projector.material.opacity = (0.59 + 0.22 * night) * (1 - 0.5 * away);
      for (const uniforms of [reader.u, plinth.u]) {
        uniforms.origin.value.copy(u.origin.value);
        uniforms.yes.value = u.yes.value;
        uniforms.ask.value = u.ask.value;
        uniforms.night.value = night;
        uniforms.t.value = t;
      }
      // He sits by having the card blink out from under his feet and load again behind his knees.
      reader.u.awake.value = 1 - 0.8 * smooth(5 * w.thinking * (1 - w.thinking));

      // The deck: under his feet, under his seat, or standing on its own.
      const stand = smooth((away - 0.3) / 0.62);
      const spin = mood === 'approved' ? TAU * smooth((age - 0.14) / 0.6) : 0;
      flat.setFromEuler(deck.rotation.set(-PI / 2 + (0.08 + 0.05 * wave) * (1 - seat), (-0.16 + 0.12 * sway) * (1 - seat) + body.rotation.y * seat, (-0.54 + 0.08 * x) * (1 - seat) + spin, 'YXZ'));
      upright.setFromEuler(deck.rotation.set(-0.05, 0.75 * x - 0.12 + 0.05 * sin(0.8 * t), PI / 2 + 0.05, 'YXZ'));
      up.set(0, 0, 1).applyQuaternion(flat);
      let ground = Infinity;
      const foot = legs[1];
      for (let i = 0; i < contact.length; i++) {
        sample
          .copy(contact[i])
          .applyQuaternion(foot.shoe.quaternion)
          .add(foot.shoe.position)
          .applyQuaternion(foot.calf.quaternion)
          .add(foot.calf.position)
          .applyQuaternion(foot.thigh.quaternion)
          .add(foot.thigh.position)
          .applyQuaternion(body.quaternion)
          .add(body.position);
        ground = min(ground, sample.dot(up));
      }
      const stood = max(120, (ground - 32) / up.y - 105 * hop - 30 * approved);
      const sat0 = body.position.y - 402;
      const slide = -72 * seat;
      deck.quaternion.copy(flat).slerp(upright, stand);
      deck.position.set(
        slide * sin(body.rotation.y),
        (stood + (sat0 - stood) * seat) * (1 - stand) + (700 + 14 * sin(1.1 * t)) * stand,
        slide * cos(body.rotation.y),
      );
      deck.scale.setScalar(max(0.001, smooth(presence * 4)));
      show(doze, stand);
      for (const { s, ear, tip } of naps) {
        const grow = smooth((away - 0.55) / 0.4);
        ear.scale.set(s * 0.8 * grow, 0.8 * grow, 0.8 * grow);
        const twitch = s < 0 && !reduced ? swell(((t % 3.7) - 3.3) / 0.3) : 0;
        ear.rotation.z = -s * (0.3 + 0.03 * sin(1.1 * t) - 0.12 * twitch);
        tip.rotation.z = s > 0 ? -1.75 - 0.06 * sin(1.1 * t) : -0.12 + 0.3 * twitch;
      }
      for (let i = 0; i < 3; i++) {
        const f = reduced ? 0.25 + i * 0.25 : (t * 0.22 + i / 3) % 1;
        const z = snores[i];
        show(z, stand * smooth(f * 5) * smooth((1 - f) * 4) * (0.7 + 0.75 * f));
        z.position.set(236 + 110 * f + 14 * sin(f * 9), 1030 + 380 * f, 40);
        z.rotation.z = -0.16 + 0.1 * sin(f * 8);
      }

      const dust = cloud.uniforms;
      dust.t.value = t;
      dust.amount.value = awake;
      dust.scatter.value = smooth((1 - awake) * 5) * smooth(awake * 5);
      dust.tint.value.copy(u.gold.value).lerp(u.amber.value, u.ask.value).lerp(u.mint.value, u.yes.value);
      dust.top.value = max(70, (deck.position.y - 30) * (1 - stand) + 205 * stand);
      cloud.light.scale.y = dust.top.value - 32;
      cloud.group.scale.setScalar(smooth(presence * 4));

      // Interface.
      const plateIn = smooth((awake - 0.55) * 3);
      tag.position.set(450 - 7 * sway, body.position.y + 188 * (1 - approved) - 86 * approved + 5 * wave, 40);
      show(tag, plateIn);
      show(waves, sat(listening));
      waves.position.set(-262, 252, 20);
      waves.rotation.z = -0.3;
      for (let i = 0; i < 5; i++) {
        const j = i - 2;
        const k = smooth(speaking * 2.1 - (mood === 'speaking' ? 0.24 * i * (1 - sat(age / 0.6)) : 0.6));
        const a = -1.05 + (j * 0.38 + 1.05) * k;
        const card = cards[i];
        show(card, k * (i === 2 ? 0.96 : 0.84));
        const hopping = voice * (0.5 + 0.5 * sin(t * 8.3 + i * 2.1));
        card.position.set(420 * sin(a), -96 - 13 * j * j + (i === 2 ? 40 : 0) + 58 * hopping, 420 * cos(a));
        card.rotation.set(-0.12, a, -0.09 * j);
      }
      show(offer, asking);
      offer.position.set(-272, 62 + 9 * sin(3 * t) + 26 * beat, 338 + 14 * beat);
      offer.rotation.set(-0.08, 0.28 + 0.12 * sin(1.5 * t), 0.08);
      const bob = reduced ? 0 : abs(sin(2.6 * t)) * 14;
      show(alert, asking);
      alert.position.set(6, 578 + bob, 0);
      alert.rotation.set(0, 0.2, 0.1);
      show(tick, approved);
      tick.position.set(0, 548 + 26 * hop, 0);
      tick.rotation.set(0, 0.12, 0.08);
      const make = smooth((thinking - 0.35) / 0.55);
      show(pad, make);
      pad.position.set(0, -178, 296);
      show(craft, make * (1 - smooth((lap - 12.2) / 0.7)));
      craft.position.set(0, -168, 296);
      craft.rotation.y = pad.rotation.y = 0.16 * sin(0.9 * t);
      for (let i = 0; i < loot.length; i++) {
        const shard = loot[i],
          side = i % 2 ? 1 : -1;
        const burst = mood === 'approved' ? smooth((age - 0.15) / 0.3) : 1;
        show(shard, approved * (0.62 + 0.34 * sin(i * 5) + 0.5 * hop));
        shard.position.set(
          side * (120 + (190 + 90 * sin(i * 7.2) ** 2) * burst),
          -262 + 66 * i * burst + 22 * sin(t * 2.2 + i) + 27 * hop,
          60 * cos(i * 4),
        );
        shard.rotation.set(0.2, i % 3 ? 2 * t : 0.5 * sin(3 * t), i % 3 ? 0.4 : 0);
      }
    },
  };
}
const GRIP = new Array<number>(7).fill(0);
