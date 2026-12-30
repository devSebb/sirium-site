import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group,
  MathUtils, Mesh, Points, ShaderMaterial, Vector2, Vector3,
} from 'three';
import { TONE, type Candidate } from '../kit';
import { Engraving, Hair, Shade, Skin, type Point } from './etch';
import { bell, cos, limit, pi, sin } from './form';
import { sculpt } from './sculpt';

const { lerp, smoothstep } = MathUtils;
const { abs, cosh, exp, max, min, sqrt } = Math;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const sides = [-1, 1];
const sample = (n: number, fn: (u: number) => Point) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
const blend = (a: Point, b: Point, k: number): Point => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

// All the patterns are cut in millimetres. One indexed batch per articulated piece.
// A second, much sparser set of points records the optical spill along the filaments.
const BEARD = 7, SLEEVE = 8, SILK = 9, LAPEL = 10, TROUSER = 11, SHOE = 12, PALM = 13;
const TAIL = 14, VEIL = 15, THREAD = 16, GOLD = 17, RAIL = 18, HANGER = 19, PIER = 20, DECK = 21, LAMP = 22, SHAFT = 23;
type Path = (t: number) => Point;
type Sheet = (u: number, v: number) => Point;

function spline(rows: number[][], t: number, i: number) {
  const last = rows.length - 1, f = limit(t) * last, k = min(last - 1, Math.floor(f)), a = f - k;
  const p = rows[max(0, k - 1)][i], q = rows[k][i], r = rows[k + 1][i], s = rows[min(last, k + 2)][i];
  return q + .5 * a * (r - p + a * (2*p - 5*q + 4*r - s + a * (3*(q - r) + s - p)));
}

class Loom extends Engraving {
  xyz: number[] = [];
  grid: number[] = [];
  code: number[] = [];
  light: number[] = [];
  power: number[] = [];
  constructor(readonly portrait = false) { super(); }

  override patch(kind: number, cols: number, rows: number, draw: Sheet, pattern = 1, loop = false) {
    // Keep the fine samples across the facial relief. The back of the skull
    // beneath the swept hair needs only a third of the angular resolution.
    const skull = this.portrait && kind === Skin && this.xyz.length === 0;
    if (skull) cols = 96;
    const start = this.xyz.length / 3, stride = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) for (let i = 0; i < stride; i++) {
      const u = i / cols, v = j / rows;
      const angle = skull ? (i + 2*MathUtils.clamp(i - 36,0,24))/144 : u;
      const [x, y, z] = draw(angle, v);
      this.xyz.push(x, y, this.portrait && z < 0 ? .82 * z : z);
      this.code.push(u, v, kind, pattern);
      if (i === cols || j === rows) continue;
      const a = start + j * stride + i, b = start + j * stride + (i + 1) % stride;
      this.grid.push(a, b, b + stride, a, b + stride, a + stride);
    }
  }

  loft(kind: number, rows: number[][], cols = 28, adjust?: (p: Point, a: number, t: number) => void) {
    let y = 0, rx = 0, rz = 0, x = 0, z = 0;
    this.patch(kind, cols, (rows.length - 1) * 3, (u, t) => {
      if (!u) {
        y = spline(rows, t, 0); rx = spline(rows, t, 1); rz = spline(rows, t, 2);
        x = spline(rows, t, 3); z = spline(rows, t, 4);
      }
      const a = 2 * pi * u;
      const p: Point = [x + rx * sin(a), y, z + rz * cos(a)];
      adjust?.(p, a, t);
      return p;
    }, 1, true);
  }

  bead(kind: number, p: Point, rx: number, ry = rx, rz = rx, n = 10) {
    this.patch(kind, n, Math.ceil(.65*n), (u, v) => {
      const a = 2*pi*u, b = (v - .5)*pi;
      return [p[0] + rx*cos(b)*sin(a), p[1] + ry*sin(b), p[2] + rz*cos(b)*cos(a)];
    }, 1, true);
  }

  haze(p: Point, energy: number) {
    this.light.push(...p);
    this.power.push(energy);
  }

  // Parallel transport keeps a fine elliptical section from twisting at an inflection.
  cable(kind: number, r: number, path: Path, steps: number, halo = 0, taper = 0, depth = 1, n = 5) {
    const pts = sample(steps, path);
    const normal = V(0,0,1), across = V(), dir = V(), prev = V();
    let w = r, p = pts[0], gap = 0;
    this.patch(kind, r < 2.1 ? 4 : n, steps, (u, t) => {
      if (!u) {
        const j = Math.round(t * steps);
        p = pts[j];
        dir.fromArray(pts[min(steps,j+1)]).sub(prev.fromArray(pts[max(0,j-1)])).normalize();
        if (abs(normal.dot(dir)) > .9999) normal.set(1,0,0);
        across.crossVectors(normal,dir).normalize();
        normal.crossVectors(dir,across);
        w = r * (.025 + .975 * Math.pow(max(0,sin(t*pi)), taper));
        if (halo) {
          const len = j ? dir.fromArray(p).distanceTo(prev) : 0;
          while (gap <= len) {
            this.haze(blend(pts[max(0,j-1)],p,gap / max(.001,len)), halo * w / r);
            gap += 14;
          }
          gap -= len;
        }
      }
      const x = cos(2*pi*u)*w, y = sin(2*pi*u)*w*depth;
      return [p[0]+x*across.x+y*normal.x, p[1]+x*across.y+y*normal.y, p[2]+x*across.z+y*normal.z];
    }, 1, true);
  }

  line(kind: number, r: number, pts: Point[], halo = 0, taper = 0, depth = 1, n = 6) {
    this.cable(kind, r, t => [spline(pts,t,0),spline(pts,t,1),spline(pts,t,2)], (pts.length-1)*3, halo,taper,depth,n);
  }

  mesh() {
    const geo = new BufferGeometry();
    geo.setAttribute('position',new Float32BufferAttribute(this.xyz,3));
    geo.setAttribute('weft',new Float32BufferAttribute(this.code,4));
    geo.setIndex(this.grid);
    geo.computeVertexNormals();
    return geo;
  }
}

function portrait() {
  const h = new Loom(true);
  const { skull, surface } = sculpt('concourse',h);
  const hairline = (a: number) => 94 + 99*limit((cos(a)+.16)/1.08) + 41*bell((abs(a)-1.55)/.36)
    + 17*bell((abs(a)-.8)/.34) - 14*bell((abs(a)-1.21)/.095) - 8*bell((a-.13)/.31);
  function crown(a: number, v: number, raise = 0): Point {
    const lift = sin(.5*pi*v), level = lerp(hairline(a),242,lift);
    const [x,,z] = skull(a,level);
    const ridge = 3.5 + 7*sin(pi*v) + raise + 1.1*sin(20*a + 6*v);
    const extent = ridge*cos(.5*pi*v);
    return [x + extent*sin(a) - 8*lift, level + (10+raise)*lift, z + extent*cos(a)-7*lift];
  }
  h.patch(Hair, 84, 19, (u,v) => crown((2*u-1)*pi,v), 74,true);
  h.patch(Hair, 84, 1, (u,v) => crown((2*u-1)*pi,0,-6*v), 74,true);
  // The silver streak starts in front of the ear and is combed back through the darker wave.
  for (const s of sides) {
    for (let i = 0; i < 10; i++) {
      const start = .92 + .069*i;
      const arc = sample(8, t => crown(s*(start+1.64*t),t*(.58-.038*i),2+2*sin(pi*t)));
      h.stroke(Hair,arc,4.8,3.1,.57,[s,.28,0],6,13);
    }
    h.stroke(Hair,[[s*69,123,28],[s*73,145,26],[s*77,162,21],
      [s*80,171,-15],[s*75,168,-58]],6.2,4.1,.6,[s,.1,.1],8,16);
    const brow = (t: number) => surface(s*(12+45*t),148 + 4.7*sin(t*pi) - 5*t + s*1.2,1.5);
    h.stroke(Shade,sample(8,brow),3.1,1.5,.43,[0,0,1],1,12);
    h.stroke(Hair,sample(8,t=>{ const p=brow(t); p[1]+=1.55; p[2]+=.9; return p; }),1.38,.7,.5,[0,0,1],3,12);
    for (let i=0; i<2; i++) {
      h.stroke(Shade, sample(6,t=>surface(s*(47+11*t),130-i*2+(1-4*i)*t,.34)),.33,.33,.52,[0,0,1],1,8);
    }
    h.stroke(Shade,sample(6,t=>surface(s*(4+9*t),96+1.6*sin(pi*t),1.1)),1.06,.59,.5,[0,0,1],1,10);
    // A clipped beard wraps over the jaw into the sideburn, leaving the smile free.
    h.patch(BEARD,36,9,(u,v)=>{
      const a = s*1.72*u;
      const top = 58 + 35*u + 52*bell((u-.84)/.17) - 6*bell((u-.35)/.15);
      const y = lerp(30+31*u*u,top,v);
      const [x,,z] = skull(a,y);
      const d = 1.4+3*sin(v*pi)+1.6*cos(u*pi);
      return [x + d*sin(a), y - (1-v)*(8+3*cos(u*pi)), z+d*cos(a)];
    }, 36);
    h.stroke(BEARD, sample(9,t=>surface(s*(-1+30*t),82-12*t*t*t,2.7)),4.65,2.55,.29,[0,0,1],9,14);
  }
  for (let i=0; i<2; i++) {
    h.stroke(Skin,sample(10,t=>surface((t-.5)*(68-12*i),163+5*i-2.1*sin(pi*t),.15)),.68,.46,.45,[0,0,1],1,12);
  }
  // Asymmetric windswept crest with individually lifted ends.
  for (let i=0; i<8; i++) {
    const f=i/7;
    const locks: Point[] = [
      [47-14*f,177+23*f,55-11*f],[34-25*f,217+25*f,86-8*f],
      [-18-23*f,253+10*sin(pi*f)-19*f,68-35*f],[-72-4*f,221-31*f,31-51*f],
      [-74+9*f,178-35*f,-25-58*f],[-48,117,-100],
    ];
    h.stroke(Hair,locks,13-2*f,11-1.5*f,.43,[.4,1,.5],13,22);
  }
  h.stroke(Hair,[[17,194,75],[-30,226,93],[-65,207,62],[-64,175,53],[-57,167,54]],
    4.4,3.3,.7,[0,0,1],7,19);
  // Lift the cheek and the end of the smile together on the underlying relief.
  for (let i=0; i<h.xyz.length; i+=3) {
    const x=abs(h.xyz[i]), y=h.xyz[i+1], z=h.xyz[i+2];
    if (z>43 && y<117) h.xyz[i+1] += 3.5*bell((x-25)/12)*bell((y-74)/15);
  }
  return h;
}

// The fitted coat and the loose back skirts share a waist. Each open gore has
// two independently moving edges with a catenary drawn between them.
function tailoring() {
  const body = new Loom(), skirts = new Loom(), lace = new Loom();
  body.loft(Skin,[[1420,78,70,0,-2],[1470,69,63,0,0],[1518,58,56,0,4],
    [1560,60,54,0,-1],[1614,58,47,0,-13]],32);
  body.loft(SILK,[
    [838,128,87,0,-11],[860,161,109,0,-14],[930,183,122,0,-11],[1007,169,113,0,-8],
    [1095,161,110,0,-5],[1208,186,121,0,-3],[1318,222,135,0,-5],[1392,255,121,0,-8],
    [1433,226,104,0,-8],[1456,135,84,0,-13],[1480,72,67,0,-4],
  ],52,(p,a,t)=>{
    p[2] += 2.8*cos(14*a-7*t)*bell((t-.43)/.21);
    p[1] += sin(a)*10*bell((t-.75)/.25);
  });
  body.loft(LAPEL,[[1421,92,89,0,1],[1465,76,74,0,1],[1491,72,70,0,2],
    [1501,69,68,0,2],[1498,63,63,0,2]],32,(p,a)=>{p[1]-=14*cos(a);});
  body.cable(GOLD,1.7,t=>[71*sin(2*pi*t),1494-14*cos(2*pi*t),2+70*cos(2*pi*t)],44,.19);
  // Tall divided collar. The bias lapels roll back over the shoulder.
  for (const s of sides) {
    const inner = [
      [0,1515,-91],[s*65,1514,-61],[s*83,1503,17],[s*61,1434,91],
      [s*32,1350,138],[-13,1240,125],[-38,1120,107],[-41,989,111],
    ];
    const outer = [
      [0,1540,-120],[s*87,1537,-86],[s*115,1516,22],[s*154,1420,82],
      [s*122,1353,124],[s*82,1257,122],[s*56-24,1130,110],[s*34-37,988,110],
    ];
    const lapel = (u: number, v: number): Point => {
      const p: Point=[0,0,0];
      for (let i=0; i<3; i++) p[i]=lerp(spline(inner,v,i),spline(outer,v,i),u);
      p[2]+=sin(u*pi)*(9+8*sin(v*pi)) + (s<0 ? 3 : 0);
      return p;
    };
    body.patch(LAPEL,8,30,lapel);
    for (const u of [0, .84, 1]) body.cable(u===.84 ? GOLD : THREAD,u===.84 ? 1.15 : 2.1,t=>lapel(u,t),34,.15);
    for (let i=0; i<4; i++) {
      const end = 1251+29*i;
      body.line(i===0 ? GOLD : THREAD, i===0 ? 1.8 : 1.1,[
        [s*67,1460+i*9,-74],[s*149,1450-i*2,-59],[s*209,1431-i*9,-2],
        [s*203,1399-i*12,62],[s*150,end+47,103],[s*105,end+15,119],[s*56,end,139],
      ],.12,.4);
    }
    // The same fall of cable is visible in the back view.
    for (let k=0; k<4; k++) {
      body.line(k===0 ? GOLD : THREAD,k===0 ? 2 : 1.35,[
        [s*196,1410+k*6,-60],[s*139,1309+k*28,-117],[s*65,1248+k*38,-135],
        [0,1234+k*41,-138],
      ],.16,.32);
    }
    body.line(THREAD,2,[[s*147,1444,-80],[s*93,1353,-135],[s*65,1170,-115],
      [s*82,1018,-110],[s*106,918,-115]],.18);
  }
  body.line(GOLD,2.8,[[0,1454,90],[0,1380,136],[0,1341,149],[-12,1294,146]],.44,.5);
  body.bead(GOLD,[0,1363,145],9,15,7);
  body.haze([0,1363,145],2);
  for (let i=0; i<3; i++) {
    const y=970+i*17;
    body.cable(i===2 ? GOLD : THREAD, i===1 ? 3.2 : 1.7,t=>{
      const a=t*2*pi;
      return [178*sin(a),y-16*cos(a-.5),-8+120*cos(a)];
    },44,.12);
  }
  // The centre of the back is cut long. On each flank the cloth pulls away
  // from the lining, exposing a fan of suspended threads through the split.
  function drape(s: number, u: number, v: number): Point {
    const a = .075+u*3.025 + (.28+.43*(1-u))*v*v;
    const hem = 805 - 544*Math.pow(sin(pi*.81*u),.82) + 56*sin(3*pi*u+.25) + s*45*sin(pi*u);
    const y = lerp(990-16*cos(a*s-.5),hem,v);
    const pleat = (11*sin(21*u-3*v+s) + 7*cos(41*u-4*v)) * v;
    const flare = v*v*(.91-.043*s);
    const w = 177 + 36*sin(v*pi*.81) + 143*flare + pleat;
    const d = 126 + 26*sin(v*pi*.65) + 84*flare + pleat;
    return [s*w*sin(a), y, -10 + d*cos(a) - 66*flare];
  }
  for (const s of sides) {
    for (const [u0,u1] of [[0,.32],[.42,.67],[.74,1]]) {
      const panel = (u: number,v: number) => drape(s,lerp(u0,u1,u),v);
      skirts.patch(TAIL,15,14,panel);
      for (const u of [0,1]) lace.cable(THREAD,2.25,t=>panel(u,t),21,.43,.14);
      for (const v of [.94,1]) lace.cable(v===1 ? GOLD : THREAD,1.95,t=>panel(t,v),18,.3);
      for (let j=0; j<4; j++) {
        const sweep = .15 + .16*j;
        lace.cable(j===3 ? GOLD : THREAD,j===3 ? 1.55 : 1.1,t=>{
          const p = panel(t,sweep+(.41-.083*j)*sin(t*pi));
          p[0]*=1.025;
          p[2]*=1.025;
          return p;
        },16,.21,.2);
      }
    }
    for (const start of [.32,.67]) {
      for (let j=1; j<=4; j++) {
        const u=start+j*(start===.32 ? .02 : .014);
        const thread = (v: number): Point => {
          const p = drape(s,u,v);
          p[1]-=v*v*82*sin(pi*j/5);
          p[0]+=s*36*sin(pi*v)*sin(pi*j/5);
          return p;
        };
        lace.cable(j===2 ? GOLD : THREAD,1.45,thread,16,.23);
        lace.bead(GOLD,thread(1),2.4,6,2.4,6);
        const bottom=thread(1);
        // The hem sends a pencil of light up through the spaces in the cloth.
        for (let plane=0; plane<2; plane++) skirts.patch(SHAFT,2,9,(b,v)=>{
          const p = thread(.22+.78*v), radius = (b-.5)*(46-33*v);
          return [p[0]+(plane?radius:0),p[1],p[2]+(plane?0:radius)];
        },bottom[0]*.033);
      }
    }
    // Glass between the two flying edges of the train.
    const outer = (t: number): Point => {
      const p = drape(s,.43,t);
      return [p[0]+s*42*t*t,p[1]+92*t*t,p[2]-41*t*t];
    };
    skirts.patch(VEIL,6,18,(u,v)=>blend(drape(s,.43,v),outer(v),u));
    for (let i=1; i<=4; i++) lace.cable(i===4 ? GOLD : THREAD,1.7,
      t=>blend(drape(s,.43,t),outer(t),i/4),18,.23,.24);
  }
  return {body,skirts,lace};
}

function leg(s: number) {
  const cloth = new Loom();
  cloth.loft(TROUSER,[
    [88,53,57,s*53,3],[125,69,72,s*53,4],[145,72,81,s*53,8],[197,63,73,s*51,3],
    [338,74,88,s*39,-6],[452,68,72,s*30,18],[491,74,79,s*30,18],[520,72,79,s*29,16],
    [676,87,87,s*19,5],[810,92,99,s*8,-3],[882,89,103,0,1],[944,81,87,0,-3],
  ],26,(p,a)=>{
    const fold = 5*sin(.097*p[1]+3*cos(a))*bell((p[1]-150)/63)+4*sin(p[1]*.11+1.4*sin(a))*bell((p[1]-492)/47);
    p[0]+=sin(a)*fold; p[2]+=cos(a)*fold+3*exp(-abs(sin(a)*8));
  });
  cloth.line(THREAD,1.8,[[s*84,920,0],[s*109,742,3],[s*106,533,6],[s*102,476,10],
    [s*113,337,1],[s*121,128,3]],.24);
  cloth.line(THREAD,1.4,[[s*7,868,99],[s*19,684,96],[s*30,491,102],
    [s*39,345,88],[s*53,145,92]],.21,.25);
  const boot = new Loom();
  boot.loft(SHOE,[[4,1,2,0,47],[5,55,127,0,47],[18,60,132,0,47],[27,59,131,0,47],
    [51,57,126,0,47],[65,52,114,0,41],[80,49,91,0,18],[99,49,70,0,-1],[153,49,62,0,-3]],26,
    (p,a,v)=>{p[0]*=1+.17*cos(a); p[1]-=11*max(0,cos(a))*sin(pi*v);});
  for (const y of [11,25]) boot.cable(y===11 ? GOLD : THREAD,1.9,t=>{
    const a = t*2*pi;
    return [60*sin(a)*(1+.17*cos(a)),y-6*max(0,cos(a)),47+132*cos(a)];
  },34,.3);
  boot.line(THREAD,1.8,[[-38,63,-42],[-53,78,25],[0,82,103],[53,78,25],[38,63,-42]],.25);
  return {cloth,boot};
}

function sleeve(fore: boolean, dissolve: boolean) {
  const sleeve = new Loom();
  const lengths = fore ? [
    [-10,44,41,0,0],[17,66,62,0,0],[48,70,65,0,-1],[126,61,57,0,2],[188,53,47,0,1],
    [212,57,51,0,1],[221,50,44,0,0],[255,48,43,0,0],[260,31,29,0,0],
  ] : [
    [-60,3,3,0,0],[-44,52,53,0,0],[2,81,85,0,0],[65,78,80,1,-1],[146,69,71,3,2],
    [199,67,67,1,2],[229,71,68,1,2],[252,64,65,1,1],[282,65,65,0,0],[311,57,56,0,0],[332,5,6,0,0],
  ];
  sleeve.loft(SLEEVE,lengths,26,(p,a,t)=>{
    const tuck = sin(p[1]*.115+3*cos(a)) * 4 * bell((t-.68)/.13);
    p[0]+=sin(a)*tuck; p[2]+=cos(a)*tuck;
  });
  for (let j=0; j<6; j++) {
    const a = pi*j/3;
    sleeve.cable(j===2 ? GOLD : THREAD,1.6,t=>{
      const v=fore ? t : .07+.89*t;
      const theta=a+.38*sin(pi*t);
      return [sin(theta)*(spline(lengths,v,1)+3), spline(lengths,v,0),cos(theta)*(spline(lengths,v,2)+4)];
    },24,.22,.33);
  }
  if (fore || dissolve) {
    for (const y of [224,234,252]) {
      sleeve.cable(y===234 ? THREAD : GOLD,y===234 ? 2.5 : 1.65,t=>{
        const a=2*pi*t;
        return [(fore?52:73)*sin(a),y+3*cos(a), (fore?47:71)*cos(a)];
      },32,.37);
    }
  }
  return sleeve;
}

// The palm faces up along +X. Finger lengths, knuckle arcs and the
// opposable thumb are separate curves so the bridge can land in the palm.
function hand(grip: boolean) {
  const h = new Loom();
  const palm = [
    [-23,26,31,0,0],[7,24,33,0,0],[38,26,45,0,0],[72,19,45,0,2],[91,13,35,0,4],[94,2,4,0,3],
  ];
  h.bead(PALM,[-8,-4,0],24,23,29,13);
  h.loft(PALM,palm,20,(p,a,t)=>{
    const x=p[1];
    p[1]=-p[0]+6*sin(pi*t)*cos(a*2)-6;
    p[0]=x;
  });
  for (let i=0; i<4; i++) {
    const z=-31+i*21, len=[60,77,84,75][i], x=[73,82,85,80][i];
    const end = 21-3*i+Number(grip)*16;
    const finger = (t: number): Point=>[
      x+len*t - (grip?22:9)*t*t*t, -6+t*end+t*t*(14+9*Number(grip))+9*sin(pi*t),
      z+(i-1.5)*(grip?3:9)*t,
    ];
    h.cable(PALM,10.6-i*.11,finger,10,0,.12,.91,9);
    h.bead(PALM,finger(.98),7.6,8.5,7.8,8);
    h.cable(THREAD,.95,t=>{
      const p=finger(t); p[1]-=8;
      return p;
    },8,.06,.25);
  }
  h.line(PALM,16,[[5,-4,16],[30,7,33],[49,19,47],[62,34,53],[77,46,56]],0,.18,.88,11);
  h.bead(PALM,[76,45,56],10,11,9);
  for (const s of sides) h.line(GOLD,1.2,[[-16,-10,23*s],[24,-15,36*s],[63,-16,37*s],[89,-10,28*s]],.21,.3);
  return h;
}

const span = 650, tower = 156;
const deck = (x: number) => 9*sin(pi*x/span);
function suspension() {
  const bridge = new Loom(), stays = new Loom();
  const width = 39;
  // Three actual catenaries on each side. The two shorter side spans
  // descend to anchorages in the dissolving cuff and under the thumb.
  const cableY = (x: number) => {
    const d = min(x,span-x);
    return d < tower ? 19 + 151*(cosh(1.78*d/tower)-1)/(cosh(1.78)-1)
      : 60 + 110*(cosh(1.47*(x-span*.5)/(span*.5-tower))-1)/(cosh(1.47)-1);
  };
  for (const s of sides) {
    const z=s*width;
    const wire = (x: number): Point => [x,cableY(x),z];
    for (const [a,b,n] of [[0,tower,6],[tower,span-tower,13],[span-tower,span,6]]) {
      stays.cable(RAIL,3.65,t=>wire(lerp(a,b,t)),n*3,.96);
      for (let j=1; j<n; j++) {
        const x=lerp(a,b,j/n);
        stays.cable(HANGER,1.35,t=>[x,lerp(deck(x)+4,cableY(x),t),z],2,.12);
        stays.bead(RAIL,[x,deck(x)+4,z],2.3,3,2.3,5);
      }
    }
    for (const x of [tower,span-tower]) {
      const side = x===tower ? -1 : 1;
      const pylon = [
        [-48,1,2,x,0],[-28,6,6,x,0],[4,11,8,x,0],[19,8,7,x,0],
        [108,5,5,x,0],[157,6,6,x,0],[171,8,7,x,0],[185,3,3,x,0],[196,.1,.1,x,0],
      ];
      stays.loft(PIER,pylon,8,(p)=>{p[2]=z*(1.3-.0019*(p[1]+38));});
      for (const dir of sides) stays.cable(RAIL,1.55,t=>[x+dir*(5+2*cos(pi*t)),lerp(-27,171,t),z*(1.28-.4*t)],6,.32);
      stays.bead(RAIL,[x,171,z],6,7.5,6);
      stays.haze([x,171,z],3.4);
      bridge.cable(THREAD,1.7,t=>[x+side*105*t,-26+23*sqrt(t),z],14,.26);
    }
    bridge.cable(RAIL,3,t=>[span*t,deck(span*t)+2,z],24,.83);
    bridge.cable(THREAD,2,t=>[span*t,deck(span*t)-8,z],24,.45);
    // The suspended return run underneath continues into the fingers.
    for(let j=0; j<3; j++) {
      bridge.cable(j===1 ? GOLD : THREAD,1.6,t=>[
        span*t, -14-(29+j*12)*sin(pi*t) + 8*sin(2*pi*t+j), z*(.8+.21*cos(pi*t*2+j)),
      ],28,.24,.35);
    }
    bridge.line(THREAD,2.4,[[-52,27,z],[1,36,z*1.5],[52,19,z*1.27],[131,4,z]],.48,.26);
    bridge.line(GOLD,1.7,[[span-110,1,z],[span-26,-12,z],[span+8,-33,z*.95],[span+50,-33,z*.75]],.33,.23);
  }
  for (const x of [tower,span-tower]) {
    for (const y of [133,158]) stays.cable(y===158 ? RAIL : PIER,3.3,
      t=>[x,y+6*sin(pi*t),width*(2*t-1)],10,.45);
    bridge.cable(PIER,4,t=>[x,deck(x)-9,1.26*width*(2*t-1)],2,.36);
  }
  bridge.patch(DECK,40,2,(u,v)=>[u*span,deck(u*span),width*(2*v-1)]);
  for (let i=0; i<=36; i++) {
    const x=span*i/36;
    bridge.cable(i%3 ? HANGER : RAIL,1.4,t=>[x,deck(x)-2,width*(2*t-1)],1);
  }
  for (let i=0; i<12; i++) {
    const a=pi*i/6;
    bridge.line(i%3 ? THREAD : GOLD,1.9,[
      [20+40*sin(a),40,46*cos(a)-25],[-4+56*sin(a),5,53*cos(a)],[23,-31+24*sin(a),49*cos(a)],
      [85,-18+13*sin(a),40*cos(a)],[145,-3,30*cos(a)],
    ],.43,.25);
  }
  return {bridge,stays};
}

const projection = /* glsl */ `
  uniform float clock, night, voice, build, swing, breath, zone, blink;
  uniform vec3 signal, beacon;
  varying vec3 local;
  varying float phase;
`;
const cast = projection + /* glsl */ `
  vec3 castPoint(vec3 p) {
    // Delayed courses of light during arrival. Silhouette first, bridge last.
    float delay = .24;
    if (zone==1.) delay=.05+.12*(1.-p.y/260.);
    if (zone==2.) delay=.1+.39*(1.53-p.y*.001);
    if (zone==3.) delay=.35+.42*(1.-p.y*.001);
    if (zone==4.) delay=.24+.44*(1.-p.y*.001);
    if (zone==5.) delay=.21+.52*p.x/650.;
    if (zone==6.) delay=.71+.09*p.x/160.;
    if (zone==7.) delay=.72;
    if (zone==8.) delay=.76;
    phase=build-delay-.022*sin(.055*p.x+.016*p.z);
    if (zone==3.) {
      float free=pow(max(0.,1.-p.y*.001),1.8);
      p.x+=free*(19.*sin(1.24*clock+.013*p.y+.017*p.z)-33.*swing);
      p.z+=free*(16.*cos(1.41*clock+.012*p.y+.019*p.x)+15.*breath);
      p.y+=free*13.*sin(.016*p.x-1.55*clock);
    }
    return p;
  }
`;

const vertexShader = cast + /* glsl */ `
  attribute vec4 weft;
  varying vec3 viewNormal, sight;
  varying vec4 pattern;
  void main() {
    vec3 p=castPoint(position);
    if (zone==1.) {
      float mouth=exp(-pow(abs(p.x/22.),2.)-pow(abs((p.y-70.)/9.),2.))*smoothstep(49.,72.,p.z);
      p.y+=voice*mouth*(p.y>71. ? .9 : -3.1);
      if (weft.z==6.) p.y=mix(p.y,131.,blink);
    }
    local=p;
    vec4 mv=modelViewMatrix*vec4(p,1.);
    viewNormal=normalMatrix*normal;
    sight=-mv.xyz;
    pattern=weft;
    gl_Position=projectionMatrix*mv;
  }
`;

const fragmentShader = projection + /* glsl */ `
  varying vec3 viewNormal, sight;
  varying vec4 pattern;
  uniform vec2 traffic;
  float sq(float t){ return t*t; }
  float stripe(float q,float width) {
    float footprint=fwidth(q);
    float w=sqrt(sq(width)+.18*sq(footprint));
    float a=exp(-sq((fract(q+.5)-.5)/w))*width/w;
    return mix(a,1.77*width,smoothstep(.35,.84,footprint));
  }
  float spot(vec2 p){return exp(-dot(p,p));}
  void main() {
    if (phase<0.) discard;
    vec3 p=local;
    vec3 n=normalize(viewNormal), v=normalize(sight);
    if (dot(n,v)<0.) n=-n;
    float facing=clamp(dot(n,v),0.,1.);
    float edge=1.-facing, rim=pow(edge,3.15);
    float key=max(0.,dot(n,normalize(vec3(-.66,.73,.41))));
    float fill=max(0.,dot(n,normalize(vec3(.79,.24,.18))));
    float satin=pow(max(0.,dot(n,normalize(vec3(-.39,.66,.72)))),13.);
    vec2 uv=pattern.xy;
    float k=floor(pattern.z+.5);
    vec3 dusk=vec3(.004,.013,.052), iris=vec3(.142,.096,.51);
    vec3 pool=vec3(.019,.43,.78), frost=vec3(.27,.89,1.);
    vec3 foil=vec3(1.,.51,.16), sun=vec3(1.,.91,.66);
    float flash=exp(-sq(phase*26.));
    float scan=fract(.103*clock-.00064*p.y+.00019*p.z);
    float sweep=exp(-sq(10.*(scan-.5)));
    float section=stripe((p.y+.106*p.z+.075*p.x)/9.-.25*clock,.046);
    float light= .56*key+.32*fill+.1*satin;
    float alpha=1.;
    vec3 c;
    if (k<7.5) {
      // Reflected light off the deck warms the cheeks. Fine sections are
      // interrupted across the eyes, nasolabial folds and the mouth.
      vec2 eye=vec2(abs(p.x)-33.,p.y-132.)/vec2(20.,10.);
      vec2 lip=vec2(p.x,p.y-71.)/vec2(23.,8.);
      float front=smoothstep(30.,67.,p.z);
      float socket=spot(eye)*front, smile=spot(lip)*front;
      float cheek=spot(vec2(abs(p.x)-44.,p.y-109.)/vec2(22.,14.))*front;
      float temple=smoothstep(47.,77.,abs(p.x))*(1.-smoothstep(160.,215.,p.y));
      float bounce=max(0.,dot(n,normalize(vec3(.27,-.82,.13))));
      vec3 warm=mix(vec3(.56,.275,.14),vec3(1.,.695,.335),key);
      c=dusk+warm*(.27+.49*key+.28*satin+.14*cheek+.19*bounce)
        +iris*(.19+.29*fill)+pool*(.2*fill+.13*edge);
      c*=1.-.43*socket-.13*smile;
      c+=frost*(rim*1.8+.15*edge+.08*sweep);
      float fine=stripe(.21*p.y+.038*p.z-.1*clock,.055);
      c+=mix(sun,frost,temple)*fine*(.065+.36*edge+.24*sweep)*(1.-socket-.86*smile);
      if (zone!=1.) c*=.54;
      if (k==1. || k==7.) {
        float grey=k==7. ? (.17+.37*temple) : .019+.96*temple+.16*smoothstep(210.,260.,p.y);
        float f=uv.x*pattern.w+.12*sin(uv.y*6.+uv.x*3.);
        float filament=stripe(f,.11)+.44*stripe(f*2.6,.066);
        float comb=.53+.47*sin(4.1*f+.9*sin(uv.y*10.));
        float streak=pow(max(0.,dot(n,normalize(vec3(-.35,.91,.34)))),4.);
        vec3 ash=mix(vec3(.014,.029,.087),vec3(.66,.86,1.),grey);
        c=dusk+ash*(.22+light+.13*comb+.34*streak)+frost*(rim+.13*edge);
        c+=mix(vec3(.24,.65,1.),vec3(1.),grey)*filament*(.07+.26*light+.27*grey+.17*streak);
        if(k==7.) c*=.62;
      }
      if (k==3.) c=dusk*.54+vec3(.033,.015,.016)*(.23+.69*light)+frost*rim*.032;
      if (k==6.) {
        vec2 q=(uv-vec2(.48,.54))*vec2(2.44,.48);
        float pupil=1.-smoothstep(.17,.26,length(q));
        float glint=spot((q-vec2(-.104,.09))/.075);
        c=mix(vec3(.48,.39,.32),vec3(.014,.063,.104),1.-smoothstep(.3,.41,length(q)));
        c+=foil*.29*exp(-sq((length(q)-.25)/.09));
        c=c*(1.-.92*pupil)+sun*glint*1.45;
        c=mix(c,dusk,blink);
      }
      alpha=.975;
    } else if (k<15.5) {
      float fibre=stripe(uv.x*(k==14. ? 12. : 28.)+.15*sin(8.*uv.y+5.*uv.x),.044);
      float grain=stripe((p.y+.34*p.z+.05*p.x)*.061-.21*clock,.042);
      float offset=.47+.47*cos(.009*p.x+.013*p.z+.002*p.y);
      c=dusk+mix(iris,pool,offset)*(.095+.38*light+.24*edge)
        +frost*(.094*edge+1.24*rim+.083*satin);
      c+=frost*(grain*(.065+.31*sweep+.12*edge)+fibre*(.046+.081*key)+.055*sweep);
      alpha=.78+.21*edge;
      if (k==9.) {
        c*=.54;
        c+=vec3(.14,.5,1.)*spot(vec2(p.x,p.y-1363.)/vec2(31.,54.))*1.32;
      }
      if (k==10.) {
        c+=frost*(.044+.18*light+.2*satin)+iris*.16;
        c+=foil*.25*stripe(uv.x*9.,.08)*light;
        alpha=.91;
      }
      if(k==11. || k==12.) {
        c=c*.57+pool*(.08*grain+.025*sweep)+iris*(.12*light);
        if (k==12.) c=c*.61+frost*satin*.3;
        alpha=.71+.27*edge;
      }
      if(k==13.) {
        c=dusk+mix(vec3(.21,.31,.51),vec3(.93,.42,.19),light)*(.31+light)
          +frost*(.28*edge+rim)+sun*section*.28;
        alpha=.89;
      }
      if (k>=14.) {
        float flow=stripe(uv.x*19.+.32*sin(uv.y*8.+uv.x*6.),.045);
        float wave=fract(.33*clock+uv.y-.35*uv.x);
        float crest=exp(-sq((wave-.5)*18.));
        c+=frost*(.32*flow+.24*crest)*(.23+.87*uv.y)+iris*.27*uv.y;
        alpha=(k==14. ? .53 : .23)*(1.-.53*uv.y)+.17*flow+rim*.39+.16*crest;
      }
    } else {
      float run=fract(uv.y-.29*clock+.001*p.x);
      float current=exp(-sq((run-.5)*8.));
      float lane=min(abs(p.x-traffic.x),abs(p.x-traffic.y));
      float nearLight=exp(-sq(lane/43.))*exp(-sq(p.y/65.));
      c=frost*(.46+.14*key+.69*current+.33*rim)+pool*.39;
      alpha=.68+current*.27;
      if(k==17.) {
        c=mix(foil,sun,.18+.62*current+.19*key)*(.79+.35*edge+.81*current);
        alpha=.91;
      }
      if(k>=18.) {
        vec3 tint=mix(signal,sun,.27+.21*key+.34*current+.17*voice);
        c=tint*(.78+.37*current+.21*nearLight)+signal*voice*.7;
        alpha=1.;
        if (k==19.) { c=signal*.74+sun*.18; alpha=.71; }
        if (k==20.) c=dusk+pool*(.18+.33*light)+frost*(.66*rim+.03)+tint*.25*nearLight;
        if (k==21.) {
          c=dusk+pool*.28+signal*(.13+.43*stripe(uv.x*36.,.12)+nearLight);
          alpha=.79;
        }
        if (k==22.) c=mix(beacon,vec3(1.),.06+.88*pow(facing,3.));
      }
    }
    if (k==23.) {
      float beam=exp(-sq(4.6*(uv.x-.5)));
      float ray=fract(uv.y*.8+.33*clock+pattern.w);
      float pulse=exp(-sq((ray-.5)*12.));
      c=mix(frost,sun,pulse);
      alpha=beam*sq(uv.y)*(.28+.58*pulse);
    }
    c+=mix(frost,sun,.49)*flash*2.;
    gl_FragColor=vec4(c*(1.-.105*night),alpha*smoothstep(0.,.035,phase));
    #include <colorspace_fragment>
  }
`;

const bloomVertex = cast + /* glsl */ `
  uniform vec2 viewport;
  attribute float power;
  varying float flux;
  void main() {
    vec3 p=castPoint(position);
    vec4 mv=modelViewMatrix*vec4(p,1.);
    float diameter=zone==8. ? 178. : (zone==5. ? 72. : 55.);
    float size=diameter*viewport.y*projectionMatrix[1][1]*length(modelViewMatrix[1].xyz)/(-2.*mv.z);
    float gain=.78+.22*sin(2.56*clock+.022*p.y+.031*p.x);
    flux=power*gain*(1.+.51*voice)*smoothstep(0.,.04,phase);
    gl_PointSize=clamp(size,1.,240.);
    mv.z+=.004;
    gl_Position=projectionMatrix*mv;
  }
`;

const bloomFragment = /* glsl */ `
  varying float flux;
  uniform vec3 signal, beacon;
  uniform float zone;
  void main(){
    vec2 q=gl_PointCoord-.5;
    float d=dot(q,q);
    vec3 tint=zone==8. ? beacon : zone==5. ? signal : vec3(.14,.61,1.);
    float a=exp(-d*20.)+.62*exp(-d*97.);
    if(zone==8.) a+=.48*exp(-q.x*q.x*12.-q.y*q.y*900.);
    gl_FragColor=vec4(tint,flux*a*(zone==5. ? .1 : zone==8. ? .18 : .224));
    #include <colorspace_fragment>
  }
`;

function group(parent: Group, x = 0, y = 0, z = 0) {
  const node = new Group();
  node.position.set(x,y,z);
  parent.add(node);
  return node;
}

export function create(): Candidate {
  const root = new Group(), scale = group(root), figure = group(scale, -26, 0, -50);
  scale.scale.setScalar(.001);
  const pivot = group(figure,0,960,0), body = group(pivot,0,-960,0);
  const head = group(body,0,1501,4);
  const viewport = new Vector2(), traffic = new Vector2();
  const gold = new Color(0xff9126), wait = new Color(TONE.amber), mint = new Color(TONE.mint);
  const shared = {
    viewport:{value:viewport}, traffic:{value:traffic}, signal:{value:gold.clone()},
    clock:{value:0}, blink:{value:0}, build:{value:1}, breath:{value:0}, swing:{value:0},
    night:{value:0}, voice:{value:0},
  };
  function hang(parent: Group, loom: Loom, zone: number, order = 1, filter = false, beacon = gold) {
    const uniforms={...shared,zone:{value:zone},beacon:{value:beacon}};
    const material=new ShaderMaterial({vertexShader,fragmentShader,uniforms,side:DoubleSide,
      transparent:true,depthWrite:!filter});
    material.forceSinglePass=true;
    const mesh=new Mesh(loom.mesh(),material);
    mesh.renderOrder=order;
    mesh.frustumCulled=false;
    parent.add(mesh);
    if (loom.power.length) {
      const points = new BufferGeometry();
      points.setAttribute('position',new Float32BufferAttribute(loom.light,3));
      points.setAttribute('power',new Float32BufferAttribute(loom.power,1));
      const haze = new Points(points,new ShaderMaterial({uniforms,transparent:true,depthWrite:false,
        blending:AdditiveBlending,vertexShader:bloomVertex,fragmentShader:bloomFragment}));
      haze.renderOrder=12;
      haze.frustumCulled=false;
      haze.onBeforeRender=renderer=>{renderer.getDrawingBufferSize(viewport);};
      parent.add(haze);
    }
  }
  hang(head,portrait(),1,6);
  const {body:coat,skirts,lace} = tailoring();
  hang(body,coat,2,3);
  hang(body,skirts,3,1,true);
  hang(body,lace,3,2);
  const legs=sides.map(s=>{
    const hip=group(figure,93*s,919,0), legRoot=group(hip,0,-919,0);
    const foot=group(legRoot,53*s,0,1);
    foot.rotation.y=s*.195;
    const {cloth,boot}=leg(s);
    hang(legRoot,cloth,4,0);
    hang(foot,boot,7,0);
    return {hip,foot,s};
  });
  const right = group(body,-202,1380,13), left = group(body,202,1386,-4);
  const fore = group(body), fist = group(body);
  const elbow = group(body), reach = group(elbow), towers = group(reach), palm = group(elbow);
  hang(right,sleeve(false,true),0,4);
  hang(left,sleeve(false,false),0,4);
  hang(fore,sleeve(true,false),0,4);
  hang(fist,hand(true),0,5);
  hang(palm,hand(false),6,6);
  const {bridge,stays}=suspension();
  hang(reach,bridge,5,7);
  hang(towers,stays,5,8);
  const stars = [new Color(0x28e6ff),new Color(0xff5722)];
  const lights=sides.map((s,i)=>{
    const node=group(elbow), wick = new Loom();
    wick.bead(LAMP,[0,0,0],16.6,17.8,16.6,16);
    wick.haze([0,0,0],6.2);
    const beacon = stars[i].clone();
    hang(node,wick,8,9,false,beacon);
    return {node,s,beacon,start:stars[i]};
  });
  const up=V(0,1,0), axis=V(), handTarget=V();
  function joint(piece: Group, end: Vector3, size: number) {
    axis.subVectors(end,piece.position);
    piece.scale.y=axis.length()/size;
    piece.quaternion.setFromUnitVectors(up,axis.normalize());
  }
  return {
    root,
    update(f) {
      const w=f.weight, listen=w.listening, think=w.thinking, speak=w.speaking;
      const away=w.unbound, ask=w['needs-you'], yes=w.approved;
      const live=!f.reduced, t=live ? f.time : 0;
      const voice=live ? f.voice : .46*speak, beat=live ? f.beat : 0;
      const breath=live ? sin(t*1.63) : 0, drift=live ? sin(t*.97) : 0;
      const travelX=live ? MathUtils.clamp(1.45*f.travel.x,-1,1) : 0;
      const travelZ=live ? MathUtils.clamp(1.45*f.travel.z,-1,1) : 0;
      const step=live ? min(1,Math.hypot(travelX,travelZ)) : 0;
      const enter=smoothstep(f.presence,0,1);
      root.visible=f.presence>.002;
      shared.clock.value=t;
      shared.night.value=f.night;
      shared.breath.value=breath;
      shared.swing.value=travelX;
      shared.voice.value=voice;
      shared.build.value=1.09*enter;
      shared.blink.value=live ? bell(((t+1.1)%4.6-2.3)/.082) : 0;
      shared.signal.value.copy(gold).lerp(wait,ask).lerp(mint,yes);
      const sway=sin(t*5.8)*step;
      figure.rotation.y=away*2.64-.21*(1-enter)+.05*drift+.15*travelX;
      figure.position.y=4+3*breath+7*abs(sway);
      for (const {s,hip,foot} of legs) {
        const stride=s*(.093+.16*sway+.048*listen-.044*ask);
        const rise=step*max(0,s*cos(t*5.8))*51;
        hip.rotation.x=stride;
        hip.rotation.z=.035*s*step;
        hip.position.y=919*cos(stride)+rise;
        foot.rotation.x=-stride;
      }
      pivot.position.y=960+5*breath-12*listen-8*yes;
      pivot.rotation.set(.014+.078*listen+.067*think+.042*yes+.039*travelZ,
        -.104-.095*think+.088*ask+.024*drift,-.026-.041*listen+.043*ask-.037*travelX);
      const nod=yes*(.254*beat+.086*(1+breath));
      const attention=.42*w.idle+listen+speak+.83*ask+.47*yes;
      head.rotation.set(.105-.142*listen+.213*think-.107*speak-.138*ask+nod+.013*breath+.082*drift*w.idle
        + (live ? f.look.pitch*attention : 0) - .054*voice,
        .148-.24*listen+think*(.56*sin(t*1.35)-.23)-.126*speak+.086*ask-.38*away
        + (live ? f.look.yaw*attention : 0)+.06*drift,
        -.035+.155*listen-.088*think-.064*ask+.014*drift);

      // Left hand planted at the hip, then released as he turns away.
      fore.position.set(433-40*listen-165*away,1144-34*away+8*breath,-98+64*listen+42*away);
      joint(left,fore.position,287);
      handTarget.set(199+49*away,1004-148*away,74-71*away);
      joint(fore,handTarget,254);
      fist.position.copy(handTarget);
      fist.rotation.set(1.84,-2.56+.81*away,-.63-.78*away,'YZX');

      // The sleeve is the near anchorage. The wrist is always reconstructed
      // from the far end of the deck, even as the light draws back into his arm.
      elbow.position.set(-334+26*listen+20*think+53*away,
        1158+10*breath+31*listen+44*think+19*ask-43*away+21*voice,
        222-21*listen+15*ask-157*away);
      joint(right,elbow.position,290);
      const rock=think*(live ? .14*sin(1.35*t) : -.115);
      const angle=.022+.026*breath+.17*listen-.068*think+rock+.089*speak+.054*voice
        +.257*ask-.114*yes-1.51*away+.057*beat;
      elbow.rotation.set(.045-.117*think+.09*drift,-.056+.085*listen-.087*ask+.055*drift+.42*away,angle,'YZX');
      const length=1-.105*listen-.079*think-.085*ask-.58*away;
      reach.scale.x=length;
      towers.scale.y=1+.19*listen+.19*think+.29*voice+.19*yes-.83*away;
      palm.position.set(span*length,-9,0);
      palm.rotation.set(-.22+.21*breath-.24*listen,-.064+.053*drift,
        .105+.15*listen+.23*ask+.086*voice+.31*yes+.28*away,'YZX');
      for (const {node,s,beacon,start} of lights) {
        beacon.copy(start).lerp(wait,ask).lerp(mint,yes);
        const cycle=live ? .5+.5*sin(t*.84-.004) : .32;
        const passing=s===1 ? cycle : 1-cycle;
        const moving=.062+.876*passing;
        const reading=.5+s*(.155+.126*sin(1.35*t));
        const x=span*((w.idle+speak+away)*moving+listen*(.5+s*.32)+think*reading
          +ask*(1.109+.048*s)+yes*(.5+s*(.165+.13*drift)));
        const lane=s*(17+10*ask);
        const arch=yes*(86+82*(1+sin(t*2.2+s*1.36))*.5)+ask*(78-s*19+7*breath);
        node.position.set(x*length,deck(x)+32+arch+3*sin(t*2.7+s)+10*voice,lane);
        node.scale.setScalar((1-.96*away)*(1+.13*voice+.16*ask+.16*yes+.044*sin(2.7*t+s)));
        if (s===1) traffic.x=x; else traffic.y=x;
      }
    },
  };
}
