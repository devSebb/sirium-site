import {
  AdditiveBlending, type BufferGeometry, CatmullRomCurve3, Color, DynamicDrawUsage,
  Float32BufferAttribute, type Group, Mesh, MeshBasicMaterial, ShaderMaterial, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, TONE } from '../kit';
import { bell, cos, cut, pi, sin, type Section } from './form';
import type { Gesture } from './instrument';
import type { Finish } from './projection';

function wire(points: Vector3[], radius: number) {
  return new TubeGeometry(new CatmullRomCurve3(points), 36, radius, 7);
}

/** A pierced soundbox on either side. The high scroll folds over the low one. */
function vane(side: number, stone: BufferGeometry[], gold: BufferGeometry[]) {
  const low = side < 0;
  // Reflect the centres, leaving the section winding intact.
  const place = (rows: Section[]): Section[] => rows.map(([y,r,d,z,x=0]) => [y,r,d,z,side*x]);
  const front = cut(place([
    [.039,0,0,.003,.028], [.054,0,.043,.012,.042],
    [.084,0,.051,.012,.058], [.117,0,.039,.013,.071],
    [.152,0,.031,.009,.076], [.187,0,.036,.001,.073],
    [.215,0,.043,-.011,.059], [.233,0,.042,-.026,.037],
    [.245,0,.035,-.037,.006], [.245,0,.025,-.041,-.017],
    [.241,0,0,-.041,-.032],
  ]), (p,a,v) => {
    // Roll the cross-section through the crest. A flute between the ridges
    // takes the narrow line of seven tuning pins.
    const turn = 1.83 / (1+Math.exp(-13*(v-.69)));
    const width = .024 + .003*sin(3*pi*v);
    const relief = .008 * bell((cos(a)-.11)/.29) * Math.max(0,side*sin(a));
    const r = (width*sin(a)-side*relief) * Math.pow(sin(pi*v),.52);
    p.x += r*cos(turn);
    p.y += side*r*sin(turn);
    if (low) {
      p.y -= .044 * v*v*(3-2*v);
      p.z -= .024 * v;
      p.x -= .030 * v*v*v;
    }
  }, 40, 4);
  const back = cut(place([
    [.048,0,0,-.012,.037], [.069,.020,.032,-.029,.049],
    [.092,.020,.031,-.055,.055], [.132,.016,.025,-.079,.056],
    [.176,.013,.020,-.089,.051], [.211,.015,.019,-.081,.045],
    [.232,.015,.022,-.060,.035], [.242,0,0,-.046,.016],
  ]), (p,_a,v) => {
    if (low) p.y -= .037 * v*v*(3-2*v);
  }, 24, 4);
  stone.push(front,back);
  // Follow the actual cuts so the brass sits flush even inside the scroll.
  const trace = (piece: BufferGeometry, stride: number, column: number) => {
    const xyz = piece.getAttribute('position');
    if (low) column = stride-column;
    const points: Vector3[] = [];
    for (let i=stride+column; i<xyz.count-stride; i+=stride) {
      points.push(new Vector3().fromBufferAttribute(xyz,i));
    }
    return points;
  };
  const crest = trace(front,40,9);
  gold.push(wire(trace(front,40,4),.0022),wire(trace(back,24,5),.00145),
    wire(crest.slice(2,-1),.0011));
  for (let j=8; j<=32; j+=4) {
    const p = crest[j];
    gold.push(cut([[-.003,0,0],[0,.003,.003],[.003,0,0]],undefined,10,3)
      .translate(p.x,p.y,p.z));
  }
}

/** The floating bridge and nut bend around a shallow parabola in plan. */
function stop(s: number, top: boolean) {
  return top
    ? new Vector3(.053*s, .207+.027*s-.014*s*s+.006*sin(pi*s), .079-.017*s*s)
    : new Vector3(.040*s, .052-.006*s+.023*s*s, .092-.016*s*s);
}

export function bridgeHead(head: Group, m: Finish): (g: Gesture) => void {
  const lapis = finish(0x193467,.26,.48,0x152f63,.20);
  const gilt = finish(TONE.gilt,.24,.74,TONE.light,.21);
  // Cover the rim of the fixed neck through a full nod, clear of the lower rail.
  const stone = [cut([
    [.024,0,0], [.031,.048,.061,-.011], [.049,.064,.079,-.011],
    [.073,.070,.087,-.011], [.090,.065,.080,-.010],
    [.101,.058,.065,-.008], [.108,.044,.047,-.006], [.114,0,0],
  ],undefined,36,3)];
  const gold: BufferGeometry[] = [];
  for (const side of [-1,1]) vane(side,stone,gold);
  for (const top of [false,true]) {
    const rail = Array.from({length:13},(_,i) => stop((i-6)/6,top));
    gold.push(wire(rail,top ? .0036 : .0045));
    for (let i=0; i<=12; i+=2) {
      const p = rail[i];
      gold.push(cut([[-.007,0,0],[-.005,.004,.004],[.003,.005,.005],
        [.006,.004,.004],[.007,0,0]],undefined,10,2).translate(p.x,p.y,p.z));
    }
  }
  head.add(new Mesh(mergeGeometries(stone),lapis), new Mesh(mergeGeometries(gold),gilt));

  // The seven palm strings return upright here. Use real round sections so the
  // wave still reads edge-on, with a second, soft pass around the same wires.
  const steps = 36, sides = 8;
  const strings = Array.from({length:7},(_,i) => {
    const s = (i-3)/3;
    return {s, heel:stop(s,false), tip:stop(s,true), radius:i===3 ? .0031 : .0021};
  });
  const silk = mergeGeometries(strings.map(({heel,tip,radius:r}) =>
    cut([[heel.y,r,r,heel.z,heel.x],[tip.y,r,r,tip.z,tip.x]],undefined,sides,steps)));
  const points = silk.getAttribute('position') as Float32BufferAttribute;
  const offsets = Array.from({length:sides},(_,i) => {
    const angle = 2*pi*i/sides;
    return {x:sin(angle), z:cos(angle)};
  });
  const colors = new Float32BufferAttribute(new Float32Array(points.count*3),3);
  silk.setAttribute('color', colors);
  points.setUsage(DynamicDrawUsage);
  colors.setUsage(DynamicDrawUsage);
  const core = new Mesh(silk,new MeshBasicMaterial({vertexColors:true,toneMapped:false}));
  const glow = new Mesh(silk,new ShaderMaterial({
    uniforms:{ dusk:m.shared.dusk },
    vertexColors:true, transparent:true, depthWrite:false, blending:AdditiveBlending,
    vertexShader:`
      varying vec3 tint, n;
      void main() {
        tint = color;
        n = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position + .006 * normal,1.);
      }`,
    fragmentShader:`
      varying vec3 tint, n;
      uniform float dusk;
      void main() {
        float falloff = pow(max(0.,normalize(n).z), 6.);
        gl_FragColor = vec4(tint, (.16 + .16 * dusk) * falloff);
        #include <colorspace_fragment>
      }`,
  }));
  core.frustumCulled = glow.frustumCulled = false;
  head.add(core,glow);

  const honey = new Color(TONE.gilt).lerp(new Color(TONE.light),.50), hot = new Color(TONE.lightHot);
  const amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  const tint = new Color(), base = new Color();
  return g => {
    const w = g.weight, ask = w['needs-you'], think = w.thinking;
    const t = g.reduced ? 0 : g.t;
    const voice = g.reduced ? .42*w.speaking : g.voice;
    const chime = g.reduced ? 0 : g.beat*w.approved;
    const phase = .93*t + 1.45*think*sin(2.1*t) + 1.1*voice;
    const bend = .009*w.idle + .012*think + .008*w.speaking + .011*voice;
    const spread = .010*w.listening - .009*ask + .006*voice + .009*chime;
    base.copy(honey).lerp(amber,ask).lerp(mint,.26*w.approved+.74*chime);
    let k = 0;
    for (const {s,heel,tip,radius} of strings) {
      for (let j=0; j<=steps; j++) {
        const u = j/steps, a = pi*u, bow = sin(a);
        // Pin both ends. Delay across the chord twists the wave into depth.
        const wave = 2.6*a-phase+s*(.66+.5*think);
        const x = heel.x + u*(tip.x-heel.x) + bow*(s*spread + bend*sin(wave));
        const y = heel.y + u*(tip.y-heel.y);
        const z = heel.z + u*(tip.z-heel.z) + bow*(.014+.008*ask + .47*bend*cos(wave));
        const crest = bell((u-.5-.29*sin(phase-.92*s))/.13);
        tint.copy(base).lerp(hot,.74*crest+.18*(1-Math.abs(s)));
        const width = radius*(1+.38*crest+.21*voice);
        for (let h=0; h<sides; h++,k++) {
          points.setXYZ(k,x+offsets[h].x*width,y,z+offsets[h].z*width);
          colors.setXYZ(k,tint.r,tint.g,tint.b);
        }
      }
    }
    points.needsUpdate = colors.needsUpdate = true;
  };
}
