import { CylinderGeometry, Group, LatheGeometry, MeshBasicMaterial, MeshStandardMaterial, TorusGeometry, Vector2 } from 'three';
import { look, ui } from '../../tokens';
import type { LookRig } from '../look/LookRig';
import type { Building } from './Building';
import { Bounce, dial, reeded } from './Joinery';
import { Batch, Kit, worldUV } from './kit';
import { PLAN } from './Plan';

/** A section through a turned object. All the rings in a profile share normals. */
function turned(x: number, y: number, z: number, profile: [number, number][], sides = 48) {
  return new LatheGeometry(
    profile.map(([r, h]) => new Vector2(r, h)),
    sides,
  ).translate(x, y, z);
}

function lamp(k: Kit, opal: Batch, contact: Bounce, building: Building): void {
  const { x: mid, z: back, top } = PLAN.desk;
  const x = mid + 0.652,
    z = back - 0.211;
  // Turned foot, reeded collar and opal diffuser under a shallow spun brass shade.
  k.frame.drum(x, z, top, top + 0.008, 0.104, 48);
  k.brass.add(
    turned(x, top, z, [
      [0.105, 0.006],
      [0.105, 0.011],
      [0.102, 0.015],
      [0.094, 0.016],
      [0.046, 0.019],
      [0.035, 0.022],
      [0.026, 0.032],
      [0.025, 0.041],
      [0.014, 0.042],
    ]),
  );
  k.brass.add(reeded(x, z, top + 0.04, top + 0.123, 0.024, 0.018, 16));
  k.brass.drum(x, z, top + 0.12, top + 0.136, 0.02, 32, 0.013);
  k.frame.drum(x, z, top + 0.134, top + 0.394, 0.012, 24);
  k.brass.drum(x, z, top + 0.36, top + 0.4, 0.013, 24, 0.043);
  opal.add(
    turned(x, top, z, [
      [0.023, 0.383],
      [0.078, 0.386],
      [0.107, 0.391],
      [0.129, 0.399],
      [0.13, 0.407],
      [0.13, 0.421],
    ]),
  );
  k.brass.add(
    turned(
      x,
      top,
      z,
      [
        [0.128, 0.406],
        [0.14, 0.406],
        [0.141, 0.41],
        [0.138, 0.417],
        [0.13, 0.431],
        [0.114, 0.451],
        [0.098, 0.463],
        [0.078, 0.473],
        [0.04, 0.478],
        [0.029, 0.48],
        [0.028, 0.487],
        [0, 0.488],
      ],
      64,
    ),
  );
  k.frame.add(new TorusGeometry(0.137, 0.0016, 5, 64).rotateX(Math.PI / 2).translate(x, top + 0.42, z));
  contact.stamp(x, top + 0.0015, z, 0.405, 0.37, -0.92);
  building.lamp(x, top + 0.358, z, 'cofferPanel', { day: 0.45, dusk: 0.53, night: 0.62 }, 1.45);
}

function cup(k: Kit, contact: Bounce, porcelain: Batch): void {
  const { x: mid, z: back, top } = PLAN.desk;
  const x = mid - 0.563,
    z = back + 0.284;
  porcelain.add(
    turned(x, top, z, [
      [0.034, 0],
      [0.052, 0.002],
      [0.081, 0.011],
      [0.086, 0.014],
      [0.085, 0.016],
      [0.074, 0.014],
      [0.047, 0.007],
      [0, 0.006],
    ]),
  );
  porcelain.add(
    turned(x, top, z, [
      [0.027, 0.006],
      [0.027, 0.011],
      [0.034, 0.016],
      [0.041, 0.034],
      [0.045, 0.078],
      [0.044, 0.08],
      [0.041, 0.08],
      [0.04, 0.068],
      [0.039, 0.054],
    ]),
  );
  porcelain.add(new TorusGeometry(0.021, 0.0045, 8, 28).translate(x + 0.046, top + 0.048, z));
  k.brass.add(dial(x, top + 0.0803, z, 0.044, 0.0015, 48));
  k.frame.drum(x, z, top + 0.063, top + 0.068, 0.041, 36);
  k.brass.add(dial(x, top + 0.0682, z, 0.04, 0.001, 40));
  contact.stamp(x, top + 0.0009, z, 0.26, 0.244, -0.95);
  contact.stamp(x, top + 0.009, z, 0.12, 0.125, -0.68);
}

/** Curved walnut back with an upholstered liner. The top rail follows the same arc. */
function chair(k: Kit, contact: Bounce): void {
  const { x: mid, z: back } = PLAN.desk;
  const x = mid - 0.267,
    z = back + 0.79;
  const yaw = -0.26;
  k.frame.drum(x, z, 0.018, 0.03, 0.293, 48);
  k.brass.add(
    turned(x, 0.03, z, [
      [0.286, 0],
      [0.286, 0.008],
      [0.21, 0.011],
      [0.07, 0.024],
      [0.044, 0.042],
      [0.037, 0.065],
      [0.037, 0.098],
    ]),
  );
  k.brass.add(dial(x, 0.042, z, 0.224, 0.004, 48));
  k.frame.drum(x, z, 0.113, 0.397, 0.035, 24);
  k.brass.drum(x, z, 0.343, 0.392, 0.039, 32, 0.13);
  const sx = x - Math.sin(yaw) * 0.033,
    sz = z - Math.cos(yaw) * 0.033;
  k.walnut.add(
    worldUV(
      turned(sx, 0, sz, [
        [0, 0.382],
        [0.28, 0.382],
        [0.302, 0.389],
        [0.314, 0.396],
        [0.316, 0.411],
        [0.311, 0.42],
        [0, 0.42],
      ]),
    ),
  );
  k.felt.add(
    turned(sx, 0, sz, [
      [0.261, 0.419],
      [0.284, 0.425],
      [0.294, 0.438],
      [0.295, 0.464],
      [0.29, 0.488],
      [0.28, 0.499],
      [0.264, 0.503],
      [0.18, 0.509],
      [0, 0.506],
    ]),
  );
  k.walnut.add(new TorusGeometry(0.295, 0.002, 4, 48).rotateX(Math.PI / 2).translate(sx, 0.462, sz));
  const arc = (...profile: [number, number][]) => {
    const geom = new LatheGeometry(
      profile.map(([r, h]) => new Vector2(r, h)),
      32,
      -1.05,
      2.1,
    );
    return worldUV(geom.translate(0, 0, -0.033).rotateY(yaw).translate(x, 0, z));
  };
  k.walnut.add(arc([0.302, 0.399], [0.328, 0.395], [0.328, 0.803], [0.326, 0.809], [0.306, 0.81], [0.301, 0.807], [0.301, 0.783]));
  k.felt.add(arc([0.301, 0.797], [0.294, 0.79], [0.291, 0.776], [0.291, 0.422], [0.305, 0.414]));
  for (const dy of [0.428, 0.786]) k.brass.add(arc([0.329, dy], [0.329, dy + 0.005]));
  for (const side of [-1, 1]) {
    k.brass.add(
      new CylinderGeometry(0.013, 0.013, 0.406, 12)
        .translate(0, 0.599, 0.315)
        .rotateY(side * 1.05)
        .translate(0, 0, -0.033)
        .rotateY(yaw)
        .translate(x, 0, z),
    );
  }
  contact.stamp(x - 0.176, 0.021, z + 0.061, 1.42, 1.27, -0.93);
}

/** A freestanding archive on the west side of the opening, facing the desk. */
function archive(k: Kit, opal: Batch, contact: Bounce): void {
  const x = 14.8,
    z = -64.91,
    bays = 4,
    span = 1.15;
  const far = z + span * bays;
  k.walnut.slab(x - 0.425, x - 0.38, 0, 3.16, z, far);
  k.walnut.slab(x - 0.38, x, 0.06, 0.52, z, far);
  k.frame.slab(x - 0.385, x - 0.05, 0.014, 0.07, z, far);
  for (let i = 0; i <= bays; i++) {
    const a = z + span * i;
    k.walnut.slab(x - 0.425, x + 0.015, 0.012, 3.16, a - 0.023, a + 0.023);
    k.brass.slab(x + 0.015, x + 0.023, 0.078, 3.125, a - 0.004, a + 0.004);
    if (i === bays) continue;
    contact.stamp(x, 0.008, a + span / 2, 1.2, 2.85, -0.7);
    const bindings = [k.felt, k.walnut, k.frame, k.stone];
    for (let j = 0; j <= 6; j++) {
      const h = 0.523 + j * 0.432;
      k.walnut.slab(x - 0.38, x, h - 0.02, h + 0.025, a + 0.023, a + span - 0.023);
      opal.slab(x - 0.08, x - 0.057, h - 0.034, h - 0.02, a + 0.043, a + span - 0.043);
      contact.stamp(x - 0.374, h - 0.096, a + 0.575, 1.44, 0.55, 0.24, Math.PI / 2);
      if (j === 6) continue;
      const seed = i * 13 + j * 7;
      if (seed % 5 === 0) {
        k.stone.add(
          turned(
            x - 0.2,
            h + 0.025,
            a + span / 2,
            [
              [0.051, 0],
              [0.109, 0.11],
              [0.106, 0.16],
              [0.046, 0.23],
              [0.044, 0.28],
              [0.051, 0.286],
              [0.032, 0.286],
              [0.028, 0.23],
            ],
            16,
          ),
        );
      } else {
        const count = 5 + (seed % 7);
        let start = a + (seed % 2 === 0 ? 0.043 : span - count * 0.072 - 0.03);
        for (let n = 0; n < count; n++) {
          const w = 0.055 + ((seed + n) % 4) * 0.009;
          const height = 0.195 + ((seed + n * 7) % 11) * 0.015;
          bindings[(seed + n) % bindings.length].slab(x - 0.317, x - 0.064, h + 0.025, h + height, start, start + w - 0.005);
          k.brass.slab(x - 0.064, x - 0.059, h + 0.064, h + 0.073, start + 0.003, start + w - 0.008);
          start += w;
        }
      }
    }
  }
}

/** The physical study stays in place through the glasses sequence. */
export function furnishStudy(group: Group, rig: LookRig, building: Building): void {
  const k = new Kit(),
    opal = new Batch(),
    contact = new Bounce(rig);
  const { x, z } = PLAN.desk;
  k.felt.slab(x - 1.57, x + 1.57, 0.003, 0.016, z - 1, z + 1.62);
  for (const side of [-1, 1]) {
    contact.stamp(x + side * 0.88, 0.019, z, 0.73, 1.81, -0.96);
    for (const inset of [0, 0.034]) {
      const width = 1.445 - inset,
        depth = 1.185 - inset;
      const u = x + side * width,
        v = z + 0.31 + side * depth;
      k.brass.slab(u - 0.004, u + 0.004, 0.016, 0.018, z + 0.31 - depth, z + 0.31 + depth);
      k.brass.slab(x - width, x + width, 0.016, 0.018, v - 0.004, v + 0.004);
    }
  }
  contact.stamp(x, 0.019, z + 0.093, 3.2, 2.74, -0.7);
  contact.stamp(x, 0.019, z, 3.25, 1.73, -0.7);
  archive(k, opal, contact);
  chair(k, contact);
  const porcelain = new Batch();
  cup(k, contact, porcelain);
  lamp(k, opal, contact, building);
  group.add(porcelain.mesh(new MeshStandardMaterial({ color: ui.ivorySecondary, roughness: 0.29 }), false));
  // Darker weave and a softer brushed finish for objects seen at arm's length.
  const brass = new MeshStandardMaterial({ color: ui.brassPressed, roughness: 0.37, metalness: 0.78 });
  const wool = new MeshStandardMaterial({ color: look.day.felt, roughness: 0.95 });
  k.into(group, building.finishes, { brass, felt: wool });
  group.add(opal.mesh(new MeshBasicMaterial({ color: look.day.cofferPanel }), false));
  contact.into(group);
}
