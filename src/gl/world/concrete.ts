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

/**
 * Cast concrete, drawn once on a canvas: soft mottling, grain, the pour joints,
 * and for walls the board lines and form-tie holes. One tile is one module,
 * and geometry carries its UVs in metres.
 */
export function concreteTexture(kind: 'wall' | 'floor' | 'stone', seed: number): CanvasTexture {
  const size = 1024;
  const perMetre = size / MODULE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const random = mulberry(seed);

  c.fillStyle = '#f0f0f0';
  c.fillRect(0, 0, size, size);

  // Mottling, wrapped at the edges so the tile repeats without a seam.
  for (let i = 0; i < 240; i++) {
    const x = random() * size;
    const y = random() * size;
    const r = 30 + random() * 150;
    const tone = random() > 0.5 ? '255,255,255' : '64,60,56';
    const alpha = .013 + random() * .024;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
        const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, `rgba(${tone},${alpha})`);
        g.addColorStop(1, `rgba(${tone},0)`);
        c.fillStyle = g;
        c.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  const grains = kind === 'stone' ? 12800 : 23000;
  for (let i = 0; i < grains; i++) {
    const tone = random() > 0.55 ? 255 : 36;
    c.fillStyle = `rgba(${tone},${tone},${tone},${0.03 + random() * 0.06})`;
    c.fillRect(random() * size, random() * size, 1 + random() * 4.2, 1 + random() * 1.7);
  }

  if (kind === 'wall') {
    // Board lines, 0.2 m apart.
    c.strokeStyle = 'rgba(40,38,36,0.075)';
    c.lineWidth = 1;
    for (let y = 0; y < size; y += perMetre * 0.2) {
      c.beginPath();
      c.moveTo(0, y + 0.5);
      c.lineTo(size, y + 0.5);
      c.stroke();
    }
  }

  // Pour joints on the module.
  c.strokeStyle = kind === 'stone' ? 'rgba(30,28,26,0.2)' : 'rgba(30,28,26,0.26)';
  c.lineWidth = 2.5;
  const horizontals = kind === 'wall' ? [1.25, size / 2] : [1.25];
  for (const y of horizontals) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(size, y);
    c.stroke();
  }
  const verticals = kind === 'stone' ? [1.25, size / 2] : [1.25];
  for (const x of verticals) {
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, size);
    c.stroke();
  }

  if (kind === 'wall') {
    // Form-tie holes: two columns a module, four rows.
    const radius = perMetre * 0.013;
    for (const px of [0.4, 2.0]) {
      for (const py of [0.3, 0.9, 1.5, 2.1]) {
        const x = px * perMetre;
        const y = py * perMetre;
        const g = c.createRadialGradient(x, y - radius * 0.25, radius * 0.2, x, y, radius);
        g.addColorStop(0, 'rgba(24,22,22,0.8)');
        g.addColorStop(0.8, 'rgba(30,28,28,0.62)');
        g.addColorStop(1, 'rgba(255,255,255,0.14)');
        c.fillStyle = g;
        c.beginPath();
        c.arc(x, y, radius, 0, Math.PI * 2);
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
    const thickness = .4 + Math.pow(random(), 6) * 8;
    c.strokeStyle = random() > .54 ? 'rgba(59,29,18,.12)' : 'rgba(255,250,235,.16)';
    c.lineWidth = thickness;
    c.beginPath();
    for (let j = 0; j <= 36; j++) {
      const x = j / 36;
      c.lineTo(x * canvas.width, y + Math.cos(2 * Math.PI * x + y / 37) * 3.5 + Math.sin(4 * Math.PI * x + y / 28) + random() * .52);
    }
    c.stroke();
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(.55, 1.45);
  map.anisotropy = 4;
  return map;
}
