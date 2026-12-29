import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, Group, LatheGeometry, Mesh, ShaderMaterial, Shape, SphereGeometry,
  TorusGeometry, TubeGeometry, Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Frame } from './kit';

const { abs, cos, exp, max, min, PI, sin, tanh } = Math;
const tau = 2 * PI;
const sides = [-1, 1];
const down = new Vector3(0, -1, 0);
const clamp = (u: number) => max(0, min(u, 1));
const smooth = (u: number) => clamp(u) ** 2 * (3 - 2 * clamp(u));
const group = (parent: Group) => {
  const node = new Group();
  parent.add(node);
  return node;
};

type Point = [number, number, number];
const lathe = (profile: [number, number][], n = 40) =>
  new LatheGeometry(profile.map(p => new Vector2(...p)), n);
const wire = (r: number, tube: number, n = 48) => new TorusGeometry(r, tube, 8, n);
const loop = (r: number, tube: number, y: number, n = 48) =>
  wire(r, tube, n).rotateX(PI / 2).translate(0, y, 0);
const cord = (points: Point[], radius: number, n = 16) =>
  new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p))), n, radius, 8);
const button = (x: number, y: number, z: number, n = 20) =>
  new SphereGeometry(1, n, n / 2).scale(x, y, z);

/** Sweep the same perimeter from heel to toe, or back to front. At each station
 * the width, height and centre can change, and the edges can sweep backwards. */
type Station = [z: number, width: number, height: number, dy?: number, sweep?: number];
function loft(outline: Vector2[], stations: Station[]) {
  const pos: number[] = [], index: number[] = [];
  const n = outline.length;
  for (const [z, w, h, cy = 0, bend = 0] of stations) {
    const start = pos.length / 3;
    for (let j = 0; j < n; j++) {
      const p = outline[j];
      pos.push(w * p.x, cy + h * p.y, z - bend * p.x ** 2);
      if (start) {
        const a = start + j, b = start + (j + 1) % n;
        index.push(a - n, a, b, a - n, b, b - n);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function oval(power: number, n = 40) {
  const shape = (x: number) => Math.sign(x) * abs(x) ** power;
  return Array.from({ length: n }, (_, i) => new Vector2(shape(sin(tau * i / n)), shape(cos(tau * i / n))));
}

function portal() {
  const path = new Shape();
  path.moveTo(0, 1);
  path.bezierCurveTo(0.57, 1, 1, 0.56, 1, -0.116);
  path.bezierCurveTo(1, -0.798, 0.85, -0.923, 0, -0.923);
  const half = path.getSpacedPoints(48);
  return half.concat(half.slice(1, -1).reverse().map(p => new Vector2(-p.x, p.y)));
}

function badge(r: number, x: number, y: number, z: number, back = false) {
  const contour = Array.from({ length: 48 }, (_, i) => {
    const a = i * tau / 48;
    return new Vector2(sin(a) ** 3, cos(a) ** 3);
  });
  const star = loft(contour, [[0, r, r], [0.003, r, r], [0.009, 0, 0]]);
  return star.rotateY(back ? PI : 0).translate(x, y, z);
}

function bellows(r: number, length: number, folds: number) {
  const profile: [number, number][] = [[0, -length], [r * 0.8, -length]];
  for (let i = 0; i < folds; i++) {
    for (let j = 0; j < 5; j++) {
      const u = (i + j / 5) / folds;
      profile.push([r * (0.914 - 0.076 * cos(tau * j / 5) + 0.035 * sin(PI * u)), length * (u - 1)]);
    }
  }
  profile.push([r * 0.84, 0], [0, 0]);
  return lathe(profile, 24);
}

// The eyes are behind the visor's specular highlights. A grazing view sees gold foil.
// Keep Three's environment lighting so the reflection follows the room and camera.
function faceplate() {
  const glass = finish(TONE.ink, 0.184, 0.61);
  glass.envMapIntensity = 0.82;
  const face = {
    gaze: { value: new Vector2() }, radius: { value: new Vector2() },
    joy: { value: 0 }, energy: { value: 1 }, tint: { value: new Color(TONE.light) },
    foil: { value: new Color(TONE.gilt) }, hot: { value: new Color(TONE.lightHot) },
  };
  glass.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, face);
    shader.vertexShader = 'varying vec3 pane;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n pane = position;');
    shader.fragmentShader = /* glsl */ `
      varying vec3 pane;
      uniform vec2 gaze, radius;
      uniform float joy, energy;
      uniform vec3 tint, foil, hot;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      vec3 view = normalize(vViewPosition);
      float incidence = max(0.,dot(normal,view));
      vec2 p = pane.xy - gaze - vec2(0.,-.014);
      p.x = abs(p.x)-.061;
      p.y -= joy * (.009 - .023 * pow(min(1.,abs(p.x)/.029),2.));
      float r = min(radius.x,radius.y);
      vec2 d = abs(p)-radius+r;
      float sdf = length(max(d,0.))+min(max(d.x,d.y),0.)-r;
      float aa = max(.0004,.65*fwidth(sdf));
      float iris = 1.-smoothstep(-aa,aa,sdf);
      float haze = exp(-max(sdf,0.) * 78.);
      float edge = pow(1.-incidence,2.);
      outgoingLight *= mix(foil,vec3(1.),.37);
      outgoingLight += foil*(.003 + .22*edge + .047*smoothstep(.06,.155,pane.y));
      outgoingLight += smoothstep(.18,.72,incidence)*energy*
        (mix(tint,hot,.31+4.*p.y)*iris + tint*.25*haze);
      #include <opaque_fragment>
    `);
  };
  return { glass, face };
}

/** Umbilical in root space. The reel sets the slack, Verlet integration carries momentum
 * between strokes and length constraints transmit a tug back up the line. */
function umbilical(root: Group) {
  const n = 40, radial = 8;
  const chain = Array.from({ length: n + 1 }, () => new Vector3());
  const last = chain.map(() => new Vector3());
  const spine = chain.map(() => new Vector3());
  const delta = new Vector3(), goal = new Vector3(), tangent = new Vector3();
  const normal = new Vector3(), binormal = new Vector3();
  const tube = new BufferGeometry(), haze = new BufferGeometry();
  const vertices = (width: number) =>
    new BufferAttribute(new Float32Array((n + 1) * width * 3), 3).setUsage(DynamicDrawUsage);
  const skin = vertices(radial), rail = vertices(2), heading = vertices(2);
  tube.setAttribute('position', skin);
  haze.setAttribute('position', rail);
  haze.setAttribute('heading', heading);
  const uniforms = {
    light: { value: new Color(TONE.light) }, hot: { value: new Color(TONE.lightHot) },
    mint: { value: new Color(TONE.mint) }, level: { value: 1 }, head: { value: -1 },
    wave: { value: 0 }, wait: { value: 0 }, width: { value: 1 },
  };
  for (const g of [tube, haze]) {
    const outer = g === haze, width = outer ? 2 : radial;
    const indices: number[] = [], coords: number[] = [];
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j < width; j++) {
        coords.push(i / n, outer ? j * 2 - 1 : 0);
        if (!i || (outer && j)) continue;
        const a = i * width + j, b = i * width + (j + 1) % width;
        indices.push(a - width, b - width, a, b - width, b, a);
      }
    }
    g.setAttribute('uv', new Float32BufferAttribute(coords, 2));
    g.setIndex(indices);
    const mat = new ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, premultipliedAlpha: true,
      vertexShader: /* glsl */ `
        attribute vec3 heading;
        varying vec2 vUv;
        uniform float width;
        void main() {
          vec4 p = modelViewMatrix*vec4(position,1.);
          vUv = uv;
          ${outer ? `
          vec2 dir = (modelViewMatrix*vec4(heading,0.)).xy;
          p.xy += normalize(vec2(-dir.y,dir.x)+vec2(.00001,0.))*uv.y*.042*width*length(modelMatrix[0].xyz);` : ''}
          gl_Position = projectionMatrix*p;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 light, hot, mint;
        uniform float level, head, wave, wait;
        varying vec2 vUv;
        void main() {
          float flash = exp(-abs(vUv.x-head)*14.);
          float ping = wait*pow(.5+.5*cos(6.283*vUv.x-wave),7.);
          vec3 col = mix(light,hot,.24+.46*ping);
          col = mix(col,mint,min(1.,flash*3.));
          float power = level*(1.+flash+ping*.7);
          gl_FragColor = vec4(col,1.);
          #include <colorspace_fragment>
          ${outer ? 'gl_FragColor *= vec4(vec3(.32*power*exp(-vUv.y*vUv.y*5.)),0.);'
            : 'gl_FragColor *= vec4(vec3(power),min(1.,level));'}
        }`,
    });
    if (outer) { mat.side = DoubleSide; mat.forceSinglePass = true; }
    const mesh = new Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = outer ? 1 : 2;
    root.add(mesh);
  }
  let ready = false;
  return (start: Vector3, end: Vector3, grip: Vector3, f: Frame, age: number, t: number, dt: number) => {
    const w = f.weight, wait = w['needs-you'], off = w.unbound;
    const presence = f.presence, slack = (1 - wait * 0.95) * presence;
    const distance = start.distanceTo(end);
    const coil = w.idle * (0.925 + 0.075 * cos(0.82 * t)) + 0.55 * off;
    const length = (distance + slack * (0.23 + 0.33 * coil + 0.11 * off - 0.098 * w.listening)) / n;
    const h = min(dt, 1 / 30);
    const drag = exp(-3.5 * h);
    chain[0].copy(start);
    chain[n].copy(end);
    for (let i = 1; i < n; i++) {
      const u = i / n, belly = sin(PI * u) * slack;
      goal.lerpVectors(start, end, u);
      goal.x -= belly * (0.065 + 0.315 * sin(u * tau + 0.34 * sin(1.22 * t)) + 0.1 * tanh(f.travel.x));
      goal.y += belly * (0.13 * sin(u * tau + t * 0.76) - 0.12 * off);
      // A passing coil traces a prolate cycloid. The near and far arcs pass in depth.
      const theta = (u - 0.398 - 0.025 * sin(0.97 * t)) * tau / 0.76;
      const turn = coil * smooth(min(u, 1 - u) * 5) * presence;
      goal.x += turn * (-0.302 - 0.168 * cos(theta) - goal.x);
      goal.y += turn * (start.y + (end.y - start.y) * u + 0.255 * sin(theta) - goal.y);
      goal.z += belly * (0.115 * cos(u * tau - 0.65 * t) - 0.08 * tanh(f.travel.z));
      const p = chain[i];
      if (ready && dt) {
        delta.subVectors(p, last[i]).multiplyScalar(drag);
        last[i].copy(p);
        p.add(delta).lerp(goal, min(1, h * h * (36 + 260 * coil) + wait * 0.29));
      } else {
        p.copy(goal);
        last[i].copy(goal);
      }
    }
    ready = true;
    for (let pass = 0; pass < 10; pass++) {
      chain[3].lerp(grip, w.listening * 0.9 + 0.69 * wait);
      for (let k = 0; k < n; k++) {
        const i = pass % 2 ? n - 1 - k : k;
        const a = chain[i], b = chain[i + 1];
        delta.subVectors(b, a);
        delta.multiplyScalar(1 - length / max(0.00001, delta.length()));
        if (i) a.addScaledVector(delta, i === n - 1 ? 1 : 0.5);
        if (i < n - 1) b.addScaledVector(delta, i === 0 ? -1 : -0.5);
      }
    }
    // A light flexural stiffness prevents single links from folding over at a slack turn.
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 1; k < n; k++) {
        const i = pass % 2 ? k : n - k;
        delta.lerpVectors(chain[i - 1], chain[i + 1], 0.5);
        chain[i].lerp(delta, 0.28);
      }
    }
    // Keep a swinging bight clear of the paving and inside the Steward's footprint.
    for (let i = 1; i < n; i++) {
      const p = chain[i];
      const limit = 0.54 / max(0.54, Math.hypot(p.x, p.z));
      p.x *= limit;
      p.z *= limit;
      p.y = min(1.77, max(0.055, p.y));
    }
    // Round the rendered curve without dissipating energy in the solver.
    spine[0].copy(start);
    spine[n].copy(end);
    for (let i = 1; i < n; i++) {
      spine[i].copy(chain[i]).multiplyScalar(0.375)
        .addScaledVector(chain[i - 1], 0.25).addScaledVector(chain[i + 1], 0.25)
        .addScaledVector(chain[max(0, i - 2)], 0.0625).addScaledVector(chain[min(n, i + 2)], 0.0625);
    }
    // Parallel transport the tube frame through inflections.
    normal.set(1, 0, 0);
    const radius = 0.0052 * presence * (1 + 0.37 * wait);
    for (let i = 0; i <= n; i++) {
      const p = spine[i];
      tangent.subVectors(spine[min(n, i + 1)], spine[max(0, i - 1)]).normalize();
      binormal.crossVectors(tangent, normal).normalize();
      normal.crossVectors(binormal, tangent).normalize();
      for (let j = 0; j < radial; j++) {
        const a = tau * j / radial;
        delta.copy(p).addScaledVector(normal, radius * cos(a)).addScaledVector(binormal, radius * sin(a));
        skin.setXYZ(i * radial + j, delta.x, delta.y, delta.z);
      }
      for (let j = i * 2; j <= i * 2 + 1; j++) {
        rail.setXYZ(j, p.x, p.y, p.z);
        heading.setXYZ(j, tangent.x, tangent.y, tangent.z);
      }
    }
    skin.needsUpdate = rail.needsUpdate = heading.needsUpdate = true;
    uniforms.level.value = presence * (0.9 - 0.68 * off + f.night * 0.1);
    uniforms.wait.value = wait;
    uniforms.width.value = presence * (1 + 0.5 * wait);
    uniforms.wave.value = t * 5.8;
    uniforms.head.value = f.mood === 'approved' ? (age - 0.45) * 1.14 : -1;
    uniforms.light.value.set(wait > 0.5 ? TONE.amber : TONE.light);
  };
}

export function tether(): Candidate {
  const root = new Group(), suit = group(root), helmet = group(suit), mooring = group(root);
  const bone = finish(TONE.ceramic, 0.31, 0.06, TONE.ceramic, 0);
  const sand = finish(TONE.travertine, 0.45, 0.09, TONE.travertine, 0);
  const seam = finish(TONE.graphite, 0.61, 0.11);
  const brass = finish(TONE.gilt, 0.24, 0.79, TONE.brass, 0);
  const copper = finish(TONE.bronze, 0.32, 0.62);
  const lamp = finish(TONE.light, 0.29, 0.17, TONE.light);
  const gold = new Color(TONE.light), mint = new Color(TONE.mint), amber = new Color(TONE.amber);
  const { face, glass } = faceplate();
  const batches = new Map<Group, Map<Material, BufferGeometry[]>>();
  const fit = (node: Group, material: Material, ...parts: BufferGeometry[]) => {
    let kit = batches.get(node);
    if (!kit) batches.set(node, kit = new Map());
    const pieces = kit.get(material) ?? [];
    pieces.push(...parts);
    kit.set(material, pieces);
  };
  // The pressure helmet has a domed crown but a flattened chin, like a portico.
  // Four concentric reveals run unbroken from temple to temple.
  const arch = portal();
  const rim = (sections: [number, number, number?][]) =>
    loft(arch, sections.map(([z, r, sweep]) => [z, r, r * 0.916, 0, sweep]));
  fit(helmet, bone, rim([
    [-0.205, 0], [-0.2, 0.058], [-0.179, 0.115], [-0.15, 0.16],
    [-0.109, 0.197], [-0.066, 0.219], [-0.02, 0.23], [0.004, 0.231], [0.011, 0.227],
  ]), rim([
    [0.024, 0.226], [0.032, 0.232], [0.065, 0.232, 0.013], [0.101, 0.227, 0.028],
    [0.137, 0.217, 0.046], [0.157, 0.206, 0.054], [0.16, 0.198, 0.055], [0.151, 0.19, 0.053],
  ]));
  fit(helmet, seam, rim([[0.002, 0.226], [0.012, 0.23], [0.028, 0.23], [0.034, 0.222]]),
    rim([[0.154, 0.201, 0.055], [0.165, 0.198, 0.054], [0.166, 0.172, 0.049]]));
  fit(helmet, brass, rim([[0.012, 0.229], [0.014, 0.232], [0.022, 0.232], [0.024, 0.229]]),
    rim([[0.154, 0.203, 0.054], [0.163, 0.204, 0.054], [0.174, 0.199, 0.053],
      [0.177, 0.19, 0.052], [0.173, 0.187, 0.051], [0.164, 0.183, 0.049]]),
    rim([[0.164, 0.182, 0.05], [0.172, 0.181, 0.05], [0.173, 0.176, 0.049], [0.162, 0.172, 0.048]]));
  fit(helmet, glass, rim([
    [0.16, 0.179, 0.049], [0.176, 0.177, 0.049], [0.19, 0.171, 0.046],
    [0.202, 0.158, 0.04], [0.213, 0.139, 0.031], [0.222, 0.115, 0.022],
    [0.229, 0.089, 0.013], [0.234, 0.06, 0.006], [0.237, 0.03, 0.0015], [0.238, 0],
  ]));
  // Graduated bars wrap the crown like the fluting on the entrance.
  for (const i of [-1, 0, 1]) {
    const x = i * 0.016, d = abs(i) * 0.001;
    fit(helmet, brass, cord([[x, 0.21 - d, 0.039], [x, 0.211 - d, 0.075],
      [x, 0.203 - d, 0.121], [x, 0.19 - d, 0.155], [x, 0.182 - d, 0.168]], i ? 0.0026 : 0.005));
  }
  for (const s of sides) {
    const ear = (g: BufferGeometry) => g.rotateY(s * PI / 2).translate(s * 0.217, -0.033, 0.016);
    fit(helmet, copper, ear(lathe([[0, -0.02], [0.071, -0.02], [0.077, 0], [0.075, 0.02],
      [0.069, 0.027], [0, 0.027]]).rotateX(PI / 2)));
    fit(helmet, brass, ear(wire(0.066, 0.006).translate(0, 0, 0.026)),
      ear(wire(0.031, 0.004, 32).translate(0, 0, 0.046)));
    fit(helmet, bone, ear(button(0.061, 0.061, 0.023, 32).translate(0, 0, 0.025)));
    fit(helmet, lamp, ear(button(0.021, 0.021, 0.006).translate(0, 0, 0.047)));
  }
  // A gold meridian runs over the occiput, down to a recessed pressure lock.
  fit(helmet, brass, cord([[0, 0.21, -0.015], [0, 0.196, -0.076], [0, 0.155, -0.141],
    [0, 0.1, -0.182], [0, 0.053, -0.202]], 0.005));
  fit(helmet, copper, button(0.076, 0.076, 0.014, 32).translate(0, 0, -0.194));
  fit(helmet, brass, wire(0.065, 0.005).translate(0, 0, -0.203));
  fit(helmet, bone, button(0.059, 0.059, 0.012, 32).translate(0, 0, -0.202));
  for (let i = -2; i <= 2; i++) {
    fit(helmet, copper, button(0.004, 0.031 - 0.003 * i * i, 0.005, 12).translate(i * 0.014, 0, -0.212));
  }
  // Collar, short flared tunic, double belt and a padded hip yoke.
  fit(suit, sand, lathe([[0, -0.169], [0.085, -0.162], [0.123, -0.14], [0.13, -0.11],
    [0.112, 0], [0.148, 0.08], [0.14, 0.124], [0, 0.124]]).scale(1, 1, 0.84));
  fit(suit, bone, lathe([[0.09, -0.1], [0.125, -0.09], [0.131, -0.076],
    [0.135, -0.019], [0.153, 0.022], [0.157, 0.048], [0.15, 0.07], [0.124, 0.09],
    [0, 0.09]], 56).scale(1, 1, 0.86));
  fit(suit, brass, lathe([[0.125, 0.061], [0.171, 0.07], [0.186, 0.079], [0.187, 0.089],
    [0.18, 0.095], [0.156, 0.097], [0.141, 0.107], [0, 0.109]], 64),
    loop(0.167, 0.006, 0.064), loop(0.132, 0.009, -0.087).scale(1, 1, 0.86),
    loop(0.13, 0.005, -0.111).scale(1, 1, 0.86));
  fit(suit, lamp, loop(0.172, 0.004, 0.07), loop(0.131, 0.003, -0.1).scale(1, 1, 0.86));
  fit(suit, copper, button(0.047, 0.047, 0.021).translate(0, -0.016, 0.117));
  fit(suit, brass, wire(0.044, 0.004, 36).translate(0, -0.016, 0.125),
    badge(0.035, 0, -0.016, 0.137));
  for (const s of sides) {
    for (let j = 0; j < 2; j++) {
      const dy = j * 0.013;
      fit(suit, brass, cord([[0.032 * s, -0.005 - dy, 0.118], [0.067 * s, 0.005 - dy, 0.112],
        [0.099 * s, 0.029 - dy, 0.101], [0.11 * s, 0.058 - dy, 0.088]], 0.0029));
    }
  }
  // Pack with a four-pointed star, rounded rails, three radiator fins and an offset fairlead.
  const pack = oval(0.44, 48);
  fit(suit, sand, loft(pack, [[-0.225, 0, 0], [-0.222, 0.085, 0.089], [-0.212, 0.111, 0.101],
    [-0.196, 0.121, 0.113], [-0.131, 0.121, 0.113], [-0.102, 0.111, 0.102], [-0.081, 0, 0]]).translate(0, -0.027, 0));
  fit(suit, copper, loft(pack, [[-0.174, 0.119, 0.111], [-0.17, 0.123, 0.115],
    [-0.151, 0.123, 0.115], [-0.147, 0.119, 0.111]]).translate(0, -0.027, 0),
    button(0.06, 0.06, 0.011, 32).translate(0, -0.012, -0.222));
  fit(suit, brass, wire(0.055, 0.005).translate(0, -0.012, -0.23));
  fit(suit, lamp, badge(0.044, 0, -0.012, -0.233, true));
  for (const s of sides) {
    fit(suit, brass, cord([[s * 0.091, 0.073, -0.192], [s * 0.093, 0.046, -0.216],
      [s * 0.093, -0.103, -0.216], [s * 0.091, -0.13, -0.192]], 0.005));
  }
  for (let j = -1; j <= 1; j++) {
    fit(suit, copper, button(0.054, 0.0036, 0.006, 16).translate(0, -0.096 + j * 0.012, -0.221));
  }
  const socket = new Vector3(-0.132, -0.103, -0.187);
  fit(suit, brass, wire(0.027, 0.007, 28).translate(socket.x, socket.y, socket.z));
  const bootOutline = oval(0.64), paw = oval(0.79);
  const limbs = sides.map(s => {
    const thigh = group(suit), shin = group(thigh), sleeve = group(suit), forearm = group(suit);
    const mitt = group(suit), thumb = group(mitt);
    thigh.position.set(s * 0.072, -0.134, 0);
    shin.position.y = -0.137;
    fit(thigh, sand, lathe([[0, -0.152], [0.04, -0.148], [0.058, -0.133], [0.063, -0.116],
      [0.069, -0.051], [0.065, -0.008], [0.046, 0.017], [0, 0.022]], 32));
    fit(thigh, brass, loop(0.064, 0.004, -0.088, 32), loop(0.063, 0.002, -0.1, 32));
    fit(shin, sand, button(0.054, 0.044, 0.026, 24).translate(0, -0.01, 0.049));
    fit(shin, brass, cord([[-0.039, -0.022, 0.063], [0, -0.026, 0.071], [0.039, -0.022, 0.063]], 0.0026));
    fit(shin, seam, bellows(0.059, 0.089, 6).translate(0, 0.022, 0));
    // Sculpt the instep and toecap in the same stack, with a rolled welt and inset sole.
    const boot = (rows: Station[]) => loft(bootOutline, rows).rotateX(-PI / 2);
    fit(shin, bone, boot([
      [-0.187, 0.068, 0.095, -0.028], [-0.179, 0.077, 0.104, -0.028],
      [-0.156, 0.078, 0.104, -0.028], [-0.134, 0.076, 0.098, -0.022],
      [-0.114, 0.072, 0.078, -0.009], [-0.096, 0.071, 0.069],
      [-0.069, 0.072, 0.069], [-0.061, 0.069, 0.066], [-0.059, 0, 0],
    ]));
    fit(shin, seam, boot([[-0.209, 0, 0, -0.028], [-0.208, 0.069, 0.096, -0.028],
      [-0.201, 0.078, 0.105, -0.028], [-0.182, 0.078, 0.105, -0.028], [-0.177, 0.071, 0.099, -0.028]]));
    fit(shin, brass, loop(0.068, 0.006, -0.06, 32), loop(0.067, 0.0025, -0.073, 32),
      boot([[-0.19, 0.078, 0.105, -0.028], [-0.187, 0.08, 0.107, -0.028], [-0.18, 0.078, 0.105, -0.028]]));
    for (let j = -2; j <= 2; j++) {
      fit(shin, seam, button(0.057 - 0.003 * j * j, 0.004, 0.009, 12).translate(0, -0.209, 0.028 + 0.03 * j));
    }
    sleeve.position.set(s * 0.137, 0.024, 0);
    fit(sleeve, seam, bellows(0.053, 0.173, 8).translate(0, 0.014, 0));
    fit(sleeve, sand, lathe([[0.047, -0.08], [0.063, -0.071], [0.07, -0.047],
      [0.068, -0.014], [0.056, 0.014], [0.037, 0.032], [0, 0.039]], 32));
    fit(sleeve, brass, loop(0.062, 0.004, -0.07, 32));
    fit(forearm, seam, bellows(0.054, 0.099, 5).translate(0, 0.036, 0));
    fit(forearm, bone, lathe([[0, -0.146], [0.049, -0.143], [0.058, -0.121],
      [0.063, -0.071], [0.061, -0.049], [0.055, -0.041], [0, -0.037]], 32));
    fit(forearm, brass, loop(0.055, 0.008, -0.132, 32), loop(0.057, 0.003, -0.116, 32));
    fit(mitt, seam, lathe([[0, -0.024], [0.046, -0.018], [0.049, 0], [0.04, 0.018], [0, 0.023]], 24));
    fit(mitt, bone, loft(paw, [[-0.143, 0, 0], [-0.137, 0.029, 0.024, -0.007], [-0.124, 0.047, 0.041, -0.008],
      [-0.103, 0.06, 0.051, -0.006], [-0.069, 0.064, 0.054], [-0.037, 0.06, 0.051],
      [-0.016, 0.048, 0.044], [-0.009, 0, 0]]).rotateX(-PI / 2));
    fit(mitt, sand, button(0.049, 0.051, 0.014).translate(0, -0.077, 0.048));
    for (let j = 0; j < 2; j++) {
      const x = (j - 0.5) * 0.036;
      fit(mitt, sand, cord([[x, -0.136, -0.014], [x, -0.14, 0.004], [x, -0.133, 0.033], [x, -0.108, 0.049]], 0.0022, 8));
    }
    thumb.position.set(-s * 0.043, -0.04, 0.012);
    fit(thumb, bone, lathe([[0, -0.089], [0.017, -0.083], [0.025, -0.071], [0.028, -0.039],
      [0.027, -0.014], [0.021, 0.001], [0, 0.011]], 24));
    return { s, thigh, shin, sleeve, forearm, mitt, thumb };
  });
  // A twin of the chest insignia floats above the open glove when a decision is due.
  const seal = group(suit);
  fit(seal, brass, wire(0.067, 0.006));
  fit(seal, copper, button(0.064, 0.064, 0.014, 32));
  fit(seal, lamp, badge(0.052, 0, 0, 0.014), badge(0.052, 0, 0, -0.014, true));
  const glint = glow(TONE.amber, 0.24);
  glint.position.z = 0.026;
  seal.add(glint);
  fit(mooring, brass, loop(0.089, 0.009, 0), loop(0.063, 0.003, 0));
  fit(mooring, lamp, loop(0.076, 0.003, 0), button(0.023, 0.014, 0.023));
  const pool = glow(TONE.light, 0.35);
  mooring.add(pool);
  for (const [node, kit] of batches) {
    for (const [material, parts] of kit) {
      for (const p of parts) p.deleteAttribute('uv');
      node.add(new Mesh(mergeGeometries(parts), material));
    }
  }
  const line = umbilical(root);
  const grip = new Vector3(), plug = new Vector3(), axis = new Vector3();
  const yaw = new Follow(0, 0.092), pitch = new Follow(0, 0.085);
  const voice = new Spring(0, 185, 19), lift = new Spring(0, 81, 11);
  const roll = new Follow(0, 0.21);
  let approval = -1, request = 0;

  return {
    root,
    update(f) {
      const { weight: w, reduced, night, presence, travel } = f;
      const { idle, listening: hear, thinking: think, speaking: speak, approved: yes, unbound: off } = w;
      const ask = w['needs-you'], live = 1 - off;
      const dt = reduced ? 0 : f.dt, t = reduced ? 0 : f.time, beat = reduced ? 0 : f.beat;
      const x = yaw.to(f.look.yaw * live, dt), y = pitch.to(f.look.pitch * live, dt);
      const bank = reduced ? 0 : tanh(travel.x), lean = reduced ? 0 : tanh(travel.z);
      const v = voice.to(reduced ? 0.55 * speak : f.voice, dt);
      const drift = sin(t * 1.13), tide = sin(0.77 * t + 1.1), paddle = sin(3.1 * t);
      request = f.mood !== 'needs-you' ? 0 : dt ? min(2, request + dt) : 2;
      const gather = ask * exp(-(((request - 0.15) / 0.09) ** 2));
      const offer = ask * exp(-(((request - 0.49) / 0.12) ** 2));
      const up = lift.to(-0.078 * gather + beat * (0.067 * yes - 0.033 * hear + 0.038 * ask + 0.019 * speak) + 0.039 * v, dt);
      // One backwards revolution. Finish a launched flip even if approval is interrupted.
      if (f.mood !== 'approved' && approval > 1.16) approval = -1;
      if (f.mood === 'approved' && approval < 0) approval = 0;
      if (approval >= 0) approval = min(10, approval + dt);
      if (!dt) approval = f.mood === 'approved' ? 10 : -1;
      const windup = yes * exp(-(((approval - 0.13) / 0.075) ** 2));
      const flip = approval < 0 ? 0 : smooth((approval - 0.135) / 0.98);
      const tuck = sin(PI * flip);
      const invert = roll.to(think, dt);
      const emerge = 1 - (1 - smooth((presence - 0.07) / 0.93)) ** 2;
      const awake = emerge * live;
      root.visible = presence > 0.001;
      suit.scale.setScalar(max(0.001, smooth(presence * 1.26)));
      suit.position.set(
        0.05 * tide * idle + 0.037 * hear - 0.022 * think,
        0.13 + emerge * (1.035 + 0.047 * drift * live + up + 0.036 * ask - 0.054 * windup - 0.224 * off + (reduced ? 0 : 0.021 * tanh(travel.y))),
        0.035 * idle * sin(0.64 * t) + 0.078 * hear + 0.012 * ask - 0.059 * think - 0.027 * tuck);
      suit.rotation.set(
        -tau * flip + 0.24 * windup + (0.246 - 0.16 * ask) * lean + 0.39 * ask + 0.09 * hear - 0.15 * idle + 0.28 * off + 0.045 * tide,
        0.53 * x + 0.12 * tide * idle - 0.18 * hear + think * 0.44 * sin(t * 0.53) - 1.6 * (1 - emerge),
        0.102 * idle + 0.114 * sin(t * 0.73 - 0.78) * idle - 0.24 * bank + 0.15 * yes - 0.98 * off
          + invert * (PI + 0.3 * sin(t * 0.72)) - 0.085 * ask + 0.062 * speak * paddle, 'YXZ');
      // Invert the local look axes with the suit during a tumble.
      const localX = x * cos(suit.rotation.z) - y * sin(suit.rotation.z);
      const localY = y * cos(suit.rotation.z) + x * sin(suit.rotation.z);
      helmet.position.set(0, 0.273 + 0.007 * drift * idle, 0.012 + 0.026 * hear);
      helmet.rotation.set(
        0.58 * localY - 0.12 * lean - 0.29 * ask + 0.11 * idle + 0.066 * beat + 0.23 * gather + 0.058 * v + 0.16 * off,
        0.44 * localX + 0.23 * hear - 0.07 * tide * idle + 0.13 * think,
        -0.206 * hear - 0.072 * idle * drift + 0.13 * think - 0.061 * yes + 0.046 * v, 'YXZ');
      const tint = lamp.emissive.copy(gold).lerp(amber, ask).lerp(mint, yes);
      lamp.color.copy(tint);
      lamp.emissiveIntensity = awake * (1.13 + 0.63 * night + beat * 0.62 + 0.51 * v);
      bone.emissiveIntensity = night * (0.023 + 0.117 * live);
      sand.emissiveIntensity = night * (0.017 + 0.077 * live);
      brass.emissiveIntensity = night * (0.051 + 0.23 * live);
      const blink = reduced ? 0 : max(0, 1 - abs((t + 0.62) % 4.7 - 2.04) * 9);
      face.gaze.value.set(0.042 * localX - 0.018 * think, -0.046 * localY + 0.015 * think + 0.006 * hear);
      face.radius.value.set(0.0182 + 0.004 * hear + 0.003 * ask + 0.016 * yes,
        (0.036 + 0.01 * hear + 0.009 * ask - 0.025 * yes - 0.013 * think - 0.007 * v) * (1 - 0.92 * blink));
      face.joy.value = yes + 0.3 * v;
      face.tint.value.copy(tint);
      face.energy.value = awake * (1.17 + 0.57 * beat + 0.73 * speak + 0.73 * v);

      for (let i = 0; i < limbs.length; i++) {
        const { s, thigh, shin, sleeve, forearm, mitt, thumb } = limbs[i];
        const ear = i ? hear : 0, pull = i ? 0 : hear + ask, chin = i ? think : 0, fold = i ? 0 : think;
        const reach = i ? ask : 0;
        const salute = i ? yes : 0, swing = i ? 0 : yes;
        const talk = speak * (0.33 * sin(t * 4.5 + s * 1.52) + v * (0.75 + s * 0.21));
        // Kick, then let the boot carry through the motion after the knee has stopped.
        thigh.rotation.set(
          -0.58 - 0.26 * s - 0.22 * idle * sin(t * 1.19 + s) + 0.56 * ask + 0.11 * s * ask * paddle - 0.57 * gather + 0.19 * offer
            - (0.11 + 0.08 * s) * think - 0.66 * off - 0.45 * tuck + 0.31 * yes - 0.26 * hear * s,
          0.18 * s, s * (0.16 + 0.15 * yes + 0.27 * think + 0.052 * drift), 'ZXY');
        shin.rotation.set(0.66 + 0.22 * s + 0.24 * idle * sin(t * 1.19 + s - 0.65)
          + 0.54 * ask + (0.49 - 0.32 * s) * think + 0.39 * off + 0.29 * tuck + 0.15 * s * yes, 0, -s * (0.23 - 0.12 * s) * think);
        // Key the elbow and cuff independently. The bellows bridge the changing distance.
        const ex = 0.2 + 0.015 * tide + 0.096 * ear + 0.009 * pull + 0.013 * chin
          + 0.071 * speak + 0.058 * reach + 0.082 * yes - 0.046 * off;
        const ey = -0.093 + 0.023 * s * idle * drift + 0.138 * ear - 0.02 * pull + 0.04 * chin
          + 0.011 * fold + (0.032 + 0.042 * s) * speak + 0.043 * talk + 0.135 * reach + 0.083 * salute + 0.161 * swing;
        const ez = 0.022 + 0.04 * idle * sin(t * 1.32 + s) + 0.029 * ear - 0.082 * pull
          + 0.099 * think + 0.039 * speak + 0.102 * reach + 0.037 * salute + 0.038 * off;
        forearm.position.set(s * ex, ey, ez);
        axis.subVectors(forearm.position, sleeve.position);
        sleeve.scale.y = axis.length() / 0.148;
        sleeve.quaternion.setFromUnitVectors(down, axis.normalize());
        const wx = 0.257 + 0.022 * s * tide * idle + 0.054 * ear - (0.062 - 0.048 * beat) * pull - 0.154 * chin
          - 0.138 * fold + 0.073 * speak - 0.053 * talk + 0.05 * reach + 0.121 * salute + 0.107 * swing - 0.125 * off;
        const wy = -0.171 + idle * 0.033 * sin(t * 1.26 + s) + 0.341 * ear + (0.043 - 0.062 * beat) * pull
          + 0.189 * chin + 0.079 * fold + (0.13 + 0.063 * s) * speak + 0.127 * talk + (0.298 - 0.13 * gather + 0.03 * offer) * reach
          + 0.258 * salute + 0.263 * swing - 0.024 * off;
        const wz = 0.127 - 0.027 * ear - 0.313 * pull + 0.084 * chin + 0.04 * fold
          + 0.062 * speak + 0.119 * reach + 0.014 * salute - 0.11 * swing + 0.006 * off;
        mitt.position.set(s * wx, wy, wz);
        axis.subVectors(mitt.position, forearm.position);
        forearm.scale.y = axis.length() / 0.145;
        forearm.quaternion.setFromUnitVectors(down, axis.normalize());
        mitt.rotation.set(-0.66 + 0.15 * idle * drift + 0.81 * ear + 0.86 * pull
          - 0.11 * speak - 1.48 * reach - 0.09 * salute + 0.53 * off + 0.62 * think,
          s * (-0.18 + 0.18 * salute - 2.83 * reach + 1.33 * ear - 1.36 * swing - 1.28 * speak),
          s * (0.43 + 3.13 * ear - 1.52 * pull - 2.83 * chin - 1.91 * fold + 1.13 * speak
            + 0.62 * talk + 0.18 * reach - 1.88 * salute + 1.48 * swing - 0.67 * off), 'ZXY');
        thumb.rotation.set(-0.44 + 0.44 * salute, 0, -s * (0.62 + 0.86 * salute + 0.56 * reach + 0.29 * speak));
        thumb.scale.set(1 + 0.26 * salute, 0.82 + 0.18 * salute, 1 + 0.26 * salute);
        mitt.scale.y = 1 - 0.19 * salute;
      }
      seal.visible = ask > 0.74;
      seal.position.copy(limbs[1].mitt.position);
      seal.position.x += 0.028;
      seal.position.y += 0.167;
      seal.position.z += 0.012;
      seal.rotation.set(-0.39, -0.08, 0.085);
      seal.scale.setScalar(smooth((ask - 0.74) / 0.26) * (1 + 0.12 * offer));
      glint.material.opacity = 0.42 * ask;
      mooring.position.set(-0.105 - 0.224 * bank, 0.106 + 0.012 * tide, -0.071 - 0.194 * lean);
      mooring.scale.setScalar(max(0.001, smooth(presence * 4)));
      pool.material.color.copy(tint);
      pool.material.opacity = presence * (0.16 + 0.27 * live + 0.42 * night);
      suit.updateMatrix();
      plug.copy(socket).applyMatrix4(suit.matrix);
      limbs[0].mitt.updateMatrix();
      grip.set(0, -0.052, 0).applyMatrix4(limbs[0].mitt.matrix).applyMatrix4(suit.matrix);
      line(plug, mooring.position, grip, f, approval, t, dt);
    },
  };
}
