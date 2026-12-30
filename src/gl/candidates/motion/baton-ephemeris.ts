import { perform } from './perform';
import { Color, CylinderGeometry, Float32BufferAttribute, Group, MathUtils, Mesh, TorusGeometry } from 'three';
import { TONE } from '../kit';
import { amber, gold, ink, ivory, light, mint, type Instrument } from './instrument';

const { sin, cos } = Math;
const { smoothstep, lerp } = MathUtils;

export const instrument: Instrument = root => {
  const wand = new Group(), tip = light(.015);
  root.add(wand);
  function turn(bottom: number, top: number, from: number, to: number, tint: number) {
    const part = new Mesh(new CylinderGeometry(top, bottom, to-from, 12), ink(tint));
    part.position.y = (to+from)/2;
    wand.add(part);
  }
  turn(.014,.01,-.076,.054,TONE.bronze);
  turn(.012,.016,-.083,-.07,gold);
  turn(.016,.013,.045,.063,gold);
  turn(.009,.003,.063,.298,gold);
  turn(.011,.01,.065,.072,ivory);
  wand.add(tip);
  tip.position.y = .298;

  // A half-turn of exposure behind each sun, with a fine continuous filament underneath.
  const amberTint = new Color(amber), jade = new Color(mint);
  const lanes = [.646,-.622,.096].map((rise,i) => {
    const geo = new TorusGeometry(1,.008,6,144);
    const rgba = [];
    for (let j=0; j<geo.attributes.position.count; j++) {
      const age = (j%145)%72 / 72;
      rgba.push(1,1,1,.42+.56*Math.exp(-9*age));
    }
    geo.setAttribute('color',new Float32BufferAttribute(rgba,4));
    const mat = ink(gold);
    mat.transparent = mat.vertexColors = true;
    mat.depthWrite = false;
    const path = new Mesh(geo,mat);
    path.matrixAutoUpdate = false;
    const suns = [light(),light()];
    root.add(path,...suns);
    return { rise, i, path, suns };
  });

  return g => {
    const w = g.weight, t = g.t, wait = w['needs-you'], lock = w.approved, low = w.unbound;
    const hear = w.listening, work = w.thinking, voice = w.speaking*g.voice, flash = lock*g.beat;
    g.yaw -= .09 * sin(1.16*t);
    const cue = sin(1.16*t), sweep = sin(2.3*t)*work, free = 1-wait-lock-low;
    g.right.set(.28+.036*cue*free-.112*wait+.039*sweep, 1.106+.036*cue*free+.095*hear
      +.066*voice+.045*sweep+.076*flash-.164*low, .257+.064*wait);
    g.left.set(-.254+.221*wait-.07*hear, .937+.319*wait+.169*hear+.104*lock+.07*work,
      .143+.187*wait+.078*hear);
    const stroke = -.29+.173*cue*free+.53*hear+.45*sweep+.83*wait+.67*voice+.79*lock;
    wand.rotation.z = lerp(Math.max(-.53,stroke),-2.68,low);
    // Keep the tip inside the travel cylinder even as the wand passes horizontal.
    const reach = Math.sqrt(.506**2-g.right.z**2);
    g.right.x = Math.min(g.right.x, reach+.298*sin(wand.rotation.z));
    wand.position.copy(g.right).sub(root.position);
    tip.signal(wait,flash);
    tip.scale.setScalar(.015+.013*wait+.01*voice+.016*flash);

    for (const {rise,i,path,suns} of lanes) {
      const wave = sin(.42*t+2.1*i);
      const y = -.135+.034*i+.076*hear+.044*voice+.043*flash-.602*low+.08*lock;
      const h = rise*(1-.63*hear-.74*lock-.9*low-.39*wait)+.048*wave*free;
      const d = (.18-.173*i+.115*(i===1 ? 1 : 0))*(1-.65*low)+.073*work*cue;
      const r = .493-.021*i+.013*flash, z = .367+.041*i;
      const a = (.34+1.09*i+(.57-.36*hear)*wave+work*1.65*sin(1.24*t+i)
        +.35*voice)*free + wait*(.48+i*.48)+lock*(.22+i*.91)+low*(i+.34);
      const c = cos(a), s = sin(a);
      // Shear a circular track into an inclined ellipse without changing its ground clearance.
      path.matrix.set(r*c,-r*s,0,0, h*c+d*s,d*c-h*s,.46,y, z*s,z*c,0,0, 0,0,0,1);
      path.matrixWorldNeedsUpdate = true;
      path.material.color.setHex(gold).lerp(amberTint,wait).lerp(jade,flash);
      path.material.opacity = (1+.15*g.night-.34*low)*smoothstep(g.presence,.15+i*.15,.89);
      for (let j=0; j<2; j++) {
        const sun = suns[j], side = j ? -1 : 1;
        const release = smoothstep(g.presence,.06+.093*(i+3*j),.51+.093*(i+3*j));
        sun.position.set(0,.298,0).applyEuler(wand.rotation).add(wand.position);
        sun.position.x = lerp(sun.position.x,side*r*c,release);
        sun.position.y = lerp(sun.position.y,y+side*(h*c+d*s),release);
        sun.position.z = lerp(sun.position.z,side*z*s,release);
        sun.scale.setScalar(release*((j ? .018 : .026)-.002*i+.006*voice+.006*flash-.005*low));
        sun.signal(wait,flash);
      }
    }
  };
};

export const create = () => perform({
  cut: 'coat', sitter: 'ephemeris', finish: 'indigo', anchor: 'orbit',
  spacing: 0.029, stride: 0.091,
}, instrument);
