import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group,
  Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, Vector3,
  type Material,
} from 'three';
import { TONE, type Candidate } from '../kit';

const { sin, cos, PI, sqrt, min, max, abs } = Math;
const tau = PI * 2;
const clamp = (t: number) => max(0, min(1, t));
const smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
type P = [number, number, number];
type Ring = [number, number, number?, number?, number?];
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const up = v(0, 1), front = v(0, 0, 1);
const ivory = 0xeadcc7, gold = 0xce954c, bronze = 0x73401f, enamel = 0x142730;
const sun = TONE.light, hot = TONE.lightHot, ice = 0x41e8ff, pool = 0x0892b0;

function joint(base: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  base.add(g);
  g.position.set(x, y, z);
  return g;
}

function sample(n: number, f: (t: number) => P) {
  return Array.from({ length: n + 1 }, (_, i) => f(i / n));
}

// A single indexed surface per finish, including all the brass ruling and inlaid scales.
class Skin {
  xyz: number[] = [];
  rgb: number[] = [];
  idx: number[] = [];
  color = new Color();

  grid(tint: number, n: number, m: number, at: (i: number, j: number) => P, closed = true) {
    const cols = closed ? n : n + 1;
    const start = this.xyz.length / 3;
    const c = this.color.setHex(tint);
    for (let j = 0; j <= m; j++) {
      for (let i = 0; i < cols; i++) {
        const [x, y, z] = at(i, j);
        this.xyz.push(x, y, z);
        this.rgb.push(c.r, c.g, c.b);
        if (j === m) continue;
        const a = start + j * cols + i, b = start + j * cols + (i + 1) % cols;
        this.idx.push(a, b, b + cols, a, b + cols, a + cols);
      }
    }
  }

  // Stations along Y. The side offsets let the stiles split and reunite at their toes.
  loft(tint: number, rows: Ring[], n = 20, flute = 0, power = 1) {
    const shape = (k: number) => power === 1 ? k : Math.sign(k) * abs(k) ** power;
    this.grid(tint, n, rows.length - 1, (i, j) => {
      const [y, w, d = w, x = 0, z = 0] = rows[j];
      const a = i * tau / n, r = 1 + flute * cos(a * 8);
      return [x + w * r * shape(sin(a)), y, z + d * r * shape(cos(a))];
    });
  }

  wire(tint: number, radius: number, points: P[], n = 6) {
    const side = v(), face = v(), delta = v(), prev = v();
    this.grid(tint, n, points.length - 1, (i, j) => {
      if (!i) {
        delta.set(...points[min(j + 1, points.length - 1)]).sub(prev.set(...points[max(0, j - 1)])).normalize();
        if (!j) face.copy(abs(delta.z) > .96 ? up : front);
        side.crossVectors(delta, face).normalize();
        face.crossVectors(side, delta).normalize();
      }
      const [x, y, z] = points[j], a = i * tau / n, l = radius * sin(a), h = radius * cos(a);
      return [x + side.x*l + face.x*h, y + side.y*l + face.y*h, z + side.z*l + face.z*h];
    });
  }

  // Turned profiles perpendicular to the face of the instrument.
  turn(tint: number, x: number, y: number, z: number, scale: number, profile: number[][], n = 36) {
    this.grid(tint, n, profile.length - 1, (i, j) => {
      const [offset, r] = profile[j], a = i * tau / n;
      return [x + r * scale * cos(a), y + r * scale * sin(a), z + scale * offset];
    });
  }

  mount(g: Group, material: Material, order: number) {
    if (!this.idx.length) return;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(this.xyz, 3));
    geo.setAttribute('color', new Float32BufferAttribute(this.rgb, 3));
    geo.setIndex(this.idx);
    geo.computeVertexNormals();
    const mesh = new Mesh(geo, material);
    mesh.renderOrder = order;
    g.add(mesh);
  }
}

function finishes() {
  const hard = new MeshStandardMaterial({ vertexColors: true, roughness: .29, metalness: .66 });
  const clock = { value: 0 }, dark = { value: 0 }, signal = { value: new Color(ice) };
  const level = { value: 1 }, wave = { value: 0 }, split = { value: 0 }, wait = { value: 0 };
  const plotting = { value: 1 };
  const uniforms = { clock, dark, signal, level, wave, split, wait, plotting };

  // Pale fired porcelain, brushed metal at the cuts, and deep blue enamel inside each bearing.
  hard.onBeforeCompile = shader => {
    shader.uniforms.dark = dark;
    shader.fragmentShader = 'uniform float dark;\n' + shader.fragmentShader
      .replace('#include <metalnessmap_fragment>', `
        float metalnessFactor = mix(.82,.15,smoothstep(.31,.52,vColor.b));
        roughnessFactor += .075 * smoothstep(.32,.60,vColor.b);
        totalEmissiveRadiance += vColor.rgb * vec3(1.,.87,.78) * (.025 + .24*dark);
      `);
  };
  const glass = new ShaderMaterial({
    uniforms, vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: `
      varying vec3 hue, eye, norm, p;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position,1.);
        p = (modelMatrix * vec4(position,1.)).xyz;
        norm = normalMatrix * normal;
        eye = -mv.xyz;
        hue = color;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float clock, wave;
      uniform vec3 signal;
      varying vec3 hue, eye, norm, p;
      void main(){
        float edge = pow(1. - abs(dot(normalize(norm),normalize(eye))),2.2);
        float sweep = exp(-160.*pow(abs(fract(p.y*.89-clock*.24)-.5),2.));
        float glint = pow(max(0.,cos(132.*p.y-1.3*clock+sin(p.x*8.))),7.) * (.35+.65*sweep);
        float grid = .5 + .5*sin(720.*p.y-4.*clock);
        float warm = step(.45,hue.r);
        vec3 light = mix(signal,hue,warm);
        float core = step(.72,max(hue.b,hue.r));
        float level = .16 + .52*edge + .31*sweep + .22*grid + .35*glint;
        vec3 tint = mix(light * (.06 + level*.94),light * (.83+.54*sweep),core);
        tint += (edge*.28+core*(.091+.26*wave)) * vec3(1.,.91,.8);
        gl_FragColor = vec4(tint, mix(.12+.66*level,.92,core));
        #include <colorspace_fragment>
      }`,
  });
  glass.forceSinglePass = true;
  return { hard, glass, uniforms };
}

type Finish = ReturnType<typeof finishes>;
class Parts {
  shell = new Skin();
  lit = new Skin();

  mount(group: Group, f: Finish) {
    this.shell.mount(group, f.hard, 0);
    this.lit.mount(group, f.glass, 3);
  }

  hub(x: number, y: number, z: number, r: number) {
    this.shell.turn(bronze, x,y,z,r, [[-.72,0],[-.72,.75],[-.51,.976],[.37,.976],[.57,.86],[.59,0]]);
    this.shell.turn(gold, x,y,z,r, [[-.47,.979],[-.43,1.035],[-.29,1.035],[-.25,1],[.29,1],[.34,1.03],[.48,1.03],[.61,.9],[.61,.75]]);
    this.shell.turn(enamel, x,y,z,r, [[.55,.81],[.64,.77],[.69,.51],[.69,0]]);
    this.lit.turn(sun, x,y,z,r, [[.60,.83],[.65,.8],[.66,.74]]);
    this.shell.turn(gold, x,y,z,r, [[.65,.47],[.72,.46],[.8,.41],[.82,.33],[.75,.25]], 24);
    this.lit.turn(ice,x,y,z,r,[[.74,.27],[.82,.23],[.9,.10],[.91,0]],16);
    for (let j=0;j<6;j++) {
      const theta=j*PI/3, w=.605*r;
      this.shell.turn(gold,x+w*cos(theta),y+w*sin(theta),z+.686*r,r*.053,[[0,1],[.38,1],[.56,.6],[.57,0]],6);
    }
    this.shell.turn(gold,x,y,z,r,[[-.81,0],[-.81,.5],[-.71,.65]],16);
  }
}

const haloPlane = new PlaneGeometry();
function halo(g: Group, tone: number, width: number, height: number, strength: number, x=0, y=0, z=0) {
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { tint: { value: new Color(tone) }, width: { value: width }, height: { value: height }, strength: { value: strength } },
    vertexShader: `
      varying vec2 q;
      uniform float width,height;
      void main(){
        vec4 mv = modelViewMatrix[3];
        q = position.xy*2.;
        mv.xy += position.xy*vec2(width,height)*length(modelViewMatrix[0].xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 q;
      uniform vec3 tint;
      uniform float strength;
      void main(){
        float r = dot(q,q);
        gl_FragColor = vec4(tint,strength*(.54*exp(-6.*r)+.85*exp(-29.*r)));
        #include <colorspace_fragment>
      }`,
  });
  const light = new Mesh(haloPlane, material);
  light.position.set(x,y,z);
  light.renderOrder = 8;
  g.add(light);
  return material.uniforms;
}

// The lower sector is graduated from the centre like a surveyor's inclinometer.
function compass(stand: Group, f: Finish) {
  const p = new Parts(), a = p.shell, l = p.lit;
  const stile = (y: number, s: number, d=0, face=0): P => {
    const t = y / 1.62;
    return [s*(.418 - .347*t + .032*sin(PI*t) - .008*sin(tau*t) + d), y, .075 - .231*t + face];
  };
  for (const s of [-1, 1]) {
    function blade(skin: Skin, tint: number, offset: number, face: number, sections: number[][]) {
      skin.loft(tint, sections.map(([y,w,r,b=0]) => {
        const [x,,z] = stile(y,s,offset+b,face);
        return [y,w,r,x,z];
      }), 16, 0, .52);
    }
    blade(l,pool,0,0,[[.074,0,0],[.18,.025,.018],[.37,.044,.026],[.55,.046,.028],[.87,.025,.026],[1.1,.029,.025],[1.33,.048,.028],[1.48,.046,.035],[1.62,.01,.013]]);
    for (const e of [-1,1]) {
      const edge = sample(28,t => {
        const y = .073 + t*1.51;
        return stile(y,s,e*(.013+.028*sin(PI*t)**.6+.016*sin(tau*t*1.5)**2),.002);
      });
      a.wire(gold,.009,edge,8);
      l.wire(ice,.0035,edge.map(([x,y,z]) => [x,y,z+.01]));
      a.wire(bronze,.007,edge.map(([x,y,z]) => [x,y,z-.034]));
    }
    // Porcelain scabbards taper into long independent points either side of a window of light.
    blade(a,ivory,.037,-.008,[[.122,.002,.008,-.021],[.178,.016,.024,-.012],[.25,.036,.043],[.36,.039,.048,.008],[.41,.037,.045,.01],[.425,.034,.044,.01],[.53,.024,.032,.017],[.64,.013,.018,.012],[.816,0,0,-.003]]);
    blade(a,enamel,.045,-.008,[[.321,.034,.04],[.329,.04,.053],[.369,.042,.055],[.382,.04,.055],[.389,.033,.044]]);
    blade(a,gold,.045,-.009,[[.346,.04,.054],[.35,.044,.057],[.363,.044,.057],[.367,.04,.054]]);
    blade(a,ivory,-.037,.001,[[1.115,0,0,.006],[1.185,.012,.017],[1.256,.024,.035,-.006],[1.36,.034,.046,-.004],[1.42,.033,.044],[1.51,.033,.041,.01],[1.587,.021,.035,.022],[1.61,0,0,.021]]);
    blade(l,pool,-.045,.001,[[.788,0,0,.025],[.982,.018,.022],[1.166,.028,.029],[1.259,.022,.025],[1.332,0,0]]);
    l.wire(ice,.0035,sample(34,t=>stile(.788+.42*t,s,-.018-.052*sin(t*PI/2),.006)));
    l.wire(sun,.0018,sample(31,t=>stile(.812+.38*t,s,-.024-.032*sin(t*PI/2),.022)));
    blade(a,bronze,.01,-.036,[[1.12,0,0],[1.28,.022,.016],[1.41,.052,.042],[1.50,.045,.047],[1.59,.04,.03,-.01],[1.63,0,0,-.02]]);
    blade(a,gold,0,0,[[.011,0,0],[.039,.012,.012],[.148,.031,.032],[.166,.031,.032],[.177,.026,.028],[.211,.006,.015]]);
    blade(a,enamel,0,0,[[.146,.026,.029],[.151,.033,.034],[.174,.033,.035],[.187,.025,.028]]);
    blade(l,sun,0,0,[[.151,.033,.035],[.158,.034,.036]]);
    for(let j=0;j<46;j++){
      const y = .49+j*.018;
      a.wire(gold,.0015,[stile(y,s,.027,.027),stile(y,s,j%5===0?-.005:.015,.028)],4);
    }
    // Ruling guides suspended inside the transparent part of each stile.
    for(const e of [-1,1]) {
      l.wire(ice,.0016,sample(32,t=>stile(.182+t*1.18,s,e*.021,-.027)));
      a.wire(gold,.0028,sample(14,t=>stile(.18+t*.149,s,.029+.011*t+.022*e*sin(PI*t),.016+.023*sin(PI*t/2))));
    }
    const [x,y,z]=stile(.422,s);
    p.hub(x,y,z+.019,.051);
    halo(stand,ice,.23,.195,.15,x,y,z+.08);
    p.hub(s*.164,1.384,-.108,.072);
    a.wire(bronze,.026,[[s*.124,1.458,-.123],[s*.062,1.59,-.149],[0,1.626,-.16]]);
    a.wire(gold,.009,[[s*.128,1.46,-.092],[s*.073,1.587,-.112],[0,1.638,-.121]]);
    const toe=stile(.021,s);
    halo(stand,ice,.14,.085,.37,toe[0],toe[1],toe[2]+.017);
  }
  const arc = (u: number, off=0, z=0): P => {
    const angle = (u-.5)*.92;
    return [sin(angle)*(.76+off),1.065-cos(angle)*(.76+off),.095+.033*sin(PI*u)+z];
  };
  l.grid(pool,64,1,(i,j)=>arc(i/64,.016-j*.053),false);
  for(const k of [-.038,.019]){
    a.wire(gold,.007,sample(56,t=>arc(t,k)));
    l.wire(sun,.0025,sample(56,t=>arc(t,k,.008)));
  }
  for(let i=0;i<=80;i++){
    const t=i/80;
    (i%5? a:l).wire(i%5? gold:hot,.0015,[arc(t,.014,.003),arc(t,i%5?.003:-.019,.003)],4);
  }
  a.loft(bronze,[[.227,0,0,0,.13],[.28,.041,.035,0,.13],[.354,.047,.038,0,.13],[.373,.054,.041,0,.13],[.389,.052,.035,0,.13],[.392,0,0,0,.13]]);
  p.hub(0,.321,.144,.053);
  l.loft(ice,[[.378,.055,.041,0,.13],[.392,.055,.041,0,.13],[.402,0,0,0,.13]]);
  // The cross pin sits behind the suspended lantern.
  a.wire(gold,.043,[[-.09,1.588,-.153],[.09,1.588,-.153]],24);
  a.loft(enamel,[[1.539,0,0,0,-.15],[1.557,.085,.062,0,-.15],[1.608,.084,.06,0,-.15],[1.626,.06,.035,0,-.15],[1.635,0,0,0,-.15]]);
  p.mount(stand,f);
}

function lantern(beam: Group, f: Finish) {
  const bridge = new Parts();
  for (const s of [-1,1]) {
    const line = sample(28,t=>[s*.031,.015+.034*t+.03*sin(PI*t),-.257+.484*t]);
    const crest = line.map(([x,y,z],i): P=>[x,y+.006+.028*sin(i*PI/28)**3,z]);
    bridge.shell.wire(gold,.009,line,10);
    bridge.shell.wire(gold,.008,crest,10);
    bridge.lit.grid(pool,28,1,(i,j)=>j===0?line[i]:crest[i],false);
    bridge.shell.wire(bronze,.014,[[s*.032,-.021,0],[s*.032,.088,0]]);
    bridge.shell.wire(enamel,.016,[[s*.012,.037,.227],[s*.012,.056,.227]]);
  }
  bridge.shell.loft(enamel,[[-.091,.001,.001,0,-.245],[-.06,.055,.054,0,-.245],[.015,.066,.066,0,-.245],[.044,.064,.066,0,-.245],[.057,.041,.045,0,-.245],[.058,0,0,0,-.245]]);
  bridge.shell.loft(gold,[[-.038,.059,.06,0,-.245],[-.035,.062,.062,0,-.245],[-.026,.064,.064,0,-.245],[.015,.069,.069,0,-.245],[.022,.067,.067,0,-.245]],32,.028);
  bridge.lit.loft(sun,[[.023,.069,.069,0,-.245],[.031,.068,.068,0,-.245]]);
  bridge.shell.wire(gold,.009,[[-.04,.049,.227],[.04,.049,.227]],12);
  bridge.shell.wire(gold,.009,[[-.041,.083,0],[.041,.083,0]],12);
  bridge.shell.turn(gold,0,.084,0,.051,[[-.61,0],[-.45,.91],[-.21,1],[.26,1],[.41,.86],[.43,0]]);
  bridge.shell.turn(enamel,0,.084,0,.051,[[.4,.83],[.54,.82],[.56,0]]);
  bridge.lit.turn(ice,0,.084,0,.051,[[.53,.39],[.65,.38],[.68,0]]);
  bridge.lit.wire(sun,.004,[[0,.067,.218],[0,.063,.24],[0,.037,.24]]);
  bridge.mount(beam,f);
  const bob = joint(beam,0,.049,.226);
  const p = new Parts(), a = p.shell, l = p.lit;
  a.loft(gold,[[-.058,.037],[-.048,.039],[-.034,.032],[-.028,.03],[-.019,.025],[.01,.013],[.014,0]],36,.035);
  a.loft(enamel,[[-.101,.083],[-.087,.088],[-.077,.086],[-.05,.051],[-.046,.042],[-.046,.019]],40);
  a.loft(gold,[[-.056,.061],[-.05,.056],[-.046,.05],[-.046,.033]],40);
  l.loft(sun,[[-.083,.089],[-.078,.089],[-.072,.081]],48);
  // A prismatic, hollow plumb bob with the luminous drop visible through the two cheeks.
  l.loft(0xb6752e,[[-.331,0],[-.281,.033],[-.221,.063],[-.166,.091],[-.13,.09],[-.087,.066],[-.065,.013]],48,.048);
  l.loft(sun,[[-.301,0],[-.233,.015],[-.179,.03],[-.127,.023],[-.11,0]],24,.11);
  for(const s of [-1,1]){
    const cheek: Ring[] = [[-.302,.002,.005,s*.036],[-.229,.016,.043,s*.073],[-.176,.028,.077,s*.084],[-.135,.032,.088,s*.081],[-.11,.031,.079,s*.071],[-.091,.02,.057,s*.065],[-.081,.003,.021,s*.062]];
    a.loft(ivory,cheek,24,0,.63);
    a.wire(gold,.003,cheek.map(([y,w,,x=0])=>[x+(w+.002)*s,y,0]));
    l.wire(sun,.0025,cheek.map(([y,,d=0,x=0])=>[x-.018*s,y,d*.94]));
    a.wire(gold,.004,[[0,-.279,.029],[s*.02,-.211,.071],[s*.025,-.172,.087]]);
    a.wire(gold,.005,cheek.map(([y,,d=0,x=0])=>[x-.008*s,y,d]));
    a.wire(gold,.005,cheek.map(([y,,d=0,x=0])=>[x-.008*s,y,-d]));
  }
  a.loft(gold,[[-.357,0],[-.34,.008],[-.299,.031],[-.28,.041],[-.275,.041],[-.275,.028]],28,.038);
  l.loft(sun,[[-.29,.037],[-.283,.041]]);
  a.turn(gold,0,-.147,.084,.06,[[-.32,.64],[-.15,.92],[.03,1],[.19,.96],[.25,.83],[.26,.69]]);
  a.turn(enamel,0,-.147,.084,.06,[[.16,.83],[.32,.76],[.39,.66],[.38,.57]]);
  l.turn(ice,0,-.147,.084,.06,[[.34,.61],[.46,.54],[.57,.33],[.61,0]]);
  l.turn(hot,0,-.147,.084,.06,[[.6,.23],[.63,.13],[.64,0]]);
  p.mount(bob,f);
  halo(bob,sun,.46,.55,.36,0,-.19,.092);
  halo(bob,sun,.151,.147,.28,0,-.337,.019);
  halo(bob,ice,.269,.235,.44,0,-.147,.122);
  return bob;
}

const axis = v(), across = v(), normal = v();
const basis = new Matrix4();
function aim(g: Group, start: Vector3, end: Vector3) {
  g.position.copy(start);
  axis.subVectors(end,start);
  const length = axis.length();
  axis.normalize();
  across.crossVectors(axis,front).normalize();
  normal.crossVectors(across,axis);
  g.quaternion.setFromRotationMatrix(basis.makeBasis(across,axis,normal));
  return length;
}

function armParts(f: Finish) {
  const parent = new Group();
  const upper = joint(parent), pivot = joint(parent), slide = joint(parent);
  const cuff = joint(parent), nib = joint(parent), wrist = joint(parent);
  const a = new Parts();
  a.shell.loft(enamel,[[.02,.023,.027],[.057,.05,.043],[.114,.046,.035],[.251,.023,.028],[.334,.036,.032],[.361,.026,.025]],16,0,.6);
  a.shell.loft(ivory,[[.046,.024,.028],[.061,.056,.045],[.076,.063,.051],[.117,.061,.05],[.155,.052,.044],[.213,.038,.038],[.259,.03,.031],[.262,0,0]],24,0,.66);
  a.shell.loft(gold,[[.067,.058,.05],[.074,.064,.053],[.083,.065,.053],[.086,.061,.05]],24,0,.66);
  a.shell.loft(gold,[[.247,.032,.034],[.254,.032,.034],[.26,.031,.033],[.263,.027,.03]],24,0,.66);
  a.shell.wire(enamel,.011,[[0,.09,.046],[0,.133,.046],[0,.209,.033],[0,.256,.027]]);
  a.lit.wire(sun,.004,[[0,.09,.055],[0,.133,.056],[0,.209,.043],[0,.247,.038]]);
  for(const s of [-1,1]){
    a.shell.wire(gold,.009,[[s*.028,.201,0],[s*.039,.247,0],[s*.042,.332,0],[s*.034,.372,0]]);
    a.lit.wire(ice,.003,[[s*.028,.201,.011],[s*.039,.247,.011],[s*.042,.332,.011]]);
  }
  a.shell.loft(gold,[[.286,.027,.03],[.293,.028,.031],[.301,.028,.031],[.305,.027,.03]],16,0,.66);
  a.lit.loft(ice,[[.273,.029,.033],[.283,.029,.033]],16,0,.66);
  a.mount(upper,f);
  const b=new Parts();
  b.hub(0,0,.015,.062);
  b.mount(pivot,f);
  const c=new Parts();
  c.lit.loft(pool,[[0,.028,.019],[.35,.026,.019],[.92,.016,.013],[1,.012,.012]],12,0,.5);
  for(const s of [-1,1]){
    c.shell.wire(gold,.008,[[s*.031,0,0],[s*.027,.45,0],[s*.016,1,0]],8);
    c.lit.wire(ice,.0035,[[s*.019,0,.016],[s*.013,1,.012]]);
  }
  c.shell.wire(enamel,.009,[[0,0,-.012],[0,1,-.012]]);
  for(let j=0;j<19;j++) c.shell.wire(gold,.0017,[[.017,j*.045,.021],[j%5===0?-.014:.006,j*.045,.021]],4);
  c.mount(slide,f);
  const d=new Parts();
  d.shell.loft(ivory,[[.033,.022,.02],[.049,.036,.027],[.061,.045,.034],[.083,.043,.032],[.105,.04,.03],[.119,.038,.028],[.135,.036,.024],[.139,.034,.022],[.139,0,0]],20,0,.55);
  d.shell.loft(gold,[[.119,.038,.027],[.122,.041,.03],[.136,.04,.029],[.14,.036,.025]],20,0,.55);
  d.lit.loft(sun,[[.11,.043,.031],[.117,.042,.03]],20,0,.55);
  d.shell.wire(gold,.0025,[[0,.059,.034],[0,.081,.034],[0,.109,.032]]);
  d.mount(cuff,f);
  const e=new Parts();
  e.hub(0,0,.008,.039);
  e.mount(wrist,f);
  const h=new Parts();
  h.shell.loft(enamel,[[.048,.01],[.097,.02],[.187,.019],[.204,.022],[.217,.012],[.222,0]],24);
  h.shell.loft(gold,[[.008,.002],[.048,.018],[.056,.02],[.072,.02],[.077,.024],[.089,.024]],24,.07);
  h.shell.loft(ivory,[[.087,.024],[.092,.026],[.133,.028],[.189,.027],[.198,.023],[.201,.019]],20);
  h.lit.loft(sun,[[.077,.024],[.084,.024]]);
  h.lit.loft(ice,[[0,.001],[.009,.004],[.026,.006]],12);
  for (const s of [-1,1]) h.shell.wire(gold,.003,[[s*.003,.013,0],[s*.018,.042,0],[s*.02,.065,0]]);
  h.mount(nib,f);
  return {upper, pivot, slide, cuff, nib, wrist};
}

function arm(parent: Group, parts: ReturnType<typeof armParts>, side: number) {
  // Cloning the carriers shares their geometry between the two independent mechanisms.
  const upper=parts.upper.clone(), pivot=parts.pivot.clone(), slide=parts.slide.clone();
  const cuff=parts.cuff.clone(), nib=parts.nib.clone(), wrist=parts.wrist.clone();
  parent.add(upper,pivot,slide,cuff,nib,wrist);
  halo(pivot,ice,.187,.19,.20,0,0,.082);
  const spark = halo(nib,sun,.145,.145,.85,0,.003,.006);
  const flare = halo(nib,ice,.24,.017,.85,0,.003,.006);
  const mount = v(side*.164,1.384,-.108), elbow = v(), knuckle = v();
  return (tip: Vector3, reach: number, tuck: number, bend: number, salute: number, pen: number) => {
    knuckle.set(side*reach,1-.78*salute,.1-.53*tuck).setLength(.16).add(tip);
    const angle = max(-1.36,min(.14,(knuckle.y-1.28)*1.91-.237-.2*tuck-bend));
    const z = .16 + .24*(knuckle.z-.17) - .1*tuck;
    const len = sqrt(.334**2 - z*z);
    elbow.set(side*len*cos(angle),len*sin(angle),z).add(mount);
    pivot.position.copy(elbow);
    wrist.position.copy(knuckle);
    upper.scale.y=aim(upper,mount,elbow)/.37;
    slide.scale.y=aim(slide,elbow,knuckle);
    aim(cuff,elbow,knuckle);
    aim(nib,tip,knuckle);
    spark.strength.value = .24+.78*pen;
    flare.strength.value = .11+.75*pen;
  };
}

// A stroke has a physical width, a floor, and (on the courses drawn by a pen)
// an arc length. The pen and the moving wet edge both use the same arc lengths.
class Drawing {
  points: number[] = [];
  tangent: number[] = [];
  meta: number[] = [];
  indices: number[] = [];
  floor = 0;
  line(path: P[], width = .003, warmth = 0, start = -1, end = -1, hand = 0) {
    const n = path.length;
    for(let i=0;i<n;i++){
      const j=this.points.length/3;
      const a=path[max(0,i-1)], b=path[min(n-1,i+1)];
      const mark = start + (end-start) * i/(n-1);
      for (const sign of [-1,1]){
        this.points.push(...path[i]);
        this.tangent.push(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
        this.meta.push(sign*width,this.floor,warmth,mark+hand*10);
      }
      if(i) this.indices.push(j-2,j-1,j,j,j-1,j+1);
    }
  }
  mount(g: Group, f: Finish) {
    const geo = new BufferGeometry();
    geo.setAttribute('position',new Float32BufferAttribute(this.points,3));
    geo.setAttribute('tangent3',new Float32BufferAttribute(this.tangent,3));
    geo.setAttribute('meta',new Float32BufferAttribute(this.meta,4));
    geo.setIndex(this.indices);
    const nibs = { value: [0,0] };
    const mat = new ShaderMaterial({
      uniforms: { ...f.uniforms, nibs },
      transparent:true, depthWrite:false, side: DoubleSide,
      vertexShader: `
        attribute vec3 tangent3;
        attribute vec4 meta;
        uniform float split;
        varying float u, warm, stroke, y, depth;
        void main(){
          vec3 p = position + vec3(0., meta.y*split, 0.);
          vec4 mv = modelViewMatrix * vec4(p,1.);
          vec3 dir = mat3(modelViewMatrix)*tangent3;
          vec2 dy = dir.xy-dir.z*mv.xy/mv.z;
          vec2 side = vec2(-dy.y,dy.x)/max(.00001,length(dy));
          mv.xy += side*meta.x*2.3*length(modelViewMatrix[0].xyz);
          u = sign(meta.x);
          warm = meta.z;
          stroke = meta.w;
          y = p.y;
          depth = mv.z - modelViewMatrix[3].z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec2 nibs;
        uniform vec3 signal;
        uniform float clock, level, wave, wait, plotting;
        varying float u, warm, stroke, y, depth;
        void main(){
          float d = abs(u), aa = min(.45,fwidth(u)*.55);
          float core = 1.-smoothstep(.21-aa,.25+aa,d);
          float diff = mix(nibs.x-stroke,nibs.y-(stroke-10.),step(5.,stroke));
          float draw = step(-.1,stroke)*plotting;
          float fresh = smoothstep(-.009,.0,diff)*exp(-max(diff,0.)*5.)*draw;
          float hot = exp(-pow(abs(fract(.5+y*1.44-clock*.25)-.5)*11.,2.));
          float front = smoothstep(-.21,.12,depth);
          float power = (.39+front*.58) * mix(1.,.17+.82*smoothstep(-.008,0.,diff),draw);
          float show = smoothstep(y-.02,y+.05,level*.85)*smoothstep(.005,.14,level);
          vec3 tone = mix(signal,vec3(1.,.58,.16),warm*(1.-wait));
          tone = mix(tone,vec3(1.,.67,.19),fresh);
          vec3 color = (tone*(.29+.62*front)+.15*core*front+.12*hot+.25*fresh+.13*wave)*(.71+.35*core);
          float opacity = (.87*core+.22*exp(-3.8*d*d)+fresh*.57+hot*.08)*(1.-smoothstep(.62,1.,d));
          gl_FragColor = vec4(color,clamp(power*opacity,0.,1.)*show);
          #include <colorspace_fragment>
        }`,
    });
    mat.forceSinglePass=true;
    const mesh = new Mesh(geo,mat);
    mesh.renderOrder=5;
    g.add(mesh);
    return nibs.value;
  }
}

class Course {
  path: { point: P, length: number, layer: number, draw: boolean }[] = [];
  length = 0;
  constructor(private draft: Drawing, private side: number) {}
  add(points: P[], ink = true) {
    for(const point of points){
      const last = this.path[this.path.length-1];
      if(last){
        const dx = point[0]-last.point[0], dy = point[1]-last.point[1], dz = point[2]-last.point[2];
        const length = Math.hypot(dx,dy,dz);
        if(length<.00001) continue;
        if(ink) this.draft.line([last.point,point],.0062,0,this.length,this.length+length,this.side);
        this.length += length;
      }
      this.path.push({ point, length:this.length, layer:this.draft.floor, draw:ink });
    }
  }
  follow(tip: Vector3, cursor: number, lift: number){
    let k=1;
    while(this.path[k].length<cursor && k<this.path.length-1) k++;
    const a=this.path[k-1], b=this.path[k], rate=clamp((cursor-a.length)/(b.length-a.length));
    const tt = !b.draw ? smooth(rate) : rate;
    tip.set(a.point[0]+(b.point[0]-a.point[0])*tt, a.point[1]+a.layer*lift+(b.point[1]-a.point[1]+(b.layer-a.layer)*lift)*tt,
      a.point[2]+(b.point[2]-a.point[2])*tt+(b.draw?0:.024*sin(rate*PI)));
    return b.draw ? 1 : .18;
  }
}

const circle = (r: number,y: number) => sample(64,t=>[r*sin(t*tau),y,r*cos(t*tau)]);
const rect = (x: number,y: number,z: number): P[] => [[-x,y,z],[x,y,z],[x,y,-z],[-x,y,-z],[-x,y,z]];
function pavilion(group: Group, f: Finish) {
  const draft = new Drawing();
  const trace = (p: P[],w?: number, gold?: number)=>draft.line(p,w,gold);
  const surfaces=[new Skin(),new Skin(),new Skin()];
  const foundation=surfaces[0], hall=surfaces[1], roof=surfaces[2];
  const band=(skin:Skin, low:P[], high:P[], shade=ice)=>{
    skin.grid(shade,low.length-1,1,(i,j)=>j?high[i]:low[i],false);
  };
  const courses=[new Course(draft,0),new Course(draft,1)];
  // The stepped stylobate and a projecting stair at both entrances.
  trace(rect(.349,0,.162),.004);
  trace(rect(.339,.017,.153),.0026,1);
  trace(rect(.327,.036,.143),.006);
  band(foundation,rect(.349,0,.162),rect(.327,.036,.143));
  for(let i=-3;i<=3;i++) trace([[i*.094,0,-.165],[i*.094,0,.165]],.0019);
  for(let i=-8;i<=8;i++) {
    const x=i*.04;
    trace([[x,.006,.163],[x,.006,(i%4===0?.186:.171)]],.0016,1);
  }
  for(const s of [-1,1]){
    for(let i=0;i<5;i++){
      const z=s*(.252-i*.021), y=i*.011, r=.102-i*.004;
      trace([[-r,y,z-s*.022],[-r,y,z],[r,y,z],[r,y,z-s*.022]],.0034,i===4?1:0);
      band(foundation,[[-r,y,z],[r,y,z]],[[-r,y-.011,z],[r,y-.011,z]]);
      trace([[-r,y-.01,z],[-r,y,z],[r,y,z],[r,y-.01,z]],.0017);
    }
  }
  draft.floor=1;
  const spring=.127;
  const arch = (r: number,t: number)=>r*sin(t*PI);
  // Three open bays in each return and two in each wing. Leave the air between the piers.
  for(const s of [-1,1]){
    for(const back of [-1,1]){
      for(let i=0;i<2;i++){
        const x=s*(.182+i*.092);
        const ring=(r:number)=>sample(16,t=>[x+r*cos(t*PI),spring+arch(r,t),back*.119]);
        trace(ring(.036),.003);
        if(back<0) trace(ring(.043),.004);
        band(hall,ring(.036),ring(.044));
      }
      for(let i=0;i<3;i++){
        const x=s*(.136+.092*i);
        for(const d of [-.006,.006]) trace([[x+d,.039,back*.119],[x+d,spring,back*.119]],.0032);
        trace([[x-.014,spring,back*.12],[x+.014,spring,back*.12]],.003,1);
        band(hall,[[x-.007,.039,back*.119],[x+.007,.039,back*.119]],[[x-.007,spring,back*.119],[x+.007,spring,back*.119]]);
      }
      const eaves=(h:number,d:number):P[]=>[[s*.137,h,back*d],[s*.33,h,back*d],[s*.33,h,0]];
      trace(eaves(.178,.127),.004);
      trace(eaves(.198,.136),.0048);
      band(hall,eaves(.178,.127),eaves(.198,.136));
    }
    for(let i=-1;i<=1;i++){
      const ring=(r:number)=>sample(14,t=>[s*.32,spring+arch(r,t),i*.078+r*cos(t*PI)]);
      trace(ring(.036),.0034);
      band(hall,ring(.036),ring(.029));
      trace([[s*.32,.039,i*.078+.039],[s*.32,spring,i*.078+.039]],.005);
    }
    // The tall middle opening repeats on the back. Its radial fanlight is suspended in the vault.
    const facade=(r:number,z:number)=>sample(40,t=>[r*cos(t*PI),.143+arch(r,t),s*z]);
    trace(facade(.091,.17),.005);
    trace(facade(.099,.17),.0025,1);
    trace(facade(.117,.17),.003);
    band(hall,facade(.091,.17),facade(.117,.17));
    for(const r of [.041,.073]) trace(facade(r,.145),.0023,1);
    for(let i=0;i<=8;i++){
      const a=PI*i/8;
      trace([[.04*cos(a),.143+.04*sin(a),s*.145],[.09*cos(a),.143+.09*sin(a),s*.145]],.0025,1);
    }
    for(const e of [-1,1]){
      for(const x of [.093,.119,.139]) trace([[e*x,.043,s*.168],[e*x,.143,s*.168]],.0043);
      trace([[e*.139,.043,s*.168],[e*.139,.261,s*.168]],.003);
      band(hall,[[e*.093,.046,s*.168],[e*.137,.046,s*.168]],[[e*.093,.143,s*.168],[e*.137,.143,s*.168]]);
      trace([[e*.085,.143,s*.173],[e*.142,.143,s*.173]],.0048,1);
      for(const x of [.032,.083,.131]){
        trace([[s*.139,.196,e*x],[s*.139,.26,e*x]],.003);
      }
    }
    // Deep reveals keep the portal legible even through the opening on the far side.
    const reveal = (z:number):P[]=>[[s*.091,.044,z],[s*.091,.143,z]];
    band(hall,reveal(-.163),reveal(.163),pool);
    trace([[s*.091,.046,-.164],[s*.091,.046,.164]],.003);
    for(let j=0;j<5;j++){
      const a=PI*j/4;
      trace([[.091*cos(a),.143+.091*sin(a),s*.173],[.117*cos(a),.143+.117*sin(a),s*.173]],.002);
    }
  }
  const vault=(z:number)=>sample(32,t=>[.091*cos(PI*t),.143+arch(.091,t),z]);
  band(hall,vault(-.165),vault(.165),pool);
  for(const z of [-.08,.08]) trace(vault(z),.002);
  for(const h of [.258,.267,.279]) trace(rect(.146,h,.17),.004,h===.267?1:0);
  band(hall,rect(.146,.258,.17),rect(.146,.279,.17));
  draft.floor=2;
  // An arcaded drum under a ribbed ellipsoidal glass roof.
  for(const y of [.286,.298,.361,.374]) trace(circle(.139,y),.004,y===.361?1:0);
  band(roof,circle(.14,.286),circle(.14,.298));
  band(roof,circle(.14,.361),circle(.14,.374));
  const dome=(a:number,t:number,r=.136): P=>[r*sin(a)*cos(PI*t/2),.374+.14*sin(t*PI/2),r*cos(a)*cos(PI*t/2)];
  for(let i=0;i<16;i++){
    const a=tau*i/16, b=tau*(i+1)/16;
    const rim=(h:number,th=a,r=.124):P=>[r*sin(th),h,r*cos(th)];
    trace([rim(.298),rim(.338)],.005);
    trace(sample(12,t=>rim(.338+.02*sin(t*PI),a+(b-a)*(.5-.5*cos(t*PI)))),.003);
    const rib=sample(22,t=>dome(a,t));
    trace(rib,i%4===0?.005:.0034,i%4===0?1:0);
    band(roof,rib,sample(22,t=>dome(b,t)),i%2?ice:pool);
  }
  for(const t of [.12,.44,.79]) trace(circle(.136*cos(t*PI/2),.374+.14*sin(t*PI/2)),.0024);
  trace(circle(.029,.514),.004,1);
  trace(circle(.02,.539),.0045,1);
  for(let i=0;i<6;i++){
    const a=i*tau/6;
    trace([[.024*sin(a),.512,.024*cos(a)],[.017*sin(a),.54,.017*cos(a)],[0,.574,0]],.0034,1);
  }

  courses.forEach((course,i)=>{
    const s=i*2-1;
    draft.floor=1;
    course.add([[s*.317,.04,.12],[s*.317,spring,.12]]);
    for(let j=0;j<2;j++){
      const x=.274-.092*j;
      course.add(sample(24,t=>[s*(x+.043*cos(PI*t)),spring+arch(.043,t),.12]));
      if(!j) course.add([[s*.225,spring,.12]]);
    }
    course.add([[s*.109,.047,.173]],false);
    course.add([[s*.109,.143,.173]]);
    course.add(sample(32,t=>[s*.109*cos(t*1.455),.143+.109*sin(t*1.455),.173]));
    course.add([[s*.145,.279,.17]],false);
    draft.floor=2;
    course.add([[s*.114,.297,.053]],false);
    course.add([[s*.114,.374,.053]]);
    course.add(sample(32,t=>dome(s*PI*.375,t*.936,.14)));
    course.add(sample(28,t=>dome(s*PI*.5,(1-t)*.936,.14)));
    course.add([[s*.14,.286,0]]);
    draft.floor=1;
    course.add([[s*.139,.198,.134]],false);
    course.add([[s*.328,.198,.134]]);
    course.add([[s*.317,.04,.12]]);
  });

  const film = new ShaderMaterial({
    uniforms:f.uniforms, side:DoubleSide, transparent:true, depthWrite:false, vertexColors:true,
    vertexShader: `
      varying float y, facing, side, depth;
      void main(){
        vec4 mv = modelViewMatrix*vec4(position,1.);
        facing = abs(dot(normalize(normalMatrix*normal),normalize(mv.xyz)));
        y = position.y;
        depth = mv.z-modelViewMatrix[3].z;
        side = color.g;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `
      uniform vec3 signal;
      uniform float level,clock,wave;
      varying float y, facing, side, depth;
      void main(){
        float edge = (1.-facing)*(1.-facing);
        float scan = .5+.5*cos(y*902.-clock*2.);
        float flash = exp(-100.*pow(abs(fract(.5+y*1.44-clock*.25)-.5),2.));
        float mask = smoothstep(y-.02,y+.05,level*.85)*smoothstep(.005,.14,level);
        float pane = .14 + .54*smoothstep(.28,.45,y);
        vec3 tint = signal*(.028+.082*scan+.36*flash+.34*edge+.13*wave+pane*.33)*side;
        gl_FragColor = vec4(tint,mask*(.26+.28*edge+.27*side+.21*depth));
        #include <colorspace_fragment>
      }`,
  });
  film.forceSinglePass=true;
  const floors=surfaces.map(skin=>{
    const g=joint(group);
    skin.mount(g,film,4);
    return g;
  });
  const nibs = draft.mount(group,f);
  return { floors,courses,nibs };
}

function lightWell(model: Group, f: Finish){
  // Collimated fans turn with the plan above the fixed lens. Thin striations
  // in the fans travel outwards, so they aren't a solid cone at grazing angles.
  const field = new Skin();
  for(let i=0;i<4;i++){
    const c=cos(i*PI*.25), s=sin(i*PI*.25);
    field.grid(ice,32,1,(j,k)=>{
      const t=(j-16)/16, r=(k?.332:.012)*t;
      return [c*r,k?0:-1,s*r*.46];
    },false);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position',new Float32BufferAttribute(field.xyz,3));
  geo.setIndex(field.idx);
  const mat = new ShaderMaterial({
    uniforms:f.uniforms,transparent:true,depthWrite:false,side:DoubleSide,blending:AdditiveBlending,
    vertexShader: `
      varying vec3 point;
      void main(){
        point=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 point;
      uniform vec3 signal;
      uniform float clock,level,wave;
      void main(){
        float h = point.y+1.;
        float r = length(point.xz*vec2(1.,2.174))/(.012+.32*h);
        float a = pow(.5+.5*sin(r*53.+clock*.74),19.);
        float b = pow(.5+.5*sin(11.*r-clock*1.6),4.);
        float band = exp(-pow(abs(fract(h*.71-.34*clock)-.5)*38.,2.));
        float ray = exp(-pow(abs(fract(r*6.-.04*clock)-.5)*24.,2.));
        float bead = exp(-pow(abs(fract(h*.92-.47*clock+.17*floor(r*6.))-.5)*45.,2.));
        float alpha = (.046+.08*a+.061*b+.068*band+.04*wave)*(1.12-.51*h) + ray*(.031+.54*bead);
        gl_FragColor=vec4(signal,level*alpha*(1.-smoothstep(.84,1.,r)));
        #include <colorspace_fragment>
      }`,
  });
  mat.forceSinglePass=true;
  const rays = new Mesh(geo,mat);
  rays.renderOrder=2;
  model.add(rays);
  return rays;
}

export function create(): Candidate {
  const root = new Group(), stand=joint(root), f=finishes(), u=f.uniforms;
  compass(stand,f);
  const beam = joint(stand,0,1.6,-.15);
  const bob = lantern(beam,f);
  const model = joint(stand,0,.695,.13);
  // A fine plumb line links the survey head to the lantern above the dome.
  const datum=joint(stand), thread=new Skin();
  thread.loft(sun,[[0,.0006],[.53,.0013],[1,.0008]],6);
  thread.mount(datum,f.glass,3);
  const start=v(), end=v();
  const { courses, floors, nibs }=pavilion(model,f);
  const fans=lightWell(model,f);
  const glow=halo(model,ice,1.31,1.14,.12,0,.21,-.075);
  const bloom=halo(floors[2],ice,.576,.43,.14,0,.404,-.03);
  const lens=halo(stand,ice,.42,.35,.68,0,.398,.15);
  const light=halo(floors[2],sun,.15,.15,.5,0,.56,.014);
  const parts=armParts(f);
  const hands=[arm(stand,parts,-1),arm(stand,parts,1)];
  const cool=new Color(ice), amber=new Color(TONE.amber), mint=new Color(TONE.mint);
  const tip=v(), rest=v();
  return {
    root,
    update(frame){
      const {weight:w, reduced, presence, night}=frame;
      const t=reduced?3.4:frame.time, beat=reduced?0:frame.beat;
      const voice=reduced?.56*w.speaking:frame.voice;
      const listen=w.listening, think=w.thinking, talk=w.speaking, ask=w['needs-you'], yes=w.approved, away=w.unbound;
      const yaw=reduced?0:frame.look.yaw, pitch=reduced?0:frame.look.pitch;
      const travel=reduced?0:max(-1,min(1,frame.travel.x));
      const enter=smooth((presence-.05)/.95), tuck=1-enter*(1-away);
      const breath=sin(t*1.26);
      const rise=.011*breath+.014*beat+.024*yes;
      root.visible=presence>.001;
      stand.position.y=.021+rise+.008*abs(travel);
      stand.scale.set((.46+.54*enter)*(1-.19*away),(.28+.72*enter)*(1-.15*away),.65+.35*enter);
      stand.scale.multiplyScalar(smooth(presence/.405));
      stand.rotation.y=yaw*.36+.034*sin(t*.68)+travel*.19-.33*(1-enter);
      stand.rotation.z=-.018*travel;
      beam.rotation.x=.047*sin(t*1.62)+pitch*.17+.17*ask+.135*beat-.16*listen-.18*yes+.24*tuck;
      bob.rotation.order='YXZ';
      bob.rotation.x=-.79*beam.rotation.x+pitch*.39+.14*ask-.15*listen+.08*voice;
      bob.rotation.z=.086*sin(.94*t)+.22*listen-.13*think+.18*travel-.12*beat;
      bob.rotation.y=yaw*.64-.23*sin(.87*t)+.27*think;
      const split=.074*think+.034*talk*(.32+voice);
      const turn=-.447+.16*sin(.59*t)+think*.32*sin(t*1.09)+.18*ask;
      const high=.668+.011*sin(t*1.04)-.138*think+.023*yes-.021*voice-.024*ask-.175*tuck;
      model.rotation.y=turn;
      model.position.y=high;
      fans.scale.y=high-.395;
      for(let j=0;j<3;j++) floors[j].position.y=j*split;
      const lit=enter*(1-away);
      datum.visible=lit>.72;
      start.set(0,-.357,0).applyQuaternion(bob.quaternion).add(bob.position).applyQuaternion(beam.quaternion).add(beam.position);
      end.set(0,high+2*split+.574,.13);
      datum.scale.y=aim(datum,start,end);
      datum.scale.x=datum.scale.z=smooth((lit-.72)/.28);
      u.clock.value=t;
      u.dark.value=night;
      u.split.value=split;
      u.wait.value=ask+yes;
      u.plotting.value=(w.idle+think)*lit;
      u.level.value=lit;
      u.wave.value=voice+.5*beat+.18*breath;
      u.signal.value.copy(cool).lerp(amber,ask).lerp(mint,yes);
      glow.tint.value.copy(u.signal.value);
      bloom.tint.value.copy(u.signal.value);
      bloom.strength.value=smooth((lit-.36)/.42)*(.24+.053*breath+.14*voice);
      glow.strength.value=lit*(.19+.042*breath+.11*voice+.08*yes);
      lens.tint.value.copy(u.signal.value);
      lens.strength.value=.16+lit*(.57+.12*breath+.23*voice);
      light.strength.value=lit*(.43+.16*breath+yes*.64)*smooth((lit-.6)/.3);
      for(let i=0;i<2;i++){
        const s=i*2-1;
        const course=courses[i];
        const phase=t*.48+1.52*i+.268;
        const progress=.5-.492*cos(phase);
        const cursor=nibs[i]=progress*course.length;
        const pen=course.follow(tip,cursor,split);
        const x=tip.x*cos(turn)+tip.z*sin(turn), z=tip.z*cos(turn)-tip.x*sin(turn);
        tip.set(x,high+tip.y,z+.13);
        const tilt=.021*sin(t*2.16+s);
        const active=listen+ask+yes+talk;
        if(active>0){
          rest.set(
            s*(.298*listen+.129*ask+(.105+.04*beat)*yes+talk*(.21+.042*sin(2.1*t+s))),
            (1.04+.049*s+.013*breath)*listen+(.776+.013*breath)*ask+(1.235+.045*beat)*yes+talk*(.94+s*.105*sin(2.1*t)+.069*voice),
            .228*listen+.336*ask+.249*yes+.342*talk
          );
          tip.multiplyScalar(1-active).add(rest);
        }
        tip.lerp(rest.set(s*.305,.713,.104),tuck);
        hands[i](tip,.53+tilt-.49*listen+.43*yes-.44*tuck,tuck,.75*yes-.315*listen,yes,lit*(pen*(1-active)+.25*listen+.67*ask+.85*yes+talk*(.27+voice)));
      }
    },
  };
}
