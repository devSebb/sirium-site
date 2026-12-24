import { BoxGeometry, Color, Group, MeshBasicMaterial, MeshStandardMaterial, CylinderGeometry, TorusGeometry } from 'three';
import type { LookRig } from '../look/LookRig';
import type { Building } from './Building';
import { archWall, Batch, Kit, worldUV } from './kit';
import { Bounce, column, dial } from './Joinery';

/** Exterior envelopes, stepped quay and roof observatories, all measured from the occupied rooms. */
export class Acropolis {
  readonly group = new Group();
  private readonly exterior = new Group();
  private readonly armillary = new Group();

  constructor(rig: LookRig, building: Building) {
    const shell = new Kit(),
      k = new Kit(),
      glow = new Batch(),
      windows = new Batch(),
      glass = new Batch();
    const contact = new Bounce(rig);
    const fittings = building.finishes;
    const goldLight = new MeshBasicMaterial();
    const backlight = new MeshBasicMaterial();
    const amber = new Color(0xffbf70),
      lamp = new Color(0xffe1a0);
    rig.level({ day: 0.63, dusk: 1.28, night: 1.72 }, (v) => goldLight.color.copy(lamp).multiplyScalar(v));
    rig.level({ day: 0.155, dusk: 0.42, night: 0.86 }, (v) => backlight.color.copy(amber).multiplyScalar(v));
    // Warmth falls off towards each mullion and the underside of the lintel.
    backlight.onBeforeCompile = (shader) => {
      shader.vertexShader = 'varying vec2 paneUV;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n paneUV=uv;');
      shader.fragmentShader =
        'varying vec2 paneUV;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        float falloff = smoothstep(.0,.5,paneUV.x)*(1.-smoothstep(.58,1.,paneUV.x));
        float brightness = (.44 + .56*falloff)*(.44+.56*pow(max(.0,1.-paneUV.y),1.3));
        diffuseColor.rgb *= mix(vec3(.43,.33,.25),vec3(1.45,1.34,1.08), brightness);
      `,
        );
    };
    const smoked = new MeshStandardMaterial({ color: 0x394449, roughness: 0.24, metalness: 0.65 });

    // A secondary skin of pierced stone stands clear of the load-bearing wall.
    function arcade(kit: Kit, along: 'x' | 'z', a: number, b: number, face: number, sign: number, base: number, height: number, count: number) {
      const pitch = (b - a) / count;
      const arches = Array.from({ length: count }, (_, i) => ({
        at: a + (i + 0.5) * pitch,
        half: pitch * 0.354,
        spring: base + height * 0.65,
        sill: base + height * 0.105,
      }));
      const panel = (m: Batch, l: number, r: number, low: number, high: number, dist: number, depth: number) => {
        const p = face + dist * sign,
          q = p + depth * sign;
        if (along === 'x') m.slab(l, r, low, high, p, q);
        else m.slab(p, q, low, high, l, r);
      };
      kit.stone.add(worldUV(archWall(along, a, b, base, base + height, face + sign * 0.48, sign * 0.22, arches)));
      panel(kit.frame, a, b, base, base + height, 0.01, 0.05);
      panel(kit.stone, a, b, base, base + 0.32, 0.02, 0.89);
      panel(kit.stone, a, b, base + height - 0.14, base + height + 0.25, 0.02, 1.06);
      panel(kit.brass, a, b, base + height - 0.32, base + height - 0.11, 0.58, 0.29);
      panel(kit.light, a, b, base + height - 0.29, base + height - 0.21, 0.83, 0.055);
      panel(kit.light, a, b, base + 0.32, base + 0.393, 0.61, 0.098);
      arches.forEach(({ at, half }, i) => {
        const lit = (i * 13 + Math.round(face * 8)) % 7;
        const pane = new BoxGeometry(half * 2, height * 0.88, 0.045);
        if (along === 'z') pane.rotateY(Math.PI / 2);
        (lit === 0 ? kit.frame : kit.panel).add(
          pane.translate(along === 'x' ? at : face + 0.11 * sign, base + height * 0.49, along === 'z' ? at : face + 0.11 * sign),
        );
        panel(kit.frame, at - 0.046, at + 0.046, base + 0.3, base + height - 0.3, 0.139, 0.075);
        panel(kit.brass, at - half, at + half, base + height * 0.61, base + height * 0.64, 0.159, 0.07);
        for (const side of [-1, 1]) {
          const x = at + side * half * 0.62;
          panel(kit.frame, x - 0.031, x + 0.031, base + 0.3, base + height - 0.36, 0.13, 0.071);
        }
        panel(kit.brass, at + half + 0.065, at + half + 0.119, base + 0.24, base + height - 0.36, 0.69, 0.034);
      });
    }

    arcade(shell, 'x', -10.2, 10.2, 3.8, 1, 8.42, 8.77, 7);
    arcade(shell, 'z', -16.6, 3.8, -10.2, -1, 8.42, 8.77, 7);
    arcade(shell, 'z', -16.6, 3.8, 10.2, 1, 8.42, 8.77, 7);
    arcade(shell, 'x', -10.2, 10.2, -16.6, -1, 8.42, 8.77, 7);
    // An outside gallery around the idea room leaves the two doorways free.
    arcade(k, 'x', 8.5, 19.3, -39.4, -1, 1.1, 10.78, 4);
    arcade(k, 'x', 8.5, 19.3, -28.6, 1, 1.1, 10.78, 4);
    arcade(k, 'z', -39.4, -28.6, 19.3, 1, 5.67, 6.22, 4);
    arcade(k, 'x', 34, 51.8, -65.8, -1, 0, 9.81, 6);
    arcade(k, 'z', -65.8, -50.2, 51.8, 1, 0, 9.81, 5);
    arcade(k, 'z', -50.2, -31, 34.4, 1, 0, 7.51, 7);
    arcade(k, 'x', -4.95, 4.94, -44.2, -1, 0.4, 5.8, 3);
    for (const [a, b] of [
      [4.6, 14.9],
      [21.1, 26.6],
    ])
      arcade(k, 'x', a, b, -66.6, -1, 0.12, 7.13, a < 10 ? 3 : 2);

    // Keep the five slender light courses legible against the dark sea.
    const quay = (x0: number, x1: number, z0: number, z1: number, deck: number) => {
      for (let i = 0; i < 4; i++) {
        const dx = 0.46 + i * 0.49,
          y = deck - i * 0.59;
        k.stone.slab(x0 - dx, x1 + dx, y - 0.31, y, z0 - dx, z1 + dx);
        k.frame.slab(x0 - dx + 0.16, x1 + dx - 0.16, i === 3 ? -3.56 : y - 0.61, y - 0.31, z0 - dx + 0.16, z1 + dx - 0.16);
        glow.slab(x0 - dx + 0.13, x1 + dx - 0.13, y - 0.425, y - 0.338, z0 - dx + 0.13, z1 + dx - 0.13);
      }
    };
    quay(-27, 27, 8, 52, -0.86);
    quay(-16, 27.5, -28, 8, -0.67);
    quay(-7, 34.65, -47.9, -28, -0.63);
    quay(3.8, 52.4, -66.1, -47.9, -0.43);
    quay(4.6, 26.7, -71, -66, -0.33);
    // The south promenade and its reflecting pools.
    k.stone.slab(25.8, 54, -3.27, -0.026, -70.8, -65.81);
    k.stone.slab(34.4, 53.8, -3.27, -0.041, -50.2, -44);
    k.stone.slab(51.82, 55.25, -3.27, -0.021, -71, -44);
    for (let i = 0; i < 4; i++) {
      const h = -0.12 - i * 0.65;
      const x = 55.36 + i * 0.56,
        z = -71.1 - i * 0.56;
      k.stone.slab(26.65, x, h - 0.27, h, z, -44);
      k.frame.slab(26.65, x - 0.16, h - 0.65, h - 0.27, z + 0.16, -44);
      glow.slab(26.66, x - 0.13, h - 0.39, h - 0.31, z + 0.13, -44.1);
    }
    for (const z of [-70.76, -69.95, -69.76]) glow.slab(26.6, 55, 0.002, 0.055, z, z + 0.092);
    for (let i = 0; i < 9; i++) {
      const x = 27.5 + i * 3.15;
      column(k, x, -69.07, -0.026, 4.2, 0.21);
      contact.stamp(x, 0.002, -69.07, 2.6, 2.6, -0.82);
    }
    k.stone.slab(26.98, 53.4, 4.18, 4.51, -69.5, -66.57);
    glow.slab(26.98, 53.4, 4.07, 4.185, -69.43, -69.28);
    for (const x of [5.12, 8.05, 11, 13.91, 22.11, 25.32]) {
      column(k, x, -69.31, 0, 4.73, 0.21);
      contact.stamp(x, 0.007, -69.31, 2.6, 2.6, -0.89);
    }
    for (const [a, b] of [
      [4.7, 14.6],
      [21.5, 26.55],
    ]) {
      k.stone.slab(a, b, 4.72, 5, -69.74, -66.6);
      glow.slab(a, b, 4.64, 4.72, -69.6, -69.44);
    }
    // Crown the oculus and the idea tower with open rings. Sunlight still falls through both.
    const lantern = (x: number, z: number, base: number, r: number, small: boolean) => {
      const g = small ? k : shell;
      for (let i = 0; i < 4; i++) {
        const outer = r * 1.85 - 0.51 * i;
        const h = base + i * 0.24;
        g.stone.add(dial(x, h + 0.17, z, outer, outer - r, 96));
        g.brass.add(new CylinderGeometry(outer, outer, 0.17, 96, 1, true).translate(x, h + 0.085, z));
        g.light.add(new CylinderGeometry(outer - 0.19, outer - 0.19, 0.07, 96, 1, true).translate(x, h + 0.205, z));
      }
      const rad = r * 1.14;
      for (let i = 0; i < 48; i++) {
        const a = (i * Math.PI) / 24;
        g.brass.drum(x + rad * Math.cos(a), z + rad * Math.sin(a), base + 0.85, base + 1.63, 0.05, 6);
      }
      g.light.add(new TorusGeometry(rad, 0.074, 6, 100).rotateX(Math.PI * 0.5).translate(x, base + 1.63, z));
    };
    lantern(0, -6.4, 17.45, 3.16, false);
    lantern(13.9, -34, 12.63, 2.41, true);
    // The roof terrace above Launch has a bronze orrery aligned to the main instrument.
    const cx = 42.8,
      cz = -58;
    k.stone.slab(34.08, 52.14, 10.17, 10.39, -66.1, -49.91);
    for (const r of [4, 5.4, 6.71, 6.9]) {
      glow.add(dial(cx, 10.404, cz, r, 0.08));
      k.brass.add(dial(cx, 10.401, cz, r + 0.1, 0.28));
    }
    for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI) / 18;
      k.brass.add(new BoxGeometry(0.11, 0.08, i % 3 === 0 ? 1.1 : 0.52).translate(0, 0, 5.93).rotateY(a).translate(cx, 10.42, cz));
    }
    k.frame.drum(cx, cz, 10.4, 10.73, 3.8, 64);
    glow.drum(cx, cz, 10.73, 10.84, 3.73, 64);
    k.brass.drum(cx, cz, 10.84, 11.02, 3.77, 64);
    const rings = new Batch();
    for (const [r, a, b] of [
      [3.89, 0.2, 0.2],
      [4.04, 1.31, 0.55],
      [4.59, 0.9, -0.77],
    ]) {
      rings.add(new TorusGeometry(r, 0.102, 8, 96).rotateX(a).rotateY(b));
    }
    this.armillary.position.set(cx, 15.07, cz);
    const orbitMetal = new MeshStandardMaterial({ metalness: 0.54, roughness: 0.28, color: 0xa56938, emissive: 0xffc078 });
    rig.level({ day: 0.04, dusk: 0.45, night: 1.16 }, (v) => (orbitMetal.emissiveIntensity = v));
    this.armillary.add(rings.mesh(orbitMetal, false));
    this.exterior.add(this.armillary);
    for (const [a, b, z0, z1, y] of [
      [26.06, 34.05, -61, -31, 7.8],
      [-4.9, 4.9, -44.18, -19.65, 6.6],
      [8.54, 19.26, -39.36, -28.64, 12.6],
      [34.1, 52.1, -66.1, -49.9, 10.39],
    ]) {
      for (const x of [a, b]) {
        k.stone.slab(x - 0.17, x + 0.17, y, y + 0.39, z0, z1);
        glow.slab(x - 0.185, x + 0.185, y + 0.39, y + 0.45, z0, z1);
      }
      for (const z of [z0, z1]) {
        k.stone.slab(a, b, y, y + 0.39, z - 0.17, z + 0.17);
        glow.slab(a, b, y + 0.39, y + 0.45, z - 0.18, z + 0.18);
      }
    }
    // Two long bronze-framed skylights along each gallery.
    for (const [x, z, y] of [
      [30, -44, 7.86],
      [0, -31.86, 6.7],
    ]) {
      for (let i = 0; i < 17; i++) {
        const h = z + i * 1.13 - 8.5;
        glass.slab(x - 2.52, x + 2.52, y, y + 0.19, h, h + 0.96);
        windows.slab(x - 2.46, x + 2.46, y + 0.195, y + 0.22, h + 0.082, h + 0.23);
        k.brass.slab(x - 0.07, x + 0.07, y, y + 0.26, h, h + 1.13);
      }
    }
    // More courtyards across the water. Each island has its own footprint and lantern.
    // At this distance a few continuous terraces and lit bays carry the silhouette.
    const far = new Batch(),
      beacons = new Batch();
    for (const [x, z, r, phase] of [
      [-110, 36, 10.8, 4],
      [66, 144, 11.5, 9],
      [113, 74, 6.3, 2],
      [-152, -48, 9, 7],
    ]) {
      far.drum(x, z, -3.32, -1.84, r * 1.43, 28, r * 1.21);
      far.drum(x, z, -1.84, -1.31, r * 1.21, 28, r * 1.16);
      beacons.drum(x, z, -1.3, -1.17, r * 1.12, 28);
      far.drum(x, z, -1.16, -0.62, r * 1.1, 28, r * 1.02);
      for (let i = 0; i < 13; i++) {
        const angle = (i * Math.PI * 2) / 13;
        const u = x + r * 0.79 * Math.cos(angle),
          v = z + r * 0.79 * Math.sin(angle);
        const w = r * 0.137;
        const top = 0.5 + Math.pow(Math.cos(27.3 * i + phase), 2) * r * 0.22;
        far.slab(u - w, u + w, -0.73, top, v - w, v + w);
        if (i % 4 !== 0) beacons.slab(u - w * 0.89, u + w * 0.89, top - 0.61, top - 0.28, v - w - 0.04, v + w + 0.04);
      }
      const high = r * 0.68;
      far.drum(x, z, -1, high * 0.75, r * 0.52, 24);
      beacons.drum(x, z, high * 0.75, high * 0.79, r * 0.513, 24);
      far.drum(x, z, high * 0.79, high, r * 0.45, 24, r * 0.28);
      for (let i = 0; i < 23; i++) {
        const a = (i * Math.PI * 2) / 23;
        beacons.drum(x + Math.sin(a) * r * 0.52, z + Math.cos(a) * r * 0.52, 0.31, high * 0.59, 0.097, 4);
      }
      far.drum(x, z, high, high + 0.4, r * 0.3, 24);
      if (phase % 2 === 0) {
        far.drum(x, z, high, high * 1.42, 0.37, 8, 0.15);
        beacons.drum(x, z, high * 1.42, high * 1.46, 0.22, 6);
      }
    }
    const haze = new MeshBasicMaterial();
    const shore = rig.bind(new Color(), (r) => r.sky.horizon);
    rig.level({ day: 0.59, dusk: 0.38, night: 0.23 }, (v) => haze.color.copy(shore).multiplyScalar(v));
    this.group.add(far.mesh(haze, false), beacons.mesh(goldLight, false));
    // The two long walls of the loggia also catch the lamps below the lintels.
    for (const x of [6, 9.2, 12.6, 22.1, 25, 29, 33, 37, 41, 45, 49, 51.4]) {
      contact.stamp(x, 0.015, -68, 4.6, 5.3, 0.43);
      if (x > 34) contact.stamp(x, 3.76, -66.54, 4, 11, 0.14, Math.PI);
    }
    this.exterior.add(glow.mesh(goldLight, false), windows.mesh(backlight, false), glass.mesh(smoked, false));
    const swap = { light: goldLight, panel: backlight };
    k.into(this.exterior, fittings, swap);
    shell.into(this.group, fittings, swap);
    this.group.add(this.exterior);
    contact.into(this.exterior);
  }

  update(t: number, elapsed: number): void {
    this.exterior.visible = t > 11.21;
    this.group.visible = true;
    this.armillary.rotation.y = elapsed * 0.055;
  }
}
