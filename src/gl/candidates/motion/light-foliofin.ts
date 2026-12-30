import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group,
  Mesh, MeshStandardMaterial, ShaderMaterial, Vector2, Vector3,
} from 'three';
import { glow, TONE, type Candidate, type Frame } from '../kit';

const { PI, cos, sin, sqrt, pow, abs, min, max, hypot } = Math;
const tau = PI * 2;
const blink = (x: number) => Math.exp(-x*x*111);
const clamp = (x: number) => max(0, min(1, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const group = (parent: Group, x = 0, y = 0, z = 0) => {
  const g = new Group();
  parent.add(g);
  g.position.set(x, y, z);
  return g;
};

// All dimensions in the joinery below are millimetres. One draw per moving part,
// including its veneers, brass edging, fasteners and any light under the enamel.
const stock = (hex: number, rough: number, metal: number, kind = 0, power = 0) =>
  ({ colour: new Color(hex), rough, metal, kind, power });
type Stock = ReturnType<typeof stock>;
const porcelain = stock(0xffedcb, .265, .09);
const kingfisher = stock(0x16545a, .23, .49);
const blueSteel = stock(0x102c34, .3, .56);
const ink = stock(TONE.ink, .44, .31);
const gold = stock(0xe9ad57, .252, .8);
const paleGold = stock(0xffda86, .23, .69);
const copper = stock(0x99502a, .33, .68);
const walnut = stock(0x813f22, .32, .15, 1);
const light = stock(TONE.lightHot, .26, .1, 2, 2.45);
const trace = stock(TONE.light, .32, .29, 2, .96);
const cornea = stock(TONE.ink, .18, .18, 3);
const opal = stock(0xc3fff9, .23, .05, 4, 1.9);
type Point = [number, number, number];
type Edge = (t: number) => number;
// Axis position, centre offset, first and second radius, optional lateral offset.
type Station = [number, number, number, number, number?];

class Casting {
  private vertices = 0;
  private indices = 0;
  private sections: {
    m: Stock, around: number, along: number, point: (a: number,t: number) => Vector3, patch: boolean
  }[] = [];

  constructor(readonly parent: Group, readonly material: MeshStandardMaterial) {}

  private skin(m: Stock, around: number, along: number, point: (a: number, t: number) => Vector3, patch = false) {
    this.vertices += around * (along + 1);
    this.indices += (patch ? around - 1 : around) * along * 6;
    this.sections.push({m,around,along,point,patch});
  }

  lathe(m: Stock, axis: 'x' | 'y' | 'z', rows: Station[], around = 20, steps = 3,
    flutes?: (a: number, t: number) => number, arc?: [Edge, Edge, number]) {
    const p = V();
    const n = rows.length - 1;
    let arcStart = 0, arcWidth = 1, rise = 0;
    let prev = -1, h = 0, b = 0, rx = 0, ry = 0, d = 0;
    this.skin(m, around, n * steps, (a, t) => {
      if (t !== prev) {
        prev = t;
        const i = min(n - 1, Math.floor(t * n)), s = t * n - i;
        const lerp = (k: number) => {
          const a = rows[i][k] ?? 0, b = rows[i + 1][k] ?? 0;
          if (steps === 1) return a + (b - a) * s;
          const m = (b - (rows[max(0, i - 1)][k] ?? 0)) * .45;
          const l = ((rows[min(i + 2, n)][k] ?? 0) - a) * .45;
          return a + s * (m + s * (3 * (b - a) - 2 * m - l + s * (m + l + 2 * (a - b))));
        };
        h = lerp(0); b = lerp(1); rx = max(.01, lerp(2)); ry = max(.01, lerp(3)); d = lerp(4);
        if (arc) {
          arcStart = arc[0](t);
          arcWidth = (arc[1](t)-arcStart)/tau;
          rise = arc[2]*sqrt(sin(t*PI)) / max(1,min(rx,ry));
        }
      }
      a = arcStart + arcWidth*a;
      const k = (flutes ? flutes(a, t) : 1) + rise;
      const x = d + rx * sin(a) * k, y = ry * cos(a) * k;
      if (axis === 'y') return p.set(x, h, b + y);
      if (axis === 'x') return p.set(h, x, b - y);
      return p.set(x, b - y, h);
    }, !!arc);
  }

  bead(m: Stock, x: number, y: number, z: number, w: number, h = w, l = w, n = 11) {
    const p = V();
    this.skin(m, n, Math.ceil(n * .6), (a, t) => {
      const s = sin(PI * t);
      return p.set(x + w * sin(a) * s, y - h * cos(PI * t), z + l * cos(a) * s);
    });
  }

  // A bent wire with a parallel transported section. The same tool cuts tapered
  // lines into the feathers and forms the flexible conductors behind the throat.
  wire(m: Stock, r: number, path: Point[], end = r, n = 7, steps = 3) {
    const pts = path.map(p => V(...p));
    const along = (path.length - 1) * steps;
    const p = V(), tan = V(), u = V(), v = V(), out = V();
    this.skin(m, n, along, (a, t) => {
      if (a === 0) {
        const k = t * (path.length - 1), i = min(path.length - 2, Math.floor(k)), s = k - i;
        const b = pts[i], c = pts[i + 1], e = pts[max(0, i - 1)], f = pts[min(path.length - 1, i + 2)];
        p.copy(b).multiplyScalar(1 - 2.5*s*s + 1.5*s*s*s).addScaledVector(c, s*s*(2 - 1.5*s) + s*.5)
          .addScaledVector(e, -.5*s*(1-s)*(1-s)).addScaledVector(f, -.5*s*s*(1-s));
        tan.copy(b).multiplyScalar(-5*s+4.5*s*s).addScaledVector(c, .5+4*s-4.5*s*s)
          .addScaledVector(e, -.5+2*s-1.5*s*s).addScaledVector(f, 1.5*s*s-s).normalize();
        if (t === 0) u.set(abs(tan.x) < .9 ? 1 : 0, abs(tan.x) < .9 ? 0 : 1, 0);
        v.crossVectors(tan, u).normalize(); u.crossVectors(v, tan);
      }
      const rad = r + (end - r) * t;
      return out.copy(p).addScaledVector(u, rad * cos(a)).addScaledVector(v, rad * sin(a));
    });
  }

  pin(x: number, y: number, z: number, r: number, width: number) {
    const section = (m: Stock, a: number, b: number, h: number) => {
      this.lathe(m, 'x', [[x+a,z,0,0,y], [x+a,z,h*.91,h*.91,y], [x+a+1.6,z,h,h,y],
        [x+b-1.6,z,h,h,y], [x+b,z,h*.91,h*.91,y], [x+b,z,0,0,y]], 18, 1);
    };
    section(blueSteel, -width, width, r);
    for (const s of [-1, 1]) {
      section(gold, s*(width+1.5)-3.5, s*(width+1.5)+3.5, r*.89);
      this.bead(copper, x+s*(width+5), y, z, 2.3, r*.65, r*.65);
      this.bead(paleGold, x+s*(width+7), y, z, 2.7, r*.43, r*.43);
      this.bead(trace, x+s*(width+9), y, z, 1.6, r*.23, r*.23, 8);
    }
  }

  cast() {
    // Flatten the sections once, straight into the final GPU buffers.
    const pos = new Float32Array(3*this.vertices), colours = new Float32Array(3*this.vertices);
    const finish = new Float32Array(4*this.vertices), index = new Uint16Array(this.indices);
    let vertex = 0, idx = 0;
    for (const {m,around,along,point,patch} of this.sections) {
      const span = patch ? around - 1 : around;
      const { r,g,b } = m.colour;
      for (let j = 0; j <= along; ++j) {
        for (let i = 0; i < around; ++i) {
          const p = point(tau*i/span,j/along);
          const a = vertex++;
          pos[a*3] = p.x; pos[a*3+1] = p.y; pos[a*3+2] = p.z;
          colours[a*3] = r; colours[a*3+1] = g; colours[a*3+2] = b;
          finish[a*4] = m.rough; finish[a*4+1] = m.metal;
          finish[a*4+2] = m.kind; finish[a*4+3] = m.power;
          if (j === along || i === span) continue;
          const c = i === around-1 ? a+1-around : a+1;
          index[idx++] = a; index[idx++] = c; index[idx++] = a+around;
          index[idx++] = c; index[idx++] = c+around; index[idx++] = a+around;
        }
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(pos, 3));
    geometry.setAttribute('color', new BufferAttribute(colours, 3));
    geometry.setAttribute('alloy', new BufferAttribute(finish, 4));
    geometry.setIndex(new BufferAttribute(index, 1));
    geometry.computeVertexNormals();
    const mesh = new Mesh(geometry, this.material);
    this.parent.add(mesh);
    return mesh;
  }
}

function lacquer() {
  const uniforms = {
    hue: { value: new Color() }, leaf: { value: new Color() }, dusk: { value: 0 }, power: { value: 1 },
    lamp: { value: V() }, book: { value: V() }, gaze: { value: new Vector2() }, lid: { value: 1 },
  };
  const material = new MeshStandardMaterial({ vertexColors: true });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    const common = 'varying vec4 vAlloy; varying vec3 vPart;';
    shader.vertexShader = common + ' attribute vec4 alloy;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vAlloy = alloy; vPart = position;');
    shader.fragmentShader = common + /* glsl */ `
      uniform vec3 hue, leaf, lamp, book;
      uniform float dusk, lid, power;
      uniform vec2 gaze;
    ` + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vAlloy.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vAlloy.y;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        float kind = vAlloy.z;
        if (abs(kind - 1.) < .4) {
          vec3 q = vPart * vec3(.097,.009,.073);
          float grain = q.x + q.z*.83 + .29*sin(q.z*1.4+q.y) + .42*sin(q.y*2.5+q.x*.6);
          float curl = sin(5.3*grain + .87*sin(grain*2.6)) * .11 + .075*sin(12.6*grain);
          diffuseColor.rgb *= .93 + curl + .19*sin(1.79*grain+sin(q.y));
          roughnessFactor += curl * .25;
        }
        vec3 l = (viewMatrix * vec4(lamp,1.)).xyz + vViewPosition;
        vec3 b = (viewMatrix * vec4(book,1.)).xyz + vViewPosition;
        vec3 spill = hue*(.11+max(0., dot(normal,normalize(l))))/(1.+dot(l,l)*64.);
        spill += leaf*(.08+max(0., dot(normal,normalize(b))))/(1.+dot(b,b)*39.);
        totalEmissiveRadiance = diffuseColor.rgb * (.035 + dusk*.135)
          + (diffuseColor.rgb*.58 + vec3(.085)) * spill * power * (1.25 + dusk*.65);
        if (vAlloy.w > 0.) totalEmissiveRadiance += (kind > 3.5 ? leaf : hue)*vAlloy.w*power;
        if (abs(kind-3.) < .4) {
          // The glass lens has a honey iris under a sliding pair of ceramic shutters.
          vec2 q = vPart.xy/41.;
          vec2 p = q - gaze;
          float r = length(p);
          float spoke = atan(p.y,p.x);
          float bands = .82 + .13*sin(63.*spoke+sin(spoke*13.)+8.*r) + .05*cos(147.*spoke);
          float iris = smoothstep(.535,.57,r)*(1.-smoothstep(.76,.9,r));
          vec3 honey = mix(vec3(.33,.095,.015), hue, .44-.4*q.y);
          vec3 glass = vec3(.006,.014,.021) + iris*honey*bands*(.7-.64*q.y)*power;
          glass += vec3(.105,.22,.24)*smoothstep(.25,.88,q.y)*(.8+.2*p.x);
          glass += smoothstep(.53,.56,r)*(1.-smoothstep(.56,.595,r))*.47*hue*power;
          glass += vec3(2.7)*(1.-smoothstep(.118,.16,length(p-vec2(-.24,.3))));
          glass += vec3(1.7)*(1.-smoothstep(.045,.08,length(p-vec2(.01,.42))));
          glass += vec3(.44,.87,1.)*(1.-smoothstep(.04,.075,length(p-vec2(.37,-.35))));
          float seam = q.y - (.15-.13*lid)*(1.-q.x*q.x) + .14*q.x*q.x*lid;
          float shut = smoothstep(lid-.025,lid+.012,abs(seam));
          vec3 cover = vec3(.075,.24,.245)*(.52+q.y*.4) + hue*.48*(1.-smoothstep(0.,.055,abs(seam)+lid));
          diffuseColor.rgb = mix(vec3(.002),cover,shut);
          totalEmissiveRadiance = mix(glass,cover*.21,shut);
          roughnessFactor = .29;
        }
      `);
  };
  return { material, uniforms };
}

// Long primaries are laminated like the edges of a closed book. Only the root
// of each wing is pinned, so the leaves can lift off the body on a bow.
function breast(body: Group, mat: MeshStandardMaterial) {
  const c = new Casting(body, mat);
  c.lathe(porcelain, 'y', [
    [-177,-19,0,0],[-165,-24,74,95],[-135,-28,112,159],[-82,-32,145,221],
    [-8,-39,164,263],[50,-47,160,261],[98,-45,142,222],
    [134,-26,110,165],[149,-7,78,114],[151,1,0,0],
  ], 144, 3, (a,t) => 1 - .035 * pow(.5 + .5*cos(24*a), 3) * sin(PI*t));
  c.lathe(blueSteel, 'y', [[-182,-33,0,0],[-174,-34,82,108],[-149,-38,111,148],
    [-135,-42,118,159],[-130,-42,117,150],[-124,-42,0,0]], 48, 2);
  c.lathe(gold,'y',[[-152,-37,109,147],[-148,-38,115,153],[-142,-39,117,155],[-139,-39,111,150]],48,1);
  c.lathe(kingfisher, 'y', [[120,-55,0,0],[130,-55,124,200],[147,-54,115,184],
    [161,-39,98,158],[166,-22,79,120],[166,-18,0,0]], 48);
  c.lathe(paleGold,'y',[[127,-54,120,194],[131,-55,126,201],[135,-55,123,198]],48,1);
  // A fan of sprung tail leaves beneath the wing tips.
  for (const s of [-1,0,1]) {
    c.lathe(s ? kingfisher : walnut,'z',[[-419+abs(s)*27,5,0,0,s*70],[-358,17,39,17,s*60],
      [-300,37,54,27,s*55],[-248,52,59,33,s*43],[-119,71,25,14,s*30]],20);
    c.wire(paleGold,2.1,[[s*49,84,-230],[s*55,61,-307],[s*60,34,-350],[s*69,7,-412+abs(s)*28]],.4);
  }
  for (const s of [-1,1]) {
    c.wire(gold, 2.2, [[s*19,149,115],[s*39,119,158],[s*61,71,191],[s*65,10,198],[s*49,-67,185],[s*14,-146,118]],1.5);
    c.wire(trace, 2.3, [[s*21,115,175],[s*30,76,201],[s*35,38,214]],1);
  }
  // Open-book maker's mark set into an escutcheon on the fluted keel.
  c.bead(blueSteel,0,-16,216,48,52,10,24);
  c.bead(gold,0,-16,224,44,48,6,24);
  c.bead(kingfisher,0,-16,228,38,42,5,24);
  for (const s of [-1,1]) {
    c.wire(light, 2.4, [[0,-33,234],[s*12,-27,234],[s*25,-25,233],[s*25,-1,233],[s*12,-3,234],[0,-9,234]],2.4,7,3);
    c.wire(paleGold,1.8,[[0,-39,233],[s*13,-33,233],[s*30,-30,232]]);
  }
  c.wire(light,2,[[0,-32,235],[0,-9,235]]);
  c.cast();

  return [-1,1].map(s => {
    const wing = group(body, s*134, 50, 45);
    const w = new Casting(wing, mat);
    // Scribe the coverts directly on the curved wood so the brass wire and
    // the narrow line of light meet all along the sweep of the wing.
    const wingShape: Station[] = [[-408,-90,0,0,-37*s],[-331,-62,26,40,-17*s],
      [-220,-35,49,79,3*s],[-97,-9,65,107,6*s],[3,5,65,112,-1*s],
      [77,8,49,80,-17*s],[116,0,23,41,-43*s],[130,-4,0,0,-54*s]];
    w.lathe(walnut,'z',wingShape,42,4);
    const cut = (m: Stock, lower: Edge, upper: Edge, rise: number, sides: number) => {
      const a = (t: number) => s*(PI/2 + (s===1 ? lower : upper)(t));
      const b = (t: number) => s*(PI/2 + (s===1 ? upper : lower)(t));
      w.lathe(m,'z',wingShape,sides,4,undefined,[a,b,rise]);
    };
    const low = (t: number) => -.12-.63*sin(PI*t);
    const mid = (t: number) => .62-.5*sin(PI*t)+.145*cos(6*t);
    const high = (t: number) => 1.51-.92*sin(PI*t)-.09*cos(6*t);
    cut(gold,t=>low(t)-.056,()=>2.45,2.7,32);
    cut(porcelain,low,()=>2.41,4,38);
    cut(kingfisher,mid,high,5.6,14);
    cut(paleGold,t=>mid(t)-.03,t=>mid(t)+.012,6.6,4);
    cut(opal,t=>high(t)-.087,t=>high(t)-.062,6.8,3);
    cut(gold,t=>low(t)+.17,t=>low(t)+.19,5.4,3);
    cut(paleGold,t=>low(t)-.314,t=>low(t)-.284,1.5,3);
    w.pin(s*58,4,1,32,21);
    w.cast();
    return wing;
  });
}

// Positive local Y goes from one trunnion to the next.
function link(g: Group, a: Vector3, b: Vector3, nominal: number) {
  const x = b.x-a.x, y = b.y-a.y, z = b.z-a.z;
  g.position.copy(a);
  g.rotation.set(Math.atan2(z, y),0,-Math.atan2(x,hypot(y,z)), 'XYZ');
  g.scale.y = hypot(x,y,z)/nominal;
}

function stilt(rig: Group, s: number, mat: MeshStandardMaterial) {
  const thigh = group(rig), shin = group(rig), foot = group(rig);
  const a = new Casting(thigh, mat);
  a.lathe(walnut,'y',[[0,0,21,24],[40,5,32,38],[124,16,35,47],
    [207,24,41,51],[274,17,49,55],[321,9,36,39],[332,0,17,18]],28);
  a.lathe(kingfisher,'y',[[228,22,37,45],[236,22,46,54],[274,17,51,59],[322,5,42,49],[346,0,3,3]],28);
  a.lathe(gold,'y',[[225,22,40,47],[229,22,47,54],[236,22,47,55],[238,22,42,53]],28,1);
  a.wire(gold,4,[[s*20,18,14],[s*31,74,18],[s*34,142,28],[s*42,232,31]]);
  a.wire(trace,1.9,[[s*30,65,25],[s*28,110,43],[s*30,158,51],[s*38,221,49]]);
  a.wire(copper,7,[[0,6,-8],[0,61,-38],[0,194,-40],[0,283,-27]]);
  a.pin(0,328,0,46,48);
  a.cast();
  const b = new Casting(shin,mat);
  b.lathe(walnut,'y',[[1,0,14,14],[42,-4,21,26],[115,-9,18,22],
    [267,-11,20,26],[373,-7,27,34],[420,0,25,32],[445,0,15,19]],24);
  b.lathe(gold,'y',[[12,0,15,16],[24,-2,24,26],[54,-6,22,26],[59,-6,19,24]],24,1);
  b.lathe(blueSteel,'y',[[372,-6,25,31],[380,-6,29,36],[411,-1,33,39],[436,0,28,36]],24);
  b.lathe(paleGold,'y',[[369,-7,26,32],[374,-7,30,36],[380,-6,29,36],[381,-5,27,34]],24,1);
  b.wire(gold,5,[[0,15,5],[0,72,27],[0,237,23],[0,365,39],[0,438,14]]);
  b.wire(paleGold,3,[[s*19,31,-5],[s*18,110,-9],[s*20,265,-11],[s*28,381,-6]]);
  b.wire(light,1.8,[[0,75,32],[0,235,28],[0,354,42]]);
  if (s === 1) {
    // The supporting leg has an enamel load sleeve. The trailing leg keeps
    // the lighter exposed spar for folding up beneath the tail.
    b.lathe(porcelain,'y', [[261,-10,17,22],[294,-10,25,31],[356,-7,29,36],[376,-7,27,35]],42,3,
      a=>1-.037*(.5+.5*cos(12*a)));
    b.lathe(gold,'y',[[285,-10,22,28],[289,-10,25,31],[295,-10,25,32],[296,-10,24,30]],24,1);
    for (const side of [-1,1]) {
      b.wire(paleGold,3.4,[[side*21,227,-10],[side*25,294,-10],[side*29,368,-6]],2.2);
      b.wire(trace,2.3,[[side*17,66,-18],[side*16,133,-20],[side*18,241,-20]]);
    }
  } else {
    b.wire(copper,4.8,[[0,36,-29],[0,142,-43],[0,319,-48],[0,394,-35]]);
  }
  b.pin(0,440,0,39,34);
  b.cast();

  const f = new Casting(foot,mat);
  f.pin(0,0,0,26,24);
  f.lathe(kingfisher,'z',[[-100,-33,0,0],[-83,-29,20,11],[-35,-17,31,18],[0,-12,36,21],[47,-24,28,14],[62,-28,0,0]],22);
  f.bead(ink,0,-39,-80,18,6,26);
  for (const spread of [-1,0,1]) {
    const l = spread ? 136 : 190;
    const dx = spread*73;
    f.lathe(walnut,'z',[[6,-18,15,13,spread*9],[39,-21,17,14,dx*.34],
      [l*.63,-26,16,12,dx*.76],[l*.9,-32,13,9,dx*.98],[l,-36,2,3,dx]],16);
    f.lathe(gold,'z',[[l*.79,-30,14,10,dx*.91],[l*.84,-30,15,11,dx*.935],
      [l*.96,-33,14,9,dx],[l+16,-36,0,0,dx*1.04]],14);
    f.bead(ink,dx*.98,-40,l*.93,14,5,24);
    f.wire(paleGold,2,[[spread*11,-8,18],[dx*.44,-8,50],[dx*.83,-16,l*.7],[dx*.97,-21,l*.9]],1.5);
  }
  f.cast();
  const hip = V(), ankle = V(), hock = V();
  return (base: Group, step: number, fold: number, sway: number, moveX: number, moveZ: number) => {
    const stride = -sin(step)*s, lift = max(0, -cos(step)*s) ** 2;
    const speed = hypot(moveX,moveZ);
    const perch = s === -1 ? fold * (1-speed) : 0;
    hip.set(s*88,-121,-8).applyQuaternion(base.quaternion).add(base.position);
    ankle.set(-100+s*128 + stride*moveX*121,
      45+perch*174+lift*speed*103, -92+122*s+stride*moveZ*127 + perch*81);
    foot.position.copy(ankle);
    foot.rotation.set(.72*perch + .25*lift*speed, s*.19 + moveX*.41 + perch*.22, -.12*perch);
    const d = hip.distanceTo(ankle);
    const along = (d*d + 457*457 - 344*344)/(2*d);
    const bend = sqrt(max(35*35,457*457-along*along));
    hock.lerpVectors(ankle,hip,along/d);
    const dy = hip.y-ankle.y, dz = hip.z-ankle.z;
    hock.z -= bend*dy/hypot(dy,dz);
    hock.y += bend*dz/hypot(dy,dz);
    hock.x += s*(16+6*perch) - sway*8;
    link(shin,ankle,hock,440);
    link(thigh,hock,hip,328);
  };
}

function crane(rig: Group, mat: MeshStandardMaterial) {
  const base = group(rig), arch = group(rig);
  const a = new Casting(base,mat);
  a.lathe(blueSteel,'y', [[-40,0,46,41],[8,6,64,52],[53,11,49,39],[108,10,31,28],
    [187,2,25,26],[267,0,29,29],[292,0,17,19]],28);
  a.lathe(gold,'y',[[24,8,51,43],[30,9,61,51],[40,10,58,47],[42,10,51,40]],32,1);
  a.lathe(porcelain,'y', [[41,12,53,46],[57,13,54,49],[108,21,42,36],[173,26,34,29],
    [224,25,29,25],[257,19,26,24],[281,8,16,14]],48,3,(u,t)=>1-.06*sin(t*PI)*(.5+.5*cos(u*12)));
  for (const s of [-1,1]) {
    a.wire(gold,6,[[s*44,41,17],[s*39,126,33],[s*33,201,34],[s*31,284,5]],4);
    a.wire(copper,6,[[s*23,48,-13],[s*25,103,-23],[s*24,205,-28],[s*22,276,-7]]);
  }
  a.wire(light,3,[[0,66,62],[0,133,56],[0,200,53],[0,249,46]],1.5);
  a.pin(0,290,0,49,46);
  a.cast();
  const b = new Casting(arch,mat);
  b.lathe(walnut,'y',[[0,0,18,16],[38,-15,29,27],[116,-42,30,22],[222,-54,29,24],[308,-42,36,32],
    [374,-18,40,34],[415,-2,23,28]],24);
  b.lathe(porcelain,'y',[[16,-12,14,13],[58,-42,28,22],[150,-68,34,26],[224,-78,36,30],
    [301,-65,41,35],[377,-34,46,42],[417,0,37,35]],32);
  for (const s of [-1,1]) {
    b.wire(gold,5,[[s*28,18,-8],[s*31,105,-45],[s*34,205,-65],[s*39,304,-55],[s*42,387,-14]],6);
    b.wire(blueSteel,7,[[s*23,12,14],[s*24,77,7],[s*22,213,-1],[s*28,340,6],[s*34,402,8]]);
    b.wire(paleGold,3.6,[[s*24,19,22],[s*24,98,14],[s*22,212,7],[s*28,336,13],[s*33,405,14]]);
  }
  b.wire(trace,2.8,[[0,67,-68],[0,139,-92],[0,228,-108],[0,308,-97],[0,376,-76]]);
  b.pin(0,408,-2,44,49);
  b.cast();
  const start = V(), hinge = V(), end = V();
  return (body: Group, head: Group, lean: number, curl: number) => {
    start.set(0,113,69).applyQuaternion(body.quaternion).add(body.position);
    end.set(0,-55,-61).applyQuaternion(head.quaternion).add(head.position);
    hinge.lerpVectors(start,end,.45);
    hinge.z -= 221 - lean*56 - curl*45;
    hinge.y += 16 - curl*45;
    link(base,start,hinge,290);
    link(arch,hinge,end,408);
  };
}

function lantern(head: Group, mat: MeshStandardMaterial) {
  const c = new Casting(head,mat);
  // The lower cheek curls into the ferrule of the reading light.
  const shell: Station[] = [[-192,57,0,0],[-152,37,59,55],[-86,13,99,100],
    [-18,5,116,112],[49,-1,111,98],[103,-9,81,72],[138,-17,51,43],[153,-21,0,0]];
  c.lathe(porcelain,'z',shell,56,5);
  const stripe = (m: Stock, edge: Edge, width: number, rise: number, segments: number) => {
    if (width === 0) {
      c.lathe(m,'z',shell,segments,5,undefined,[t=>PI-edge(t),t=>PI+edge(t),rise]);
    } else {
      for (const s of [-1,1]) {
        c.lathe(m,'z',shell,segments,5,undefined,[t=>PI+s*edge(t)-width,t=>PI+s*edge(t)+width,rise]);
      }
    }
  };
  const browLine = (t: number) => 1.53 + .13*cos(t*4.9) - .15*sin(t*7.6);
  const crown = (t: number) => .83 - .32*cos(5.6*t);
  stripe(kingfisher,browLine,0,2,55);
  stripe(gold,browLine,.018,3.3,4);
  stripe(porcelain,crown,0,3.6,32);
  stripe(paleGold,crown,.014,4.6,4);
  stripe(blueSteel,t=>browLine(t)-.147,.082,3.2,6);
  stripe(trace,t=>browLine(t)-.116,.013,4.1,3);
  stripe(gold,()=>.009,.009,4.8,3);
  const eyes = [-1,1].map(s => {
    c.wire(paleGold,2.5,[[s*57,-59,-107],[s*87,-72,-44],[s*79,-77,28],[s*53,-65,87],[s*30,-48,133]]);
    const eye = group(head,s*92,9,59);
    eye.rotation.y = s*1.045;
    const e = new Casting(eye,mat);
    e.lathe(blueSteel,'z',[[-39,0,37,37],[-21,0,61,59],[-5,0,59,57],[5,0,51,51],[7,0,31,31]],40);
    e.lathe(gold,'z',[[2,0,47,47],[6,0,54,54],[11,0,53,53],[15,0,48,48],[15,0,41,41]],48,2);
    e.lathe(ink,'z',[[11,0,47,47],[15,0,46,46],[18,0,42,42],[17,0,39,39]],48,2);
    e.lathe(paleGold,'z',[[16,0,44,44],[18,0,43,43],[18,0,41,41]],48,1);
    e.lathe(cornea,'z',[[15,0,42,42],[18,0,41,41],[23,0,34,34],[27,0,24,24],[30,0,.1,.1]],48,3);
    for (let i=0; i<6; ++i) {
      const a = i*PI/3+.22;
      e.bead(copper,49*cos(a),49*sin(a),14,2.3,2.3,2,8);
    }
    e.cast();
    const brow = group(eye);
    const h = new Casting(brow,mat);
    h.wire(porcelain,7, [[-52,23,-11],[-38,43,3],[-14,54,6],[17,54,6],[39,44,3],[52,23,-11]],7,10);
    h.wire(paleGold,2.2, [[-52,23,-5],[-37,42,10],[-13,52,13],[17,52,13],[38,43,10],[52,23,-5]]);
    h.cast();
    return brow;
  });
  // The beak is an old brass library lamp. A long opal window in the
  // articulating lower leaf lights the book held beneath it.
  c.lathe(gold,'z',[[102,-14,41,20],[132,-12,59,30],[157,-13,53,27],
    [215,-16,42,21],[284,-22,26,14],[336,-29,11,8],[358,-35,0,0]],32);
  c.lathe(kingfisher,'z',[[119,2,25,14],[143,6,40,13],[169,6,33,9],
    [232,-3,17,6],[330,-24,0,0]],24);
  for (const s of [-1,1]) {
    c.wire(paleGold,2,[[s*42,3,134],[s*42,-1,165],[s*35,-7,208],[s*23,-16,264],[s*6,-26,325]],.7);
    c.wire(ink,3,[[s*49,-19,128],[s*52,-22,147],[s*42,-24,201],[s*29,-29,254],[s*14,-32,315],[s*3,-35,348]],1.5);
    c.bead(blueSteel,s*48,-4,158,4,4,12);
  }
  c.cast();
  const jaw = group(head,0,-29,120);
  const j = new Casting(jaw, mat);
  j.lathe(copper,'z',[[-28,-1,25,10],[7,-5,53,23],[49,-7,52,19],[107,-9,39,14],
    [162,-10,27,10],[208,-8,12,6],[233,-6,0,0]],28);
  j.lathe(light,'z',[[3,-20,0,0],[31,-24,50,13],[76,-25,46,13],
    [144,-20,31,11],[188,-16,16,6],[212,-12,0,0]],28);
  for (const s of [-1,1]) {
    j.wire(gold,3.5,[[s*39,-19,0],[s*50,-17,35],[s*41,-16,94],[s*25,-17,157],[s*6,-10,214]],1.5);
  }
  j.cast();
  const lamp = group(jaw,0,-39,106);
  const plumes = [-1,1].map(s => {
    const p = group(head, s*36, 66, -94);
    const nib = new Casting(p,mat);
    nib.lathe(kingfisher,'z',[[-269,12,0,0,s*43],[-224,23,8,11,s*36],[-155,28,15,14,s*21],
      [-96,26,23,17,s*12],[-34,13,18,13,s*4],[22,-5,3,6]],22);
    nib.wire(gold,3.4,[[s*8,1,1],[s*28,23,-74],[s*36,29,-144],[s*44,24,-216],[s*43,12,-268]],.5);
    nib.wire(trace,2,[[s*15,35,-74],[s*20,43,-127],[s*30,38,-194],[s*39,28,-230]],.4);
    nib.cast();
    p.scale.z = s===1 ? .68 : .94;
    return p;
  });
  return { lamp, plumes, eyes, jaw };
}

function grid(layers: number[], width: number, height: number) {
  const p: number[] = [], indices: number[] = [];
  for (const layer of layers) {
    for (let y = 0; y <= height; y++) {
      for (let x = 0; x <= width; x++) {
        const i = p.length/3;
        p.push(x/width,y/height,layer);
        if (x < width && y < height) indices.push(i,i+1,i+width+1,i+1,i+width+2,i+width+1);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute(p,3));
  g.setIndex(indices);
  return g;
}

// Coordinates are measured along a sheet from the gutter. The right leaf
// bends before its outer edge lifts, then drapes over the left page.
const sheets = /* glsl */ `
  varying vec3 page;
  varying float rake;
  uniform float clock, turn, openBook, flutter;
  void main() {
    page = position;
    float u = page.x, v = page.y, k = abs(page.z);
    float s = sign(page.z);
    float t = 3.141593 * u;
    float phase = clock * 2.1 + v*3.5;
    float angle = (1.-openBook)*1.32+.185+.035*k;
    float curl = 23.*sin(t) + 17.*sin(2.15*t+.22)*u;
    float h = (k-3.)*9.;
    float reach = 178. + (3.-k)*3.;
    float edge = 117.+(3.-k)*2.8;
    if (k>3.5) {
      float f = smoothstep(.06, .94, turn);
      float arch = sin(f*3.141593);
      angle = mix(angle, 3.141593-angle, f) + arch*(.8*(.47-u) + .34*(v-.5));
      reach *= 1. - .19*arch*arch;
      h = 3.;
      curl += 39.*sin(t)*arch;
    }
    vec3 p = vec3(s*u*reach*cos(angle), h + u*reach*sin(angle) + curl*(.53+.15*k), (v*2.-1.)*edge);
    p.y += u*u * ((v-.5)*14. + flutter*sin(phase + u*3.+s)*12.);
    p.z += 8.*u*u*cos(t+phase*.55);
    if (k>4.5) {
      // A woven, swallow-tailed bookmark pinned to the gutter.
      float l = v * (121. - 19.*(1.-abs(u*2.-1.)));
      p = vec3(-5.+(u-.5)*19.+l*.15+sin(l*.05+clock*2.)*v*5., 4.-l*.93, 111.+36.*sin(v*1.9)+v*6.);
    }
    rake = p.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
  }
`;
const typeset = /* glsl */ `
  varying vec3 page;
  varying float rake;
  uniform float clock, opacity, accent, turn;
  uniform vec3 leaf, hue;
  void main() {
    vec2 q = page.xy;
    float k = abs(page.z);
    float edge = min(min(q.x,1.-q.x),min(q.y,1.-q.y));
    float aa = min(.04,.4*fwidth(edge));
    float contour = 1.-smoothstep(.006,.015+aa,edge);
    float glint = pow(max(0.,cos(q.x*3.3 + q.y*1.8 - clock*2.6 + k*.23)),10.);
    vec3 rgb = leaf, hot = vec3(1.,.95,.80);
    float a;
    if (k<1.5) {
      float rule = 1.-smoothstep(.003,.009+aa, abs(edge-.045));
      rgb = mix(leaf*.095, hue*1.55, contour+rule*.55);
      a = .39+.61*contour+.24*rule;
    } else if (k<2.5) {
      a = .075+.81*contour;
    } else if (k<4.5) {
      // Staggered paragraphs with an illuminated initial and running rules.
      float line = floor(q.y*15.);
      float len = .49+.33*fract(sin(line*34.2+page.z*5.)*433.37);
      float d = abs(fract(q.y*15.)-.5);
      float lineAA = min(.42, fwidth(q.y)*7.);
      float across = page.z<0. ? 1.-q.x : q.x;
      float text = (1.-smoothstep(.047,.135+lineAA,d))*step(.15,across)*step(across,len);
      text *= step(2.,line)*step(line,12.)*(1.-step(6.5,line)*step(line,7.5));
      float rule = (1.-smoothstep(.002,.007+aa,abs(edge-.076)));
      float chapter = 1.-smoothstep(.047,.063+aa,length((q-vec2(.5,.5))*vec2(1.,2.6)));
      if (page.z>0. && line>1. && line<5.) text *= step(.36,across);
      float gilding = 0.;
      if (page.z>0.) {
        vec2 offset = vec2(across-.23,q.y-.23);
        float cut = abs(offset.x)+abs(offset.y*.71);
        gilding = 1.-smoothstep(.067,.081+aa,cut);
        gilding *= smoothstep(.018,.035,cut);
      }
      float gild = exp(-q.x*14.) + smoothstep(.87,1.,q.x)*.34;
      float scan = pow(max(0.,cos(q.y*4.7 - clock*2. + q.x*.4)),18.);
      float flare = contour + glint*.15 + .24*scan + .18*gild;
      rgb = mix(leaf*.25, leaf, .37 + .33*glint + .001*rake);
      rgb = mix(rgb, hot, min(1.,text*.81 + rule*.51 + flare + .34*gild));
      rgb = mix(rgb,hue*1.46,gilding+chapter*.76);
      a = .51+.53*contour+.35*text+.33*flare+.26*rule+.47*gilding+.22*chapter;
      if (k>3.5) a *= .22 + .78*sin(3.141593*turn);
    } else {
      float band = 1.-smoothstep(.024,.065,abs(min(q.x,1.-q.x)-.17));
      rgb = mix(vec3(.72,.048,.014),hue*.79,accent);
      rgb = mix(rgb,hot,band+contour*.8);
      a = .98;
    }
    gl_FragColor = vec4(rgb,min(1.,a)*opacity);
    #include <colorspace_fragment>
  }
`;

type Lights = ReturnType<typeof lacquer>['uniforms'];

function library(rig: Group, u: Lights) {
  const main = grid([-1,1,-2,2,-3,3,4,5],24,9);
  const small = grid([-1,1,-2,2,-3,3,4],17,7);
  return [0,1,2,3].map(i => {
    const mount = group(rig);
    const uniforms = {
      leaf: u.leaf, hue: u.hue, clock:{value:0}, turn:{value:0}, opacity:{value:1},
      openBook:{value:1}, flutter:{value:1}, accent:{value:0},
    };
    const m = new ShaderMaterial({
      uniforms, vertexShader:sheets, fragmentShader:typeset,
      side:DoubleSide, transparent:true, depthWrite:false, forceSinglePass:true,
    });
    const mesh = new Mesh(i ? small : main,m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 9-i;
    mount.add(mesh);
    const haze = glow(0x83f8ff, i ? 467 : 482, .42);
    haze.position.y = 27;
    haze.renderOrder = 11;
    mount.add(haze);
    return { mount, uniforms, haze };
  });
}

function lightPath(rig: Group, u: Lights) {
  // Cross-sections perpendicular to the lamp-to-book axis, with distinct
  // filaments brightening in sequence across the opening in the bill.
  const uniforms = { hue:u.hue, leaf:u.leaf, clock:{value:0}, power:{value:1}, span:{value:1} };
  const material = new ShaderMaterial({
    uniforms, transparent:true, depthWrite:false, side:DoubleSide, forceSinglePass:true, blending:AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 st;
      uniform float span;
      void main(){
        st = position.xy;
        float a = position.x*6.2831853, h = st.y;
        float x = cos(a)*mix(26.,span*169.,h);
        float z = sin(a)*mix(53.,span*107.,h);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(x,-h,z,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 hue, leaf;
      uniform float clock, power;
      varying vec2 st;
      void main() {
        float a = 6.2831853*st.x;
        float ray = pow(abs(cos(a*4.+sin(a*3.+clock*.7))),22.);
        ray += pow(abs(cos(13.*a+clock*.31)),74.)*.59;
        float alpha = (.061+.098*ray) * pow(1.-st.y, .87)+.28*exp(-st.y*14.);
        gl_FragColor = vec4(mix(hue,leaf,st.y),alpha*power);
        #include <colorspace_fragment>
      }
    `,
  });
  const beam = new Mesh(grid([0],64,6),material);
  beam.frustumCulled = false;
  beam.renderOrder = 4;
  rig.add(beam);
  const down = V(0,-1,0), to = V();
  return (lamp: Vector3, book: Vector3, strength: number, width: number, time: number) => {
    beam.position.copy(lamp);
    to.subVectors(book,lamp);
    beam.scale.y = to.length();
    beam.quaternion.setFromUnitVectors(down,to.normalize());
    uniforms.power.value = strength;
    uniforms.span.value = width;
    uniforms.clock.value = time;
  };
}

// A few illuminated flecks follow the path of the leaves. Each span uses
// the live positions of its two endpoints, including during the arrival.
function glints(rig: Group, u: Lights, tip: Vector3, books: ReturnType<typeof library>) {
  const uniforms = {
    anchors: {value: [tip, ...books.map(book=>book.mount.position)]},
    clock: { value:0 }, power: { value:0 }, hue:u.hue, leaf:u.leaf,
  };
  const material = new ShaderMaterial({
    uniforms, transparent:true, depthWrite:false, blending:AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 uvSpot;
      varying float flash, level;
      uniform float clock;
      uniform vec3 anchors[5];
      void main() {
        float seed = position.z;
        float a = seed*2.39996;
        int i = int(mod(seed,4.));
        level = float(i);
        float t = fract(.618*seed + clock*(.156+.038*sin(28.*a)));
        float pulse = sin(3.14159*t);
        flash = (.46+.54*sin(a*17.+clock*1.82)) * pulse;
        vec3 delta = anchors[i+1]-anchors[i];
        vec3 p = mix(anchors[i],anchors[i+1],t);
        float span = i==0 ? (24.+t*52.) : 81.;
        span *= .78+.21*cos(17.*a);
        p.xz += span * vec2(sin(a+.72*t),cos(a+.72*t));
        p.x += i==0 ? 0. : sin(t*3.14159)*32.;
        uvSpot = position.xy*2.-1.;
        vec4 eye = modelViewMatrix * vec4(p,1.);
        eye.xy += uvSpot * vec2(.012,.016) * (.54+.62*flash) * smoothstep(0.,160.,length(delta));
        gl_Position = projectionMatrix*eye;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 uvSpot;
      varying float flash, level;
      uniform float power;
      uniform vec3 hue, leaf;
      void main() {
        vec2 q = abs(uvSpot);
        float r = length(q);
        float luster = exp(-r*5.)*.57 + exp(-r*r*15.)*.86;
        luster += flash*flash*pow(max(0.,1.-min(q.x,q.y)*9.),2.)*max(0.,1.-r);
        gl_FragColor = vec4(mix(hue,leaf,step(.5,level)*.64),flash*luster*power);
        #include <colorspace_fragment>
      }
    `,
  });
  const glitter = new Mesh(grid(Array.from({length:84},(_,i)=>i),1,1),material);
  glitter.frustumCulled = false;
  glitter.renderOrder = 12;
  rig.add(glitter);
  return uniforms;
}

export function create(): Candidate {
  const root = new Group(), rig = group(root);
  rig.scale.setScalar(.001);
  const { material, uniforms:u } = lacquer();
  const body = group(rig), head = group(rig);
  const wings = breast(body,material);
  const back = stilt(rig,-1,material), front = stilt(rig,1,material);
  const neck = crane(rig,material);
  const { lamp, plumes, jaw, eyes } = lantern(head,material);
  const books = library(rig,u);
  const beam = lightPath(rig,u);
  const lightGlow = glow(TONE.light, 314, .5);
  lightGlow.renderOrder = 12;
  lamp.add(lightGlow);
  const goldLight = new Color(TONE.light), seaGlass = new Color(0x66edff);
  const amber = new Color(0xff952d), mint = new Color(TONE.mint);
  const lampTip = V(), focus = V();
  const flecks = glints(rig,u,lampTip,books);
  const stepX = [51,242,182,42], stepY = [1150,903,710,542], stepZ = [268,262,349,401];
  const scale = [.977,.75,.635,.56];

  // Transform the two pools of light in the final scene, after the gallery
  // has placed the root and chosen its viewing angle.
  const illuminate = () => {
    u.lamp.value.setFromMatrixPosition(lamp.matrixWorld);
    u.book.value.setFromMatrixPosition(books[0].mount.matrixWorld);
  };
  rig.traverse(part => {
    if (part instanceof Mesh && part.material === material) part.onBeforeRender = illuminate;
  });

  function update(f: Frame) {
    const w = f.weight, listen = w.listening, think = w.thinking, say = w.speaking;
    const wait = w['needs-you'], yes = w.approved, sleep = w.unbound;
    const t = f.reduced ? 3.4 : f.time, beat = f.reduced ? 0 : f.beat;
    const voice = f.reduced ? say*.48 : f.voice;
    const arrival = smooth((f.presence-.12)/.88), bow = 1-arrival;
    const emerge = smooth(f.presence/.52);
    rig.visible = f.presence > .001;
    rig.scale.setScalar(.001*max(.0001,emerge));
    const glide = min(1, hypot(f.travel.x,f.travel.z)*1.53);
    const travel = f.reduced ? 0 : glide;
    const vx = f.travel.x*travel/max(.001,hypot(f.travel.x,f.travel.z));
    const vz = f.travel.z*travel/max(.001,hypot(f.travel.x,f.travel.z));
    const step = t*5.65, breath = sin(t*1.53), pendulum = sin(t*.89-.5);
    const nod = yes*(beat + (1-beat)*pow(.5+.5*sin(2.97*t-.29),4));
    const read = think*(.5+.5*sin(t*2.21));
    const flight = t*.87+.68;
    const find = smooth((.5+.5*cos(flight)-.68)/.32)*w.idle;
    const settle = smooth((.5+.5*cos(flight-.84)-.92)/.08)*w.idle;
    const curl = sleep + (1-sleep)*bow;
    // Ease onto the near foot before the trailing toes leave the floor.
    const poised = smooth((.5+.5*cos(t*.87-2.68)-.28)/.72);
    const perch = clamp(.9*poised*w.idle + .18*find + .92*wait + .13*listen + .39*think
      + .16*say + .19*yes - sleep - bow);
    const shift = pendulum*(1-travel)+travel*sin(step);
    const yaw = f.look.yaw, pitch = f.look.pitch;
    body.position.set(-107 + 18*shift + (60*perch+9*poised*w.idle)*(1-travel) - 9*vx, 937 + 8*breath - 14*perch - 32*nod
      - 42*curl - 17*think + 13*listen + 9*travel*cos(step*2) + 10*f.travel.y, -115 + 9*breath + 13*listen);
    body.rotation.set(.035 + .026*breath + .15*curl + .056*nod + .057*think + .06*vz,
      -.018 + .091*yaw + .057*travel*sin(step), -.045*shift-.112*perch*(1-travel)-.076*vx, 'YXZ');
    back(body,step,perch,shift,vx,vz);
    front(body,step,perch,shift,vx,vz);
    for (let i=0; i<2; ++i) {
      const side = 2*i-1;
      wings[i].rotation.set(.018*breath + .18*yes + .125*nod + .098*travel,
        -side*(.025+.068*perch+.138*yes+.056*beat+.071*travel+.061*say),side*.032*shift);
    }

    const cock = .093*sin(t*1.02) + .16*poised*w.idle + .15*find + .38*listen + .18*wait - .22*think;
    head.position.set(-58+shift*17+25*perch*(1-travel)+29*yaw + 28*think-38*curl,
      1546 + 12*breath + 16*say + 20*listen - 66*think - 37*read - 28*find
      - 172*curl - 71*nod - 13*settle - 13*voice + 11*beat*(1-yes) - 12*travel*cos(step*2),
      105 + 16*pendulum + 57*listen + 21*say + 44*think + 33*wait - 92*curl + 17*find);
    head.rotation.set(.21 + .052*breath + .10*find + .292*think + .15*read - .2*listen
      - .134*say - .115*wait + .215*nod + .31*curl + .037*voice + pitch*.35,
      .18 + .082*pendulum - .31*listen -.21*say + .23*read - .09*wait - 1.07*curl
        + yaw*.73 + .11*vx, cock + .05*beat + .14*curl, 'YXZ');
    neck(body,head,listen+say*.38,curl);
    jaw.rotation.x = .022 + .157*voice + .052*say + .036*listen + .04*beat;
    const beatTime = (t+.21)%7.33;
    const close = max(sleep,blink(beatTime-1.72),blink(beatTime-5.16),.82*blink(beatTime-5.49),nod*.74);
    u.lid.value = max(0,(.895 + .112*listen - .092*think - .1*nod)*(1-close));
    u.gaze.value.set(.16*yaw + .063*sin(t*1.7) + .15*read, -.039 - .16*think + .083*listen - .23*pitch-.042*find);
    for (let i=0; i<2; ++i) {
      const side = 2*i-1;
      plumes[i].rotation.x = .024 + .051*sin(1.63*t+i) - .166*settle + .22*listen + .126*wait + .122*yes
        + .061*beat + .057*voice - .27*think - .54*curl;
      plumes[i].rotation.y = -side*(.075 + .19*listen+.22*yes+.08*say);
      eyes[i].position.y = 2 + 5*listen + 3*wait + 3*beat - 5*think - 6*close;
      eyes[i].rotation.z = side*(.045 + .17*listen -.137*think+.086*wait);
    }

    u.hue.value.copy(goldLight).lerp(amber,wait).lerp(mint,yes);
    u.leaf.value.copy(seaGlass).lerp(amber,wait).lerp(mint,yes);
    u.power.value = (1-.82*curl)*(.96 + .085*breath + .34*voice + .25*beat + .21*wait*sin(2.45*t));
    u.dusk.value = f.night;
    lightGlow.material.color.copy(u.hue.value);
    lightGlow.material.opacity = u.power.value*.86;
    lampTip.copy(lamp.position).applyQuaternion(jaw.quaternion).add(jaw.position)
      .applyQuaternion(head.quaternion).add(head.position);
    const turnClock = t*.293;
    const gather = min(1, sleep+bow + travel*.49);
    for (let i=0; i<4; ++i) {
      const { mount, uniforms, haze } = books[i];
      const appear = smooth((f.presence-.32-i*.103)/.36)*(1-smooth((sleep-.1*(3-i))/.7));
      const fan = sin(t*1.86-i*.9), top = i===0 ? 1 : 0;
      const scaleBook = scale[i]*(1 + top*(.054*wait-.094*think) + .036*say*fan);
      const rise = yes*(.5+.5*sin(t*2.9-i*.86));
      const land = top*find;
      mount.position.set(stepX[i] + 14*fan + 24*land + 18*listen - i*8*wait,
        stepY[i] + 11*fan + 29*rise - top*(71*think+47*nod+24*wait) + 18*say*fan
          + 34*land - top*14*settle - (1-top)*think*47 + (1-top)*wait*(i*44-80),
        stepZ[i] + 7*breath + top*(35*wait+16*listen) - i*7*think);
      mount.position.lerp(lampTip,1-appear);
      mount.rotation.set(.38+.049*fan + .18*wait*top - .125*think,
        -.5 + .12*sin(t*.95+i*.89) + i*.054 + .52*think*fan - .25*land,
        .055*fan+.08*say*fan + .18*yes*(rise-.5) + .22*listen*top + .17*land - top*.1*settle + (1-appear)*.8, 'YXZ');
      mount.scale.setScalar(max(.001,scaleBook*appear));
      mount.visible = appear>.001;
      const phase = (turnClock+.22-i*.189+1)%1;
      const turn = smooth((phase-.22)/.58);
      uniforms.turn.value = turn*(1-listen-wait) + .41*listen + .035*wait;
      uniforms.clock.value = t+i*1.63;
      uniforms.flutter.value = .65+voice+think*.54;
      uniforms.opacity.value = appear*(1-.3*wait*(1-top));
      uniforms.accent.value = wait+yes;
      uniforms.openBook.value = clamp(1 - .82*gather - .19*listen - .14*think + .18*rise);
      haze.material.color.copy(u.leaf.value);
      haze.material.opacity = appear*(.49+.09*fan+.12*voice+.13*yes);
    }
    flecks.clock.value = t;
    flecks.power.value = (1.21 + .26*beat + .24*voice)*books[0].uniforms.opacity.value;
    focus.copy(books[0].mount.position);
    focus.y += 26;
    beam(lampTip,focus,u.power.value * books[0].uniforms.opacity.value,books[0].mount.scale.x,t);
  }

  return {root, update};
}
