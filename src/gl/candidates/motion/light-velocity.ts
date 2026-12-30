import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute,
  Group, Matrix4, Mesh, ShaderMaterial, Vector3,
} from 'three';
import { TONE, type Candidate, type Frame } from '../kit';
import { bell, cos, limit, pi, sin } from './form';

const tau = 2 * pi, { sqrt, abs, max, min } = Math;
type Point = [number, number, number];
type Row = [number, number, number, number?, number?];
type Surface = (u: number, v: number) => Point;
const pearl = 0, ink = 1, flame = 2, filament = 3, skin = 4, lash = 5, iris = 6,
  lock = 7, violet = 8, jacket = 9, tights = 10, glove = 11, shell = 12,
  tyre = 13, race = 14, glass = 15, blush = 16, lid = 17, spark = 18, hare = 19, fox = 20;

// All patterns are cut in millimetres. A second, coarser set of the same
// surfaces records the shape of each link for the two earlier exposures.
class Draft {
  pos: number[] = [];
  uv: number[] = [];
  ids: number[] = [];
  ix: number[] = [];
  constructor(private shadow?: Draft, private bone = 0) {}

  // Place the outside silhouette into the echo pass without its interior seams.
  imprint(steps: number, pts: Point[], w: number, d: number) {
    this.shadow?.stroke(this.bone, pts, w, d, .52, [0,1,0], false, steps);
  }

  patch(kind: number, cols: number, rows: number, draw: Surface, echo = false) {
    const first = this.ids.length;
    for (let j = 0; j <= rows; ++j) {
      for (let i = 0; i <= cols; ++i) {
        const u = i / cols, v = j / rows;
        const [x, y, z] = draw(u, v);
        this.pos.push(x / 1000, y / 1000, z / 1000);
        this.uv.push(u, v);
        this.ids.push(kind);
        if (!i || !j) continue;
        const d = first + j * (cols + 1) + i, a = d - cols - 2;
        this.ix.push(a, a + 1, d, a, d, d - 1);
      }
    }
    if (echo) this.shadow?.patch(this.bone, min(14, cols), min(rows, 12), draw);
  }

  // The stations give height, width, depth and the two offsets of the centre.
  contour(kind: number, rows: Row[], cols = 24, shape?: (p: Point, a: number, t: number) => void, echo = true) {
    const at = (v: number, k: number) => {
      const f = v * (rows.length - 1), i = min(Math.floor(f), rows.length - 2), t = f - i;
      const a = rows[max(i - 1, 0)][k] ?? 0, b = rows[i][k] ?? 0;
      const c = rows[i + 1][k] ?? 0, d = rows[min(i + 2, rows.length - 1)][k] ?? 0;
      return b + .5 * t * (c - a + t * (2*a - 5*b + 4*c - d + t * (3*(b-c) + d-a)));
    };
    let y=0,x=0,z=0,width=0,depth=0;
    const section = (u: number, v: number): Point => {
      if (u===0) {
        y=at(v,0); width=at(v,1); depth=at(v,2); z=at(v,3); x=at(v,4);
      }
      const a = tau * u, p: Point = [x+width*sin(a), y, z+depth*cos(a)];
      shape?.(p, a, v);
      return p;
    };
    this.patch(kind, cols, 2 * (rows.length-1), section, echo);
  }

  ellipsoid(kind: number, x: number, y: number, z: number, a: number, b: number, c: number, echo = false) {
    this.patch(kind, 20, 12, (u, v) => [x+a*sin(tau*u)*sin(pi*v), y-b*cos(pi*v), z+c*cos(tau*u)*sin(pi*v)], echo);
  }

  // Carry an elliptical nib around a curve without the roll at inflections.
  stroke(kind: number, pts: Point[], w: number, d = w, end = .38, face: Point = [0, 0, 1], echo = false, count = 14) {
    const path = new CatmullRomCurve3(pts.map(p => new Vector3(...p))).getPoints(count);
    const axis = new Vector3(), normal = new Vector3(...face), across = new Vector3();
    const frame = path.map((_, i) => {
      axis.subVectors(path[min(count, i+1)], path[max(0, i-1)]).normalize();
      across.crossVectors(axis, normal).normalize();
      normal.crossVectors(across, axis).normalize();
      return [across.clone(), normal.clone()];
    });
    this.patch(kind, w < 4 ? 6 : 12, count, (u, v) => {
      const j = Math.round(v*count), [a, b] = frame[j], p = path[j];
      const f = .01 + .99 * sin(pi*v)**end;
      const r = w*sin(tau*u)*f, s = d*cos(tau*u)*f;
      return [p.x+a.x*r+b.x*s, p.y+a.y*r+b.y*s, p.z+a.z*r+b.z*s];
    }, echo);
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('style', new Float32BufferAttribute(this.ids, 1));
    g.setIndex(this.ix);
    const p=this.pos, n=new Float32Array(p.length);
    for (let i=0;i<this.ix.length;i+=3) {
      const a=3*this.ix[i],b=3*this.ix[i+1],c=3*this.ix[i+2];
      const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
      const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
      const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
      n[a]+=nx; n[b]+=nx; n[c]+=nx;
      n[a+1]+=ny; n[b+1]+=ny; n[c+1]+=ny;
      n[a+2]+=nz; n[b+2]+=nz; n[c+2]+=nz;
    }
    for (let i=0;i<n.length;i+=3) {
      const f=1/sqrt(n[i]**2+n[i+1]**2+n[i+2]**2+1e-30);
      n[i]*=f; n[i+1]*=f; n[i+2]*=f;
    }
    g.setAttribute('normal',new BufferAttribute(n,3));
    return g;
  }
}

function face(d: Draft) {
  // Broad, soft cheek planes with a high arch and a short, pointed chin.
  // Sample the relief for the liner too, so it follows the lids in profile.
  const rows = [
    [14, 1, 53, 52], [18, 18, 73, 33], [26, 31, 79, 15], [40, 43, 80, -22],
    [57, 56, 82, -49], [78, 67, 79, -75], [95, 73, 81, -89], [116, 74, 82, -95],
    [136, 73, 85, -97], [158, 75, 82, -92], [183, 71, 68, -79],
    [205, 56, 48, -60], [219, 31, 21, -36], [223, 1, -8, -9],
  ];
  function plane(y: number, k: number) {
    let i = 0;
    while (i < rows.length - 2 && rows[i+1][0] < y) ++i;
    const a = rows[max(0,i-1)][k], b = rows[i][k], c = rows[i+1][k], e = rows[min(i+2,rows.length-1)][k];
    const t = (y-rows[i][0]) / (rows[i+1][0]-rows[i][0]);
    return b + t*.5 * (c-a+t*(2*a-5*b+4*c-e+t*(3*(b-c)+e-a)));
  }
  function depth(x: number, y: number, c: number) {
    const edge = (plane(y, 2) + plane(y, 3)) * .5 - 8*bell((y-64)/29);
    if (c < 0) return edge+(edge-plane(y, 3))*c;
    const a = abs(x), u = (a-32)/15, lidY = y-111-2*u;
    const eyes = -6.6*bell(u*.81)*bell(lidY/12) + 4.6*bell(u)*bell(lidY/6) +
      2.4*bell((a-35)/23)*bell((y-129-2*u+3*u*u)/7);
    const nose = 19*bell(a/9.4)*(.61*bell((y-97)/22)+.68*bell((y-82)/9)) +
      6*bell((a-10)/5)*bell((y-79)/6) - 2.4*bell((a-7)/4)*bell((y-75)/3);
    const h = y-54-3.6*(x/21)**2;
    const lips = bell(a/19)*(3*bell((h-2)/2.4)+4.2*bell((h+3)/3.8)) - 1.2*bell((a-20)/4)*bell(h/3);
    const cheek = 6.1*bell((a-44)/18)*bell((y-94)/13) + 2*bell((y-32)/7)*bell(a/20);
    return edge+c*(plane(y,2)-edge + 17*(1-c*c)*bell((y-109)/77) + eyes+nose+lips+cheek);
  }
  const draw = (x: number, y: number, dz = 0): Point =>
    [x, y, depth(x, y, sqrt(max(0,1-(x/plane(y,1))**2)))+dz];
  d.patch(skin, 84, 69, (u,v) => {
    const y = 14+209*v, a = tau*u, x = plane(y,1)*sin(a);
    return [x,y,depth(x,y,cos(a))];
  },true);
  for (const s of [-1,1]) {
    const line = (kind: number, r: number, f: (t: number) => Point) =>
      d.stroke(kind,Array.from({length:13},(_,i)=>f(i/12)),r,r*.72,.47);
    const eye = (u: number, v: number): Point => {
      const wave = sin(u*pi);
      return draw(s*(14+36*u),109+3.8*u+wave*(13*v-5.6),1+wave*(1.3+1.8*sin(v*pi)));
    };
    d.patch(iris, 28, 10, eye);
    line(lid,1.65, t=>eye(t,1));
    line(lash,1.02,t=>draw(s*(47+9*t),112+5*t,1.35));
    line(lid,.62,t=>eye(.52+.48*t,0));
    line(lash,2.3,t=>draw(s*(12+44*t),128+4.7*sin(pi*t)-1.2*t,1.3));
    line(blush,1.1,t=>draw(s*(39+t*11),94+t*2,1.3));
    line(blush,.85,t=>draw(s*(5+t*6),75+.75*sin(pi*t),.6));
  }
  d.patch(blush, 32, 5, (u,v)=>{
    const x = 42*(u-.5);
    return draw(x,54+3.6*(x/21)**2+sin(pi*u)*(v*7-4.3),.98);
  });
  d.stroke(lash,Array.from({length:19},(_,i)=>{
    const x = 2.5*(i-9);
    return draw(x,54+3.7*(x/21)**2,1.35);
  }),1.05,.87,.35);
  d.stroke(filament,[draw(-6,51,1.7),draw(-2,51,1.9),draw(6,51,1.6)],.68);

  // A swept, split fringe with the underside of the hair picked out in red.
  d.patch(ink, 40, 16, (u,v)=>{
    const a = u*tau, b = (.5+.27*cos(a)) * pi*(1-v) + pi*v;
    return [83*sin(a)*sin(b),128-103*cos(b),-10+102*cos(a)*sin(b)];
  },true);
  for (let i=-5;i<=5;++i) {
    const k=i/5, b = abs(k), x = 75*k, h = 239-61*b*b;
    const pts: Point[] = [[x*.89+10,156-22*b,83-47*b*b],[x*.87+11, h-28,66-22*b*b],
      [x,h,-8],[x*.92-22,h-11,-72],[x*.65-78,h-31+18*cos(i*2),-151-32*cos(i*1.4)]];
    d.stroke(i%3 ? lock : violet, pts, 21, 12, .56, [0,1,.4], false, 18);
    if(i%2===0) d.imprint(11,pts,27,15);
    if (i%2===0) d.stroke(i===-4?flame:pearl,pts.map(([a,y,z])=>[a-4,y+10,z+4]),3.7,2,.49);
  }
  for (const s of [-1,1]) {
    d.stroke(lock,[[s*56,199,45],[s*72,155,44],[s*72,113,36],[s*67,84,41]],13,8,.54,[s,0,1]);
    d.stroke(flame,[[s*57,202,53],[s*69,165,56],[s*74,123,39]],3.6,3,.37);
    // The swept ear fairing carries three slits of light.
    d.ellipsoid(ink,s*76,121,0,16,37,33);
    d.stroke(pearl,[[s*75,94,3],[s*86,123,2],[s*88,143,-45],[s*84,154,-115]],22,9,.42,[s,0,0],true);
    for(let i=0;i<3;i++) d.stroke(i===0?flame:violet,
      [[s*96,112,i* -10+13],[s*97,126,i* -10+6],[s*95,137,i* -10+1]],2.5,2,.21,[s,0,0],false,7);
  }
  d.stroke(lock,[[38,209,59],[26,184,87],[-9,162,92],[-49,142,75],[-75,126,31]],18,10,.54);
  d.imprint(10, [[38,209,59],[14,185,86],[-13,162,94],[-64,142,56]],22,12);
  d.stroke(pearl,[[45,214,45],[25,191,88],[-11,170,100],[-71,152,54]],6,3.6,.53);
  d.stroke(flame,[[52,187,64],[22,167,96],[-11,154,95],[-44,135,80]],4.4,3,.48);
  d.stroke(lock,[[46,203,60],[47,170,83],[60,148,65],[68,116,43]],12,7,.52);
  d.stroke(lock,[[25,174,85],[16,151,94],[-10,134,89]],8,5,.61);
}

function costume(d: Draft) {
  d.contour(jacket, [
    [-44,55,43],[-15,129,95,-3],[48,151,111,-12],[99,133,97,-8],[154,109,85],
    [189,112,86],[254,127,101,5],[305,148,115,14],[341,157,108,11],
    [377,165,94,1],[409,174,82,-4],[430,135,74,-8],[454,68,57,-5],[461,38,42],
  ],44, (p,a,v)=>{
    p[2]+=bell((p[1]-311)/43)*bell((abs(p[0])-64)/54)*12*max(0,cos(a));
    p[2]-=8*bell(p[0]/10)*bell((p[1]-324)/68)*max(0,cos(a));
    p[1]+=sin(v*pi)*7*cos(a*2);
  });
  // Short racing mantle, over a second, moving layer of indigo glass.
  d.contour(ink, [[381,119,91,-4],[410,155,87,-4],[436,121,76,-11],[476,83,64,-13],[481,76,62,-9]],
    32,(p,a,v)=>{p[1] -= 24*cos(a)*v;},false);
  d.contour(flame,[[455,95,72,-11],[461,92,71,-11],[469,89,69,-12]],32,
    (p,a)=>{p[1]-=24*cos(a);},false);
  for(const s of [-1,1]) {
    d.stroke(pearl,[[0,278,121],[s*63,319,138],[s*130,371,79],[s*154,415,7],[s*124,410,-70],[s*12,356,-97]],
      18,6,.55,[0,0,1],false,24);
    d.stroke(flame,[[0,274,120],[s*64,303,145],[s*109,345,100],[s*162,385,27],[s*160,417,-15],[s*72,379,-89]],
      6,4,.33,[0,0,1],false,24);
    d.stroke(filament,[[s*123,339,71],[s*130,296,61],[s*92,222,59],[s*47,160,80],[s*29,93,89]],2.5);
    d.stroke(violet,[[s*22,77,93],[s*91,95,75],[s*136,126,-15],[s*102,144,-71],[0,217,-94]],10,5,.45);
    d.stroke(flame,[[s*129,389,-63],[s*101,356,-84],[s*52,297,-94],[s*20,175,-88]],7,5,.41);
  }
  d.stroke(filament,[[0,106,93],[0,175,88],[0,251,108],[0,315,126],[0,375,98],[0,428,70]],1.6);
  d.ellipsoid(flame,0,365,108,18,27,9);
  d.ellipsoid(filament,0,365,117,8,17,4);
}
function sleeves(d: Draft, upper: boolean, s: number) {
  if(upper) {
    d.contour(shell,[[-31,5,6],[-18,34,35],[13,43,44],[52,48,47],[112,56,55,4],
      [158,55,53],[206,62,65],[247,66,67],[276,54,57],[298,29,34],[303,3,4]],24,
      (p,a)=>{p[1]+=7*sin(a)*s;});
    d.stroke(flame,[[s*41,12,-12],[s*53,88,7],[s*60,168,14],[s*65,231,19],[s*32,285,27]],5,4,.47,[s,0,0]);
  } else {
    d.contour(glove,[[-12,28,22],[8,31,24],[43,32,30],[109,38,39],[158,45,46],
      [191,48,47],[229,40,42],[252,37,38],[268,14,17]]);
    d.contour(pearl,[[26,36,32],[41,39,35],[86,42,40],[122,42,43]],22,
      (p,a,v)=>{p[1]+=v*v*55*cos(a+.6*s);},false);
    d.stroke(filament,[[s*25,7,13],[s*41,59,5],[s*45,176,-11],[s*39,241,-15]],2.1);
    d.stroke(flame,[[s*33,33,-7],[s*45,74,-5],[s*42,112,9],[s*38,155,18]],5,3,.53,[s,0,0]);
  }
}

function leggings(d: Draft, thigh: boolean, s: number) {
  if(thigh) {
    d.contour(tights,[[-42,16,18],[-27,50,52],[3,59,62],[46,61,68],[134,73,82,9],
      [223,87,96,5],[298,93,103,1],[352,93,105,-6],[385,83,89,-8],[411,64,62],[435,9,11]],32,
      (p,a,v)=>{p[0]+=s*bell((v-.7)/.24)*10*sin(a)**2;});
    d.stroke(pearl,[[s*58,28,24],[s*72,103,18],[s*98,222,6],[s*104,303,-17],[s*83,379,-23]],16,6,.64,[s,0,0]);
    d.stroke(flame,[[s*49,13,38],[s*69,124,37],[s*92,206,32],[s*102,276,11],[s*104,311,-9]],6.6,4,.42,[s,0,0]);
    d.stroke(filament,[[s*43,77,-56],[s*61,163,-56],[s*80,236,-49],[s*96,318,-50]],2.1);
  } else {
    d.contour(shell,[[-12,26,30],[31,32,32],[86,33,39,-4],[159,44,54,-12],
      [221,57,69,-19],[270,61,73,-18],[311,58,65,-8],[353,53,59],[394,55,59],[429,23,23],[435,4,5]],28);
    d.contour(ink,[[308,54,56],[345,59,66,6],[380,61,63,10],[413,54,52,8],[438,22,28]],24,
      (p,a,v)=>{p[1]-= (1-v)*56*cos(a);},false);
    d.stroke(pearl,[[-44,380,50],[0,399,70],[43,379,53]],9,6,.47);
    d.stroke(flame,[[s*29,3,10],[s*32,73,21],[s*37,136,31],[s*29,234,46],[0,318,64],[0,380,75]],6,5,.36);
    d.stroke(filament,[[s*17,24,32],[s*11,156,43],[0,222,54],[-s*23,295,55]],2);
  }
}

// Palm up, fingers separated with the last two curled closer to the palm.
function hand(d: Draft, s: number) {
  d.stroke(glove,[[0,0,-22],[0,0,14],[0,1,51],[0,7,86]],38,16,.29,[0,1,0],true);
  for(let i=0;i<4;++i) {
    const x = s*(i-1.5)*17, y = 12+3*i, z = [139,148,142,124][i];
    d.stroke(pearl,[[x*.8,0,52],[x,3,80],[x*1.12,y*.68,z-26],[x*1.22,y,z-6],[x*1.22,y+6,z]],8.1,7.7,.25,[0,1,0],false,10);
    d.stroke(filament,[[x,1,64],[x*1.14,y*.65-5,z-26],[x*1.21,y,z-3]],1.6,1.5,.49,[0,1,0],false,6);
  }
  d.stroke(pearl,[[-s*21,0,12],[-s*36,8,38],[-s*45,23,58],[-s*46,32,72]],12,10,.36,[0,1,0]);
  d.stroke(flame,[[-s*29,2,6],[0,-15,26],[s*31,1,9]],4,2,.4,[0,-1,0]);
}

function boot(d: Draft,s: number) {
  d.contour(ink,[[139,39,105,39],[148,46,120,45],[169,49,125,48],[193,49,117,46],
    [211,46,86,22],[237,47,63,2],[269,43,52,-6],[283,35,44,-4]],28,
    (p,a,v)=>{p[1]-=v*20*cos(a);p[0]+=s*4*cos(a);});
  d.contour(pearl,[[152,47,115,46],[162,50,124,48],[181,51,124,48],[198,46,100,41]],28,
    (p,a,v)=>{p[1]+=18*v*(1-cos(a));},false);
  for(const k of [-1,1]) {
    d.stroke(flame,[[k*42,175,87],[k*52,194,42],[k*46,223,-15],[k*36,262,-49]],6,4,.39,[k,0,0]);
    d.stroke(violet,[[k*23,121,-70],[k*32,136,-32],[k*34,139,59],[k*29,132,127],[k*22,114,151]],12,6,.23,[k,0,0]);
    d.stroke(filament,[[k*32,131,-50],[k*38,136,15],[k*35,132,117]],2,2,.39,[k,0,0]);
  }
}

// Two machined races per skate. The offset white wedges are part of the
// rotating tread. The two lights run independently along the inner bevel.
function wheel(d: Draft) {
  const rim = (kind: number, sec: number[][]) => d.patch(kind, 56, sec.length-1,(u,v)=>{
    const [x,r] = sec[Math.round(v*(sec.length-1))];
    return [x,r*cos(tau*u),r*sin(tau*u)];
  });
  rim(tyre,[[-13,56],[-17,61],[-17,67],[-13,72],[-7,74],[7,74],[13,72],[17,67],[17,61],[13,56]]);
  rim(race,[[13,56],[17,53],[14,49],[9,48],[-9,48],[-14,49],[-17,53],[-13,56]]);
  for (const runner of [hare,fox]) {
    // Two lit slivers slip past one another in the open bore of the rim.
    d.patch(runner, 18, 6, (u,v)=>{
      const a = (runner===hare ? .33 : .82) * tau - 1.86*u;
      const b = 5.7*bell((u-.093)*10)+2.3*sin(pi*u);
      const r = (runner===hare ? 39 : 45) + b*cos(tau*v);
      return [b*sin(tau*v),r*cos(a),r*sin(a)];
    });
  }
  for (let j = 0; j < 5; ++j) {
    for(const s of [-1,1]) d.patch(j===0?flame:pearl,8,2,(u,v)=>{
      const a = tau*(j/5+u*(j===0?.126:.054)+.03*v);
      const r = 58 + v*10;
      return [s*17.4,r*cos(a),r*sin(a)];
    });
  }
}
function star(d: Draft) {
  d.patch(spark,24,16,(u,v)=>{
    const t = v*2-1, a = u*tau, b = (1-abs(t))**2.5;
    const r = (11+21*cos(2*a)**6)*b+8*sin(v*pi);
    return [r*sin(a),55*t,r*cos(a)];
  });
  for (const s of [-1,1]) d.stroke(flame,[[0,-38,0],[s*18,-16,-5],[s*21,7,1],[0,46,0]],2.6);
}

// Linear colours are deliberately stepped, like stacked cels. A thin moving
// line across the sections brings out the curvature even in the shadow ink.
const palette = `
uniform float clock, presence, voice, night, away;
uniform vec3 red;
const vec3 blue = vec3(.116,.246,1.);
const vec3 uvBlue = vec3(.047,.027,.39);
const vec3 plum = vec3(.009,.005,.063);
const vec3 ice = vec3(.56,.88,1.);
float line(float q) {
  float d=abs(fract(q+.5)-.5), w=max(.032,fwidth(q)*.56);
  return mix(.04/w*exp(-d*d/(w*w)),.067,smoothstep(.22,.68,w));
}
float reveal(float y) {
  return smoothstep(-.04,.05,presence*1.95-y);
}
`;
function projection() {
  const uniforms = {
    clock:{value:0}, presence:{value:1}, blink:{value:0}, voice:{value:0}, night:{value:0},
    away:{value:0}, red:{value:new Color()}, intensity:{value:1}, origin:{value:0},
  };
  const material = new ShaderMaterial({
    uniforms, transparent:true, side:DoubleSide, depthWrite:true,
    vertexShader:`
      attribute float style;
      uniform float blink, voice, clock, origin;
      varying vec3 eye, N, local;
      varying vec2 tex;
      varying float tag, y;
      void main(){
        vec3 q = position;
        if(style>18.5){
          float a=clock*(style==19.?1.28:2.71);
          q.yz=mat2(cos(a),sin(a),-sin(a),cos(a))*q.yz;
        }
        if(style==6. || style==17.) q.y=mix(q.y,.108+.1*abs(q.x),blink);
        if(style==4. || style==5. || style==16.){
          float mouth = smoothstep(.055,.074,q.z)*(1.-smoothstep(.015,.032,abs(q.x)));
          q.y-=.006*voice*mouth*(1.-smoothstep(.05,.057,q.y));
        }
        if(style==7. || style==8. || style==0. || style==2.){
          float drift=smoothstep(.085,.202,-q.z)*smoothstep(.11,.15,q.y);
          q.y+=drift*.011*sin(clock*3.+18.*q.x);
        }
        local=q;
        vec4 p = modelViewMatrix*vec4(q,1.);
        y = (modelMatrix*vec4(q,1.)).y-origin;
        eye=-p.xyz;
        N=normalMatrix*normal;
        gl_Position=projectionMatrix*p;
        tex=uv;
        tag=style;
      }`,
    fragmentShader:palette+`
      uniform float intensity;
      varying vec3 eye, N, local;
      varying vec2 tex;
      varying float tag,y;
      float band(float p,float e,float w) {
        float b=max(fwidth(p)*.6,.0001);
        return 1.-smoothstep(w-b,w+b,abs(p-e));
      }
      void main(){
        if(reveal(y)<.01)discard;
        vec3 n=normalize(N), look=normalize(eye);
        if(dot(n,look)<0.)n=-n;
        float edge = 1.-clamp(dot(n,look),0.,1.);
        float rim=edge*edge*edge;
        float key = dot(n,normalize(vec3(-.57,.83,.35)));
        float plane=.06+.33*smoothstep(-.29,-.19,key)+.46*smoothstep(.29,.39,key)+.15*smoothstep(.74,.81,key);
        float u=tex.x,v=tex.y;
        float h = y+.025*local.z;
        float beam=pow(.5+.5*cos(h*9.-clock*2.),14.);
        float etch=line(h*111.-clock*.7);
        vec3 white=mix(vec3(.24,.31,.76),vec3(.92,.98,1.),plane);
        vec3 dark=mix(plum,vec3(.074,.068,.52),plane*plane);
        vec3 c=white;
        float a=.81, shine=1.;
        float seam=0.;
        if(tag==1. || tag==11.){c=dark; a=.88;}
        if(tag==2.){c=red*(.84+plane*.53)+vec3(.17,.04,.04)*rim;a=.99;shine=.29;}
        if(tag==3.){c=vec3(.91,1.,1.)*1.38;a=1.;}
        if(tag==4.){
          vec3 p=local*1000.;
          vec2 blush=(vec2(abs(p.x),p.y)-vec2(45.,93.))/vec2(20.,11.);
          float cheeks=exp(-dot(blush,blush))*smoothstep(40.,65.,p.z);
          float sun=.21+.79*smoothstep(-.04,.091,key);
          c=mix(vec3(.23,.17,.57),vec3(1.,.858,.835),.23+.58*sun+.21*key);
          c=mix(c,vec3(1.,.24,.32),.39*cheeks);
          c+=ice*(.101*rim+.067*etch+.042*beam);
          shine=.14;a=.97;
        }
        if(tag==5. || tag==17.){c=plum*.38;shine=0.;a=1.;}
        if(tag==6.){
          vec2 p=(tex-vec2(.46,.54))*vec2(2.47,.94);
          float r=length(p);
          c=mix(vec3(.96,.94,1.),mix(plum,blue,1.-v),1.-smoothstep(.409,.474,r));
          c=mix(c,vec3(.009,.003,.04),1.-smoothstep(.22,.27,r));
          c=mix(c,ice,1.-smoothstep(.074,.104,length(p-vec2(-.139,.192))));
          c+=vec3(.48,.27,.13)*(1.-smoothstep(.04,.068,length(p-vec2(.19,-.22))));
          shine=0.;a=1.;
        }
        if(tag==16.){c=vec3(.64,.084,.156);shine=.1;a=.91;}
        if(tag==7. || tag==8.){
          float high=sin(27.*v+5.*u+.9*sin(u*22.));
          c=mix(plum,tag==7.?vec3(.102,.068,.47):vec3(.215,.25,.92),.23+.74*plane);
          c+=ice*(.1*line(19.*u+.25*sin(5.*v))+.25*smoothstep(.84,.91,high)*smoothstep(.27,.64,key));
          c+=red*.31*smoothstep(.67,.95,v);
          a=.94;shine=.63;
        }
        if(tag==9.){
          float drop=abs(sin(u*6.2832));
          float p=local.y+.087*drop;
          c=mix(dark,white,smoothstep(.306,.309,p));
          c=mix(c,blue,.43*band(p,.253,.021));
          c=mix(c,red,band(p,.29,.005));
          seam=band(p,.265,.0014)+band(drop,.875,.009);
          a=.72+.18*step(.305,p);
        }
        if(tag==10.){
          float cut=local.y-.11*cos(u*6.2832);
          c=mix(dark,uvBlue,.4+.2*plane);
          c=mix(c,white,smoothstep(.23,.231,cut));
          c=mix(c,red,band(cut,.217,.007));
          seam=band(cut,.184,.002)+.43*band(cut,.201,.0015);
          a=.65+.18*step(.23,cut);
        }
        if(tag==12.){
          float cut=v-.12*cos(6.2832*u);
          c=mix(dark,white,smoothstep(.34,.348,cut));
          c=mix(c,red,band(cut,.31,.014));
          seam=band(cut,.26,.005)+band(cut,.722,.004);
          a=.74;
        }
        if(tag==13.){
          c=dark*.66+blue*(.13+.26*step(.96,fract(36.*u)));
          seam=.77*band(v,.213,.024)+.77*band(v,.787,.024);
          a=.93;
        }
        if(tag==14.){
          float r=fract(u-.218*clock);
          float b=fract(u-.43*clock+.4);
          c=mix(blue,red,.48+.4*cos(6.283185*u))*.36+ice*.081;
          c+=red*.8*exp(-13.*r)+ice*.92*exp(-17.*b);
          c+=vec3(1.)*(exp(-80.*b)+exp(-80.*r));
          a=1.;shine=.16;
        }
        if(tag==15.){
          c=blue+ice*.11; a=.17+.48*rim;
          seam=.7*line(32.*u+v*1.6);
        }
        if(tag>18.5){
          c=(tag==19.?red:ice)*1.44+vec3(.88)*exp(-12.*u);
          a=1.-smoothstep(.51,1.,u);shine=.08;
        }
        if(tag==18.){
          c=mix(vec3(1.42,1.33,1.16),red,smoothstep(.24,.48,abs(v-.5)));
          c+=vec3(.24)*intensity;a=1.;
        }
        float stripe=abs(fract(h*25.-clock*.24)-.5);
        if((tag==9. || tag==10. || tag==12. || tag==15.) && rim<.18){
          a*=.58+.42*smoothstep(.014,.082,stripe);
          c+=ice*.047*line(43.*u+.74*v);
        }
        c+=shine*(ice*((.096+.12*beam)*etch+.042*beam+.09*edge+1.29*rim)
          +red*(.21*rim+.065*beam)*smoothstep(.1,.8,n.x));
        c+=vec3(.85,.975,1.)*(seam*(.76+.54*beam)+1.7*exp(-54.*abs(y-presence*1.95)));
        a=min(1.,a+.32*rim+.1*beam+.22*seam);
        gl_FragColor=vec4(c*(1.-night*.09),a*reveal(y)*(1.-.45*away));
        #include <colorspace_fragment>
      }`,
  });
  material.forceSinglePass=true;
  return { uniforms, material };
}
type Lights = ReturnType<typeof projection>['uniforms'];

function exposure(g: BufferGeometry, poses: Matrix4[], index: number, uniforms: Lights) {
  const mat = new ShaderMaterial({
    uniforms:{...uniforms, pose:{value:poses}, stepBack:{value:index}},
    transparent:true, depthWrite:false, blending:AdditiveBlending,
    vertexShader:`
      attribute float style;
      uniform mat4 pose[${poses.length}];
      uniform float stepBack, clock;
      varying vec3 eye, N, point;
      varying float falloff;
      void main(){
        mat4 link=pose[int(style+.5)];
        vec3 p=(link*vec4(position,1.)).xyz;
        float k=stepBack;
        // A bent line of travel through three planes of exposure.
        float spread=smoothstep(.12,1.1,p.y);
        float angle=-.061*k;
        vec2 q=p.xz*(1.-.044*k);
        p.xz=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*q;
        p.x-=k*(.121+spread*(.084+.01*sin(clock*1.6)));
        p.z-=k*(.062+spread*.061);
        falloff=1.-smoothstep(.423,.573,length(p.xz));
        p.xz*=min(1.,.592/max(.001,length(p.xz)));
        p.y*=1.-.011*k;
        point=p;
        vec4 v=modelViewMatrix*vec4(p,1.);
        eye=-v.xyz;
        N=normalMatrix*mat3(link)*normal;
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:palette+`
      uniform float stepBack;
      varying vec3 eye, N, point;
      varying float falloff;
      void main(){
        float f=abs(dot(normalize(N),normalize(eye)));
        float rim=pow(1.-f,2.2);
        float trace=line(point.y*78.-clock*.65+.7*stepBack);
        float lift=smoothstep(.09,1.13,point.y);
        float sweep=pow(.5+.5*sin(14.*point.y+clock*2.4+stepBack*2.),6.);
        vec3 hue=stepBack>1.5?red:vec3(.07,.22,1.);
        vec3 c=hue*(.71+.73*sweep)+vec3(.17,.26,.63)*rim;
        float alpha=(.03+.62*rim+.22*trace+.09*sweep)*(.18+.82*lift);
        alpha*=falloff*(.9+.22*smoothstep(-.49,-.16,point.x));
        gl_FragColor=vec4(c,alpha*reveal(point.y)*(1.15-.22*stepBack)*(1.-.8*away));
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new Mesh(g,mat);
  mesh.frustumCulled=false;
  mesh.renderOrder=-4+index;
  return mesh;
}

// Seven blades follow cubic paths in space. Their ink breaks into moving
// chevrons towards the tip, leaving two separate hairlines on either side.
function wakes(uniforms: Lights) {
  const paths = Array.from({length:28},()=>new Vector3());
  const d = new Draft();
  for(let i=0;i<7;i++) d.patch(i,48,2,(u,v)=>[u*1000,v*1000,0]);
  const mat = new ShaderMaterial({
    uniforms:{...uniforms, paths:{value:paths}}, transparent:true, side:DoubleSide, depthWrite:false,
    vertexShader:`
      uniform vec3 paths[28];
      uniform float clock,intensity,away;
      attribute float style;
      varying vec2 tex;
      varying float kind,y;
      void main(){
        int i=int(style+.5)*4;
        float u=uv.x,t=1.-u;
        vec3 p=t*t*t*paths[i]+3.*u*t*t*paths[i+1]+3.*u*u*t*paths[i+2]+u*u*u*paths[i+3];
        float w=style<.5?.097:(style<1.5?.025:(style<2.5?.095:(style<3.5?.054:(style<5.5?.043:.017))));
        float b=uv.y-.5;
        float swing=sin(u*6.+clock*2.3+style);
        vec3 side=style<3.5?vec3(.15,sin(u*2.+.56),cos(u*2.+.56)):vec3(.38,1.,1.47);
        p+=w*side*(b+.12*swing)*pow(max(.00001,sin(3.14159*u)),.65)*(1.+.25*intensity-.67*away);
        p.xz*=min(1.,.589/max(.001,length(p.xz)));
        p.y=max(.006,p.y);
        tex=uv; kind=style; y=p.y;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:palette+`
      varying vec2 tex;
      varying float kind,y;
      void main(){
        float u=tex.x,v=tex.y;
        float k=floor(kind+.5);
        float phase=fract(u*4.-clock*.87+v*.15+k*.31);
        float split=smoothstep(.22,.24,u)*step(.75,v)*step(v,.85);
        float cut=step(.29+v*.28,u)*step(phase,.14);
        if(split+cut>.01) discard;
        float slash=smoothstep(.55,.56,v-.15*sin(5.*u));
        float hot=smoothstep(.86,.9,v)+1.-smoothstep(.04,.09,v);
        vec3 base=(k==0.||k==3.||k==4.||k==6.)?red:blue;
        vec3 c=mix(uvBlue*.68,base,.19+.95*slash);
        c=mix(c,ice,.9*hot)+base*.45*pow(1.-phase,4.);
        float alpha=(.96+.15*hot-.29*u)*(1.-smoothstep(.82,1.,u));
        gl_FragColor=vec4(c,alpha*reveal(y)*(1.-.81*away));
        #include <colorspace_fragment>
      }`,
  });
  mat.forceSinglePass=true;
  const mesh=new Mesh(d.geometry(),mat);
  mesh.frustumCulled=false;
  mesh.renderOrder=2;
  return {mesh,paths};
}

// These small, depth-tested pools of radiance move with the actual lights.
function glints(uniforms: Lights) {
  const d = new Draft(), sources = Array.from({length:10},()=>new Vector3());
  for(let i=0;i<sources.length;i++)d.patch(i,1,1,(u,v)=>[u*1000-500,v*1000-500,0]);
  const mat = new ShaderMaterial({
    uniforms:{...uniforms,sources:{value:sources}}, transparent:true,
    blending:AdditiveBlending,depthWrite:false,
    vertexShader:`
      attribute float style;
      uniform vec3 sources[10];
      varying float k,y;
      varying vec2 tex;
      void main(){
        vec3 s=sources[int(style+.5)];
        vec4 p=modelViewMatrix*vec4(s,1.);
        k=style;
        y=s.y;
        tex=position.xy;
        float d=style<4.? .123:(style<6.? .18:.275);
        p.xy+=d*position.xy*length(modelViewMatrix[0].xyz);
        p.z+=d*.18;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:palette+`
      varying vec2 tex;
      varying float k,y;
      void main(){
        float f=dot(tex,tex);
        vec3 tint=k>6.5?blue:red;
        float spot=.23*exp(-24.*f)+.56*exp(-150.*f);
        if(k>5.5)spot*=.37;
        gl_FragColor=vec4(tint+.082*ice,spot*reveal(y)*(1.-.84*away));
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new Mesh(d.geometry(),mat);
  mesh.frustumCulled=false;
  mesh.renderOrder=3;
  return {mesh,sources};
}

function flare(uniforms: Lights) {
  const d = new Draft();
  d.patch(0,1,1,(u,v)=>[1000*u-500,1000*v-500,0]);
  const material = new ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:AdditiveBlending,
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xy;
        vec4 h=modelViewMatrix*vec4(0.,0.,0.,1.);
        h.xy+=position.xy*length(modelViewMatrix[0].xyz);
        gl_Position=projectionMatrix*h;
      }`,
    fragmentShader:palette+`
      varying vec2 p;
      uniform float intensity;
      void main(){
        float f=dot(p,p);
        float light=.62*exp(-29.*f)+.52*exp(-143.*f);
        float ray=exp(-50.*abs(p.y)-19.*abs(p.x))+.34*exp(-213.*abs(p.y)-7.*abs(p.x));
        gl_FragColor=vec4(red+.2*ice,(light+ray)*intensity*presence*(1.-.86*away));
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new Mesh(d.geometry(),material);
  mesh.renderOrder=4;
  return mesh;
}

export function create(): Candidate {
  const root = new Group(), stage = new Group();
  root.add(stage);
  const {material,uniforms} = projection();
  const links: Mesh[] = [], sketch = new Draft();
  const rim=new Draft();
  wheel(rim);
  const wheels=rim.geometry();
  function part(draw: ((draft: Draft)=>void) | BufferGeometry) {
    let geo: BufferGeometry;
    if (typeof draw === 'function') {
      const d=new Draft(sketch,links.length);
      draw(d);
      geo=d.geometry();
    } else geo=draw;
    const mesh=new Mesh(geo,material);
    stage.add(mesh);
    links.push(mesh);
    return mesh;
  }
  const torso=part(costume), head=part(face);
  const neck=part(d=>d.contour(ink,[[0,46,41],[30,46,47],[69,43,45],[100,43,49],[125,37,34]],20));
  const tail=part(d=>{
    // The two extra planes of the collar shine through each other.
    d.contour(glass,[[365,150,105],[407,179,90],[444,121,81],[482,86,73]],34,
      (p,a,v)=>{p[1]-=31*v*cos(a);},false);
  });
  const sides=[-1,1].map(s=>({
    s, upper:part(d=>sleeves(d,true,s)), lower:part(d=>sleeves(d,false,s)),
    hand:part(d=>hand(d,s)), thigh:part(d=>leggings(d,true,s)), calf:part(d=>leggings(d,false,s)),
    boot:part(d=>boot(d,s)), front:part(wheels), rear:part(wheels),
  }));
  const light=part(star), halo=flare(uniforms);
  const {mesh:trails,paths:p}=wakes(uniforms);
  const ghost=sketch.geometry();
  const poses=[1,2].map(i=>{
    const transforms=links.map(()=>new Matrix4());
    stage.add(exposure(ghost,transforms,i,uniforms));
    return transforms;
  });
  const {mesh:shine,sources}=glints(uniforms);
  stage.add(halo,trails,shine);
  const red = new Color(0xff3155), mint = new Color(TONE.mint), amber = new Color(0xffa92a);
  const boneX=new Vector3(),boneY=new Vector3(),boneZ=new Vector3(),basis=new Matrix4();
  const joint=new Vector3(),bend=new Vector3(),axis=new Vector3(),forward=new Vector3();
  const shoulder=new Vector3(),hip=new Vector3(),ankle=new Vector3(),nape=new Vector3(),at=new Vector3();
  function along(link: Mesh, bottom: Vector3, top: Vector3, length: number, normal: Vector3) {
    boneY.subVectors(top,bottom);
    link.scale.y=boneY.length()/length;
    boneY.normalize();
    boneX.crossVectors(boneY,normal).normalize();
    boneZ.crossVectors(boneX,boneY);
    link.quaternion.setFromRotationMatrix(basis.makeBasis(boneX,boneY,boneZ));
    link.position.copy(bottom);
  }
  function solve(a:Vector3,b:Vector3,upper:Mesh,lower:Mesh,m:number,n:number,normal:Vector3) {
    axis.subVectors(b,a);
    const d=axis.length();
    axis.normalize();
    const l=(m*m-n*n+d*d)/(2*d);
    bend.addScaledVector(axis,-bend.dot(axis)).normalize();
    joint.copy(a).addScaledVector(axis,l).addScaledVector(bend,sqrt(max(.00009,m*m-l*l)));
    // At full bank the light can pass directly above the leading shoulder.
    // Tuck the elbow in smoothly as the wrist crosses that plane.
    const radius=Math.hypot(joint.x,joint.z);
    if(radius>.445) {
      const tuck=(.445+.061*Math.tanh((radius-.445)/.061))/radius;
      joint.x*=tuck;
      joint.z*=tuck;
    }
    along(upper,joint,a,m,normal);
    along(lower,b,joint,n,normal);
  }

  let roll=0;
  function update(frame: Frame) {
    const w=frame.weight, still=frame.reduced, t=still?1.1:frame.time;
    const talk=w.speaking, pause=w['needs-you'], think=w.thinking, listen=w.listening;
    const yes=w.approved, away=w.unbound;
    const beat=still?0:frame.beat, voice=still?0:frame.voice;
    const enter=1-frame.presence;
    const speed=still?0:limit(Math.hypot(frame.travel.x,frame.travel.z)*1.4);
    const steer=still?0:Math.max(-1,Math.min(1,frame.travel.x*1.4));
    const look=still?0:frame.look.yaw, pitch=still?0:frame.look.pitch;
    root.visible=frame.presence>.001;
    stage.rotation.y=-.062-.89*enter+steer*.49-1.89*away;
    const rate=(.32+.53*speed+.25*enter+.13*yes)*(1-.89*pause-.47*listen-.6*think);
    if(!still) roll+=frame.dt*rate/.074;
    uniforms.clock.value=t;
    uniforms.blink.value=still?0:bell((((t+.12)%4.7)-2.04)*17);
    uniforms.voice.value=voice;
    uniforms.night.value=frame.night;
    uniforms.origin.value=root.position.y;
    uniforms.presence.value=frame.presence;
    uniforms.away.value=away;
    uniforms.red.value.copy(red).lerp(amber,pause).lerp(mint,yes);
    uniforms.intensity.value=.84+.09*sin(3.3*t)+.51*voice+.45*beat+.3*yes;
    const settle=.68*listen+.81*think+.94*pause+.8*yes+.3*talk;
    for(let k=2;k>=0;--k) {
      const now=t-k*.275;
      const swing=sin(now*1.68+.32), rock=cos(now*1.68+.32);
      const cycle=swing*(1-.81*settle), push=.035*cycle;
      // Sink over the front knee. Hip and shoulder axes bank in opposite
      // directions, with the outside hip high over the pushing skate.
      torso.position.set(-.024+push-.03*settle, .792+.023*rock+.053*settle-.025*speed-.043*enter,-.139+.013*cycle);
      torso.rotation.set(1.112-.428*settle+.078*speed+.052*cycle-.052*beat+.06*away,
        .858+.061*cycle-.24*settle+.08*steer,.405-.19*settle-.044*rock,'YXZ');
      tail.position.copy(torso.position);
      tail.quaternion.copy(torso.quaternion);
      nape.set(0,.421,0).applyQuaternion(torso.quaternion).add(torso.position);
      head.position.set(0,.491,.009).applyQuaternion(torso.quaternion).add(torso.position);
      head.position.y-=.012;
      head.rotation.set(.085+.032*rock+.32*pitch+.36*think+.14*away-.1*listen-.084*yes+.119*beat*yes+.07*voice,
        .084+.041*swing+.62*look+.32*think-.18*listen+.31*away+.39*k,
        -.142+.033*cycle-.27*listen+.21*think+.07*pause,'YXZ');
      at.set(0,.066,-.019).applyQuaternion(head.quaternion).add(head.position);
      along(neck,nape,at,.125,forward.set(0,0,1));
      for(const side of sides) {
        const {s,upper,lower,hand,thigh,calf,boot,front,rear}=side;
        const lead=s>0;
        const drift=.5-.5*cycle;
        const tilt=lead?-.12+.06*cycle:-.22+.12*settle;
        const lift=lead?0:.063*drift+.135*speed+.12*away;
        const yaw=lead?.8+.135*cycle-.37*pause:1.07+.09*cycle-.38*settle;
        boot.rotation.set(lift,yaw,tilt,'YXZ');
        boot.position.set(lead?.188+.042*cycle:.078*settle-.371+.018*rock,
          0,lead?.085-.045*cycle:-.238+.065*settle+.025*cycle);
        at.set(0,.074,.128).applyQuaternion(boot.quaternion);
        boot.position.y=.0745-at.y+(lead?0:.011*drift*speed);
        front.position.copy(at).add(boot.position);
        rear.position.set(0,.074,-.041).applyQuaternion(boot.quaternion).add(boot.position);
        front.rotation.set((still?0:roll)+.6*s,0,0);
        rear.rotation.set((still?0:roll)+1.71*s,0,0);
        front.quaternion.premultiply(boot.quaternion);
        rear.quaternion.premultiply(boot.quaternion);
        ankle.set(0,.222,-.013).applyQuaternion(boot.quaternion).add(boot.position);
        hip.set(.09*s,.027-s*.059,-.057*s).add(torso.position);
        forward.set(lead?.68:.55,0,lead?.74:.84);
        bend.set(lead?.93:-.22,-.13,lead?.59:1.);
        solve(hip,ankle,thigh,calf,.405,.403,forward);

        shoulder.set(s*.145,.392,.004).applyQuaternion(torso.quaternion).add(torso.position);
        if(lead) {
          const present=.053*pause+.035*talk;
          hand.position.set(.343+.017*swing-.122*think-.07*listen-.055*pause-.091*away-.029*speed,
            .91+.024*cycle+.054*talk+.068*voice+.133*pause+.202*yes+.075*beat-.081*listen+
            .12*think-.207*away+.046*sin(3.4*now)*think,
            .246+.022*rock+present+.019*pause+.05*think+.006*listen+.026*speed*(1-settle));
          hand.rotation.set(-.17-.15*yes+.09*cycle+.2*away,
            .702-.42*pause+.27*listen+.28*think,-.16+.2*think+.24*yes,'YXZ');
          // Keep the palm in front of the shoulder even when folding away.
          // Crossing its plane would reverse the elbow during a transition.
          const depth=shoulder.z+.124;
          hand.position.z=max(depth,hand.position.z);
          hand.position.x=min(hand.position.x,sqrt(max(.01,.427**2-hand.position.z**2)));
          bend.set(.063,-1,-.19);
          forward.set(.35,0,1);
        } else {
          hand.position.set(-.39+.021*rock+.059*settle+.047*away,.894-.044*cycle+.097*yes-.157*pause-.138*listen+.12*away,
            -.096-.049*cycle+.131*listen+.038*think-.05*away);
          hand.rotation.set(.069+.126*cycle+.48*listen+.76*pause,-1.87+.52*think,1.64+.32*rock,'YXZ');
          bend.set(-.87,.31-1.1*listen-.96*pause-.18*think,-.22);
          forward.set(-.28,0,1);
        }
        // The outside arm trails naturally as the shoulders twist into a turn.
        at.subVectors(hand.position,shoulder).clampLength(0,.512);
        hand.position.copy(shoulder).add(at);
        solve(shoulder,hand.position,upper,lower,.266,.25,forward);
      }
      if(k>0){
        const snapshot=poses[k-1];
        for(let i=0;i<links.length;i++) {
          const link=links[i];
          snapshot[i].compose(link.position,link.quaternion,link.scale);
        }
      }
    }
    const palm=sides[1].hand;
    const orbit=think*.049;
    light.position.set(orbit*cos(3.4*t),.091+.01*sin(t*2.64)+.035*voice+.084*yes+.07*beat,
      .087+orbit*sin(3.4*t)).applyQuaternion(palm.quaternion).add(palm.position);
    light.rotation.set(.13,1.51*t, .19*sin(t*2.64)+.5*think);
    light.scale.setScalar(1+.18*beat+.23*voice+.25*yes-.75*away);
    halo.position.copy(light.position);
    halo.scale.setScalar(.29+.09*beat+.13*voice+.21*yes);
    halo.visible=frame.presence*1.95>light.position.y;
    const h=head.position, b=torso.position;
    const a=.33*tau-.173+t*1.28;
    for(let i=0;i<4;i++){
      const side=sides[i>>1], ring=i%2?side.front:side.rear;
      sources[i].set(0,.039*cos(a),.039*sin(a)).applyQuaternion(ring.quaternion).add(ring.position);
    }
    sources[4].set(-.092,.144,-.026).applyQuaternion(head.quaternion).add(h);
    sources[5].set(0,.365,.125).applyQuaternion(torso.quaternion).add(b);
    sources[6].set(-.13,.181,.038).applyQuaternion(torso.quaternion).add(b);
    sources[7].set(.115,.36,.068).applyQuaternion(torso.quaternion).add(b);
    sources[8].set(-.102,.214,-.08).applyQuaternion(head.quaternion).add(h);
    sources[9].copy(sides[1].calf.position).lerp(sides[1].thigh.position,.7);
    const wave=.03*sin(2.4*t);
    p[0].set(-.079,.157,-.06).applyQuaternion(head.quaternion).add(h);
    p[1].set(h.x-.31,h.y+.34+wave,h.z-.21);
    p[2].set(-.35,h.y+.222+wave,-.11);
    p[3].set(-.545,h.y+.22+wave,-.17);
    p[4].copy(p[0]);p[5].copy(p[1]);p[5].y+=.05;
    p[6].copy(p[2]);p[6].y+=.035;
    p[7].set(-.45,h.y+.304+wave,-.31);
    p[8].set(-.089,.151,-.034).applyQuaternion(torso.quaternion).add(b);
    p[9].set(-.475,b.y+.19,-.24);
    p[10].set(-.556,b.y-.122,.29);
    p[11].set(-.158,b.y-.32+wave,.414);
    p[12].copy(p[8]);p[13].copy(p[9]);p[13].y-=.07;
    p[14].copy(p[10]);p[14].y-=.073;
    p[15].set(-.094,b.y-.341+wave,.371);
    for(let i=0;i<2;i++) {
      const j=16+4*i;
      p[j].copy(sides[i].rear.position);
      p[j].y-=.057;
      p[j+1].copy(p[j]);p[j+1].x-=.32;p[j+1].y=.028;
      p[j+2].set(-.403,.078+.107*i,-.417+.134*i);
      p[j+3].set(.24-.33*i,.052+.055*i,-.492);
    }
    p[24].copy(light.position);
    p[25].copy(p[24]);p[25].x-=.039;p[25].y-=.069;
    p[26].copy(palm.position);p[26].x+=.03;p[26].y+=.008;
    p[27].copy(palm.position);p[27].x-=.074;p[27].z-=.05;
  }
  return {root,update};
}
