import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

/** The building's module, metres. Joints, inlay and tie holes all sit on it. */
export const MODULE = 2.4;

function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Mineral = 'wall' | 'floor' | 'stone';

/** A wrapped lattice. Each octave can follow a different grain direction.
 * The two grid dimensions are powers of two, independent of the map size. */
function mineralField(random: () => number, size: number) {
  const field = new Float32Array(256 * 256);
  for (let i = 0; i < field.length; ++i) field[i] = random() - 0.5;
  // Evaluate regular layers a scanline at a time. Only the two warped
  // mineral beds need four independent lattice reads per pixel.
  const scan = (w: number, h: number, offset: number) => {
    const row = new Float32Array(size);
    const step = size / w;
    const blend = new Float32Array(step);
    for (let i = 0; i < step; ++i) {
      const f = i / step;
      blend[i] = f * f * (3 - 2 * f);
    }
    return (v: number) => {
      const y = v * h,
        j = Math.floor(y),
        f = y - j;
      const t = f * f * (3 - 2 * f);
      const a = ((offset + j) & 255) * 256;
      const b = ((offset + ((j + 1) & (h - 1))) & 255) * 256;
      let value = field[a] * (1 - t) + field[b] * t;
      for (let x = 0; x < w; ++x) {
        const column = (x + 1) & (w - 1);
        const next = field[a + column] * (1 - t) + field[b + column] * t;
        for (let i = 0; i < step; ++i) row[x * step + i] = value + (next - value) * blend[i];
        value = next;
      }
      return row;
    };
  };
  const noise = (u: number, v: number, w: number, h: number, offset: number) => {
    const x = u * w,
      y = v * h;
    const i = Math.floor(x),
      j = Math.floor(y);
    const x0 = i & (w - 1),
      x1 = (i + 1) & (w - 1);
    const y0 = (((j & (h - 1)) + offset) & 255) * 256;
    const y1 = ((((j + 1) & (h - 1)) + offset) & 255) * 256;
    const fx = x - i,
      fy = y - j;
    const tx = fx * fx * (3 - 2 * fx),
      ty = fy * fy * (3 - 2 * fy);
    const a = field[x0 + y0] * (1 - tx) + field[x1 + y0] * tx;
    const b = field[x0 + y1] * (1 - tx) + field[x1 + y1] * tx;
    return a * (1 - ty) + b * ty;
  };
  return { noise, scan };
}

/** One tile spans a 2.4 m module. Keep the albedo near neutral so the light rig
 * can carry the stone from warm daylight through the cool night interior. */
export function concreteTexture(kind: Mineral, seed: number): CanvasTexture {
  const size = 512;
  const perMetre = size / MODULE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const image = c.createImageData(size, size);
  const pixels = image.data;
  const random = mulberry(seed);
  const { noise, scan } = mineralField(random, size);
  const bloomAt = scan(8, 8, 0),
    fleckAt = scan(32, 32, 22),
    gritAt = scan(128, 128, 73);
  const dripAt = scan(128, 4, 203);
  const wall = kind === 'wall',
    stone = kind === 'stone';

  // Vein-cut travertine has long, wavering beds. The honed floor shows less
  // relief. Vertical water tracks break up the cast concrete's board grain.
  for (let y = 0; y < size; ++y) {
    const v = y / size;
    const blooms = bloomAt(v),
      flecks = fleckAt(v),
      grains = gritAt(v);
    const drips = wall ? dripAt(v) : null;
    // Water gathers under the horizontal joints and fades as it runs down.
    const runoff = wall ? Math.exp(-((y * 2) % size) / 112) : 0;
    for (let x = 0; x < size; ++x) {
      const u = x / size;
      const bloom = blooms[x],
        fleck = flecks[x],
        grit = grains[x];
      const dust = random() - 0.5;
      const bend = v + bloom * 0.037 + fleck * 0.009 + grit * 0.003;
      const beds = noise(u, bend, 8, 32, 123);
      const silk = noise(u, bend, 32, 256, 163);
      const lane = beds + silk * 0.14 + grit * 0.085;
      const vein = Math.max(0, 1 - 19 * Math.abs(lane - 0.14)) * (0.55 + fleck);
      const track = drips ? drips[x] * (0.58 - bloom) : 0;
      const streak = wall ? 10 * track - runoff * Math.max(0, 0.2 - track) * 12 : 0;
      const value =
        236 + 10 * bloom + 11 * fleck + 12 * grit + 14 * dust + streak + beds * (stone ? 18 : 9) + silk * (stone ? 14 : 8) - vein * (stone ? 26 : 16);
      const warmth = (stone ? 3 : 1.8) + 2 * beds + 2 * vein;
      const i = (y * size + x) * 4;
      pixels[i] = value + warmth;
      pixels[i + 1] = value;
      pixels[i + 2] = value - warmth * 1.6;
      pixels[i + 3] = 255;
    }
  }

  // Tiny cavities cluster along the more porous beds. A recessed core and
  // pale lower lip keep them legible at grazing angles without dark speckles.
  const pits = stone ? 4800 : wall ? 3700 : 2300;
  for (let n = 0; n < pits; ++n) {
    const x = Math.floor(random() * size),
      y = Math.floor(random() * size);
    const i = (y * size + x) * 4;
    if (pixels[i] > 240 && random() < 0.63) continue;
    const depth = 7 + random() * (stone ? 22 : 30);
    const length = 1 + Math.floor(random() ** 4 * (stone ? 6 : 3));
    for (let j = 0; j < length; ++j) {
      const k = (y * size + ((x + j) % size)) * 4;
      const lip = (k + 4 * size) % pixels.length;
      const shade = depth * (0.52 + random() * 0.64);
      for (let channel = 0; channel < 3; ++channel) {
        pixels[k + channel] -= shade;
        pixels[lip + channel] += shade * 0.34;
      }
    }
  }
  c.putImageData(image, 0, 0);

  // A narrow chamfer catches light on one side of every pour or stone joint.
  const joint = (x: number, y: number, vertical: boolean) => {
    c.fillStyle = wall ? 'rgba(86,73,60,.32)' : 'rgba(108,91,72,.27)';
    c.fillRect(x, y, vertical ? 1.1 : size, vertical ? size : 1.1);
    c.fillStyle = 'rgba(255,252,245,.66)';
    c.fillRect(x + (vertical ? 1 : 0), y + (vertical ? 0 : 1), vertical ? 1 : size, vertical ? size : 1);
  };
  joint(0, 0, true);
  joint(0, 0, false);
  if (stone) joint(size / 2, 0, true);
  if (wall) {
    joint(0, size / 2, false);
    c.fillStyle = 'rgba(119,105,88,.12)';
    for (let board = 1; board < 12; ++board) {
      if (board !== 6) c.fillRect(0, (board * size) / 12, size, 0.75);
    }
    // Recessed and patched form ties retain the four-row construction grid.
    const r = perMetre * 0.013;
    for (const px of [0.4, 2]) {
      for (const py of [0.3, 0.9, 1.5, 2.1]) {
        const x = px * perMetre,
          y = py * perMetre;
        const g = c.createRadialGradient(x, y - r * 0.22, r * 0.15, x, y, r);
        g.addColorStop(0, 'rgba(101,86,72,.54)');
        g.addColorStop(0.68, 'rgba(82,74,65,.49)');
        g.addColorStop(1, 'rgba(255,252,248,.68)');
        c.fillStyle = g;
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fill();
      }
    }
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(1 / MODULE, 1 / MODULE);
  texture.anisotropy = 8;
  return texture;
}

/** Quarter-sawn walnut. Banded earlywood and fine, gently deflected fibres. */
export function walnutTexture(): CanvasTexture {
  const random = mulberry(673);
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 512;
  const c = canvas.getContext('2d')!;
  c.fillStyle = 'rgb(221 208 187)';
  c.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 1250; i++) {
    const y = random() * canvas.height;
    const thickness = 0.4 + Math.pow(random(), 6) * 8;
    c.strokeStyle = random() > 0.54 ? 'rgba(59,29,18,.12)' : 'rgba(255,250,235,.16)';
    c.lineWidth = thickness;
    c.beginPath();
    for (let j = 0; j <= 36; j++) {
      const x = j / 36;
      c.lineTo(x * canvas.width, y + Math.cos(2 * Math.PI * x + y / 37) * 3.5 + Math.sin(4 * Math.PI * x + y / 28) + random() * 0.52);
    }
    c.stroke();
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(0.55, 1.45);
  map.anisotropy = 4;
  return map;
}
