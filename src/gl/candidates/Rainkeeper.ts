import {
  Color, CylinderGeometry, Euler, Group, LatheGeometry, Mesh, PlaneGeometry,
  ShaderMaterial, Vector2, Vector3, Vector4,
} from 'three';
import { Follow, Spring, TONE, glow, type Candidate, type Mood } from './kit';

const { PI, sin, min, max, hypot, tanh } = Math;
const clamp = (x: number) => min(1, max(0, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

type Act = 'listening' | 'thinking' | 'speaking' | 'needs-you' | 'approved';
const ACTS: readonly Act[] = ['listening', 'thinking', 'speaking', 'needs-you', 'approved'];

/** Sprung mood weights. The two that matter most wind up for a moment before they go. */
function acting() {
  const springs = ACTS.map(() => new Spring(0, 118, 14));
  const out = { listening: 0, thinking: 0, speaking: 0, 'needs-you': 0, approved: 0 };
  let last: Mood = 'idle', since = 9;
  return (mood: Mood, weight: Record<Mood, number>, dt: number) => {
    if (mood !== last) since = 0;
    last = mood;
    since += dt;
    ACTS.forEach((m, i) => {
      const windUp = (m === 'needs-you' || m === 'approved') && since < 0.13;
      out[m] = springs[i].to(dt <= 0 ? weight[m] : mood !== m ? 0 : windUp ? -0.3 : 1, dt);
    });
    return out;
  };
}

// Arms, by pose: elbow, wrist, palm, fingertips, thumb. The left forearm always
// carries the cloth. The right is the one that talks.
type Point = readonly [number, number, number];
type Arm = readonly [Point, Point, Point, Point, Point];
const CLOTH = [38, 48, 40];
const ARM = [0.044, 0.033, 0.03, 0.013, 0.011];
const CARRY: Arm = [[-0.232, 1.085, -0.03], [-0.17, 1.075, 0.2], [-0.145, 1.085, 0.235], [-0.115, 1.09, 0.315], [-0.12, 1.115, 0.255]];
const POSE: Record<Act | 'idle', readonly [Arm, Arm]> = {
  idle: [CARRY, [[0.236, 1.095, -0.035], [0.262, 0.86, 0.035], [0.268, 0.825, 0.048], [0.27, 0.725, 0.07], [0.245, 0.775, 0.085]]],
  listening: [CARRY, [[0.345, 1.225, 0.05], [0.222, 1.462, 0.055], [0.202, 1.49, 0.055], [0.168, 1.592, 0.02], [0.17, 1.512, 0.07]]],
  thinking: [[[-0.2, 1.1, 0.03], [-0.03, 1.1, 0.215], [0, 1.1, 0.23], [0.085, 1.1, 0.235], [0.01, 1.13, 0.24]],
    [[0.16, 1.135, 0.235], [0.07, 1.37, 0.215], [0.055, 1.4, 0.2], [0.03, 1.47, 0.135], [0.03, 1.43, 0.15]]],
  speaking: [[[-0.24, 1.09, -0.01], [-0.225, 1.1, 0.215], [-0.215, 1.115, 0.25], [-0.215, 1.14, 0.33], [-0.185, 1.15, 0.27]],
    [[0.285, 1.13, 0.03], [0.382, 1.02, 0.16], [0.408, 1.024, 0.17], [0.482, 1.066, 0.18], [0.42, 1.077, 0.19]]],
  'needs-you': [CARRY, [[0.275, 1.12, 0.05], [0.345, 1.345, 0.12], [0.375, 1.37, 0.13], [0.45, 1.378, 0.15], [0.335, 1.41, 0.15]]],
  approved: [[[-0.3, 1.17, 0.03], [-0.115, 1.255, 0.14], [-0.085, 1.265, 0.15], [0.005, 1.28, 0.155], [-0.06, 1.3, 0.16]],
    [[0.31, 1.475, 0.01], [0.418, 1.655, 0.05], [0.432, 1.68, 0.055], [0.478, 1.765, 0.06], [0.39, 1.735, 0.07]]],
};

// The cylinder is only a bound. Each eye ray samples the near and far sides of
// concentric curtains. Project the dry volumes onto that same ray, so even
// streaks in front of a shoulder break when they would obscure its outline.
const vertex = /* glsl */ `
  varying vec3 at, eye;
  void main() {
    at = position;
    eye = inverse(modelViewMatrix)[3].xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`;

const rain = /* glsl */ `
  varying vec3 at, eye;
  uniform vec4 joint[50];
  uniform vec3 light, bronze, honey, offer, front;
  uniform vec2 wind;
  uniform float clock, flow, rise, part, speak, voice, off, ask, night, presence, beat;

  float blend(float a, float b, float r) {
    float h = max(r - abs(a-b), 0.);
    return min(a,b) - .25*h*h/r;
  }

  // Distance to a projected, tapering capsule. The anchors are in metres in
  // the actor's space. Nothing here draws a body or writes its depth.
  vec3 ray;
  vec3 reject(vec3 p) { return p-ray*dot(p,ray); }
  float bone(int i, int j) {
    vec4 a=joint[i], b=joint[j];
    vec3 p=reject(at-a.xyz), v=reject(b.xyz-a.xyz);
    float vv=max(.000001,dot(v,v)), t=dot(p,v)/vv;
    float dr=b.w-a.w;
    t=clamp(t+dr*length(p-t*v)/sqrt(vv*max(.000001,vv-dr*dr)),0.,1.);
    return length(p-v*t)-mix(a.w,b.w,t);
  }
  // Limbs are kept apart from the torso so that a sleeve lying across the
  // coat can still be traced by the water running down it.
  float sleeve[2];
  float hollow() {
    float skull=blend(bone(7,8),bone(8,9),.03);
    skull=blend(skull,bone(10,11),.012);
    skull=blend(skull,bone(12,13),.018);
    skull=min(skull,min(bone(14,7),bone(15,7)));
    float d=blend(skull,bone(5,6),.014);
    // Wing collar, shoulders, a nipped waist and the skirt of the coat.
    d=min(d,min(bone(5,42),bone(5,43)));
    float coat=blend(bone(3,4),bone(1,2),.05);
    coat=blend(coat,bone(0,1),.05);
    d=blend(d,coat,.02);
    for (int k=0;k<2;k++) {
      int i=20+k*5, j=30+k*4;
      float arm=blend(bone(3+k,i),bone(i,i+1),.012);
      arm=blend(arm,bone(i+2,i+3),.007);
      arm=blend(arm,bone(i+2,i+4),.008);
      if (k==0) arm=min(arm,blend(blend(bone(38,39),bone(48,49),.045),bone(40,41),.045));
      sleeve[k]=arm;
      d=blend(d,arm,.012);
      float leg=blend(bone(j,j+1),bone(j+1,j+2),.02);
      leg=blend(leg,bone(j+2,j+3),.012);
      d=blend(d,leg,.022);
      d=blend(d,bone(16+2*k,17+2*k),.01);
    }
    return d;
  }

  vec3 hash(float p) {
    vec3 a=fract(vec3(p)*vec3(.1031,.11369,.13787));
    a+=dot(a,a.yzx+19.19);
    return fract((a.xxy+a.yzz)*a.zyx);
  }

  // A train of droplets lives on each meridian. Randomise the spacing,
  // velocity and exposure per thread, keeping the phase continuous on reversal.
  vec2 train(vec3 p, float radius, float seed, float count, float px) {
    float u=(atan(p.x,p.z)/6.2831853+.5)*count;
    vec3 rnd=hash(floor(u)+seed);
    float x=(fract(u)-.5-.56*(rnd.x-.5))*(6.2831853*radius/count);
    float rate=.72+1.35*rnd.y;
    float period=.32+.52*rnd.z;
    float y=fract((p.y+flow*rate)/period+rnd.x)*period;
    float tail=mix(y,period-y,smoothstep(.32,.68,rise));
    float width=.00125+.00286*rnd.y*rnd.y;
    float len=(.023+.083*rnd.x)*(1.+.68*rise);
    float bead=exp(-pow(min(tail,period-tail)/(.006+.008*rise),2.));
    float blur=max(px*.54,.001);
    float w=width*(.57+1.31*bead+.91*rise*bead);
    float core=exp(-x*x/(w*w+blur*blur))*w/sqrt(w*w+blur*blur);
    float streak=exp(-tail/len);
    float lit=core*(.018+.83*streak+.96*bead);
    float haze=exp(-x*x/.00010)*(.008+.185*streak+.21*bead);
    float thread=step(.967,rnd.z)*step(.16,rnd.x)*exp(-x*x/(.000006+blur*blur));
    return mix(vec2(lit,haze),vec2(thread*.52,thread*.04),off);
  }

  void main() {
    ray=normalize(at-eye);
    float d=hollow();
    float px=max(.00035,length(dFdy(ray))*length(eye-vec3(0.,.95,0.)));
    float aa=max(.0006,.66*px);
    float facing=clamp(dFdy(d)/px*(1.-2.*rise),0.,1.);
    float dry=mix(smoothstep(-aa,aa,d),1.,off);
    vec2 side=normalize(ray.xz+vec2(.000001,0.));
    vec3 mid=at-ray*(dot(at.xz,side)/max(.001,length(ray.xz)));
    float h=clamp(mid.y/1.85,0.,1.);
    float radial=length(mid.xz);
    float flare=speak*(.36+.64*voice);
    float bell=sin(3.14159*h);
    float radius=.54-.022*bell-.096*smoothstep(.73,1.,h);
    radius+=flare*(.055-.196*smoothstep(.68,1.,h))+.032*rise*(h-.56);
    float spread=part*(.185+.15*bell+.055*beat);
    float opening=mix(1.,smoothstep(spread-.044,spread+.044,radial),part);
    float rim=exp(-abs(d)/max(.004,aa));
    float mist=exp(-abs(d)/.032);
    float awash=1.-off;
    float pool=smoothstep(.0,.13,h)*(1.-smoothstep(.9,1.,h));
    float volume=(1.-smoothstep(.43,.592,radial))*pool;
    vec2 sum=vec2(0.);
    for (int i=0;i<3;i++) {
      float shell=radius-float(i)*.091;
      float chord=sqrt(max(.0,shell*shell-radial*radial));
      float hide=smoothstep(.0,.084,chord);
      vec3 v=ray*chord/max(.001,length(ray.xz));
      for(int j=0;j<2;j++) {
        vec3 p=mid+v*(1.-2.*float(j));
        float a=p.y/1.85;
        float taper=smoothstep(0.,.049,a)*(1.-smoothstep(.86,1.,a));
        taper*=taper;
        p.xz+=wind*(a-.54);
        p.x+=flare*.042*sin(7.*a-clock*3.);
        float n=float(i);
        vec2 stream=train(p,shell,73.+181.*n,124.-24.*n,px);
        sum+=stream*hide*taper*(1.-.16*n)*(1.-.26*float(j));
      }
    }
    float appear=smoothstep(1.-presence,1.14-presence,h+.14*presence);
    float rainMask=dry*opening;
    // Scattered crowns where drops meet an upward-facing contour.
    vec2 st=vec2(dot(mid.xz,vec2(-side.y,side.x)),mid.y);
    float cell=floor(st.x*64.);
    vec3 sparkle=hash(cell+147.);
    float age=fract(clock*(2.6+2.*sparkle.x)+sparkle.z);
    float bounce=(.014+.06*sparkle.y+.092*flare)*4.*age*(1.-age);
    float along=(fract(st.x*64.)-.5-.52*(sparkle.z-.5))/64.;
    float across=d-bounce;
    float spray=exp(-(along*along+across*across)/(.000007+aa*aa));
    spray*=smoothstep(.06,.42,age)*(1.-smoothstep(.62,1.,age))*facing;
    float splash=(.26+1.27*facing)*rim+(.024+.24*facing)*mist+spray*1.56;
    float flash=(1.+.32*voice+.24*beat);
    float core=sum.x*rainMask*flash;
    float bloom=sum.y*rainMask;
    float veil=volume*rainMask*awash;
    float grain=hash(floor(st.x*113.)+509.).y;
    veil*=.68+.24*grain+.08*sin(44.*st.x);
    veil*=1.-.62*smoothstep(.3,.57,radial)*smoothstep(.05,.22,d);
    float edge=splash*awash*pool;
    edge*=mix(1.,1.-smoothstep(.008,.029,abs(d)),part*(1.-opening));
    float focus=length(reject(at-offer));
    float hold=ask*exp(-focus*focus/.008);
    core*=1.-.97*hold;
    bloom*=1.-.8*hold;
    // When the shower opens, retain a narrow penumbra on pale stone.
    float shade=part*(1.-night)*dry*exp(-abs(d-.022)*32.)*(1.-opening)*pool;
    float cover=clamp(.42*shade+veil*(.98-.6*night)+core*.88+edge*.92+.72*hold,0.,1.);
    vec3 tint=mix(honey,light,clamp(core+edge,0.,1.));
    vec3 rgb=bronze*(veil*(.12+.1*night)+shade*.08) + tint*(core+edge)*.92 + light*bloom*.27;
    // Inside the hollow the air is a little brighter towards its edge, and water
    // clings to whatever lies nearest: a sleeve, two lapels, a bow tie, two studs.
    float within=1.-smoothstep(-.012-aa,0.,d);
    vec3 toEye=normalize(eye-joint[2].xyz);
    float facingUs=smoothstep(-.02,.42,dot(toEye,front));
    float line=0.;
    for (int k=0;k<2;k++) {
      int i=20+5*k;
      float near=smoothstep(.0,.1,dot(mix(joint[i].xyz,joint[i+1].xyz,.7)-joint[2].xyz*vec3(1.,0.,1.)-vec3(0.,joint[i].y,0.),toEye*vec3(1.,0.,1.)));
      line=max(line,exp(-abs(sleeve[k])/max(.0032,aa))*near*.62);
    }
    float clear=smoothstep(-.004,.02,min(sleeve[0],sleeve[1]));
    float lapel=min(bone(42,44),bone(43,44));
    line=max(line,exp(-abs(lapel)/max(.0028,aa))*facingUs*clear*.6*(1.-rise));
    // The shirt front between the lapels catches the light as starched linen would.
    vec3 A=joint[42].xyz, B=joint[43].xyz, C=joint[44].xyz;
    float s1=dot(ray,cross(B-A,at-A)), s2=dot(ray,cross(C-B,at-B)), s3=dot(ray,cross(A-C,at-C));
    float shirt=step(0.,min(s1,min(s2,s3)))+step(max(s1,max(s2,s3)),0.);
    shirt=min(shirt,1.)*facingUs*clear*(1.-rise)*smoothstep(.0,.004,lapel);
    float jewel=min(min(bone(45,46),bone(45,47)),min(bone(44,44),length(reject(at-mix(joint[44].xyz,joint[1].xyz,.42)))-.0085));
    float tie=smoothstep(aa,-aa,jewel)*facingUs*clear;
    float inner=(.007+.15*exp(d/.016))*(1.-.45*night);
    vec3 lining=light*(line*.95+shirt*.34+tie*(1.05+.6*voice))+honey*inner;
    float hide=clamp(line*.6+shirt*.3+tie*.96,0.,1.);
    float keep=within*awash*(1.-hold);
    float cut=mix(smoothstep(-.012-aa,.0,d),1.,off);
    gl_FragColor=vec4(rgb*cut+lining*keep*smoothstep(0.,.06,h),1.);
    #include <colorspace_fragment>
    gl_FragColor.a=cover*cut+hide*keep;
    gl_FragColor*=appear;
  }`;

// A single drop in the hand catches a much sharper image of the light.
function jewel() {
  const profile = [[0,-.046],[.019,-.042],[.034,-.032],[.044,-.015],[.045,.003],
    [.041,.018],[.032,.033],[.019,.052],[.008,.074],[0,.102]];
  const shape = new LatheGeometry(profile.map(p => new Vector2(p[0], p[1])), 48);
  return new Mesh(shape, new ShaderMaterial({
    transparent: true, premultipliedAlpha: true, depthWrite: false,
    uniforms: { gold: { value: new Color(TONE.amber) }, hot: { value: new Color(TONE.lightHot) } },
    vertexShader: /* glsl */ `
      varying vec3 n,v;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        n=normalMatrix*normal; v=-p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 gold,hot;
      varying vec3 n,v;
      void main(){
        vec3 normal=normalize(n);
        float a=max(0.,dot(normal,normalize(v)));
        float spec=pow(max(0.,dot(normal,normalize(vec3(-.46,.31,.85)))),41.);
        vec3 rgb=mix(gold,hot,smoothstep(.46,.87,a))*(.46+.91*a+pow(1.-a,4.))+hot*spec;
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
      }`,
  }));
}

export function rainkeeper(): Candidate {
  const root = new Group(), shower = new Group();
  root.add(shower);
  const joints = Array.from({length: 50}, () => new Vector4());
  const gold = new Color(TONE.light), amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  const u = {
    joint: { value: joints }, offer: { value: new Vector3() }, front: { value: new Vector3(0, 0, 1) }, wind: { value: new Vector2() },
    light: { value: gold.clone() },
    bronze: { value: new Color(TONE.bronze) }, honey: { value: amber.clone() },
    clock: { value: 0 }, flow: { value: 0 }, rise: { value: 0 }, part: { value: 0 },
    speak: { value: 0 }, voice: { value: 0 }, off: { value: 0 }, ask: { value: 0 },
    night: { value: 0 }, presence: { value: 0 }, beat: { value: 0 },
  };
  const curtain = new Mesh(new CylinderGeometry(0.597, 0.597, 1.85, 80).translate(0, 0.925, 0),
    new ShaderMaterial({
      transparent: true, depthWrite: false, premultipliedAlpha: true,
      uniforms: u, vertexShader: vertex, fragmentShader: rain,
    }));
  shower.add(curtain);
  const drop = jewel(), flame = glow(TONE.amber, 0.36);
  drop.renderOrder = 3;
  flame.renderOrder = 2;
  shower.add(drop, flame);

  const ripples = new Mesh(new PlaneGeometry(1.19, 1.19).rotateX(-PI / 2), new ShaderMaterial({
    uniforms: u, vertexShader: vertex,
    transparent: true, depthWrite: false, premultipliedAlpha: true,
    fragmentShader: /* glsl */ `
      varying vec3 at;
      uniform vec3 light;
      uniform float clock, presence, night, off;
      void main(){
        float r=length(at.xz);
        if (r>.592) discard;
        float a=fract(2.9*r-clock*.67);
        float wave=exp(-abs(a-.55)*31.)*smoothstep(.0,.3,r)*(1.-smoothstep(.42,.59,r));
        float shine=(wave*.63+.145*exp(-abs(r-.42)*13.))*(1.-off)*presence;
        // When nobody is on duty the rain has stopped: a still pool with one bright lip.
        float still=off*presence*(1.-smoothstep(.43,.445,r));
        float lip=off*presence*exp(-abs(r-.438)*170.);
        float drop=off*presence*exp(-abs(r-.4*fract(clock*.2+.35))*90.)*(1.-fract(clock*.2+.35))*.5;
        gl_FragColor=vec4(light*(shine*(.3+.24*night)+lip*.55+drop*.4+still*.022),1.);
        #include <colorspace_fragment>
        gl_FragColor.a=shine*.59+max(still*.8,lip*.8);
      }`,
  }));
  ripples.position.y = 0.012;
  shower.add(ripples);

  const gaze = new Follow(0), tilt = new Follow(0), syllable = new Follow(0, 0.06);
  const rotation = new Euler(), p = new Vector3(), neck = new Vector3(), act = acting();
  const sway = new Spring(0, 60, 6);
  function skull(i: number, x: number, y: number, z: number, r: number) {
    p.set(x, y, z).applyEuler(rotation).add(neck);
    joints[i].set(p.x, p.y, p.z, r);
  }
  let flow = 0, clock = 0, stride = 0;
  return {
    root,
    update(f) {
      const { weight: w, night, travel, reduced, presence } = f;
      const off = w.unbound;
      const dt = reduced ? 0 : f.dt, active = 1 - off;
      const a = act(f.mood, w, dt);
      const hear = a.listening, think = a.thinking, speak = a.speaking, ask = a['needs-you'], yes = a.approved;
      const beat = reduced ? 0 : f.beat;
      const voice = syllable.to(w.speaking * (reduced ? 0.6 : f.voice), dt);
      const yaw = gaze.to(f.look.yaw * active, dt), pitch = tilt.to(f.look.pitch * active, dt);
      const dx = tanh(travel.x), dz = tanh(travel.z), speed = min(1, 2 * hypot(dx, dz));
      clock += dt * active;
      // It pours while talking, climbs while thinking and all but hangs in the air while waiting.
      flow += dt * active * (1 - 1.8 * w.thinking - 0.8 * w['needs-you']) * (0.77 + 0.3 * beat + 0.32 * voice + 0.14 * tanh(travel.y));
      stride += dt * speed * 6.2;
      const t = reduced ? 1.38 : clock;
      const step = speed * (reduced ? 0.73 : sin(stride));
      const drag = sway.to(0.09 * dx + 0.05 * (yes - ask) * beat, dt);
      const lean = 0.03 * hear + 0.05 * dx + 0.012 * ask - 0.02 * yes;
      const bob = 0.006 * sin(1.77 * t) + 0.012 * voice + 0.014 * step * step + 0.012 * yes - 0.02 * max(0, -yes) * 4 - 0.02 * max(0, -ask) * 4;
      const bow = 0.05 * ask + 0.03 * hear + 0.02 * think - 0.02 * yes + 0.04 * dz;
      root.visible = presence > 0.001;
      shower.rotation.y = 0.49 * yaw - 1.27 * think;
      u.wind.value.set(0.117 * dx * active, 0.117 * dz * active);
      u.clock.value = t;
      u.flow.value = reduced ? 0.3 : flow;
      u.rise.value = w.thinking;
      u.part.value = w.approved;
      u.speak.value = w.speaking;
      u.voice.value = voice;
      u.off.value = off;
      u.ask.value = w['needs-you'];
      u.night.value = night;
      u.presence.value = presence;
      u.beat.value = beat;
      u.light.value.copy(gold).lerp(mint, w.approved);
      u.honey.value.copy(amber).lerp(mint, w.approved);

      neck.set(lean, 1.425 + bob - 0.012 * hear - 0.012 * think - 0.01 * ask, bow);
      rotation.set(0.86 * pitch + 0.27 * think + 0.12 * yes + 0.1 * ask + 0.07 * voice + 0.12 * beat * w.approved,
        0.51 * yaw + 0.4 * ask - 0.1 * hear + 0.22 * yes, -0.3 * hear - 0.11 * ask - 0.1 * yes + 0.05 * speak * sin(2.1 * t), 'YXZ');
      skull(6, 0, 0.055, 0.002, 0.045);
      skull(7, 0, 0.168, -0.012, 0.095);
      skull(8, 0, 0.098, 0.026, 0.068);
      skull(9, 0, 0.05, 0.05, 0.034);
      skull(10, 0, 0.142, 0.072, 0.016);
      skull(11, 0, 0.112, 0.112, 0.009);
      // Hair brushed back from a neat side parting.
      skull(12, 0.03, 0.226, 0.046, 0.034);
      skull(13, -0.012, 0.196, -0.036, 0.083);
      skull(14, -0.1, 0.135, -0.012, 0.018);
      skull(15, 0.1, 0.135, -0.012, 0.018);
      joints[5].set(lean, 1.4 + bob, bow * 0.9, 0.052);

      const breath = 0.003 * sin(1.77 * t);
      joints[2].set(lean * 0.8, 1.265 + bob, bow * 0.75, 0.118 + breath);
      joints[1].set(lean * 0.4 - 0.006, 1.06 + bob, bow * 0.3, 0.092);
      joints[0].set(-0.01, 0.945 + bob, -0.012, 0.103);
      joints[44].set(lean * 0.6, 1.128 + bob, bow * 0.5 + 0.108, 0.0085);
      joints[45].set(lean, 1.406 + bob, bow + 0.062, 0.009);
      for (let k = 0; k < 2; k++) {
        const s = 2 * k - 1;
        joints[3 + k].set(lean + s * 0.149, 1.352 + bob + 0.028 * k * (hear + yes) - 0.012 * s * ask, bow * 0.85, 0.057);
        joints[42 + k].set(lean + s * 0.072, 1.446 + bob, bow + 0.034, 0.006);
        joints[46 + k].set(lean + s * 0.044, 1.406 + bob + 0.004 * voice * s, bow + 0.07, 0.021 + 0.007 * voice);

        const i = 20 + k * 5;
        for (let n = 0; n < 5; n++) {
          const base = POSE.idle[k][n];
          let x = base[0], y = base[1], z = base[2];
          for (const m of ACTS) {
            const q = POSE[m][k][n], g = a[m];
            x += g * (q[0] - base[0]);
            y += g * (q[1] - base[1]);
            z += g * (q[2] - base[2]);
          }
          const reach = n / 4;
          x += lean + s * voice * 0.03 * reach * k;
          y += bob + voice * (k ? 0.085 : 0.04) * min(1, n / 2) + 0.006 * sin(1.77 * t - n * 0.5);
          z += bow * 0.8 - 0.09 * step * s * min(1, n * 0.5);
          // Hands that go to the head follow the head.
          if (k && n) x += 0.03 * hear;
          joints[i + n].set(x, min(1.8, y), z, ARM[n]);
        }
        // The folded cloth over the forearm.
        if (!k) {
          const e = joints[20], h = joints[21];
          for (let c = 0; c < 3; c++) {
            const top = joints[CLOTH[c]];
            top.lerpVectors(e, h, 0.42 + 0.26 * c);
            top.w = 0.033;
            joints[CLOTH[c] + 1].set(top.x - drag * 0.7, top.y - 0.205 + 0.012 * c, top.z - 0.012 - 0.06 * dz, 0.027);
          }
        }

        // Swallow tails, a wedge of rain between each and the leg in front of it.
        joints[16 + 2 * k].set(s * 0.062 - 0.008, 0.925 + bob, -0.045, 0.072);
        joints[17 + 2 * k].set(s * (0.2 + 0.012 * beat) + 0.012 - drag, 0.5 + bob + 0.012 * sin(1.3 * t + k), -0.135 - 0.12 * speed * (dz > 0 ? 1 : 0.4), 0.011);
        const j = 30 + k * 4, lift = 0.09 * max(0, s * step);
        joints[j].set(s * 0.064 - 0.01, 0.86 + bob, -0.004, 0.079);
        joints[j + 1].set(s * (0.074 + 0.006 * k), 0.475 + 0.03 * step * s, 0.018 + s * 0.11 * step, 0.054);
        joints[j + 2].set(s * 0.082 + 0.01 * k, 0.1 + lift, -0.012 + s * 0.17 * step, 0.041);
        joints[j + 3].set(s * 0.12 + 0.01 * k, 0.045 + lift, 0.1 + s * 0.17 * step, 0.028);
      }
      const hand = joints[27];
      const held = w['needs-you'];
      drop.position.set(hand.x + 0.012, hand.y + 0.098 + beat * 0.05 + (reduced ? 0 : 0.006 * sin(2.4 * t)), hand.z + 0.01);
      u.offer.value.copy(drop.position);
      drop.visible = flame.visible = held > 0.01 && presence > 0.3;
      flame.position.copy(drop.position);
      drop.scale.setScalar(1.25 * max(0.001, ask) * smooth((presence - 0.3) * 2.5));
      flame.scale.setScalar(0.5 + 0.06 * beat);
      flame.material.opacity = held * (0.5 + night * 0.2 + 0.2 * beat);
    },
  };
}
