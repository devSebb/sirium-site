import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, Group,
  InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, ShaderMaterial, SphereGeometry,
  Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, glow, TONE, type Candidate } from '../kit';

const { PI, cos, sin, pow, min, max } = Math;
const turn = 2 * PI;
const clamp = (v: number, lo = 0, hi = 1) => min(hi, max(lo, v));
const ease = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));
type Point = [number, number, number];
type Section = [number, number][];
type Surface = (u: number, v: number) => Vector3;

function group(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  parent.add(g);
  g.position.set(x, y, z);
  return g;
}

function surface(n: number, m: number, at: Surface, reverse = false) {
  const p = new Float32Array((n + 1) * (m + 1) * 3);
  const indices: number[] = [];
  for (let j = 0, i = 0; j <= m; j++) {
    for (let k = 0; k <= n; k++, i++) {
      at(k / n, j / m).toArray(p, i * 3);
      if (j === m || k === n) continue;
      const b = i + n + 1;
      if (reverse) indices.push(i, b, i + 1, i + 1, b, b + 1);
      else indices.push(i, i + 1, b, i + 1, b + 1, b);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(p, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const turned = (profile: Section, n = 64) =>
  new LatheGeometry(profile.map(([r, h]) => new Vector2(r, h)), n);
function oval(x: number, y: number, z: number, rx: number, ry: number, rz: number, n = 20) {
  return new SphereGeometry(1, n, n / 2).scale(rx, ry, rz).translate(x, y, z);
}
// Sweep directly along the sampled line. This keeps the wire and the underlying
// glaze on matching knots through a fold, even where the lip rolls back on itself.
function wire(at: (t: number) => Vector3, r: number, n = 32, sides = 7, closed = false) {
  const rings = closed ? n : n + 1;
  const path = Array.from({length: rings}, (_, i) => at(i / n));
  const positions = new Float32Array(rings * sides * 3);
  const normals = new Float32Array(positions.length);
  const index: number[] = [];
  const tangent = new Vector3(), normal = new Vector3(0,1,0), binormal = new Vector3();
  const radial = new Vector3();
  const c = Array.from({length:sides}, (_,i) => cos(turn*i/sides));
  const s = Array.from({length:sides}, (_,i) => sin(turn*i/sides));
  for (let i = 0; i < rings; i++) {
    const previous = i ? path[i-1] : closed ? path[n-1] : path[0];
    const next = i+1 < rings ? path[i+1] : closed ? path[0] : path[i];
    tangent.subVectors(next, previous).normalize();
    if (i === 0 && Math.abs(tangent.y) > .985) normal.set(1,0,0);
    binormal.crossVectors(tangent,normal).normalize();
    normal.crossVectors(binormal,tangent);
    for (let j = 0; j < sides; j++) {
      const a = i*sides+j;
      radial.copy(normal).multiplyScalar(c[j]).addScaledVector(binormal,s[j]);
      radial.toArray(normals,a*3);
      radial.multiplyScalar(r).add(path[i]).toArray(positions,a*3);
      if (i === n) continue;
      const b = i*sides+(j+1)%sides;
      const d = (a+sides)%(sides*rings), e = (b+sides)%(sides*rings);
      index.push(a,b,d,b,e,d);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position',new Float32BufferAttribute(positions,3));
  geo.setAttribute('normal',new Float32BufferAttribute(normals,3));
  geo.setIndex(index);
  return geo;
}

function pipe(points: Point[], r: number, n = 32, sides = 10) {
  const path = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
  return wire(t => path.getPoint(t),r,n,sides);
}

// Each rigid assembly shares a draw for every finish, including its milled details.
function bench(parent: Group) {
  const parts = new Map<Material, BufferGeometry[]>();
  function add(mat: Material, ...geometry: BufferGeometry[]) {
    let list = parts.get(mat);
    if (!list) parts.set(mat, list = []);
    for (const g of geometry) list.push(g.deleteAttribute('uv'));
  }
  function mount() {
    for (const [material, geometries] of parts) {
      parent.add(new Mesh(geometries.length === 1 ? geometries[0] : mergeGeometries(geometries), material));
    }
    parts.clear();
  }
  return { add, mount };
}

function finishes() {
  const brass = finish(0xce8d43, .31, .82, 0x854625, .15);
  // Fine scratches around the shaft catch the light in close views.
  brass.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 stock;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nstock = position;');
    shader.fragmentShader = 'varying vec3 stock;\n' + shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        float cut = stock.y * 480. + 1.5 * sin(stock.x * 28. + stock.z * 36.);
        float grain = sin(cut*2.5) * sin(cut*3.7) + .42 * cos(cut*4.16);
        roughnessFactor += .045 * grain / (1. + fwidth(cut));
      `);
  };
  return {
    brass,
    edge: finish(0xffcc7a, .22, .8, 0xde883b, .18),
    antique: finish(0x694127, .38, .73, 0x612711, .19),
    enamel: finish(0xc14b29, .215, .17, 0x9d321b, .24),
    wine: finish(0x662721, .29, .18, 0x6a2412, .16),
    ivory: finish(0xffdfac, .24, .16, 0xffb270, .1),
    rubber: finish(0x221f22, .66, .08),
    steel: finish(0x243237, .34, .66),
    filament: finish(0xffc874, .27, .2, TONE.light, 1.3),
  };
}
type Finishes = ReturnType<typeof finishes>;

const axle = .194;
const track = .223;
function wheel(m: Finishes) {
  const wheel = new Group();
  const { add, mount } = bench(wheel);
  // A split tread, a recessed wheel well and swept, paired spokes.
  add(m.rubber, turned([
    [.158,-.057],[.171,-.057],[.185,-.051],[.192,-.039],[axle,-.026],
    [axle,-.021],[.19,-.019],[.19,-.016],[axle,-.014],[axle,.014],
    [.19,.016],[.19,.019],[axle,.021],[axle,.026],[.192,.039],[.185,.051],
    [.171,.057],[.158,.057],[.158,-.057],
  ], 80));
  add(m.brass, turned([
    [.139,-.052],[.152,-.06],[.161,-.057],[.163,.056],[.16,.061],
    [.152,.062],[.143,.057],[.139,.049],[.139,-.052],
  ]));
  add(m.steel, turned([[.137,-.05],[.14,-.05],[.14,.047],[.137,.047],[.137,-.05]]),
    turned([[0,-.07],[.071,-.07],[.074,.043],[.061,.062],[0,.062]]));
  add(m.edge, turned([[.145,.057],[.149,.061],[.149,.064],[.144,.064],[.145,.057]]),
    turned([[.045,.054],[.062,.055],[.066,.065],[.055,.076],[0,.077]]));
  add(m.ivory, oval(0,.076,0,.05,.018,.05),
    turned([[.165,.0572],[.166,.059],[.17,.059],[.171,.0572]]));
  add(m.brass, oval(0,.094,0,.017,.005,.017));
  for (let k = 0; k < 9; k++) {
    const a = k * turn / 9;
    for (const dir of [-1, 1]) {
      add(dir > 0 ? m.brass : m.antique, pipe([
        [0,.039,.05],[.005 * dir,.022,.093],[.032 * dir,.015,.137],[.043 * dir,.018,.142],
      ], dir > 0 ? .009 : .005, 9, 6).rotateY(a));
    }
    add(m.edge, oval(0,.068,.057,.004,.004,.004,8).rotateY(a));
  }
  mount();
  return wheel;
}

function carriage(body: Group, m: Finishes) {
  const { add, mount } = bench(body);
  add(m.antique, turned([[0,-.207],[.079,-.207],[.102,-.14],[.102,.14],[.079,.207],[0,.207]])
    .rotateZ(PI/2).translate(0,axle,0));
  for (const side of [-1,1]) {
    add(m.steel, turned([[.078,.112],[.103,.12],[.106,.136],[.09,.158],[.076,.171]])
      .rotateZ(-PI/2 * side).translate(0,axle,0));
    add(m.edge, turned([[.103,.118],[.106,.121],[.106,.126],[.103,.128]])
      .rotateZ(-PI/2 * side).translate(0,axle,0));
  }
  // The two wheel arches flow into an enamel pear with a raised prow.
  function shell(angle: number, t: number, offset = 0) {
    const r = .13 + .079 * sin(t * PI) + .01 * sin(t * turn) - .042 * t ** 4 + offset;
    const a = angle * turn;
    const y = .256 + .36 * t + .028 * cos(a) * sin(PI * t) - .043 * cos(a) * t ** 4;
    return new Vector3(r * sin(a) - .055 * t ** 3, y, r * 1.085 * cos(a) - .061 * t * t);
  }
  add(m.enamel, surface(60, 22, shell));
  add(m.wine, oval(0,.277,0,.148,.113,.154), oval(-.054,.598,-.06,.099,.054,.112));
  for (const t of [.045,.91,.994]) {
    add(t === .91 ? m.edge : m.brass, wire(a => shell(a,t,.001), t === .91 ? .002 : .007,72,8,true));
  }
  const bib = (u: number, t: number) => shell((u - .5) * (.033 + .248 * sin(t * 1.6)), .09 + t * .819, .003);
  add(m.ivory, surface(32,20,bib));
  for (const s of [0,1]) {
    add(m.edge, wire(t => bib(s,t),.004));
    for (let i = 0; i < 4; i++) {
      const vent = (t: number) => shell((2*s-1)*(.14 + .038*i + .045*t), .335 + t * (.343-.02*i), .002);
      add(m.wine, wire(vent,.009,16));
      add(m.edge, wire(t => vent(t).add(new Vector3(0,0,.007)),.003,16));
    }
  }
  // The little soundboard echoes the spacing of the projected waves.
  for (let i = -3; i <= 3; i++) {
    const flute = (v: number) => shell(.014*i, .39 + .045*Math.abs(i) + (.404 - .055*Math.abs(i))*v, .004);
    add(m.antique, wire(flute,.006,16));
    add(m.brass, wire(v => flute(v).add(new Vector3(.003,0,.004)),.002,16));
  }
  add(m.brass, oval(-.002,.383,.208,.033,.033,.014));
  add(m.filament, oval(-.002,.383,.218,.02,.02,.01));
  mount();
}

function support(body: Group, m: Finishes) {
  const { add, mount } = bench(body);
  // An open lyre carries the bell. Its inner spring doubles as the speaking tube.
  const spine = new CatmullRomCurve3([
    [-.052,.56,-.063],[-.126,.762,-.121],[-.208,1.01,-.20],
    [-.216,1.317,-.289],[-.182,1.526,-.31],[-.101,1.569,-.233],
  ].map(p => new Vector3(...p)));
  const n = 56;
  const frames = spine.computeFrenetFrames(n, false);
  const shaft = spine.getSpacedPoints(n);
  function stem(a: number, t: number, trim = 0) {
    const i = Math.round(t * n);
    const r = .044 + .048 * (1-t) ** 4 + .03*t**7 + trim;
    return shaft[i].clone()
      .addScaledVector(frames.normals[i], r*sin(a*turn))
      .addScaledVector(frames.binormals[i], r*cos(a*turn));
  }
  add(m.brass, surface(28,n,stem,true));
  for (let i = 0; i < 8; i++) {
    add(i % 2 ? m.edge : m.antique, wire(t => stem(i/8 + t*.14,t),.0035,n,6));
  }
  for (const i of [2,6]) {
    add(m.filament, wire(v => {
      const t = (12 + v*35) / n;
      return stem(i/8 + t*.14,t,.003);
    }, .0022,35,5));
  }
  for (const [i,r] of [[5,.012],[7,.004],[11,.012],[12,.003],[37,.005],[38,.009],[47,.013]]) {
    add(i === 11 || i === 38 ? m.wine : m.edge, wire(a => stem(a,i/n), r,32,7,true));
  }
  add(m.brass, pipe([[-.073,.61,-.052],[.005,.775,-.023],[-.039,.947,-.016],
    [-.165,1.112,-.097],[-.204,1.291,-.272]],.022,40,14));
  add(m.edge, pipe([[-.122,.68,-.099],[-.266,.86,-.186],[-.277,1.053,-.245],[-.212,1.189,-.25]],.013));
  add(m.wine, oval(-.109,1.567,-.241,.114,.103,.09));
  for (const s of [-1,1]) {
    add(m.brass, oval(-.109+.092*s,1.567,-.241,.023,.074,.074));
    add(m.edge, oval(-.109+.113*s,1.567,-.241,.01,.037,.037));
  }
  mount();
}

// The flower has two stops on its cam. The shell, lip and goldwork all follow
// the same meridians between the furled and fully flared profiles.
function bloom(bell: Group, m: Finishes) {
  const petals = 7;
  const glaze = (emissive: number) => new MeshStandardMaterial({
    roughness: .235, metalness: .14, vertexColors: true, emissive, emissiveIntensity: .22,
  });
  const inner = glaze(0xff7331);
  const outer = glaze(0x972313);
  const colors = [0x561613,0xc93019,0xf48142,0xffdfa8,0xb52e19,0x752317].map(c => new Color(c));
  function leaf(u: number, v: number, open: boolean, inset = 0) {
    const lobe = sin(PI*u);
    const relief = sin(3 * PI*u) * .004 * v*v;
    const a = (u - .5) * (.995 - .019*v**4) * turn/petals + .135*v - PI/2;
    const r = .062 + (open
      ? .302*v**2.32 + (.069*lobe - .027)*v**4
      : .109*sin(2.85*v**1.67) + lobe * .019*v**3)
      + relief - inset*(1 - v*v);
    const z = open
      ? .457 * (1 - (1-v)**1.63) + .042*lobe*v**3 - .042*v**9
      : .55*v + .035*lobe*v**5;
    const along = z + inset*v*v;
    return new Vector3(r*cos(a), r*sin(a), along);
  }
  function enamel(open: boolean, inside: boolean) {
    const color: number[] = [];
    const paint = new Color();
    const geo = surface(20,32,(u,v) => {
      if (inside) {
        paint.copy(colors[0]).lerp(colors[1],ease(v*2.3))
          .lerp(colors[2],ease((v-.28)*2.1)).lerp(colors[3],ease((v-.63)*2.7));
      } else {
        paint.copy(colors[5]).lerp(colors[4],ease(v*1.8)).lerp(colors[1],v ** 3);
      }
      paint.multiplyScalar(.47 + .53*pow(sin(u*PI), .58) + .035*cos(9*u*turn)).toArray(color, color.length);
      return leaf(u,v,open,inside ? .009 : 0);
    },inside);
    geo.setAttribute('color', new Float32BufferAttribute(color,3));
    return geo;
  }
  function panels(open: boolean) {
    const batches = new Map<Material, BufferGeometry[]>();
    function part(mat: Material, g: BufferGeometry) {
      let batch = batches.get(mat);
      if (!batch) batches.set(mat,batch=[]);
      batch.push(g.deleteAttribute('uv'));
    }
    part(outer,enamel(open,false));
    part(inner,enamel(open,true));
    // Rolled edge with a fine illuminated thread set into the inside of the lip.
    part(m.edge,wire(u => leaf(u,1,open,.004),.0095,28,9));
    part(m.filament,wire(u => leaf(.015+.97*u,.968,open,.009),.0029,24,6));
    for (const side of [0,1]) {
      part(m.brass,wire(t => leaf(side,t,open,.004),.006,26,7));
      part(m.brass,wire(t => leaf(.5+(side-.5)*.865*(1-t*t),.928-.271*t,open,.009),.0026,18,5));
    }
    part(m.edge,wire(v => leaf(.5,.07+.835*v,open),.0035,22,6));
    const bead = leaf(.5,.869,open,.01);
    part(m.brass, oval(bead.x,bead.y,bead.z,.011,.011,.011,10));
    const light = leaf(.5,.869,open,.018);
    part(m.filament, oval(light.x,light.y,light.z,.007,.007,.007,8));
    return batches;
  }
  const furled = panels(false);
  const opening = [0];
  const turnPetal = new Matrix4();
  for (const [material, pieces] of panels(true)) {
    const geo = mergeGeometries(pieces);
    const closed = mergeGeometries(furled.get(material)!);
    geo.morphAttributes.position = [closed.attributes.position];
    geo.morphAttributes.normal = [closed.attributes.normal];
    const mesh = new InstancedMesh(geo, material, petals);
    // One shared drive keeps all seven petals and their trim in register.
    mesh.morphTargetInfluences = opening;
    for (let i = 0; i < petals; i++) mesh.setMatrixAt(i, turnPetal.makeRotationZ(i*turn/petals));
    bell.add(mesh);
  }
  const socket = bench(bell);
  socket.add(m.brass, turned([[0,-.034],[.073,-.034],[.083,.05],[.076,.109],[.063,.148],[.049,.123],[0,.123]])
    .rotateX(PI/2));
  socket.add(m.edge, turned([[.072,.073],[.081,.078],[.081,.09],[.071,.094]]).rotateX(PI/2));
  socket.mount();

  const striker = group(bell,0,0,.108);
  const drop = bench(striker);
  drop.add(m.brass, turned([[0,0],[.034,0],[.032,.063],[.016,.119],[.012,.204],[.02,.24],
    [.059,.293],[.07,.329],[.076,.355],[.073,.371],[0,.371]],40).rotateX(PI/2));
  drop.add(m.edge, turned([[.073,.35],[.079,.354],[.079,.371],[.073,.375]]).rotateX(PI/2));
  drop.add(m.filament, oval(0,0,.373,.068,.068,.064,32));
  drop.add(m.brass, oval(0,0,.429,.035,.035,.019));
  drop.add(m.filament, oval(0,0,.448,.013,.013,.01));
  drop.mount();
  const spark = glow(TONE.light,.38,.43);
  spark.position.set(0,0,.463);
  striker.add(spark);
  return { opening, striker, spark, inner, outer };
}

function serviceArm(body: Group, m: Finishes) {
  const pivot = group(body,.147,.498,.067);
  const { add, mount } = bench(pivot);
  // A parallel pair of rails lifts the salver about a horizontal bearing.
  for (const d of [-1,1]) {
    const x = d*.034;
    add(m.brass, pipe([[x,0,0],[x+.005,.008,.073],[x+.019,.03,.128],[x+.045,.126,.158],
      [x+.055,.156,.159]],.015,30,12));
    add(m.edge, oval(x+.007,.011,.077,.019,.019,.019));
  }
  for (const [x,y,z] of [[0,0,0],[.055,.152,.159]]) {
    add(m.brass,turned([[0,-.071],[.052,-.071],[.062,-.058],[.062,.058],[.05,.072],[0,.072]])
      .rotateZ(-PI/2).translate(x,y,z));
    add(m.wine,oval(x+.07,y,z,.013,.043,.043));
    add(m.edge,oval(x+.081,y,z,.007,.026,.026));
    add(m.filament,oval(x+.086,y,z,.006,.013,.013));
  }
  mount();
  const tray = group(pivot,.055,.152,.159);
  const dish = bench(tray);
  dish.add(m.brass, turned([[0,-.031],[.06,-.031],[.077,.006],[.149,.022],[.204,.048],[.199,.055],[0,.044]])
    .scale(1,1,.69));
  dish.add(m.edge, turned([[.19,.047],[.203,.044],[.21,.054],[.207,.063],[.19,.061],[.19,.047]])
    .scale(1,1,.69));
  dish.add(m.wine, turned([[0,.042],[.19,.047],[.197,.059],[.166,.054],[0,.054]]).scale(1,1,.69));
  dish.add(m.edge, turned([[.106,.054],[.118,.054],[.116,.057],[.106,.057]]).scale(1,1,.63));
  dish.add(m.filament, oval(0,.055,0,.096,.01,.048));
  dish.mount();
  return { pivot, tray };
}

function invitation(tray: Group) {
  const projector = group(tray,0,.063);
  const time = { value: 0 }, strength = { value: 1 }, tint = { value: new Color() };
  const gate = { value: 1 }, height = { value: .25 };
  // A train of standing waves advances from the slot in the tray. Each ribbon
  // carries the bright crest, its reflected edge, and the falloff on both sides.
  const waves = new ShaderMaterial({
    uniforms: { time, strength, tint, gate, height }, transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: /* glsl */ `
      uniform float time, strength, gate, height;
      varying vec4 field;
      void main() {
        float a = position.x;
        float p = fract(time * .1703 + position.z + .125);
        float phase = sin(time * 2.6 - 5.5*p);
        float node = cos(4.*a + time*.33);
        float r = (.058 + (.119+.027*strength)*sqrt(p)) * (1. + .056*node*phase);
        vec3 pt = vec3(r*cos(a), (.012 + p * height) * gate
          + position.y * .022 + node*phase*.013*strength, r*sin(a)*.72);
        vec3 radial = normalMatrix * vec3(cos(a),0.,sin(a)/.72);
        field = vec4(position.y, p, a, normalize(radial).z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pt,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float time, strength, gate, height;
      varying vec4 field;
      void main() {
        float d = abs(field.x);
        float p = field.y;
        float envelope = smoothstep(.0,.17,p) * (1.-smoothstep(.78,1.,p));
        float fire = .5+.5*cos(field.z*3. - time*2.4 + p*5.);
        // As the crest passes the card its centre becomes transparent.
        float overlap = smoothstep(.18,.48,abs(field.w)) *
          smoothstep(.1,.34,p) * (1.-smoothstep(.7,.96,p));
        float w = max(.065, .51*fwidth(field.x));
        float core = 1.-smoothstep(.06, .11+w,d);
        float light = (core + .47 * exp(-3.6*d)) * (1.-.70*overlap);
        vec3 ink = mix(tint * vec3(.95,.44,.19), tint*1.76 + .48*fire, core);
        gl_FragColor = vec4(ink, clamp(light * envelope * gate * (.66+.43*strength),0.,1.));
        #include <colorspace_fragment>
      }`,
  });
  waves.forceSinglePass = true;
  const ripple = new Mesh(mergeGeometries(Array.from({length: 4}, (_,i) =>
    surface(96,1,(u,v) => new Vector3(turn*u,2*v-1,i/4)))),waves);
  ripple.frustumCulled = false;
  ripple.renderOrder = 2;
  projector.add(ripple);

  // A fan of fine shafts links the floating pass to the aperture in the enamel.
  const shafts = new ShaderMaterial({
    uniforms: { time, tint, gate, height }, transparent: true, depthWrite: false,
    side: DoubleSide, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float height;
      varying vec3 local;
      void main() {
        vec3 p = position;
        local = vec3(p.xz, p.y);
        p.y *= height;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float time, gate;
      uniform vec3 tint;
      varying vec3 local;
      void main() {
        float a = atan(local.y * 2., local.x);
        float cone = pow(max(0.,1.-local.z), 3.);
        float rays = pow(.5+.5*cos(21.*a+sin(5.*a-time)), 6.);
        float pulse = .72+.28*cos(8.*a + 11.*local.z - 3.*time);
        gl_FragColor = vec4(tint, (.12 + .48*rays*pulse) * cone * gate);
        #include <colorspace_fragment>
      }`,
  });
  shafts.forceSinglePass = true;
  const light = new Mesh(surface(64,1,(u,v) => {
    const r = .087 + .092*v;
    return new Vector3(r*cos(turn*u),v,.5*r*sin(turn*u));
  }),shafts);
  projector.add(light);
  const pass = new ShaderMaterial({
    uniforms: { time, tint, gate }, transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 v;
      void main(){
        v = position.xy / .075;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float gate,time;
      varying vec2 v;
      float line(float d, float thickness) {
        return 1.-smoothstep(thickness,thickness+fwidth(d),abs(d));
      }
      void main(){
        vec2 p = v;
        vec2 q = abs(p) - vec2(1.47,.78);
        float edge = min(max(q.x,q.y),0.) + length(max(q,0.)) - .15;
        edge = max(edge, .108 - length(vec2(abs(p.x)-1.62,p.y)));
        float trim = line(edge+.039,.024) + .55*line(edge+.135,.009);
        vec2 arch = p + vec2(.725,.055);
        float door = max(abs(arch.x)-.365,-.545-arch.y);
        if(arch.y > .218) door = length(arch-vec2(0.,.218))-.365;
        float emblem = line(door,.032)+line(door+.102,.012);
        float key = min(length(arch - vec2(0.,.071))-.111,
          max(abs(arch.x)-.038+.135*arch.y, max(-arch.y-.26,arch.y)));
        emblem += (1.-smoothstep(-.02,.014,key));
        float rule = line(max(abs(p.x-.52)-.612,abs(p.y-.32)-.017),.013)
          + line(max(abs(p.x-.327)-.411,abs(p.y-.095)-.01),.01);
        if (p.x > -.085 && p.x < 1.16 && abs(p.y+.349)<.155)
          rule += .9*line(cos(p.x*39.),.22+.18*cos(68.*p.x));
        float scan = exp(-9.*pow(abs(p.x-.26*p.y-2.2*sin(time*.86)),2.));
        vec3 amber = tint * vec3(.58,.27,.16);
        vec3 ink = mix(amber,tint*1.9+vec3(.54),clamp(trim+emblem+rule,0.,1.));
        ink += tint*(.21*scan+.055*sin(v.y*118.));
        gl_FragColor = vec4(ink, (.93 + .07*clamp(trim+emblem+rule,0.,1.)) * gate *
          (1.-smoothstep(-.015,.012,edge)));
        #include <colorspace_fragment>
      }`,
  });
  pass.forceSinglePass = true;
  const card = new Mesh(surface(1,1,(u,v) => new Vector3((u-.5)*.25,(v-.5)*.15,0)),pass);
  card.renderOrder = 1;
  projector.add(card);
  const aura = glow(TONE.light,.53,.35);
  aura.position.y = .111;
  projector.add(aura);
  return { time, strength, tint, gate, card, aura, projector, height };
}

export function create(): Candidate {
  const root = new Group();
  const chassis = group(root);
  const m = finishes();
  const right = wheel(m);
  const left = right.clone();
  const wheels = [left,right];
  for (const [i,w] of wheels.entries()) {
    w.position.set((i*2-1)*track,axle,0);
    w.rotation.z = (1-2*i)*PI/2;
    chassis.add(w);
  }
  const rocker = group(chassis,0,axle);
  const body = group(rocker,0,-axle);
  carriage(body,m);
  support(body,m);
  const bell = group(body,-.109,1.567,-.241);
  const flower = bloom(bell,m);
  const { pivot, tray } = serviceArm(body,m);
  const pass = invitation(tray);
  const gold = new Color(0xffb144);
  const mint = new Color(TONE.mint);
  const amber = new Color(0xff8122);
  const hot = new Color(TONE.lightHot);
  let distance = 0;
  return {
    root,
    update(f) {
      const w = f.weight;
      const { listening, thinking, speaking, approved, unbound } = w;
      const waiting = w['needs-you'];
      const t = f.reduced ? 1.7 : f.time;
      const beat = f.reduced ? 0 : f.beat;
      const voice = f.reduced ? .52*speaking : f.voice;
      const yaw = f.reduced ? 0 : f.look.yaw;
      const pitch = f.reduced ? 0 : f.look.pitch;
      const vx = f.reduced ? 0 : f.travel.x;
      const vz = f.reduced ? 0 : f.travel.z;
      const enter = 1 - ease(f.presence);
      const rest = max(unbound,enter);
      const alive = 1 - rest;
      const breath = sin(1.63*t) * alive;
      const chime = .5 + .5*sin(t*2.14);
      const turnIn = -.67*enter - 1.29*unbound + .228*yaw - .21*listening;
      const steer = .84*Math.tanh(1.9*vx);
      const balance = .011*breath + .018*listening - .021*thinking + .03*approved*beat;
      root.visible = f.presence > .001;
      root.scale.setScalar((.01 + .99*ease(f.presence*1.5)) * .904);
      chassis.rotation.y = turnIn + steer + .053*sin(.87*t)*alive;
      rocker.rotation.set(balance+.022*clamp(vz,-1,1),0,-clamp(vx,-1,1)*.017 + thinking*.028);
      distance += (vx*sin(steer)+vz*cos(steer))*f.dt;
      for (let i = 0; i < 2; i++) {
        wheels[i].rotation.x = ((f.reduced ? 0 : distance) - enter*.35
          - (2*i-1)*track*chassis.rotation.y)/axle;
      }

      // The bell cups the speaker's voice, then the clapper answers after it.
      bell.rotation.set(
        clamp(.617 + .063*breath + .22*pitch - .204*listening + .215*thinking
          - .136*speaking + .098*voice - .1*waiting + .27*approved*beat + .406*rest,.36,1.06),
        max(.075, .188 + .154*yaw + .088*sin(t*1.13) - .116*listening
          + thinking*(.274 + .19*sin(t*1.94)) + .177*waiting) - .73*rest,
        .08*breath - .31*listening + .24*thinking - .17*approved,
        'YXZ',
      );
      const fold = clamp(.16-.054*breath - .154*listening + .457*thinking + thinking*.075*sin(3*t)
        - .12*voice + .085*waiting + .17*approved + .94*rest);
      flower.opening[0] = fold;
      flower.striker.rotation.set(.176-.116*fold + .08*voice,
        alive*(.112+.22*speaking+.084*beat)*sin(2.14*t) + .11*thinking,0);
      flower.spark.material.opacity = (.3 + .26*chime + .27*voice + .2*beat)*alive;
      flower.inner.emissiveIntensity = .125 + alive*(.105 + .085*chime + .24*voice + .11*f.night);
      flower.outer.emissiveIntensity = .16 + .45*f.night;
      m.enamel.emissiveIntensity = .18 + .4*f.night;
      m.brass.emissiveIntensity = .12 + .36*f.night;
      m.brass.envMapIntensity = m.edge.envMapIntensity = 1 + 2.3*f.night;
      m.enamel.envMapIntensity = flower.outer.envMapIntensity = 1 + 1.55*f.night;
      m.filament.emissive.copy(hot).lerp(amber,waiting).lerp(mint,approved);
      m.filament.emissiveIntensity = .4 + alive*(.64 + .19*chime + .57*voice + .33*beat);

      const arm = .041*breath + .36*listening + .239*thinking + .16*waiting - .062*approved + .82*rest;
      pivot.rotation.x = arm;
      tray.rotation.set(-arm+.077-.11*waiting, -.33+.27*thinking, -.049-.063*waiting,'XYZ');
      pass.gate.value = ease((f.presence-.34)*1.7) * (1-unbound);
      pass.projector.visible = pass.gate.value > .002;
      pass.tint.value.copy(gold).lerp(amber,waiting).lerp(mint,approved);
      pass.time.value = t;
      pass.height.value = .259 + .069*waiting + .046*voice - .156*approved - .038*listening;
      pass.strength.value = .76 + .15*chime + voice*.46 - .35*listening - .56*approved + .22*waiting;
      pass.card.position.set(0,.141+.012*breath*(1-approved) + .049*waiting + .022*voice - .119*approved,
        .012 + .043*waiting);
      pass.card.rotation.set((-.204 + .089*breath + .084*waiting)*(1-approved) - PI/2*approved,
        (1-approved)*.047*sin(t*1.34) + thinking*(.035 + .38*sin(1.94*t)),.078+.062*breath-.19*thinking);
      pass.aura.material.color.copy(pass.tint.value);
      pass.aura.material.opacity = pass.gate.value*(.24+.16*chime+.16*voice+.14*waiting);
    },
  };
}
