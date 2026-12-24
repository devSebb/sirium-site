import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { look } from '../../tokens';
import { Atlas, Lit, type V3 } from '../bake/Lit';
import { BakedLook } from '../look/baked';
import { Lightmap } from '../look/Lightmap';
import type { LookRig } from '../look/LookRig';
import { Probe } from '../look/Probe';
import { PLAN, type Building } from './Building';
import { Display, TRADING } from './Displays';

/**
 * The trading room, taken as far as the browser goes.
 *
 * The same room as the sketch: one board on the back wall, one on each side, a
 * long desk, two stools. What changes is how it is lit and what it is made of.
 * Its light is worked out ahead of time from the things that really give light
 * here (the coffers overhead, the paired slits, the screens, the day through the
 * arch), with every bounce and every soft shadow, and its polished surfaces
 * reflect the room they are in.
 */
const { arcade, bay, hall, wall } = PLAN;
const C = arcade.rooms[0];
const N = C + arcade.inside;
const S = C - arcade.inside;
const B = bay.west;
const F = hall.west - wall;
const H = hall.west;
/** The new surfaces sit this far inside the sketch's, which stay behind them. */
const E = 0.004;
/** The underside of the coffer beams, and the ceiling they hang from. */
const SOFFIT = 3.8;
const TOP = bay.height;
/** The coffer field: a margin round the room, then cells of 1.05 m between beams 0.15 m wide. */
const MARGIN = 0.375;
const CELL = 1.05;
const PITCH = 1.2;

/** The groups of lights the bake keeps apart, so the hour can mix them. */
export const LIGHT_GROUPS = ['coffers', 'slits', 'screens', 'day'] as const;

/** Something in the room that gives light: a rectangle, facing along eu × ev. */
export interface Emitter {
  o: V3;
  eu: V3;
  ev: V3;
  group: number;
  /** How bright, against the others in its group. */
  level: number;
  /** What it gives back of the light that reaches it. */
  albedo: V3;
  /** A screen's light follows its picture. */
  picture?: HTMLCanvasElement;
}

const linear = (hex: string): V3 => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};

/** A flat rectangle with nothing baked on it: a light, or a screen. */
function rectangle(o: V3, eu: V3, ev: V3): BufferGeometry {
  const corners = [o, [o[0] + eu[0], o[1] + eu[1], o[2] + eu[2]], [o[0] + eu[0] + ev[0], o[1] + eu[1] + ev[1], o[2] + eu[2] + ev[2]], [o[0] + ev[0], o[1] + ev[1], o[2] + ev[2]]];
  const n = new Vector3(...eu).cross(new Vector3(...ev)).normalize();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(corners.flat(), 3));
  geometry.setAttribute('normal', new Float32BufferAttribute([0, 1, 2, 3].flatMap(() => [n.x, n.y, n.z]), 3));
  geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
}

/** Walnut, drawn once: long grain, a few broad figures, pores. Light, so the token colour tints it. */
function walnutTexture(): CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  let seed = 91;
  const random = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  c.fillStyle = '#e4e4e4';
  c.fillRect(0, 0, w, h);
  // Broad figure: slow bands of lighter and darker wood.
  for (let i = 0; i < 16; i++) {
    const y = random() * h;
    const half = 18 + random() * 60;
    const tone = random() > 0.5 ? '255,255,255' : '70,60,52';
    for (const oy of [-h, 0, h]) {
      const g = c.createLinearGradient(0, y + oy - half, 0, y + oy + half);
      g.addColorStop(0, `rgba(${tone},0)`);
      g.addColorStop(0.5, `rgba(${tone},${0.08 + random() * 0.1})`);
      g.addColorStop(1, `rgba(${tone},0)`);
      c.fillStyle = g;
      c.fillRect(0, y + oy - half, w, half * 2);
    }
  }
  // The grain: many fine lines along the length, each wandering a little, each meeting itself at the seam.
  for (let i = 0; i < 520; i++) {
    const y = random() * h;
    const sway = 1 + random() * 5;
    const turns = 1 + Math.floor(random() * 3);
    const phase = random() * Math.PI * 2;
    c.strokeStyle = random() > 0.3 ? `rgba(48,38,30,${0.05 + random() * 0.14})` : `rgba(255,250,240,${0.04 + random() * 0.08})`;
    c.lineWidth = 0.5 + random() * 1.6;
    for (const oy of [-h, 0, h]) {
      c.beginPath();
      for (let x = 0; x <= w; x += 16) {
        const yy = y + oy + Math.sin((x / w) * Math.PI * 2 * turns + phase) * sway;
        if (x === 0) c.moveTo(x, yy);
        else c.lineTo(x, yy);
      }
      c.stroke();
    }
  }
  // Pores.
  for (let i = 0; i < 5200; i++) {
    c.fillStyle = `rgba(36,28,22,${0.08 + random() * 0.16})`;
    c.fillRect(random() * w, random() * h, 3 + random() * 9, 0.7 + random() * 0.6);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  // One tile is 1.6 m along the grain and 0.4 m across it.
  texture.repeat.set(1 / 1.6, 1 / 0.4);
  texture.anisotropy = 8;
  return texture;
}

export class TradingRoom {
  readonly group = new Group();
  /** The boards, so their pictures can be drawn again when the faces have loaded. */
  readonly displays: Display[] = [];
  /** For the bake: the sheet every face has a place on, the faces, and the lights. */
  readonly atlas = new Atlas(1024, 512);
  readonly surfaces: { geometry: BufferGeometry; albedo: V3 }[] = [];
  readonly emitters: Emitter[] = [];
  readonly lightmap: Lightmap;

  private readonly furniture = new Group();
  private readonly baked: BakedLook;
  private readonly probe: Probe;
  private readonly glass: MeshStandardMaterial[] = [];
  private readonly slit = new MeshBasicMaterial();
  private readonly weights = LIGHT_GROUPS.map(() => new Color());
  private readonly plain = new Color();
  private mixed = false;
  private pictured = false;
  private picturedAt = 0;
  private mass = 1;

  /** `changed` is called when the room has something new to show and needs a frame drawn. */
  constructor(rig: LookRig, building: Building, changed: () => void) {
    const atlas = this.atlas;
    this.lightmap = new Lightmap('trading', LIGHT_GROUPS, atlas.width, atlas.height);
    this.baked = new BakedLook(this.lightmap.texture);
    this.baked.uniforms.uBakedMin.value.set(B, 0, S);
    this.baked.uniforms.uBakedMax.value.set(F, TOP, N);
    const middle = new Vector3((B + F) / 2, 1.7, C);
    this.baked.uniforms.uBakedProbe.value.copy(middle);
    this.probe = new Probe(middle);

    // Surfaces, by what they are made of. Each knows how much light it gives back, for the bounce.
    const walls = new Lit(atlas, linear(look.day.concreteWall));
    const floor = new Lit(atlas, linear(look.day.concreteFloor));
    const frames = new Lit(atlas, linear(look.day.frame));
    const walnut = new Lit(atlas, linear(look.day.walnut));
    const brass = new Lit(atlas, linear(look.day.inlayBrass).map((v) => v * 0.6) as V3);
    const felt = new Lit(atlas, linear(look.day.felt));
    const deep = F - B;
    const wide = N - S;

    // ---------- The shell ----------
    walls.quad([B + E, 0, N], [0, 0, -wide], [0, SOFFIT, 0], 28);
    walls.quad([F, 0, N - E], [-deep, 0, 0], [0, SOFFIT, 0], 28);
    walls.quad([B, 0, S + E], [deep, 0, 0], [0, SOFFIT, 0], 28);
    // The wall you came through, from inside: one face, with the arch cut out of it.
    const radius = arcade.halfWidth - E;
    const left = C - radius - S;
    const right = C + radius - S;
    const inner: [number, number][] = [[0, 0], [left, 0], [left, arcade.spring]];
    for (let i = 1; i < 40; i++) {
      const a = Math.PI * (1 - i / 40);
      inner.push([C - S + radius * Math.cos(a), arcade.spring + radius * Math.sin(a)]);
    }
    inner.push([right, arcade.spring], [right, 0], [wide, 0], [wide, SOFFIT], [0, SOFFIT]);
    walls.shape([F - E, 0, S], [0, 0, 1], [0, 1, 0], inner, [], 28);
    // The inside of the arch itself.
    const reveal: { p: V3; n: V3 }[] = [{ p: [F - E, 0, C - radius], n: [0, 0, 1] }];
    for (let i = 0; i <= 40; i++) {
      const a = Math.PI * (1 - i / 40);
      reveal.push({ p: [F - E, arcade.spring + radius * Math.sin(a), C + radius * Math.cos(a)], n: [0, -Math.sin(a), -Math.cos(a)] });
    }
    reveal.push({ p: [F - E, 0, C + radius], n: [0, 0, -1] });
    walls.strip(reveal, [H - F + E, 0, 0], 28);

    // The ceiling: a margin, then coffers. Every cell is a panel of light.
    const x0 = B + MARGIN;
    const x1 = F - MARGIN;
    const z0 = S + MARGIN;
    const z1 = N - MARGIN;
    const drop = TOP - SOFFIT;
    walls.quad([B, SOFFIT, S], [MARGIN, 0, 0], [0, 0, wide], 20);
    walls.quad([x1, SOFFIT, S], [MARGIN, 0, 0], [0, 0, wide], 20);
    walls.quad([x0, SOFFIT, S], [x1 - x0, 0, 0], [0, 0, MARGIN], 20);
    walls.quad([x0, SOFFIT, z1], [x1 - x0, 0, 0], [0, 0, MARGIN], 20);
    walls.quad([x0, SOFFIT, z1], [0, 0, z0 - z1], [0, drop, 0], 20);
    walls.quad([x1, SOFFIT, z0], [0, 0, z1 - z0], [0, drop, 0], 20);
    walls.quad([x0, SOFFIT, z0], [x1 - x0, 0, 0], [0, drop, 0], 20);
    walls.quad([x1, SOFFIT, z1], [x0 - x1, 0, 0], [0, drop, 0], 20);
    const beam = PITCH - CELL;
    for (let j = 1; j < 3; j++) {
      const z = z0 + j * PITCH - beam;
      walls.box(x0, x1, SOFFIT, TOP, z, z + beam, 20, { skip: 'uew' });
    }
    for (let i = 1; i < 4; i++) {
      const x = x0 + i * PITCH - beam;
      for (let j = 0; j < 3; j++) walls.box(x, x + beam, SOFFIT, TOP, z0 + j * PITCH, z0 + j * PITCH + CELL, 20, { skip: 'uns' });
    }
    const panels: BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) {
        panels.push(this.emit({ o: [x0 + i * PITCH, TOP - 0.01, z0 + j * PITCH], eu: [CELL, 0, 0], ev: [0, 0, CELL], group: 0, level: 1, albedo: [0.7, 0.7, 0.7] }));
      }
    }

    // The floor, and the threshold under the arch.
    const ground = floor.quad([B, E, N], [deep, 0, 0], [0, 0, -wide], 48);
    const sill = floor.quad([F, E, C + radius], [H - F, 0, 0], [0, 0, -2 * radius], 48);
    // Brass from the arch to the board, meeting the hall's own line, and a strip across the threshold.
    const lift = E + 0.0015;
    brass.on(ground, [B + 0.5, lift, C + 0.015], [F - B - 0.5, 0, 0], [0, 0, -0.03]);
    brass.on(sill, [F, lift, C + 0.015], [H - F - 0.03, 0, 0], [0, 0, -0.03]);
    brass.on(sill, [H - 0.03, lift, C + radius], [0.03, 0, 0], [0, 0, -2 * radius]);
    const lines: BufferGeometry[] = [rectangle([B + 0.5, lift, C + 0.03], [H - 0.03 - B - 0.5, 0, 0], [0, 0, -0.008])];

    // ---------- The boards ----------
    const sideX = B + 2.25;
    frames.box(B + E, B + 0.06, 0.96, 3.24, C - 1.98, C + 1.98, 40, { skip: 'w', bevel: 0.006 });
    frames.box(sideX - 1.26, sideX + 1.26, 1.14, 3.06, N - 0.06, N - E, 40, { skip: 'n', bevel: 0.006 });
    frames.box(sideX - 1.26, sideX + 1.26, 1.14, 3.06, S + E, S + 0.06, 40, { skip: 's', bevel: 0.006 });
    const screens: [Display, V3, V3, V3][] = [
      [new Display(TRADING.main[0], 'working', 3.84, 1280, 720, 1.25, TRADING.main[1]), [B + 0.07, 1.02, C + 1.92], [0, 0, -3.84], [0, 2.16, 0]],
      [new Display(TRADING.north[0], 'working', 2.4, 960, 720, 1, TRADING.north[1]), [sideX + 1.2, 1.2, N - 0.07], [-2.4, 0, 0], [0, 1.8, 0]],
      [new Display(TRADING.south[0], 'working', 2.4, 960, 720, 1, TRADING.south[1]), [sideX - 1.2, 1.2, S + 0.07], [2.4, 0, 0], [0, 1.8, 0]],
    ];
    for (const [display, o, eu, ev] of screens) {
      this.displays.push(display);
      // A screen is dark glass that glows with its picture and mirrors the room a little.
      const material = this.baked.add(
        new MeshStandardMaterial({ color: '#0a0a0b', roughness: 0.2, emissive: '#ffffff', emissiveMap: display.map, toneMapped: false }),
        false,
      );
      this.glass.push(material);
      this.group.add(new Mesh(this.emit({ o, eu, ev, group: 2, level: 1, albedo: [0.03, 0.03, 0.03], picture: display.sheet }), material));
    }

    // ---------- The paired slits ----------
    // One pair in each back corner, on the side walls: their light rakes across the wall the main board hangs on.
    const slits: BufferGeometry[] = [];
    for (const offset of [-0.13, 0.13]) {
      const x = B + 0.45 + offset;
      slits.push(
        this.emit({ o: [x + 0.04, 0.45, N - E - 0.002], eu: [-0.08, 0, 0], ev: [0, 3.0, 0], group: 1, level: 1, albedo: [0.6, 0.6, 0.6] }),
        this.emit({ o: [x - 0.04, 0.45, S + E + 0.002], eu: [0.08, 0, 0], ev: [0, 3.0, 0], group: 1, level: 1, albedo: [0.6, 0.6, 0.6] }),
      );
    }

    // ---------- The desk and its stools ----------
    const dx0 = B + 2.5;
    const dx1 = B + 3.3;
    walnut.box(dx0, dx1, 0.7, 0.75, C - 1.3, C + 1.3, 80, { bevel: 0.005, turn: true });
    walnut.box(dx0 + 0.05, dx1 - 0.05, E, 0.7, C - 1.3, C - 1.24, 56, { bevel: 0.004, skip: 'd', turn: true });
    walnut.box(dx0 + 0.05, dx1 - 0.05, E, 0.7, C + 1.24, C + 1.3, 56, { bevel: 0.004, skip: 'd', turn: true });
    // The line of light along its edge.
    lines.push(this.emit({ o: [dx1 + 0.001, 0.715, C + 1.22], eu: [0, 0, -2.44], ev: [0, 0.02, 0], group: 1, level: 2, albedo: [0.6, 0.6, 0.6] }));
    for (const z of [C - 0.62, C + 0.62]) {
      const x = dx1 + 0.5;
      brass.lathe(x, z, [[0.17, E], [0.17, 0.01], [0.165, 0.015], [0.022, 0.017]], 48);
      brass.lathe(x, z, [[0.022, 0.017], [0.022, 0.42]], 48, { segments: 24 });
      walnut.lathe(x, z, [[0, 0.42], [0.2, 0.42], [0.2, 0.444], [0.195, 0.45], [0, 0.45]], 72);
      felt.lathe(x, z, [[0.186, 0.45], [0.192, 0.462], [0.192, 0.48], [0.182, 0.494], [0.15, 0.5], [0, 0.503]], 72, { smooth: true });
    }

    // The way out, for the bake: day comes in through the arch.
    this.emit({ o: [H - 0.001, 0, C - radius], eu: [0, 0, 2 * radius], ev: [0, SOFFIT, 0], group: 3, level: 1, albedo: [0, 0, 0] });

    // ---------- Materials ----------
    const finishes = building.finishes;
    const concrete = this.baked.add(new MeshStandardMaterial({ map: finishes.concrete.map, color: look.day.concreteWall, roughness: 0.9 }));
    // A sealed, polished floor: it mirrors the room, more where the slab is smoother.
    const polished = this.baked.add(
      new MeshPhysicalMaterial({
        map: finishes.floor.map,
        color: look.day.concreteFloor,
        roughness: 0.62,
        roughnessMap: finishes.floor.map,
        clearcoat: 1,
        clearcoatRoughness: 0.09,
      }),
    );
    const dark = this.baked.add(new MeshStandardMaterial({ color: look.day.frame, roughness: 0.5 }));
    const wood = this.baked.add(
      new MeshPhysicalMaterial({ map: walnutTexture(), color: look.day.walnut, roughness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.28 }),
    );
    const metal = this.baked.add(new MeshStandardMaterial({ color: look.day.inlayBrass, roughness: 0.3, metalness: 1 }));
    const cloth = this.baked.add(new MeshStandardMaterial({ color: look.day.felt, roughness: 1 }));
    const panel = new MeshBasicMaterial();
    const panelTone = rig.bind(new Color(), (r) => r.cofferPanel);
    rig.level({ day: 1.5, dusk: 1.25, night: 0.55 }, (v) => panel.color.copy(panelTone).multiplyScalar(v));
    const slitTone = rig.bind(new Color(), (r) => r.slitLight);
    rig.level({ day: 1.2, dusk: 1.6, night: 1.5 }, (v) => this.slit.color.copy(slitTone).multiplyScalar(v));
    building.addMass(concrete, polished, dark, wood, metal, cloth, panel);

    const shell: [Lit, MeshStandardMaterial, boolean][] = [
      [walls, concrete, false],
      [floor, polished, false],
      [frames, dark, false],
      [walnut, wood, true],
      [brass, metal, true],
      [felt, cloth, true],
    ];
    for (const [lit, material, movable] of shell) {
      const geometry = lit.geometry();
      this.surfaces.push({ geometry, albedo: lit.albedo });
      (movable ? this.furniture : this.group).add(new Mesh(geometry, material));
    }
    this.group.add(
      new Mesh(mergeGeometries(panels), panel),
      new Mesh(mergeGeometries(slits), this.slit),
      new Mesh(mergeGeometries(lines), finishes.light),
      this.furniture,
    );

    // ---------- The hour ----------
    // Each group of lights has a colour and a strength for day, dusk and night; the room's light is their sum.
    // The strengths are set against the colours the design gives the walls for each hour, measured on the bake:
    // of one unit, the wall behind the board takes 0.16 from the coffers, 0.16 from the day, 0.04 from the slits,
    // and a side wall 0.28, 0.29 and 0.02. Day comes out at the wall's own colour; dusk and night are kept lower
    // than the design's flat figure, so that the slits and the screens have something to be seen against.
    // A lamp's own colour is stronger than the light it throws on a wall, so each is drawn part of the way to white.
    type Levels = { day: number; dusk: number; night: number };
    const white = new Color(1, 1, 1);
    const mix = (index: number, tone: Color, pale: Levels, strength: Levels): void => {
      let whiteness = 0;
      rig.level(pale, (v) => (whiteness = v));
      rig.level(strength, (v) => {
        this.weights[index].copy(tone).lerp(white, whiteness).multiplyScalar(v);
        this.mixed = false;
      });
    };
    mix(0, panelTone, { day: 0.8, dusk: 0.5, night: 0.35 }, { day: 5, dusk: 3.6, night: 0.9 });
    mix(1, slitTone, { day: 0.7, dusk: 0.45, night: 0.55 }, { day: 10, dusk: 22, night: 9 });
    mix(2, white, { day: 1, dusk: 1, night: 1 }, { day: 6, dusk: 9, night: 12 });
    mix(3, rig.bind(new Color(), (r) => r.sky.horizon), { day: 0.8, dusk: 0.5, night: 0.3 }, { day: 4, dusk: 1.6, night: 0.4 });
    // Until the bake has loaded, an even light of the same strength.
    rig.level({ day: 2.8, dusk: 2.2, night: 0.65 }, (v) => {
      this.plain.setScalar(v);
      this.mixed = false;
    });
    // Shadowed places lose their reflections; how dark counts as shadowed follows the hour.
    rig.level({ day: 0.7, dusk: 0.9, night: 3 }, (v) => (this.baked.uniforms.uBakedShade.value = v));

    void this.lightmap.load(atlas.signature()).then(() => {
      this.mixed = false;
      changed();
    });
  }

  /** Draws the boards again, for when the faces have loaded. */
  draw(): void {
    for (const display of this.displays) display.draw();
    this.pictured = false;
  }

  /** Whether the room's light or its reflections are waiting to be brought up to date. */
  get stale(): boolean {
    return !this.mixed || !this.pictured;
  }

  /**
   * Brings the room's light up to the hour, and its reflections up to its light.
   * `moving` is what must stay out of the reflections; `near` is whether the walk is at this room,
   * since the picture its reflections come from is only worth taking then. Returns true while there is more to do.
   */
  update(renderer: WebGLRenderer, scene: Scene, moving: Object3D[], time: number, mass: number, near: boolean): boolean {
    if (mass !== this.mass) {
      this.mass = mass;
      const solid = mass > 0.999;
      // In the glasses the light stays, drawn low.
      const lines = 0.22 + 0.78 * mass;
      for (const material of [...this.glass, this.slit]) {
        material.transparent = !solid;
        material.opacity = lines;
      }
    }
    if (!this.mixed) {
      this.lightmap.mix(renderer, this.weights, this.plain);
      this.mixed = true;
      this.pictured = false;
    }
    if (!this.pictured && near && mass > 0.5) {
      // A fresh picture costs a few frames' work, so while the light is easing take one only now and then.
      if (time - this.picturedAt < 0.25) return true;
      this.baked.setEnvironment(this.probe.capture(renderer, scene, [this.furniture, ...moving]));
      this.pictured = true;
      this.picturedAt = time;
    }
    return false;
  }

  private emit(emitter: Emitter): BufferGeometry {
    this.emitters.push(emitter);
    return rectangle(emitter.o, emitter.eu, emitter.ev);
  }
}
