import {
  Bone,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  ShaderMaterial,
  Skeleton,
  SkinnedMesh,
  TorusGeometry,
  Uint16BufferAttribute,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

const { PI, sin, cos, sqrt, abs, min, max, exp } = Math;
const turn = PI * 2;
const clamp = (x: number) => min(1, max(0, x));
function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
const sq = (a: number) => a * a;
const bell = (a: number) => exp(-a * a);
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z);
function group(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function fit(parent: Group, m: Material, ...parts: BufferGeometry[]) {
  for (const g of parts) g.deleteAttribute('uv');
  const mesh = new Mesh(parts.length === 1 ? parts[0] : mergeGeometries(parts), m);
  parent.add(mesh);
  return mesh;
}

function surface(n: number, rows: number, point: (u: number, v: number) => Vector3, closed = true) {
  const p: number[] = [],
    index: number[] = [];
  const stride = closed ? n : n + 1;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < stride; i++) {
      const a = p.length / 3,
        b = j * stride + ((i + 1) % stride);
      const v = point(i / n, j / rows);
      p.push(v.x, v.y, v.z);
      if (j && i < n) index.push(a - stride, b - stride, b, a - stride, b, a);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Each station is [height, half width, half depth, fore/aft, lateral offset].
function loft(rows: number[][], n = 64, carve?: (p: Vector3, a: number, v: number) => void) {
  return surface(n, rows.length - 1, (u, v) => {
    const [y, w, d = w, z = 0, x = 0] = rows[Math.round(v * (rows.length - 1))];
    const a = u * turn,
      p = vec(x + w * sin(a), y, z + d * cos(a));
    carve?.(p, a, v);
    return p;
  });
}

function cord(points: Vector3[], radius: number | ((t: number) => number), steps = 36, facets = 8) {
  const path = new CatmullRomCurve3(points);
  const { normals, binormals } = path.computeFrenetFrames(steps, false);
  const centres = path.getSpacedPoints(steps);
  return surface(facets, steps, (u, v) => {
    const i = Math.round(v * steps),
      r = typeof radius === 'number' ? radius : radius(v);
    return centres[i]
      .clone()
      .addScaledVector(normals[i], r * cos(turn * u))
      .addScaledVector(binormals[i], r * sin(turn * u));
  });
}
const ring = (r: number, t: number) => new TorusGeometry(r, t, 8, 80);

// Object-space strata flow uninterrupted across the turned sections. Sporadic
// lens-shaped vugs are shaded darker along the top lip, like undercut stone.
function limestone(base: number) {
  const m = finish(base, 0.64, 0.025, TONE.travertine, 0);
  if (base === TONE.concrete) m.color.lerp(new Color(TONE.walnut), 0.42);
  m.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 quarry;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n quarry = position;');
    shader.fragmentShader =
      /* glsl */ `
      varying vec3 quarry;
      float hashRock(vec2 p) {
        vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float grain(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hashRock(i),hashRock(i+vec2(1,0)),f.x),
          mix(hashRock(i+vec2(0,1)),hashRock(i+1.),f.x),f.y);
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
      #include <color_fragment>
      vec2 s=vec2(quarry.x+.72*quarry.z,quarry.y+.13*quarry.x-.055*quarry.z);
      s.y+=.057*grain(s*6.)+.009*grain(s*29.);
      float bed=grain(s*vec2(6.,78.));
      float grit=grain(s*420.);
      vec2 cell=s*vec2(94.,151.);
      float seed=hashRock(floor(cell));
      vec2 delta=fract(cell)-.5;
      float pit=(1.-smoothstep(.04,.225,length(delta)))*smoothstep(.87,.99,seed);
      float fade=1.-smoothstep(.4,1.2,length(fwidth(cell)));
      diffuseColor.rgb*=.8+.12*bed+.102*grain(s*vec2(26.,350.))+.07*grit
        -fade*pit*(.31+delta.y*2.5);
    `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `
      #include <emissivemap_fragment>
      // By night her own crown and plinth light her: high and to one side, so the carving models.
      totalEmissiveRadiance *= .3 + 1.25 * pow(max(0., dot(normal, normalize(vec3(-.42,.5,.76)))), 1.6);
      totalEmissiveRadiance += diffuseColor.rgb * (.028 + .12 * pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),3.));
    `,
        );
  };
  return m;
}

// A carved mask, tinted the way marble figures were: a little terracotta in the cheeks and
// lips, and inlaid eyes. Bridge, brow arches, sockets, cheeks and lips are displacements of
// one ovoid, and every inlay is sampled on that surface.
function portrait(head: Group, stone: Material, hair: Material, gold: Material, incised: Material) {
  const width = (y: number) => 0.202 * sqrt(max(0, 1 - sq(y / 0.25))) * (1 + (0.15 * y) / 0.25);
  const depth = (y: number) => 0.201 * sqrt(max(0, 1 - sq(y / 0.25)));
  const offset = (y: number) => -0.009 + 0.083 * smooth(0.045, -0.255, y);
  const EYE = 0.086,
    LINE = -0.026;
  function relief(x: number, y: number) {
    const a = abs(x),
      e = a - EYE;
    const bridge =
      0.043 *
      smooth(-0.103, -0.079, y) *
      smooth(0.125, -0.098, y) *
      sq(max(0, 1 - a / (0.044 + 0.04 * smooth(-0.048, 0.072, y))));
    const brow = 0.013 * bell((y - 0.034 + 0.014 * sq(e / 0.067)) / 0.024) * bell(e / 0.079);
    const cheek = 0.017 * bell((y + 0.093) / 0.048) * bell((a - 0.104) / 0.054);
    const socket = 0.013 * bell((y - LINE) / 0.044) * bell(e / 0.056);
    const lips =
      0.006 * (bell((y + 0.137 - 0.004 * sq(a / 0.04)) / 0.009) + bell((y + 0.155) / 0.01)) * bell(x / 0.034);
    const chin = 0.007 * bell((y + 0.205) / 0.026) * bell(x / 0.05);
    return bridge + brow + cheek - socket + lips + chin;
  }
  const zAt = (x: number, y: number) => offset(y) + depth(y) * sqrt(max(0, 1 - sq(x / width(y)))) + relief(x, y);
  const face = surface(144, 86, (u, v) => {
    const y = -0.25 * cos(PI * v);
    const a = turn * u - 0.54 * sin(turn * u);
    const x = width(y) * sin(a);
    return vec(x, y, offset(y) + depth(y) * cos(a) + max(0, Math.sign(cos(a))) * relief(x, y));
  });
  const skin = face.getAttribute('position'),
    tint: number[] = [];
  const clear = new Color(1, 1, 1),
    warm = new Color(TONE.felt).lerp(clear, 0.3),
    shade = new Color();
  for (let i = 0; i < skin.count; i++) {
    const x = abs(skin.getX(i)),
      y = skin.getY(i),
      front = smooth(0, 0.06, skin.getZ(i));
    const flush = 0.34 * bell((x - 0.118) / 0.043) * bell((y + 0.094) / 0.036);
    const mouth = 0.62 * bell(x / 0.031) ** 2 * bell((y + 0.146) / 0.016) ** 2;
    const lid = 0.3 * bell((x - EYE) / 0.05) * bell((y - LINE - 0.03) / 0.017);
    shade.copy(clear).lerp(warm, min(0.7, front * (flush + mouth + lid)));
    tint.push(shade.r, shade.g, shade.b);
  }
  face.setAttribute('color', new Float32BufferAttribute(tint, 3));
  fit(head, stone, face);

  // Eyes and mouth are single inlays that change shape: resting, open, glad.
  function inlay(shape: (u: number, v: number, pose: number) => [number, number], n: number, m: number, lift: number) {
    const cast = (pose: number) =>
      surface(
        n,
        m,
        (u, v) => {
          const [x, y] = shape(u, v, pose);
          return vec(x, y, zAt(x, y) + lift);
        },
        false,
      );
    const g = cast(0),
      others = [cast(1), cast(2)];
    g.morphAttributes.position = others.map((o) => o.getAttribute('position'));
    g.morphAttributes.normal = others.map((o) => o.getAttribute('normal'));
    return g;
  }
  const lids: Mesh[] = [],
    balls: Mesh[] = [];
  const iris = new ShaderMaterial({
    uniforms: {
      white: { value: new Color(TONE.ceramic).lerp(new Color(TONE.lightHot), 0.6) },
      brown: { value: new Color(TONE.walnut).multiplyScalar(0.55) },
      amber: { value: new Color(TONE.gilt) },
      hot: { value: new Color(TONE.lightHot) },
      gaze: { value: vec(0, 0, 0) },
      power: { value: 1 },
      night: { value: 0 },
    },
    vertexShader: /* glsl */ `
      #include <morphtarget_pars_vertex>
      varying vec2 p;
      void main(){
        #include <begin_vertex>
        #include <morphtarget_vertex>
        p=transformed.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(transformed,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 p;
      uniform vec3 white,brown,amber,hot,gaze;
      uniform float power,night;
      void main(){
        vec2 q=p-vec2(sign(p.x)*${EYE.toFixed(3)},${LINE.toFixed(3)})-gaze.xy;
        float r=length(q), w=fwidth(r)*.8;
        float disc=1.-smoothstep(.028-w,.028+w,r);
        float pupil=1.-smoothstep(.0115-w,.0115+w,r);
        float bowl=smoothstep(.015,-.027,q.y)*(1.-pupil);
        vec3 inner=mix(brown,amber*(1.15+.6*night),bowl*.95);
        inner=mix(inner,brown*.35,pupil);
        inner=mix(brown*.5,inner,1.-smoothstep(.0225,.027,r));
        float spark=1.-smoothstep(.0052-w,.0052+w,length(q-vec2(-.0085,.010)));
        spark+=.6*(1.-smoothstep(.0026-w,.0026+w,length(q-vec2(.009,-.008))));
        vec3 c=mix(white*(.94-.5*smoothstep(-.004,.024,p.y-(${LINE.toFixed(3)}))),inner,disc);
        c=mix(c,hot*1.3,min(1.,spark));
        gl_FragColor=vec4(c*mix(.25,1.,power),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const cuts: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const eye = (outer: boolean) => (u: number, v: number, pose: number): [number, number] => {
      const t = (u * 2 - 1) * (outer ? 1 : 0.93),
        w = 1 - t * t,
        o = t * s;
      const x = s * EYE + t * (outer ? 0.055 : 0.0525);
      if (pose === 1) {
        // Open: a tall almond with a heavy upper lash and a lifted outer corner.
        const top = 0.0275 * w ** 0.6 + 0.0025 * o + (outer ? 0.0066 : 0),
          low = -0.0215 * w ** 0.75 + 0.0025 * o - (outer ? 0.0016 : 0);
        return [x, LINE + low + (top - low) * v];
      }
      const arc = pose === 2 ? 0.021 * w - 0.008 : -0.014 * w + 0.001;
      const thick = (outer ? 0.0044 : 0.0003) * w ** 0.45;
      return [x, LINE + arc + (v * 2 - 1) * thick + 0.003 * o];
    };
    lids.push(fit(head, incised, inlay(eye(true), 40, 8, 0.0014)));
    balls.push(fit(head, iris, inlay(eye(false), 40, 8, 0.0028)));
    // Eyebrows, drawn full and a little raised.
    cuts.push(
      surface(
        32,
        3,
        (u, v) => {
          const t = (2 * u - 1) * s,
            x = s * (0.09 + 0.058 * t);
          const y = 0.037 + 0.013 * (1 - t * t) - 0.007 * t + (v - 0.5) * 0.0105 * sin(u * PI) ** 0.6 * (1 - 0.3 * t);
          return vec(x, y, zAt(x, y) + 0.0015);
        },
        false,
      ),
    );
  }
  fit(head, incised, ...cuts);
  const lips = fit(
    head,
    incised,
    inlay(
      (u, v, pose) => {
        const t = u * 2 - 1,
          w = 1 - t * t;
        const half = pose === 1 ? 0.0165 * w ** 0.6 : 0.0032 * w ** 0.5;
        const reach = pose === 1 ? 0.031 : pose === 2 ? 0.051 : 0.041;
        const smile = pose === 2 ? 0.02 : 0.0125;
        return [t * reach, -0.147 + smile * t * t - (pose === 1 ? 0.004 : 0.002) + (v * 2 - 1) * half];
      },
      40,
      6,
      0.0016,
    ),
  );
  const sparks = [-1, 1].map((s) => {
    const spark = glow(TONE.light, 0.15);
    spark.position.set(s * EYE, LINE, zAt(EYE, LINE) + 0.012);
    head.add(spark);
    return spark;
  });

  // Centre part swept back over both temples. The lower wave curls under
  // the cap, so its edge has substance even when seen from below.
  function wave(a: number, v: number) {
    const phi = -0.43 + 0.76 * cos(a) + 0.028 * cos(8 * a) + 0.066 * cos(2 * a);
    const h = phi + (PI / 2 - phi) * v;
    const spiral = 5 * a + 3.8 * v * Math.sign(sin(a)) * sin(a) ** 2;
    const r = 1 + 0.029 * cos(spiral * 2) + 0.011 * cos(spiral * 4);
    return vec(0.229 * r * sin(a) * cos(h), 0.285 * sin(h), -0.024 + 0.242 * r * cos(a) * cos(h));
  }
  fit(
    head,
    hair,
    surface(144, 36, (u, v) => {
      const w = wave(turn * u, max(0, (v * 36 - 2) / 34));
      if (v < 0.055) {
        w.multiplyScalar(v === 0 ? 0.75 : 0.956);
        w.y -= 0.014;
      }
      return w;
    }),
  );
  const curl: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const path = [];
      for (let i = 0; i <= 28; i++) {
        const t = i / 28,
          a = s * PI * t;
        const p = wave(a, 0.025 + k * 0.115 + 0.056 * sin(t * turn) + 0.21 * smooth(0.77, 1, t));
        p.y += 0.018 * k * sin(PI * t);
        path.push(p);
      }
      curl.push(cord(path, (t) => (0.017 + 0.009 * sin(t * PI) ** 0.6) * (1 - 0.1 * k), 48, 12));
    }
  }
  fit(head, hair, ...curl);
  const pins: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const path = [];
    for (let j = 0; j <= 36; j++)
      path.push(
        wave(s * (0.005 + j * 0.0871), 0.32 + 0.084 * sin(j * 0.18) + 0.27 * smooth(27, 36, j)).multiplyScalar(
          1.05,
        ),
      );
    pins.push(cord(path, 0.0035, 56));
    pins.push(
      ring(0.025, 0.005)
        .rotateY(s * 0.78)
        .translate(s * 0.204, -0.092, 0.052),
    );
  }
  fit(head, gold, ...pins);
  return (open: number, glad: number, talk: number, x: number, y: number, night: number) => {
    for (let i = 0; i < 2; i++) {
      for (const m of [lids[i], balls[i]]) {
        m.morphTargetInfluences![0] = open;
        m.morphTargetInfluences![1] = glad;
      }
      balls[i].visible = open > 0.12;
      sparks[i].material.opacity = open * (0.04 + 0.3 * night);
    }
    lips.morphTargetInfluences![0] = talk;
    lips.morphTargetInfluences![1] = glad;
    iris.uniforms.gaze.value.set(0.017 * x, 0.0035 - 0.014 * y, 0);
    iris.uniforms.night.value = night;
  };
}

// Back of hand at -Z. A shallow cup in the palm continues into four
// individually tapered fingers. Their tips make one descending arc.
function palm() {
  const parts = [
    loft(
      [
        [-0.023, 0],
        [-0.014, 0.032, 0.023],
        [0.015, 0.043, 0.023],
        [0.051, 0.057, 0.024],
        [0.079, 0.055, 0.021],
        [0.087, 0.05, 0.017],
        [0.094, 0],
      ],
      32,
      (p) => (p.z += 3.6 * sq(p.x)),
    ),
  ];
  for (let k = 0; k < 4; k++) {
    const x = (k - 1.5) * 0.023,
      l = [0.07, 0.092, 0.101, 0.091][k];
    parts.push(
      surface(12, 14, (u, t) => {
        const r = (0.0125 + k * 0.00052) * (1 - 0.34 * t) * sqrt(max(0, 1 - sq(max(0, (t - 0.9) * 10))));
        return vec(
          x * (1 + 0.38 * t) + r * sin(turn * u),
          0.067 + l * t,
          0.004 + 3.6 * x * x + 0.022 * t * t + 0.017 * t * (1 - k / 3) + r * cos(turn * u),
        );
      }),
    );
  }
  parts.push(
    cord(
      [vec(0.018, 0.014, 0.002), vec(0.048, 0.029, 0.015), vec(0.08, 0.056, 0.028), vec(0.087, 0.088, 0.036)],
      (t) => 0.022 * (1 - 0.46 * t) * sqrt(1 - sq(max(0, 8 * t - 7))),
      20,
      12,
    ),
  );
  return mergeGeometries(parts);
}

const count = 20;
function flute(a: number, t: number) {
  const hips = bell((t - 0.786) / 0.174);
  const r = 0.212 - 0.068 * t + 0.03 * hips + 0.02 * sq(1 - t) - 0.008 * smooth(0.865, 0.98, t);
  const angle = a + 0.079 * sin(PI * t) + 0.033 * t + 0.1 * hips * cos(a + 0.5);
  const cut = sqrt(0.018 + 0.5 - 0.5 * cos(count * a));
  const depth = 0.025 * (0.86 + 0.14 * cos(a * 3)) * (1 - 0.42 * hips);
  return vec(
    (r - depth * cut) * sin(angle) - 0.024 * hips,
    0.109 + t * 0.855 - 0.018 * cos(a + 0.23) * hips,
    (r * 0.89 - depth * cut) * cos(angle) - 0.004 * hips,
  );
}

// Each fillet carries its own station number and height. The chase travels
// along the dressed stone, following the hip and the gathered side of the skirt.
function inlays() {
  const parts = [];
  for (let k = 0; k < count; k++) {
    const g = surface(
      4,
      56,
      (u, t) => {
        const a = (turn * k) / count + (u - 0.5) * 0.062;
        const p = flute(a, t);
        p.x += sin(a) * 0.0029;
        p.z += cos(a) * 0.0029;
        return p;
      },
      false,
    );
    const locations: number[] = [];
    for (let j = 0; j <= 56; j++) for (let i = 0; i <= 4; i++) locations.push(k, j / 56, i / 2 - 1);
    g.setAttribute('place', new Float32BufferAttribute(locations, 3));
    parts.push(g);
  }
  const m = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    uniforms: {
      tint: { value: new Color(TONE.light) },
      brass: { value: new Color(TONE.brass) },
      awake: { value: 1 },
      night: { value: 0 },
      time: { value: 0 },
      hear: { value: 0 },
      think: { value: 0 },
      voice: { value: 0 },
      yes: { value: 0 },
      ask: { value: 0 },
      pulse: { value: 0 },
      since: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 place;
      varying vec3 info;
      varying vec3 N;
      void main(){
        info=place;
        N=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 info;
      varying vec3 N;
      uniform vec3 tint,brass;
      uniform float awake,night,time,hear,think,voice,yes,ask,pulse,since;
      float wave(float q){ return exp(-q*q); }
      void main(){
        float k=info.x,t=info.y,even=1.-step(.5,mod(k+.1,2.));
        float chase=fract(time*.46-k*.096);
        float receiving=step(k,6.)*(.24+.94*wave(6.*(chase-.44)));
        float upward=wave(5.*(t-1.65*fract(since*.44-k*.078)+.28));
        float speaking=wave(5.*(t+1.6*fract(time*1.3)-1.31));
        float fall=wave(5.*(t+1.75*fract(since*.76)-1.37));
        float a=awake*(even*(.058+.42*pulse+ask*(.78+.29*cos(time*3.)) +1.28*voice*(.66+speaking))
          +hear*receiving*1.55+think*upward*1.8+yes*(.78+1.5*fall));
        vec3 n=normalize(N);
        vec3 base=brass*(.24+.31*max(0.,n.z)+.72*pow(max(0.,n.z),12.));
        float width=mix(.48,.89,clamp(a,0.,1.));
        float edge=1.-smoothstep(width-.16,width+.11,abs(info.z));
        float line=even*edge;
        gl_FragColor=vec4(base*(1.-.9*night) + tint*a,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor*=max(line, min(1.,a)*(.15+.85*edge));
      }`,
  });
  return new Mesh(mergeGeometries(parts), m);
}

/** Two bones that never change length. Writes the elbow, and pulls an impossible target into range. */
const along = vec(0, 0, 0),
  out = vec(0, 0, 0);
function bend(shoulder: Vector3, wrist: Vector3, a: number, b: number, pole: Vector3, elbow: Vector3) {
  along.subVectors(wrist, shoulder);
  const d = min((a + b) * 0.995, max(abs(a - b) + 0.02, along.length()));
  along.normalize();
  wrist.copy(shoulder).addScaledVector(along, d);
  const k = (a * a - b * b + d * d) / (2 * d);
  out.copy(pole).addScaledVector(along, -pole.dot(along)).normalize();
  elbow
    .copy(shoulder)
    .addScaledVector(along, k)
    .addScaledVector(out, sqrt(max(0, a * a - k * k)));
}
/** Stand an object at a point with +Y along `up` and +Z as near `front` as it can be. */
const ax = vec(0, 0, 0),
  ay = vec(0, 0, 0),
  az = vec(0, 0, 0),
  frame = new Matrix4();
function stand(o: Object3D, at: Vector3, up: Vector3, front: Vector3) {
  ay.copy(up).normalize();
  az.copy(front).addScaledVector(ay, -front.dot(ay)).normalize();
  ax.crossVectors(ay, az);
  o.position.copy(at);
  o.quaternion.setFromRotationMatrix(frame.makeBasis(ax, ay, az));
}
function mirror(g: BufferGeometry) {
  g.scale(-1, 1, 1);
  const ix = g.index!;
  for (let i = 0; i < ix.count; i += 3) {
    const a = ix.getX(i);
    ix.setX(i, ix.getX(i + 1));
    ix.setX(i + 1, a);
  }
  return g;
}

// The thumb is the last sweep in a hand and stays with the palm when the fingers fold.
const THUMB = 21 * 12;
const UPPER = 0.232,
  FORE = 0.212,
  HAND = 0.8;
/** One carved limb, shoulder to fingertips, at rest along +Y and hung on five bones. */
function limb(side: number) {
  const L = UPPER + FORE;
  const profile = [
    [-0.03, 0.05],
    [0.06, 0.056],
    [0.17, 0.049],
    [0.225, 0.0445],
    [0.27, 0.0465],
    [0.32, 0.045],
    [0.38, 0.0365],
    [0.425, 0.0285],
    [L + 0.016, 0.027],
  ];
  const sleeve = surface(28, 52, (u, v) => {
    const y = -0.03 + v * (L + 0.046);
    let i = 1;
    while (i < profile.length - 1 && profile[i][0] < y) i++;
    const [y0, r0] = profile[i - 1],
      [y1, r1] = profile[i];
    const r = r0 + (r1 - r0) * smooth(y0, y1, y);
    return vec(r * sin(turn * u), y, r * (0.98 - 0.16 * smooth(0.36, L, y)) * cos(turn * u));
  });
  const g = mergeGeometries([sleeve, palm().scale(HAND, HAND, HAND).translate(0, L + 0.01, 0)]);
  if (side > 0) mirror(g);
  const p = g.getAttribute('position'),
    knuckle = L + 0.01 + 0.074 * HAND,
    ids: number[] = [],
    amounts: number[] = [];
  const stops = [UPPER - 0.026, UPPER + 0.026, L - 0.002, knuckle + 0.005],
    widths = [0.025, 0.025, 0.022, 0.011];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i),
      thumb = i >= p.count - THUMB;
    let a = 0,
      w = 0;
    for (let k = 0; k < (thumb ? 3 : 4); k++) {
      const e = smooth(stops[k] - widths[k], stops[k] + widths[k], y);
      if (e > 0) {
        a = k;
        w = e;
      }
    }
    ids.push(a, a + 1, 0, 0);
    amounts.push(1 - w, w, 0, 0);
  }
  g.setAttribute('skinIndex', new Uint16BufferAttribute(ids, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(amounts, 4));
  return g;
}

/** Where a hand goes. x is measured outward from the midline, so one pose serves either side. */
interface Pose {
  wrist: number[];
  fingers: number[];
  palm: number[];
  pole: number[];
  curl: number;
}
const pose = (wrist: number[], fingers: number[], palm: number[], pole: number[], curl: number): Pose => ({
  wrist,
  fingers,
  palm,
  pole,
  curl,
});
const FOLDED = [
  pose([0.078, 1.035, 0.2], [-1, -0.16, 0.06], [0, -0.1, -1], [1, -0.55, -0.15], 0.3),
  pose([0.088, 1.02, 0.232], [-1, -0.1, 0.02], [0, -0.1, -1], [1, -0.55, -0.15], 0.35),
];
/** Per mood: her right hand, then her left. */
const ACTS: Record<Mood, Pose[]> = {
  idle: FOLDED,
  listening: [
    FOLDED[0],
    pose([0.262, 1.385, 0.1], [-0.28, 1, -0.1], [-0.75, 0, 0.7], [1, -0.7, 0], 0.4),
  ],
  thinking: [
    pose([0.05, 1.262, 0.2], [-0.28, 0.95, -0.25], [-0.45, 0.1, -0.9], [1, -0.7, 0.2], 1.0),
    pose([-0.05, 1.062, 0.225], [-1, 0.08, -0.06], [0, 0.35, -0.9], [1, -0.7, 0.1], 0.35),
  ],
  speaking: [
    FOLDED[0],
    pose([0.36, 1.15, 0.19], [0.82, 0.42, 0.4], [-0.3, 0.75, 0.6], [0.5, -1, -0.2], 0.16),
  ],
  'needs-you': [
    pose([0.02, 1.115, 0.235], [-0.86, 0.42, 0.28], [0.1, 0.75, 0.65], [1, -0.7, 0], 0.12),
    pose([0.315, 1.32, 0.19], [0.74, 0.04, 0.67], [-0.06, 1, 0.08], [0.7, -1, 0], 0.18),
  ],
  approved: [
    // The capital hops for joy and she catches it: both hands up, steadying what she carries.
    pose([0.19, 1.578, 0.05], [-0.3, 1, 0.06], [-1, -0.2, 0.15], [1, -0.1, 0.25], 0.14),
    pose([0.19, 1.578, 0.05], [-0.3, 1, 0.06], [-1, -0.2, 0.15], [1, -0.1, 0.25], 0.14),
  ],
  unbound: [
    pose([0.232, 0.815, 0.035], [-0.03, -1, 0.1], [-1, 0, 0.12], [0.5, 0, -1], 0.3),
    pose([0.232, 0.815, 0.035], [-0.03, -1, 0.1], [-1, 0, 0.12], [0.5, 0, -1], 0.3),
  ],
};
const MOVES = Object.keys(ACTS) as Mood[];

/** Karya. Below the belt she is a column and never bends. Above it she is a person: the torso
 * turns and leans on the belt, both arms are free, and the capital can lift off her head. */
export function karya(): Candidate {
  const root = new Group(),
    body = group(root),
    waist = group(body, -0.012, 0.955, 0),
    torso = group(waist, 0.012, -0.955, 0),
    neck = group(torso, 0, 1.343, 0.006);
  const head = group(neck, 0, 0.155, 0.012);
  head.scale.setScalar(0.69);
  const clay = limestone(TONE.travertine),
    cloth = limestone(TONE.ceramic),
    mane = limestone(TONE.concrete),
    skin = limestone(TONE.travertine);
  // Direct sun in the hall is fierce: a cloth much paler than this loses its folds.
  cloth.color.lerp(new Color(TONE.ceramicShade), 0.4).multiplyScalar(0.8);
  clay.color.multiplyScalar(0.82);
  skin.color.multiplyScalar(0.86);
  cloth.vertexColors = skin.vertexColors = true;
  const gold = finish(TONE.gilt, 0.27, 0.73, TONE.brass, 0),
    dark = finish(TONE.walnut, 0.46, 0.14);
  const lamp = finish(TONE.brass, 0.29, 0.39, TONE.light, 0);
  const eyes = portrait(head, skin, mane, gold, dark);
  const stone: BufferGeometry[] = [],
    brass: BufferGeometry[] = [],
    linen: BufferGeometry[] = [];
  const dye = (g: BufferGeometry, value?: (i: number) => number) => {
    const n = g.getAttribute('position').count,
      c = new Float32Array(n * 3).fill(1);
    if (value) for (let i = 0; i < n; i++) c.fill(value(i), i * 3, i * 3 + 3);
    return g.setAttribute('color', new Float32BufferAttribute(c, 3));
  };

  // Paired plaits come over the shoulders, and a broad braid buttresses the nape. They hang
  // from the neck and swing a beat behind it.
  const swing = group(torso, 0, 1.45, 0);
  const locks: BufferGeometry[] = [],
    ties: BufferGeometry[] = [];
  for (const s of [-1, 0, 1]) {
    for (let strand = 0; strand < 3; strand++) {
      const path = [];
      for (let j = 0; j <= 44; j++) {
        const u = j / 44,
          a = turn * (strand / 3 + 1.77 * u);
        const width = (s ? 0.021 : 0.046) * (1 - 0.39 * u);
        path.push(
          vec(
            s * (0.13 + 0.02 * sin(u * PI)) + width * sin(a),
            1.536 - u * (s ? 0.39 : 0.515),
            (s ? 0.02 + 0.13 * smooth(0.14, 0.81, u) : -0.089 - 0.049 * smooth(0.012, 0.18, u) - 0.014 * sin(u * PI)) +
              width * 0.51 * sin(2 * a),
          ),
        );
      }
      locks.push(
        cord(path, (t) => (s ? 0.019 : 0.033) * (1 - 0.39 * t) * smooth(1, 0.91, t) * smooth(0, 0.098, t), 62, 10),
      );
    }
    ties.push(
      ring(s ? 0.022 : 0.046, 0.005)
        .rotateX(PI / 2)
        .translate(s * 0.133, s ? 1.192 : 1.081, s ? 0.147 : -0.146),
    );
  }
  fit(swing, mane, ...locks).position.y = -1.45;
  fit(swing, gold, ...ties).position.y = -1.45;
  // A basket of gadroons opens into the square abacus.
  const cap = group(neck, 0, 0.299, -0.006),
    bezel = group(cap);
  const echinus = loft(
    [
      [0, 0.092],
      [0.009, 0.118],
      [0.028, 0.121],
      [0.039, 0.128],
      [0.071, 0.157],
      [0.084, 0.167],
      [0.091, 0.165],
      [0.094, 0],
    ],
    160,
    (p, a, v) => {
      const f = 1 + 0.036 * cos(24 * a) * bell((v - 0.58) / 0.215);
      p.x *= f;
      p.z *= f;
    },
  );
  const abacus = loft(
    [
      [0.087, 0],
      [0.087, 0.166],
      [0.091, 0.173],
      [0.11, 0.173],
      [0.115, 0.168],
      [0.115, 0],
    ],
    112,
    (p, a) => {
      const f = (sin(a) ** 8 + cos(a) ** 8) ** (-1 / 8);
      p.x *= f;
      p.z *= f;
    },
  );
  fit(cap, cloth, dye(echinus), dye(abacus));
  fit(
    cap,
    gold,
    loft([
      [0.028, 0.119],
      [0.03, 0.13],
      [0.037, 0.13],
      [0.041, 0.126],
    ]),
    ring(0.164, 0.005)
      .rotateX(PI / 2)
      .translate(0, 0.084, 0),
  );
  const motifs = [];
  for (let k = 0; k < 16; k++) {
    motifs.push(
      loft(
        [
          [0, 0.001],
          [0.01, 0.007],
          [0.02, 0.001],
        ],
        8,
      )
        .translate(0, 0.009, 0.126)
        .rotateY((turn * k) / 16),
    );
  }
  fit(
    bezel,
    lamp,
    ...motifs,
    loft([
      [0.006, 0.117],
      [0.009, 0.124],
      [0.018, 0.125],
      [0.021, 0.122],
    ]),
  );
  // A drum of light sits inside the crown and shows when the capital lifts.
  const drum = fit(neck, lamp, loft([[-0.03, 0], [-0.03, 0.09], [0.066, 0.09], [0.066, 0]], 48));
  drum.position.set(0, 0.299, -0.006);
  const crownLight = glow(TONE.light, 0.46);
  crownLight.position.set(0, 0.009, 0.116);
  cap.add(crownLight);

  stone.push(
    loft([
      [1.165, 0],
      [1.172, 0.13, 0.107],
      [1.231, 0.185, 0.111],
      [1.275, 0.196, 0.092],
      [1.297, 0.16, 0.078],
      [1.315, 0.106, 0.073],
      [1.337, 0.073, 0.064],
      [1.38, 0.065, 0.058],
      [1.438, 0.079, 0.071],
      [1.448, 0],
    ]),
  );
  // The groove between two pleats is always in shade, whatever the sun is doing.
  const pleats = surface(count * 12, 56, (u, t) => flute(u * turn, t));
  fit(body, cloth, dye(pleats, (i) => 0.79 + 0.21 * cos((turn * i) / 12)));
  const lines = inlays();
  body.add(lines);

  // Deep nested swags of the overfold are caught at one shoulder.
  const wrap = loft(
    [
      [0.918, 0.151, 0.117, 0, -0.023],
      [0.923, 0.196, 0.173, 0, -0.023],
      [0.936, 0.191, 0.165, 0, -0.023],
      [1.001, 0.153, 0.125, 0, -0.013],
      [1.088, 0.153, 0.127, 0, -0.006],
      [1.145, 0.175, 0.139, 0.009],
      [1.2, 0.192, 0.148, 0.012],
      [1.25, 0.203, 0.13],
      [1.275, 0.196, 0.113],
      [1.282, 0.185, 0.1],
      [1.266, 0.154, 0.084],
    ],
    120,
    (p, a, v) => {
      const r = 0.007 * cos(13 * a + v * 1.6) + 0.006 * cos(7 * a - 2 * v);
      p.x += r * sin(a);
      p.z += r * cos(a);
      p.y += (0.026 * sin(a) - 0.065 * sq(cos(a))) * (0.18 + 0.82 * v);
    },
  );
  linen.push(wrap);
  for (let k = 0; k < 5; k++) {
    const path = [];
    for (let i = 0; i <= 32; i++) {
      const a = (PI * i) / 32 - PI / 2,
        f = cos(a);
      path.push(
        vec(
          0.186 * sin(a),
          1.27 + 0.029 * sin(a) - (0.084 + k * 0.04) * f,
          (0.121 + 0.023 * k - 0.0045 * k * k) * f + 0.014,
        ),
      );
    }
    linen.push(cord(path, (t) => 0.008 + 0.017 * sin(t * PI), 48, 12));
    if (!k)
      brass.push(
        cord(
          path.map((p) => p.add(vec(0, 0.018, 0.01))),
          0.0055,
          42,
        ),
      );
  }
  brass.push(
    loft(
      [
        [0.951, 0.141, 0.097],
        [0.951, 0.193, 0.161],
        [0.956, 0.196, 0.17],
        [0.989, 0.183, 0.156],
        [0.995, 0.175, 0.143],
        [0.995, 0.132, 0.104],
      ],
      88,
      (p, a) => {
        p.y -= 0.013 * cos(a + 0.23);
        p.x -= 0.018;
      },
    ),
  );
  // Scotia between two torus mouldings, lifted clear of the floor.
  fit(
    body,
    clay,
    loft(
      [
        [0, 0],
        [0, 0.223],
        [0.005, 0.243],
        [0.01, 0.251],
        [0.023, 0.251],
        [0.032, 0.247],
        [0.037, 0.232],
        [0.041, 0.225],
        [0.055, 0.21],
        [0.065, 0.207],
        [0.077, 0.217],
        [0.084, 0.237],
        [0.095, 0.242],
        [0.108, 0.238],
        [0.118, 0.222],
        [0.127, 0.209],
        [0.128, 0],
      ],
      96,
    ),
  );
  fit(
    body,
    gold,
    loft([
      [0.027, 0.244],
      [0.032, 0.251],
      [0.039, 0.251],
      [0.043, 0.238],
      [0.044, 0.224],
    ]),
    ring(0.236, 0.005)
      .rotateX(PI / 2)
      .translate(0, 0.107, 0),
  );
  fit(
    body,
    lamp,
    loft([
      [-0.011, 0],
      [-0.011, 0.205],
      [-0.007, 0.235],
      [0.003, 0.236],
      [0.006, 0],
    ]),
  );
  // Grazing light under the plinth. A short annulus gives
  // the lift a continuous footprint even with the guest behind her.
  const spill = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    uniforms: { tint: { value: new Color(TONE.light) }, level: { value: 0 } },
    vertexShader: /* glsl */ `
      varying float r;
      void main(){
        r=length(position.xz);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying float r;
      uniform vec3 tint;
      uniform float level;
      void main(){
        float fade=(1.-smoothstep(.207,.378,r))*level;
        gl_FragColor=vec4(tint,.31);
        #include <colorspace_fragment>
        gl_FragColor*=fade;
      }`,
  });
  const pool = fit(
    root,
    spill,
    loft(
      [
        [0, 0.38],
        [0, 0],
      ],
      72,
    ),
  );
  // Sun clasp, two chased edges and a short pendant. The waist and
  // basket share the same diamond motif as the rotunda's solar dial.
  brass.push(
    ring(0.036, 0.006).translate(-0.019, 0.962, 0.164),
    loft(
      [
        [-0.049, 0],
        [0, 0.024],
        [0.048, 0],
      ],
      4,
    ).translate(-0.019, 0.96, 0.164),
  );
  for (const y of [0.956, 0.984]) {
    brass.push(
      ring(y > 0.97 ? 0.184 : 0.196, 0.0028)
        .rotateX(PI / 2)
        .scale(1, 1, 0.87)
        .rotateX(0.069)
        .translate(-0.018, y, 0),
    );
  }
  fit(
    torso,
    lamp,
    loft(
      [
        [-0.021, 0],
        [0, 0.013],
        [0.021, 0],
      ],
      6,
    ).translate(-0.019, 0.962, 0.182),
  );
  // Rounded caps of cloth over each shoulder: the sleeves turn underneath them.
  for (const s of [-1, 1])
    linen.push(
      loft(
        [
          [-0.066, 0],
          [-0.058, 0.04, 0.038],
          [-0.03, 0.072, 0.066],
          [0.004, 0.081, 0.073],
          [0.034, 0.072, 0.064],
          [0.056, 0.046, 0.042],
          [0.064, 0],
        ],
        40,
      ).translate(s * 0.172, 1.238, 0.002),
    );
  fit(torso, clay, ...stone);
  fit(torso, gold, ...brass);
  fit(torso, cloth, ...linen.map((g) => dye(g)));

  // Both arms. The hem of each sleeve flares and drags a little behind the arm.
  const arms = [-1, 1].map((s) => {
    const bones = Array.from({ length: 5 }, () => new Bone()),
      L = UPPER + FORE;
    [0, UPPER, UPPER, L, L + 0.01 + 0.074 * HAND].forEach((y, i) => {
      bones[i].position.y = y;
      torso.add(bones[i]);
    });
    const mesh = new SkinnedMesh(limb(s), clay);
    mesh.frustumCulled = false;
    torso.add(mesh);
    root.updateMatrixWorld(true);
    mesh.bind(new Skeleton(bones));
    const cloak = new Group();
    bones[0].add(cloak);
    const fold = (a: number, v: number) => 1 + smooth(0.1, 0.9, v) * (0.075 * cos(9 * a) + 0.03 * cos(5 * a + 1));
    const rows = [
      [-0.034, 0.03],
      [-0.024, 0.058],
      [0, 0.0735],
      [0.04, 0.0755],
      [0.08, 0.0765],
      [0.115, 0.08],
      [0.146, 0.086],
      [0.149, 0.0815],
      [0.142, 0.074],
      [0.1, 0.066],
    ];
    const sleeve = loft(rows, 72, (p, a, v) => {
      p.x *= fold(a, v);
      p.z *= fold(a, v);
    });
    fit(cloak, cloth, dye(sleeve));
    const hem = [];
    for (let i = 0; i <= 64; i++) {
      const a = (turn * i) / 64,
        r = 0.0865 * fold(a, 0.667);
      hem.push(vec(r * sin(a), 0.143, r * cos(a)));
    }
    fit(cloak, gold, cord(hem, 0.0048, 96));
    const bangle = loft(
      [
        [-0.017, 0.0305],
        [-0.017, 0.0365],
        [-0.011, 0.0395],
        [-0.007, 0.0365],
        [0.007, 0.0365],
        [0.011, 0.0395],
        [0.017, 0.0365],
        [0.017, 0.0305],
      ],
      40,
    );
    fit(bones[2] as unknown as Group, gold, bangle.translate(0, FORE - 0.046, 0));
    return {
      s,
      bones,
      cloak,
      shoulder: vec(s * 0.172, 1.238, 0.002),
      elbow: vec(0, 0, 0),
      wrist: vec(0, 0, 0),
      goal: vec(0, 0, 0),
      up: vec(0, 0, 0),
      front: vec(0, 0, 0),
      pole: vec(0, 0, 0),
      x: new Spring(0, 120, 13),
      y: new Spring(0, 120, 13),
      z: new Spring(0, 120, 13),
      drag: new Follow(0, 0.13),
    };
  });

  // The phiale: the shallow dish the caryatids of the Erechtheion carried. A decision stands
  // in it as a cut amber stone, the same diamond as her clasp.
  const dish = group(torso);
  const wine = finish(TONE.felt, 0.5, 0.2);
  const bowl = loft(
    [
      [0, 0],
      [0, 0.026],
      [0.005, 0.03],
      [0.009, 0.05],
      [0.02, 0.077],
      [0.034, 0.092],
      [0.038, 0.095],
      [0.041, 0.092],
      [0.037, 0.086],
    ],
    96,
    (p, a, v) => {
      const f = 1 + 0.03 * cos(20 * a) * bell((v - 0.5) / 0.2);
      p.x *= f;
      p.z *= f;
    },
  );
  fit(dish, gold, bowl, ring(0.092, 0.004).rotateX(PI / 2).translate(0, 0.039, 0));
  fit(dish, wine, loft([[0.037, 0.087], [0.022, 0.071], [0.013, 0.04], [0.012, 0]], 64));
  const gem = group(dish, 0, 0.115, 0);
  const amberStone = finish(TONE.felt, 0.22, 0.15, TONE.amber, 1);
  amberStone.flatShading = true;
  fit(gem, amberStone, loft([[-0.068, 0], [-0.004, 0.041], [0.012, 0.041], [0.068, 0]], 6));
  fit(gem, gold, ring(0.043, 0.0035).rotateX(PI / 2).translate(0, 0.004, 0));
  const blaze = glow(TONE.amber, 0.42);
  gem.add(blaze);


  const yaw = new Follow(0, 0.15),
    pitch = new Follow(0, 0.13),
    trail = new Follow(0, 0.26),
    roll = new Follow(0, 0.2),
    voice = new Follow(0, 0.06),
    hop = new Spring(0, 150, 9),
    offer = new Spring(0, 160, 13);
  const hue = new Color(TONE.light),
    mint = new Color(TONE.mint),
    amber = new Color(TONE.amber);
  const reachDir = vec(0, 0, 0),
    foreDir = vec(0, 0, 0),
    hint = vec(0, 0, 0),
    ACROSS = vec(1, 0, 0);
  let since = 0,
    last = '',
    spin = 0;
  return {
    root,
    update(f) {
      const { weight: w, night, presence: p, reduced } = f;
      const { listening: hear, thinking: think, speaking: say, 'needs-you': ask, approved: yes, unbound: off } = w;
      const t = reduced ? 1.4 : f.time,
        dt = reduced ? 0 : f.dt,
        b = reduced ? 0 : f.beat;
      if (last !== f.mood) {
        last = f.mood;
        since = 0;
      }
      since = dt <= 0 ? 9 : since + dt;
      const live = 1 - off,
        v = voice.to(say * (reduced ? 0.55 : f.voice), dt);
      const arrive = smooth(0.1, 0.91, p),
        wake = live * smooth(0.39, 0.97, p);
      const x = yaw.to(f.look.yaw * live, dt),
        y = pitch.to(f.look.pitch * live, dt);
      // A dip before the two gestures that matter, and a glance at the dish before she looks to you.
      const wind = (f.mood === 'needs-you' || f.mood === 'approved') && since < 0.19 ? sin((PI * since) / 0.19) : 0;
      const glance = ask * bell((since - 0.46) / 0.22);
      const joy = hop.to(f.mood === 'approved' ? 1 : 0, dt),
        given = offer.to(f.mood === 'needs-you' ? 1 : 0, dt);
      const sway = live * (reduced ? 0 : 1);
      spin = (spin + dt * think * 0.8) % turn;
      root.visible = p > 0.002;
      body.scale.setScalar(arrive);
      const goX = reduced ? 0 : live * Math.tanh(f.travel.x),
        goZ = reduced ? 0 : live * Math.tanh(f.travel.z);
      body.position.set(
        0,
        0.034 +
          0.004 * sin(t * 1.34) * live -
          0.027 * off +
          0.03 * max(0, joy - yes) -
          0.012 * wind +
          (reduced ? 0 : 0.004 * live * Math.tanh(f.travel.y)),
        ask * 0.03,
      );
      body.rotation.set(0.03 * goZ, 0.22 * x + 1.17 * (1 - arrive), -0.03 * goX, 'YXZ');
      // Everything above the belt acts. Weight settles on one hip, and swaps slowly.
      const ease = sin(t * 0.52) * sway;
      waist.rotation.set(
        0.07 * hear + 0.03 * think + 0.05 * ask + 0.085 * wind - 0.05 * joy + 0.03 * v + 0.05 * off + 0.05 * goZ + 0.012 * sin(t * 1.34) * sway,
        0.3 * x + 0.12 * hear - 0.16 * think + 0.1 * say + 0.1 * ask,
        0.022 * ease - 0.055 * hear + 0.05 * think - 0.03 * say - 0.045 * ask - 0.05 * goX + 0.03 * yes * sin(t * 4.2) * sway,
        'YXZ',
      );
      const tilt = -0.2 * hear + 0.12 * think - 0.07 * say + 0.11 * ask + 0.02 * yes - 0.03 * ease * (1 - yes);
      const turnTo = 0.5 * x - 0.12 * hear + 0.34 * think - 0.1 * say - 0.08 * ask + 0.42 * glance;
      neck.rotation.set(
        0.62 * y +
          0.05 * hear +
          0.2 * think +
          0.16 * off -
          0.05 * yes +
          0.09 * wind +
          0.13 * glance +
          0.05 * v * sin(t * 5.3) +
          0.16 * (joy - yes),
        turnTo,
        tilt,
        'YXZ',
      );
      // Plaits: they follow late, then hang.
      const late = trail.to(turnTo, dt),
        lag = roll.to(tilt, dt);
      swing.rotation.set(0.04 * (y - 0.4 * wind) + 0.05 * goZ, 0.42 * late + 0.22 * (turnTo - late), 0.3 * lag + 0.06 * goX, 'YXZ');

      const blink = reduced ? 0 : bell((((t + 1.3) % 4.7) - 2.6) / 0.075) + bell((((t + 1.3) % 9.4) - 7.62) / 0.075);
      const open = wake * (1 - min(1, blink)) * (1 - 0.3 * think) * (1 - yes) * (1 + 0.1 * hear);
      eyes(open, yes * wake, min(1, 1.15 * v), x * 1.1 + 0.9 * glance + 0.5 * think, y - 0.4 * glance + 0.75 * think, night);

      for (let i = 0; i < 2; i++) {
        const h = arms[i];
        h.goal.set(0, 0, 0);
        h.up.set(0, 0, 0);
        h.front.set(0, 0, 0);
        h.pole.set(0, 0, 0);
        let curl = 0;
        for (const m of MOVES) {
          const k = w[m];
          if (k < 0.0005) continue;
          const a = ACTS[m][i];
          h.goal.x += k * a.wrist[0];
          h.goal.y += k * a.wrist[1];
          h.goal.z += k * a.wrist[2];
          h.up.x += k * a.fingers[0];
          h.up.y += k * a.fingers[1];
          h.up.z += k * a.fingers[2];
          h.front.x += k * a.palm[0];
          h.front.y += k * a.palm[1];
          h.front.z += k * a.palm[2];
          h.pole.x += k * a.pole[0];
          h.pole.y += k * a.pole[1];
          h.pole.z += k * a.pole[2];
          curl += k * a.curl;
        }
        const talk = i ? say : 0,
          lilt = reduced ? 0 : sin(t * 2.7);
        // On the way up to the capital the hands swing wide of her face.
        h.goal.x += talk * 0.018 * lilt + 0.17 * yes * bell((since - 0.17) / 0.12);
        h.goal.y +=
          talk * (0.055 * v + 0.016 * lilt) - 0.075 * wind + (i ? 0.007 * ask * sin(t * 2.4) * sway : 0) + 0.003 * sin(t * 1.34) * sway;
        h.goal.z += 0.03 * v * talk;
        h.up.z -= 0.3 * v * talk;
        h.wrist.set(h.s * h.x.to(h.goal.x, dt), h.y.to(h.goal.y, dt), h.z.to(h.goal.z, dt));
        h.up.x *= h.s;
        h.front.x *= h.s;
        h.pole.x *= h.s;
        bend(h.shoulder, h.wrist, UPPER, FORE, h.pole, h.elbow);
        const [upper, mid, fore, hand, digits] = h.bones;
        reachDir.subVectors(h.elbow, h.shoulder);
        foreDir.subVectors(h.wrist, h.elbow);
        stand(upper, h.shoulder, reachDir, h.pole);
        stand(hand, h.wrist, h.up, h.front);
        // The forearm takes up the hand's twist, so the wrist only ever hinges.
        hint.crossVectors(hint.crossVectors(h.up, h.front), foreDir);
        stand(fore, h.elbow, foreDir, hint);
        mid.position.copy(h.elbow);
        mid.quaternion.slerpQuaternions(upper.quaternion, fore.quaternion, 0.5);
        digits.quaternion.setFromAxisAngle(ACROSS, curl + 0.05 * sin(t * 1.1 + i) * sway).premultiply(hand.quaternion);
        digits.position.set(0, 0.01 + 0.074 * HAND, 0).applyQuaternion(hand.quaternion).add(h.wrist);
        const pull = h.y.velocity;
        h.cloak.rotation.x = h.drag.to(reduced ? 0 : Math.tanh(pull * 0.6) * 0.16, dt);
      }

      const held = max(0, given) * wake;
      dish.visible = held > 0.02;
      dish.scale.setScalar(max(0.01, min(1.1, held)));
      const left = arms[1];
      dish.position.copy(left.wrist);
      dish.position.x += 0.05;
      dish.position.y += 0.024;
      dish.position.z += 0.048;
      gem.position.y = 0.112 + 0.008 * sin(t * 2.4 + 0.6) * sway + 0.05 * (given - ask);
      gem.rotation.y = 0.5 + t * 0.7;
      amberStone.emissiveIntensity = 0.95 + 0.3 * sin(t * 3.1) * sway + 0.7 * night;
      blaze.material.opacity = held * (0.36 + 0.12 * sin(t * 3.1) * sway + 0.24 * night);

      // The capital rises a finger's width and turns while she works something out, and hops for joy.
      cap.position.y = 0.299 + 0.016 * think * (1 + 0.12 * sin(t * 2.1) * sway) + 0.034 * max(0, joy - yes) + 0.012 * yes;
      cap.rotation.y = think * 0.55 * sin(spin * 1.2) + 0.3 * (joy - yes);
      const u = lines.material.uniforms;
      u.time.value = t;
      u.night.value = night;
      u.awake.value = wake;
      u.since.value = min(since, 60);
      u.hear.value = hear;
      u.think.value = think;
      u.yes.value = yes;
      u.voice.value = v;
      u.ask.value = ask;
      u.pulse.value = b;
      u.tint.value.copy(hue).lerp(amber, ask).lerp(mint, yes);
      lamp.emissive.copy(u.tint.value);
      lamp.emissiveIntensity = live * (0.97 + 0.65 * night + 0.6 * v + 0.55 * b + 0.5 * think) * smooth(0.02, 0.43, p);
      pool.position.set(0, 0.003, body.position.z);
      pool.scale.setScalar(smooth(0, 0.44, p));
      spill.uniforms.tint.value.copy(lamp.emissive);
      crownLight.material.color.copy(lamp.emissive);
      spill.uniforms.level.value = live * (0.3 + 0.54 * night + 0.18 * b);
      crownLight.material.opacity = wake * (0.24 + 0.29 * night);
      clay.emissiveIntensity = skin.emissiveIntensity = 0.36 * night * wake;
      cloth.emissiveIntensity = 0.3 * night * wake;
      mane.emissiveIntensity = 0.13 * night * wake;
      gold.emissiveIntensity = 0.2 * night * wake;
    },
  };
}
