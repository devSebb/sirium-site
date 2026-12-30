import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry,
  Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TONE, finish, type Candidate } from '../kit';
import { add, cos, cut, limit, pi, sin, type Section } from './form';

type Point = [number, number, number];
const tau = pi * 2;
const Y = new Vector3(0, 1, 0);

function joint(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function wire(parent: Group, m: Material, r: number, points: Point[], closed = false) {
  // Step along the spline directly. Short inlays need no arc length table.
  const path = new CatmullRomCurve3(points.map(p => new Vector3(...p)), closed);
  const steps = points.length===2 ? 1 : points.length*(points.length>16 ? 1 : 3);
  const curve = path.getPoints(steps);
  const xyz:number[]=[], norm:number[]=[], uv:number[]=[], idx:number[]=[];
  const u = new Vector3(), v = new Vector3(), tangent = new Vector3();
  for (let i=0; i<=steps; i++) {
    const p=curve[i];
    tangent.subVectors(curve[i<steps ? i+1 : closed ? 1 : steps],curve[i ? i-1 : closed ? steps-1 : 0]).normalize();
    if (!i) {
      if (Math.abs(tangent.y)<.9) v.set(0,1,0);
      else v.set(1,0,0);
    }
    u.crossVectors(v,tangent).normalize();
    v.crossVectors(tangent,u);
    for (let j=0; j<6; j++) {
      const a=cos(tau*j/6), b=sin(tau*j/6);
      const nx=u.x*a+v.x*b, ny=u.y*a+v.y*b, nz=u.z*a+v.z*b;
      norm.push(nx,ny,nz);
      xyz.push(p.x+r*nx,p.y+r*ny,p.z+r*nz);
      uv.push(j/6,i/steps);
      if(i===steps) continue;
      const k=6*i+j,l=6*i+(j+1)%6;
      idx.push(k,l,k+6,l,l+6,k+6);
    }
  }
  const geom = new BufferGeometry();
  geom.setAttribute('position',new Float32BufferAttribute(xyz,3));
  geom.setAttribute('uv',new Float32BufferAttribute(uv,2));
  geom.setIndex(idx);
  geom.setAttribute('normal',new Float32BufferAttribute(norm,3));
  return add(parent,geom,m);
}

function jewel(parent: Group, m: Material, p: Point, x: number, y = x, z = x) {
  const mesh = add(parent, new SphereGeometry(1, 16, 9), m, ...p);
  mesh.scale.set(x, y, z);
  return mesh;
}

// Turn a stepped profile on a lathe. The steering bearings share the wheel's X axis.
function turned(parent: Group, m: Material, p: Point, profile: number[][], face = false, sides = 44) {
  const geom = cut(profile.map(([d, r]) => [d, r, r]), undefined, sides, 1);
  if (face) geom.rotateX(pi / 2);
  else geom.rotateZ(-pi / 2);
  return add(parent, geom, m, ...p);
}

// Variable-width arcs in the wheel plane, including the crescent ballast.
function race(parent: Group, m: Material, x: number, radius: number, a: number, b: number,
  width: number, depth: number, taper: number) {
  const rows: Section[] = [];
  const n = Math.ceil(5 + 10 * (b - a));
  for (let i = 0; i <= n; i++) {
    const s = i/n;
    const q = (1 - taper) + taper * Math.pow(sin(pi*s), .74);
    rows.push([b-(b-a)*s, depth*q, width*q, radius + width*(1-q), x]);
  }
  add(parent, cut(rows, (p) => {
    const t = p.y;
    p.y = p.z * cos(t);
    p.z *= sin(t);
  }, 8, 1), m);
}

// Bake only rigid pieces in a common local frame. The pivots stay independent.
function bind(g: Group) {
  const bins = new Map<Material, Mesh<BufferGeometry, Material>[]>();
  for (const child of g.children) {
    if (child instanceof Group) bind(child);
    else if (child instanceof Mesh && !child.material.userData.halo) {
      const items = bins.get(child.material) ?? [];
      items.push(child);
      bins.set(child.material, items);
    }
  }
  for (const [mat, meshes] of bins) {
    if (meshes.length < 2) continue;
    const pieces = meshes.map(mesh => {
      mesh.updateMatrix();
      g.remove(mesh);
      if (mesh.position.lengthSq() || mesh.scale.x !== 1 || mesh.scale.y !== 1 || mesh.scale.z !== 1)
        mesh.geometry.applyMatrix4(mesh.matrix);
      return mesh.geometry;
    });
    add(g, mergeGeometries(pieces), mat);
    for (const piece of pieces) piece.dispose();
  }
}

const surface = /* glsl */ `
  varying vec3 N, V, P;
  varying vec2 st;
  varying float h;
  void main(){
    vec4 p = modelViewMatrix * vec4(position,1.);
    V = -p.xyz;
    N = normalMatrix * normal;
    P = position;
    st = uv;
    h = (modelMatrix * vec4(position,1.)).y;
    gl_Position = projectionMatrix * p;
  }`;
const common = /* glsl */ `
  varying vec3 N, V, P;
  varying vec2 st;
  varying float h;
  uniform float clock, dusk, away, breath, speak, openEye, assemble, alert;
  uniform vec3 seal;
  float band(float d, float w){
    float f = max(fwidth(d),.0001);
    return smoothstep(-f, f, w-abs(d));
  }
  float lines(float t, float w) {
    float aa = max(.003,fwidth(t));
    return mix(1.-smoothstep(w-aa*.52, w+aa*.52, abs(fract(t+.5)-.5)),
               w*2., smoothstep(.32, .82, aa));
  }
  float bell(float x){ return exp(-x*x); }
`;

// A projected outer skin. Reflect narrow strips of the hall into the varnish
// and let the interior conductor show through the broad faces of each panel.
const glassSurface = common + /* glsl */ `
  void main(){
    vec3 n = normalize(N), v = normalize(V);
    float g = max(0., 1.-abs(dot(n,v)));
    float fres = pow(g, 3.6);
    vec3 r = reflect(-v,n);
    float strip = bell((r.x+.36+.17*r.y)*9.) * smoothstep(-.34,.34,r.y);
    float arch = bell((r.y-.62+.28*r.x)*16.) * smoothstep(.04,.76, r.z);
    float sky = .5+.5*dot(n, normalize(vec3(-.56,.8,.3)));
    float sweep = fract(h*.51 - clock*.137 + .065*P.z)-.5;
    float pulse = bell(sweep*13.)+.95*bell(sweep*112.);
    float scan = lines((h+.04*P.z)*137.-clock*.62,.078);
    float fleck = lines(st.y*7.-clock*.18,.045)*lines(st.x*82.,.08);
    float lip = smoothstep(.94,1.,abs(st.y*2.-1.));
    float flight = bell((fract(abs(st.x-.5)+clock*.25)-.48)*11.);
    float path = band(st.y-.917,.009)*flight;
    float nearEdge = band(st.y-.09,.006) + band(st.y-.924,.006);
    float wash = bell((assemble - h)*17.);
    vec3 edge = mix(vec3(.11,1.,.54),seal,alert*.65);
    vec3 c = vec3(.0004,.009,.007) + vec3(.002,.126,.042)*pow(sky,3.6)
           + vec3(.003,.03,.024)*g + vec3(.018,.18,.084)*pow(max(0.,-r.x),9.);
    c += vec3(.28,.79,.52)*(.57*strip+.38*arch);
    c += edge*(.024*scan+.045*fleck+.095*nearEdge+.22*lip+.83*path + .098*pulse + .15*pow(g,2.4));
    c += vec3(.46,1.,.73)*(1.12*fres+.87*wash+.055*speak);
    c *= (1.-.23*away)*(1.+dusk*.08);
    gl_FragColor = vec4(c, clamp(.70+.2*sky+.16*g-.2*pulse+.07*scan, .37, .98));
    #include <colorspace_fragment>
  }`;

// Light travels in a second, open volume inside the shell. The axial flutes
// rotate at a different speed from the fine winding around the conductor.
const flutes = common + /* glsl */ `
  void main(){
    float v = st.y;
    float a = st.x + .12*sin(v*4.+clock*.77);
    float flares = pow(.5+.5*cos(6.28318*(a*6.-clock*.22)),5.);
    float shaft = lines(a*12.-clock*.44,.047);
    float spool = bell(7.8*(fract(v*1.45-clock*.53)-.5));
    float edge = pow(max(0.,1.-abs(dot(normalize(N),normalize(V)))),1.8);
    float power = .08+.15*flares+shaft*(.2+.4*spool)+edge*.28;
    power *= .73+spool*.95+speak+.18*breath;
    gl_FragColor = vec4(mix(vec3(.07,.94,.54),seal,alert),power*(1.-.6*away));
    #include <colorspace_fragment>
  }`;

const lamp = common + /* glsl */ `
  void main(){
    vec2 p = P.xy/.082;
    float d = length(p);
    float t = atan(p.y,p.x)/6.28318;
    float radial = lines(t*54.+clock*.07,.155);
    float rim = band(d-.86,.021)+band(d-.948,.01);
    float aperture = .46+.095*speak+.034*breath-.17*away;
    float slit = openEye*(1.12-.35*p.x*p.x);
    float lid = 1.-smoothstep(slit-.05,slit+.03,abs(p.y-.085*p.x*p.x+.03));
    vec3 base = vec3(.002,.028,.024) + vec3(.024,.12,.081)*max(0.,p.y);
    vec3 light = mix(vec3(1.,.55,.16), seal, alert);
    vec3 c = light*(.063 + .25*radial*smoothstep(.53,.83,d)+.4*rim+.38*bell((d-.59)*49.));
    c += light*(.51*bell(d*1.84)+1.8*bell((d-aperture)*20.));
    c += vec3(1.25,1.,.71)*(1.-smoothstep(aperture-.08,aperture,d));
    c += vec3(.28,.69,.55)*(.23+.48*rim)*pow(d,5.);
    c = mix(base,c,lid);
    c += (.68*bell(length(p-vec2(-.4,.53))*8.)+.44*bell(length(p-vec2(.53,-.38))*19.))*vec3(1.,.93,.67);
    gl_FragColor = vec4(c,1.);
    #include <colorspace_fragment>
  }`;

const vellum = common + /* glsl */ `
  void main(){
    vec2 p = st;
    float shine = bell((fract(.59*p.x+.27*p.y-clock*.23)-.5)*14.);
    float etch = lines(p.y*26.-clock*.48,.072);
    float inset = min(min(p.x,1.-p.x)*1.62,min(p.y,1.-p.y));
    float frame = band(inset-.051,.007);
    float d = length((p-vec2(.5,.43))*vec2(1.61,1.));
    float crown = bell(d*5.);
    vec3 c = seal*(.45+.18*p.y+.16*etch+.78*crown+.69*frame+.31*shine);
    c *= vec3(1.,.68,.53)+.26*shine;
    gl_FragColor = vec4(c,.72+.24*frame+.12*shine);
    #include <colorspace_fragment>
  }`;

export function create(): Candidate {
  const root = new Group();
  const uniforms = {
    clock:{value:0}, dusk:{value:0}, speak:{value:0}, breath:{value:0}, away:{value:0},
    seal:{value:new Color(TONE.light)}, openEye:{value:1}, assemble:{value:2}, alert:{value:0},
  };
  const skin = new ShaderMaterial({ uniforms, vertexShader:surface, fragmentShader:glassSurface,
    transparent:true, depthWrite:false });
  const flux = new ShaderMaterial({ uniforms, vertexShader:surface, fragmentShader:flutes,
    blending:AdditiveBlending, transparent:true, depthWrite:false, side:DoubleSide });
  const iris = new ShaderMaterial({ uniforms, vertexShader:surface, fragmentShader:lamp });
  const paper = new ShaderMaterial({ uniforms, vertexShader:surface, fragmentShader:vellum,
    transparent:true, side:DoubleSide, depthWrite:false });
  paper.forceSinglePass = true;
  flux.forceSinglePass = true;
  const gold = finish(0xe1a551,.245,.78,0xab5620,.21);
  const enamel = finish(0x062d29,.204,.53,0x073b33,.18);
  const lit = new MeshBasicMaterial({ color:0xffe6a2, toneMapped:false });
  const trace = new MeshBasicMaterial({ color:0x73ffd4, toneMapped:false });
  const writing = new MeshBasicMaterial({ color:TONE.lightHot, toneMapped:false });
  const dye = new MeshBasicMaterial({ color:TONE.amber, toneMapped:false });

  function aura(g: Group, at: Point, size: number, color: number, strength: number) {
    const m = new ShaderMaterial({
      uniforms:{ tint:{value:new Color(color)}, strength:{value:strength} },
      transparent:true, blending:AdditiveBlending, depthWrite:false,
      vertexShader:`
        varying vec2 u;
        void main(){
          vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);
          p.xy += position.xy * length(modelMatrix[0].xyz);
          u=uv-.5;
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`
        varying vec2 u;
        uniform vec3 tint;
        uniform float strength;
        void main(){
          float r=dot(u,u);
          gl_FragColor=vec4(tint,strength*(.62*exp(-r*23.)+.54*exp(-r*117.)));
          #include <colorspace_fragment>
        }`,
    });
    m.userData.halo = true;
    const mesh = add(g,new PlaneGeometry(size,size),m,...at);
    mesh.renderOrder=9;
    return m.uniforms;
  }

  const steering = joint(root, 0, .295, -.064);
  const wheel = joint(steering);
  const ballast = joint(steering);
  // Thin tyre with a transparent shoulder on each side of its lit tread.
  turned(wheel, skin, [0,0,0], [
    [-.05,.224],[-.065,.239],[-.066,.259],[-.053,.278],[-.034,.286],
    [0,.289],[.034,.286],[.053,.278],[.066,.259],[.065,.239],[.05,.224],
    [0,.222],[-.05,.224],
  ],false,92);
  turned(wheel, enamel,[0,0,0],[
    [-.031,.249],[-.033,.279],[-.024,.29],[.024,.29],[.033,.279],[.031,.249],[-.031,.249],
  ],false,92);
  for (const s of [-1,1]) {
    race(wheel,trace,s*.048,.282,0,tau,.0026,.0026,0);
    race(wheel,gold,s*.063,.242,0,tau,.005,.004,0);
    race(wheel,lit,s*.05,.224,0,tau,.0021,.0021,0);
    for (let i=0;i<3;i++) {
      const a = i*tau/3+.05;
      race(wheel,trace,s*.067,.26,a,a+1.16,.004,.002,.92);
      race(wheel,lit,s*.067,.26,a+1.23,a+1.36,.003,.002,.17);
    }
  }
  // A free-running annular flywheel suspended around a cantilevered axle.
  race(ballast,gold,0,.173,-1.79,1.79,.034,.036,.99);
  race(ballast,enamel,0,.196,0,tau,.011,.018,0);
  for (const s of [-1,1]) {
    race(ballast,lit,s*.029,.188,-1.2,1.2,.003,.003,.15);
    race(ballast,trace,s*.01,.19,1.2,tau-1.2,.002,.003,.08);
    wire(ballast,gold,.009,[[0,0,s*.03],[0,-.006,s*.084],[0,.049,s*.135],[0,.142,s*.107]]);
    wire(ballast,lit,.0024,[[s*.008,0,s*.03],[s*.008,-.006,s*.084],[s*.008,.049,s*.135],[s*.008,.142,s*.107]]);
  }
  wire(ballast,trace,.003,[[0,-.044,0],[0,-.104,.027],[0,-.16,.016],[0,-.191,0]]);
  jewel(ballast,lit,[0,-.172,.009],.014);
  turned(steering, enamel, [0,0,0], [
    [-.097,.001],[-.096,.037],[-.079,.058],[.068,.058],[.085,.046],[.089,.001],
  ]);
  // The fork doubles back over the tyre like a fountain pen nib.
  for (const s of [-1,1]) {
    add(steering, cut([
      [-.026,.004,.014,0,.083*s],[.016,.018,.056,-.013,.085*s],
      [.114,.018,.043,-.081,.093*s],[.218,.015,.046,-.136,.095*s],
      [.29,.026,.084,-.138,.093*s],[.352,.035,.08,-.123,.07*s],
      [.421,.002,.009,-.103,.035*s],
    ],undefined,24),skin);
    wire(steering,gold,.009,[[s*.092,.026,.008],[s*.106,.111,-.053],[s*.107,.235,-.106],
      [s*.107,.314,-.113],[s*.058,.372,-.11]]);
    wire(steering,trace,.0026,[[s*.092,.044,-.044],[s*.106,.122,-.112],[s*.102,.232,-.17],
      [s*.1,.322,-.185],[s*.062,.392,-.137]]);
    turned(steering,gold,[s*.097,0,0],[[-.012,.002],[-.013,.043],[-.008,.052],[.008,.052],[.013,.043],[.012,.002]]);
    jewel(steering,enamel,[s*.109,0,0],.009,.039,.039);
    jewel(steering,lit,[s*.118,0,0],.003,.015,.015);
  }
  const hubGlow = aura(steering,[-.12,0,0],.24,TONE.light,.36);
  aura(steering,[0,-.274,0],.36,0x39ffb1,.29);

  // The articulated trunk pivots just above the fork. Its local datum is the
  // road, so the cross-sections also describe the cable in standing height.
  const hinge = joint(root,0,.639,-.176);
  const trunk = joint(hinge,0,-.639,.176);
  const spine: Point[] = [
    [0,.55,-.186],[0,.687,-.208],[0,.792,-.193],[0,.9,-.148],[0,1.04,-.081],
    [0,1.167,-.042],[0,1.259,-.018],[0,1.334,.023],[0,1.417,.095],
  ];
  wire(trunk,lit,.014,spine);
  const cable = new CatmullRomCurve3(spine.map(p => new Vector3(...p)));
  for (let i=0;i<3;i++) {
    const path:Point[] = [];
    for (let k=0;k<=48;k++) {
      const p = cable.getPoint(k/48);
      const a = i*tau/3+k*.55;
      path.push([p.x+.025*sin(a),p.y,p.z+.025*cos(a)]);
    }
    wire(trunk,i===1?trace:gold,.004,path);
  }
  add(trunk,cut(spine.map(([,y,z],i) => {
    const r = [.023,.082,.048,.062,.089,.105,.051,.054,.019][i];
    return [y,r,r,z];
  }),undefined,32,4),flux);
  const bodyGlow = aura(trunk,[0,.86,-.131],.48,0x47ffae,.34);

  function panel(rows: Section[], slope: number, bands: number[]) {
    const lean = (p: Vector3, a: number) => { p.y += slope*cos(a); };
    add(trunk,cut(rows,lean,44,3),skin);
    for (const i of bands) {
      const [y,w,d,z=0] = rows[i];
      const ring: Point[]=[];
      for (let j=0;j<36;j++) {
        const a = j*tau/36;
        ring.push([w*sin(a),y+slope*cos(a),z+d*cos(a)]);
      }
      wire(trunk,i===0?gold:trace,i===0 ? .005 : .0026,ring,true);
    }
  }
  panel([
    [.614,.083,.119,-.169],[.64,.122,.178,-.17],[.695,.132,.166,-.183],
    [.756,.091,.104,-.19],[.777,.067,.066,-.195],
  ],-.015,[0,4]);
  panel([
    [.801,.067,.067,-.194],[.826,.081,.084,-.186],[.857,.086,.088,-.172],
  ],-.017,[0,2]);
  panel([
    [.893,.084,.09,-.155],[.946,.111,.126,-.126],[1.024,.16,.173,-.088],
    [1.105,.195,.209,-.061],[1.158,.194,.202,-.05],[1.182,.166,.177,-.042],
  ],-.034,[0,5]);
  panel([
    [1.213,.191,.199,-.046],[1.237,.177,.183,-.043],[1.27,.12,.12,-.027],
    [1.279,.08,.081,-.018],
  ],-.031,[0,3]);
  // Gilt split prow and three windswept inlays down the back.
  wire(trunk,gold,.006,[[0,.862,-.065],[0,.922,.015],[0,1.0,.098],[0,1.058,.149],[0,1.12,.159]]);
  for (const s of [-1,1]) {
    wire(trunk,lit,.0022,[[s*.014,.884,-.041],[s*.031,.95,.055],[s*.044,1.01,.112],
      [s*.055,1.063,.143],[s*.116,1.127,.116],[s*.167,1.157,.04]]);
    wire(trunk,gold,.004,[[s*.008,1.083,.159],[s*.046,1.076,.155],[s*.121,1.107,.12],[s*.172,1.134,.055]]);
    wire(trunk,trace,.003,[[s*.05,.917,-.228],[s*.101,1.036,-.23],[s*.11,1.12,-.233],
      [s*.069,1.191,-.229],[0,1.212,-.22]]);
  }
  turned(trunk,gold,[0,1.106,.154],[[-.01,.002],[-.01,.034],[0,.038],[.008,.032],[.008,.001]],true);
  jewel(trunk,lit,[0,1.106,.162],.022,.022,.009);
  // A narrow train of separated vanes stream out of the off shoulder.
  function plume(g: Group, rows: Section[], m: Material, x: number, y: number, z: number) {
    return add(g,cut(rows,undefined,20,3).rotateX(pi/2),m,x,y,z);
  }
  for (let i=0;i<3;i++) {
    const z = -.052+i*.025;
    const y = 1.181-.047*i;
    const len = .404-i*.047;
    plume(trunk,[[-len,.001,.002,-.063],[-len*.63,.016,.025,-.041],
      [-.112,.036,.034,.002],[0,.034,.023],[.06,.002,.002]],skin,.154,y,z);
    wire(trunk,i===0?lit:trace,.0025,[[.154,y+.063,z-len],[.167,y+.058,z-.68*len],
      [.183,y+.026,z-.135],[.18,y+.008,z+.019]]);
  }
  // Twin jewels cap the shoulder spindle.
  for (const s of [-1,1]) {
    const at:Point=[s*.194,1.149,-.042];
    turned(trunk,enamel,at,[[-.05,.001],[-.038,.044],[-.02,.061],[.031,.061],[.044,.045],[.045,.002]]);
    turned(trunk,gold,at,[[-.051,.014],[-.049,.051],[-.038,.062],[.038,.062],[.049,.051],[.051,.014]]);
    jewel(trunk,enamel,[s*.244,1.149,-.042],.011,.046,.046);
    jewel(trunk,lit,[s*.255,1.149,-.042],.004,.022,.022);
    jewel(trunk,gold,[s*.258,1.149,-.042],.004,.012,.012);
    for (let i=0;i<8;i++) {
      const a = i*pi/4;
      const tip = i%2 ? .035 : .042;
      wire(trunk,gold,.0023,[[s*.255,1.149+.028*cos(a),-.042+.028*sin(a)],
        [s*.252,1.149+tip*cos(a),-.042+tip*sin(a)]]);
    }
  }

  // The head is a single long brush stroke. The changing tilt of its
  // elliptical sections carries the brow back to a very thin upturned tip.
  const head = joint(trunk,0,1.448,.08);
  const crown = cut([
    [-.137,.042,.053,-.039],[-.121,.089,.115,-.023],[-.072,.13,.151,-.011],
    [.006,.149,.164,-.005],[.067,.146,.187,-.012],[.107,.132,.201,-.041],
    [.144,.107,.188,-.093],[.174,.075,.157,-.151],[.19,.049,.134,-.214],
    [.201,.03,.101,-.279],[.218,.019,.066,-.344],[.243,.009,.03,-.412],
    [.269,.0001,.0001,-.465],
  ],(p,a,t)=>{ p.y+=.016*cos(a)*sin(t*pi); },56,4);
  add(head,crown,skin);
  // Set the strands on the actual surface, including the concave quill.
  function quill(column:number, first:number, mat:Material, width:number) {
    const trail:Point[]=[];
    const p = crown.attributes.position, n = crown.attributes.normal;
    for (let j=first;j<=48;j+=2) {
      const k = j*56+(56+column)%56;
      trail.push([p.getX(k)+.001*n.getX(k),p.getY(k)+.001*n.getY(k),p.getZ(k)+.001*n.getZ(k)]);
    }
    wire(head,mat,width,trail);
  }
  quill(0,16,lit,.0034);
  quill(28,4,gold,.0031);
  plume(head,[
    [-.464,.001,.001,-.268],[-.262,.017,.014,-.202],[-.156,.039,.037,-.172],
    [-.059,.067,.065,-.119],[.035,.073,.069,-.07],[.115,.02,.021,-.024],
  ],flux,0,0,0);
  const sails: Group[]=[];
  for (const s of [-1,1]) {
    quill(s*15,10,gold,.0038);
    quill(s*7,12,trace,.0022);
    wire(head,gold,.0038,[[s*.044,-.09,.133],[s*.108,-.076,.084],[s*.14,-.041,.022],
      [s*.147,-.027,-.011]]);
    // Three parallel air slots, pinched to a point just above the lamp.
    for(let i=0;i<3;i++) {
      const y=.016+i*.014;
      const z=.111-i*.022;
      wire(head,i===2?lit:gold,.0027,[[s*.16,y,-.017],[s*.15,y+.007,.026],
        [s*(.14+i*.002),y+.014,.061-i*.009],[s*(.111+i*.013),y+.02,z]]);
    }
    // Small directional receivers swing open on the temple bearings.
    const sail = joint(head,s*.144,-.022,-.02);
    sails.push(sail);
    for (let i=0;i<3;i++) {
      const l=.312-.047*i;
      const lift=.124-.046*i;
      const y=.023-i*.022;
      plume(sail,[
        [-l,.0008,.001,-lift],[-.69*l,.008,.012,-lift*.59],
        [-.32*l,.017,.021,-lift*.21],[-.019,.019,.017,0],[.012,.007,.005],
      ],skin,0,y,0);
      wire(sail,i===0?lit:gold,.0027,[[0,y+lift,-l],[s*.009,y+lift*.60,-l*.69],
        [s*.017,y+lift*.21,-l*.32],[s*.022,y,-.026]]);
    }
    turned(head,gold,[s*.15,-.022,-.02],[[-.024,.002],[-.023,.042],[-.017,.048],[.017,.048],[.023,.042],[.024,.002]]);
    jewel(head,enamel,[s*.174,-.022,-.02],.009,.038,.038);
    jewel(head,trace,[s*.183,-.022,-.02],.004,.022,.022);
    jewel(head,gold,[s*.185,-.022,-.02],.005,.014,.014);
  }

  const beacon = joint(head,0,-.016,.116);
  turned(beacon,enamel,[0,0,0],[
    [-.113,.018],[-.088,.068],[-.042,.098],[.001,.108],[.028,.104],[.056,.091],[.059,.08],[.051,.069],
  ],true,64);
  turned(beacon,gold,[0,0,0],[
    [.023,.102],[.026,.108],[.033,.109],[.038,.105],[.039,.096],
    [.05,.094],[.062,.089],[.064,.083],[.059,.08],[.056,.079],
  ],true,64);
  turned(beacon,lit,[0,0,0],[[.041,.095],[.047,.094]],true,64);
  // Keep lens coordinates in optical space for the iris and shutter.
  add(beacon,cut([[.057,.082,.082],[.069,.072,.072],[.08,.045,.045],[.084,.00001,.00001]],
    undefined,64,5).rotateX(pi/2),iris);
  const lampGlow = aura(beacon,[0,.003,.095],.37,TONE.light,.34);

  // One cantilevered sorting arm. A sliding rod inside each brass cheek
  // accommodates the small length changes as the suspension rocks.
  const upper = joint(trunk), fore = joint(trunk), palm = joint(trunk);
  const start = new Vector3(-.202,1.149,-.042);
  const elbow = new Vector3(), wrist = new Vector3(), axis = new Vector3();
  function strut(g: Group, a: Vector3, b: Vector3) {
    g.position.copy(a);
    axis.subVectors(b,a);
    g.scale.y = axis.length()/.35;
    g.quaternion.setFromUnitVectors(Y,axis.normalize());
  }
  for (const g of [upper,fore]) {
    const isUpper = g===upper;
    const w = isUpper ? .049 : .044;
    add(g,cut([
      [.035,w*.63,w*.69],[.062,w,w],[.11,w*1.03,w],[.265,w*.7,w*.68],
      [.3,w*.59,w*.56],[.318,w*.45,w*.45],
    ],undefined,28),gold);
    add(g,cut([
      [.08,w*1.02,w],[.1,w*1.13,w*1.16],[.14,w*1.12,w*1.16],
      [.201,w*.94,w*.97],[.251,w*.82,w*.84],
    ],undefined,32),skin);
    for (const s of [-1,1]) {
      wire(g,gold,.007,[[s*w,.041,0],[s*w*1.13,.094,0],[s*w*.81,.225,0],[s*w*.52,.314,0]]);
      wire(g,lit,.0027,[[0,.041,s*w*.78],[0,.09,s*w*1.18],[0,.145,s*w*1.17],
        [0,.212,s*w*.96],[0,.266,s*w*.71],[0,.314,s*w*.46]]);
    }
    jewel(g,enamel,[0,.339,0],.026,.047,.027);
  }
  const knuckle = joint(trunk);
  turned(knuckle,gold,[0,0,0],[[-.048,.005],[-.044,.035],[-.034,.046],[.033,.046],[.043,.036],[.044,.004]]);
  for (const s of [-1,1]) {
    jewel(knuckle,enamel,[s*.045,0,0],.007,.033,.033);
    jewel(knuckle,lit,[s*.052,0,0],.004,.015,.015);
  }
  jewel(palm,enamel,[0,0,0],.037,.035,.04);
  plume(palm,[
    [-.022,.016,.017],[.002,.04,.023],[.054,.055,.023,-.008],[.078,.05,.015,-.011],[.084,.022,.01,-.012],
  ],gold,0,0,0);
  for (let i=0;i<4;i++) {
    const x = (i-1.5)*.024, len = .155-Math.abs(i-1.2)*.014;
    wire(palm,gold,.01,[[x,.012,.062],[x*1.15,.011,.092],[x*1.22,.019,len-.022],[x*1.28,.031,len]]);
    jewel(palm,lit,[x*1.28,.031,len],.008,.007,.01);
    jewel(palm,enamel,[x*1.15,.011,.092],.0115);
  }
  wire(palm,gold,.012,[[.037,.008,.018],[.064,.021,.05],[.068,.046,.081],[.059,.054,.094]]);
  jewel(palm,trace,[0,.031,.057],.027,.005,.021);
  const fan = joint(palm,0,.03,.062);
  add(fan,cut([[0,.024,.009],[.04,.083,.014],[.088,.123,.012]],undefined,28),flux);

  // Separate front, back and hinged triangular flap. The tip of the seal
  // follows the paper as it opens, leaving the border readable edge-on.
  const letter = joint(trunk);
  const flap = joint(letter,0,.092,.011);
  add(letter,new PlaneGeometry(.298,.184),paper);
  const f = new BufferGeometry();
  f.setAttribute('position',new Float32BufferAttribute([-.149,0,0,0,-.113,.003,.149,0,0],3));
  f.setAttribute('uv',new Float32BufferAttribute([0,1,.5,.39,1,1],2));
  f.setIndex([0,1,2]);
  f.computeVertexNormals();
  add(flap,f,paper);
  function rule(g: Group, a:Point,b:Point,r=.003) { wire(g,writing,r,[a,b]); }
  for (const s of [-1,1]) {
    rule(letter,[s*.149,-.092,0],[s*.149,.092,0]);
    rule(letter,[-.149,s*.092,0],[.149,s*.092,0]);
    rule(letter,[s*.149,-.092,.002],[s*.028,.001,.002],.0022);
    rule(flap,[s*.149,0,0],[0,-.113,.005],.0038);
    rule(letter,[s*.149,.092,-.004],[0,-.021,-.005],.002);
    for (let i=0;i<3;i++) {
      rule(flap,[s*.02,-.096-i*.006,.008],[s*(.051-i*.009),-.096-i*.006,.008],.0013);
    }
  }
  const stamp = joint(flap,0,-.101,.013);
  turned(stamp,dye,[0,0,0],[[-.009,.001],[-.008,.025],[-.005,.028],[.004,.028],[.009,.024],[.01,.001]],true);
  turned(stamp,writing,[0,0,0],[[.009,.024],[.012,.023],[.012,.021]],true);
  const initial = joint(stamp);
  wire(initial,writing,.0021,[[.009,.009,.012],[0,.013,.012],[-.009,.008,.012],
    [-.006,.002,.012],[.007,-.003,.012],[.009,-.009,.012],[0,-.013,.012],[-.009,-.009,.012]]);
  const receipt = joint(stamp);
  wire(receipt,writing,.0028,[[-.011,0,.012],[-.003,-.006,.012],[.011,.008,.012]]);
  const mailGlow = aura(letter,[0,0,.044],.54,TONE.amber,.33);

  bind(root);
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return;
    if (mesh.material === skin) mesh.renderOrder=2;
    if (mesh.material === paper) mesh.renderOrder=4;
  });

  const honey = new Color(0xffb639), mint = new Color(TONE.mint), amber = new Color(0xff7914);
  const cream = new Color(TONE.lightHot), jade = new Color(0x73ffd4);
  let ride = 0;
  return { root, update(frame) {
    const {weight:w, reduced, night, presence} = frame;
    const t = reduced ? 2.4 : frame.time;
    const beat = reduced ? 0 : frame.beat;
    const ask = w['needs-you'], yes = w.approved, hear = w.listening, talk = w.speaking;
    const away = w.unbound, read = w.thinking;
    const voice = reduced ? talk*.5 : frame.voice;
    const dx = reduced ? 0 : Math.tanh(frame.travel.x*2.2);
    const dz = reduced ? 0 : Math.tanh(frame.travel.z*2.2);
    const speed = Math.min(1,Math.hypot(dx,dz));
    const yaw = reduced ? 0 : frame.look.yaw;
    const pitch = reduced ? 0 : frame.look.pitch;
    const turn = 1-presence, dip = sin(beat*pi*.93);
    const rock = sin(t*1.57), breathe = sin(t*2.16+.45);
    const pulse = .5+.5*sin(2.54*t);
    const low = Math.min(1,away+.78*speed+.94*turn);
    const nod = yes*(.1+.32*beat);
    root.visible = presence>.003;
    root.scale.setScalar(Math.max(.001,limit(presence*3.1)));
    hinge.scale.setScalar(Math.max(.001,limit((presence-.14)*1.94)));
    hinge.rotation.set(.019*rock + .08*hear + .053*ask + .029*read + .03*yes*beat
      + .035*dz + .044*speed - .051*turn, .17*dx+.51*away+.56*turn+.12*yaw,
      -.03-.03*hear-.031*sin(t*1.21)*w.idle-.066*dx+.045*read-.04*ask,'YXZ');
    trunk.position.y = -.647 + .009*breathe - .037*low - .023*read - .024*hear - .025*nod;
    steering.rotation.y = .091+.64*dx+.49*away+.54*turn+.045*rock;
    if (!reduced) ride += (frame.travel.x*sin(steering.rotation.y)+frame.travel.z*cos(steering.rotation.y))*frame.dt/.29;
    wheel.rotation.x = reduced ? .32 : ride+.114*rock+turn*2.9+away*.97;
    ballast.rotation.x = -wheel.rotation.x*1.3 - t*.64 - .46*sin(t*1.36) - read*sin(t*3.14)*.97;
    hubGlow.strength.value = .34+.13*pulse+.2*speed;
    bodyGlow.strength.value = .33+.09*breathe+.27*voice;
    const glance = -.012+.039*sin(t*1.57-.63)+pitch*.68+.1*hear+.37*read+.065*ask+nod
      + talk*(.043*sin(t*3.45)+.1*voice)-.076*low;
    const bow = .283*Math.tanh(glance/.283);
    beacon.rotation.x = Math.min(.23,glance-bow+.072*read);
    head.rotation.set(bow, yaw*.71-.14+.085*sin(t*1.35)
      -.24*hear+.15*read-.113*ask-.098*talk+.37*away+.24*dx,
      .054*sin(t*1.52)+.224*hear-.22*read-.08*ask+.081*dip,'YXZ');
    for (let i=0;i<sails.length;i++) {
      sails[i].rotation.set(.027*breathe+.36*hear+.11*voice-.18*low+.07*beat,
        (1-2*i)*(.33*hear+.116*read+.046*pulse+.078*voice),0);
    }

    const reach = ask*(.86+.14*pulse);
    const lift = .062*talk+.034*voice+.103*read-.084*hear+.097*reach+.101*yes+.033*beat;
    elbow.set(-.231-.058*hear-.045*low,.819+.047*read+.023*voice+.074*reach+.011*rock,
      -.037-.082*low+.126*reach+.032*hear);
    wrist.set(-.062-.06*read-.033*yes-.112*low+.018*reach,.838+lift+.012*breathe+.044*low,
      .279+.024*w.idle+.048*reach-.068*read-.067*yes-.196*low+.012*rock);
    strut(upper,start,elbow);
    strut(fore,elbow,wrist);
    knuckle.position.copy(elbow);
    palm.position.copy(wrist);
    palm.rotation.set(-.047+.182*read-.041*voice+.54*low,.773+.14*read-.31*reach+.64*low,-.06+.126*talk);
    const show = Math.max(.001,limit((presence-.27)*1.9)*(1-away)*(1-.44*speed));
    letter.position.set(wrist.x+.054,wrist.y+.055+show*(.121+.013*sin(t*2.16-1.7)+.018*ask),
      wrist.z+.072+.017*reach);
    letter.rotation.set(-.135-.047*rock-.61*read-.035*hear+.073*reach,
      -.448+.144*sin(t*1.23)*read-.12*reach+.07*rock,.056+.047*rock+.23*read-.115*hear);
    letter.scale.setScalar(show*(1+.044*reach));
    letter.visible = fan.visible = show>.02;
    fan.scale.set(show,show*(.76+.14*sin(t*2.16-1.7)+.25*ask),show);
    flap.rotation.x = -(.11+.054*breathe+1.79*talk+.43*voice+.6*hear+.41*read+.59*yes*beat)*(1-yes*.53);
    stamp.position.z = .013+.068*beat*yes+.01*ask*pulse;
    initial.visible = yes<.53;
    receipt.visible = !initial.visible;
    stamp.scale.setScalar(1+.27*ask+.28*yes+.18*beat*yes);

    const blink = Math.pow(Math.max(0, cos(t*1.418+.41)),138);
    uniforms.assemble.value = 2.25*presence;
    uniforms.clock.value = t;
    uniforms.away.value = away;
    uniforms.dusk.value = night;
    uniforms.speak.value = voice;
    uniforms.openEye.value = 1-.958*blink-.15*read-.55*away;
    uniforms.breath.value = breathe+.68*hear;
    uniforms.alert.value = yes+ask;
    uniforms.seal.value.copy(honey).lerp(amber,ask).lerp(mint,yes);
    dye.color.copy(uniforms.seal.value);
    trace.color.copy(jade).lerp(amber,.87*ask).lerp(mint,yes);
    writing.color.copy(cream).lerp(mint,.67*yes).lerp(honey,.44*ask);
    lampGlow.tint.value.copy(uniforms.seal.value);
    lampGlow.strength.value = (.33+.2*voice+.12*pulse)*(1-blink)*(1-.82*away);
    mailGlow.tint.value.copy(uniforms.seal.value);
    mailGlow.strength.value = .37+.11*pulse+.26*reach+.23*yes;
    gold.emissiveIntensity = .21+night*.47;
  }};
}
