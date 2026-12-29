import {
  BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group,
  InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

const { sin, cos, exp, abs, max, min, PI, tanh, pow } = Math;
const tau = 2 * PI;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function smooth(x: number) {
  const v = max(0, min(1, x));
  return v * v * (3 - 2 * v);
}

// The armourer's drawings use millimetres, longitude measured from the nasal.
type Surface = (u: number, v: number) => Vector3;
function panel(w: number, h: number, point: Surface, reverse = false) {
  const xyz: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= h; j++) {
    for (let i = 0; i <= w; i++) {
      const p = point(i / w, j / h);
      xyz.push(p.x, p.y, p.z);
      uv.push(i / w, j / h);
      if (!i || !j) continue;
      const d = xyz.length / 3 - 1, b = d - w - 1, a = b - 1, c = d - 1;
      if (reverse) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Rounded, rolled edges following the actual lip of each opening.
function bead(n: number, path: (u: number) => Vector3, radius: number, ref = new Vector3(0, 1, 0)) {
  const points = Array.from({ length: n + 1 }, (_, i) => path(i / n));
  const normals: Vector3[] = [], binormals: Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const tangent = new Vector3().subVectors(points[min(i + 1, n)], points[max(i - 1, 0)]).normalize();
    binormals[i] = new Vector3().crossVectors(tangent, i ? normals[i - 1] : ref).normalize();
    normals[i] = new Vector3().crossVectors(binormals[i], tangent);
  }
  return panel(n, 8, (u, v) => {
    const i = Math.round(u * n);
    return points[i].clone().addScaledVector(normals[i], radius * cos(v * tau))
      .addScaledVector(binormals[i], radius * sin(v * tau));
  }, true);
}

function chasing() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const paint = (t: number) => '#' + t.toString(16).padStart(6, '0');
  ctx.fillStyle = paint(TONE.brass);
  ctx.fillRect(0, 0, 2048, 128);
  ctx.scale(1, 2);
  ctx.lineJoin = 'round';
  for (const [offset, colour, width] of [[2, TONE.gilt, 6], [0, TONE.walnut, 5]]) {
    ctx.strokeStyle = paint(colour);
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let x = 0; x < 2048; x += 64) {
      ctx.moveTo(x, 51 + offset);
      ctx.lineTo(x + 51, 51 + offset);
      ctx.lineTo(x + 51, 24 + offset);
      ctx.lineTo(x + 27, 24 + offset);
      ctx.lineTo(x + 27, 37 + offset);
      ctx.lineTo(x + 39, 37 + offset);
      ctx.moveTo(x + 14, 51 + offset);
      ctx.lineTo(x + 14, 12 + offset);
      ctx.lineTo(x + 64, 12 + offset);
      ctx.lineTo(x + 64, 51 + offset);
    }
    ctx.stroke();
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

const plain = (g: BufferGeometry) => (g.index ? g.toNonIndexed() : g);

function forge(head: Group) {
  const bronze = finish(TONE.bronze, 0.34, 0.67, TONE.bronze, 0);
  // Tarnish gathers on the low side of a moulding. Use object coordinates so
  // the hammered flecks stay fixed when the head moves and across the UV seam.
  const radiance = { value: new Color(TONE.light) };
  bronze.onBeforeCompile = shader => {
    shader.uniforms.radiance = radiance;
    shader.vertexShader = 'varying vec3 localPoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nlocalPoint = position;');
    shader.fragmentShader = /* glsl */ `
      varying vec3 localPoint; uniform vec3 radiance;
      float speck(vec3 p) {
        p = fract(p*.1031);
        p += dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }
      float hammer(vec3 p) {
        vec3 q = floor(p), f = smoothstep(0.,1.,fract(p));
        vec3 x = vec3(1,0,0), y = x.zxy, z = x.yzx;
        return mix(mix(mix(speck(q),speck(q+x),f.x),mix(speck(q+y),speck(q+x+y),f.x),f.y),
          mix(mix(speck(q+z),speck(q+x+z),f.x),mix(speck(q+y+z),speck(q+x+y+z),f.x),f.y),f.z);
      }
    ` + shader.fragmentShader.replace('#include <roughnessmap_fragment>', /* glsl */ `
      #include <roughnessmap_fragment>
      float grain = hammer(localPoint*.29);
      float wear = hammer(localPoint*.058)*.56 + grain*.31 + speck(floor(localPoint*1.6))*.13;
      float groove = exp(-abs(localPoint.y-93.)*.066) + .41*exp(-abs(localPoint.y-25.)*.079);
      float oxide = smoothstep(.57,.9,wear+.48*groove);
      diffuseColor.rgb *= (1.1 + .32*(wear-.5)) * (1.-oxide*.56);
      roughnessFactor += .14*(grain-.5) + .18*oxide;
    `).replace('#include <emissivemap_fragment>', /* glsl */ `
      #include <emissivemap_fragment>
      vec3 p = localPoint;
      float crest = exp(-length(vec2(p.x,230.-p.y))*.019);
      float lamp = exp(-length(vec3(abs(p.x)-79., p.y-17., p.z-172.))*.029);
      totalEmissiveRadiance += radiance * (crest*.42+lamp*.88) * (1.-oxide*.7);
    `);
  };
  const lip = finish(TONE.gilt, 0.25, 0.74, TONE.brass, 0);
  const dark = finish(TONE.graphite, 0.48, 0.46);
  const gold = finish(TONE.brass, 0.31, 0.64, TONE.brass, 0);
  const key = finish(TONE.ceramic, 0.35, 0.54, TONE.brass, 0);
  key.map = chasing();
  const glass = finish(TONE.ink, 0.32, 0.34);
  glass.envMapIntensity = 0.17;
  // The cheek guards are separate plates, each hung on a pin at the temple. The
  // helm speaks by parting them.
  const guards = [-1, 1].map(s => {
    const g = new Group();
    g.position.set(181 * s, -28, 12);
    head.add(g);
    return g;
  });
  const parts = new Map<Group, Map<Material, BufferGeometry[]>>();
  function fitTo(where: Group, m: Material, ...list: BufferGeometry[]) {
    m.side = DoubleSide;
    const kit = parts.get(where) ?? new Map<Material, BufferGeometry[]>();
    parts.set(where, kit);
    if (where !== head) for (const g of list) g.translate(-where.position.x, -where.position.y, -where.position.z);
    kit.set(m, [...(kit.get(m) ?? []), ...list]);
  }
  const fit = (m: Material, ...list: BufferGeometry[]) => fitTo(head, m, ...list);

  // The two halves of the almond meet at the temple. Above them the brow rolls
  // forward into a pronounced carination before it swells into the skull.
  const inner = 0.137, outer = 1.075;
  const arc = (a: number) => max(0, min(1, (abs(a) - inner) / (outer - inner)));
  const almond = (a: number) => pow(max(0, sin(PI * arc(a))), 0.6) * (1.08 - 0.16 * arc(a));
  const brow = (a: number) => 19 - 8 * smooth(abs(a) / 0.97) + 43 * almond(a)
    + 4 * smooth((abs(a) - outer) / 1.1);
  const jaw = (a: number) => brow(a) - 88 * almond(a);
  const polar = (a: number, y: number, r = 1) => new Vector3(183 * sin(a) * r, y, 209 * cos(a) * r - 8);
  const dome = (a: number, t: number) => {
    const f = t * PI / 2;
    const y = 90 + 137 * sin(f);
    const dent = 0.022 * exp(-(((a + 1.03) / 0.105) ** 2 + ((t - 0.31) / 0.085) ** 2))
      + 0.012 * exp(-(((a - 0.78) / 0.05) ** 2 + ((t - 0.23) / 0.06) ** 2))
      + 0.023 * exp(-(((a - 2.4) / 0.15) ** 2 + ((t - 0.51) / 0.07) ** 2));
    const p = polar(a, y, cos(f) * (1.012 + 0.018 * sin(4 * t) - dent));
    p.z -= 17 * sin(f);
    return p;
  };
  const lon = (u: number) => (u - 0.5) * tau;
  fit(bronze, panel(192, 48, (u, v) => dome(lon(u), v)));
  const browPoint = (a: number, v: number) => polar(a, mix(brow(a), 91, v),
    1 + 0.018 * sin(PI * v) + 0.016 * exp(-(((v - 0.14) / 0.12) ** 2)));
  fit(bronze, panel(320, 18, (u, v) => browPoint(lon(u), v)));
  const row = (y: number, r: number) => bead(168, u => polar(lon(u), y, r), 2.1);
  fit(key, panel(192, 3, (u, v) => polar(lon(u), 85 + 20 * v, 1.02 - 0.01 * v)));
  fit(dark, row(83, 1.016), row(107, 1.014));
  fit(lip, row(86, 1.021), row(104, 1.015));
  fit(gold, panel(192, 5, (u, v) => {
    const a = lon(u);
    return polar(a, 106 + 13 * v, 1.012 + 0.022 * sin(PI * v) - v * 0.01);
  }));

  // Long cheek guards tuck in at the chin. A high notch behind each cheek
  // breaks the sweep of the skirt before the turned-out nape.
  const cheek = (u: number, v: number) => {
    const a = mix(inner, tau - inner, u);
    const h = min(a, tau - a);
    const d = 1 - v;
    const neck = smooth((h - 1.49) / 0.44);
    const floor = -232 + 125 * smooth(h / 1.75) + 39 * exp(-(((h - 1.56) / 0.155) ** 2)) - 21 * neck;
    const y = mix(floor, jaw(a > PI ? a - tau : a), v);
    const r = 1 - d * (0.13 - neck * 0.06) - 0.054 * sin(PI * d) + neck * 0.18 * d ** 5;
    const p = polar(a, y, r);
    p.z += 38 * d * smooth(1 - h / 1.35);
    p.x += Math.sign(PI - a) * smooth(1 - h / 0.9) * (13 * sin(d * PI) - 12 * d);
    return p;
  };
  const seam = (1.5 - inner) / (tau - 2 * inner);
  fit(bronze, panel(192, 32, (u, v) => cheek(mix(seam, 1 - seam, u), v)));
  guards.forEach((guard, i) => {
    const at = (u: number) => i ? u * seam : 1 - u * seam;
    fitTo(guard, bronze, panel(72, 32, (u, v) => cheek(at(u), v), !!i === false));
    fitTo(guard, lip, bead(66, u => cheek(at(u * 0.71), 1), 4.1), bead(50, v => cheek(i ? 0 : 1, v), 4.1, new Vector3(1, 0, 0)),
      bead(90, u => cheek(at(u), 0), 4.9), bead(40, v => cheek(at(1), v * 0.96), 2.4, new Vector3(1, 0, 0)));
    fitTo(guard, dark, bead(72, u => cheek(at(u), 0.09), 1.55));
    fitTo(guard, gold, bead(72, u => cheek(at(u), 0.064), 2.1));
    // Three knuckles and a pin.
    for (let k = 0; k < 3; k++) {
      const p = cheek(at(0.985), 0.5 + 0.13 * k), q = cheek(at(0.985), 0.51 + 0.13 * k);
      const tilt = Math.atan2(p.x - q.x, q.y - p.y);
      const pin = new CylinderGeometry(6.4, 6.4, 13, 16).rotateZ(tilt).translate(p.x * 1.018, p.y, p.z);
      fit(k % 2 ? lip : gold, pin);
      fit(dark, new CylinderGeometry(3.4, 3.4, 22, 12).rotateZ(tilt).translate(p.x * 1.018, p.y, p.z));
    }
  });
  for (const side of [0, 1]) {
    const s = side ? 1 : -1;
    const section = (u: number) => side ? mix(seam, 0.5, u) : 1 - mix(seam, 0.5, u);
    const along = (u: number) => s * mix(inner, PI, u);
    fit(lip, bead(144, u => browPoint(along(u), 0), 4.3));
    fit(dark, bead(130, u => browPoint(along(u), 0.22), 1.45),
      bead(128, u => cheek(section(u), 0.09), 1.55));
    fit(gold, bead(130, u => browPoint(along(u), 0.15), 2.65),
      bead(130, u => cheek(section(u), 0.064), 2.1));
  }
  fit(lip, bead(150, u => cheek(mix(seam, 1 - seam, u), 0), 4.9));
  const nose = (u: number, v: number) => {
    const k = 2 * u - 1;
    const width = 24 - 9 * sin(v * PI) + 3 * (1 - v);
    const p = browPoint(inner * k, 0);
    p.x = width * k;
    p.y = mix(-132 + 18 * abs(k) ** 1.7, 14.3, v);
    p.z += (1 - v) * 29 + (1 - abs(k)) * (13 * (1 - v) + 14 * sin(v * PI));
    return p;
  };
  fit(bronze, panel(24, 24, nose));
  fit(lip, bead(24, u => nose(u, 0), 3.3));
  for (const side of [0, 1]) fit(lip, bead(32, v => nose(side, v), 3.4, new Vector3(1, 0, 0)));

  // A seven-leaf anthemion is set into the brow like a smaller version of the plume.
  for (let i = -3; i <= 3; i++) {
    const leaf = (u: number, v: number) => {
      const a = (i * 0.082 * v + (u - 0.5) * 0.055 * sin(PI * v) ** 0.65);
      const y = 18 + v * (58 - 2.6 * i * i);
      const p = browPoint(a, (y - brow(a)) / (91 - brow(a)));
      p.z += 2 + 2 * sin(PI * u);
      return p;
    };
    fit(lip, panel(5, 24, leaf));
    fit(dark, bead(24, v => leaf(0, v), 0.95));
  }

  // The saddle is an arched bronze channel with a rolled brass rail on either side.
  const saddle = (u: number, v: number) => {
    const a = 1.45 * u - 0.58;
    return new Vector3(v, 79 + 171 * cos(a), -22 - 218 * sin(a));
  };
  fit(dark, panel(64, 2, (u, v) => saddle(u, 44 * v - 22)));
  for (const s of [-1, 1]) {
    fit(gold, panel(64, 6, (u, v) => {
      const p = saddle(u, s * (22 + 4 * v));
      p.y -= v * 42;
      return p;
    }));
    fit(lip, bead(64, u => saddle(u, s * 23), 4, new Vector3(1, 0, 0)));
    for (let i = 1; i < 7; i++) {
      const p = saddle(i / 7, s * 24);
      fit(bronze, new SphereGeometry(4.6, 12, 8).translate(p.x, p.y - 11, p.z));
    }
  }
  for (const end of [0, 1]) fit(bronze, panel(8, 4, (u, v) => {
    const p = saddle(end, (2 * u - 1) * (22 + 4 * v));
    p.y -= 42 * v;
    return p;
  }));

  // A chased olive sprig at each temple. Inlay hugs the cheek, including
  // its return under the eye. The little rivets mark the end of the lining.
  for (const s of [-1, 1]) {
    const guard = guards[s > 0 ? 1 : 0];
    const temple = (a: number, v: number, relief: number) => {
      const u = (a - inner) / (tau - 2 * inner);
      const p = cheek(s > 0 ? u : 1 - u, v);
      p.x += s * relief * sin(a);
      p.z += relief * cos(a);
      return p;
    };
    fitTo(guard, gold, bead(38, u => temple(0.5 + 0.71 * u, 0.18 + 0.69 * u, 1.3), 1.7));
    for (let i = 0; i < 7; i++) {
      const k = i % 2 ? 1 : -1;
      const t = 0.075 + 0.10 * i;
      fitTo(guard, gold, panel(5, 15, (u, v) => {
        const width = (u - 0.5) * sin(v * PI);
        return temple(0.5 + 0.71 * t + v * (0.128 + 0.117 * k) + width * 0.054,
          0.18 + 0.69 * t + v * (0.153 - 0.13 * k) - width * 0.047, 1.2 + sin(u * PI));
      }));
    }
    for (let i = 0; i < 5; i++) {
      const p = temple(1.32 + 0.34 * i, 0.858, 0);
      fitTo(i ? head : guard, lip, new SphereGeometry(i ? 3 : 5, 14, 8).translate(p.x,p.y,p.z));
    }
    for (const a of [0.71, 1.47, 2.43]) {
      fit(gold, bead(44, u => dome(s * a, 0.1 + u * 0.84), 1.9));
    }
  }

  for (const [where, kit] of parts) for (const [material, geometries] of kit) where.add(new Mesh(mergeGeometries(geometries.map(plain)), material));

  const visor = panel(96, 16, (u, v) => {
    const a = (u - 0.5) * 2.32;
    const y = mix(jaw(a) - 25 - 103 * exp(-((a / 0.27) ** 2)), 77, v);
    return polar(a, y, 0.944 - 0.13 * smooth((jaw(a) - y) / 40));
  });
  head.add(new Mesh(visor, glass));
  return { bronze, lip, gold, key, radiance, visor, guards };
}

function eyes() {
  return new ShaderMaterial({
    uniforms: {
      tint: { value: new Color(TONE.light) }, power: { value: 1 },
      gaze: { value: new Vector3() }, shape: { value: new Vector3() }, smile: { value: 0 },
    },
    transparent: true, depthWrite: false, premultipliedAlpha: true,
    vertexShader: /* glsl */ `
      varying vec2 xy;
      void main(){
        xy = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 xy;
      uniform vec3 tint, gaze, shape;
      uniform float power, smile;
      void main() {
        vec2 p = xy - gaze.xy;
        float s = sign(p.x);
        p.x = abs(p.x) - 79.;
        p.y -= 14. - p.x * .05 + s * gaze.z;
        p.y -= smile * (9. - .024 * p.x * p.x);
        vec2 size = vec2(shape.x,shape.y * (1. + shape.z * s));
        float r = min(size.x,size.y);
        vec2 q = abs(p) - size + r;
        float d = length(max(q,0.)) + min(max(q.x,q.y),0.) - r;
        float aa = max(.4, fwidth(d)*.62);
        float core = 1. - smoothstep(-aa,aa,d);
        float haze = exp(-max(0.,d)*.093);
        vec3 c = tint * power * (core * .92 + haze * .24);
        gl_FragColor = vec4(c,core * min(power,1.));
        #include <colorspace_fragment>
      }`,
  });
}

// The roots are fixed into the comb. Each lock is a curved ribbon of light with
// a bright leading fibre, a translucent body and a wake travelling up the hair.
function plume() {
  const g = panel(1, 42, (u, v) => new Vector3(2 * u - 1, v, 0));
  const locks: BufferGeometry[] = [];
  const count = 31;
  for (let i = 0; i < count; i++) {
    const lock = g.clone();
    lock.translate(0, 0, i / (count - 1));
    locks.push(lock);
  }
  const material = new ShaderMaterial({
    side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, premultipliedAlpha: true,
    uniforms: {
      tint: { value: new Color(TONE.light) }, hot: { value: new Color(TONE.lightHot) },
      brass: { value: new Color(TONE.bronze) }, time: { value: 0 }, night: { value: 0 },
      hear: { value: 0 }, think: { value: 0 }, say: { value: 0 }, voice: { value: 0 },
      ask: { value: 0 }, yes: { value: 0 }, off: { value: 0 }, beat: { value: 0 },
      upAxis: { value: new Vector3() }, room: { value: 0 },
      trail: { value: new Vector3() }, rise: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float time, hear, think, say, voice, ask, yes, off, beat, rise;
      uniform vec3 trail, upAxis;
      uniform float room;
      varying vec3 hair;
      const float PI = 3.14159265;
      vec3 lockAt(float u, float f) {
        float a = 1.45*f - .58;
        float j = f*30.;
        float comb = sin(12.3*j + .7);
        float ripple = sin(12.*f - time*7.5 + 4.*u);
        float v = u*rise;
        vec3 root = vec3(12.*comb, 79. + 171.*cos(a),-22. - 218.*sin(a));
        float high = hear + ask;
        float free = 1. - high - off - yes - think;
        float k = f*2. - 1.;
        vec3 lay = vec3((59.+39.*say)*sin(j*2.4)*(.8-.4*f) + say*27.*ripple + 16.*sin(2.*v + time*1.3 - 3.*f),
          177.*cos(1.97*f-.58) + 55.*sin(PI*v) - 88.*f*f*v + (37.*say + 61.*voice)*ripple + 18.*say,
          -92.*sin(a) - 56.*say*v - v*(168. + 29.*sin(3.*f+time)) - 45.*f);
        vec3 listen = vec3(67.*sin(j*2.4), 200. + 28.*cos(j*2.6) - 45.*k*k, -102.*k + 44.);
        vec3 wait = vec3((52. + 17.*sin(4.*v))*sin(j*2.4) + 33.*sin(6.*v-time*3.),
          254. - 102.*abs(k) + 15.*comb, -54.*k - 95.*v);
        vec3 coil = vec3(91.*sin(5.*v-time*1.7) + 25.*comb,
          174. + 94.*sin(3.5*v+.4) - 93.*f, -53.*k - 154.*v + 42.*cos(5.*v-time*1.7));
        vec3 fan = vec3(286.*sin(1.38*k), 199.*cos(1.38*k)+16.*comb+26.*k, -80.*k + 38.*comb);
        vec3 fall = vec3(28.*comb, 44.*sin(PI*v) - 186.*v, -213. - 92.*v + f*95.);
        vec3 delta = free*lay + hear*listen + ask*wait + think*coil + yes*fan + off*fall;
        delta += (1.-off) * (vec3(0., 8.*sin(3.*f-time*2.)+17.*beat, 0.) - trail*v);
        vec3 p = root + v * delta * (1. + .044*sin(3.45*j));
        // Ease the tips back into the available headroom when pitched up or travelling.
        float h = dot(p,upAxis);
        p -= upAxis * max(0., h-room);
        vec3 radial = p - upAxis * dot(p,upAxis);
        return p - radial * max(0., 1.-520./max(1.,length(radial)));
      }
      void main(){
        float u = position.y, f = position.z;
        hair = position;
        vec4 p = modelViewMatrix * vec4(lockAt(u,f),1.);
        vec3 tangent = mat3(modelViewMatrix) * (lockAt(u+.01,f)-lockAt(u-.01,f));
        vec2 side = normalize(vec2(-tangent.y,tangent.x) + 1e-6);
        float width = (19. + 6.*sin(f*37.) + 9.*yes) * (1. - .98*pow(u,3.));
        p.xy += side * position.x * width * length(modelMatrix[0].xyz);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint, hot, brass;
      uniform float time, night, off, voice, beat, rise, yes;
      varying vec3 hair;
      void main(){
        float s = hair.x, u = hair.y, f = hair.z;
        float thread = exp(-pow(abs(s+.38)*11.,2.)) + .6*exp(-pow(abs(s-.32)*17.,2.));
        float wave = .5+.5*sin(8.*u-4.*time+22.*f);
        float cover = (1. - smoothstep(.58,1.,abs(s))) * smoothstep(0.,.12,rise);
        float light = (.62+.3*wave+.21*voice+.15*beat+.15*night) * (1.-.58*u) + .34*thread;
        vec3 c = mix(tint,hot,thread*.52+.18*(1.-u)) * light;
        c = mix(c,brass*.18,off);
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor *= cover * (.9+.08*thread);
      }`,
  });
  const mesh = new Mesh(mergeGeometries(locks), material);
  mesh.frustumCulled = false;
  return mesh;
}

// What you see between the guards when they part: the same light, breathing.
function mouth() {
  const mesh = new Mesh(new PlaneGeometry(190, 230), new ShaderMaterial({
    uniforms: { tint: { value: new Color(TONE.light) }, level: { value: 0 } },
    transparent: true, depthWrite: false, premultipliedAlpha: true,
    vertexShader: /* glsl */ `
      varying vec2 xy;
      void main(){ xy = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: /* glsl */ `
      varying vec2 xy; uniform vec3 tint; uniform float level;
      void main(){
        float a = exp(-dot(xy*vec2(.024,.0195),xy*vec2(.024,.0195)));
        float core = smoothstep(.42,.8,a);
        gl_FragColor = vec4(tint*level*(a*.62+core*.7),1.);
        #include <colorspace_fragment>
        gl_FragColor.a = min(1.,level*core);
      }`,
  }));
  mesh.position.set(0, -124, 176);
  return mesh;
}

// Athena's own gift. An olive branch held out to you when it needs you. Say yes
// and it closes round the crown as a wreath.
const LEAVES = 30;
function olive(head: Group) {
  const leaf = panel(6, 16, (u, v) => {
    const k = 2 * u - 1, w = sin(PI * v ** 0.8) ** 0.8;
    return new Vector3(k * w * 0.2, v, 0.09 * sin(PI * v) - 0.07 * k * k * w);
  });
  const berry = new SphereGeometry(0.085, 14, 10), stem = new CylinderGeometry(0.028, 0.034, 1, 8).translate(0, 0.5, 0);
  const metal = finish(TONE.gilt, 0.3, 0.55, TONE.amber, 0.5);
  metal.side = DoubleSide;
  const strips = [leaf, stem, berry].map(g => {
    const m = new InstancedMesh(g, metal, LEAVES);
    m.frustumCulled = false;
    head.add(m);
    return m;
  });
  const p = new Vector3(), q = new Vector3(), next = new Vector3(), dir = new Vector3(), side = new Vector3(), up = new Vector3(), out = new Vector3();
  const turn = new Quaternion(), m = new Matrix4(), size = new Vector3(), basis = new Matrix4();
  // The branch rises beside the cheek, tip towards you.
  const offered = (t: number, v: Vector3) => v.set(236 + 104 * sin(t * 2.5), -262 + 400 * t, 286 + 40 * sin(t * 2.2));
  const crowned = (t: number, s: number, v: Vector3) => {
    const a = s * (PI - t * 2.86);
    return v.set(197 * sin(a), 128 + 20 * cos(a), 214 * cos(a) - 12);
  };
  return {
    metal,
    /** `held` is how much of a branch there is at all, so it never blinks out on its way to the crown. */
    set(ask: number, yes: number, held: number, sway: number) {
      const show = min(1.12, max(held, max(0, ask) + max(0, yes)));
      for (const s of strips) s.visible = show > 0.01;
      if (show <= 0.01) return;
      const wreath = smooth(yes);
      for (let i = 0; i < LEAVES; i++) {
        const s = i % 2 ? 1 : -1, n = (i - (i % 2)) / 2, t = n / (LEAVES / 2 - 1), dt = 0.5 / (LEAVES / 2 - 1) * 2;
        const place = (at: number, v: Vector3) => {
          offered(at, v);
          v.x += sway * 60 * at;
          crowned(at, s, q);
          v.lerp(q, wreath);
          return v;
        };
        place(t, p);
        place(t + dt, next);
        dir.subVectors(next, p);
        const span = dir.length();
        dir.multiplyScalar(1 / max(0.001, span));
        const grow = smooth(show * 1.7 - t * 0.7);
        turn.setFromUnitVectors(up.set(0, 1, 0), dir);
        strips[1].setMatrixAt(i, m.compose(p, turn, size.set(52, span * grow * (t < 1 ? 1 : 0.01), 52)));
        // Leaves fold out alternately and lie flat to whoever is looking.
        out.set(0, 0, 1).lerp(q.set(p.x, 40, p.z).normalize(), wreath).normalize();
        side.crossVectors(dir, out).normalize().multiplyScalar(s * (1 - wreath) + wreath * (n % 2 ? 1 : -1));
        up.copy(dir).multiplyScalar(0.72).addScaledVector(side, 0.8 - 0.62 * t * t * (1 - wreath)).addScaledVector(out, 0.12 + 0.36 * s * (1 - wreath)).normalize();
        side.crossVectors(up, out).normalize();
        out.crossVectors(side, up);
        turn.setFromRotationMatrix(basis.makeBasis(side, up, out));
        const full = n % 2 ? wreath : 1 + 0.2 * (1 - wreath);
        const l = (92 - 26 * abs(t - 0.4)) * full * grow;
        strips[0].setMatrixAt(i, m.compose(p, turn, size.set(l * 1.15, l, l)));
        p.addScaledVector(up, 26).addScaledVector(out, 12);
        strips[2].setMatrixAt(i, m.compose(p, turn, size.setScalar(max(0.001, (n % 4 === 2 && s > 0 ? 190 * (1 - wreath) : 0) + (n % 3 === 1 ? 150 * wreath : 0)) * max(0.01, grow))));
      }
      for (const s of strips) s.instanceMatrix.needsUpdate = true;
    },
  };
}

type Act = 'needs-you' | 'approved' | 'speaking';
/** Sprung weights for the moods that need a wind-up and an overshoot. */
function acting() {
  const list: readonly Act[] = ['needs-you', 'approved', 'speaking'];
  const springs = list.map(() => new Spring(0, 120, 13));
  const value = { 'needs-you': 0, approved: 0, speaking: 0 };
  let last: Mood = 'idle', since = 9;
  return (mood: Mood, weight: Record<Mood, number>, dt: number) => {
    since = mood === last ? since + dt : 0;
    last = mood;
    list.forEach((m, i) => {
      value[m] = springs[i].to(dt <= 0 ? weight[m] : mood !== m ? 0 : since < 0.13 && m !== 'speaking' ? -0.32 : 1, dt);
    });
    return value;
  };
}

export function pallas(): Candidate {
  const root = new Group(), head = new Group();
  root.add(head);
  const { visor, bronze, lip, gold, key, radiance, guards } = forge(head);
  const face = eyes(), crest = plume();
  const pupils = new Mesh(visor, face), voiceLight = mouth();
  head.add(voiceLight);
  const sprig = olive(head);
  pupils.position.z = 1.1;
  const aura = glow(TONE.light, 490);
  aura.position.set(0, 296, -76);
  head.add(pupils, crest, aura);
  const amber = new Color(TONE.amber).lerp(new Color(TONE.bronze), 0.31), champagne = new Color(TONE.light), mint = new Color(TONE.mint);
  const yaw = new Follow(0, 0.085), pitch = new Follow(0, 0.095), roll = new Spring(0, 98, 13);
  const inverse = head.quaternion.clone();
  const nod = new Spring(0, 144, 14);
  const act = acting(), part = new Follow(0, 0.045);
  const drift = new Follow(0, 0.16), sway = new Follow(0, 0.19);

  return {
    root,
    update(frame) {
      const { weight: w, look, travel, presence, reduced, night } = frame;
      const { listening: hear, thinking: think, speaking: say, 'needs-you': ask, approved: yes, unbound: off } = w;
      const t = reduced ? 0 : frame.time, dt = reduced ? 0 : frame.dt;
      const beat = reduced ? 0 : frame.beat, voice = reduced ? say * 0.56 : frame.voice;
      const a = act(frame.mood, w, dt), askA = a['needs-you'], yesA = a.approved, sayA = a.speaking;
      const awake = 1 - off, born = smooth(presence / 0.8), rise = smooth((presence - 0.29) / 0.71);
      const bank = drift.to(tanh(travel.x) * awake, dt), lean = sway.to(tanh(travel.z) * awake, dt);
      const bob = sin(t * 1.66) * awake;
      head.visible = presence > 0;
      head.scale.setScalar(0.001 * max(0.001, born));
      head.position.set(0, 1.282 + 0.012 * bob - 0.13 * off - 0.2 * (1 - born)
        + 0.034 * yesA - 0.014 * think - 0.02 * askA + beat * 0.016 * hear,
        0.05 * askA + 0.035 * hear);
      head.rotation.set(
        pitch.to(look.pitch * 0.72 * awake + 0.095 * lean + 0.013 * bob, dt)
          + nod.to(0.15 * askA + 0.4 * off - 0.15 * think - 0.084 * hear + 0.07 * voice - 0.12 * yesA
            + beat * (0.3 * yes - 0.095 * hear) + 0.43 * (1 - born), dt),
        yaw.to(look.yaw * 0.79 * awake - 0.23 * think - 0.12 * hear + 0.14 * askA + 0.16 * off - 0.8 * (1 - born), dt),
        roll.to(0.02 * bob - 0.21 * hear - 0.15 * askA + 0.185 * think - 0.22 * off - 0.13 * bank
          + 0.041 * say * sin(4.1 * t) + beat * 0.088 * yes, dt), 'YXZ');

      const eye = face.uniforms;
      const tint = eye.tint.value.copy(champagne).lerp(amber, ask).lerp(mint, yes);
      const blink = reduced ? 0 : smooth(1 - abs((t + 1.26) % 4.73 - 3.3) * 8.6);
      eye.gaze.value.set(22 * look.yaw + 15 * think + 5 * ask, -19 * look.pitch + 15 * think - 3 * ask, 3 * think);
      eye.shape.value.set(17.5 + 3.5 * hear - 1 * think + 8 * yes + 2 * ask - 1.5 * say + 4 * voice,
        (23 + 4.5 * hear - 9 * think - 17 * yes - 7 * voice + 3 * ask) * (1 - 0.96 * blink), 0.3 * think);
      eye.power.value = awake * smooth((presence - 0.22) / 0.39) * (1.13 + 0.24 * ask + 0.28 * voice + 0.33 * beat);
      eye.smile.value = yes + 0.42 * voice;
      // The guards part to speak, wider on a stressed syllable, and lift with a smile.
      const open = part.to(sayA * 0.42 + 0.62 * voice + 0.22 * yesA + 0.1 * askA - 0.03 * think, dt);
      for (let i = 0; i < 2; i++) {
        const s = i * 2 - 1;
        guards[i].rotation.set(-0.1 * open, s * 0.2 * open, s * 0.16 * open);
      }
      voiceLight.material.uniforms.tint.value.copy(tint);
      voiceLight.material.uniforms.level.value = awake * (0.8 * say + 0.8 * voice + 0.35 * yes + 0.12 * ask) * rise;
      sprig.set(askA * rise, yesA * rise, (ask + yes) * rise * (frame.mood === 'approved' ? 1 : ask), reduced ? 0 : 0.12 * sin(t * 2.1) + bank);
      sprig.metal.emissive.copy(tint);
      sprig.metal.color.set(TONE.gilt).lerp(mint, yes * 0.7);
      sprig.metal.emissiveIntensity = 0.42 + 0.5 * night + 0.35 * beat;
      const u = crest.material.uniforms;
      u.tint.value.copy(tint);
      u.upAxis.value.set(0, 1, 0);
      u.upAxis.value.applyQuaternion(inverse.copy(head.quaternion).invert());
      u.room.value = (1.816 - head.position.y) * 1000;
      u.time.value = t; u.night.value = night;
      u.hear.value = hear; u.think.value = think; u.say.value = say; u.voice.value = voice;
      u.ask.value = ask; u.yes.value = yes; u.off.value = off; u.beat.value = beat;
      u.rise.value = rise;
      u.trail.value.set(120 * bank, 32 * tanh(travel.y), 46 * lean);
      aura.material.color.copy(tint);
      aura.material.opacity = awake * rise * (0.19 + 0.29 * night + 0.14 * beat + 0.15 * voice);
      radiance.value.copy(tint).multiplyScalar(awake * rise * (0.23 + night * 0.86 + 0.22 * voice));
      bronze.emissiveIntensity = night * (0.08 + 0.065 * awake);
      key.emissiveIntensity = gold.emissiveIntensity = night * awake * 0.15;
      lip.emissiveIntensity = night * awake * 0.74;
    },
  };
}
