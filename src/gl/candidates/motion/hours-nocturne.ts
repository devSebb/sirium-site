import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group,
  InstancedBufferAttribute, InstancedMesh, MathUtils, Matrix4, Mesh, PlaneGeometry, Quaternion,
  ShaderMaterial, Vector2, Vector3, type BufferAttribute,
} from 'three';
import { glow, MOODS, TONE, type Candidate, type Mood } from '../kit';
import { Engraving, Hair, Shade, type Point } from './etch';
import { add, bell, cos, cut, limit, pi, sin } from './form';
import { ink } from './instrument';
import { sculpt } from './sculpt';

/**
 * Nocturne. A broad, unhurried host in black obsidian, walking through oblique light.
 *
 * Two pieces of architecture do the work. `court` is a sunlit arcade evaluated along the
 * mirror direction of every polished surface, so it slides over his cheek, lapel and forearm
 * as he or the viewer turns. `gobo` is the same arcade as a shadow: one projection along the
 * sun, shared by the floor and his clothes, so the light climbs from the stone onto the cloth.
 */
const architecture = /* glsl */ `
  uniform float clock, slide, turn, sweep, mintLevel, leaf;
  const vec3 SUN = vec3(-.661,.621,.421);
  float hash(vec2 p) { return fract(sin(dot(p,vec2(41.7,289.3)))*9143.27); }
  float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
  }
  float arch(vec2 p, float half_, float spring) {
    return p.y>spring ? half_-length(vec2(p.x,p.y-spring)) : half_-abs(p.x);
  }
  float gobo(vec3 p) {
    vec2 q=p.xz-SUN.xz/SUN.y*p.y;
    vec2 d=normalize(SUN.xz);
    float v=dot(q,d), u=dot(q,vec2(-d.y,d.x))+slide;
    float x=mod(u,.30)-.15;
    float y=mod(-v+.36,.82);
    float a=arch(vec2(x,y),.108,.50);
    float pane=smoothstep(-.012,.014,a)*smoothstep(.03,.06,y);
    float shade=noise(vec2(u*1.7,v)*26.+vec2(.5*sin(clock*.8),.4*cos(clock*.63)));
    return pane*(1.-.20*leaf*smoothstep(.30,.90,shade));
  }
  // Follow a mirror ray to a round colonnade 3.4 metres away.
  vec3 court(vec3 r) {
    float slope=r.y/max(length(r.xz),.06);
    float h=1.28+3.4*slope;
    float az=atan(r.x,r.z)+turn;
    float cell=az*15./6.2831853;
    float x=(fract(cell)-.5)*1.42;
    float aa=clamp(fwidth(h)*.8,.018,.16);
    vec3 dusk=mix(vec3(.62,.37,.17),vec3(.035,.045,.075),smoothstep(2.6,4.6,h));
    float a=arch(vec2(x,h),.50,1.58);
    float inner=arch(vec2(x+.16,h-.03),.48,1.56);
    float open=smoothstep(-aa,aa,a);
    float deep=smoothstep(-aa,aa,inner);
    float course=.93+.07*sin(h*31.)*smoothstep(.12,.03,aa);
    vec3 wall=vec3(.98,.55,.22)*(.38+.46*smoothstep(0.,2.4,h))*course;
    wall*=1.-.52*smoothstep(-.04,.04,h-1.95-.55*x)*smoothstep(2.62,2.5,h);
    vec3 jamb=vec3(1.18,.80,.42);
    vec3 gallery=mix(vec3(.15,.055,.016),vec3(.010,.005,.004),smoothstep(.1,1.9,h));
    vec3 c=mix(wall,mix(jamb,gallery,deep),open);
    c=mix(c,vec3(1.25,.95,.60),smoothstep(aa,0.,abs(h-2.58)-.045));
    c=mix(c,dusk,smoothstep(2.70-aa,2.70+aa,h));
    // Long bars of sun cross the floor from between the piers.
    float reach=clamp(-1.28/min(slope,-.02),0.,3.4);
    float bar=smoothstep(.10,.22,abs(fract(cell+reach*.31)-.5));
    vec3 ground=mix(vec3(.13,.065,.030),vec3(1.05,.66,.31),bar*smoothstep(.4,2.7,reach));
    c=mix(ground,c,smoothstep(-aa,aa,h));
    // A spreading tree in each quarter of the court. Its leaves are never quite still.
    float t=(fract(cell/5.+.31)-.5)*7.1;
    float trunk=smoothstep(.02,-.02,abs(t+.05*sin(h*3.))-.045-.06*bell_(h,.0,.35))*smoothstep(0.,.05,h)*smoothstep(2.,1.7,h);
    vec2 crown=vec2(t/1.02,(h-2.02)/.66);
    float bough=1.-dot(crown,crown)+.95*(noise(vec2(t,h)*5.2+vec2(.22*sin(clock*1.15+h*2.),.13*cos(clock*.9+t*3.)))-.46);
    float canopy=smoothstep(.02,.02+aa*2.2,bough);
    vec3 leaves=mix(vec3(.055,.075,.018),vec3(.64,.50,.13),smoothstep(.36,.76,noise(vec2(t,h)*9.+clock*.12)+.24*crown.y));
    c=mix(c,vec3(.050,.024,.012),trunk);
    c=mix(c,leaves,canopy);
    float glint=mod(az-sweep+3.14159,6.2831853)-3.14159;
    c+=vec3(.20,1.,.60)*mintLevel*1.6*exp(-glint*glint*5.);
    return c;
  }
`.replace('float hash', 'float bell_(float x,float c,float w){float d=(x-c)/w;return exp(-d*d);}\n  float hash');

const vertexShader = /* glsl */ `
  uniform mat4 toRoot;
  varying vec3 local, rig, normalR, normalV, smoothV, eye;
  varying vec2 grid;
  #ifdef FACE
    attribute vec3 pattern;
    attribute float exposure;
    varying vec2 code;
    varying float sky;
  #endif
  #ifdef CURL
    attribute vec2 strand;
    varying vec2 fibre;
  #endif
  void main() {
    vec4 q=vec4(position,1.);
    vec3 n=normal;
    #ifdef USE_INSTANCING
      q=instanceMatrix*q;
      n=mat3(instanceMatrix)*n;
    #endif
    #ifdef CURL
      fibre=strand;
    #endif
    local=q.xyz;
    grid=uv;
    vec3 broad=n;
    #ifdef PLAIN
      // The rolled facing keeps one calm picture instead of a hundred slivers.
      vec3 calm=normalize(vec3(sign(position.x)*.62,.22,.76));
      broad=normalize(mix(normalize(n)*(dot(n,calm)<0.?-1.:1.),calm,.62));
    #endif
    #ifdef FACE
      code=pattern.xy;
      sky=exposure;
      // The image rides on the large planes of the head, not on every pore of the relief.
      broad=normalize((position-vec3(0.,.112,-.004))/vec3(.0058,.0135,.0075));
      vec3 cheekbone=normalize(vec3(sign(position.x)*.72,.04,.66));
      broad=normalize(mix(broad,cheekbone,.44*smoothstep(.012,.036,abs(position.x))*smoothstep(-.02,.03,position.z)));
    #endif
    rig=(toRoot*modelMatrix*q).xyz;
    normalR=mat3(toRoot*modelMatrix)*n;
    normalV=normalMatrix*n;
    smoothV=normalMatrix*broad;
    vec4 p=modelViewMatrix*q;
    eye=-p.xyz;
    gl_Position=projectionMatrix*p;
  }`;

const fragmentShader = /* glsl */ `
  varying vec3 local, rig, normalR, normalV, smoothV, eye;
  varying vec2 grid;
  uniform vec3 tint;
  uniform float wipe, dusk, voice, gather, wait, focus, order;
  uniform vec2 gaze;
  #ifdef FACE
    varying vec2 code;
    varying float sky;
  #endif
  #ifdef CURL
    varying vec2 fibre;
  #endif
  ${architecture}
  float contour(float s) {
    float fw=max(.001,fwidth(s));
    float t=abs(fract(s+.5)-.5);
    float w=sqrt(.0022+.22*fw*fw);
    return mix(.047/w*exp(-t*t/(w*w))+.045*exp(-t*t*30.),.055,smoothstep(.22,.62,fw));
  }
  void main() {
    float front=wipe-dot(rig,vec3(.17,.90,.10));
    if (front<0.) discard;
    vec3 v=normalize(eye), n=normalize(normalV), b=normalize(smoothV), nr=normalize(normalR);
    if (dot(n,v)<0.) { n=-n; nr=-nr; }
    if (dot(b,v)<0.) b=-b;
    float facing=clamp(dot(n,v),0.,1.);
    float rim=pow(1.-facing,3.2);
    float lit=gobo(rig);
    float sun=max(0.,dot(nr,SUN));
    float fill=max(0.,dot(n,normalize(vec3(.46,.36,.72))));
    float side=max(0.,dot(n,normalize(vec3(-.83,.42,.12))));
    float bounce=max(0.,-nr.y)*smoothstep(1.3,0.,rig.y);
    vec3 honey=vec3(1.,.60,.22), pearl=vec3(1.,.84,.56);
    vec3 c;

  #ifdef CLOTH
    float fw=fwidth(local.y)*1000.;
    float twill=sin(local.y*2100.+atan(local.x,local.z+.0001)*150.);
    float slub=noise(vec2(atan(local.x,local.z+.0001)*38.,local.y*420.));
    float weave=mix(1.,.84+.13*twill+.22*slub,smoothstep(2.2,.5,fw));
    #ifdef SHIRT
      // Open to the breastbone. The turned revers cover the edge of the cut.
      if (local.z>0. && local.y>1.276 && abs(local.x)<(local.y-1.276)*.40+.001) discard;
      float under=smoothstep(.115,.19,abs(local.x))*smoothstep(1.41,1.29,local.y);
      weave*=1.-.26*under;
      float placket=exp(-pow((local.x-.016)/.0012,2.))*step(0.,local.z);
      weave*=1.-.4*placket;
    #endif
    c=tint*weave*(.10+.30*fill*fill+.30*side*side+.20*bounce+1.65*sun*lit);
    c+=honey*(.20*rim*(.35+side+.5*dusk)+.045*side*side);
  #endif

  #ifdef CURL
    float coil=.5+.5*sin(grid.x*6.2831853);
    vec3 root=mix(vec3(.008,.0045,.003),vec3(.13,.112,.098),fibre.x);
    c=root*(.30+.55*fill+.35*coil);
    c+=mix(honey,pearl,.35+.5*fibre.x)*(0.28*pow(side,3.)+.15*rim*(.12+side)+.035*pow(fill,9.)+.13*sun*sun*lit)*(.22+.78*fibre.y);
  #endif

  #ifdef MIRROR
    vec3 rv=reflect(-v,b);
    #ifdef PLAIN
      rv=normalize(vec3(rv.x,(rv.y-.42)*1.5+.10,rv.z));
    #endif
    #ifdef FACE
      rv=normalize(vec3(rv.x,rv.y*2.5+.20,rv.z));
    #endif
    vec3 scene=court((vec4(rv,0.)*viewMatrix).xyz);
    // The hall behind the viewer is dark, and the picture falls away towards zenith and floor.
    float window=.16+.84*smoothstep(.97,.42,rv.z);
    window*=exp(-pow(abs(rv.y)*1.25,4.));
    scene=mix(vec3(dot(scene,vec3(.33))),scene,.35+.65*focus)*window*focus;
    vec3 gloss=reflect(-v,n);
    float hot=pow(max(0.,dot(gloss,normalize(vec3(-.62,.56,.55)))),46.);
    float soft=pow(max(0.,dot(gloss,normalize(vec3(-.74,.34,.35)))),7.);
    float strip=smoothstep(.75,.86,gloss.x)*smoothstep(.6,.1,abs(gloss.y));
    float fresnel=.05+.95*pow(1.-facing,4.);
    vec3 glass=tint*(.18+.45*fill+.4*sun*lit);
    float image=.07;
    float threads=0.;
    vec3 p=local*1000.;
    #ifdef LINES
      threads=contour((p.y-.42*p.z+2.2*sin(p.x*.06+p.y*.021)+1.3*sin(p.z*.09+p.y*.04))/6.2);
      threads*=.075+.42*side*side+.30*rim+.22*sun*lit+.04*fill;
      threads*=1.+.9*voice*exp(-pow((fract(p.y*.006-clock*.7)-.5)*5.,2.));
    #endif
    #ifdef PLAIN
      image=.36;
    #endif
    #ifdef LEATHER
      image=.12;
    #endif
    #ifdef FACE
      float ang=atan(abs(p.x),p.z+10.);
      float cheekLine=61.+48.*smoothstep(.58,1.42,ang);
      vec2 lipP=vec2(p.x/27.,(p.y-73.)/8.5);
      float lips=exp(-dot(lipP,lipP)*1.35)*smoothstep(50.,72.,p.z);
      float beard=smoothstep(cheekLine+7.,cheekLine-5.,p.y)*smoothstep(-34.,-12.,p.z);
      float lipHair=bell_(p.y,86.,5.5)*smoothstep(32.,24.,abs(p.x))*smoothstep(50.,72.,p.z);
      beard=max(beard*(1.-lips),lipHair);
      float fade=smoothstep(128.,190.,p.y+.16*p.z)*smoothstep(58.,34.,p.z);
      vec2 socketP=vec2(abs(p.x)-33.,p.y-134.)/vec2(21.,11.);
      float socket=exp(-dot(socketP,socketP))*smoothstep(30.,60.,p.z);
      vec2 cheekP=vec2((abs(p.x)-54.)/23.,(p.y-106.-.16*(abs(p.x)-54.))/20.);
      float cheek=exp(-pow(dot(cheekP,cheekP),1.7))*smoothstep(-14.,18.,p.z);
      float temple=bell_(p.y,176.,20.)*smoothstep(18.,46.,abs(p.x))*smoothstep(20.,50.,p.z);
      image=(.012+.26*cheek+.05*temple)*(1.-.9*socket)*(1.-beard)*(1.-fade);
      float pull=gather*bell_(p.y,140.,24.);
      float field=(p.y+.17*p.z+.022*p.x+.9*sin(p.z*.078)-pull*7.*sin((p.y-140.)*.09))/5.4;
      threads=contour(field)*(.070+.46*side*side+.26*rim+.20*sun*lit+.045*fill);
      threads*=(1.+3.1*pull)*(1.-.62*cheek*focus)*(1.-.42*socket)*(1.-.45*lips);
      float wave=exp(-pow((fract(ang*.52-clock*.85)-.5)*4.2,2.));
      threads*=1.+voice*3.6*wave*smoothstep(108.,72.,p.y);
      float open=.42+.58*smoothstep(.18,1.,sky);
      glass*=open;
      glass+=vec3(.155,.067,.039)*(.45+.43*fill+.48*sun+.32*cheek)*(1.-.48*socket);
      glass+=tint*lips*vec3(1.9,.85,.62)*(.5+fill);
      hot*=open;
      soft*=open;
      float pore=hash(floor(vec2(ang*150.,p.y*1.15)));
      float crop=max(beard*.92,fade*.95);
      threads=mix(threads,.34*pore*pore*pore*(.3+side+fill*.5),crop);
      glass=mix(glass,vec3(.010,.006,.004)*(1.+fill),crop);
      hot*=1.-.85*crop;
      soft*=1.-.7*crop;
    #endif
    c=glass+scene*image*(.66+fresnel);
    c+=honey*threads*.86;
    c+=pearl*(.34*hot+.008*strip)+honey*(.022*soft+.50*rim*(.22+.95*side)+.008*fresnel);
    #ifdef FACE
      if (code.x>.5 && code.x<3.5) c=vec3(.006,.0035,.0025)*(1.+fill)+honey*(.018*side+.03*rim);
      if (code.x>5.5) {
        // A seated eye: ivory in shade, brown iris, one window for a catchlight.
        vec2 e=(grid-vec2(.5,.52))*vec2(30.,8.2)-gaze*vec2(4.4,2.9);
        float r=length(e);
        float white=smoothstep(.5,.26,abs(grid.x-.5));
        c=vec3(.40,.30,.215)*(.48+.52*fill+.22*side)*(.35+.65*white);
        c*=.55+.45*smoothstep(1.,.62,grid.y);
        vec3 iris=mix(vec3(.13,.060,.020),vec3(.030,.013,.006),smoothstep(2.2,4.7,r));
        iris*=.8+.35*sin(atan(e.y,e.x)*23.)*smoothstep(1.5,3.,r);
        iris+=vec3(.15,.080,.026)*smoothstep(.4,-2.6,e.y)*smoothstep(4.6,2.6,r);
        c=mix(c,iris,smoothstep(5.05,4.55,r));
        c=mix(c,vec3(.004,.002,.002),smoothstep(2.15,1.75,r));
        c+=pearl*1.1*smoothstep(1.02,.55,length((e-vec2(-1.55,1.25))*vec2(1.,.82)));
      }
    #endif
    #ifdef PANE
      float edge=min(1.-abs(grid.x*2.-1.),min(grid.y,1.-grid.y)*2.);
      float lead=smoothstep(.10,.02,edge);
      c=scene*vec3(1.35,.86,.34)*1.25+vec3(.20,.095,.018);
      c+=vec3(1.,.62,.19)*(lead*.9+rim*.8+.35*hot)*(.82+.18*sin(clock*2.6));
    #endif
  #endif
    c+=vec3(.20,1.,.60)*mintLevel*.17*rim;
    c+=vec3(1.,.55,.14)*wait*.055*pow(max(0.,dot(n,normalize(vec3(.86,.36,.3)))),2.);
    c*=1.-.16*dusk*(1.-rim);
    c+=mix(honey,pearl,exp(-front*160.))*1.15*exp(-front*62.)*order;
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`;

type Sheet = (u: number, v: number) => Point;
/** A gridded surface in metres. Loops share no seam vertices, which is fine for these shaders. */
function sheet(cols: number, rows: number, draw: Sheet) {
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    position.push(...draw(i / cols, j / rows));
    uv.push(i / cols, j / rows);
    if (i === cols || j === rows) continue;
    const a = j * (cols + 1) + i, b = a + cols + 1;
    index.push(a, a + 1, b + 1, a, b + 1, b);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Smooth interpolation through stations [at, ...values]. */
function profile(rows: number[][]) {
  return (y: number, n: number) => {
    let k = 0;
    while (k < rows.length - 2 && y > rows[k + 1][0]) k++;
    const a = rows[Math.max(0, k - 1)], b = rows[k], c = rows[k + 1], d = rows[Math.min(rows.length - 1, k + 2)];
    const span = c[0] - b[0], t = limit((y - b[0]) / span);
    const from = (c[n] - a[n]) * span / (c[0] - a[0]), to = (d[n] - b[n]) * span / (d[0] - b[0]);
    return b[n] + t * (from + t * (3 * (c[n] - b[n]) - 2 * from - to + t * (2 * (b[n] - c[n]) + from + to)));
  };
}

// Height, half width, half depth and centre of the chest under the shirt.
const chest = profile([
  [.945, .160, .124, -.004], [.985, .166, .130, -.003], [1.03, .181, .147, .001], [1.09, .180, .148, .003],
  [1.19, .186, .147, .004], [1.29, .201, .144, .004], [1.365, .211, .125, -.002], [1.412, .197, .102, -.012],
  [1.446, .150, .086, -.018], [1.474, .097, .074, -.019], [1.492, .078, .068, -.018],
]);
function torso(a: number, y: number, out = 0): Point {
  const s = sin(a), c = cos(a);
  return [s * (chest(y, 1) + out), y, chest(y, 3) + c * (chest(y, 2) + out)];
}
const torsoFront = (x: number, y: number) =>
  chest(y, 3) + chest(y, 2) * Math.sqrt(Math.max(0, 1 - (x / chest(y, 1)) ** 2));

/** One hand, wrist at the origin, fingers along +Y, palm facing +Z. */
function handSurface(side: number, curl: number) {
  const parts: BufferGeometry[] = [];
  parts.push(cut([[-.022, .025, .020], [.004, .028, .020], [.03, .038, .0185], [.06, .044, .016],
    [.088, .043, .0125], [.102, .037, .009], [.106, 0, 0]], p => {
    if (p.z > 0) p.z += .012 * bell((p.x + side * .022) / .015) * bell((p.y - .035) / .025)
      + .006 * bell((p.x - side * .026) / .013) * bell((p.y - .04) / .03) - .005 * bell(p.x / .012) * bell((p.y - .055) / .02);
  }, 20, 2));
  function digit(start: Point, length: number, radius: number, direction: (s: number) => Point) {
    const at = new Vector3(...start), dir = new Vector3(), across = new Vector3(), up = new Vector3();
    const stops = [0, .14, .28, .40, .52, .63, .74, .84, .92, .97, .994, 1];
    let row = -1;
    parts.push(sheet(9, stops.length - 1, (u, v) => {
      const j = Math.round(v * (stops.length - 1)), s = stops[j];
      if (j !== row) {
        dir.set(...direction(s)).normalize();
        if (j > 0) at.addScaledVector(dir, (s - stops[j - 1]) * length);
        across.set(dir.y, -dir.x, 0).normalize();
        up.crossVectors(across, dir);
        row = j;
      }
      const tip = Math.sqrt(Math.max(0, 1 - limit((s - .86) / .14) ** 2));
      const r = radius * (1 - .2 * s) * (1 + .075 * bell((s - .42) / .07) + .06 * bell((s - .74) / .06)) * tip;
      const x = cos(2 * pi * u) * r, z = sin(2 * pi * u) * r * .93;
      return [at.x + across.x * x + up.x * z, at.y + across.y * x + up.y * z, at.z + across.z * x + up.z * z];
    }));
  }
  const fingers = [[-.031, .090, .080, .0098], [-.0105, .096, .089, .0101], [.0105, .094, .083, .0096], [.030, .085, .065, .0085]];
  fingers.forEach(([x, y, length, radius], i) => {
    const splay = -(i - 1.4) * .115 * (1.2 - curl) * side;
    digit([x * side, y - .012, 0], length + .012, radius, s => {
      const bend = curl * (.22 + i * .07 + 1.15 * MathUtils.smoothstep(s, .22, .52) + .55 * MathUtils.smoothstep(s, .6, .85));
      return [-splay, cos(bend), sin(bend)];
    });
  });
  digit([-side * .018, .014, .008], .096, .0118, s =>
    [-side * (.80 - .42 * s - .25 * curl), .62 + .42 * s, .24 + .5 * curl * s]);
  // The digits are open grids and the palm is closed. Join them into one draw.
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  for (const g of parts) {
    const base = position.length / 3;
    for (const n of g.attributes.position.array) position.push(n);
    for (const n of g.attributes.normal.array) normal.push(n);
    for (const n of g.attributes.uv.array) uv.push(n);
    for (const n of g.index!.array) index.push(base + n);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3).setUsage(DynamicDrawUsage));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3).setUsage(DynamicDrawUsage));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

// Every pose is one row of numbers, so a change of mood blends the whole man at once.
// near wrist, fingers, palm, openness | far wrist, fingers, palm, openness |
// head yaw pitch roll | torso yaw pitch roll | figure yaw | near foot z, far foot z, heel lift | hips y z
const POSE: Record<Mood, number[]> = {
  idle: [.312, 1.035, .183, .34, -.46, .78, -.12, .80, .52, .92, -.292, .915, -.105, -.08, -.98, .12, .92, 0, .30, .35,
    .36, .015, -.02, .10, .025, -.012, .26, -.155, .150, .62, -.022, .012],
  listening: [.158, 1.165, .198, -.80, .52, .10, -.05, -.12, -1, .72, -.268, .905, .010, -.05, -.98, .16, .95, 0, .15, .28,
    .02, .055, -.13, -.06, .085, .024, .10, -.045, .075, .10, -.010, .014],
  thinking: [.060, 1.115, .212, -.96, .10, .06, 0, .72, -.62, .55, -.092, 1.392, .172, .30, .88, .12, .34, -.12, -.92, .46,
    -.20, .30, .05, -.10, .060, -.018, .20, .055, -.060, .05, -.014, -.004],
  speaking: [.308, 1.170, .250, .30, .34, .86, -.22, .86, -.30, .95, -.262, 1.060, .205, -.14, -.02, 1, .42, .88, .05, .80,
    .06, -.015, .03, .08, .035, .012, .10, -.085, .115, .30, -.014, .014],
  'needs-you': [.352, 1.335, .150, .34, .34, .74, -.12, .92, -.36, .95, -.268, .905, .020, -.05, -.98, .12, .92, 0, .2, .30,
    .10, .010, .055, .20, .000, .030, .02, -.030, .060, .05, -.008, .004],
  approved: [.300, .985, .150, .22, -.78, .55, -.30, .52, .72, .88, -.150, 1.165, .200, .80, .52, .08, .05, -.12, -1, .75,
    0, .060, 0, -.04, .040, -.010, .06, -.010, .020, .02, -.008, .002],
  unbound: [.285, .930, -.060, .08, -.98, .10, -.92, 0, .3, .30, -.285, .960, .130, -.05, -.90, .40, .9, .1, .1, .30,
    .30, .06, .02, .16, .040, 0, 1.16, .150, -.155, .66, -.022, .016],
};
const SIZE = POSE.idle.length;

export function create(): Candidate {
  const root = new Group(), figure = new Group(), hips = new Group(), body = new Group(), head = new Group();
  root.add(figure);
  figure.add(hips);
  const spine = new Group();
  // The chest bends at the belt. Its children keep heights measured from the floor.
  const WAIST = .955;
  spine.position.y = WAIST;
  body.position.y = -WAIST;
  hips.add(spine);
  spine.add(body);
  body.add(head);
  head.position.set(0, 1.474, .006);
  head.scale.set(1.09, 1.045, 1.07);

  const shared = {
    toRoot: { value: new Matrix4() }, clock: { value: 0 }, slide: { value: 0 }, turn: { value: 0 },
    sweep: { value: 0 }, mintLevel: { value: 0 }, leaf: { value: 1 }, wipe: { value: 2 }, dusk: { value: 0 },
    voice: { value: 0 }, gather: { value: 0 }, wait: { value: 0 }, focus: { value: 1 }, order: { value: 0 },
    gaze: { value: new Vector2() },
  };
  const surface = (tint: number[], ...flags: string[]) => new ShaderMaterial({
    side: DoubleSide, vertexShader, fragmentShader,
    defines: Object.fromEntries(flags.map(f => [f, 1])),
    uniforms: { ...shared, tint: { value: new Color().setRGB(tint[0], tint[1], tint[2]) } },
  });
  const black = [.010, .006, .0045];
  const stone = surface(black, 'MIRROR', 'LINES');
  const facing = surface([.020, .012, .010], 'MIRROR', 'PLAIN');
  const leather = surface([.105, .040, .020], 'MIRROR', 'LEATHER');
  const welt = surface([.030, .014, .009], 'CLOTH');
  const shirt = surface([.088, .044, .027], 'CLOTH', 'SHIRT');
  const linen = surface([.088, .044, .027], 'CLOTH');
  const ochre = surface([.27, .108, .026], 'CLOTH');

  // --- Shirt: full through the chest, bloused over the waistband, open at the throat.
  add(body, sheet(88, 50, (u, v) => {
    const a = (u * 2 - 1) * pi, y = .945 + .547 * v, side = Math.abs(sin(a));
    const gather = bell((y - 1.018) / .045), pull = bell((y - 1.30) / .10) * side;
    const drape = .0058 * gather * cos(13 * a + 2.2 * sin(3 * a)) + .0044 * pull * sin(74 * y + 5 * side * Math.sign(sin(a)))
      + .0036 * bell((y - 1.13) / .09) * sin(38 * y - 7 * a + 1.8 * sin(2 * a));
    const p = torso(a, y, drape);
    p[1] -= .010 * gather * (.5 + .5 * cos(5 * a + .6));
    return p;
  }), shirt);
  add(body, sheet(30, 24, (u, v) => {
    const y = 1.262 + .205 * v, a = (u - .5) * 1.5;
    const p = torso(a, Math.min(y, 1.44), -.007), k = MathUtils.smoothstep(v, .58, 1);
    p[0] += (sin(a) * .072 - p[0]) * k;
    p[1] = y;
    p[2] += (-.018 + cos(a) * .066 - p[2]) * k;
    p[2] -= .005 * bell(p[0] / .012) * bell((y - 1.33) / .07);
    return p;
  }), stone);
  add(body, cut([[1.375, .150, .080, -.018], [1.430, .100, .072, -.020], [1.475, .075, .068, -.018], [1.515, .069, .064, -.011],
    [1.560, .066, .060, -.005], [1.60, .050, .044, -.001], [1.625, .03, .028, .003]], (p, a, v) => {
    const muscle = bell((Math.abs(Math.atan2(sin(a), cos(a))) - .34 - 1.4 * v) / .26);
    p.x *= 1 + .06 * muscle;
    p.z += .005 * muscle;
  }, 48, 4), stone);

  // Two long revers in polished stone. They roll away from the throat and carry the arcade.
  for (const s of [-1, 1]) {
    const lie = (x: number, y: number, lift: number): Point => [x, y, torsoFront(x, y) + lift];
    const inner = [lie(.002, 1.268, .003), lie(.030, 1.338, .006), lie(.056, 1.408, .010), [.075, 1.468, .034], [.072, 1.508, -.040], [0, 1.516, -.094]];
    const outer = [lie(.004, 1.264, .003), lie(.060, 1.318, .012), lie(.112, 1.378, .019), [.132, 1.438, .050], [.114, 1.474, -.058], [0, 1.480, -.122]];
    const along = (rail: number[][]) => {
      const at = profile(rail.map((p, i) => [i / 5, ...p]));
      return (t: number): Point => [at(t, 1), at(t, 2), at(t, 3)];
    };
    const from = along(inner), to = along(outer);
    const roll = sheet(18, 54, (u, v) => {
      const p = from(v), q = to(v);
      const k = u, bow = sin(pi * k) * (.009 + .003 * sin(pi * v)) * Math.min(1, v * 5);
      const x = p[0] + (q[0] - p[0]) * k, z = p[2] + (q[2] - p[2]) * k;
      const r = Math.hypot(x, z + .02) || 1;
      return [s * (x + bow * x / r), p[1] + (q[1] - p[1]) * k + bow * .45, z + bow * (z + .02) / r];
    });
    add(body, roll, facing);
  }
  for (const y of [1.225, 1.155, 1.085, 1.02]) {
    const button = add(body, cut([[0, .0062, .0062], [.002, .0066, .0066], [.0032, .005, .005], [.0028, 0, 0]], undefined, 14, 1), facing,
      .002, y, torsoFront(0, y) + .003);
    button.rotation.x = pi / 2;
  }

  // --- Trousers: one yoke, a band with loops, and two legs bent from a common rest shape.
  const yoke = add(hips, cut([[.770, .03, .03, -.02], [.785, .070, .040, -.040], [.822, .140, .066, -.036], [.872, .178, .108, -.020], [.915, .177, .139, -.005],
    [.950, .168, .133, -.003], [.957, .168, .133, -.003]], (p, a) => {
    const c = cos(a), s = Math.abs(sin(a));
    p.z += .006 * limit((p.y - .80) / .1) * limit(c * 2) * (bell((s - .46) / .05) + bell((s - .68) / .05));
    p.z -= .004 * limit(-c) * bell(sin(a) / .1);
    p.z -= .050 * limit(c * 2) * bell(p.x / .060) * limit((.945 - p.y) / .13);
  }, 72, 3), ochre);
  // Light the yoke as one cloth with the legs, without a dark ledge under the fly.
  const lay = yoke.geometry.attributes.normal;
  for (let i = 0; i < lay.count; i++) lay.setXYZ(i, lay.getX(i) * .8, 0, lay.getZ(i) + .25 * Math.sign(lay.getZ(i)));
  add(hips, cut([[.940, .170, .135, -.003], [.942, .1745, .1395, -.003], [.978, .1735, .1385, -.003], [.981, .169, .134, -.003]], undefined, 64, 1), ochre);
  for (const a of [-2.5, -1.35, -.52, .52, 1.35, 2.5]) {
    const loop = add(hips, cut([[-.026, 0, 0], [-.025, .0055, .003], [.025, .0055, .003], [.026, 0, 0]], undefined, 8, 1), ochre,
      sin(a) * .1765, .960, -.003 + cos(a) * .1415);
    loop.rotation.y = a;
  }

  const SIDES = 40, RINGS = 44, THIGH = .432, SHIN = .416, KNEE = .49;
  const girth = profile([[-.045, .082, .106], [.03, .081, .103], [.25, .080, .097], [.49, .084, .096], [.72, .098, .114], [.88, .099, .130], [1, .086, .127]]);
  function buildLeg(side: number) {
    const rest: number[] = [];
    const trouser = sheet(SIDES, RINGS, (u, v) => {
      const a = 2 * pi * u, s = -.045 + 1.045 * v, c = cos(a), x = sin(a);
      const breaks = bell((s - .035) / .055), bend = bell((s - KNEE) / .07);
      const fold = .0085 * breaks * sin(s * 105 + 2.4 * x) + .0042 * bend * sin(s * 84 + 3 * x) * (c < 0 ? 1.4 : .5)
        + .0030 * bell((s - .27) / .16) * sin(s * 46 + 3.1 * x + side * c) + .0034 * bell((s - .82) / .12) * sin(s * 58 - 2.6 * side * x)
        + .0052 * MathUtils.smoothstep(s, .60, .93) * cos(11 * a);
      const crease = .014 * bell(x / .15) * (c > 0 ? 1 : .8);
      const ox = x * (girth(s, 1) + fold), oz = Math.sign(c) * Math.abs(c) ** (1 - .30 * MathUtils.smoothstep(s, .6, .95)) * (girth(s, 2) + fold + crease);
      const oy = .016 * breaks * limit(c) - .008 * breaks * limit(-c);
      rest.push(s, ox, oy, oz);
      return [ox + side * .086, .085 + s * .83 + oy, oz];
    });
    const mesh = add(hips.parent as Group, trouser, ochre);
    mesh.frustumCulled = false;
    const positions = trouser.attributes.position as BufferAttribute;
    positions.setUsage(DynamicDrawUsage);
    (trouser.attributes.normal as BufferAttribute).setUsage(DynamicDrawUsage);

    // A loafer drawn over a last: rounded toe, low vamp, stitched strap, stacked heel.
    const foot = new Group();
    figure.add(foot);
    const last = profile([[-.080, .001, .040], [-.074, .021, .058], [-.05, .034, .074], [0, .036, .083], [.045, .0405, .070], [.095, .0495, .052],
      [.145, .047, .040], [.176, .034, .031], [.192, .016, .021], [.197, .001, .012]]);
    const inset = (z: number) => side * (-.006 * bell((z - .03) / .05) + .004 * bell((z - .15) / .05));
    const upper = (z: number, a: number, grow: number): Point => {
      const c = cos(a), s = sin(a), w = last(z, 1) + grow;
      return [inset(z) + w * Math.sign(s) * Math.abs(s) ** .78, .017 + Math.max(0, c) ** .72 * (last(z, 2) - .012 + grow), z];
    };
    add(foot, sheet(28, 34, (u, v) => upper(-.080 + .277 * v, 2 * pi * u, .0004 + .0016 * bell((v - .62) / .02))), leather);
    add(foot, sheet(24, 5, (u, v) => upper(.052 + .024 * v + .006 * cos(pi * (u - .5) * 2), (u - .5) * pi, .0032 * sin(pi * (.1 + .8 * v)))), leather);
    add(foot, sheet(28, 24, (u, v) => {
      const z = -.084 + .286 * v, a = 2 * pi * u, w = profileWidth(z);
      const c = cos(a), arch = .010 * bell((z - .022) / .030);
      return [inset(z) + w * limit(Math.abs(sin(a)) * 1.7) * Math.sign(sin(a)), c > 0 ? .0195 : arch + .0005, z];
    }), welt);
    function profileWidth(z: number) {
      return z < -.080 || z > .197 ? 0 : last(z, 1) + .0042;
    }
    add(foot, cut([[.02, .030, .037, -.014], [.07, .034, .041, -.012], [.12, .040, .046, -.012], [.17, .042, .048, -.012]], undefined, 20, 2), stone);

    const ankle = new Vector3(), knee = new Vector3(), hip = new Vector3();
    const shin = new Vector3(), thigh = new Vector3(), tangent = new Vector3(), across = new Vector3(), fore = new Vector3();
    // Pose the ball of the foot in depth, but lift the heel about the tip of the welt.
    const BALL = .098, TOE = .202;
    return (ball: number, height: number, heel: number, stance: number) => {
      const x = side * stance;
      foot.rotation.set(heel, side * .12, 0, 'YXZ');
      foot.position.set(x, height + TOE * sin(heel), ball - BALL * cos(heel));
      ankle.set(x, foot.position.y + .085 * cos(heel), foot.position.z + .085 * sin(heel));
      hip.set(side * .086 * cos(hips.rotation.y), .915, -side * .086 * sin(hips.rotation.y)).add(hips.position);
      thigh.subVectors(hip, ankle);
      const reach = Math.min(thigh.length(), THIGH + SHIN - .001);
      const drop = (SHIN * SHIN - THIGH * THIGH + reach * reach) / (2 * reach);
      thigh.normalize();
      fore.set(side * .10, 0, 1).addScaledVector(thigh, -thigh.z - side * .10 * thigh.x).normalize();
      knee.copy(ankle).addScaledVector(thigh, drop).addScaledVector(fore, Math.sqrt(Math.max(0, SHIN * SHIN - drop * drop)));
      shin.subVectors(knee, ankle).divideScalar(KNEE);
      thigh.subVectors(hip, knee).divideScalar(1 - KNEE);
      const out = positions.array;
      for (let j = 0, k = 0, m = 0; j <= RINGS; j++) {
        const d = rest[m] - KNEE, root2 = Math.sqrt(d * d + .0064), g = .5 * (d + root2), slope = .5 * (1 + d / root2);
        tangent.copy(shin).multiplyScalar(1 - slope).addScaledVector(thigh, slope).normalize();
        across.set(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize();
        fore.crossVectors(across, tangent);
        const px = knee.x + shin.x * (d - g) + thigh.x * g, py = knee.y + shin.y * (d - g) + thigh.y * g, pz = knee.z + shin.z * (d - g) + thigh.z * g;
        for (let i = 0; i <= SIDES; i++, k += 3, m += 4) {
          const ox = rest[m + 1], oy = rest[m + 2], oz = rest[m + 3];
          out[k] = px + across.x * ox + tangent.x * oy + fore.x * oz;
          out[k + 1] = Math.max(.012, py + across.y * ox + tangent.y * oy + fore.y * oz);
          out[k + 2] = pz + across.z * ox + tangent.z * oy + fore.z * oz;
        }
      }
      positions.needsUpdate = true;
      trouser.computeVertexNormals();
    };
  }
  const nearLeg = buildLeg(1), farLeg = buildLeg(-1);

  // --- Arms: soft sleeve, a real turned cuff, bare stone below it.
  const UPPER = .283, FORE = .254;
  const upAxis = new Vector3(0, 1, 0);
  function buildArm(side: number) {
    const shoulder = new Vector3(side * .168, 1.368, -.014);
    const sleeve = add(body, cut([[-.045, 0, 0], [-.040, .026, .036], [-.016, .052, .064], [.03, .067, .078], [.10, .067, .074], [.19, .063, .067],
      [.26, .060, .063], [.30, .054, .057], [.33, .03, .03]], (p, a) => {
      const f = .0036 * sin(p.y * 78 + 2.5 * sin(a)) * bell((p.y - .24) / .06) + .0026 * cos(7 * a + 30 * p.y);
      p.x *= 1 + f * 14;
      p.z *= 1 + f * 14;
    }, 32, 4), linen);
    const lower = new Group();
    body.add(lower);
    add(lower, cut([[-.045, .02, .02], [-.032, .046, .049], [0, .058, .061], [.040, .060, .061], [.058, .061, .061], [.061, .067, .067], [.080, .071, .071],
      [.084, .068, .068], [.088, .072, .072], [.110, .071, .070], [.116, .066, .065], [.112, .053, .052], [.090, .048, .047]], (p, a) => {
      const f = 1 + .018 * sin(3 * a + 40 * p.y) + .014 * cos(8 * a - 22 * p.y);
      p.x *= f;
      p.z *= f;
      p.y += .006 * sin(a + 1.1);
    }, 36, 3), linen);
    add(lower, cut([[.055, .044, .043], [.10, .0485, .046], [.145, .045, .042], [.19, .037, .033], [.228, .030, .024], [.256, .0275, .0205], [.268, .024, .018]],
      (p, a) => { p.x += side * .003 * bell((p.y - .12) / .05) * (1 + cos(a)); }, 30, 4), stone);
    const hand = new Group();
    body.add(hand);
    const open = handSurface(side, .20), relaxed = handSurface(side, 1);
    const shape = add(hand, open, stone);
    shape.frustumCulled = false;
    const track = (name: 'position' | 'normal') => ({
      attribute: open.attributes[name] as BufferAttribute,
      a: open.attributes[name].array.slice(), b: relaxed.attributes[name].array,
    });
    const tracks = [track('position'), track('normal')];
    let held = -1;
    const wrist = new Vector3(), reach = new Vector3(), pole = new Vector3(), elbow = new Vector3();
    const x = new Vector3(), y = new Vector3(), z = new Vector3(), basis = new Matrix4();
    const orient = (node: Group) => {
      x.crossVectors(y, z).normalize();
      z.crossVectors(x, y);
      node.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
    };
    return {
      hand, pose(p: Float32Array, o: number, dx: number, dy: number, dz: number, flex: number) {
        wrist.set(p[o] + dx, p[o + 1] + dy, p[o + 2] + dz);
        reach.subVectors(wrist, shoulder);
        const full = reach.length(), length = Math.min(full, UPPER + FORE - .002);
        reach.divideScalar(full);
        wrist.copy(shoulder).addScaledVector(reach, length);
        pole.set(side * .62, -1, -.62);
        pole.addScaledVector(reach, -pole.dot(reach)).normalize();
        const along = (UPPER * UPPER - FORE * FORE + length * length) / (2 * length);
        elbow.copy(shoulder).addScaledVector(reach, along).addScaledVector(pole, Math.sqrt(Math.max(0, UPPER * UPPER - along * along)));
        sleeve.position.copy(shoulder);
        sleeve.quaternion.setFromUnitVectors(upAxis, reach.subVectors(elbow, shoulder).normalize());
        z.set(p[o + 6], p[o + 7], p[o + 8]);
        y.subVectors(wrist, elbow).normalize();
        lower.position.copy(elbow);
        orient(lower);
        y.set(p[o + 3], p[o + 4], p[o + 5]).normalize();
        z.set(p[o + 6], p[o + 7], p[o + 8]);
        hand.position.copy(wrist);
        orient(hand);
        const k = limit(1 - p[o + 9] + flex);
        if (Math.abs(k - held) > .002) {
          held = k;
          for (const { attribute, a, b } of tracks) {
            const array = attribute.array;
            for (let i = 0; i < array.length; i++) array[i] = a[i] + (b[i] - a[i]) * k;
            attribute.needsUpdate = true;
          }
        }
      },
    };
  }
  const near = buildArm(1), far = buildArm(-1);

  // --- Head. A broad sculpted face, then a flat-topped crown of tight coils and a close beard.
  const pen = new Engraving();
  const bust = sculpt('concourse', pen);
  const metres = ([x, y, z]: Point): Point =>
    [x * .001, (y - (pen.stretch - 1) * Math.max(0, 138 - y)) * .001, (z < 0 ? z * .806 : z) * .001];
  const crownEdge = (a: number) => {
    const front = limit(cos(a) * 1.6 - .25);
    return 176 + 27 * MathUtils.smoothstep(front, 0, 1) - 12 * bell((Math.abs(a) - pi) / .8) + 5 * bell((Math.abs(a) - 1.02) / .16);
  };
  const crown = (a: number, v: number, grow = 0): Point => {
    const h = crownEdge(a), q = v * pi / 2, wide = Math.max(0, cos(q)) ** .50, high = sin(q) ** .86;
    const [x, , z] = bust.skull(a, h);
    const lift = 1 + 5.5 * limit(v * 2.6) + grow;
    const rise = 266 - h + 4 * cos(a) + grow;
    return [(x + lift * sin(a)) * wide, h + rise * high, -14 + (z + 14 + lift * cos(a)) * wide];
  };
  pen.patch(Hair, 72, 20, (u, v) => crown((2 * u - 1) * pi, v, 1.2 * sin(u * 190 + v * 31) * sin(v * 47)), 1, true);
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    // Full brows, each built from three overlapping sweeps.
    pen.stroke(Shade, Array.from({ length: 9 }, (_, i): Point => {
      const t = i / 8;
      return bust.surface(s * (15 + 37 * t), 149.5 + k * 1.3 + 4.8 * sin(pi * t * .82) - 2.2 * t * t - k * t, .9);
    }), 1.7, 1.3, .5, [0, 0, 1], 1, 14);
  }
  // The rim of the ears and lids are part of the same engraving.
  const scratch = new Group();
  pen.mount(scratch, { shared: {} } as Parameters<Engraving['mount']>[1], 0, false);
  const face = (scratch.children[0] as Mesh).geometry;
  const flesh = face.attributes.position, kind = face.attributes.pattern;
  for (let i = 0; i < flesh.count; i++) {
    // Broaden the wings of the nose and fill the lips beyond the shared sitter.
    if (kind.getX(i) > .5) continue;
    const x = flesh.getX(i) * 1000, y = flesh.getY(i) * 1000, z = flesh.getZ(i) * 1000;
    if (z < 45) continue;
    const wing = bell((y - 101) / 11) * bell(x / 21), lip = bell((y - 72) / 8.5) * bell(x / 24);
    flesh.setXYZ(i, x * (1 + .26 * wing + .05 * lip) * .001, y * .001, (z + 1.9 * lip - 1.4 * wing * bell(x / 7)) * .001);
  }
  face.computeVertexNormals();
  add(head, face, surface(black, 'MIRROR', 'FACE'));

  const coil = cut([[0, 1, 1], [1, 1, 1]], undefined, 3, 8);
  {
    // Bend the short tube into one and a half turns of a tightening spiral.
    const p = coil.attributes.position, uv = coil.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const t = uv.getY(i), b = uv.getX(i) * 2 * pi, a = t * 9.4;
      const r = .92 - .30 * t + .27 * cos(b) * Math.sqrt(sin(pi * (.06 + .88 * t)));
      p.setXYZ(i, r * cos(a), r * sin(a), 1.15 * t - .35 + .27 * sin(b));
    }
    coil.computeVertexNormals();
  }
  const HAIR = 660, BEARD = 400;
  const coils = new InstancedMesh(coil, surface(black, 'CURL'), HAIR + BEARD);
  const strand = new Float32Array((HAIR + BEARD) * 2);
  const random = (n: number) => { const f = sin(n * 127.1 + 11.7) * 43758.5453; return f - Math.floor(f); };
  {
    const at = new Vector3(), du = new Vector3(), dv = new Vector3(), size = new Vector3(), q = new Quaternion(), roll = new Quaternion();
    const matrix = new Matrix4(), forward = new Vector3(0, 0, 1);
    const plant = (i: number, place: (a: number, v: number) => Point, a: number, v: number, scale: number, depth: number) => {
      at.set(...metres(place(a, v)));
      du.set(...metres(place(a + .03, v))).sub(at);
      dv.set(...metres(place(a, v + .012))).sub(at);
      du.cross(dv);
      if (du.lengthSq() < 1e-16) du.set(0, 1, 0);
      du.normalize();
      dv.set(random(i + .3) - .5, random(i + .6) - .5, random(i + .9) - .5);
      q.setFromUnitVectors(forward, du.addScaledVector(dv, .95).normalize());
      q.multiply(roll.setFromAxisAngle(forward, 6.28 * random(i + .1)));
      matrix.compose(at, q, size.set(scale, scale, scale * depth));
      coils.setMatrixAt(i, matrix);
    };
    for (let i = 0; i < HAIR; i++) {
      // Even coverage: two fifths on the walls, the rest spread by area over the flat top.
      const k = (i + .5) / HAIR, ring = .93 * Math.sqrt(limit((1 - k) / .6));
      const v = k < .4 ? .015 + k * 1.05 : Math.acos(ring * ring) * 2 / pi;
      const a = (i * 2.399963) % (2 * pi) - pi;
      plant(i, crown, a, Math.min(v, .985), (.0050 + .0021 * random(i)) * (.62 + .38 * limit(v * 7)), 1);
      strand[i * 2] = 0;
      strand[i * 2 + 1] = .35 + .65 * random(i + .41);
    }
    let i = HAIR, tries = 0;
    const jaw = (a: number, y: number): Point => bust.skull(a, y * 100);
    while (i < HAIR + BEARD && tries < 9000) {
      const a = (random(++tries) - .5) * 3.5, y = 29 + 84 * random(tries + .5);
      const [x, , z] = bust.skull(a, y);
      const spread = Math.abs(Math.atan2(Math.abs(x), z + 10));
      const line = 57 + 48 * MathUtils.smoothstep(spread, .58, 1.42);
      const lip = y > 80 && y < 90 - .012 * x * x * .5 && Math.abs(x) < 29 && z > 60;
      const corner = Math.abs(x) > 24 && Math.abs(x) < 32 && y < 84 && y > 50;
      if (!lip && !corner && (y > line || z < -26)) continue;
      plant(i, jaw, a, y / 100, .0021 + .0010 * random(i), .8);
      const silver = bell(x / 30) * bell((y - 40) / 20);
      strand[i * 2] = random(i + .2) < .10 + .42 * silver ? .55 + .45 * random(i + .8) : 0;
      strand[i * 2 + 1] = .3 + .5 * random(i + .4);
      i++;
    }
    coils.count = i;
  }
  coil.setAttribute('strand', new InstancedBufferAttribute(strand, 2));
  coils.frustumCulled = false;
  head.add(coils);

  // --- Light. The arcade lies across the floor, and one arch of it can be lifted out in amber.
  const pool = new Mesh(new PlaneGeometry(1.18, 1.18), new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { ...shared, level: { value: 1 }, hand: { value: new Vector2() }, hue: { value: new Color() } },
    vertexShader: `varying vec3 p; void main(){ p=vec3(position.x,0.,-position.y); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      varying vec3 p;
      uniform float level, dusk, voice;
      uniform vec2 hand;
      uniform vec3 hue;
      ${architecture}
      void main() {
        float r=length(p.xz);
        vec2 d=p.xz-hand;
        float near=exp(-dot(d,d)*22.);
        float pane=gobo(p)*smoothstep(.585,.30,r);
        vec3 c=hue*(pane*(.34+.40*near+.25*voice)+near*.16*smoothstep(.585,.40,r));
        c+=vec3(.12,.9,.5)*mintLevel*pane*exp(-pow(p.x+p.z-sweep*.35,2.)*18.);
        gl_FragColor=vec4(c*level,1.);
        #include <colorspace_fragment>
      }`,
  }));
  pool.rotation.x = -pi / 2;
  pool.position.y = .004;
  root.add(pool);

  const keepsake = new Group();
  root.add(keepsake);
  const outline = (v: number) => v < .55 ? 1 : Math.sqrt(Math.max(0, 1 - ((v - .55) / .45) ** 2));
  add(keepsake, sheet(20, 24, (u, v) => {
    const x = u * 2 - 1;
    return [x * .047 * outline(v), (v - .5) * .136, .017 * (1 - x * x) * sin(pi * (.12 + .76 * v))];
  }), surface([.2, .09, .02], 'MIRROR', 'PANE'));
  const frame = cut([[0, .0017, .0017], [1, .0017, .0017]], undefined, 6, 60);
  {
    const p = frame.attributes.position, uv = frame.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const t = uv.getY(i), b = uv.getX(i) * 2 * pi, r = .0017;
      const leg = .30;
      let x = 0, y = 0, nx = 1, ny = 0;
      if (t < leg) { x = .048; y = -.069 + .0755 * t / leg; }
      else if (t > 1 - leg) { x = -.048; y = -.069 + .0755 * (1 - t) / leg; nx = -1; }
      else { const a = pi * (t - leg) / (1 - 2 * leg); nx = cos(a); ny = sin(a); x = .048 * nx; y = .0065 + .0625 * ny; }
      p.setXYZ(i, x + nx * r * cos(b), y + ny * r * cos(b), r * sin(b) + .002);
    }
  }
  add(keepsake, frame, ink(TONE.amber));
  const ember = glow(TONE.amber, .36, 0);
  keepsake.add(ember);
  const fingertip = glow(TONE.light, .15, .3);
  fingertip.position.set(0, .178, .020);
  near.hand.add(fingertip);

  let stale = true;
  const locate = () => {
    if (!stale) return;
    stale = false;
    shared.toRoot.value.copy(root.matrixWorld).invert();
  };
  root.traverse(node => { if (node instanceof Mesh) node.onBeforeRender = locate; });

  const pose = new Float32Array(SIZE);
  const honey = new Color(TONE.light), amber = new Color(TONE.amber), held = new Vector3(), palm = new Vector3();
  const lighting = pool.material.uniforms;
  let phase = 0, previous: Mood = 'idle', cycle = 0, pace = 0, drift = 0;

  return { root, update(f) {
    const w = f.weight, wait = w['needs-you'], away = w.unbound, live = !f.reduced;
    const t = live ? f.time : 0;
    if (previous !== f.mood) phase = 0;
    previous = f.mood;
    phase = live ? phase + f.dt : 5;
    const voice = live ? f.voice : .45 * w.speaking, beat = live ? f.beat : 0;
    const arrive = MathUtils.smoothstep(f.presence, 0, 1);
    const present = arrive * (1 - MathUtils.smoothstep(away, .22, .985));
    pose.fill(0);
    for (const m of MOODS) {
      const row = POSE[m], k = w[m];
      if (k > .0001) for (let i = 0; i < SIZE; i++) pose[i] += row[i] * k;
    }

    // Walking takes over from the held stride as soon as there is somewhere to go.
    const speed = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.9 + .8 * (1 - arrive) * Number(f.presence > 0) + .6 * away * (1 - away) * 4) : 0;
    pace = f.dt > 0 && live ? MathUtils.damp(pace, speed, 8, f.dt) : speed;
    cycle += pace * f.dt * 7.1;
    const breath = sin(t * 1.55), sway = sin(t * .83), step = cos(cycle) * pace;
    const still = 1 - pace;
    const stroll = still * (w.idle + .35 * w.speaking);
    const nod = w.approved * (live ? sin(pi * limit(phase / .95)) : .5);
    const pulse = w.approved * (live ? sin(pi * limit(phase / 1.9)) : .75);

    figure.rotation.y = pose[26] + .035 * sway * stroll - .55 * (1 - arrive);
    figure.position.set(-.05 * (1 - arrive), 0, -.09 * (1 - arrive) - .05 * away);
    hips.position.set(.010 * sway * still + .012 * sin(cycle) * pace, pose[30] - .004 * Math.abs(sway) * stroll - .012 * step * step - .012 * nod,
      pose[31] + .022 * sway * stroll);
    hips.rotation.y = -.05 * stroll - .08 * step;

    const leg = (move: typeof nearLeg, offset: number, foot: number, lift: number) => {
      const c = cycle + offset, swing = Math.max(0, -sin(c));
      const toeOff = bell((1 + cos(c)) / .42) * .62;
      move(foot * still + .135 * cos(c) * pace + .088, .055 * swing * pace, lift * still + (toeOff + .18 * swing) * pace, .098);
    };
    const trailing = pose[29] * (1 + .30 * sway * stroll);
    leg(nearLeg, 0, pose[27], pose[27] < pose[28] ? trailing : 0);
    leg(farLeg, pi, pose[28], pose[28] <= pose[27] ? trailing : 0);

    const lean = MathUtils.clamp(f.travel.x * Number(live), -.8, .8);
    spine.rotation.set(pose[24] + .012 * breath + .045 * nod + .05 * pace, pose[23] + .10 * step + .03 * sway * stroll + .22 * w.listening * f.look.yaw,
      pose[25] - .010 * sway * stroll - .035 * lean, 'YXZ');
    body.scale.set(1, 1, 1 + .008 * breath);

    // Turn to the guest while listening. Otherwise the arcade keeps his interest.
    const attend = .20 * w.idle + .92 * w.listening + .70 * w.speaking + .55 * wait + .6 * w.approved;
    const settle = figure.rotation.y + spine.rotation.y;
    const glance = wait * .16 * (live ? .5 + .5 * sin(t * 1.1) : .5);
    const yaw = MathUtils.clamp(pose[20] + (f.look.yaw - settle) * attend + .075 * sin(t * .47) * w.idle + glance, -.95, .95);
    const pitch = pose[21] + f.look.pitch * attend + .30 * nod - .035 * voice + .014 * breath + .03 * w.thinking * sin(t * .7);
    head.rotation.set(pitch, yaw, pose[22] + .012 * breath + .03 * voice * sin(t * 2.1), 'YXZ');
    shared.gaze.value.set(MathUtils.clamp((f.look.yaw - settle - yaw) * attend * .9 + .5 * w.idle + .35 * glance / .16 * wait, -.8, .8),
      -.55 * w.thinking - .2 * f.look.pitch * attend);

    const phrase = .62 * voice + .38 * beat;
    near.pose(pose, 0, .010 * sway * stroll + .020 * phrase * w.speaking,
      .010 * breath + .072 * phrase * w.speaking + .012 * wait * sin(t * 1.9),
      -.040 * sway * stroll - .07 * step * (1 - .6 * wait) + .018 * phrase * w.speaking, .07 * breath * w.idle + .16 * (1 - phrase) * w.speaking);
    far.pose(pose, 10, 0, .005 * breath + .034 * phrase * w.speaking * sin(t * 1.7),
      .045 * sway * stroll + .10 * step, .08 * sin(t * .9));

    // The colonnade slips with every step and swings toward his ear as he turns to listen.
    drift += live ? (f.travel.x * .8 + .018) * f.dt : 0;
    const uniforms = shared;
    uniforms.turn.value = drift + .05 * sway * w.idle + .42 * w.listening - .16 * w.thinking - .85 * (1 - arrive) + 1.5 * away;
    uniforms.slide.value = .4 * drift + .012 * sway - .07 * w.listening + .05 * phrase * w.speaking + .20 * (1 - arrive) - .35 * away;
    uniforms.clock.value = t;
    uniforms.dusk.value = f.night;
    uniforms.voice.value = voice;
    uniforms.gather.value = w.thinking * (live ? .84 + .16 * sin(t * 1.7) : 1);
    uniforms.wait.value = wait;
    uniforms.focus.value = MathUtils.smoothstep(present, .55, 1) * (1 - .45 * w.thinking);
    uniforms.sweep.value = live ? -2.6 + 5.2 * limit(phase / 1.9) : -1.1;
    uniforms.mintLevel.value = Math.max(pulse, .30 * w.approved);
    uniforms.leaf.value = 1 - .5 * w.listening;
    uniforms.wipe.value = MathUtils.lerp(-.12, 1.95, present);
    uniforms.order.value = 1 - MathUtils.smoothstep(present, .9, 1);
    root.visible = f.presence > .001;
    figure.visible = present > .012;

    // Follow the open hand to the stone below it.
    figure.updateMatrix(); hips.updateMatrix(); spine.updateMatrix(); body.updateMatrix(); near.hand.updateMatrix();
    palm.set(0, .10, .02);
    for (let node: Group | null = near.hand; node && node !== root; node = node.parent as Group | null) palm.applyMatrix4(node.matrix);
    lighting.hand.value.set(palm.x * 1.02, palm.z * 1.02);
    lighting.level.value = (.30 + .70 * present) * (1 - .52 * w.thinking) * (1 - .72 * away) * (.92 + .16 * f.night);
    lighting.hue.value.copy(honey).lerp(amber, wait);
    lighting.hue.value.g *= .82;
    lighting.hue.value.b *= .62;

    const show = MathUtils.smoothstep(wait, .25, .95) * present;
    keepsake.visible = show > .01;
    held.copy(palm);
    held.y += .118 + .008 * sin(t * 1.9);
    keepsake.position.copy(held);
    keepsake.scale.setScalar(Math.max(.001, show));
    keepsake.rotation.set(-.06, .16 + .34 * sin(t * .8), .03 * sin(t * 1.3));
    ember.material.opacity = .42 * show;
    fingertip.material.opacity = (.16 + .16 * w.idle + .34 * phrase * w.speaking) * MathUtils.smoothstep(present, .6, .95) * (1 - w.thinking) * (1 - w.listening);
    stale = true;
  } };
}
