import {
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Points,
  RingGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  ShaderMaterial,
  AdditiveBlending,
  type Material,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { archWall, Kit, Batch, worldUV } from './kit';
import type { Building } from './Building';
import { PLAN } from './Plan';
import { Bounce, column } from './Joinery';
import type { LookRig } from '../look/LookRig';

function motes() {
  const points = new BufferGeometry();
  const vertices = [];
  for (let i = 0; i < 675; i++) {
    vertices.push(Math.sin(i * 378.63) * 8.8, (i * 1.534) % 8.3, 9 + ((i * 7.734) % 29));
  }
  points.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  return new Points(
    points,
    new ShaderMaterial({
      uniforms: { elapsed: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `
      uniform float elapsed;
      varying float energy;
      void main(){
        vec3 p = position;
        p.x += sin(elapsed*.25+p.x+p.z)*.38;
        p.y += sin(elapsed*.33+p.x)*.3;
        vec4 eye = modelViewMatrix*vec4(p,1.);
        gl_Position = projectionMatrix*eye;
        gl_PointSize = clamp(23./max(1.,-eye.z),1.,4.);
        energy = .18*pow(.5+.5*cos(elapsed+p.z*9.),3.)*smoothstep(1.,5.,-eye.z);
      }`,
      fragmentShader: `
      varying float energy;
      void main(){
        vec2 st = gl_PointCoord-.5;
        gl_FragColor = vec4(1.,.82,.52,energy*(1.-smoothstep(.02,.25,dot(st,st))));
      }`,
    }),
  );
}

/** The outer threshold, its processional stair and the covered walk to the original inner door. */
export class Portico {
  readonly group = new Group();
  readonly loaded: Promise<void>;
  private readonly dust = motes();

  constructor(rig: LookRig, building: Building) {
    const k = new Kit(),
      contact = new Bounce(rig);
    const f = building.finishes;
    const bronze = new MeshStandardMaterial({ color: 0xa25a2a, roughness: 0.38, metalness: 0.51 });
    const gold = new MeshStandardMaterial({ color: 0xe7b371, roughness: 0.26, metalness: 0.68 });
    const glow = new MeshBasicMaterial({ color: 0xffdfa4 });
    const amber = new Color(0xffc87f);
    rig.level({ day: 1.6, dusk: 1.62, night: 1.52 }, (v) => glow.color.copy(amber).multiplyScalar(v));
    const oxide = new MeshStandardMaterial({ color: 0x47240f, roughness: 0.51, metalness: 0.38 });
    const materials: Record<string, Material> = { Ivory: f.stone, Bronze: bronze, Gilt: gold, Lumen: glow, Oxide: oxide };

    // The doorway remains walkable if the supplemental Blender mouldings cannot be loaded.
    this.loaded = new GLTFLoader()
      .loadAsync('/models/portico.glb')
      .then(({ scene }) => {
        scene.traverse((object) => {
          if (!(object instanceof Mesh)) return;
          const original = object.material;
          object.material = materials[original.name] ?? bronze;
          object.receiveShadow = true;
          original.dispose();
        });
        this.group.add(scene);
      })
      .catch(() => console.warn('Sirium: the bronze lining is unavailable.'));

    const F = -0.8;
    const shell = archWall('x', -6.66, 6.66, F, 8.75, 22.55, 3.45, [{ at: 0, half: 3.18, spring: 3.92, sill: -0.4 }]);
    // Recessed jambs are brightest near their strips. The pool throws warm light
    // back on the lower courses. Both effects stay anchored to the masonry.
    const wall = (f.concrete as MeshStandardMaterial).clone();
    rig.bind(wall.color, (r) => r.concreteWall);
    wall.bumpMap = wall.map;
    wall.bumpScale = 0.0045;
    wall.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying vec3 masonry;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n masonry=position;');
      shader.fragmentShader =
        'varying vec3 masonry;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        vec3 p = masonry;
        float edge = abs(abs(p.x)-5.48);
        float reveal = abs(length(vec2(p.x,max(p.y-3.92,0.)))-3.53);
        float lip = smoothstep(23.8,26.,p.z);
        float base = smoothstep(-.87,1.31,p.y);
        outgoingLight *= (.7+.3*base) * (1.-.26*exp(-12.*abs(p.y-8.75)));
        outgoingLight *= 1. - lip * (.32*exp(-edge*3.) + .23*exp(-reveal*3.));
        outgoingLight += vec3(1.,.44,.122) * lip * (.092*exp(-edge*3.7)*smoothstep(0.,.87,p.y)
          + .041*exp(-reveal*1.9) + .081*exp(-abs(p.y-.3)*.68)*exp(-edge*.81));
        #include <opaque_fragment>`,
        );
    };
    const masonry = new Mesh(worldUV(shell), wall);
    masonry.receiveShadow = masonry.castShadow = true;
    this.group.add(masonry);
    // A cap barely overhangs the travertine. Cut a shadow line on all four sides.
    k.brass.slab(-6.68, 6.68, 8.75, 8.79, 22.54, 26.04);
    k.stone.slab(-6.76, 6.76, 8.79, 8.98, 22.51, 26.12);
    k.frame.slab(-6.69, 6.69, 8.98, 9.08, 22.53, 26.02);
    k.floor.slab(-6.66, 6.66, F, 0, 10, 26.004);
    k.frame.slab(-6.66, 6.66, 6.46, 6.62, 10, 22.56);
    k.concrete.slab(-6.68, 6.68, 6.62, 7.16, 10, 22.59);
    k.brass.slab(-6.7, 6.7, 7.15, 7.24, 10, 22.62);
    for (let i = 0; i < 31; i++) {
      const z = 10.16 + i * 0.4;
      k.walnut.slab(-6.62, 6.62, 6.28, 6.47, z, z + 0.23);
      if (i % 5 === 0) k.light.slab(-5.3, 5.3, 6.32, 6.35, z + 0.24, z + 0.27);
    }
    // The five bars of the Sirium mark float over the water.
    for (const [i, { half, front: edge }] of PLAN.steps.entries()) {
      const y = -i * PLAN.rise;
      k.stone.slab(-half, half, y - 0.085, y, 25.95, edge);
      k.frame.slab(-half + 0.09, half - 0.09, F - 0.06, y - 0.085, 25.98, edge - 0.07);
      k.light.slab(-half + 0.12, half - 0.12, y - 0.122, y - 0.094, edge - 0.073, edge - 0.063);
      k.brass.slab(-half, half, y - 0.085, y - 0.067, edge, edge + 0.009);
      contact.stamp(0, y - 0.156, edge + 0.04, half * 2, 0.56, 0.28);
    }
    // A narrow causeway leaves the rippling field of the pool unbroken on the camera side.
    k.stone.slab(-1.12, 1.12, -1.23, F + 0.05, 30.54, 52.1);
    k.brass.slab(-0.015, 0.015, F + 0.05, F + 0.057, 30.54, 52.1);

    // The sunlit garden wall continues the high gallery at a smaller scale.
    const east = PLAN.garden.east + PLAN.wall;
    const west = PLAN.facade.halfWidth;
    const pitch = (east - west) / 6;
    const bays = Array.from({ length: 6 }, (_, i) => ({
      at: west + (i + 0.5) * pitch, half: 1.13, spring: 3.62, sill: 0.16,
    }));
    k.stone.add(worldUV(archWall('x', west, east, F, 5.55, 9.28, 0.44, bays)));
    k.frame.slab(west, east, F, 5.55, 9.2, 9.29);
    k.brass.slab(west, east, 5.47, 5.58, 8.57, 9.84);
    k.stone.slab(west, east + 0.08, 5.58, 5.78, 8.47, 9.9);
    k.frame.slab(west, east, 5.78, 5.85, 8.59, 9.77);
    for (const { at, half, spring, sill } of bays) {
      k.brass.add(new RingGeometry(half, half + 0.07, 24, 1, 0, Math.PI).translate(at, spring, 9.728));
      k.stone.slab(at - 1.31, at + 1.31, sill - 0.17, sill, 9.62, 9.88);
      k.light.slab(at - 1.06, at + 1.06, sill, sill + 0.06, 9.39, 9.6);
      for (const side of [-1, 1]) {
        const jamb = at + side * half;
        k.brass.slab(jamb, jamb + side * 0.07, sill, spring, 9.7, 9.73);
        const mullion = at + side * 0.48;
        k.brass.slab(mullion, mullion + 0.04, sill, spring + 1.1, 9.3, 9.35);
      }
    }
    for (const sign of [-1, 1]) {
      for (const z of [11.16, 13.83, 16.5, 19.17, 21.84]) {
        column(k, sign * 3.95, z, 0, 6.46, 0.48);
        column(k, sign * 6.15, z, 0, 6.46, 0.36);
        contact.stamp(sign * 3.95, 0.006, z, 2.85, 3.04, -0.92);
        contact.stamp(sign * 6.15, 0.006, z, 1.8, 2.82, -0.8);
      }
      for (const r of [3.72, 4.1]) {
        k.brass.slab(sign * r, sign * (r + 0.038), 0, 3.92, 26, 26.036);
      }
      k.stone.slab(3.75 * sign, 4.098 * sign, 0, 3.92, 26, 26.032);
      // Gold-lit reveals, each deeply recessed into a screen of dark bronze.
      const sx = sign * 5.48;
      k.frame.slab(sx - 0.314, sx + 0.314, F, 8.75, 26, 26.047);
      for (let i = -3; i <= 3; i++) {
        const x = sx + i * 0.095;
        k.brass.slab(x - 0.018, x + 0.018, F, 8.75, 26.04, 26.167);
      }
      k.light.slab(sx - 0.064, sx - 0.031, 0.4, 7.8, 26.06, 26.164);
      k.light.slab(sx + 0.031, sx + 0.064, 0.4, 7.8, 26.06, 26.164);
      contact.stamp(sx, 3.78, 26.02, 1.66, 11, 0.17, 0);

      k.brass.slab(0.82 * sign, 0.86 * sign, 0.001, 0.007, 10.0, 26.02);
      k.light.slab(0.9 * sign, 0.915 * sign, 0.001, 0.007, 10, 26.02);
      contact.stamp(sign * 2.84, 0.005, 24.21, 1.88, 6, 0.32);
      contact.stamp(sign * 3.09, 0.005, 24.21, 0.54, 5.72, -0.86);
      // Green courts flank the covered walk.
      k.floor.slab(sign * 6.66, sign * 25.5, -1.22, F, 8, 21.08);
      k.brass.slab(sign * 6.66, sign * 25.5, F, F + 0.08, 21.01, 21.12);
      for (let i = 0; i < 6; i++) {
        const x = sign * (8.24 + i * 2.93),
          z = 18.76 + Math.sin(i * 21.4) * 0.9;
        k.stone.slab(x - 0.73, x + 0.73, F, F + 0.48, z - 0.78, z + 0.78);
        k.frame.slab(x - 0.65, x + 0.65, F + 0.48, F + 0.52, z - 0.72, z + 0.72);
        contact.stamp(x, F + 0.006, z, 3, 3, -0.87);
      }
    }
    // Warm indirect illumination in the throat of the arch.
    const fill = building.lamp(0, 3.17, 24.84, 'inlayLight', { day: 20, dusk: 25, night: 26 }, 9);
    rig.level({ day: 0, dusk: 1, night: 1 }, (v) => fill.color.set(0xffb363).lerp(amber, v * 0.3));
    building.lamp(0, 4.3, 15.5, 'inlayLight', { day: 8, dusk: 14, night: 13 }, 10);
    const edge = new Batch();
    for (const s of [-1, 1]) {
      edge.slab(s * 1.095, s * 1.112, F + 0.051, F + 0.058, 30.54, 52.1);
      edge.slab(s * 6.65, s * 24.95, F - 0.07, F - 0.037, 21.09, 21.12);
    }
    this.group.add(edge.mesh(glow, false));
    const stone = (f.stone as MeshStandardMaterial).clone();
    const tone = rig.bind(new Color(), (r) => r.stonePale);
    rig.level({ day: 0.75, dusk: 0.89, night: 1 }, (v) => stone.color.copy(tone).multiplyScalar(v));
    k.into(this.group, f, { brass: gold, light: glow, stone });
    contact.into(this.group);
    this.group.add(this.dust);
  }

  update(t: number, elapsed: number) {
    this.group.visible = t < 1.6 || t > 11.35;
    this.dust.visible = t < 1.25;
    this.dust.material.uniforms.elapsed.value = elapsed;
  }
}
