import {
  BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Euler, Float32BufferAttribute,
  Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, NormalBlending, OctahedronGeometry, Quaternion,
  ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, TONE, finish, glow, type Candidate } from './kit';

// A solar koi. The skull is rigid, the tail is almost all sail. Each ray of the fins
// rides the same moving frame as the strip of skin to which it is attached.
const { abs, sin, cos, PI, min, max, exp, hypot } = Math;
const tau = PI * 2;
const clamp = (x: number) => max(0, min(1, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const count = 48, step = 0.015;
/** The fish is modelled small and shown large: the rig carries it up to about a metre long. */
const SIZE = 1.6;
type Point = [number, number, number];

function grid(nx: number, ny: number, point: (u: number, v: number) => Point) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) {
      const u = i / nx, v = j / ny, a = pos.length / 3;
      pos.push(...point(u, v));
      uv.push(u, v);
      if (i && j) idx.push(a - ny - 2, a - 1, a, a - ny - 2, a, a - ny - 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Stations in mm, along the lateral line. The back is arched, the belly much flatter.
function carp() {
  const profile = new CatmullRomCurve3([
    [0, 0, 0], [2, 21, 17], [10, 43, 40], [27, 65, 62], [60, 84, 84], [100, 91, 98],
    [135, 89, 103], [180, 79, 98], [230, 62, 79], [280, 44, 55], [330, 26, 34],
    [361, 19, 26], [387, 17, 25], [399, 10, 17], [403, 0, 0],
  ].map(([x, y, z]) => new Vector3(x, y, z)));
  const g = grid(108, 72, (u, v) => {
    const p = profile.getPoint(u);
    const a = v * tau, top = cos(a);
    return [p.y * sin(a) * 0.001, (p.z * top * (1 + 0.073 * top) - 4 + 5 * sin(p.x * 0.015)) * 0.001, -p.x * 0.001];
  });
  // dP/du is -Z, dP/dv at the crown is +X. Reverse for an outward surface.
  const index = g.index!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 2));
    index.setX(i + 2, a);
  }
  g.computeVertexNormals();
  const normals = g.getAttribute('normal');
  for (let i = 0; i <= 108; i++) {
    const a = i * 73;
    normals.setXYZ(a, 0, normals.getY(a), normals.getZ(a));
    normals.setXYZ(a + 72, 0, normals.getY(a), normals.getZ(a));
  }
  return g;
}

const vertex = /* glsl */`
uniform mat4 bone[48];
const float ROOM = .3, TOP = .31;
uniform float time, spread, life, voice, flap;
varying vec3 n, eye, rest, up;
varying vec2 st;
varying float lengthwise;
void main(){
  st = uv;
  rest = position;
  vec3 p = position;
  float d = -p.z;
  #ifdef VEIL
    // Each sheet is parameterised from its hinge to its scalloped free edge.
    float u = uv.x, v = uv.y, a = v * 2. - 1.;
    float side = sign(p.x), type = abs(p.x);
    float wave = sin(5.*u - 3.0*time + 1.7*a + side);
    float billow = sin(u*3.6 - time*2.1 + a*1.6 + side);
    float rib = sin(v*43.982);
    float hold = smoothstep(0.,.35,u);
    if(type < 1.5){
      // The tail: two deep lobes from one root, like a split sleeve.
      float reach = .19 + .12*a*a + .035*a + .005*rib;
      d = .366 + u*reach;
      float open = (.3+.7*life) * (.9+.2*spread);
      p.y = a*(.02+ .2*pow(u,.8)*open) + u*(.026*billow*life-.02) + u*u*.004*rib;
      p.x = side*(.003+u*open*(.05-.02*a+.016*billow)) + .026*wave*u*life;
    }else if(type < 2.5){
      float fan = spread + .1*wave*life;
      float sweep = u*(.2+.02*a-.055*a*a+.002*rib);
      d = .118 + v*.034 + sweep*(1.05-.78*fan);
      p.x = side*(.078+u*(.05+.16*fan+.016*billow*life-.03*a*a)+.036*sin(3.14*u));
      p.y = -.02-.034*v+u*(-.075*a-.06+.02*wave*life+.05*fan*flap) + .0015*u*rib;
    }else if(type < 3.5){
      d = .112+.19*v+u*(.12+.012*billow);
      p.x = u*(.024*wave+.003*rib)*life;
      p.y = .084-.05*v*v + u*(.165-.125*v+.003*rib+.03*sin(v*3.14))*(.3+.7*life);
    }else{
      d = .215+.05*v + u*(.15-.04*a*a);
      p.x = side*(.03+u*(.034+.026*billow)*life);
      p.y = -.056+.024*v-u*(.066+.028*wave-.025*a)*life;
    }
  #else
    float cover = d-.116+.037*pow(abs(cos(uv.y*6.283)),2.);
    p.x *= 1.+(.06+.143*voice)*smoothstep(-.043,0.,cover)*(1.-smoothstep(0.,.006,cover));
    p.xy *= 1.+.05*voice*smoothstep(.08,.16,d);
  #endif
  lengthwise = d;
  float k = clamp(d/.015,0.,46.99);
  int i = int(k);
  mat4 b = bone[i]*(1.-fract(k))+bone[i+1]*fract(k);
  vec4 local = b*vec4(p.xy,0.,1.);
  float radius = length(local.xz);
  float excess = max(0.,radius-ROOM);
  local.xz *= (ROOM + .07*excess/(excess+.07))/max(ROOM,radius);
  local.y = min(local.y,TOP)+.05*(1.-exp(-max(local.y-TOP,0.)/.05));
  vec4 view = modelViewMatrix*local;
  n = normalMatrix * mat3(b) * normal;
  eye = -view.xyz;
  up = normalize(mat3(b) * normal);
  gl_Position = projectionMatrix*view;
}`;

const fragment = /* glsl */`
uniform vec3 gold, hot, amber, copper, shade, ink, walnut, ceramic, mint;
uniform float time, night, life, voice, need, shown, glad;
varying vec3 n, eye, rest, up;
varying vec2 st;
varying float lengthwise;
float stroke(float d,float w){
  float aa = max(.00001, fwidth(d)*.6);
  return 1.-smoothstep(w-aa,w+aa,abs(d));
}
void main(){
  float d = lengthwise;
  float cut = 1.-smoothstep(shown-.03,shown,d);
  float edge = exp(-abs(d-shown+.032)*95.);
  float chase = pow(max(0.,cos(21.*d-3.3*time)),10.);
  float sweep = exp(-abs(fract(d-.24*time)-.18)*85.);
  vec3 c;
  float opacity;
  #ifdef VEIL
    float u = st.x, v = st.y;
    float ray = v*7.;
    float rib = stroke(.5-abs(fract(ray)-.5),.05);
    float hem = max(stroke(min(v,1.-v),.02),stroke(1.-u,.03));
    float fold = .5+.5*sin(ray*3.14159+.9*sin(u*5.-time*2.));
    // Stained at the root, clear silk in the middle, a bright bound hem. The body of the fin is
    // dense by day so the stone never shows through it, and thins to light at night.
    float stain = 1.-smoothstep(.1,.74,u+.14*fold);
    c = mix(gold,amber,.35+.3*fold);
    c = mix(c,copper*.9,stain*.85);
    c = mix(c,walnut,.5*rib*(1.-night)*(1.-hem));
    c = mix(c,hot,hem*.95);
    c += gold*(.1*chase + .32*night*rib) + hot*edge;
    c = mix(c,c*.62,night*(1.-hem)*.6);
    opacity = mix(.94-.24*u*(1.-fold*.5), .62-.3*u+.12*fold, night);
    opacity = max(opacity,max(hem*.98,rib*.8))*(.5+.5*life);
  #else
    vec3 N = normalize(n);
    float rim = pow(1.-clamp(dot(N,normalize(eye)),0.,1.),2.4);
    float h = cos(st.y*6.283);
    float side = sin(st.y*6.283);
    // Three bold saddles and an unbroken sun on the brow. Big enough to read from across the hall.
    float ripple = .008*sin(h*5.+1.)+.007*sin(side*4.+d*30.);
    float dd = d+ripple;
    float hang = .5+.5*h;
    float saddles = max(max(
      1.-smoothstep(.04,.043,abs(dd-.158)+.05*(1.-hang)+.01*sin(side*3.+1.)),
      1.-smoothstep(.034,.037,abs(dd-.253)+.05*(1.-hang)*(1.+.8*side))),
      smoothstep(.322,.326,dd+.02*hang));
    float marking = saddles;
    float sun = length(vec2((d-.05)*27.,rest.x*29.));
    float crown = (1.-smoothstep(.95,1.03,sun))*smoothstep(.1,.5,h);
    marking = max(marking,crown);
    vec3 W = normalize(up);
    float key = clamp(.5+.46*W.y-.16*W.x+.12*W.z,0.,1.);
    // Pearl above, honey below: a white fish with rust saddles, as solid as porcelain by day.
    vec3 pearl = mix(mix(amber*.62,ceramic,smoothstep(.12,.62,key)),hot,smoothstep(.6,.98,key));
    vec3 rust = mix(copper*.5,mix(copper,amber,.2)*1.15,key);
    c = mix(pearl,rust,marking);
    // A little colour in the cheek.
    c = mix(c,copper*1.25,.5*exp(-pow((d-.083)*62.,2.)-pow((h+.34)*4.2,2.))*(1.-marking));
    // A dark lip round the whole form by day, a bright one by night.
    c = mix(c,walnut*.8,rim*.8*(1.-night));
    c = mix(c,c*vec3(.62,.55,.5),night*.75);
    // Engraved overlapping arcs. Offset alternating rows by half a scale.
    vec2 tile = vec2(d*47.,st.y*20.);
    float y = fract(tile.y+.5)-.5;
    float x = fract(tile.x+.5*floor(tile.y+.5)+.86*y*y)-.5;
    float scales = stroke(x,.032)*smoothstep(.108,.15,d)*(1.-smoothstep(.32,.39,d));
    float gill = stroke(d-.116+.037*h*h,.0024+.0016*voice)*smoothstep(.2,.75,abs(side));
    float glint = pow(max(0.,dot(N,normalize(vec3(-.4,.7,.6)))),27.);
    c = mix(c,mix(c*.66,gold*1.1,max(marking,night)),scales*.75);
    c += gold*(.12*chase+.18*voice)*(.3+.7*night)+hot*(.42*glint+rim*1.5*night+edge);
    c = mix(c,copper*.55,gill*(1.-.6*night));
    float corona = stroke(sun-1.21,.051)*smoothstep(.1,.5,h);
    c = mix(c,mix(amber,hot,.5+.4*sin(time*6.)),crown*need);
    c = mix(c,mint*(1.+.3*night),crown*glad);
    c += (.5+.5*night)*mint*glad*pow(1.-abs(fract(d*1.6-time*.9)-.5)*2.,8.)*.55
      + hot*corona*need;
    opacity = 1.;
  #endif
  float scan = .5+.5*sin(d*1300.-time*6.);
  c += gold*((.05*scan*(1.-smoothstep(.0015,.004,fwidth(d)))+.22*sweep+.075*chase)*night+.1*sweep);
  c = mix(ink*.6+c*.2,c,life);
  gl_FragColor = vec4(c*(1.+.12*night),min(1.,opacity)*cut);
  #include <colorspace_fragment>
}`;

function tube(points: Point[], r: number) {
  return new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p))), 32, r, 8);
}

export function koi(): Candidate {
  const root = new Group(), rig = new Group(), head = new Group();
  root.add(rig);
  rig.add(head);
  const bone = Array.from({ length: count }, () => new Matrix4());
  const uniforms = {
    bone: { value: bone }, time: { value: 0 }, spread: { value: 0 }, flap: { value: 0 }, voice: { value: 0 },
    need: { value: 0 }, glad: { value: 0 }, life: { value: 0 }, night: { value: 0 }, shown: { value: 0 },
    gold: { value: new Color(TONE.light) }, hot: { value: new Color(TONE.lightHot) },
    amber: { value: new Color(TONE.amber) }, copper: { value: new Color(TONE.felt) },
    shade: { value: new Color(TONE.brass) }, ink: { value: new Color(TONE.ink) },
    walnut: { value: new Color(TONE.walnut) }, ceramic: { value: new Color(TONE.ceramic) }, mint: { value: new Color(TONE.mint) },
  };
  const skin = (geometry: BufferGeometry, veil: boolean) => {
    const mat = new ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, uniforms,
      transparent: true, depthWrite: !veil, ...(veil ? { defines: { VEIL: 1 }, side: DoubleSide }: {}),
    });
    mat.forceSinglePass = true;
    const mesh = new Mesh(geometry, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = veil ? 2 : 1;
    rig.add(mesh);
    return mat;
  };
  skin(carp(), false);
  const silk = skin(mergeGeometries([-1, 1, -2, 2, 3, -4, 4].map(id => grid(40, 60, () => [id, 0, 0]))), true);
  const glass = finish(TONE.ink, 0.21, 0.25);
  glass.envMapIntensity = 0.38;
  const lamp = new MeshBasicMaterial({ color: TONE.lightHot });
  const brass = finish(TONE.gilt, 0.24, 0.56, TONE.amber, 0.35);
  const pupils: Group[] = [];
  const barbels: BufferGeometry[] = [];
  const mouth = new Group();
  head.add(mouth);
  const smile: Point[] = [];
  for (let j = -10; j <= 10; j++) {
    const u = j / 10;
    smile.push([0.03 * u, -0.017 + 0.0105 * u * u, 0.0025 - 0.0075 * u * u]);
  }
  head.add(new Mesh(tube(smile, 0.0042), glass));
  mouth.add(new Mesh(new SphereGeometry(1, 32, 18).scale(0.023, 0.011, 0.0035), glass));
  for (const side of [-1, 1]) {
    const orbit = new Group(), pupil = new Group();
    head.add(orbit);
    orbit.position.set(side * 0.0638, 0.012, -0.043);
    orbit.rotation.set(-0.06, side * 0.98, 0, 'YXZ');
    pupil.scale.set(1.28, 1.28, 1.05);
    const ring = new Mesh(new TorusGeometry(0.0302, 0.004, 14, 56), brass);
    orbit.add(ring, pupil);
    pupil.add(new Mesh(new SphereGeometry(1, 40, 24).scale(0.0232, 0.0238, 0.014), glass));
    // The larger light always sits up and to the same side, as if from the oculus.
    pupil.add(new Mesh(new SphereGeometry(1, 18, 12).scale(0.0074, 0.0082, 0.005).translate(-0.0065, 0.0085, 0.0112), lamp),
      new Mesh(new SphereGeometry(0.0031, 12, 8).translate(0.0075, -0.006, 0.0122), lamp));
    pupils.push(pupil);
    barbels.push(tube([[side * 0.033, -0.016, -0.004], [side * 0.046, -0.03, 0.006],
      [side * 0.055, -0.05, 0.004], [side * 0.066, -0.066, -0.012], [side * 0.08, -0.07, -0.03]], 0.0027),
    new SphereGeometry(0.0045, 12, 8).translate(side * 0.08, -0.07, -0.03));
  }
  head.add(new Mesh(mergeGeometries(barbels), brass));
  // By day light needs a little shade to stand in.
  const shade = glow(TONE.walnut, 1.75);
  shade.material.blending = NormalBlending;
  shade.renderOrder = -1;
  shade.position.set(0, 1.25, -0.3);
  root.add(shade);
  const halo = glow(TONE.light, 0.62), brow = glow(TONE.amber, 0.2);
  halo.position.z = -0.2;
  brow.position.set(0, 0.088, -0.05);
  brow.renderOrder = 4;
  head.add(halo, brow);
  // Four pilot lights with split tails, kept just outside the large fish's slipstream.
  const fry = mergeGeometries([
    new SphereGeometry(1, 16, 10).scale(0.012, 0.017, 0.034),
    ...[-1, 1].map(s => new SphereGeometry(1, 10, 6).scale(0.004, 0.007, 0.02).rotateX(s * 0.55).translate(0, s * 0.009, -0.04)),
  ]);
  const scales = finish(TONE.gilt, 0.3, 0.35, TONE.amber, 0.2);
  const shoal = new InstancedMesh(fry, scales, 4);
  shoal.frustumCulled = false;
  rig.add(shoal);
  const bubble = new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader:`
      varying vec3 N;
      void main(){
        N = normalMatrix*normal;
        gl_Position = projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec3 hot, gold;
      varying vec3 N;
      void main(){
        vec3 n = normalize(N);
        float spark = smoothstep(.91,.98,dot(n,normalize(vec3(-.45,.56,.6))));
        gl_FragColor = vec4(mix(gold,hot,spark),.22+.76*pow(1.-abs(n.z),.68)+spark);
        #include <colorspace_fragment>
      }`,
  });
  const pearls = new InstancedMesh(new SphereGeometry(0.015, 20, 12), bubble, 8);
  pearls.renderOrder = 3;
  const splash = new InstancedMesh(new OctahedronGeometry(0.019), new MeshBasicMaterial({ color: TONE.mint }), 20);
  rig.add(pearls, splash);
  pearls.frustumCulled = splash.frustumCulled = false;
  const yaw = new Follow(0), pitch = new Follow(0);
  const vx = new Follow(0, 0.056), vy = new Follow(0, 0.056), vz = new Follow(0, 0.056);
  const here = new Vector3(), direction = new Vector3(), size = new Vector3(1, 1, 1);
  const rot = new Quaternion(), bend = new Quaternion(), pose = new Quaternion();
  const e = new Euler(), m = new Matrix4();
  let last = '', flight = 0, circle = 0, tap = 0;
  return {
    root,
    update(f) {
      const { weight: w, reduced, presence, look, night, travel } = f;
      const {
        idle, listening: hear, thinking: think, speaking: talk,
        'needs-you': ask, approved: yes, unbound: off,
      } = w;
      const dt = reduced ? 0 : f.dt, t = reduced ? 3.6 : f.time;
      if (last !== f.mood) {
        last = f.mood;
        if (last === 'approved') flight = 0;
        if (last === 'thinking') circle = 0;
        if (last === 'needs-you') tap = 0;
      }
      flight += dt;
      circle += dt;
      tap += dt;
      const beat = reduced ? 0 : f.beat, voice = reduced ? 0.55 * talk : f.voice;
      const life = 1 - off, phase = 0.63 * t + 0.96, wave = 3.7 * t, drift = sin(phase);
      const ax = yaw.to(look.yaw * life, dt), ay = pitch.to(look.pitch * life, dt);
      // An unhurried patrol that always turns through the front, so its back is never to you.
      const swing = Math.tanh(2.4 * cos(phase)), blink = reduced ? 0 : max(0, 1 - abs((t + 1.1) % 4.3 - 2.1) * 9);
      const loop = (reduced ? 0.39 : circle * 2.48) + 0.48;
      const jump = reduced ? 0.44 : smooth(flight / 1.22);
      const landed = reduced ? 0 : smooth((flight - 1.13) / 0.9);
      const arc = sin(PI * jump), puff = (tap % 3.4);
      const nudge = reduced ? 1 : exp(-(((puff - 0.41) / 0.14) ** 2)) + exp(-(((puff - 0.88) / 0.135) ** 2));
      const dx = vx.to(travel.x, dt), dy = vy.to(travel.y, dt), dz = vz.to(travel.z, dt);
      const speed = hypot(dx, dz), move = smooth(hypot(speed, dy) / 0.42);
      const heading = Math.atan2(dx, dz), incline = -Math.atan2(dy, speed);
      const arrive = smooth(presence * 2.6);
      rig.visible = presence > 0.001;
      rig.scale.setScalar(arrive * SIZE);
      rig.position.y = 1.25 - 0.2 * (1 - presence);
      head.position.set(0, 0, 0);
      // To the front: a three-quarter turn with the tail brought round beside the cheek.
      rot.setFromEuler(e.set(
        -0.1 * off - 0.2 * hear - 0.05 * talk - 0.02 * ask - 0.2 * nudge * ask + ay * (0.22 + 0.66 * (hear + talk + ask)),
        ax * (0.26 + 0.74 * (hear + talk + ask)) + 0.2 * hear + (0.66 + 0.12 * sin(t * 1.3)) * talk + 0.12 * ask + 1.1 * off,
        0.22 * hear - 0.12 * ask + 0.05 * sin(t * 1.8) * life, 'YXZ'));
      pose.setFromEuler(e.set(-0.1 + 0.07 * sin(2 * phase) + 0.22 * ay, 0.5 * swing + 0.24 * ax, 0.16 * swing * drift, 'YXZ'));
      rot.slerp(pose, idle);
      pose.setFromEuler(e.set(0.13 * ay, PI / 2 - 0.24 + 0.15 * ax, loop, 'ZXY'));
      rot.slerp(pose, think);
      pose.setFromEuler(e.set(-0.95 * cos(PI * jump) - 1.3 * landed, -1.1 + 0.36 * landed, -0.2, 'YXZ'));
      rot.slerp(pose, yes);
      rot.slerp(pose.setFromEuler(e.set(incline, heading, 0.15 * sin(wave), 'YXZ')), move);
      head.quaternion.copy(rot);
      here.copy(head.position);
      size.setScalar(1);
      for (let i = 0; i < count; i++) {
        const s = i * step, flex = smooth((s - 0.084) / 0.14);
        const sway = (0.021 + 0.016 * move + 0.012 * voice) * life * sin(wave - 13 * s);
        const curve = (0.034 * swing * idle + 0.036 * hear + 0.024 * talk - 0.04 * ask + 0.022 * off) * (1 - move);
        const arch = (think * 0.119 + yes * (0.045 - 0.085 * landed) - 0.02 * hear + 0.012 * ask - 0.012 * talk - 0.007 * idle - 0.01 * off) * (1 - move);
        bend.setFromEuler(e.set(flex * (arch + 0.008 * life * sin(wave - 12 * s)), flex * (curve + sway * (1 - 0.72 * think)), 0));
        rot.multiply(bend);
        bone[i].compose(here, rot, size);
        here.add(direction.set(0, 0, -step).applyQuaternion(rot));
      }
      // Hang the fish from its middle, so whatever shape it takes stays over its own mark.
      direction.set(0, 0, 0);
      for (let i = 2; i < count; i += 11) direction.add(here.setFromMatrixPosition(bone[i]));
      direction.multiplyScalar(-1 / 5);
      direction.x += (1 - move) * 0.04 * drift * idle;
      direction.y += (1 - move) * (0.02 * sin(2 * phase) * idle + 0.02 * hear + 0.03 * talk - 0.03 * ask - 0.2 * off
        + yes * (0.15 * arc + 0.03 * landed)) + life * (0.008 * sin(t * 1.9) + 0.017 * beat + 0.009 * voice);
      direction.z += (1 - move) * (0.05 * hear + 0.04 * talk + ask * (0.06 + 0.045 * nudge));
      // The nose may come right up to the edge of its ground, never past it.
      const nose = hypot(head.position.x + direction.x, head.position.z + direction.z), over = max(0, nose - 0.325) / max(0.325, nose);
      direction.x -= over * (head.position.x + direction.x);
      direction.z -= over * (head.position.z + direction.z);
      head.position.add(direction);
      for (let i = 0; i < count; i++) {
        here.setFromMatrixPosition(bone[i]).add(direction);
        bone[i].setPosition(here);
      }
      uniforms.time.value = t;
      uniforms.life.value = life;
      uniforms.flap.value = sin(t * 4.6);
      uniforms.spread.value = (0.2 + 0.95 * hear + 0.25 * talk + 0.34 * voice + 0.22 * beat + 0.19 * yes) * life * (1 - 0.6 * move);
      uniforms.voice.value = voice;
      uniforms.need.value = ask;
      uniforms.glad.value = yes;
      uniforms.shown.value = 0.719 * presence;
      uniforms.night.value = night;
      mouth.position.set(0, -0.011 - 0.006 * voice, 0.001);
      mouth.scale.set(1 - 0.2 * voice, 0.14 + 1.2 * voice, 1);
      for (let i = 0; i < 2; i++) {
        pupils[i].position.set(0.005 * ax, -0.007 * ay, 0);
        pupils[i].parent!.scale.y = (1 - 0.9 * off + 0.08 * hear) * (1 - 0.92 * blink);
      }
      brass.emissiveIntensity = life * (0.38 + 0.45 * night);
      lamp.color.set(TONE.lightHot).multiplyScalar(0.16 + 0.84 * life);
      halo.material.opacity = life * (0.04 + 0.42 * night + 0.06 * voice);
      shade.material.opacity = 0.42 * presence * (1 - night) * (0.4 + 0.6 * life);
      silk.depthWrite = night < 0.5;
      scales.emissiveIntensity = 0.12 + 0.6 * night;
      brow.material.opacity = ask * (0.62 + 0.46 * nudge);
      const flock = smooth((presence - 0.53) / 0.47) * (idle + hear + 0.62 * talk + 0.5 * ask) * (1 - move * 0.15);
      shoal.visible = flock > 0.02;
      for (let i = 0; i < 4; i++) {
        const side = i % 2 ? 1 : -1, s = (i === 0 || i === 3 ? 26 : 19);
        direction.set(side * (0.186 + 0.05 * sin(t * 1.9 + i)), -0.132 + 0.05 * sin(i * 4 + t * 2.2) - 0.036 * i, 0.022 * cos(wave + i)).applyMatrix4(bone[s]);
        const r = min(1, 0.33 / hypot(direction.x, direction.z));
        direction.x *= r;
        direction.z *= r;
        direction.y = max(-0.38, min(0.3, direction.y));
        pose.setFromRotationMatrix(bone[s]).multiply(bend.setFromEuler(e.set(0.18 * sin(t * 2 + i), 0.24 * sin(t * 6 + i), 0)));
        shoal.setMatrixAt(i, m.compose(direction, pose, size.setScalar(flock * (1 - 0.09 * i))));
      }
      shoal.instanceMatrix.needsUpdate = true;
      pearls.visible = talk > 0.01;
      for (let i = 0; i < 8; i++) {
        const p = (t * 0.65 + i / 8) % 1;
        const r = sin(PI * p) * talk * (0.61 + 0.4 * sin(36 * i) + 0.45 * voice);
        direction.set(0.048 * sin(i * 37 + t) * p, 0.25 * p, 0.012 + 0.02 * p).add(head.position);
        pearls.setMatrixAt(i, m.makeScale(r, r, r).setPosition(direction));
      }
      pearls.instanceMatrix.needsUpdate = true;
      splash.visible = yes > 0.01;
      for (let i = 0; i < 20; i++) {
        const p = (t * 0.68 + i * 0.4236) % 1, a = i * 2.4 + 0.33 * sin(i);
        const r = sin(PI * p) * yes * (0.78 + 0.78 * beat);
        direction.set(0.32 * p * sin(a), -0.16 + (0.3 + 0.12 * sin(20 * i)) * sin(PI * p), 0.26 * p * cos(a));
        splash.setMatrixAt(i, m.makeScale(0.64 * r, r * 1.52, 0.64 * r).setPosition(direction));
      }
      splash.instanceMatrix.needsUpdate = true;
    },
  };
}
