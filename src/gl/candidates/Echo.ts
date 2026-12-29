import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Material,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  Points,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, Follow, glow, TONE, type Candidate } from './kit';

const { PI, sin, cos } = Math;
const turn = PI * 2;

function joint(parent: Group, x = 0, y = 0, z = 0) {
  const group = new Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

function cast(parent: Group, material: Material, parts: BufferGeometry[]) {
  parent.add(new Mesh(mergeGeometries(parts), material));
  for (const part of parts) part.dispose();
}

// The source is a real floor fitting. The lens is set lower than the lip of the bezel.
function projector(base: Group) {
  const lathe = (section: [number, number][]) =>
    new LatheGeometry(
      section.map((p) => new Vector2(...p)),
      128,
    );
  const brass = finish(TONE.brass, 0.26, 0.73);
  const gilt = finish(TONE.gilt, 0.23, 0.76, TONE.brass, 0.13);
  const lamp = new MeshBasicMaterial({ color: TONE.light, toneMapped: false });
  const casework = [
    lathe([
      [0.21, 0.004],
      [0.307, 0.004],
      [0.323, 0.01],
      [0.33, 0.018],
      [0.33, 0.024],
      [0.323, 0.029],
      [0.323, 0.042],
      [0.329, 0.046],
      [0.329, 0.054],
      [0.319, 0.063],
      [0.277, 0.069],
      [0.267, 0.067],
      [0.252, 0.052],
      [0.21, 0.004],
    ]),
  ];
  const fillets: BufferGeometry[] = [
    lathe([
      [0.33, 0.045],
      [0.332, 0.05],
      [0.33, 0.055],
      [0.325, 0.058],
    ]),
    lathe([
      [0.267, 0.067],
      [0.261, 0.071],
      [0.257, 0.071],
      [0.25, 0.068],
      [0.248, 0.052],
    ]),
  ];
  const lights: BufferGeometry[] = [
    lathe([
      [0.324, 0.032],
      [0.324, 0.039],
    ]),
    lathe([
      [0.244, 0.061],
      [0.231, 0.062],
    ]),
    lathe([
      [0.095, 0.072],
      [0.091, 0.073],
    ]),
    new CylinderGeometry(0.042, 0.045, 0.006, 48).translate(0, 0.074, 0),
  ];
  const glass: BufferGeometry[] = [
    lathe([
      [0, 0.002],
      [0.3, 0.002],
      [0.302, 0.014],
      [0.25, 0.052],
      [0.244, 0.055],
      [0.222, 0.06],
      [0.155, 0.067],
      [0.09, 0.071],
      [0.048, 0.073],
      [0, 0.073],
    ]),
  ];
  for (let i = 0; i < 120; i++) {
    const a = (i * turn) / 120;
    if (i % 10 === 0) {
      fillets.push(new CylinderGeometry(0.017, 0.018, 0.005, 24).translate(0, 0.066, 0.294).rotateY(a));
      glass.push(new CylinderGeometry(0.014, 0.014, 0.003, 24).translate(0, 0.069, 0.294).rotateY(a));
      lights.push(new SphereGeometry(0.008, 12, 8).scale(1, 0.48, 1).translate(0, 0.071, 0.294).rotateY(a));
    } else {
      glass.push(
        new BoxGeometry(0.003, 0.002, i % 5 ? 0.012 : 0.022).rotateX(0.14).translate(0, 0.066, 0.297).rotateY(a),
      );
    }
  }
  for (const r of [0.117, 0.203, 0.213])
    fillets.push(new TorusGeometry(r, 0.0017, 6, 96).rotateX(-PI / 2).translate(0, 0.076 - 0.063 * r, 0));
  cast(base, brass, casework);
  cast(base, gilt, fillets);
  cast(base, finish(TONE.ink, 0.18, 0.38), glass);
  cast(base, lamp, lights);
  return lamp;
}

type Section = [height: number, width: number, depth: number, offset?: number];

// Loft superellipses along a bowed centreline. The section drawings use millimetres.
// Close the seam with shared indices so the rim remains continuous in profile.
function loft(sections: Section[], power = 1, kind = 0) {
  const sides = 48,
    rings = (sections.length - 1) * 4 + 1;
  const pos = new Float32Array(sides * rings * 3);
  const index: number[] = [];
  const rounded = (v: number) => Math.sign(v) * Math.abs(v) ** power;
  const sample = (row: number, channel: number) =>
    sections[Math.min(sections.length - 1, Math.max(0, row))][channel] ?? 0;
  function spline(row: number, channel: number) {
    const i = Math.floor(row),
      t = row - i;
    const a = sample(i - 1, channel),
      b = sample(i, channel),
      c = sample(i + 1, channel),
      d = sample(i + 2, channel);
    return 0.001 * (b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))));
  }
  for (let j = 0; j < rings; j++) {
    const h = spline(j / 4, 0),
      rx = spline(j / 4, 1),
      rz = spline(j / 4, 2),
      z = spline(j / 4, 3);
    for (let i = 0; i < sides; i++) {
      const a = (turn * i) / sides;
      const k = j * sides + i;
      pos[3 * k] = rx * rounded(sin(a));
      pos[3 * k + 1] = h;
      pos[3 * k + 2] = z + rz * rounded(cos(a));
      const n = j * sides + ((i + 1) % sides);
      if (j + 1 < rings) index.push(k, n, k + sides, n, n + sides, k + sides);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(pos, 3));
  geometry.setAttribute('part', new BufferAttribute(new Float32Array(rings * sides).fill(kind), 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function projection() {
  const uniforms = {
    origin: { value: new Vector3() },
    night: { value: 0 },
    scan: { value: 0 },
    voice: { value: 0 },
    time: { value: 0 },
    sweep: { value: -1 },
    reveal: { value: 1 },
    speed: { value: 0 },
    amber: { value: new Color(TONE.light) },
    hot: { value: new Color(TONE.lightHot) },
    shadow: { value: new Color(TONE.graphite) },
    mint: { value: new Color(TONE.mint) },
    glass: { value: new Color(TONE.ink) },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float part;
      varying vec3 local, N, V, world;
      varying float kind;
      uniform vec3 origin;
      void main() {
        kind = part;
        local = position;
        vec4 p = modelMatrix*vec4(position,1.);
        world = p.xyz-origin;
        N = normalMatrix * normal;
        V = -(viewMatrix*p).xyz;
        gl_Position = projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 local, N, V, world;
      varying float kind;
      uniform vec3 amber, hot, shadow, mint, glass;
      uniform float time, scan, voice, night, reveal, speed, sweep;
      float hash(float p) { return fract(sin(p*97.13)*1834.19); }
      float line(float p, float w) {
        float aa = max(fwidth(p),.0004);
        return (1.-smoothstep(w-aa*.5,w+aa*.5,abs(p))) * min(1.,2.*w/aa);
      }
      void main() {
        vec3 n = normalize(N);
        float f = clamp(dot(n,normalize(V)),0.,1.);
        float fresnel = pow(1.-f,1.65);
        float key = max(0.,dot(n,normalize(vec3(-.82,.62,.24))));
        float h = world.y;
        float strip = h*68. - scan;
        float pixel = fwidth(strip);
        float lines = (.5+.5*cos(6.2831853*strip))*(1.-smoothstep(.29,.74,pixel));
        float flicker = .018*sin(time*29.+h*8.)+.011*cos(time*47.);
        float band = floor(h*141.-scan);
        float noise = hash(band);
        float front = reveal*2.16-.15-h;
        float broken = max(speed,smoothstep(.0,.36,.34-front));
        float visible = smoothstep(-.12,.11,front+(noise-.5)*.29);
        float cut = smoothstep(.0,.11,noise+.12-.68*broken);
        float spark = max(0.,1.-abs(front)/.17) + speed*pow(noise,5.);
        vec3 body = mix(shadow,amber,.001+.056*key+.029*night);
        body += amber*(.056*lines + .19*pow(key,7.) + .084*flicker);
        float shine = smoothstep(.17,.73,fresnel);
        float ribbon = pow(max(0.,dot(n,normalize(vec3(.73,.16,.62)))),22.);
        body += amber * (.093*ribbon + .037*pow(.5+.5*sin(17.*h-scan),4.));
        vec3 color = mix(body,amber,clamp(1.65*fresnel,0.,1.)) + hot*(.72*shine);
        float alpha = .91 - .24*night + .48*fresnel + flicker + .064*lines;
        if (kind > .5 && kind < 1.5) {
          // A recessed equator of smoked light and one uninterrupted tapered gaze.
          float d = local.y - .122;
          float span = smoothstep(-.014,.056,local.z);
          float mask = 1.-smoothstep(.028,.052,abs(d));
          color = mix(color,glass + amber*.084*fresnel,mask*.99);
          float eye = line(d,(.009+.006*voice)*span)*span;
          color += hot * eye + amber * span * exp(-abs(d)*79.)*(.53+voice);
          alpha = max(alpha,.93*mask);
        } else if (kind > 1.5 && kind < 2.5) {
          // A single vaulted inlay, following the sweep of the shoulders.
          float arch = local.y - .329 - .132*pow(abs(local.x)*6.,1.65);
          float collar = local.y - .45 - .093*pow(abs(local.x)*6.,1.6);
          float hem = local.y + .025 - .063*pow(abs(local.x)*8.,1.55);
          color += amber * (line(arch,.0024) + .4*line(arch+.012,.0014) + .56*line(hem,.0024));
          color += hot * .66*line(collar,.003);
          float gem = abs(local.x)*1.6+abs(local.y-.387);
          color += hot*(1.-smoothstep(.023,.031,gem))+amber*.44*exp(-49.*gem);
        } else if (kind > 2.5) {
          float cuff = local.y + (kind < 3.5 ? .19 : .253) - .31*local.x;
          color += amber*(line(cuff,.0035)+.47*line(cuff-.014,.0018));
        }
        float pass = 1.-smoothstep(.025,.205,abs(h-sweep));
        color = mix(color, mint * (.67+.82*fresnel), pass);
        color += amber*(spark*.84+.1*broken);
        gl_FragColor = vec4(color,clamp(alpha+pass*.24+spark*.32,0.,1.)*visible*cut);
        #include <colorspace_fragment>
      }`,
  });
  return { material, uniforms };
}

// A faint fan of rays in the air above the lens, left running at low power when dormant.
function beam(base: Group) {
  const cone = new Mesh(
    new CylinderGeometry(0.36, 0.059, 1.59, 96, 1, true).translate(0, 0.868, 0),
    new ShaderMaterial({
      uniforms: { tint: { value: new Color(TONE.light) }, t: { value: 0 }, power: { value: 1 }, idle: { value: 0 } },
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
      varying vec2 v;
      void main() {
        v=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: /* glsl */ `
      varying vec2 v;
      uniform float t, power, idle;
      uniform vec3 tint;
      void main() {
        float ray = pow(.5+.5*sin(v.x*150.796+t*.45),10.);
        float fade = pow(1.-v.y,3.) * exp(-idle*v.y*10.);
        fade += idle*.16*exp(-27.*abs(v.y-.11));
        gl_FragColor=vec4(tint, power*fade*(.23+.18*ray));
        #include <colorspace_fragment>
      }`,
    }),
  );
  base.add(cone);
  const dust = new BufferGeometry();
  const seeds = new Float32Array(360 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = (i * 0.754877666 + sin(i * 4.17) * 0.19 + 1) % 1;
  dust.setAttribute('position', new BufferAttribute(seeds, 3));
  const points = new Points(
    dust,
    new ShaderMaterial({
      uniforms: {
        tint: { value: new Color(TONE.lightHot) },
        t: { value: 0 },
        power: { value: 1 },
        spread: { value: 0 },
        height: { value: 1 },
        drift: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
      uniform float t, power, spread, height, drift;
      varying float alpha;
      void main() {
        float u = fract(position.y+t*(.14+.09*position.x));
        float a = position.x*6.2831853 + .21*t;
        float r = (.075+.24*sqrt(u)*height)*sqrt(position.z);
        vec3 p = vec3(r*sin(a)-drift*u,.078+1.69*u*height,r*cos(a));
        vec4 view = modelViewMatrix*vec4(p,1.);
        gl_Position = projectionMatrix*view;
        gl_PointSize = clamp((10.+12.*spread)*position.z/(-view.z),1.,5.);
        alpha = power*(.34+.72*spread)*sin(3.14159*u)*(.47+.53*position.z);
      }`,
      fragmentShader: /* glsl */ `
      uniform vec3 tint;
      varying float alpha;
      void main() {
        gl_FragColor=vec4(tint,alpha*(1.-smoothstep(.1,.5,length(gl_PointCoord-.5))));
        #include <colorspace_fragment>
      }`,
    }),
  );
  points.frustumCulled = false;
  base.add(points);
  return { column: cone.material.uniforms, dust: points.material.uniforms };
}

export function echo(): Candidate {
  const root = new Group(),
    base = joint(root),
    figure = joint(root);
  const lamp = projector(base),
    { column, dust } = beam(base);
  const pool = glow(TONE.light, 0.57);
  pool.position.y = 0.092;
  base.add(pool);
  const { material, uniforms: u } = projection();
  const waist = joint(figure, 0, 0.877),
    head = joint(waist, 0, 0.597, 0.017);
  const nimbus = glow(TONE.light, 0.48);
  nimbus.position.set(0, 0.123, -0.04);
  head.add(nimbus);
  const sight = glow(TONE.light, 0.23);
  sight.position.set(0, 0.123, 0.114);
  head.add(sight);
  head.add(
    new Mesh(
      loft(
        [
          [0, 0, 0, 24],
          [7, 34, 43, 24],
          [31, 63, 73, 20],
          [85, 87, 95, 12],
          [133, 102, 106, 2],
          [178, 102, 107, -4],
          [219, 87, 94, -7],
          [250, 57, 63, -9],
          [262, 29, 33, -9],
          [266, 0, 0, -9],
        ],
        0.92,
        1,
      ),
      material,
    ),
  );
  cast(waist, material, [
    loft(
      [
        [-54, 0, 0],
        [-39, 49, 47],
        [-10, 91, 68],
        [21, 123, 83],
        [47, 125, 83],
        [114, 102, 72, -5],
        [190, 92, 67, -10],
        [265, 107, 79, -4],
        [362, 137, 99, 5],
        [425, 150, 91],
        [461, 144, 74, -4],
        [495, 104, 62, -8],
        [514, 66, 52, -7],
        [522, 0, 0, -7],
      ],
      0.91,
      2,
    ),
    loft([
      [523, 0, 0],
      [530, 39, 37, -6],
      [552, 31, 30, -3],
      [578, 36, 34, 11],
      [588, 0, 0, 11],
    ]),
  ]);
  const pelvis = joint(figure, 0, 0.877);

  const arm = loft(
    [
      [-296, 0, 0],
      [-281, 28, 28],
      [-252, 35, 37],
      [-114, 45, 49],
      [-32, 57, 60],
      [19, 54, 56],
      [48, 36, 39],
      [60, 0, 0],
    ],
    0.96,
  );
  const glove = loft(
    [
      [-250, 0, 0],
      [-239, 21, 23],
      [-202, 26, 28],
      [-78, 46, 45],
      [-37, 44, 43],
      [-9, 31, 31],
      [0, 0, 0],
    ],
    0.91,
    3,
  );
  const blade = loft(
    [
      [-145, 0, 0, 16],
      [-132, 24, 12, 16],
      [-83, 42, 20, 6],
      [-44, 44, 28, 1],
      [-12, 27, 23],
      [0, 0, 0],
    ],
    0.86,
  );
  const thigh = loft([
    [-359, 0, 0],
    [-347, 34, 38],
    [-308, 42, 47, 4],
    [-134, 62, 73, 5],
    [-68, 67, 71],
    [-28, 53, 52],
    [-10, 0, 0],
  ]);
  const shin = loft(
    [
      [-314, 0, 0],
      [-304, 22, 25],
      [-263, 26, 29],
      [-122, 43, 52, -8],
      [-71, 49, 53, -5],
      [-24, 40, 45],
      [0, 0, 0],
    ],
    0.96,
    4,
  );
  const toe = loft(
    [
      [-60, 0, 0, 64],
      [-55, 35, 82, 56],
      [-44, 42, 90, 53],
      [-30, 42, 79, 42],
      [-11, 33, 40, 8],
      [-2, 0, 0],
    ],
    0.85,
  );

  function limb(parent: Group, geometry: BufferGeometry, x = 0, y = 0) {
    const pivot = joint(parent, x, y);
    const shell = new Mesh(geometry, material);
    pivot.add(shell);
    return { pivot, shell };
  }
  function side(s: number) {
    const upper = limb(waist, arm, 0.22 * s, 0.439),
      lower = limb(upper.pivot, glove);
    const hand = joint(lower.pivot);
    const thumb = loft([
      [-93, 0, 0],
      [-83, 13, 12],
      [-54, 17, 16],
      [-34, 10, 10],
      [-29, 0, 0],
    ])
      .rotateZ(-s * 0.56)
      .translate(-s * 0.005, 0, 0.002);
    cast(hand, material, [blade.clone(), thumb]);
    const leg = limb(pelvis, thigh, s * 0.078, -0.018),
      calf = limb(leg.pivot, shin);
    const foot = joint(calf.pivot);
    foot.add(new Mesh(toe, material));
    return { s, upper, lower, hand, leg, calf, foot };
  }
  const sides = [side(-1), side(1)];
  blade.dispose();

  // The lozenge repeats the inlay over the heart. Turn it on its long axis above the palm.
  const decision = joint(sides[0].hand);
  const star = new Mesh(new OctahedronGeometry(0.05), finish(TONE.gilt, 0.28, 0.53, TONE.amber, 0.89));
  const flare = glow(TONE.amber, 0.38);
  decision.add(star, flare);
  decision.position.set(-0.018, -0.069, 0.142);
  star.scale.set(0.83, 0.83, 1.36);
  const thought = joint(sides[1].hand, 0, -0.08, 0.165);
  const nodes: BufferGeometry[] = [];
  for (let i = 0; i < 30; i++) {
    const a = (turn * i) / 15;
    nodes.push(
      new SphereGeometry(i % 5 === 0 ? 0.012 : 0.006, 10, 8)
        .translate(0.072 * sin(a), 0.072 * cos(a), 0)
        .rotateY(i < 15 ? 0 : PI / 2),
    );
  }
  cast(thought, new MeshBasicMaterial({ color: TONE.lightHot, toneMapped: false }), nodes);
  thought.add(glow(TONE.light, 0.19, 0.47));

  const down = new Vector3(0, -1, 0),
    ray = new Vector3();
  // Orient the shell and place the next joint separately. This lets us pose a wrist
  // palm-up regardless of how far the elbow has swung out.
  function aim(link: ReturnType<typeof limb>, next: Group, length: number, x: number, y: number, z: number) {
    ray.set(x, y, z).normalize();
    link.shell.quaternion.setFromUnitVectors(down, ray);
    next.position.copy(ray).multiplyScalar(length);
  }
  const yaw = new Follow(0, 0.09),
    pitch = new Follow(0, 0.09),
    syllable = new Follow(0, 0.075);
  const slide = new Follow(0, 0.12);
  let scan = 0,
    returning = false,
    lastBeat = 0;
  return {
    root,
    update(frame) {
      const { weight: w, look, night, presence, travel, reduced } = frame;
      const { listening, speaking, thinking, approved, unbound } = w;
      const ask = w['needs-you'],
        awake = 1 - unbound;
      const t = reduced ? 0 : frame.time,
        dt = reduced ? 0 : frame.dt;
      const beat = reduced ? 0 : frame.beat;
      const voice = reduced ? 0.5 * speaking : frame.voice;
      const talk = syllable.to(voice, dt);
      const x = yaw.to(look.yaw, dt),
        y = pitch.to(look.pitch, dt);
      const speed = slide.to(reduced ? 0 : Math.min(1, Math.hypot(travel.x, travel.y, travel.z) * 1.46), dt);
      const drift = speed * Math.tanh(travel.x),
        forward = speed * Math.tanh(travel.z);
      const bow = approved * (0.315 + 0.168 * beat);
      const sway = 0.016 * sin(t * 1.36) + 0.018 * w.idle - 0.023 * ask;
      const breath = 0.006 * sin(t * 2.12);
      const pulse = 0.5 + 0.5 * sin(t * 4.2);
      root.visible = presence > 0.001;
      base.scale.setScalar(Math.min(1, presence * 3));
      root.getWorldPosition(u.origin.value);
      figure.visible = awake > 0.005;
      figure.position.x = -0.017 * drift;
      // Contract the projected volume as it breaks up, including the outstretched hands.
      figure.scale.set(1 - 0.14 * speed, 1, 1 - 0.14 * speed);
      waist.position.set(sway, 0.877 + breath - 0.016 * ask - 0.024 * bow, 0.024 * ask);
      pelvis.position.set(sway, 0.877 - 0.016 * ask, 0.024 * ask);
      waist.rotation.set(
        bow + 0.103 * listening + 0.06 * ask + 0.042 * talk - 0.04 * forward,
        x * 0.24 - 0.18 * thinking - 0.09 * ask + 0.057 * sin(t * 2.1) * speaking,
        0.075 * drift + 0.04 * listening - 0.035 * thinking - 0.051 * ask - 0.66 * sway,
        'YXZ',
      );
      head.rotation.set(
        -0.81 * y + 0.403 * thinking + 0.16 * bow + 0.1 * listening + 0.083 * talk + 0.052 * beat,
        0.76 * x + 0.81 * thinking - 0.15 * listening + 0.09 * ask,
        0.25 * listening - 0.092 * thinking + 0.04 * speaking * sin(t * 4.1),
        'YXZ',
      );
      for (let i = 0; i < 2; i++) {
        const { s, upper, lower, hand, leg, calf, foot } = sides[i];
        const left = i === 0;
        const offer = left ? ask : thinking;
        const hear = left ? listening : 0;
        const chin = left ? thinking : 0;
        const salute = left ? 0 : approved;
        const fold = chin + salute;
        const say = speaking * (left ? 0.95 + 0.067 * sin(t * 2.6) : 0.76 - 0.21 * sin(t * 2.6));
        const stretch = left ? ask : 0;
        aim(
          upper,
          lower.pivot,
          0.303,
          s * (0.135 + 0.23 * hear + 0.12 * offer + 0.165 * say - 0.12 * fold + 0.025 * beat + 0.046 * stretch),
          -1,
          -0.136 - 0.037 * stretch + 0.31 * hear + 0.53 * fold + 0.08 * say - (left ? 0.35 * approved : 0),
        );
        aim(
          lower,
          hand,
          0.257,
          s * (-0.146 + 0.256 * offer + 0.47 * say - 0.81 * fold + 0.35 * hear + 0.132 * stretch - 0.73 * salute),
          -1 + 1.43 * offer + 2.68 * fold - 0.33 * salute + 1.94 * hear + say * (1.08 + 0.53 * talk) + 0.16 * beat,
          0.28 + 0.65 * offer + 0.56 * say + 0.41 * fold + 0.39 * hear - 0.17 * chin,
        );
        hand.rotation.set(
          -0.18 - 1.54 * offer - 2.13 * hear - 2.36 * fold - 0.25 * chin - 1.57 * say - 0.24 * talk,
          s * (0.89 - 0.64 * offer - 0.68 * say - 1.86 * fold - 0.76 * hear + 0.017 * stretch),
          s * (-0.22 + 0.16 * offer - 0.15 * fold + 0.37 * stretch),
          'YXZ',
        );
        const step = (left ? 0.269 : -0.18) * ask;
        aim(leg, calf.pivot, 0.373, s * 0.07 - sway, -1, 0.079 + s * 0.071 + step + 0.035 * bow);
        aim(calf, foot, 0.319, s * 0.023 - sway, -1, -0.066 + s * 0.076 + step - 0.025 * bow);
        foot.rotation.y = s * 0.2;
        foot.rotation.x = 0.068 + (left ? -0.092 : 0.21) * ask;
      }
      const formed = Math.max(0, Math.min(1, 6 * presence * awake - 3.85));
      decision.scale.setScalar(formed * ask * (1 + 0.2 * beat + 0.13 * pulse));
      decision.visible = formed * ask > 0.002;
      star.rotation.z = t * 1.3;
      flare.material.opacity = 0.9 + 0.35 * pulse;
      thought.scale.setScalar(formed * thinking * (1 + 0.21 * beat));
      thought.visible = formed * thinking > 0.002;
      thought.rotation.set(1.28, 0.41 * t, t * 1.47);
      const rate = 1.69 - 1.29 * thinking + 0.75 * voice;
      scan = dt > 0 ? scan + dt * rate : t * rate;
      if (beat > lastBeat) returning = false;
      if (beat < lastBeat) returning = true;
      lastBeat = beat;
      const progress = Math.asin(Math.sqrt(beat)) / PI;
      u.sweep.value = approved > 0.18 && beat > 0 ? (returning ? 1 - progress : progress) * 2.3 - 0.25 : -1;
      u.time.value = t;
      u.scan.value = scan;
      u.voice.value = voice;
      u.speed.value = speed;
      u.night.value = night;
      u.reveal.value = presence * awake;
      const bright = presence * (0.24 + 0.76 * awake);
      lamp.color.set(TONE.light).multiplyScalar(bright * (1 + 0.35 * beat));
      pool.material.opacity = bright * (0.89 + 0.16 * night + 0.35 * beat);
      nimbus.material.opacity = (0.19 + 0.29 * night + 0.15 * voice) * Math.max(0, u.reveal.value * 6 - 5);
      sight.material.opacity = (0.44 + 0.55 * voice) * Math.max(0, u.reveal.value * 6 - 5);
      column.t.value = dust.t.value = t;
      column.power.value = presence * (1.06 + 0.58 * night + 0.4 * speed);
      column.idle.value = unbound;
      dust.spread.value = Math.max(speed, 4 * presence * (1 - presence));
      dust.drift.value = 0.21 * drift;
      dust.height.value = 0.16 + 0.84 * awake * presence;
      dust.power.value = bright;
    },
  };
}
