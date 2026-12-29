import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, LatheGeometry, Mesh, NormalBlending,
  PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4, type Material,
} from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

const { PI, sin, cos, tanh, max, min } = Math;
const tau = PI * 2;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
function ease(x: number) {
  const t = max(0, min(1, x));
  return t * t * (3 - 2 * t);
}

// Cut around a slanting girdle. The table, the narrower shoulders and the two
// off-axis ends belong to the same convex hull used by the optical shader.
function cut(radius: number, height: number, sides: number, bias: number, plain = false) {
  const belt: Vector3[] = [];
  const apex = new Vector3(radius * bias, height * 0.53, -radius * 0.18);
  const point = new Vector3(-radius * 0.09, -height * 0.47, radius * 0.13);
  const stones = [apex, point];
  for (let i = 0; i < sides; i++) {
    const a = (i - 0.5) * tau / sides;
    const x = sin(a) * radius, z = cos(a) * radius * 0.87;
    const p = new Vector3(x, -0.048 * height + x * 0.25 - z * 0.12, z);
    belt.push(p);
    stones.push(p);
    // A shard is only a point, a girdle and a point, so it stays bold when it is small.
    if (plain) continue;
    const b = a + PI / sides;
    stones.push(new Vector3((0.75 * sin(b) + 0.13 * bias) * radius,
      height * (0.219 + 0.05 * sin(a + bias)), radius * 0.625 * cos(b)));
    if (i % 2 === 0) stones.push(new Vector3(0.64 * sin(b) * radius,
      height * (-0.237 + 0.028 * cos(a)), radius * 0.56 * cos(b)));
  }
  const hull = new ConvexHull().setFromPoints(stones);
  const xyz: number[] = [], bary: number[] = [], planes: Vector4[] = [];
  for (const face of hull.faces) {
    const n = face.normal;
    planes.push(new Vector4(n.x, n.y, n.z, face.constant));
    let edge = face.edge;
    for (let i = 0; i < 3; i++) {
      const p = edge.head().point;
      xyz.push(p.x, p.y, p.z);
      edge = edge.next;
    }
    bary.push(1, 0, 0, 0, 1, 0, 0, 0, 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  g.setAttribute('bary', new Float32BufferAttribute(bary, 3));
  g.computeVertexNormals();
  return { g, planes, belt, point, apex, height, radius };
}
type Cut = ReturnType<typeof cut>;

const gemstone = /* glsl */ `
  varying vec3 p, n, incoming, edges;
  varying mat3 basis;
  uniform vec4 planes[COUNT];
  uniform vec3 fire, sun, ink, gilt, bronze, violet, quartz, walnut, gaze;
  uniform float time, night, power, radius, height, thinking, flash, asleep, phase, yes, heartless;

  // A stylised room in world space. Bright clerestory, dark entablature,
  // sunlit columns, radial ribs of the dome and the central oculus.
  vec3 rotunda(vec3 d) {
    vec3 v = basis * d;
    float a = atan(v.z,v.x);
    float column = .5+.5*cos(a*20.);
    float edge = smoothstep(.75,.84,column);
    float rib = smoothstep(.94,.96,column);
    float y = v.y;
    float windows = smoothstep(-.19,-.16,y)*(1.-smoothstep(.34,.36,y));
    float dome = smoothstep(.52,.54,y);
    vec3 hall = mix(ink*.46,quartz*.065,smoothstep(-.42,-.39,y)) + gilt*.15*edge;
    hall = mix(hall,mix(violet*.11,sun*(.4+2.2*column),edge),windows);
    hall = mix(hall, mix(quartz*.29,bronze*.11,rib), dome);
    hall += sun * (smoothstep(.87,.88,y)*2.8 + 2.2*exp(-abs(y-.438)*82.));
    hall += sun * pow(max(dot(v,normalize(vec3(.4,.46,.78))),0.),50.)*4.;
    return hall*(1.-.61*night);
  }

  // For a ray inside a convex cut the first back-facing plane it crosses
  // is the exit. The runner-up distance tells us when it grazes a rear edge.
  vec3 bounce(vec3 origin, vec3 dir, out vec3 hit, out float rim) {
    float first = 10., second = 10.;
    vec3 normalHit = vec3(0.,1.,0.);
    for (int i=0; i<COUNT; ++i) {
      vec4 plane = planes[i];
      float facing = dot(dir,plane.xyz);
      if (facing > .0001) {
        float t = (plane.w-dot(origin,plane.xyz))/facing;
        if (t < first) {
          second = first;
          first = t;
          normalHit = plane.xyz;
        } else second = min(second,t);
      }
    }
    rim = (second-first)/radius;
    hit = origin + first*dir;
    return reflect(dir,normalHit);
  }
  float fireInside(vec3 start, vec3 end) {
    // The heart: a flame suspended in the stone. It leans toward what it attends to.
    vec3 a = start/radius - gaze, b = end/radius - gaze;
    a.y *= .55; b.y *= .55;
    vec3 ray = b-a;
    float s = clamp(-dot(a,ray)/max(1e-6,dot(ray,ray)),0.,1.);
    vec3 q = a + s*ray;
    // A cut seed of light: hot on the side the sun is on.
    float r = length(q.xz) + abs(q.y)*.72;
    return .05*exp(-4.*dot(q,q)) + (1.-smoothstep(.27,.31,r))*(q.x < 0. ? 2.3 : 1.35);
  }
  void main(){
    vec3 I = normalize(incoming);
    vec3 N = normalize(n);
    vec3 front = reflect(I,N);
    vec3 through = refract(I,N,.64);
    vec3 a, b;
    float gap, gap2;
    vec3 one = bounce(p,through,a,gap);
    vec3 two = bounce(a,one,b,gap2);
    vec3 env = rotunda(one)*.028 + rotunda(two)*.012;
    float grazing = pow(1.-clamp(dot(-I,N),0.,1.),3.);
    float heart = heartless*(fireInside(p,a) + .02*fireInside(a,b));
    float travel = fract(.86*time + phase - 1.37*a.y/height);
    float pulse = thinking*exp(-9.*travel);
    float glint = pow(max(0.,sin(2.1*time+phase*23. + dot(N,vec3(8.,11.,4.)))),32.);
    // Smoky topaz. Each facet takes one of a few clear values from the sun, so the cut reads as
    // drawn planes from across the hall, dark against the stone behind it.
    vec3 W = basis*N;
    float key = dot(W,normalize(vec3(-.52,.62,.59)));
    float plane = .5+.5*key;
    vec3 body = mix(ink*.7,walnut*.4,smoothstep(.2,.66,plane));
    body = mix(body,bronze*.62,smoothstep(.68,.93,plane));
    body = mix(body,mix(fire,gilt,.8*(1.-yes))*.62,smoothstep(.945,.99,plane));
    body = mix(body,body*.5+violet*.15,smoothstep(.15,.75,W.x*.8-W.y*.35)*.7*(1.-yes));
    body = mix(body,fire*(.03+.3*plane*plane*plane),yes*.8);
    body *= 1.-.55*night;
    float light = power*(.5+heart+.46*pulse);
    vec3 colour = body*(.72+.28*min(power,1.4)) + env*mix(fire,bronze,.55*(1.-yes))*.36
      + rotunda(front)*(.008+.4*grazing);
    colour += mix(fire,sun,clamp(heart*.6-.6,0.,.8))*power*(.62*heart+.24*pulse+.16*glint+.08*flash);
    colour += fire*light*night*.06;
    // A very narrow cool fringe, with a warm line just inside it.
    float band = exp(-abs(gap-.063)*43.) + .53*exp(-abs(gap2-.046)*64.);
    colour += violet * band * .4 * (1.-yes);
    float filaments = exp(-gap*37.) + .4*exp(-gap2*49.);
    colour += fire * filaments * (.025 + 1.1*pulse + .27*flash);
    vec3 d = edges / max(fwidth(edges),vec3(.00001));
    float near = min(d.x,min(d.y,d.z));
    float seam = 1.-smoothstep(.5,1.6,near);
    colour = mix(colour,mix(fire,mix(gilt,fire,.35),1.-yes)*(.86+.3*night),seam*(.8+.2*night));
    colour += mix(fire,sun,.48)*seam*(.38*glint+flash*.3+1.7*pulse);
    colour += fire*.035*exp(-min(edges.x,min(edges.y,edges.z))*16.);
    colour = mix(colour,ink + quartz * (.036+.084*abs(N.y)+.031*N.x) + env*.049 + seam*gilt*.2,asleep);
    gl_FragColor = vec4(colour,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function crystal(stone: Cut, phase: number, heart: number) {
  const material = new ShaderMaterial({
    uniforms: {
      planes: { value: stone.planes }, radius: { value: stone.radius }, height: { value: stone.height },
      phase: { value: phase }, fire: { value: new Color(TONE.light) }, sun: { value: new Color(TONE.lightHot) },
      violet: { value: new Color(TONE.violet) }, quartz: { value: new Color(TONE.ceramic) },
      gilt: { value: new Color(TONE.gilt) }, bronze: { value: new Color(TONE.bronze) },
      ink: { value: new Color(TONE.ink) }, walnut: { value: new Color(TONE.walnut) },
      gaze: { value: new Vector3() }, heartless: { value: heart }, night: { value: 0 }, power: { value: 1 }, flash: { value: 0 },
      thinking: { value: 0 }, asleep: { value: 0 }, time: { value: 0 }, yes: { value: 0 },
    },
    defines: { COUNT: stone.planes.length },
    vertexShader: /* glsl */ `
      attribute vec3 bary;
      varying vec3 p, n, incoming, edges;
      varying mat3 basis;
      void main() {
        p = position;
        n = normal;
        edges = bary;
        basis = mat3(normalize(modelMatrix[0].xyz),normalize(modelMatrix[1].xyz),normalize(modelMatrix[2].xyz));
        vec4 world = modelMatrix * vec4(position,1.);
        incoming = (world.xyz - cameraPosition) * basis;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: gemstone,
  });
  return new Mesh(stone.g, material);
}

// Fit the setting to the actual oblique girdle. Two gold fillets stand
// proud of a satin bronze channel, with a claw on every alternate corner.
function setting(stone: Cut, mount: Group) {
  const fit = stone.radius / 0.106;
  const gilt = finish(TONE.gilt, 0.21, 0.78, TONE.brass, 0);
  const bronze = finish(TONE.bronze, 0.35, 0.65, TONE.bronze, 0);
  function band(m: Material, profile: number[][]) {
    const xyz: number[] = [], idx: number[] = [];
    const count = stone.belt.length;
    for (const [r, dy] of profile) {
      for (let i = 0; i < count; i++) {
        const p = stone.belt[i];
        const j = xyz.length / 3, k = i < count - 1 ? j + 1 : j - count + 1;
        xyz.push(p.x * r, p.y + dy * fit, p.z * r);
        if (j >= count) idx.push(j-count,k-count,j,k-count,k,j);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(xyz, 3));
    g.setIndex(idx);
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    mount.add(new Mesh(flat, m));
  }
  band(bronze, [[0.94,-0.011],[1.028,-0.011],[1.052,-0.008],[1.052,0.008],[1.028,0.011],[0.94,0.011]]);
  for (const sign of [-1, 1]) {
    const y = sign * 0.009;
    band(gilt, [[1.01,y-0.002],[1.063,y-0.002],[1.072,y-0.001],[1.072,y+0.001],[1.06,y+0.002],[1.01,y+0.002]]);
  }
  const claws: BufferGeometry[] = [];
  const lamps: BufferGeometry[] = [];
  for (const p of stone.belt) {
    const a = Math.atan2(p.x,p.z);
    const g = new SphereGeometry(1, 8, 4).scale(0.005 * fit,0.022 * fit,0.009 * fit).rotateY(a);
    g.translate(p.x*1.04,p.y,p.z*1.04);
    claws.push(g);
  }
  // Eight compass stars, chased to a sharp ridge like the points on a solar dial.
  for (let i = 0; i < stone.belt.length; i++) {
    const p = stone.belt[i], q = stone.belt[(i+1)%stone.belt.length];
    const centre = p.clone().lerp(q,0.5);
    const across = q.clone().sub(p).normalize();
    const up = new Vector3(0,1,0);
    const outward = new Vector3().crossVectors(across,up).normalize();
    const rays: Vector3[] = [];
    for (let j = 0; j < 8; j++) {
      const r = (j%2 ? 0.0074 : 0.023) * fit;
      rays.push(centre.clone().addScaledVector(across,sin(j*PI/4)*r)
        .addScaledVector(up,cos(j*PI/4)*r*1.49).addScaledVector(outward,0.006*fit));
    }
    const crown = centre.clone().addScaledVector(outward,0.015*fit);
    const pts: number[] = [];
    for (let j = 0; j < rays.length; j++) {
      const left = rays[j], right = rays[(j+1)%8];
      pts.push(...crown.toArray(),...right.toArray(),...left.toArray());
      pts.push(...centre.toArray(),...left.toArray(),...right.toArray());
    }
    const star = new BufferGeometry();
    star.setAttribute('position',new Float32BufferAttribute(pts,3));
    star.setIndex(Array.from({ length: pts.length/3 }, (_,j) => j));
    star.computeVertexNormals();
    star.setAttribute('uv',new Float32BufferAttribute(new Float32Array(pts.length*2/3),2));
    claws.push(star);
    lamps.push(new SphereGeometry(0.0055*fit,12,8).translate(crown.x,crown.y,crown.z));
  }
  const sparks = finish(TONE.brass,0.25,0.27,TONE.light);
  mount.add(new Mesh(mergeGeometries(lamps),sparks));
  mount.add(new Mesh(mergeGeometries(claws),gilt));
  return { gilt, bronze, sparks };
}

// A turned finial that closes one end of a stone, like the tip of a plumb bob.
function ferrule(stone: Cut, at: Vector3, length: number, metal: Material) {
  // The facets leave the tip at this slope, so the collar sits on the stone and not around it.
  const r = 0.5 * length * (at === stone.point ? 2.5 : 2) * stone.radius / stone.height;
  const p = (x: number, y: number) => new Vector2(x, y);
  const g = new LatheGeometry([
    p(0, -0.42 * length), p(0.16 * r, -0.36 * length), p(0.3 * r, -0.2 * length), p(0.24 * r, -0.12 * length),
    p(0.62 * r, 0.02 * length), p(1.02 * r, 0.3 * length), p(1.3 * r, 0.34 * length), p(1.36 * r, 0.39 * length),
    p(1.3 * r, 0.44 * length), p(1.12 * r, 0.46 * length), p(0.9 * r, 0.4 * length),
  ], 28);
  const mesh = new Mesh(g, metal);
  if (at !== stone.point) mesh.rotation.x = PI;
  mesh.position.copy(at);
  return mesh;
}

// A shaft connects two points in the candidate's own coordinate system.
// Its soft edges expand perpendicular to the projected ray.
function shaft() {
  const mat = new ShaderMaterial({
    uniforms: {
      start: { value: new Vector3() }, end: { value: new Vector3() }, tint: { value: new Color(TONE.light) },
      width: { value: 0.01 }, level: { value: 1 }, focus: { value: 0 }, time: { value: 0 },
    },
    transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
    premultipliedAlpha: true,
    vertexShader: /* glsl */ `
      uniform vec3 start, end;
      uniform float width;
      varying vec2 coord;
      void main() {
        coord = vec2(uv.x*2.-1.,uv.y);
        vec4 a = modelViewMatrix * vec4(start,1.);
        vec4 b = modelViewMatrix * vec4(end,1.);
        vec4 p = mix(a,b,uv.y);
        vec2 dir = a.xy*b.z-b.xy*a.z;
        p.xy += normalize(vec2(-dir.y,dir.x)+.000001)*coord.x*width*(.6+uv.y);
        gl_Position = projectionMatrix*p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float level, focus, time;
      varying vec2 coord;
      void main() {
        float x = coord.x, t = coord.y;
        float aa = max(.075,fwidth(x));
        float line = exp(-x*x/(aa*aa))*.075/aa;
        float fall = mix(pow(1.-t,1.7),.68+.32*pow(1.-t,3.),focus);
        float ripple = exp(-8.*fract(time*1.16-t));
        float haze = .13*exp(-x*x*6.);
        float l = level * fall * (.82 + .26*ripple);
        gl_FragColor = vec4(tint,1.);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * (haze+line)*l, .54*l*line);
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(1,1),mat);
  mesh.frustumCulled = false;
  return mesh;
}

// Six overlapping families of caustics. Each passing note excites the pool
// in widening circles. A single concentrated spot marks a pending decision.
function caustics() {
  const mat = new ShaderMaterial({
    uniforms: {
      tint: { value: new Color(TONE.light) },
      time: { value: 0 }, level: { value: 1 }, talk: { value: 0 }, ask: { value: 0 },
      spot: { value: new Vector3() }, voice: { value: 0 }, yes: { value: 0 },
    },
    transparent: true, depthWrite: false, premultipliedAlpha: true,
    vertexShader: /* glsl */ `
      varying vec2 floorPoint;
      void main() {
        floorPoint = position.xy*vec2(1.,-1.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 floorPoint;
      uniform vec3 tint, spot;
      uniform float time, level, talk, ask, voice, yes;
      void main(){
        vec2 p = floorPoint;
        float r = length(p);
        if (r > .59) discard;
        float a = atan(p.y,p.x) + time*.19;
        float pool = .13*exp(-r*r*12.);
        for(int i=0; i<6; ++i) {
          float k = float(i);
          float fan = 6.+k;
          float phase = a*fan + 7.1*k + sin(time*.61+k);
          float s = .087 + .064*k + .052*sin(3.*a+k*3.1);
          float x = (fract(phase/6.2831853)-.5)*6.2831853*r/fan;
          float y = r-s + .12*x;
          float mark = length(vec2(x*1.9,y*.49));
          pool += (.15+.3*pow(.5+.5*sin(phase+5.*a+time),2.))*exp(-mark*95.);
          pool += .09*exp(-abs(y)*140.)*pow(max(0.,cos(phase)),3.);
        }
        float wave = abs(fract(5.7*r-time*1.23)-.5);
        pool += (talk*(.44+.68*voice)+yes*.22)*exp(-wave*23.)*smoothstep(0.,.12,r);
        pool *= level*(1.-smoothstep(.45,.59,r));
        float d = length(p-spot.xz);
        float target = ask*(1.7*exp(-d*37.)+.6*exp(-abs(d-.074)*190.));
        gl_FragColor = vec4(tint,1.);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb*(pool+target),.22*pool+.54*target);
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(1.2,1.2),mat);
  mesh.rotation.x = -PI / 2;
  mesh.position.y = 0.008;
  return mesh;
}

// Narrow starbursts flare on the cut tips at different times. They stay in
// the plane of the lens even as the stone underneath turns end over end.
function twinkle(at: Vector3, size: number) {
  const mat = new ShaderMaterial({
    uniforms: { level: { value: 1 }, tint: { value: new Color(TONE.lightHot) } },
    transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
    premultipliedAlpha: true,
    vertexShader: /* glsl */ `
      varying vec2 p;
      void main(){
        p = uv*2.-1.;
        vec4 centre = modelViewMatrix*vec4(0.,0.,0.,1.);
        centre.xy += position.xy*length(modelMatrix[0].xyz);
        gl_Position = projectionMatrix * centre;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 p;
      uniform float level;
      uniform vec3 tint;
      void main(){
        vec2 q = abs(p);
        float star = exp(-3.2*(q.x+q.y)-90.*q.x*q.y);
        float shape = 1.-smoothstep(.64,1.,length(p));
        float l = (star*1.56 + .19*exp(-9.*dot(p,p)))*level*shape;
        gl_FragColor = vec4(tint,1.);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb*l,min(1.,l*.53));
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(size*0.72,size),mat);
  mesh.position.copy(at);
  mesh.renderOrder = 3;
  return mesh;
}

const UP = new Vector3(0,1,0);
/** Where each of the five opens to when it listens, and its tier and reach as a chime. */
const FAN = [0.5,1.0,0,-1.0,-0.5], TIER = [1.3,0,-1.2,-0.62,0.72], CHIME = [0.33,0.385,0.35,0.36,0.335];
/** Round the point when it asks, with the front left open so nothing hides the beam. */
const OFFER = [0.9,2.15,PI,-2.15,-0.9];

export function prism(): Candidate {
  const aim = new Vector3(), twist = new Quaternion();
  const root = new Group(), choir = new Group(), master = new Group();
  root.add(choir);
  choir.add(master);
  const jewel = cut(0.205,0.86,8,0.3);
  const core = crystal(jewel,0,1);
  master.add(core);
  const { gilt, bronze, sparks } = setting(jewel,master);
  master.add(ferrule(jewel,jewel.point,0.13,gilt));
  const aura = glow(TONE.light,1.25), foot = glow(TONE.light,0.24);
  // By day light needs a little shade to stand in.
  const shade = glow(TONE.walnut,1.7);
  shade.material.blending = NormalBlending;
  shade.renderOrder = -1;
  shade.position.set(0,1.25,-0.3);
  root.add(shade);
  const star = twinkle(jewel.apex,0.3);
  master.add(aura,foot,star);
  foot.position.copy(jewel.point);
  const pool = caustics(), ray = shaft();
  root.add(pool,ray);
  const landing = glow(TONE.amber,0.3);
  root.add(landing);

  // A family of five, no two the same height. Each has its own phase,
  // delay and spring, so a single impulse sounds like a chord.
  const notes = [0.4,0.3,0.36,0.33,0.43].map((height,i) => {
    const stone = cut(height * (i%2 ? 0.25 : 0.215),height,5,i%2 ? -0.26 : 0.37,true);
    const mesh = crystal(stone,(i+1)/7,0.8);
    mesh.add(ferrule(stone,stone.point,height*0.17,gilt));
    const shine = glow(TONE.light,height*0.9);
    shine.position.copy(stone.apex);
    const tip = twinkle(stone.apex,0.2);
    mesh.add(shine,tip);
    choir.add(mesh);
    const beam = shaft();
    const link = shaft();
    choir.add(link);
    root.add(beam);
    return { mesh, stone, shine, beam, tip, link, strike: new Spring(0,340-i*20,14) };
  });
  const yaw = new Follow(0,0.093), pitch = new Follow(0,0.13);
  const bank = new Spring(0,85,12), lean = new Spring(0,98,14);
  const tint = new Color(), champagne = new Color(TONE.light), mint = new Color(TONE.mint);
  const amber = new Color(TONE.amber);
  let last: Mood = 'idle', since = 0, orbit = 0, spin = 0;
  const shineStone = (mesh: typeof core, t: number, night: number, power: number, asleep: number,
    think: number, flash: number, yes: number) => {
    const u = mesh.material.uniforms;
    u.fire.value.copy(tint);
    u.time.value = t; u.night.value = night; u.power.value = power;
    u.thinking.value = think; u.flash.value = flash; u.asleep.value = asleep; u.yes.value = yes;
  };

  return {
    root,
    update(frame) {
      const { reduced, presence, night, weight: w, travel, look } = frame;
      const { idle, listening: hear, thinking: think, speaking: say, 'needs-you': ask, approved: yes, unbound: off } = w;
      const dt = reduced ? 0 : frame.dt, t = reduced ? 1 : frame.time;
      const beat = reduced ? 0 : frame.beat, voice = reduced ? 0.55*say : frame.voice;
      const live = 1-off, birth = ease(presence/0.73);
      if (last !== frame.mood) {
        since = 0;
        if (frame.mood === 'approved') spin = 0;
        last = frame.mood;
      }
      since += dt;
      if (reduced || dt === 0) since = 2;
      if (frame.mood === 'approved') spin = tau * ease(since / 1.04);
      else if (spin > 0) spin = mix(spin,tau,ease(since/0.48));
      // Turn the entire formation until it faces forward, then lift its far
      // side into the fan. Chords through the centre would cut the stone.
      if (reduced) orbit = 0;
      else {
        orbit += dt * (0.197 * idle + 1.37 * think);
        const home = tau * Math.round(orbit / tau);
        orbit = mix(orbit,home,(1-idle-think)*(1-Math.exp(-dt*9)));
      }
      const angle = yaw.to(look.yaw * live,dt);
      const tilt = pitch.to(look.pitch * live,dt);
      const x = bank.to(tanh(travel.x) * live,dt), z = lean.to(tanh(travel.z) * live,dt);
      const pulse = 0.5 + 0.5*sin(3.2*t);
      tint.copy(champagne).lerp(amber,ask).lerp(mint,yes);
      const light = live*(0.83+0.085*sin(t*1.81)+0.24*beat+0.48*voice+0.41*ask*pulse+yes*0.33);
      root.visible = presence > 0;
      choir.position.set(0, 1.25 + 0.014*sin(1.55*t)*live - 0.2*off + 0.016*yes
        + beat*(0.014*yes-0.032*think+0.023*hear) - 0.25*(1-birth), 0.03*ask + 0.034*hear);
      choir.rotation.set(tilt * 0.57 + z*0.15 + ask*(0.42+beat*0.1) - hear*0.11, angle*0.69 + spin,
        -x*0.15 + idle*0.043*sin(t*1.04) - ask*0.12,'YXZ');
      choir.updateMatrix();

      master.rotation.set(tilt*0.43 + 0.08*voice, angle*0.31 + 0.16*sin(0.68*t)*idle
        + 1.4*(1-birth), -0.094*idle + 0.045*hear - 0.052*beat,'YXZ');
      master.scale.setScalar(max(0.0001,birth));
      master.updateMatrix();
      shineStone(core,t,night,light,off,think,beat+voice,yes);
      aura.material.color.copy(tint);
      aura.material.opacity = light*(0.05+0.24*night+0.05*yes+0.08*beat);
      shade.material.opacity = 0.44*presence*(1-night)*(0.5+0.5*live);
      (core.material.uniforms.gaze.value as Vector3).set(0.34*sin(angle*1.3),0.16-0.4*tilt+0.05*sin(t*1.3)*live,0.2);
      star.material.uniforms.level.value = light*(0.24+0.85*beat+1.12*Math.pow(max(0,sin(t*2.13)),16));
      foot.material.color.copy(tint);
      foot.material.opacity = light*(0.29+0.42*ask+0.18*night);
      bronze.emissiveIntensity = night*light*0.17;
      gilt.emissiveIntensity = light*(0.13+0.26*night);
      sparks.emissive.copy(tint);
      sparks.emissiveIntensity = light*1.45;

      const rayU = ray.material.uniforms;
      rayU.start.value.copy(jewel.point).applyMatrix4(master.matrix).applyMatrix4(choir.matrix);
      rayU.end.value.set(0.44*sin(angle),0.011,0.44*cos(angle));
      rayU.tint.value.copy(tint);
      rayU.time.value = t;
      rayU.focus.value = ask;
      rayU.width.value = 0.062;
      rayU.level.value = ask*(1.9+0.26*beat+0.2*pulse)*birth;
      ray.visible = ask > 0.002;
      landing.position.copy(rayU.end.value);
      landing.material.opacity = ask*birth;
      landing.visible = ray.visible;

      const floor = pool.material.uniforms;
      floor.time.value = t;
      floor.tint.value.copy(tint);
      floor.level.value = light*(1.18+0.14*night)*presence;
      floor.talk.value = say; floor.voice.value = voice; floor.yes.value = yes;
      floor.ask.value = ask*birth;
      floor.spot.value.copy(rayU.end.value);

      for (let i = 0; i < notes.length; i++) {
        const { mesh, stone, shine, beam, tip, link, strike } = notes[i];
        const a = (i+0.5)*tau/5;
        const b0 = a + orbit;
        // Linger at the sides and slip quickly past the front, so the family frames the stone.
        const b = b0 + 0.36*sin(2*b0)*(idle+say);
        const s = sin(b), h = cos(b);
        const wake = ease((presence-0.16-i*0.059)/0.48);
        const struck = strike.to(voice*(0.78+0.23*sin(12*t-1.7*i)),dt);
        const delay = frame.mood === 'thinking' ? ease((since-i*0.084)/0.34) : 1;
        const lock = delay*think;
        const drift = idle + think-lock;
        // Idle family, open fan, close colonnade, chimes held out level, a shuttlecock aimed at
        // your feet, star, sleeping bud. Each is a place (px, py, pz) and a way to point (aim).
        const fan = FAN[i], reach = (i === 2 ? 0.4 : 0.44)+beat*0.03;
        const wing = i < 3 ? 1 : -1, tier = TIER[i], out = CHIME[i] + 0.05*struck + 0.016*beat*say;
        const flare = 0.3 + 0.02*pulse - 0.05*beat*ask, sa = sin(a), ca = cos(a);
        const qa = sin(OFFER[i]), qc = cos(OFFER[i]);
        const up = i%2 ? -1 : 1, bob = sin(1.4*t+i*1.9);
        const px = s*0.415*drift + reach*sin(fan)*hear + s*0.268*lock + wing*out*say + qa*flare*ask
          + sa*0.39*yes + sa*0.19*off;
        const py = (0.01 - 0.3*cos(b0) + 0.016*bob)*drift + (reach*cos(fan)-0.07)*hear
          + 0.07*up*lock + (tier*0.21 + 0.012*sin(9*t+i*2)*struck)*say + (-0.21+0.02*pulse)*ask
          + (ca*0.4-0.02)*yes - 0.25*off;
        const pz = h*0.36*drift + (-0.2+0.24*Math.abs(sin(fan)))*hear + h*0.268*lock + 0.03*say
          + qc*flare*ask - 0.13*yes + ca*0.19*off;
        aim.set(
          (0.26*s+0.06*bob)*drift + sin(fan)*hear + 0.02*lock + wing*say + qa*0.72*ask + sa*yes + sa*0.2*off,
          drift + cos(fan)*hear + up*lock + tier*0.42*say + 0.8*ask + ca*yes + off,
          (0.2*h)*drift + 0.16*hear + 0.12*say + qc*0.72*ask + 0.001*yes + ca*0.2*off);
        const spread = 1 + 0.16*(1-wake);
        mesh.position.set(px*spread - 0.05*x, py - 0.12*(1-wake) - 0.03*tanh(travel.y)*live, pz*spread - 0.05*z);
        mesh.scale.setScalar(max(0.0001,wake*(1+0.08*struck+0.04*beat)));
        mesh.quaternion.setFromUnitVectors(UP,aim.normalize())
          .multiply(twist.setFromAxisAngle(UP,(0.42*sin(t*0.77+i)+i)*drift + b*lock + 0.5*i + 0.12*sin(t*19+i)*struck));
        mesh.updateMatrix();
        const l = light*(0.76+0.7*struck+0.26*yes);
        shineStone(mesh,t,night,l,off,lock,beat+struck,yes);
        shine.material.color.copy(tint);
        shine.material.opacity = l*(0.18+0.24*night+0.1*yes);

        const flicker = Math.pow(max(0,sin(2.18*t+2.36*i)),16);
        tip.material.uniforms.level.value = l*(0.13+flicker+0.6*yes+0.37*struck);
        link.visible = lock+yes > 0.002;
        const line = link.material.uniforms;
        line.start.value.copy(mesh.position);
        line.time.value = t+i*0.17;
        line.tint.value.copy(tint);
        line.focus.value = 0.79;
        line.width.value = 0.025;
        line.level.value = wake*l*(lock*2.45+yes*0.63);
        const u = beam.material.uniforms;
        u.start.value.copy(stone.point).applyMatrix4(mesh.matrix).applyMatrix4(choir.matrix);
        u.end.value.set(0.41*sin(b),0.012,0.41*cos(b));
        u.level.value = wake*l*(1-ask-think-yes)*(0.22+0.24*struck);
        u.tint.value.copy(tint);
        u.width.value = 0.034;
        u.time.value = t+i*0.13;
        beam.visible = u.level.value > 0.002;
      }
      for (let i = 0; i < notes.length; i++) {
        const end = notes[i].link.material.uniforms.end.value;
        end.copy(notes[(i+1)%notes.length].mesh.position).multiplyScalar(1-yes);
      }
    },
  };
}
