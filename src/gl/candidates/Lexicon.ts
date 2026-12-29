import {
  CanvasTexture, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, Euler, ExtrudeGeometry, Group,
  InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, NormalBlending,
  Quaternion, Shape, ShapeGeometry, Vector2, Vector3,
} from 'three';
import { Follow, TONE, finish, glow, type Candidate, type Mood } from './kit';

/**
 * Lexicon: a presence made of movable type.
 *
 * Ninety-six sorts of dark glass in gilt frames, each with one lit character, and a small sundial
 * that is always the heart of whatever they spell. At rest they are the rings of a dial. They stand
 * into an arch with two eyes to listen, a column of figures to think, a mouth around a word to
 * speak, a question mark with the dial for its point, a tick, and a tidy brick when put away.
 */

const { abs, cos, floor, max, min, PI, sin, tanh } = Math;
const tau = 2 * PI;
const count = 96;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.+-?/!<>:=#&%$@';
const phrases = ['SIRIUM', 'READY', 'RELEASE 2.4', 'ALL CLEAR'];
const blank = alphabet.length;
const clamp = (x: number) => max(0, min(1, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const mix = (a: number, b: number, t: number) => a + t * (b - a);

/** The type case stores masks, not colour. Red is the letter, blue the light around it.
 * It is printed again once the site font has loaded. */
function typeCase() {
  const canvas = document.createElement('canvas');
  const cell = 128;
  canvas.width = canvas.height = cell * 8;
  const ctx = canvas.getContext('2d')!;
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.anisotropy = 8;
  const print = () => {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.font = '112px "Share Tech Mono", Tech, monospace';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (let i = 0; i < alphabet.length; i++) {
      const glyph = alphabet[i];
      const box = ctx.measureText(glyph);
      const x = (i % 8 + 0.5) * cell;
      const y = (floor(i / 8) + 0.5) * cell + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2;
      ctx.lineWidth = 8;
      ctx.strokeStyle = ctx.fillStyle = 'blue';
      ctx.filter = 'blur(7px)';
      ctx.strokeText(glyph, x, y);
      ctx.fillText(glyph, x, y);
      ctx.filter = 'none';
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = ctx.fillStyle = 'red';
      ctx.strokeText(glyph, x, y);
      ctx.fillText(glyph, x, y);
    }
    texture.needsUpdate = true;
  };
  print();
  // The hall and the studio register the same face under different names.
  void Promise.all([document.fonts.load('112px "Share Tech Mono"'), document.fonts.load('112px Tech')]).then(print);
  return texture;
}

/** One sort: a rounded tablet, 1 across, with a chamfered edge. */
function tablet() {
  const r = 0.17, a = 0.44, s = new Shape();
  s.moveTo(-a + r, -a);
  s.lineTo(a - r, -a).quadraticCurveTo(a, -a, a, -a + r);
  s.lineTo(a, a - r).quadraticCurveTo(a, a, a - r, a);
  s.lineTo(-a + r, a).quadraticCurveTo(-a, a, -a, a - r);
  s.lineTo(-a, -a + r).quadraticCurveTo(-a, -a, -a + r, -a);
  return new ExtrudeGeometry(s, {
    depth: 0.16, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2, curveSegments: 4,
  }).translate(0, 0, -0.08);
}

function movableType() {
  const uniforms = {
    atlas: { value: typeCase() }, lamp: { value: new Color(TONE.light) }, hot: { value: new Color(TONE.lightHot) },
    gilt: { value: new Color(TONE.gilt) }, bronze: { value: new Color(TONE.bronze) }, night: { value: 0 },
    energy: { value: 1 },
  };
  const material = finish(TONE.ink, 0.5, 0);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        attribute vec4 sort;
        varying vec4 vSort;
        varying vec3 vAt;
        varying float vFace;`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vSort = sort;
        vAt = position;
        vFace = normal.z;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform sampler2D atlas;
        uniform vec3 lamp, hot, gilt, bronze;
        uniform float night, energy;
        varying vec4 vSort;
        varying vec3 vAt;
        varying float vFace;`)
      .replace('#include <color_fragment>', /* glsl */ `
        // The character is on both faces, so a word is never mirrored from behind.
        vec2 onFace = vec2(vFace > 0. ? vAt.x : -vAt.x, -vAt.y) * .98;
        vec2 inCase = (vec2(mod(vSort.x, 8.), floor(vSort.x / 8.)) + clamp(onFace, -.49, .49) + .5) / 8.;
        vec3 mask = texture2D(atlas, inCase).rgb;
        float face = smoothstep(.8, .95, abs(vFace));
        float letter = mask.r * face;
        float inset = max(abs(vAt.x), abs(vAt.y));
        float frame = max(1. - face, smoothstep(.40, .425, inset));
        // It lights from the foot up, so a tablet is always clearly one thing or the other.
        float lit = smoothstep(-.06, .06, vSort.y * 1.14 - .57 - vAt.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, bronze * .34, vSort.w);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(bronze * .8, gilt, smoothstep(.12, .5, abs(vFace))), frame);
        diffuseColor.rgb = mix(diffuseColor.rgb, lamp, lit * (1. - frame));
        diffuseColor.rgb *= (1. - .96 * lit * letter) * mix(.42, 1., smoothstep(.2, .7, energy));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .3, frame);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, .72, frame);')
      // The glass faces are matt enough that the hall never greys a letter out.
      .replace('#include <opaque_fragment>', /* glsl */ `
        outgoingLight -= (reflectedLight.directSpecular + reflectedLight.indirectSpecular) * (1. - frame) * .8;
        #include <opaque_fragment>`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        vec3 warm = mix(lamp, hot, .4 - .28 * lit);
        float glow = energy * vSort.z;
        // Dark glass with a bright letter, turning into a bright tablet with a dark letter.
        totalEmissiveRadiance += glow * (1. - lit) * (warm * letter * 1.25 + lamp * mask.b * face * (.1 + .16 * night));
        totalEmissiveRadiance += glow * lit * warm * (1. - letter) * (1. - frame) * .82;
        totalEmissiveRadiance += glow * lamp * frame * smoothstep(.12, .5, abs(vFace)) * (.05 + .13 * night + .3 * lit);`);
  };
  const mesh = new InstancedMesh(tablet(), material, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const sort = new InstancedBufferAttribute(new Float32Array(4 * count), 4).setUsage(DynamicDrawUsage);
  mesh.geometry.setAttribute('sort', sort);
  mesh.frustumCulled = false;
  return { mesh, sort, uniforms };
}

/** The heart: a sundial. Its hours fan up from the foot of the gnomon like a sunrise, on both faces,
 * and the hour it is attending to is the bright one. */
function sundial() {
  const root = new Group();
  const brass = finish(TONE.gilt, 0.26, 0.7, TONE.amber, 0.08);
  const glass = finish(TONE.ink, 0.2, 0.2);
  const p = (x: number, y: number) => new Vector2(x, y);
  const bezel = new LatheGeometry([
    p(0.142, -0.02), p(0.146, -0.034), p(0.156, -0.04), p(0.168, -0.036), p(0.175, -0.022), p(0.176, 0),
    p(0.175, 0.022), p(0.168, 0.036), p(0.156, 0.04), p(0.146, 0.034), p(0.142, 0.02),
  ], 72).rotateX(PI / 2);
  const lens = new LatheGeometry([p(0, -0.026), p(0.1, -0.024), p(0.144, -0.018), p(0.144, 0.018), p(0.1, 0.024), p(0, 0.026)], 64)
    .rotateX(PI / 2);
  root.add(new Mesh(bezel, brass), new Mesh(lens, glass));
  const lamp = () => new MeshStandardMaterial({ color: TONE.brass, roughness: 0.5, emissive: TONE.light });
  const foot = -0.066, cut = { depth: 0.064, bevelEnabled: false, curveSegments: 24 };
  const sun = lamp(), disc = new Shape();
  disc.moveTo(-0.058, foot).absarc(0, foot, 0.058, PI, 0, true);
  disc.closePath();
  root.add(new Mesh(new ExtrudeGeometry(disc, cut).translate(0, 0, -0.032), sun));
  const horizon = new Shape();
  horizon.moveTo(-0.112, foot - 0.012).lineTo(0.112, foot - 0.012).lineTo(0.1, foot - 0.025).lineTo(-0.1, foot - 0.025).closePath();
  root.add(new Mesh(new ExtrudeGeometry(horizon, cut).translate(0, 0, -0.032), brass));
  const hours = [-2, -1, 0, 1, 2].map((i) => {
    const a = i * 0.64, dx = sin(a), dy = cos(a);
    // Each ray stops the same distance short of the rim.
    const far = -foot * dy + Math.sqrt(0.129 ** 2 - (foot * dx) ** 2), near = 0.076;
    const s = new Shape();
    const put = (r: number, h: number): [number, number] => [r * dx + h * dy, foot + r * dy - h * dx];
    s.moveTo(...put(near, -0.0085)).lineTo(...put(far, -0.0165)).lineTo(...put(far, 0.0165)).lineTo(...put(near, 0.0085)).closePath();
    const material = lamp();
    root.add(new Mesh(new ExtrudeGeometry(s, cut).translate(0, 0, -0.032), material));
    return material;
  });
  return { root, sun, hours, brass };
}

/** Lay a number of tablets in three even courses along a pen stroke: course by course, so a bend never crowds. */
function set3(line: Vector3[], gap: number, tablets: number) {
  const n = line.length;
  const courses = [-1, 0, 1].map((lane) => line.map((p, i) => {
    const a = line[max(0, i - 1)], b = line[min(n - 1, i + 1)];
    const before = p.clone().sub(a), after = b.clone().sub(p);
    if (!i) before.copy(after);
    if (i === n - 1) after.copy(before);
    before.normalize();
    after.normalize();
    const nx = -(before.y + after.y), ny = before.x + after.x, l = Math.hypot(nx, ny);
    const miter = 1 / max(0.4, (-before.y * nx + before.x * ny) / l);
    return new Vector3(p.x + (nx / l) * lane * gap * miter, p.y + (ny / l) * lane * gap * miter, 0);
  }));
  const long = courses.map((c) => c.reduce((sum, p, i) => (i ? sum + p.distanceTo(c[i - 1]) : 0), 0));
  const total = long[0] + long[1] + long[2];
  const first = Math.round(tablets * long[0] / total), last = Math.round(tablets * long[2] / total);
  const each = [first, tablets - first - last, last];
  return courses.flatMap((c, k) => Array.from({ length: each[k] }, (_, j) => {
    let left = long[k] * (j + 0.5) / each[k], i = 1;
    while (i < n - 1 && left > c[i].distanceTo(c[i - 1])) left -= c[i].distanceTo(c[i - 1]), i++;
    const d = c[i].clone().sub(c[i - 1]).normalize();
    let turn = Math.atan2(d.y, d.x);
    if (cos(turn) < -0.02) turn += PI;
    return { x: c[i - 1].x + d.x * left, y: c[i - 1].y + d.y * left, turn, along: (j + 0.5) / each[k] };
  }));
}

/** An open arch: up one side, over and down the other. */
function arch(r: number, leg: number, n: number, low: number) {
  const bow = PI * r / 2, half = bow + leg;
  return Array.from({ length: n }, (_, k) => {
    const s = (k / (n - 1) * 2 - 1) * half, side = Math.sign(s);
    return abs(s) < bow ? { x: r * sin(s / r), y: r * cos(s / r) + low, turn: -s / r }
      : { x: r * side, y: low - (abs(s) - bow), turn: -side * PI / 2 };
  });
}

export function lexicon(): Candidate {
  const root = new Group(), body = new Group();
  const { mesh, sort, uniforms } = movableType();
  const dial = sundial();
  const aura = glow(TONE.light, 1.5), ember = glow(TONE.light, 0.5);
  // By day light needs a little shade to stand in.
  const shade = glow(TONE.walnut, 1.75);
  shade.material.blending = NormalBlending;
  shade.renderOrder = -1;
  shade.position.z = aura.position.z = -0.12;
  body.add(mesh, dial.root, ember, aura, shade);
  root.add(body);
  body.scale.setScalar(0.955);
  const bow: Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const b = mix(-0.25, 1.62, i / 20) * PI;
    bow.push(new Vector3(-0.228 * cos(b * 0.68 + 0.1), 0.242 + 0.228 * sin(b * 0.68 + 0.1), 0));
  }
  bow.push(new Vector3(0.05, -0.03, 0), new Vector3(0.002, -0.12, 0), new Vector3(0, -0.21, 0));
  const hook = set3(new CatmullRomCurve3(bow).getSpacedPoints(90), 0.093, 42);
  const check = set3([new Vector3(-0.4, 0.0, 0), new Vector3(-0.13, -0.27, 0), new Vector3(0.42, 0.33, 0)], 0.098, 36);
  const doorway = [...arch(0.372, 0.4, 20, 0.03), ...arch(0.474, 0.4, 24, 0.03)];
  // The dark of the doorway, for the eyes to look out of.
  const opening = new Shape();
  opening.moveTo(-0.37, -0.42).lineTo(0.37, -0.42).lineTo(0.37, 0.03).absarc(0, 0.03, 0.37, 0, PI, false);
  opening.closePath();
  const dark = finish(TONE.graphite, 0.95, 0);
  dark.transparent = true;
  // It thins out toward the floor, so the doorway has no bottom edge.
  const fade = document.createElement('canvas');
  fade.width = 4;
  fade.height = 64;
  const brush = fade.getContext('2d')!, slope = brush.createLinearGradient(0, 64, 0, 0);
  slope.addColorStop(0, '#000');
  slope.addColorStop(0.5, '#fff');
  brush.fillStyle = slope;
  brush.fillRect(0, 0, 4, 64);
  dark.alphaMap = new CanvasTexture(fade);
  dark.alphaMap.offset.set(0.5, 0.5);
  dark.alphaMap.repeat.set(1, 1.2);
  dark.depthWrite = false;
  dark.side = DoubleSide;
  const inside = new Mesh(new ShapeGeometry(opening, 40), dark);
  inside.position.z = -0.045;
  body.add(inside);
  let seed = 711;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const sorts = Array.from({ length: count }, (_, i) => ({
    phase: random(), a: random() * tau, code: floor(random() * alphabet.length), lag: i / count,
    bronze: random() < 0.16 ? 1 : 0,
    from: new Vector3(), at: new Vector3(), fromTurn: new Quaternion(), turn: new Quaternion(),
    oldSize: 0, size: 0, oldLit: 0, lit: 0, oldCode: 0, shown: 0,
  }));
  const heart = { from: new Vector3(), at: new Vector3(), oldSize: 1, size: 1 };
  const gold = new Color(TONE.light), amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  const turn = new Follow(0), nod = new Follow(0), voice = new Follow(0, 0.055), point = new Follow(0, 0.12);
  const e = new Euler(), q = new Quaternion(), spin = new Quaternion(), m = new Matrix4();
  const spot = new Vector3(), scale3 = new Vector3(), up = new Vector3(0, 1, 0);
  let previous: Mood = 'idle', age = 10, started = false;
  return {
    root,
    update(f) {
      const { mood, weight: w, reduced, presence, travel, night } = f;
      const dt = reduced ? 0 : f.dt;
      const t = reduced ? 0.6 : f.time;
      const beat = reduced ? 0 : f.beat;
      const v = voice.to(reduced ? w.speaking * 0.5 : f.voice, dt);
      const yaw = turn.to(f.look.yaw, dt), pitch = nod.to(f.look.pitch, dt);
      const mx = tanh(travel.x), mz = tanh(travel.z), my = tanh(travel.y);
      const speed = Math.hypot(mx, my, mz);
      const live = 1 - w.unbound, ask = w['needs-you'];
      if (mood !== previous) {
        for (let i = 0; i < count; i++) {
          const g = sorts[i];
          g.from.copy(g.at);
          g.fromTurn.copy(g.turn);
          g.oldSize = g.size;
          g.oldLit = g.lit;
          g.oldCode = g.shown;
        }
        heart.from.copy(heart.at);
        heart.oldSize = heart.size;
        previous = mood;
        age = 0;
      }
      age = dt && started ? age + dt : 2;
      started = true;
      const pulse = 0.5 + 0.5 * sin(t * 4.1);
      const breath = sin(t * 1.65);
      const blink = reduced ? 0 : max(0, 1 - abs((t + 0.75) % 4.7 - 2.4) * 7);
      root.visible = presence > 0.001;
      body.position.set(0, 1.235 + live * (0.014 * breath + 0.022 * beat), 0);
      body.rotation.set(0.7 * pitch * live - 0.06 * w.listening, 0.8 * yaw * live, -0.14 * mx + 0.05 * w.listening, 'YXZ');
      uniforms.lamp.value.copy(gold).lerp(amber, ask).lerp(mint, w.approved);
      uniforms.night.value = night;
      uniforms.energy.value = (1 - 0.8 * w.unbound) * (0.94 + 0.16 * beat + 0.16 * pulse * ask);
      aura.material.color.copy(uniforms.lamp.value);
      aura.material.opacity = presence * live * (0.05 + night * 0.2 + v * 0.06 + beat * 0.06);
      dark.opacity = 0.9 * w.listening ** 2 * presence;
      inside.visible = dark.opacity > 0.01;
      inside.scale.setScalar(0.6 + 0.4 * w.listening);
      shade.material.opacity = presence * (1 - night) * (0.42 * live - 0.2 * w.listening);
      const verse = t * 0.46;
      const phrase = phrases[floor(verse) % phrases.length];
      const syllable = reduced ? 1 : smooth(min(verse % 1, 1 - verse % 1) * 6);

      // Where the dial goes, how big it is and which of its hours is bright (-2 to 2).
      let hx = 0, hy = 0, hz = 0.02, hs = 1.26, hour = 1.7 * sin(t * 0.37 - 0.2) + 2 * yaw;
      if (mood === 'listening') { hy = 0.475; hz = 0.05; hs = 0.72; hour = 3 * yaw; }
      else if (mood === 'thinking') { hy = 0.476; hs = 0.7; hz = 0; hour = 2.4 * sin(t * 4.2); }
      else if (mood === 'speaking') { hy = 0.39 + 0.1 * v; hz = 0.03; hs = 0.74; hour = -2.4 + 4.8 * v; }
      else if (mood === 'needs-you') { hy = -0.415; hz = 0; hs = 0.86 + 0.07 * pulse; hour = 0; }
      else if (mood === 'approved') { hx = -0.115; hy = -0.275; hz = 0.075; hs = 0.95; hour = 0; }
      else if (mood === 'unbound') { hy = -0.39; hz = 0; hs = 0.95; hour = 0; }

      for (let i = 0; i < count; i++) {
        const g = sorts[i];
        const { phase, a, lag } = g;
        let x = 0, y = 0, z = 0, size = 0.082, lit = 0, code = g.code;
        let rx = 0, ry = 0, rz = 0;
        // Two-sided figures set 48 facing the reader and 48 facing away.
        const back = i >= 48, k48 = i % 48;
        if (mood === 'idle') {
          // Two rings of a dial, a shallow dish turned to the reader, each going its own way.
          const outer = k48 >= 21, n = outer ? 27 : 21, k = outer ? k48 - 21 : k48;
          const b = tau * k / n + t * (outer ? 0.06 : -0.08);
          const r = (outer ? 0.448 : 0.343) + 0.006 * breath;
          x = r * sin(b); y = r * cos(b);
          z = (outer ? 0.075 : 0.01) + 0.016 * sin(b * 3 - t * 1.1) - (back ? 0.042 : 0);
          rx = 0.34 * cos(b); ry = -0.34 * sin(b); rz = -b; size = 0.103;
          // The sun crosses the hours: a short run of tablets lights as it passes.
          const along = (((b - t * 0.35 - 0.5) / tau) % 1 + 1.5) % 1 - 0.5;
          lit = outer ? smooth(1.5 - abs(along) * 15) : 0;
          if (back) { rx = -rx; ry = PI + ry; rz = -rz; }
        } else if (mood === 'listening') {
          if (i < 44) {
            // The building's own doorway, two courses deep, with someone looking out of it.
            const p = doorway[i], outer = i >= 20;
            x = p.x; y = p.y; rz = p.turn; z = outer ? -0.045 : 0.02;
            ry = 0.2 * x; size = 0.1;
          } else if (i < 68) {
            const k = i - 44, eye = k < 12 ? -1 : 1, col = k % 3 - 1, row = floor(k % 12 / 3) - 1.5;
            const lids = 1 - 0.86 * blink, corner = abs(row) > 1 && col ? 1 : 0;
            x = eye * 0.158 + col * (0.08 - 0.009 * corner) + yaw * 0.07;
            y = 0.02 - ((row - 0.1 * corner * Math.sign(row)) * 0.083 * (1 + 0.1 * beat) + pitch * 0.09) * lids;
            z = 0.06 - 0.012 * col * col - 0.006 * row * row;
            size = corner ? 0.062 : 0.082; rx = 1.15 * blink; lit = 1;
          } else { size = 0.0001; y = 0.45; }
        } else if (mood === 'thinking') {
          // Eight drums of a column, counting past one another like a combination lock.
          const row = floor(i / 12), k = i % 12;
          const way = row % 2 ? -1 : 1, clock = t * (0.55 + 0.11 * (row % 3)) + row * 0.37;
          const click = floor(clock) + smooth((clock % 1) * 2.4);
          const b = tau * (k + way * click + row * 0.5) / 12;
          const r = 0.246 - 0.012 * abs(row - 3.5) / 3.5;
          x = r * sin(b); z = r * cos(b); y = 0.335 - row * 0.117; ry = b; size = 0.118;
          code = 26 + (g.code + floor(clock) * (1 + k % 3)) % 10;
          lit = row === (floor(t * 2.6) % 8) ? 1 : 0;
        } else if (mood === 'speaking') {
          if (i < 22) {
            // The word, set again behind so that it reads from the other side of the room.
            const c = i % 11 - (phrase.length - 1) * 0.5, pitch11 = min(0.142, 1.07 / phrase.length), flip = i > 10;
            code = alphabet.indexOf(phrase[i % 11] ?? ' ');
            x = (flip ? -c : c) * pitch11; z = 0.24 + 0.04 * v - 0.7 * x * x - (flip ? 0.03 : 0);
            ry = x * 1.1 + (flip ? PI : 0);
            y = 0.016 * sin(i % 11 * 0.8 + t * 6) * v;
            size = i % 11 >= phrase.length ? 0.0001 : pitch11 * 1.06 * (0.3 + 0.7 * syllable);
            lit = 1;
            // A space is a blank, as it is in the case.
            if (code < 0) { code = blank; lit = 0; }
          } else if (i < 66) {
            // Two lips of type, opening with the voice.
            const k = (i - 22) % 11, row = floor((i - 22) / 11), wing = row % 2 ? -1 : 1, course = row >> 1;
            const c = (k - 5) / 5, open = 0.075 + 0.1 * v, lens = 1 - c * c;
            x = c * (0.5 - 0.055 * course);
            y = wing * (0.075 + lens * open + course * 0.106 + (0.005 + 0.014 * v) * sin(k * 0.8 - t * 5 + course));
            z = 0.12 * lens - 0.06 * course - 0.01; ry = c * 0.6; rx = -wing * 0.16 * (course + 1);
            rz = -wing * c * 0.34; size = 0.103 - 0.006 * course;
          } else size = 0.0001;
        } else if (mood === 'needs-you' || mood === 'approved') {
          // Strokes three wide and two deep, so the mark is a solid thing from any side.
          const asks = mood === 'needs-you';
          const strokes = asks ? hook : check, p = strokes[k48 % strokes.length], s = asks ? 1 + 0.025 * pulse : 1;
          x = p.x * s; y = -0.1 + (p.y + 0.1) * s; z = back ? -0.026 : 0.026;
          size = k48 >= strokes.length ? 0.0001 : asks ? 0.095 : 0.1; rz = back ? -p.turn : p.turn; ry = back ? PI : 0;
          // A run of dark tablets travels down the mark to the dial, again and again.
          const run = ((p.along - t * 0.42) % 1 + 1) % 1;
          lit = asks && !reduced ? 1 - smooth(1.6 - abs(run - 0.5) * 14) : 1;
        } else {
          // Put away: a brick of type, tied up square, face up.
          const k = i % 24, layer = floor(i / 24);
          x = ((k % 6) - 2.5) * 0.086 + 0.004 * sin(layer * 4); y = -0.52 + layer * 0.03;
          z = (floor(k / 6) - 1.5) * 0.086; rx = -PI / 2; rz = 0.02 * sin(a);
          size = 0.082;
        }

        // Neighbours wheel together and turn over once on the way. Capture the last actual pose on
        // interruption, so a new figure can always grow out of the previous one.
        const land = mood === 'unbound', quick = mood === 'approved';
        const progress = clamp((age - lag * (quick ? 0.12 : 0.3)) / (quick ? 0.3 : land ? 0.7 : 0.5));
        const u = land ? progress * progress : smooth(progress);
        const arc = sin(PI * u);
        const sweep = lag * tau + 0.16 * sin(a);
        const at = g.at;
        at.x = mix(g.from.x, x, u) + arc * 0.1 * sin(sweep);
        at.y = mix(g.from.y, y, u) + arc * (land ? 0.03 : 0.08) * cos(sweep);
        at.z = mix(g.from.z, z, u) + arc * 0.12 * sin(sweep * 2);
        const reach = Math.hypot(at.x, at.z);
        if (reach > 0.54) { at.x *= 0.54 / reach; at.z *= 0.54 / reach; }
        at.y = min(0.55, at.y);
        g.turn.copy(g.fromTurn).slerp(q.setFromEuler(e.set(rx, ry, rz, 'YXZ')), u);
        g.size = mix(g.oldSize, size, u);
        g.lit = mix(g.oldLit, lit, u);
        g.shown = u < 0.4 ? g.oldCode : code;
        const rain = smooth((presence - 0.56 * phase) / 0.44);
        const tail = smooth((phase - 0.6) / 0.4) * live;
        const trail = min(1, 1.45 * speed) * tail;
        const drift = 0.44 * trail / max(0.001, speed);
        const close = 1 - trail * 0.9;
        spot.set(
          at.x * close - drift * mx + (1 - rain) * 0.05 * sin(a),
          mix(0.5, at.y * close - drift * my * 0.68 + trail * 0.04 * sin(a + t * 3), rain),
          at.z * close - drift * mz - 0.15 * trail);
        q.copy(g.turn).multiply(spin.setFromAxisAngle(up, tau * (u < 1 ? u : 0) + (1 - rain) * (3 + a)));
        mesh.setMatrixAt(i, m.compose(spot, q, scale3.setScalar(max(1e-5, g.size * (1 - trail * 0.35) * rain))));
        sort.setXYZW(i, g.shown, g.lit, 1, g.bronze);
      }
      mesh.instanceMatrix.needsUpdate = sort.needsUpdate = true;

      const k = smooth(clamp(age / 0.6));
      heart.at.set(mix(heart.from.x, hx, k), mix(heart.from.y, hy, k), mix(heart.from.z, hz, k) + 0.12 * sin(PI * k));
      heart.size = mix(heart.oldSize, hs, k);
      const born = smooth(presence * 1.8);
      dial.root.position.copy(heart.at);
      dial.root.scale.setScalar(max(1e-5, heart.size * born));
      dial.root.rotation.set(-1.45 * w.unbound, (0.3 * sin(t * 0.7) - 0.1) * w.idle, 0);
      const aim = point.to(clamp((hour + 2) / 4) * 4 - 2, dt);
      for (let i = 0; i < 5; i++) {
        const near = mood === 'needs-you' || mood === 'approved' ? 1 : smooth(1.3 - abs(i - 2 - aim));
        dial.hours[i].emissive.copy(uniforms.lamp.value);
        dial.hours[i].emissiveIntensity = (0.06 + 0.94 * live) * (0.3 + 0.95 * near);
      }
      dial.sun.emissive.copy(uniforms.lamp.value);
      dial.sun.emissiveIntensity = (0.1 + 0.95 * live) * (1.05 + 0.25 * beat + 0.3 * pulse * ask + 0.3 * v);
      dial.brass.color.set(TONE.gilt).multiplyScalar(0.42 + 0.58 * live);
      dial.brass.emissiveIntensity = live * (0.08 + 0.12 * night);
      ember.position.copy(heart.at);
      ember.position.z += 0.05;
      ember.scale.setScalar(0.5 * heart.size);
      ember.material.color.copy(uniforms.lamp.value);
      ember.material.opacity = born * live * (0.14 + 0.26 * night + 0.16 * ask * pulse + 0.1 * beat);
    },
  };
}
