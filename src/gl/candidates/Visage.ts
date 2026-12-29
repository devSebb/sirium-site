import {
  BoxGeometry,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LatheGeometry,
  Material,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, Follow, glow, Spring, TONE, type Candidate } from './kit';

const { PI, sin } = Math;
const turn = 2 * PI;
type Profile = [radius: number, depth: number][];

function turned(section: Profile, half = false) {
  return new LatheGeometry(
    section.map((p) => new Vector2(...p)),
    half ? 72 : 144,
    0,
    half ? PI : turn,
  ).rotateX(PI / 2);
}

function mount(group: Group, material: Material, parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts);
  group.add(new Mesh(geometry, material));
  for (const part of parts) part.dispose();
}

// Draw the lettering on a shallow cap a little way in front of the crystal. In local ink
// coordinates the dial is two units across. Each mark is a bent, tapered oval. Keeping
// a distance outside the nib lets the same curve produce the hot centre and soft spill.
function calligraphy() {
  const cap = new PlaneGeometry(0.38, 0.38, 32, 32);
  const p = cap.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.084 - 1.14 * (p.getX(i) ** 2 + p.getY(i) ** 2));
  const uniforms = {
    hot: { value: new Color(TONE.lightHot) },
    ink: { value: new Color(TONE.light) },
    gaze: { value: new Vector2() },
    blink: { value: 0 },
    lift: { value: 0 },
    muse: { value: 0 },
    joy: { value: 0 },
    ask: { value: 0 },
    quiet: { value: 0 },
    speech: { value: 0 },
    amplitude: { value: 0 },
    phase: { value: 0 },
    strength: { value: 1 },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 point;
      void main() {
        point = position.xy / .19;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 point;
      uniform vec3 hot, ink;
      uniform vec2 gaze;
      uniform float blink, lift, muse, joy, ask, quiet, speech, amplitude, phase, strength;
      float mark(vec2 p, vec2 size) {
        float core = (length(p / size) - 1.) * min(size.x, size.y);
        return max(core, length(max(abs(p)-size,0.)) + min(core,0.));
      }
      vec4 light(float d, float pixel, float level) {
        float core = 1. - smoothstep(-pixel*.5, pixel*.5, d);
        float halo = exp(-max(0.,d)*22.);
        vec3 tint = mix(ink, hot, .82 * smoothstep(-.002,.033,-d));
        return vec4(tint, level * (core + (1.-core)*.46*halo));
      }
      void main() {
        float pixel = max(fwidth(point.y), fwidth(point.x));
        vec2 p = point - gaze;
        float side = sign(p.x);
        p.x = abs(p.x);
        float shut = max(blink, max(quiet, joy));
        float up = .071*lift + .087*muse*side + .046*ask;
        // The long end of the nib swings out as the eyes close.
        vec2 eye = p - vec2(.343 + .026*ask, .042 + .035*lift + .035*joy - .055*quiet);
        eye.x += .074*eye.y - .61*eye.y*eye.y*(1.-shut);
        float ew = .096 + .016*lift + .022*ask + .095*shut;
        float eh = mix(.168 + .041*lift + .028*ask + .023*side*muse, .028+.012*joy, shut);
        float ex = clamp(eye.x/ew, -1., 1.);
        eye.y += ex*ex*(.112*joy - .055*quiet - .022*blink);
        eye.x /= 1.+clamp(eye.y/eh,-1.,1.)*.20*(1.-shut);
        float d = mark(eye, vec2(ew,eh));
        vec2 brow = p - vec2(.366,.37 + up + .036*joy);
        float bx = clamp(brow.x/.168,-1.,1.);
        brow.y += (.072 - .024*muse*side)*bx*bx + (.037+.035*ask)*bx;
        float b = mark(brow, vec2(.166,.039-.011*bx+.12*pixel));
        // One continuous smile, shortened and pulled to one side in thought.
        vec2 m = point - gaze*.36 - vec2(-.11*muse, -.35 + .045*quiet);
        float span = .19 + .104*joy + .176*speech - .093*muse - .055*lift;
        float u = clamp(m.x/span,-1.,1.);
        m.y -= (.089 + .035*joy - .06*ask - .044*muse - .07*speech)*u*u + .021*u;
        m.y -= speech * (.048+.112*amplitude) * (1.-u*u) * sin(11.*u+phase);
        float mouth = mark(m,vec2(span, .039 + .012*joy + .01*amplitude + .21*pixel));
        float cheek = mark(p - vec2(.528,-.146), vec2(.048,.022));
        vec4 glyph = light(d, pixel, 1.);
        vec4 accents = light(min(b,mouth), pixel, 1.-quiet);
        if (accents.a > glyph.a) glyph = accents;
        glyph.a = max(glyph.a,light(cheek,pixel,(.46+.4*joy)*(1.-quiet)).a);
        gl_FragColor = vec4(glyph.rgb, glyph.a*strength);
        #include <colorspace_fragment>
      }`,
  });
  return { strokes: new Mesh(cap, material), uniforms };
}

export function visage(): Candidate {
  const root = new Group(),
    dial = new Group(),
    hand = new Group(),
    hoop = new Group();
  root.add(dial);
  dial.add(hoop, hand);
  const brass = finish(TONE.brass, 0.28, 0.78, TONE.bronze, 0.06);
  const gold = finish(TONE.gilt, 0.21, 0.69, TONE.brass, 0.14);
  const bronze = finish(TONE.bronze, 0.32, 0.65);
  const enamel = finish(TONE.graphite, 0.3, 0.48);
  const lamp = new MeshBasicMaterial({ color: TONE.light, toneMapped: false });
  const amber = new Color(TONE.amber),
    light = new Color(TONE.light),
    mint = new Color(TONE.mint);
  const jewel = finish(TONE.gilt, 0.19, 0.35, TONE.light, 0.54);
  const { strokes, uniforms: ink } = calligraphy();
  dial.add(strokes);

  // A low convex smoked crystal, a rolled bezel and a ventilated back with a sunburst grille.
  const glass = finish(TONE.ink, 0.34, 0.49, TONE.ink, 0.42);
  dial.add(
    new Mesh(
      turned([
        [0, -0.023],
        [0.172, -0.023],
        [0.193, -0.014],
        [0.199, 0],
        [0.197, 0.012],
        [0.182, 0.023],
        [0.145, 0.035],
        [0.103, 0.044],
        [0.06, 0.05],
        [0.026, 0.052],
        [0, 0.0525],
      ]),
      glass,
    ),
  );
  const bezel = [
    turned([
      [0.181, -0.023],
      [0.188, -0.029],
      [0.198, -0.03],
      [0.204, -0.025],
      [0.205, -0.018],
      [0.205, 0.009],
      [0.201, 0.016],
      [0.195, 0.019],
      [0.191, 0.017],
      [0.19, 0.009],
      [0.181, -0.023],
    ]),
  ];
  const grille: BufferGeometry[] = [
    new TorusGeometry(0.166, 0.0028, 8, 96).translate(0, 0, -0.025),
    turned([
      [0, -0.049],
      [0.049, -0.048],
      [0.063, -0.039],
      [0.064, -0.021],
      [0, -0.021],
    ]),
  ];
  for (let i = 0; i < 32; i++) {
    grille.push(
      new SphereGeometry(1, 12, 8)
        .scale(0.0055, 0.065, 0.0035)
        .translate(0, 0.112, -0.026)
        .rotateZ((i * turn) / 32),
    );
  }
  mount(dial, brass, bezel);
  mount(dial, gold, grille);
  dial.add(new Mesh(new TorusGeometry(0.193, 0.0019, 8, 128).translate(0, 0, 0.019), lamp));
  dial.add(new Mesh(new TorusGeometry(0.041, 0.0022, 8, 64).translate(0, 0, -0.049), lamp));

  // The escapement lives in the air gap. Every fourth interval carries a longer gold tooth.
  const teeth: BufferGeometry[] = [new TorusGeometry(0.215, 0.003, 8, 128)];
  for (let i = 0; i < 48; i++) {
    const major = i % 4 === 0;
    teeth.push(
      new BoxGeometry(major ? 0.006 : 0.0025, major ? 0.017 : 0.009, 0.004)
        .translate(0, 0.215, 0)
        .rotateZ((turn * i) / 48),
    );
  }
  mount(hand, gold, teeth);
  const pointers: BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    pointers.push(new SphereGeometry(0.007, 16, 10).translate(0, 0.215, 0.006).rotateZ((i * turn) / 3));
  }
  mount(hand, lamp, pointers);

  // Each half is independently hinged. Lathe around Z, from six o'clock to twelve.
  const jaws = [new Group(), new Group()];
  const halo = new ShaderMaterial({
    uniforms: { light: { value: light.clone() }, mint: { value: mint }, sweep: { value: -1 }, level: { value: 1 } },
    side: DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 radial;
      void main(){
        radial = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 radial;
      uniform vec3 light, mint;
      uniform float sweep, level;
      void main(){
        float angle = atan(radial.x, radial.y) / 6.2831853 + .5;
        float flash = smoothstep(.0,.23, .23-abs(sweep-angle));
        gl_FragColor = vec4(mix(light*level,mint*1.4,flash),1.);
        #include <colorspace_fragment>
      }`,
  });
  for (let j = 0; j < 2; j++) {
    const jaw = jaws[j];
    hoop.add(jaw);
    const cast = [
      turned(
        [
          [0.229, -0.024],
          [0.235, -0.03],
          [0.268, -0.03],
          [0.277, -0.023],
          [0.278, -0.018],
          [0.278, 0.018],
          [0.276, 0.024],
          [0.272, 0.029],
          [0.267, 0.029],
          [0.263, 0.024],
          [0.243, 0.024],
          [0.24, 0.029],
          [0.233, 0.029],
          [0.228, 0.023],
          [0.227, 0.016],
          [0.227, -0.02],
          [0.229, -0.024],
        ],
        true,
      ),
    ];
    const inlay = [
      turned(
        [
          [0.264, 0.024],
          [0.263, 0.025],
          [0.242, 0.025],
          [0.241, 0.024],
        ],
        true,
      ),
      turned(
        [
          [0.279, -0.01],
          [0.279, 0.01],
        ],
        true,
      ),
    ];
    const bright: BufferGeometry[] = [
      turned(
        [
          [0.275, 0.025],
          [0.272, 0.03],
          [0.268, 0.03],
          [0.266, 0.028],
        ],
        true,
      ),
      turned(
        [
          [0.242, 0.029],
          [0.239, 0.031],
          [0.234, 0.031],
          [0.23, 0.027],
        ],
        true,
      ),
      turned(
        [
          [0.277, -0.021],
          [0.271, -0.027],
          [0.267, -0.031],
          [0.261, -0.031],
        ],
        true,
      ),
    ];
    const stones: BufferGeometry[] = [];
    for (let i = 1; i < 60; i++) {
      const a = (i * PI) / 60;
      if (i % 15 === 0) {
        bright.push(new SphereGeometry(1, 20, 12).scale(0.014, 0.014, 0.008).translate(0, -0.253, 0.028).rotateZ(a));
        stones.push(new SphereGeometry(0.0085, 16, 10).translate(0, -0.253, 0.034).rotateZ(a));
      } else {
        bright.push(
          new BoxGeometry(i % 5 ? 0.0018 : 0.004, i % 5 ? 0.008 : 0.015, 0.0016).translate(0, -0.251, 0.025).rotateZ(a),
        );
      }
    }
    for (const s of [-1, 1]) {
      bright.push(new BoxGeometry(0.009, 0.048, 0.054).translate(0.004, s * 0.252, 0));
      stones.push(new SphereGeometry(0.006, 16, 8).translate(0.006, s * 0.252, 0.028));
    }
    for (const [material, parts] of [
      [brass, cast],
      [enamel, inlay],
      [gold, bright],
      [jewel, stones],
      [
        halo,
        [
          turned(
            [
              [0.226, -0.014],
              [0.226, 0.02],
              [0.231, 0.029],
              [0.234, 0.0315],
            ],
            true,
          ),
          turned(
            [
              [0.28, -0.003],
              [0.28, 0.003],
            ],
            true,
          ),
        ],
      ],
    ] as [Material, BufferGeometry[]][]) {
      if (j) for (const part of parts) part.rotateZ(PI);
      mount(jaw, material, parts);
    }
  }
  const flares = [glow(TONE.amber, 0.2), glow(TONE.amber, 0.2)];
  for (const s of [-1, 1]) {
    const flare = flares[s > 0 ? 0 : 1];
    flare.position.set(0, s * 0.264, 0.059);
    hoop.add(flare);
    const pin = new Mesh(new OctahedronGeometry(1), bronze);
    pin.scale.set(0.021, 0.035, 0.019);
    pin.position.set(0, s * 0.264, 0.031);
    hoop.add(pin);
    const gem = new Mesh(new OctahedronGeometry(1), lamp);
    gem.scale.set(0.011, 0.023, 0.009);
    gem.position.set(0, s * 0.264, 0.045);
    hoop.add(gem);
  }
  const gleam = glow(TONE.light, 0.78);
  gleam.position.z = -0.065;
  dial.add(gleam);
  const attention = new Spring(0, 110, 16),
    yaw = new Follow(),
    pitch = new Follow();
  let phase = 0,
    lastBeat = 0,
    returning = false;
  return {
    root,
    update(frame) {
      const { weight: w, reduced, night, presence, look, travel } = frame;
      const t = reduced ? 0 : frame.time,
        dt = reduced ? 0 : frame.dt;
      const beat = reduced ? 0 : frame.beat;
      const { listening, thinking, speaking, approved, unbound } = w;
      const ask = w['needs-you'],
        awake = 1 - unbound,
        v = reduced ? 0.55 * speaking : frame.voice;
      const pulse = ask * (0.5 + 0.5 * sin(t * 4.4)),
        lift = attention.to(listening + beat * 0.31, dt);
      const x = yaw.to(look.yaw, dt),
        y = pitch.to(look.pitch, dt);
      const drift = reduced ? 0 : Math.tanh(travel.x);
      const forward = reduced ? 0 : Math.tanh(travel.z);
      root.visible = presence > 0.001;
      dial.scale.setScalar(presence * (1 + 0.04 * beat));
      dial.position.set(
        -0.035 * drift,
        1.3 + 0.024 * sin(t * 1.76) * awake - 0.1 * unbound + 0.036 * beat + 0.017 * v,
        0.073 * ask + 0.04 * lift - 0.039 * forward,
      );
      dial.rotation.set(
        -0.82 * y + 0.31 * unbound - 0.12 * thinking + 0.096 * beat * approved + 0.12 * forward,
        0.8 * x - 0.23 * lift + 0.096 * thinking + 0.14 * drift,
        0.026 * sin(1.4 * t) * awake + 0.31 * lift - 0.19 * thinking - 0.16 * drift + 0.082 * approved,
        'YXZ',
      );
      if (!reduced) {
        const rate = awake * (0.11 + 0.56 * thinking + 0.19 * speaking);
        phase = dt > 0 ? phase + dt * rate : t * rate;
      }
      const tick = reduced ? 0 : phase;
      hand.rotation.z = -tick + 0.096 * thinking * sin(tick * 12) - beat * 0.46;
      hoop.rotation.z = 0.17 * sin(tick * 1.5) + 0.11 * beat;
      const open = 0.004 + ask * (0.052 + 0.013 * pulse) + 0.075 * (1 - presence);
      jaws[0].position.x = open;
      jaws[1].position.x = -open;
      jaws[0].rotation.y = -0.33 * ask;
      jaws[1].rotation.y = 0.33 * ask;
      ink.gaze.value.set(0.2 * x + 0.07 * thinking + 0.064 * lift, 0.18 * y + 0.09 * thinking);
      ink.blink.value = reduced ? 0 : Math.max(0, 1 - Math.abs(((t + 0.76) % 4.13) - 0.122) / 0.122) ** 2;
      ink.lift.value = lift;
      ink.muse.value = thinking;
      ink.joy.value = approved;
      ink.ask.value = ask;
      ink.quiet.value = unbound;
      ink.speech.value = speaking;
      ink.amplitude.value = v;
      ink.phase.value = t * 9;
      ink.strength.value = presence * (1 - 0.67 * unbound);
      ink.ink.value.copy(light).lerp(amber, ask);
      if (beat > lastBeat) returning = false;
      if (beat < lastBeat) returning = true;
      lastBeat = beat;
      const progress = Math.asin(Math.sqrt(beat)) / PI;
      halo.uniforms.sweep.value =
        approved > 0.25 && beat > 0 ? (returning ? 1 - progress : progress) * 1.46 - 0.23 : -1;
      halo.uniforms.level.value = (0.58 + 0.44 * night + 1.4 * pulse) * (1 - 0.89 * unbound);
      halo.uniforms.light.value.copy(ink.ink.value);
      lamp.color.copy(ink.ink.value).multiplyScalar((0.77 + 0.4 * night + 0.58 * pulse) * (1 - 0.91 * unbound));
      jewel.emissiveIntensity = (0.19 + 0.27 * night + 1.4 * pulse) * awake;
      flares[0].material.opacity = flares[1].material.opacity = presence * (0.12 * awake + 0.83 * pulse + 0.4 * beat);
      gleam.material.opacity = (0.22 + 0.31 * night + 0.4 * pulse + 0.39 * beat + 0.15 * v) * awake * presence;
    },
  };
}
