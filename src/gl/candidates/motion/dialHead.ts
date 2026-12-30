import { BufferGeometry, DataTexture, Float32BufferAttribute, LinearFilter, MathUtils, Vector3, type Group } from 'three';
import { finish, TONE } from '../kit';
import { add, bell, cos, cut, limit, sin, type Section } from './form';
import type { Gesture } from './instrument';
import type { Finish } from './projection';

// The sections run from the nape toward the face. Carry the same oblique cut
// through the porcelain, the turned brass lip and the ends of every blade.
function shape(p: Vector3) {
  const x = -p.x, y = p.z, z = p.y;
  const v = (y - .13) / .102;
  p.set(x * (1 + .10*v) + .009*v + .005*MathUtils.smoothstep(z, -.03, .05),
    y, z + .011*v + .004*v*v - .15*x);
}

function shell(rows: Section[], detail = 3) {
  return cut(rows, shape, 80, detail);
}

// Rotate the chords inside a unit disc before stretching it to the opening.
// This keeps the spacing parallel while the blades follow the convex front.
const angle = .24;
function bowl(x: number, y: number, depth: number) {
  const u = cos(angle)*x + sin(angle)*y, v = cos(angle)*y - sin(angle)*x;
  const crown = Math.sqrt(1 - .75*(x*x + y*y)) - .5;
  const p = new Vector3(-.069*u, .052 + .098*crown + depth, .13 + .102*v);
  shape(p);
  return p;
}

// A rolled leading edge, brushed broad face and narrow return into the well.
// Each pair of positions describes the same point at rest and tipped open.
const section = [
  // pitch, depth, open pitch, open depth, reflectance
  [-.36, -.006, -.36, -.006, .25],
  [-.36, -.001, -.36, -.001, .62],
  [-.30,  .000, -.30,  .000, 1.1],
  [-.21, .0004, -.22,  .0007, 1.3],
  [ .15, .0003,  .04,  .0020, .92],
  [ .28, -.0002, .13,  .0021, .77],
  [ .34, -.0011, .20,  .0014, .57],
  [ .34, -.006,  .28, -.006, .24],
];

function blades(open: boolean) {
  const vertices: number[] = [], shades: number[] = [], uv: number[] = [], index: number[] = [];
  const count = 15, steps = 36, stride = section.length;
  for (let i = 0; i < count; i++) {
    for (let j = 0; j <= steps; j++) {
      const t = 2*j/steps - 1;
      const flex = open ? 1 - t*t : 0;
      for (const [pitch, depth, tilt, lift, shade] of section) {
        const x = (i + .5 + pitch + flex*(tilt - pitch))*2/count - 1;
        const y = t*Math.sqrt(1 - x*x);
        const edge = limit(8*(1 - x*x - y*y));
        const p = bowl(x, y, depth + flex*(lift - depth) - .0014*(1 - edge)**2);
        const k = vertices.length / 3;
        vertices.push(p.x,p.y,p.z);
        shades.push(shade,shade,shade);
        uv.push(x,y);
        if (j < steps && k % stride !== stride - 1) {
          index.push(k,k+1,k+stride, k+1,k+stride+1,k+stride);
        }
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices,3));
  geometry.setAttribute('color', new Float32BufferAttribute(shades,3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv,2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// The well and the brass share one light profile in chord coordinates.
// Its softer reflection stays visible at grazing angles between the blades.
function filament() {
  const size = 96, pixels = new Uint8Array(size*size*4);
  for (let j = 0; j < size; j++) {
    const falloff = 1 - limit(Math.abs(2*j/(size - 1) - 1)/.89)**3;
    for (let i = 0; i < size; i++) {
      const d = 10*(i/(size - 1) - .5);
      const light = 2 + 253 * falloff * (.77*bell(d) + .23*bell(.46*d));
      const k = 4*(j*size + i);
      pixels[k] = pixels[k+1] = pixels[k+2] = light;
      pixels[k+3] = 255;
    }
  }
  const map = new DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function dialHead(head: Group, m: Finish): (g: Gesture) => void {
  // The back draws up clear of the neck. The front rolls under the low chin.
  add(head, shell([
    [-.104,0,0,.161], [-.101,.021,.025,.161], [-.091,.04,.048,.162],
    [-.072,.06,.071,.165], [-.048,.076,.087,.167], [-.022,.084,.098,.164],
    [.002,.086,.107,.157], [.024,.083,.111,.146], [.04,.079,.112,.136],
    [.048,.076,.110,.131], [.051,.074,.108,.13], [.0516,.0725,.1065,.13],
    [.050,.071,.105,.13], [.047,.070,.104,.13],
  ], 4), finish(TONE.ceramicShade, .39, .48));

  add(head, shell([
    [.047,.071,.105,.13], [.050,.0708,.1046,.13], [.052,.070,.1035,.13],
    [.0524,.069,.102,.13], [.051,.068,.101,.13], [.048,.067,.100,.13],
  ]), finish(TONE.brass, .26, .78, TONE.bronze, .13));

  const uv: number[] = [];
  const bed = cut([[0,0,0],[1,0,0]], (p,a,v) => {
    const r = (1 - v)*1.014, x = -r*sin(a), y = r*cos(a);
    uv.push(x,y);
    p.copy(bowl(x, y, -.00095));
  }, 80, 26);
  bed.setAttribute('uv', new Float32BufferAttribute(uv,2));
  const map = filament();
  const lamp = finish(TONE.bronze, .54, .48, TONE.light);
  lamp.color.multiplyScalar(.48);
  lamp.emissiveMap = map;
  add(head, bed, lamp);

  const closed = blades(false), open = blades(true);
  closed.morphAttributes.position = [open.getAttribute('position')];
  closed.morphAttributes.normal = [open.getAttribute('normal')];
  const gold = finish(TONE.gilt, .31, .71, TONE.amber);
  gold.emissiveMap = map;
  gold.vertexColors = true;
  const grille = add(head, closed, gold);

  function tune(listening: number, thinking: number, drift: number, voice: number) {
    grille.morphTargetInfluences![0] = .88*listening + (.28 + .16*drift)*thinking + .65*voice;
    const focus = .125 - .065*listening + (.32*drift - .19)*thinking;
    const width = .079 + .021*listening + .049*voice;
    map.repeat.set(.1/width, .5);
    map.offset.set(.5 - focus*map.repeat.x, .5);
    const power = 1 + .22*listening + .13*thinking + .86*voice;
    lamp.emissiveIntensity = 4.5*power;
    gold.emissiveIntensity = (1.47 - .44*m.shared.dusk.value)*power;
  }
  tune(0,0,0,0);
  return g => {
    const w = g.weight;
    tune(w.listening, w.thinking, g.reduced ? 0 : sin(g.t*1.8), g.reduced ? .42*w.speaking : g.voice);
  };
}
