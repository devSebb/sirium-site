import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  type Material,
} from 'three';
import { approach, clamp, smoothstep } from '../../math';
import { adrian } from './Adrian';
import { luca } from './Luca';
import { cael } from './Cael';
import { tailor } from './Tailoring';
import { Relay } from './Relay';

export const cast = [
  {
    id: 'adrian',
    name: 'Adrian',
    make: adrian,
    role: 'The confidant',
    description:
      'A measured nod, then his full attention. He knows what he can handle quietly and what needs your word.',
    quote: 'I’ve kept your morning clear. There’s just one decision before we ship.',
    light: '#85634a',
    angle: 0.36,
    motion: { pace: 1, tilt: -0.052, lean: 0.041, nod: 0.116, bow: 0.034, smile: 0.86 },
  },
  {
    id: 'luca',
    name: 'Luca',
    make: luca,
    role: 'The partner',
    description: 'He leans in as you speak, then turns to the work beside you. An easy presence for a long afternoon.',
    quote: 'I saved both versions. Want to see what changed since yesterday?',
    light: '#55675d',
    angle: -0.33,
    motion: { pace: 0.88, tilt: -0.092, lean: 0.067, nod: 0.081, bow: 0.024, smile: 0.98 },
  },
  {
    id: 'cael',
    name: 'Cael',
    make: cael,
    role: 'The envoy',
    description: 'A slight bow and a moment of stillness. The bronze clasp and folded sash echo the arches of Sirium.',
    quote: 'The team is ready. I’ll wait for your word.',
    light: '#625b66',
    angle: -0.43,
    motion: { pace: 1.14, tilt: 0.039, lean: 0.032, nod: 0.089, bow: 0.086, smile: 0.82 },
  },
] as const;
export type Design = (typeof cast)[number];

function projection(model: Group, presence: { value: number }, cloth: boolean, inHall: boolean) {
  const done = new Set<Material>();
  model.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of materials as Material[]) {
      if (done.has(m)) continue;
      done.add(m);
      // Retain the face's own deformation shader, including eyelids and expression.
      const first = m.onBeforeCompile;
      const key = m.customProgramCacheKey();
      m.customProgramCacheKey = () => key + (cloth ? '_coat' : '_head') + (inHall ? '_hall' : '');
      m.onBeforeCompile = (program, renderer) => {
        first.call(m, program, renderer);
        program.uniforms.uPresence = presence;
        program.fragmentShader =
          'uniform float uPresence;\n' +
          program.fragmentShader.replace(
            /void main\s*\(\s*(void)?\s*\)\s*\{/,
            (entry) =>
              entry +
              `
          // Dither only during arrival. Opaque eyelids and pupils keep their depth order.
          float threshold=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          if (uPresence<threshold) discard;
        `,
          );
        // A projected figure supplies some of its own light. Preserve the hall's
        // colour and reflections without letting the low dusk sun flatten the eyes.
        if (inHall && 'isMeshStandardMaterial' in m) {
          program.fragmentShader = program.fragmentShader.replace(
            '#include <opaque_fragment>',
            `
            float portraitKey=max(dot(normal, normalize(vec3(-.58,.62,.65))),0.);
            float portraitEdge=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
            vec3 studioLight = diffuseColor.rgb * (vec3(.52,.54,.61) + vec3(.85,.8,.74)*portraitKey);
            studioLight+=vec3(.24,.165,.083)*portraitEdge+totalEmissiveRadiance;
            outgoingLight=mix(outgoingLight,studioLight,${cloth ? '.26' : '.56'}*(1.-metalnessFactor));
            #include <opaque_fragment>
          `,
          );
        }
        if (cloth) {
          program.vertexShader =
            'varying vec3 localSuit;\n' +
            program.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlocalSuit=position;');
          program.fragmentShader =
            'varying vec3 localSuit;\n' +
            program.fragmentShader.replace(
              '#include <opaque_fragment>',
              `
            float level=localSuit.y-.28*pow(abs(localSuit.x),1.65);
            float fade=smoothstep(-.567,-.386,level);
            if(fade<threshold) discard;
            float bands=pow(.5+.5*cos(localSuit.y*625.),8.);
            outgoingLight+=vec3(.37,.92,.78)*(.1+bands*.95)*(1.-smoothstep(-.522,-.317,level));
            #include <opaque_fragment>
          `,
            );
        }
      };
    }
  });
}

function lightPoint() {
  const core = new Group();
  const warm = new MeshBasicMaterial({ color: 0xffebc3 });
  const pearl = new Mesh(new SphereGeometry(0.04, 24, 18), warm);
  core.add(pearl);
  const lines = [-0.68, 0.68].map((a) => {
    const line = new Mesh(new TorusGeometry(0.091, 0.0026, 8, 80), warm);
    line.rotation.set(a, 0.45, 0);
    core.add(line);
    return line;
  });
  const paper = document.createElement('canvas');
  paper.width = paper.height = 96;
  const c = paper.getContext('2d')!;
  const grad = c.createRadialGradient(48, 48, 0, 48, 48, 48);
  for (const [i, p] of [1, 0.4, 0.14, 0.036, 0].entries()) grad.addColorStop(i / 4, 'rgba(255,255,255,' + p + ')');
  c.fillStyle = grad;
  c.fillRect(0, 0, 96, 96);
  const sprite = new Sprite(
    new SpriteMaterial({
      color: 0xffc580,
      map: new CanvasTexture(paper),
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  sprite.scale.setScalar(0.59);
  core.add(sprite);
  return { core, lines };
}

function threads() {
  const points = [];
  for (let i = 0; i < 480; i++) {
    const a = i * 2.399,
      u = (i * 0.13111) % 1;
    const x = Math.sin(a) * 0.303 * (0.33 + 0.67 * u);
    points.push(x, 0.795 + 0.33 * u + 0.13 * Math.abs(x), 0.111 * Math.cos(a) * (0.33 + 0.67 * u));
  }
  const particles = new BufferGeometry();
  particles.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  const dust = new Points(
    particles,
    new PointsMaterial({
      color: new Color(0x98ecd8),
      size: 0.0039,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  const rings = [0.212, 0.143, 0.077].map((r, i) => {
    const line = new Mesh(
      new TorusGeometry(r, 0.00165, 6, 92),
      new MeshBasicMaterial({ color: i === 1 ? 0xffdca7 : 0x9ae0c9, transparent: true, depthWrite: false }),
    );
    line.position.y = 0.91 - i * 0.062;
    line.rotation.x = Math.PI / 2;
    line.scale.y = 0.72;
    return line;
  });
  return { dust, rings };
}

export type Intent = 'rest' | 'call' | 'listen' | 'brief' | 'follow' | 'away';
export class Persona {
  readonly root = new Group();
  readonly relay = new Relay();
  private readonly portrait = new Group();
  private readonly cast;
  private readonly glow = lightPoint();
  private readonly hem = threads();
  private readonly amount = { value: 1 };
  private head = 0;
  private look = 0;
  private body = 0;
  private incline = 0;
  private warmth = 0.34;
  private bend = 0;
  private mode: Intent = 'rest';

  private clock = 0.35;
  private nod = 2;
  private lastAppearance = 1;
  private blinkAt: number;
  private pitch = 0;
  private lastBlink = -1;
  private lastSmile = -1;
  private lastGaze = -2;

  constructor(
    readonly design: Design,
    inHall = false,
  ) {
    this.blinkAt = 1.9 + (design.motion.pace - 1) * 4;
    this.cast = design.make();
    const clothes = tailor(design.id, this.cast.skin);
    this.cast.root.position.set(0, -0.032, 0.002);
    this.cast.root.scale.multiplyScalar(1.05);
    this.portrait.position.y = 1.523;
    this.portrait.add(clothes, this.cast.root);
    projection(this.cast.root, this.amount, false, inHall);
    projection(clothes, this.amount, true, inHall);
    this.glow.core.position.y = 1.28;
    this.root.add(this.portrait, this.glow.core, this.hem.dust, ...this.hem.rings);
    this.pose('rest', 0, 1, true);
  }

  acknowledge() {
    this.nod = 0;
  }

  /** The same response curve in the portrait studio and on the walk. */
  pose(intent: Intent, dt: number, appearance: number, snap = false, tracking = 0, targetPitch = 0) {
    const notice = intent !== this.mode;
    this.mode = intent;
    this.clock += dt;

    const t = this.clock;
    const isBrief = intent === 'brief',
      focused = intent === 'listen';
    const atEase = intent === 'away' || intent === 'rest';
    if (
      (notice && intent === 'call' && appearance > 0.98) ||
      (this.lastAppearance < 0.94 && appearance >= 0.94 && intent !== 'away')
    )
      this.acknowledge();
    this.nod = snap ? 2 : this.nod + dt;
    this.lastAppearance = appearance;
    const motion = this.design.motion;
    const nodTime = this.nod / motion.pace;
    const dip = smoothstep(0.095, 0.36, nodTime) - smoothstep(0.385, 0.84, nodTime);
    const bow = smoothstep(0.15, 0.46, nodTime) - smoothstep(0.5, 1.01, nodTime);
    const subtle = (v: number) => (snap ? 0 : v);
    // Mostly still between tasks. Briefly glance aside, then return to the user.
    const beat = t % 9.8;
    const glance = atEase ? subtle(0.113 * (smoothstep(4.1, 4.32, beat) - smoothstep(5.32, 5.76, beat))) : 0;
    const target =
      (isBrief ? -0.55 : focused ? 0.043 : intent === 'away' ? -0.31 : 0) + clamp(tracking, -0.35, 0.35) + glance;
    const move = (a: number, b: number, half: number) => (snap ? b : a + (b - a) * approach(dt, half * motion.pace));
    this.look = move(this.look, target, 0.059);
    this.head = move(this.head, target, 0.136);
    this.body = move(this.body, target * 0.48, 0.24);
    this.pitch = move(this.pitch, clamp(targetPitch + (isBrief ? 0.041 : 0), -0.16, 0.19), 0.16);
    this.incline = move(this.incline, focused ? motion.tilt : isBrief ? 0.028 : 0.009, 0.15);
    this.bend = move(this.bend, focused ? motion.lean : 0, 0.25);
    this.warmth = move(
      this.warmth,
      (focused ? 0.68 : intent === 'call' ? motion.smile : isBrief ? 0.41 : 0.56) + subtle(0.065 * Math.sin(0.87 * t)),
      0.24,
    );

    // Quiet breathing, one small acknowledgement, then stillness. No lip flapping.
    const breath = subtle(Math.sin(t * 1.31 - 0.16) + 0.27 * Math.sin(t * 2.62));
    this.portrait.position.set(0, 1.523 + 0.00265 * breath, this.bend);
    this.portrait.rotation.set(0.53 * this.bend + motion.bow * bow, this.body + 0.04, 0.005 * breath);
    const h = this.cast.root;
    h.rotation.order = 'YXZ';
    h.rotation.set(
      this.pitch + motion.nod * dip + subtle(0.01 * Math.sin(t * 1.7)),
      this.head - this.body - 0.04,
      this.incline + subtle(0.008 * Math.sin(t * 1.14)),
    );
    if (t > this.blinkAt + 0.205) this.blinkAt = t + 3.4 + 0.94 * Math.sin(this.blinkAt * 4.2);
    // Let the lids settle slightly as the chin drops.
    const blinkAge = t - this.blinkAt;
    const blink = snap ? 0 : Math.max(dip * 0.16, smoothstep(0, 0.073, blinkAge) - smoothstep(0.083, 0.203, blinkAge));
    const gaze = clamp((this.look - this.head) * 3.2 + this.head * 0.34 + subtle(0.038 * Math.sin(1.55 * t)), -1, 1);
    if (
      Math.abs(this.lastSmile - this.warmth) > 0.021 ||
      Math.abs(this.lastBlink - blink) > 0.007 ||
      Math.abs(this.lastGaze - gaze) > 0.021
    ) {
      this.cast.express(blink, this.warmth, gaze);
      this.lastSmile = this.warmth;
      this.lastBlink = blink;
      this.lastGaze = gaze;
    }

    this.amount.value = appearance;
    this.portrait.visible = appearance > 0.002;
    this.glow.core.visible = appearance < 0.995;
    this.glow.core.scale.setScalar(1 - appearance);
    this.glow.lines[0].rotation.y = 0.4 + t;
    this.glow.lines[1].rotation.y = 0.5 - t;
    this.hem.dust.material.opacity = appearance * 0.68;
    this.hem.dust.position.y = 0.011 * breath;
    this.hem.rings.forEach((ring, i) => (ring.material.opacity = appearance * (0.58 - 0.097 * i)));
  }
}

export interface Projection {
  root: Group;
  relay: Relay;
  pose(intent: Intent, dt: number, appearance: number, snap: boolean, tracking: number, pitch: number): void;
}
