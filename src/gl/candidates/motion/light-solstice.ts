import {
  AdditiveBlending, BufferGeometry, DoubleSide, BufferAttribute, Group, MathUtils, Matrix4, Mesh,
  PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { type Candidate, type Frame } from '../kit';
import { add, bell, cos, cut, pi, sin } from './form';
import { Engraving, Shade, type Point } from './etch';
import { sculpt } from './sculpt';

const turn = 2 * pi;
const golden = pi * (3 - Math.sqrt(5));
const { smoothstep, lerp } = MathUtils;
type MapPoint = (u: number, v: number) => Point;

// A single draw for all the leaves of a surface. Keep the coordinates of
// each leaf so a stroke can run along it all the way to the tip.
class Leaves {
  private patches: Array<{kind:number, phase:number, cols:number, rows:number, sample:MapPoint, loop:boolean}> = [];
  private vertices = 0;
  private indices = 0;

  sheet(kind: number, phase: number, cols: number, rows: number, sample: MapPoint, loop = false) {
    this.patches.push({kind, phase, cols, rows, sample, loop});
    this.vertices += (cols + Number(!loop)) * (rows + 1);
    this.indices += cols * rows * 6;
  }

  geometry() {
    const xyz = new Float32Array(3 * this.vertices), uv = new Float32Array(2 * this.vertices);
    const codes = new Float32Array(2 * this.vertices);
    const indices = new Uint16Array(this.indices);
    let p = 0, t = 0;
    for (const {kind, phase, cols, rows, sample, loop} of this.patches) {
      const w = loop ? cols : cols + 1;
      for (let j = 0; j <= rows; ++j) {
        for (let i = 0; i < w; ++i, ++p) {
          const u = i / cols, v = j / rows;
          const pt = sample(u, v);
          xyz[3*p] = pt[0]; xyz[3*p+1] = pt[1]; xyz[3*p+2] = pt[2];
          uv[2*p] = u; uv[2*p+1] = v;
          codes[2*p] = kind; codes[2*p+1] = phase;
          if (j === rows || i === cols) continue;
          const b = i+1 === w ? p+1-w : p+1;
          indices[t++] = p; indices[t++] = b; indices[t++] = b+w;
          indices[t++] = p; indices[t++] = b+w; indices[t++] = p+w;
        }
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(xyz, 3));
    geo.setAttribute('uv', new BufferAttribute(uv, 2));
    geo.setAttribute('code', new BufferAttribute(codes, 2));
    geo.setIndex(new BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    return geo;
  }
}

// Use the studio's cheek and orbital relief with our own expression and hair.
// Facial design coordinates are in millimetres.
class Drawing extends Engraving {
  readonly surface = new Leaves();
  override patch(kind: number, cols: number, rows: number, draw: MapPoint, grooves = 1, loop = false) {
    // Replace the stock brow with a slightly softer arc.
    if (kind === Shade && rows === 20 && draw(0,.5)[1] > 143) return;
    cols = Math.min(cols, 116);
    rows = Math.min(rows, 108);
    this.surface.sheet(kind, grooves, cols, rows, (u, v) => {
      const [x, y, z] = draw(u, v);
      let h = y;
      if (z > 34 && y < 150 && y > 108) {
        const lid = 131 + (Math.abs(x)-32)*.13;
        h += .62*(y-lid)*bell((y-lid)/9)*bell((Math.abs(x)-32)/24);
      }
      if(z>55 && y>55 && y<92) h+=3*bell((Math.abs(x)-21)/10)*bell((y-73)/11);
      return [.001*x, .001*(h+(1-this.stretch)*Math.max(0,138-y)), .001*(z<0 ? z*.806 : z)];
    }, loop);
  }
}

const common = /* glsl */ `
  uniform mat4 toLocal;
  uniform float clock, night, speech, request, confirm, high, closed, unfurl, thought, blink, moveX, moveZ;
  uniform vec3 sun, guest;
  varying vec3 actor, nrm, eye, local;
  varying vec2 tex, mark;
`;
const paint = /* glsl */ `
  const vec3 pearl = vec3(1., .857, .542);
  const vec3 honey = vec3(1., .425, .062);
  const vec3 fire = vec3(1., .096, .054);
  const vec3 iris = vec3(.14, .41, 1.);
  const vec3 ice = vec3(.41, .81, 1.);
  const vec3 mint = vec3(.19, 1., .62);
  float sq(float x) { return x*x; }
  float spot(float x) { return exp(-x*x); }
  float line(float d, float radius) {
    float w = max(.00001, fwidth(d));
    return (1.-smoothstep(radius - .52*w, radius + .52*w, abs(d))) * min(1., radius*2./w);
  }
  float comb(float x, float r) {
    float w = fwidth(x);
    float d = abs(fract(x+.5)-.5);
    float size = sqrt(r*r+.21*w*w);
    return mix((r/size)*spot(d/size),1.77*r,smoothstep(.3,.78,w));
  }
  vec3 signal(vec3 c) {
    return mix(mix(c, honey, request), mint, confirm);
  }
  void finish(vec3 c, float a) {
    float curtain = high - actor.y + .012*sin(22.*actor.x+4.*clock+13.*actor.z);
    if(curtain < -.01 || a < .003) discard;
    c += 1.5*pearl*spot(curtain/.018);
    gl_FragColor = vec4(c*(1.-.105*night), a*smoothstep(-.01,.014,curtain));
    #include <colorspace_fragment>
  }
`;

const facePaint = /* glsl */ `
  vec3 p = local * 1000.;
  float key = max(0.,dot(n,normalize(vec3(-.63,.58,.59))));
  float right = max(0.,dot(n,normalize(vec3(.7,.22,.36))));
  float shine = pow(max(0.,dot(n,normalize(vec3(-.38,.56,.77)))),18.);
  float edge = pow(1.-facing, 1.7);
  float band = comb((p.y+p.z*.18+p.x*.045)/4.3+clock*.24,.051);
  float cheek = spot((abs(p.x)-41.)/17.) * spot((p.y-110.)/15.) * smoothstep(32.,53.,p.z);
  float shade = smoothstep(24.,115.,p.y+.36*p.z);
  vec3 c = vec3(.099,.021,.059) + vec3(.54,.146,.061)*(.26+key*key*.78+right*.36);
  c += vec3(1.,.48,.18)*(.31*key*key+.1*right+.082*shine) + fire*cheek*.18;
  c = mix(vec3(.085,.029,.112),c,.45+.55*shade);
  c += mix(iris,honey,smoothstep(-.5,.4,-n.x)) * (edge*1.15 + .055*band);
  c += .65*pearl*pow(1.-facing,6.);
  c += pearl * (.026+.088*edge) * comb(.014*p.x+.039*p.y+.011*p.z+clock*.4,.12);
  if(mark.x < .5) {
    float lip = (p.y-77.-3.6*sq(p.x/22.))/(5.65+2.8*speech);
    float rose = (1.-smoothstep(.62,1.15,sq(p.x/22.)+lip*lip))*smoothstep(62.,70.,p.z);
    c = mix(c,vec3(.46,.032,.047) + .17*pearl*spot((lip+.52)/.27),rose*.92);
    c *= 1.-.43*spot((abs(p.x)-7.)/3.6)*spot((p.y-100.)/1.9)*smoothstep(74.,86.,p.z);
    c *= 1.-.37*spot((abs(p.x)-32.)/18.)*spot((p.y-136.)/8.)*smoothstep(41.,61.,p.z);
    float dots = spot((p.y-112.+.15*(abs(p.x)-37.))/1.05)*comb((abs(p.x)-36.)/5.,.19);
    c += pearl*dots*1.6*spot((abs(p.x)-42.)/10.)*smoothstep(45.,62.,p.z);
  } else if (mark.x > 5.5) {
    vec2 q = vec2((tex.x-.48)*5.25, (tex.y-.53)*1.4);
    float irisD = length(q);
    c = mix(vec3(.6,.38,.22),vec3(.014,.004,.025),1.-smoothstep(.82,.96,irisD));
    c += vec3(.95,.35,.048)*spot((irisD-.56)/.17)*.44;
    c += vec3(1.45,1.2,.75)*spot(length(q-vec2(-.24,.145))/.14);
  } else if (mark.x > 4.5) {
    c = signal(pearl)*1.45;
  } else if (mark.x > 2.5) {
    c = vec3(.021,.004,.021)+.016*honey*key;
  } else {
    c = honey*(.41+key+.48*edge)+pearl*shine;
  }
  finish(c,.976);
`;

const hairPaint = /* glsl */ `
  float ed = pow(1.-facing,2.1);
  float rib = comb(tex.x*mark.y+.09*sin(8.*tex.y),.08);
  float shaft = .5+.5*sin(tex.x*mark.y*2.76+tex.y*2.);
  float surf = pow(max(0.,dot(n,normalize(vec3(-.47,.81,.42)))),6.);
  float wave = pow(.5+.5*sin(local.y*70.+local.z*21.-local.x*16.-clock*.56),4.);
  float tip = smoothstep(.153,.256,local.y);
  vec3 c = vec3(.035,.005,.036) + vec3(.31,.032,.043)*(.062+.71*shaft+.23*wave);
  c += fire*(.28*surf+.43*tip+.13*wave+.32*ed) + honey*(.43*ed+.14*surf+.07*wave);
  c += mix(fire,pearl,.72*tip+.28*wave)*rib*(.18+.63*ed+.5*tip+.23*wave);
  if(mark.x>1.5) c = signal(honey)*(.48+.58*surf+.22*ed) + pearl*(.14+.58*wave);
  finish(c, .94);
`;


function visage(head: Group, skin: ShaderMaterial, hair: ShaderMaterial) {
  const face = new Drawing();
  const { surface } = sculpt('index', face);
  const locks = new Drawing();
  locks.stretch = face.stretch;
  for (const s of [-1, 1]) {
    const edge = (span: number, place: (u: number) => number, width: number) => {
      const pts: Point[] = [];
      for (let i = 0; i <= 10; ++i) pts.push(surface(s*(32+span*(i/5-1)), place(i/10), 1.54));
      face.stroke(Shade, pts, width, .89, .65, [0,0,1], 1, 15);
    };
    edge(20, u => 148 + 6.1*sin(pi*(u+.012)) - 1.95*u, 2.05);
    edge(16.9, u => 129 + 4.4*u + 3.3*sin(pi*u) + 1.75*u**6, 1.09);
    face.stroke(2, [[s*73,110,1],[s*79,94,4],[s*81,68,9],[s*80,53,10]],1.24,1.1,.25);
    face.stroke(5, [[s*80,73,9],[s*81,57,10],[s*80,39,10]],4.1,2.15,1.3);
  }
  add(head, face.surface.geometry(), skin);

  // A side part combed up into the shade, leaving the brows and the ears clear.
  locks.patch(1,68,20,(u,v)=>{
    const a = turn*u + .24*v;
    const edge = 1.98-.81*cos(a)-.14*sin(2*a);
    const b = edge*(1-.999*v);
    return [84*sin(b)*sin(a), 143+116*cos(b), -19+129*sin(b)*cos(a)];
  },75,true);
  const curl = (points: Point[], width: number, depth: number, count: number, steps = 19) =>
    locks.stroke(1,points,width,depth,.48,[0,0,1],count,steps);
  curl([[47,193,52],[25,222,62],[-13,231,64],[-54,217,46],[-75,185,-21],[-32,188,-112]],22,17,28);
  curl([[34,221,52],[33,241,30],[-9,251,-2],[-55,230,-41],[-65,200,-77],[-12,161,-130]],17,16,24);
  for (let j = 0; j < 5; ++j) {
    const h = j*10;
    curl([[36,203+h*.6,66-h*.46], [12,191+h,86-h*.65], [-28,181+h,85-h*.44],
      [-62-h*.22,166+h,58-h*.52],[-74-h*.14,161+h,8-h*.65],[-59,178+h,-69], [0,206,-127]],
    12, 10, 17);
  }
  for (let j = 0; j < 4; ++j) {
    const h = j*12;
    curl([[26,198+h*.56,72-h*.58],[48,189+h,73-h*.71], [69,166+h,47-h*.61],
      [76+h*.09,158+h,-17],[57,175+h,-78],[12,199,-124]], 12.5,10,15);
  }
  for(const s of [-1,1]) {
    curl([[s*36,238,-20],[s*72,208,-74],[s*80,142,-62],[s*65,93,-60],
      [s*36,83,-99],[19,132,-160],[78,184,-175]],24,20,24);
    curl([[s*37,192,69],[s*67,164,52],[s*70,122,39],[s*64,96,45],
      [s*70,68,47],[s*79,58,33]],6.9,6,9);
    locks.stroke(2,[[s*59,176,61],[s*76,159,34],[s*78,133,12],[s*80,124,-6]], 1.43,1.2);
  }
  locks.stroke(2,[[37,198,79],[22,187,91],[-23,177,91],[-63,159,66],[-78,150,19]],1.5,1.2);
  add(head,locks.surface.geometry(),hair);
}


// Two opposing whorls of coloured glass and a third of longer filaments.
// Each leaf is planted a golden angle after its predecessor. The hub is
// eccentric so the rays stream straight out of her combed-back hair.
function parasol() {
  const shade = new Leaves();
  for (const [layer, count, length, width, bend] of [
    [0,34,.452,.147,.65], [1,21,.377,.168,-.83], [2,55,.479,.009,.45],
  ]) {
    for (let i = 0; i < count; i++) {
      const a = golden*i + .38*layer;
      const seed = Math.sqrt((i+.5)/count);
      const start = .036*seed+.027;
      const end = length*(.938+.062*seed);
      shade.sheet(layer,a,layer===2?2:6,layer===2?16:24,(u,v)=>{
        const finger = Math.pow(sin(pi*(.019+.978*v)),.54);
        const w = width * (layer===2 ? .68+.78*bell((v-.974)/.024) : finger);
        const r = lerp(start,end,v) - (layer===2 ? 0 : .024*(1-u)*v**4);
        const theta = a + bend*(1-v)**1.48 + w*(u-.5);
        const pleat = (layer===2 ? .0038 : .017)*finger*sin(pi*u);
        const h = .117*(1-(r/.478)**2) + (layer===1 ? -.042 : layer===2 ? .014 : 0) + pleat;
        return [r*cos(theta)-.109*(1-v)**1.52, r*sin(theta)+.014*(1-v)**1.52, h];
      });
    }
  }
  return shade.geometry();
}

const fanMotion = /* glsl */ `
  float v = uv.y;
  float start = .15*(.5+.5*sin(code.y*5.));
  float open = smoothstep(start, .84+start, unfurl);
  float curl = (.58*(1.-open) + thought*.73 + .072*sin(.49*clock+code.y))*v;
  float k = (.13+.87*open)*(1.-.27*thought-.67*closed);
  vec2 root = vec2(-.109,.014);
  q.xy = root + k*(mat2(cos(curl),sin(curl),-sin(curl),cos(curl))*(q.xy-root));
  q.z += (.0065*sin(2.*code.y+clock*1.05-4.*v)+.009*speech*sin(8.*v-2.*clock))*v;
  q.z -= (.29*closed+.054*thought+.23*(1.-open))*v*v;
`;
const fanPaint = /* glsl */ `
  float a = mark.y;
  float u = tex.x, v = tex.y;
  float border = min(u,1.-u);
  float beam = smoothstep(.0,.32,v);
  float arc = line(border,.023);
  float trace = comb(u*5.+.11*sin(4.*v+a),.075);
  float rain = comb(v*2.15-.34*clock-a*.32,.033);
  float gliss = pow(.5+.5*cos(a-clock*.62-2.6*v),8.);
  float fan = .5+.5*cos(5.*a+7.*v);
  float facingSun = exp(-22.*dot(sun-actor,sun-actor));
  float shade = exp(-sq(length(guest.xz-actor.xz)/.137));
  vec3 ember = mix(vec3(1.,.046,.032), vec3(.61,.008,.026),.71*fan);
  vec3 c = mix(ember, honey, smoothstep(.42,.93,1.-v+.13*fan));
  float tip = line(v-.875,.008)+line(v-.912,.002);
  float incise = line(u-.52,.012)*smoothstep(.48,.83,v);
  float flare = .68*gliss + .47*facingSun + .5*speech;
  float opacity = .7+.12*fan+.12*flare;
  c *= .44+.48*sin(3.14159*u)+.31*fan+.23*flare;
  c += signal(honey)*(.22*trace+.26*rain+.17*gliss+.15*tip);
  c = mix(c, vec3(.042,.028,.177)+iris*.2*trace, .81*shade);
  if(mark.x>.5) {
    c = mix(c,signal(honey),.12+.38*v);
    opacity = .28+.22*fan;
  }
  c += signal(pearl)*((.34+.64*flare)*arc+.61*incise+.65*tip+.55*rain*trace);
  c += signal(honey)*(.16*exp(-border*15.)+.09*flare+.065*(1.-beam));
  c = mix(c,signal(c)*(.57+flare),.72*v);
  if(mark.x>1.5) {
    c = signal(mix(honey,pearl,.32+.57*rain))*(.99+.62*gliss+.83*rain);
    opacity = beam*(.49+.41*gliss+.29*rain)*smoothstep(.0,.3,unfurl);
  }
  finish(c,clamp(opacity,0.,1.));
`;

// Crepuscular rays in a hollow cone. The gap through its centre is aimed
// at the little attending light, even when she draws her hand in.
function shelter() {
  const cone = new Leaves();
  for(let i=0;i<13;i++){
    const a = golden*i;
    cone.sheet(0,a,4,9,(u,v)=> {
      const theta = a+.41*(u-.5)+.2*v;
      return [cos(theta),v,sin(theta)];
    });
  }
  return cone.geometry();
}
const shaftMotion = /* glsl */ `
  float v = uv.y;
  float r = mix(.031, .106, v) * (1.+.12*cos(5.*code.y+clock*.6));
  r = min(r, .595-length(mix(sun,guest,v).xz));
  q = mix(sun,guest+vec3(0.,-.025,0.),v)+vec3(q.x,0.,q.z)*r;
`;
const shaftPaint = /* glsl */ `
  float v = tex.y;
  float wave = pow(.5+.5*cos(3.*mark.y-.9*clock),3.);
  float strand = comb(tex.x*3.,.06);
  float end = smoothstep(0.,.095,v)*(1.-smoothstep(.56,1.,v));
  float opacity = (.027+.109*wave+.067*strand+.107*line(tex.x-.6,.02))*end;
  finish(signal(mix(honey,ice,smoothstep(.19,1.,v))), opacity*unfurl*(1.-closed));
`;


const silkMotion = /* glsl */ `
  float trailing = 1.-smoothstep(.025,1.07,q.y);
  float wind = sin(q.y*5.3+clock*1.16+.53*code.y+q.z*5.);
  q.x += trailing*(.021*wind-.072*moveX);
  q.z += trailing*(.016*cos(q.y*4.-clock*.91+q.x*6.)-.072*moveZ);
  q.y += trailing*(.011*wind+.022*closed);
`;
const silkPaint = /* glsl */ `
  float edge = pow(1.-facing,2.2);
  float soft = pow(1.-facing,.86);
  float sky = max(0.,dot(n,normalize(vec3(-.62,.53,.67))));
  float gloss = pow(max(0.,dot(n,normalize(vec3(-.53,.16,.83)))),9.);
  float incline = actor.x*.41-actor.z*.26;
  float wave = actor.y + incline + .021*sin(actor.x*9.+actor.y*8.+.63*clock);
  float shadow = .5+.5*sin(wave*25.+clock*2.55);
  float stripe = comb(wave*4.+clock*.41,.016);
  float echo = comb(wave*4.+clock*.41-.044,.008);
  float section = comb((actor.y+.091*actor.z+.018*actor.x)*85.+clock*.32,.055);
  float reflect = exp(-7.*distance(guest,actor));
  float flash = pow(.5+.5*cos(wave*12.+clock*1.6),6.);
  vec3 dusk = vec3(.003,.004,.022), blue = vec3(.027,.054,.248);
  vec3 c = dusk + blue*(.044+.23*sky+.14*shadow+.26*gloss+.25*soft);
  c += iris*(.059*section+.105*gloss)*(.39+.61*shadow);
  c += mix(iris,ice,.4)*(.061*soft+.77*edge);
  c += signal(mix(fire,honey,.53))*reflect*(.19+.5*soft);
  c *= .56+.44*smoothstep(.04,.75,shadow);
  c += mix(ice,signal(honey),.4+.4*flash) * (.55*stripe+.17*echo)*(.33+.64*sky+.32*soft);
  float opacity = .896+.09*soft;
  float u = tex.x, v = tex.y;
  if (mark.x>.5) {
    float border = min(u,1.-u);
    float hem = line(1.-v,.006)+.45*line(v-.974,.002);
    float side = line(border,.018)+.28*line(u-.095,.008);
    float sprig = pow(.5+.5*cos(mark.y*2.+5.*v-.71*clock),4.);
    float fine = comb(u*8.,.036);
    float flame = .5+.5*cos(mark.y*5.+v*6.);
    vec3 rim = mix(ice,signal(honey),flame);
    c *= .6+.46*sprig;
    c += rim*(.044*sprig+.16*sprig*fine+.37*stripe+.09*echo);
    c += signal(pearl)*(.41+.59*flame)*(.18+.82*sprig)*side;
    c += rim*((.51+.64*sprig)*hem+.22*exp(-border*17.));
    opacity = .49+.23*sky+.09*sprig+.45*side+.53*hem+.24*edge;
    if(mark.x>2.5) {
      c = mix(c,vec3(.013,.012,.061)+iris*(.05+.21*gloss+.24*edge),.57);
      c += signal(mix(fire,honey,tex.y))*(.26*sprig+.62*hem+.31*edge+.09*fine);
      opacity = .69+.19*edge+.38*hem;
    } else if(mark.x>1.5) {
      float train = 1.-smoothstep(.39,1.,v);
      c = mix(c,signal(fire)*(.41+.45*sprig+.24*gloss)+honey*.13*fine,.57*train);
      c += signal(pearl)*(.68*side+.44*hem+.18*edge);
      opacity = .23+.4*train+.41*side+.35*hem+.12*sprig;
    }
  }
  float foot = smoothstep(.012,.215,actor.y);
  c += signal(honey)*(.16*flash+.28*stripe+.21*section)*(1.-foot);
  finish(c,min(opacity,1.)*(.23+.77*foot));
`;

const goldPaint = /* glsl */ `
  float sweep = pow(.5+.5*sin(24.*actor.x+15.*actor.y+clock),4.);
  float edge = pow(1.-facing,1.7);
  vec3 c = signal(mix(fire,honey,.38+.61*tex.y))*(.57+.56*sweep+.32*edge);
  c += signal(pearl)*(.41*line(tex.y-.12,.061)+.79*line(tex.y-.92,.054)+.33*edge+.24*sweep);
  finish(c,.94);
`;
const barePaint = /* glsl */ `
  float key = max(0.,dot(n,normalize(vec3(-.64,.52,.52))));
  float edge = pow(1.-facing,2.);
  float pulse = comb((actor.y+.13*actor.z)*105.+.39*clock,.062);
  vec3 c = vec3(.128,.025,.067)+vec3(.71,.22,.071)*(.28+key*.78);
  c += signal(honey)*(.62*edge+.16*pulse+.52*exp(-15.*distance(actor,guest)));
  c += pearl*.74*pow(1.-facing,5.);
  finish(c,.94);
`;

function dress(body: Group, figure: Group, fabric: ShaderMaterial, film: ShaderMaterial, gilt: ShaderMaterial, skin: ShaderMaterial) {
  add(body, cut([[1.377,.108,.068,-.008],[1.414,.074,.056,-.014],[1.46,.046,.046,-.013],
    [1.51,.043,.044,-.006],[1.56,.047,.045,.001],[1.592,.05,.037,.004]],
    (p,a,v)=>p.z+=.003*bell((Math.abs(Math.atan2(sin(a),cos(a)))-.37-1.35*v)/.25),40),skin);
  add(body,cut([[1.01,.129,.096,-.009],[1.016,.123,.094],[1.073,.107,.084],[1.136,.108,.086],
    [1.21,.124,.095,.003],[1.294,.144,.108,.013],[1.34,.156,.102,.006],[1.38,.175,.083,-.006],
    [1.413,.162,.071,-.012],[1.436,.11,.061,-.016],[1.465,.071,.056,-.012],[1.485,.066,.057,-.01]],
  (p,a,v)=>{
    const r = .006*sin(13*a-5*v)*sin(pi*v)+.004*sin(49*v+sin(a)*6)*bell((v-.37)/.23);
    p.x+=sin(a)*r;
    p.z+=cos(a)*r;
    p.y-=.054*Math.max(0,cos(a))**4*v**7;
  },64,4),fabric);

  // Descending folds follow the bias of the raised shoulder.
  const chain = new Leaves(), veils = new Leaves();
  for(let i=0;i<3;i++) {
    chain.sheet(0,i,88,4,(u,v)=>{
      const a=turn*u;
      const r=.127+.002*cos(18*a)-.002*v-.003*i;
      return [r*sin(a),1.051+.024*i+.011*v-.018*cos(a-.66),(.102-.002*v-.003*i)*cos(a)];
    },true);
  }
  for(let i=0;i<5;i++) {
    const wrap = (u:number,v:number):Point => {
      const a=turn*u+pi;
      const front=Math.max(0,cos(a)), back=Math.max(0,-cos(a));
      const d=.011*i+.042*v;
      const radius=.19+.003*i+.015*v;
      const y=1.429+.027*cos(a-1.5)-.132*front**2-.037*back-d;
      const reach=.099+.008*i+.041*v+.025*front;
      return [radius*sin(a),y,-.008+reach*cos(a)];
    };
    veils.sheet(3,i,78,5,wrap);
    if(i===0 || i===4) chain.sheet(0,i,78,2,(u,v)=>wrap(u,.95+.063*v));
  }
  // A clasp over the raised shoulder extends the sun's spokes across the stole.
  for(let i=0;i<13;i++){
    const a=golden*i;
    chain.sheet(0,a,4,9,(u,v)=>{
      const t=a+.09*sin(3*v)+(u-.5)*.32;
      const r=.002+(.023+.01*cos(a*3))*v;
      return [.15+r*cos(t),1.378+r*sin(t),.137+.009*sin(pi*v)-r*(.44*cos(t)+.31*sin(t))];
    });
  }
  // The seam of the standing collar curves away below the chin.
  chain.sheet(0,0,60,3,(u,v)=>{
    const a=turn*u;
    return [.067*sin(a),1.473+.013*v-.054*Math.max(0,cos(a))**4,-.01+.059*cos(a)];
  },true);
  // Twin ends of the stole billow free behind her left arm.
  for(let i=0;i<3;i++) {
    veils.sheet(2,i*2.4,9,39,(u,v)=>{
      const a=2.1*v+2.5*u+.42*i;
      const wind=sin(pi*v);
      return [-.104-.068*v-.057*wind+.045*sin(5*v+i*.4)*v+(.037+.062*wind)*cos(a),
        1.399-(.91+.112*i)*v+.04*sin(u*pi)-.036*u,
        -.064-.137*wind+(.038+.078*wind)*sin(a)-.014*i];
    });
  }
  add(body,veils.geometry(),film).renderOrder=1;
  add(body,chain.geometry(),gilt).renderOrder=2;

  // The shaded core and the independently hanging outer ribbons separate
  // below the knee. Looking between them reveals the rear of the projection.
  const flutes = new Leaves();
  const fall = (a:number,v:number,extra:number):Point => {
    const r=.116+.049*smoothstep(v,.0,.19)+.111*v**3-.021*bell((v-.51)/.18)
      +(.008+.013*v)*cos(11*a-1.8*v)+extra;
    const theta=a+.62*v+.21*sin(5*v);
    return [r*sin(theta)-.022*sin(5*v),1.066-.987*v,
      -.018-.064*v*v+(.765*r+.015*v)*cos(theta)];
  };
  flutes.sheet(0,0,86,32,(u,v)=>fall(turn*u,v*.956,-.013),true);
  for(let i=0;i<21;i++){
    const a=i*turn/21;
    flutes.sheet(1,a,8,35,(u,v)=>{
      const offset=(u-.5)*(.33-.085*v);
      const length=.95+.052*cos(3*a)+.026*sin(a*7)-.024*(2*u-1)**2;
      const d=.008+.009*sin(u*pi)+v*v*(.035+.042*sin(5*a+2*v));
      const p=fall(a+offset, v*length,d);
      p[1]-=.024*sin(a)*v;
      return p;
    });
  }
  add(figure,flutes.geometry(),film).renderOrder=1;
}


// Wrist-driven two-link reach. The fingers remain cupped towards the light
// as the elbow follows the shoulder down and back.
function arm(body: Group, side: number, fabric: ShaderMaterial, skin: ShaderMaterial, gilt: ShaderMaterial) {
  const upper = add(body,cut([[-.148,.009,.01],[-.093,.048,.046],[.034,.061,.064],
    [.31,.056,.058],[.75,.044,.047],[.934,.043,.041],[1.044,.033,.033],[1.1,.01,.01]],
  (p,a,v)=>{const d=.003*cos(a*9+4*v);p.x+=d*sin(a);p.z+=d*cos(a);},32),fabric);
  const lower = add(body,cut([[-.117,.009,.01],[-.06,.034,.035],[.03,.04,.041],
    [.24,.042,.039],[.53,.035,.032],[.86,.025,.023],[1,.024,.02],[1.035,.014,.013]],undefined,28),skin);
  const glove = add(body,cut([[-.163,0,0],[-.12,.036,.036],[-.055,.047,.046],[.17,.049,.047],
    [.4,.045,.042],[.77,.031,.029],[.804,.03,.028]],(p,a,v)=>p.y+=.036*cos(a*2)*v**4,28),fabric);
  const bracelet = add(body,cut([[.765,.032,.031],[.818,.031,.029],[.873,.029,.027]],
    (p,a)=>{p.y+=.036*cos(a*2);},28,2),gilt);
  const hand = new Group();
  body.add(hand);
  add(hand, cut([[-.017,.019,.014],[.006,.026,.019],[.042,.038,.016,.003],
    [.068,.037,.013,.004],[.08,.032,.009,.005],[.084,.01,.003,.005]],
  (p,a,v)=>p.z+=.007*v*sin(a)**2,20,2),skin);
  for(let i=0;i<4;i++){
    const x = side*(i-1.5)*.0174;
    const f=add(hand,cut([[-.009,.008,.0075],[.005,.0088,.0082],[.031,.0078,.0078,.003],
      [.051,.0068,.007,.009],[.069,.0057,.0058,.018+.002*i],[.074,.001,.001,.024+.002*i]],
    undefined,10,2),skin,x,.075-.003*i,.004+.002*i);
    f.rotation.z=-3.2*x;
    f.scale.y=[1,1.1,1.015,.82][i];
  }
  const thumb=add(hand,cut([[0,.014,.012],[.022,.014,.011,.009],[.047,.01,.009,.021],
    [.064,.008,.008,.033],[.071,.001,.001,.039]],undefined,12,2),skin,-side*.021,.017,.0);
  thumb.rotation.z=side*.52;

  const from = new Vector3(.151*side,1.382,-.013), elbow = new Vector3();
  const delta = new Vector3(), pole = new Vector3(), axis = new Vector3(0,1,0);
  const wrist = new Vector3(), forward = new Vector3(), normal = new Vector3(), across = new Vector3();
  const basis = new Matrix4();
  const cuff = [glove,bracelet];
  return (palm: Vector3, x:number,y:number,z:number, lift:number) => {
    forward.set(x,y,z).normalize();
    wrist.copy(palm).addScaledVector(forward,-.055);
    delta.subVectors(wrist,from);
    const d=delta.length();
    delta.normalize();
    pole.set(side*.63,-1,-.66);
    pole.addScaledVector(delta,-pole.dot(delta)).normalize();
    const h=.5*(d+(.281**2-.249**2)/d);
    elbow.copy(from).addScaledVector(delta,h).addScaledVector(pole,Math.sqrt(Math.max(0,.281**2-h*h)));
    delta.subVectors(elbow,from);
    upper.position.copy(from);
    upper.scale.y=delta.length();
    upper.quaternion.setFromUnitVectors(axis,delta.normalize());
    delta.subVectors(wrist,elbow);
    lower.position.copy(elbow);
    lower.scale.y=delta.length();
    lower.quaternion.setFromUnitVectors(axis,delta.normalize());
    for(const piece of cuff) {
      piece.position.copy(elbow);
      piece.scale.y=lower.scale.y;
      piece.quaternion.copy(lower.quaternion);
    }
    hand.position.copy(wrist);
    normal.set(-side*(1-lift),lift,-.32*(1-lift));
    across.crossVectors(forward,normal).normalize();
    normal.crossVectors(across,forward);
    hand.quaternion.setFromRotationMatrix(basis.makeBasis(across,forward,normal));
  };
}

// The sun carries a spiral of flares. The smaller pearl below it wears the
// tilted meridian of the attendants in the hall.
function corona() {
  const flame = new Leaves();
  for(let i=0;i<21;i++){
    const a=i*golden;
    flame.sheet(1,a,3,6,(u,v)=>{
      const theta = a + .24*v + (u-.5)*.118*(1-.93*v);
      const r = .032 + (.016+.016*(i%5)/4)*v;
      return [r*cos(theta),r*sin(theta),.006*sin(4*a+v*2)];
    });
  }
  return flame.geometry();
}
const lightPaint = /* glsl */ `
  float edge = pow(1.-facing,1.4);
  float f = .5+.5*sin(mark.y*3.-clock*1.32);
  vec3 c = signal(mix(pearl,honey,.13+.87*edge));
  float a = 1.;
  if(mark.x<.5) {
    float hot = pow(max(0.,dot(n,normalize(vec3(-.6,.51,.8)))),7.);
    c = signal(mix(.42*fire,pearl,.33+.64*edge))+.46*pearl+hot;
    c += honey*.27*comb(tex.y*9.+.5*clock,.054);
  } else if(mark.x<1.5) {
    a=(1.-tex.y)*(.44+.56*f);
  } else if(mark.x<2.5) {
    c = signal(ice)*(.47+.59*edge)+pearl*pow(max(0.,dot(n,normalize(vec3(-.52,.4,.8)))),6.);
  } else {
    c = signal(ice);
  }
  finish(c,a);
`;


export function create(): Candidate {
  const root = new Group(), stage = new Group(), figure = new Group(), body = new Group(), head = new Group();
  const crown = new Group(), sun = new Group(), guest = new Group();
  root.add(stage);
  stage.add(figure,crown,sun,guest);
  figure.add(body);
  body.add(head);
  head.position.set(0,1.481,.006);
  const uniforms = {
    clock:{ value:0 }, night:{ value:0 }, high:{ value:2 }, speech:{ value:0 },
    request:{ value:0 }, confirm:{ value:0 }, closed:{ value:0 }, unfurl:{ value:1 },
    thought:{ value:0 }, blink:{ value:0 }, moveX:{ value:0 }, moveZ:{ value:0 },
    sun:{ value:sun.position }, guest:{ value:guest.position }, toLocal:{ value:new Matrix4() },
  };
  function ink(fragment: string, deform = '', write = true, kind?: number) {
    const mat = new ShaderMaterial({
      side: DoubleSide, transparent:true, depthWrite:write, uniforms,
      vertexShader:common+`
        ${kind===undefined ? 'attribute vec2 code;' : 'const vec2 code=vec2('+kind.toFixed(1)+',0.);'}
        void main(){
          vec3 q = position;
          ${deform}
          vec4 view = modelViewMatrix*vec4(q,1.);
          local = q;
          actor = (toLocal*modelMatrix*vec4(q,1.)).xyz;
          nrm = normalMatrix*normal;
          eye = -view.xyz;
          tex = uv;
          mark = code;
          gl_Position = projectionMatrix*view;
        }`,
      fragmentShader: common+paint+`
        void main(){
          vec3 n = normalize(nrm);
          vec3 dir = normalize(eye);
          if(dot(n,dir)<0.) n = -n;
          float facing = clamp(dot(n,dir),0.,1.);
          ${fragment}
        }`,
    });
    mat.forceSinglePass = true;
    return mat;
  }
  // Radial scatter is confined to the actual emitters. All silhouettes
  // and all the strokes on the fabric are true depth-tested surfaces.
  const glowPlane = new PlaneGeometry(1,1);
  function halo(parent: Group, size: number, color: string, opacity: number) {
    const mat = new ShaderMaterial({
      uniforms:{...uniforms,amount:{value:opacity}}, transparent:true, depthWrite:false, blending:AdditiveBlending,
      vertexShader:`
        varying vec2 p;
        void main(){
          p=uv-.5;
          vec4 centre=modelViewMatrix*vec4(0.,0.,0.,1.);
          centre.xy+=position.xy*length(modelViewMatrix[0].xyz);
          gl_Position=projectionMatrix*centre;
        }`,
      fragmentShader:`
        varying vec2 p;
        uniform float amount, confirm, request;
        void main(){
          float q=dot(p,p);
          vec3 c=mix(mix(${color},vec3(1.,.53,.13),request),vec3(.24,1.,.63),confirm);
          gl_FragColor=vec4(c,amount*(.28*exp(-22.*q)+.84*exp(-112.*q)));
        }`,
    });
    const halo=new Mesh(glowPlane,mat);
    parent.add(halo);
    halo.renderOrder=5;
    halo.scale.setScalar(size);
    return halo;
  }
  const fabric = ink(silkPaint,'',true,0);
  const skin = ink(barePaint,'',true,0);
  const gilt = ink(goldPaint);
  const film = ink(silkPaint,silkMotion,false);
  const face = ink(facePaint,`
    float u = abs(q.x);
    if(q.z>.04 && q.y<.15 && q.y>.115){
      float lid = (1.-smoothstep(.013,.022,abs(u-.032)));
      float centre = .1316 + .13*(u-.032);
      q.y -= (q.y-centre)*blink*lid*(1.-smoothstep(.005,.011,abs(q.y-centre)))*.92;
    }
    if(q.z>.052 && q.y<.097){
      float jaw=exp(-pow(abs(q.x)/.025,2.)-pow(abs(q.y-.076)/.016,2.));
      q.y-=.004*speech*jaw;
    }
  `);
  visage(head,face,ink(hairPaint));
  dress(body,figure,fabric,film,gilt,skin);
  const offer=arm(body,1,fabric,skin,ink(goldPaint,'',true,0));
  const rest=arm(body,-1,fabric,skin,ink(goldPaint,'',true,0));
  const shade=add(crown,parasol(),ink(fanPaint,fanMotion,false));
  shade.scale.z=-1;
  shade.renderOrder=2;
  const coneMat=ink(shaftPaint,shaftMotion,false);
  coneMat.blending=AdditiveBlending;
  const cone=add(stage,shelter(),coneMat);
  cone.frustumCulled=false;
  cone.renderOrder=3;
  const sunCore=add(sun,new SphereGeometry(.037,36,20),ink(lightPaint,'',true,0));
  const flares=add(sun,corona(),ink(lightPaint,'',false));
  flares.renderOrder=4;
  const rays=halo(sun,.36,'vec3(1.,.53,.16)',.95);
  const light=halo(guest,.19,'vec3(.31,.68,1.)',.95);
  const ember=halo(crown,.82,'vec3(1.,.27,.076)',.45);
  ember.position.set(-.05,-.02,-.083);
  const pool=halo(figure,.67,'vec3(.16,.34,.97)',.48);
  pool.position.set(0,.2,-.05);
  const orbit = new Leaves();
  orbit.sheet(3,0,56,6,(u,v)=>{
    const r=.047+.0017*cos(turn*v);
    return [r*cos(turn*u),r*sin(turn*u),.0017*sin(turn*v)];
  },true);
  const meridian = add(guest,orbit.geometry(),ink(lightPaint));
  add(guest,new SphereGeometry(.0205,22,14),ink(lightPaint,'',true,2));
  const placed = new Matrix4();
  const local = () => {
    if (placed.equals(stage.matrixWorld)) return;
    placed.copy(stage.matrixWorld);
    uniforms.toLocal.value.copy(placed).invert();
  };
  stage.traverse(node=>{node.onBeforeRender=local;});

  const palm = new Vector3(), left = new Vector3();
  let driftX=0, driftZ=0;
  return {root,update(f:Frame) {
    const w=f.weight, talk=w.speaking, listen=w.listening, think=w.thinking;
    const yes=w.approved, wait=w['needs-you'], away=w.unbound;
    const t=f.reduced ? 0 : f.time, beat=f.reduced ? 0 : f.beat;
    const yaw=f.reduced ? 0 : f.look.yaw, pitch=f.reduced ? 0 : f.look.pitch;
    const voice=f.reduced ? .56*talk : f.voice;
    const breath=sin(1.39*t+.2), swish=sin(.65*t);
    const open=smoothstep(f.presence,.24,.97);
    const present=smoothstep(f.presence,0,.59);
    const swell=1-away;
    const nod=beat*yes;
    const gain=f.reduced || f.dt<=0 ? 1 : 1-Math.exp(-8*f.dt);
    driftX=lerp(driftX,f.reduced ? 0 : MathUtils.clamp(f.travel.x,-.75,.75),gain);
    driftZ=lerp(driftZ,f.reduced ? 0 : MathUtils.clamp(f.travel.z,-.75,.75),gain);
    uniforms.clock.value=t;
    uniforms.night.value=f.night;
    uniforms.high.value=2*present;
    uniforms.speech.value=voice;
    uniforms.request.value=wait;
    uniforms.confirm.value=yes;
    uniforms.unfurl.value=open;
    uniforms.closed.value=away;
    uniforms.thought.value=think;
    uniforms.blink.value=f.reduced ? 0 : bell(((t%4.92)-3.97)/.095);
    uniforms.moveX.value=driftX;
    uniforms.moveZ.value=driftZ;
    root.visible=f.presence>0;
    stage.rotation.y=-.26*(1-present)-2.56*away+.027*swish;
    figure.position.set(-.094+.01*swish,.009+.006*breath-.01*nod,0);
    body.rotation.set(.065*listen+.028*think+.05*nod+.036*driftZ,
      .045+.107*think-.16*wait+.17*listen*yaw+.024*breath,
      .021+.014*breath-.051*listen+.025*wait-.051*driftX,'YXZ');
    body.position.set(1.04*sin(body.rotation.z),0,-1.04*sin(body.rotation.x));
    const attention=.18*w.idle+.81*listen+.63*talk+.49*wait+.44*yes;
    head.rotation.set(.027+.12*w.idle+.32*think-.047*voice+.19*nod+.09*away+attention*pitch,
      .4*w.idle+.47*think+.13*talk+.21*yes+.105*wait+.056*swish+attention*yaw,
      -.125*listen+.062*think+.022*breath-.046*wait,'YXZ');

    // Keep the agent directly above her palm through the entire reach.
    palm.set(.402+.017*swish-.088*listen-.138*think+.023*wait+.034*yes-.17*away,
      1.11+.015*breath+.048*listen+.158*think+.048*talk+.054*voice+.057*wait+.06*yes+.048*nod-.257*away,
      .171+.044*listen+.069*think+.047*talk+.124*wait-.123*away);
    left.set(-.211+.115*w.idle+.173*think+.073*listen+.194*yes+.156*wait+.098*talk,
      .831+.227*w.idle+.51*think+.636*listen+.426*yes+.302*wait+.253*talk+.067*voice+.012*breath,
      .051+.127*w.idle+.153*think+.007*listen+.136*yes+.128*wait+.156*talk);
    offer(palm,.92-.39*wait-.49*away,.087+voice*.16+.18*wait-.96*away,.41+.52*wait+.28*think,1-away);
    rest(left,.94-.85*listen-.84*away-.69*think,-.29+.54*yes+1.25*listen+1.13*think-.68*away,
      .14+.14*talk-.64*think-.29*listen,.16+.22*talk);
    body.updateMatrix();
    guest.position.copy(palm).applyMatrix4(body.matrix).add(figure.position);
    guest.position.y+=.112+.014*sin(1.72*t)+.026*yes;
    guest.scale.setScalar(Math.max(.001,open*swell*(1+.17*wait+.31*yes+.16*voice+.2*beat)));
    meridian.rotation.set(.91+.16*swish,.21+sin(t*.52)*.41,.68*t);

    crown.position.set(.034-.039*think+.009*swish-.069*away,
      1.544+.006*breath+.031*listen-.048*think+.036*yes-.052*wait-.054*away,-.075+.012*breath);
    crown.rotation.set(1.066+.164*listen-.26*think+.13*yes-.067*wait-.023*swish,
      .047*sin(t*.39),-.262+.048*sin(.53*t)+.178*listen-.136*wait+.093*think+.13*away,'ZXY');
    shade.rotation.z=.11*sin(.48*t)+.14*think+.08*yes;
    // The small sun slides above the outer ribs. At a request it comes
    // down from the rim to just above the cool pool of shade.
    const angle=.61+.49*sin(.53*t-1.08)+.14*listen+.21*think;
    const r=.416-.103*think+.008*yes;
    sun.position.set(r*cos(angle),r*sin(angle),-.091-.012*voice);
    sun.position.applyQuaternion(crown.quaternion).add(crown.position);
    sun.position.y=Math.min(1.749,sun.position.y);
    sun.position.x=lerp(sun.position.x,guest.position.x,.93*wait);
    sun.position.z=lerp(sun.position.z,guest.position.z,.93*wait);
    sun.position.y=lerp(sun.position.y,guest.position.y+.132+.011*breath,wait);
    sun.scale.setScalar(Math.max(.001,swell*open*(1+.19*voice+.12*yes+.09*beat)));
    sunCore.rotation.z=.43*t;
    flares.rotation.z=-.25*t;
    rays.material.uniforms.amount.value=.78+.32*voice+.16*beat;
    light.material.uniforms.amount.value=.74+.21*swish+.23*yes;
    pool.material.uniforms.amount.value=.41*present;
    ember.material.uniforms.amount.value=.42*open*swell;
  }};
}
