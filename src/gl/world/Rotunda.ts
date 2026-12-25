import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  LatheGeometry,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  SphereGeometry,
  Vector2,
} from 'three';
import type { LookRig } from '../look/LookRig';
import { HUB } from './Plan';
import { reeded } from './Joinery';
import { archWall, type Batch, type Finishes, type Kit, worldUV } from './kit';

/** A high gallery over the square hall. Its open lantern shares the hall's axis. */
export function rotunda(k: Kit, rig: LookRig, finishes: Finishes): Partial<Finishes> {
  const turn = Math.PI * 2;
  const bays = 20;
  const pitch = turn / bays;
  const z = HUB.z;
  const roof = HUB.height + 0.6;

  // Turn the mouldings in section. The profile runs up the outer face, then
  // inward over the top. Open backs meet the next course or the existing wall.
  function course(batch: Batch, ...section: [number, number][]) {
    const profile = new LatheGeometry(
      section.map(([r, h]) => new Vector2(r, h)),
      bays * 4,
    );
    batch.add(profile.translate(0, 0, z));
  }

  // The mouldings touch one another, so their end caps are hidden.
  function collar(batch: Batch, x: number, z: number, y0: number, y1: number, radius: number, top = radius) {
    batch.add(new CylinderGeometry(top, radius, y1 - y0, 12, 1, true).translate(x, (y0 + y1) / 2, z));
  }

  // The apothem clears all four corners of the occupied floor below. The deep
  // sill casts the first shadow line, with bronze and light recessed above it.
  course(k.stone, [10.01, 8.32], [13.82, 8.32]);
  course(k.brass, [13.32, 8.31], [13.49, 8.31]);
  course(k.light, [13.46, 8.302], [13.512, 8.302]);
  course(k.frame, [13.78, 8.31], [14.59, 8.31], [14.59, 8.45]);
  course(k.light, [14.6, 8.32], [14.6, 8.4]);
  course(k.stone, [13.78, 8.44], [14.53, 8.44], [15.25, 8.7], [16.1, 8.7], [16.1, 8.96], [14.55, 8.96]);
  course(k.frame, [15.86, 8.95], [15.86, 9.13]);
  course(k.light, [15.87, 8.98], [15.87, 9.04]);
  course(k.brass, [15.81, 9.08], [16, 9.11], [16, 9.22], [15.1, 9.22]);
  course(k.stone, [15.83, 9.21], [15.83, 9.45], [14.48, 9.45]);

  const face = 15.3;
  const clear = 1.79;
  const spring = 13.68;
  const reveal = face - 0.66;
  const width = Math.tan(pitch / 2) * face;
  const pier = worldUV(archWall('x', -width, width, 9.4, 16.18, reveal, face - reveal, [{ at: 0, half: clear, spring, sill: 9.57 }]));

  for (let bay = 0; bay < bays; bay++) {
    const a = pitch * bay;
    const place = (batch: Batch, x: number, y: number, d: number, w: number, h: number, depth: number) =>
      batch.add(new BoxGeometry(w, h, depth).translate(x, y, d).rotateY(a).translate(0, 0, z));
    const arch = (batch: Batch, inner: number, outer: number, d: number) =>
      batch.add(new RingGeometry(inner, outer, 22, 1, 0, Math.PI).translate(0, spring, d).rotateY(a).translate(0, 0, z));

    k.stone.add(pier.clone().rotateY(a).translate(0, 0, z));
    // The windows stand behind the reveals, above a short gallery rail.
    place(k.panel, 0, 12.71, reveal - 0.17, clear * 2 + 0.5, 6.65, 0.06);
    arch(k.brass, clear - 0.09, clear + 0.05, reveal + 0.008);
    arch(k.light, clear - 0.072, clear - 0.032, reveal + 0.015);
    arch(k.brass, clear, clear + 0.14, face + 0.012);
    arch(k.brass, clear + 0.23, clear + 0.263, face + 0.014);
    arch(k.light, clear + 0.111, clear + 0.146, face + 0.018);
    // The western bay houses the solar dial, suspended between the mullions.
    // Its aligned rings echo the instrument inside the hall.
    if (bay === bays - 1) {
      const centre = 13.14;
      const depth = face - 0.12;
      const ring = (batch: Batch, r: number, t: number, tilt: number) => {
        batch.add(new RingGeometry(r - t, r, 56).rotateX(tilt).rotateZ(0.53).translate(0, centre, depth).rotateY(a).translate(0, 0, z));
      };
      ring(k.brass, 1.28, 0.087, 0);
      ring(k.light, 1.215, 0.033, 0);
      ring(k.brass, 1.094, 0.047, 0);
      ring(k.brass, 1.11, 0.065, 1.14);
      ring(k.light, 0.94, 0.037, 1.11);
      for (let i = 0; i < 32; i++) {
        k.brass.add(
          new BoxGeometry(0.041, i % 4 ? 0.11 : 0.22, 0.083)
            .translate(0, 1.11, 0)
            .rotateZ((i * turn) / 32)
            .translate(0, centre, depth)
            .rotateY(a)
            .translate(0, 0, z),
        );
      }
      for (const [dx, dy, r] of [
        [0, 0, 0.2],
        [0.72, 0.54, 0.09],
      ]) {
        k.light.add(
          new SphereGeometry(r, 12, 8)
            .translate(dx, centre + dy, depth + 0.06)
            .rotateY(a)
            .translate(0, 0, z),
        );
      }
      place(k.brass, 0, 14.91, depth, 0.045, 1.05, 0.047);
      place(k.brass, 0, 10.96, depth, 0.045, 1.81, 0.047);
    }
    for (const s of [-1, 1]) {
      place(k.brass, s * (clear - 0.025), 11.61, reveal, 0.13, 4.15, 0.1);
      place(k.light, s * (clear - 0.05), 11.61, reveal + 0.06, 0.039, 4.15, 0.025);
      place(k.brass, s * (clear + 0.075), 11.59, face + 0.021, 0.14, 4.19, 0.075);
      place(k.brass, s * 0.59, 12.41, reveal - 0.079, 0.072, 5.89, 0.085);
      place(k.light, s * (clear + 0.128), 11.59, face + 0.063, 0.037, 4.19, 0.03);
    }
    place(k.brass, 0, 10.02, face - 0.03, 3.67, 0.065, 0.11);
    place(k.frame, 0, 9.82, face - 0.063, 3.67, 0.34, 0.05);
    place(k.brass, 0, 15.56, face + 0.05, 0.28, 0.61, 0.18);

    // A short balustrade inside each arch.
    place(k.brass, 0, 10.22, face - 0.03, 3.67, 0.025, 0.08);
    for (let j = -2; j <= 2; j++) {
      place(k.brass, j * 0.59, 9.98, face + 0.016, 0.029, 0.5, 0.035);
    }

    // One fluted pier sits proud of the joint between neighbouring bays.
    const p = a + pitch / 2;
    const x = Math.sin(p) * 15.66;
    const zz = z + 15.66 * Math.cos(p);
    // The footprint bridges the low entrance passage and the shop. Keep the
    // garden-facing columns inboard of the water and out of the trading pit.
    const radius = x > 12 ? 13.92 : 14.83;
    const support = radius * Math.sin(p);
    if (Math.abs(support) > 7.24) {
      const along = z + radius * Math.cos(p);
      const base = support > 0 ? 0 : -0.806;
      k.stone.add(reeded(support, along, base + 0.39, 8.03, 0.565, 0.462, 13));
      collar(k.brass, support, along, base + 0.29, base + 0.39, 0.594);
      collar(k.stone, support, along, base, base + 0.29, 0.74, 0.625);
      collar(k.stone, support, along, 8.02, 8.52, 0.487, 0.857);
      collar(k.brass, support, along, 7.93, 8.05, 0.484, 0.536);
    }
    k.stone.add(reeded(x, zz, 9.78, 13.54, 0.372, 0.306, 14));
    collar(k.stone, x, zz, 9.43, 9.73, 0.425, 0.36);
    collar(k.brass, x, zz, 9.73, 9.79, 0.371);
    collar(k.brass, x, zz, 13.51, 13.62, 0.313, 0.36);
    collar(k.stone, x, zz, 13.62, 13.89, 0.36, 0.49);
    place(k.stone, width, 13.96, face + 0.11, 1.03, 0.19, 0.92);
    // A stepped abacus, chased with two fine lines and a recessed light.
    place(k.brass, width, 13.893, face + 0.11, 1.056, 0.045, 0.94);
    place(k.brass, width, 14.023, face + 0.11, 1.106, 0.062, 0.976);
    place(k.light, width, 14.073, face + 0.48, 0.84, 0.047, 0.155);
    place(k.stone, width, 15.06, face + 0.081, 0.56, 2.06, 0.59);
    place(k.brass, width, 15.06, face + 0.389, 0.117, 2.06, 0.055);
    for (const side of [-1, 1]) {
      place(k.brass, width + side * 0.17, 15.285, face + 0.383, 0.036, 1.49, 0.043);
    }
  }
  pier.dispose();

  // The soffit steps outward over the colonnade, leaving the recessed frieze
  // in shade even in the morning. Narrow metal ribs mark out each bay.
  course(k.stone, [14.4, 15.98], [15.81, 15.98], [16.02, 16.14], [16.02, 16.32], [15.6, 16.32]);
  course(k.brass, [15.96, 16.31], [15.96, 16.39], [15.55, 16.39]);
  course(k.frame, [15.61, 16.32], [15.61, 17.04]);
  course(k.light, [16.034, 16.235], [16.034, 16.301]);
  course(k.light, [15.64, 16.49], [15.64, 16.583]);
  for (let i = 0; i < bays * 6; i++) {
    const rib = new BoxGeometry(i % 6 ? 0.13 : 0.36, 0.49, 0.22);
    k.brass.add(
      rib
        .translate(0, 16.765, 15.69)
        .rotateY((pitch * i) / 6)
        .translate(0, 0, z),
    );
  }
  course(k.stone, [15.57, 16.96], [16.25, 16.96], [16.25, 17.22], [15.99, 17.22], [15.99, 17.52], [11.22, 17.52]);
  course(k.brass, [15.98, 17.28], [16.04, 17.28], [16.04, 17.36], [15.98, 17.36]);

  // Bronze daylight collector. The ribs converge on an open throat that
  // widens with height, keeping an unobstructed view of the sky from inside.
  const lower = 14.63;
  const upper = 6.38;
  const foot = roof + 0.47;
  const head = roof + 4.84;
  course(k.brass, [14.82, 17.46], [14.82, 17.74], [lower, 17.74], [lower, foot]);
  course(k.light, [14.67, 17.775], [14.67, 17.85]);
  course(k.brass, [14.94, 17.98], [14.94, 18.06], [14.33, 18.14]);
  course(k.light, [14.958, 17.94], [14.958, 17.999]);
  course(k.frame, [lower, foot], [12.67, 19.95], [9.91, 21.43], [upper, head], [5.88, head]);
  for (let i = 0; i < 60; i++) {
    const a = (turn * i) / 60;
    for (const [r0, y0, r1, y1] of [
      [lower, foot, 12.67, 19.95],
      [12.67, 19.95, 9.91, 21.43],
      [9.91, 21.43, upper, head],
    ]) {
      const bar = new BoxGeometry(i % 5 ? 0.085 : 0.18, 0.17, Math.hypot(y1 - y0, r0 - r1) + 0.055);
      const metal = i % 5 ? k.brass : k.light;
      metal.add(
        bar
          .rotateX(Math.atan2(y1 - y0, r0 - r1))
          .translate(0, (y0 + y1) / 2, (r0 + r1) / 2)
          .rotateY(a)
          .translate(0, 0, z),
      );
    }
  }
  course(k.brass, [6.61, head - 0.09], [6.61, head + 0.14], [5.33, head + 0.14]);
  for (let i = 0; i < 40; i++) {
    const a = (turn * i) / 40;
    k.brass.add(new CylinderGeometry(0.083, 0.083, 0.74, 6, 1, true).translate(5.68 * Math.sin(a), head + 0.5, z + 5.68 * Math.cos(a)));
  }
  course(k.brass, [5.32, head + 0.79], [6.21, head + 0.79], [6.21, head + 0.95], [5.33, head + 0.95]);
  course(k.light, [6.217, head + 0.82], [6.217, head + 0.906]);

  const brass = (finishes.brass as MeshStandardMaterial).clone();
  brass.color.set(0xbc8042);
  brass.metalness = 0.56;
  brass.roughness = 0.34;
  brass.emissive.set(0xee9743);
  rig.level({ day: 0.046, dusk: 0.12, night: 0.211 }, (v) => (brass.emissiveIntensity = v));

  // Falloff from the soffit and through the galleries is evaluated directly
  // on the stone. No additional scene lights or shadow textures are needed.
  const stone = (finishes.stone as MeshStandardMaterial).clone();
  rig.bind(stone.color, (r) => r.stonePale);
  const warmth = { value: 0 };
  rig.level({ day: 0.19, dusk: 0.41, night: 0.63 }, (v) => (warmth.value = v));
  stone.onBeforeCompile = (shader) => {
    shader.uniforms.warmth = warmth;
    shader.vertexShader =
      'varying vec3 polar;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n polar=position;');
    shader.fragmentShader =
      'uniform float warmth; varying vec3 polar;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `vec2 axis = polar.xz - vec2(0., ${z.toFixed(2)});
       float radius = length(axis);
       float h = polar.y;
       float inset = (1. - smoothstep(14.65,15.4,radius)) * smoothstep(8.5,9.1,h);
       float shade = exp(-max(15.95-h,0.)*2.)*step(h,15.99);
       outgoingLight *= (1. - shade*.49)*(1. - .32*inset);
       float wash = .74*inset + exp(-abs(h-9.57)*1.55) + .46*exp(-abs(h-16.37)*4.2);
       float edge = smoothstep(15.48, 15.88, radius);
       float indirect = .23 * edge * exp(-abs(h-10.2)*.73) + .25 * exp(-abs(h-14.08)*1.46);
       indirect += .145*edge*exp(-abs(h-16.37)*2.);
       outgoingLight += vec3(1.,.49,.16)*warmth*(wash + indirect);
       #include <opaque_fragment>`,
      );
  };
  const pane = new MeshBasicMaterial();
  const amber = new Color(0xffbf75);
  rig.level({ day: 0.259, dusk: 0.59, night: 0.94 }, (v) => pane.color.copy(amber).multiplyScalar(v));
  pane.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec2 paneUV;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n paneUV=uv;');
    shader.fragmentShader =
      'varying vec2 paneUV;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
       float centre = smoothstep(0.,.47,paneUV.x)*(1.-smoothstep(.53,1.,paneUV.x));
       float shade = smoothstep(.0,.98,paneUV.y);
       diffuseColor.rgb *= (.36+.64*centre)*(1.-.91*shade);
       float flute = sin(paneUV.x*78.54);
       diffuseColor.rgb *= 1. + .11*flute;
       // A thin fanlight of etched brass sits behind the window mullions.
       vec2 p = (paneUV - vec2(.5, .64586)) * vec2(4.08, 6.65);
       float radius = length(p);
       float spoke = abs(sin(atan(p.y, p.x) * 12.)) * radius / 12.;
       float edge = min(abs(radius - 1.41), abs(radius - 1.52));
       float engraving = min(edge, max(spoke, 1.388 - radius));
       float aa = max(.008, fwidth(p.y) * .62);
       float fan = (1. - smoothstep(.01, .01 + aa, engraving)) * smoothstep(-.03, .04, p.y);
       float rail = 1. - smoothstep(.012, .012 + aa, abs(abs(p.y + 2.76) - .11));
       diffuseColor.rgb += vec3(.205,.116,.037) * (.59 * fan + .46 * rail);
       float reflected = pow(max(0.,1.-abs(paneUV.y-.64)*3.2), 3.);
       diffuseColor.rgb += vec3(.021,.037,.045)*shade + vec3(.035,.046,.061)*reflected;`,
      );
  };
  return { stone, brass, panel: pane };
}
