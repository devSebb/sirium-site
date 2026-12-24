import { Color, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { look } from '../../tokens';

/** Gilded bronze, shared by the two pieces so the room lights them together. */
export function regalia() {
  const gold = new MeshStandardMaterial({
    color: look.day.inlayBrass,
    metalness: 0.71,
    roughness: 0.28,
    emissive: new Color(look.day.brass),
    emissiveIntensity: 0.28,
  });
  const wreath: BufferGeometry[] = [];
  const pins: BufferGeometry[] = [];
  const leaf = new SphereGeometry(1, 7, 4);
  const bead = new SphereGeometry(1, 10, 6);

  for (const sign of [-1, 1]) {
    // The laurel rises from each temple. Two rows of leaves turn in
    // opposing directions around the edge of the marble.
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const arc = 1.82 - t * 1.36;
      const x = sign * 0.087 * Math.sin(arc);
      const y = 0.174 + 0.078 * Math.cos(arc);
      const z = -0.007 + 0.032 * t;
      for (const side of [-1, 1]) {
        wreath.push(
          leaf
            .clone()
            .scale(0.0058, 0.0155 - 0.003 * t, 0.0035)
            .rotateX(0.22 * side)
            .rotateZ(sign * (1.57 - arc - side * 0.52))
            .translate(x + 0.006 * side * sign * Math.sin(arc), y + 0.006 * side * Math.cos(arc), z),
        );
      }
    }
    // Coin-shaped fibula with eighteen grains around a cabochon.
    const cx = sign * 0.19;
    const cy = 1.38;
    const cz = 0.141;
    const clasp = [new TorusGeometry(0.032, 0.0035, 5, 32), new TorusGeometry(0.021, 0.0018, 5, 24), bead.clone().scale(0.015, 0.015, 0.011)];
    for (let i = 0; i < 18; i++) {
      const a = (Math.PI * i) / 9;
      clasp.push(
        leaf
          .clone()
          .scale(0.0021, 0.004, 0.0018)
          .rotateZ(a)
          .translate(-0.026 * Math.sin(a), 0.026 * Math.cos(a), 0.001),
      );
    }
    for (const shape of clasp) {
      pins.push(
        shape
          .rotateX(-0.35)
          .rotateY(sign * 0.43)
          .translate(cx, cy, cz),
      );
    }
  }
  // Three flattened torcs stack along the collar, the middle one heavier.
  for (let i = 0; i < 3; i++) {
    pins.push(
      new TorusGeometry(0.076 - i * 0.006, i === 1 ? 0.0041 : 0.0018, 6, 48)
        .rotateX(Math.PI / 2)
        .scale(1, 1, 0.875)
        .translate(0, 1.49 + i * 0.011, 0),
    );
  }
  const merge = (parts: BufferGeometry[]) => {
    const geometry = mergeGeometries(parts);
    parts.forEach((part) => part.dispose());
    return new Mesh(geometry, gold);
  };
  leaf.dispose();
  bead.dispose();
  return { wreath: merge(wreath), pins: merge(pins), gold };
}
