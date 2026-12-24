import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace } from 'three';
import { SAMPLE_MARK, ui } from '../../tokens';

/**
 * A band of figures that runs right round a room, at the height of a frieze.
 * It moves as you move through the room, and stands still when you do.
 *
 * Up and down are told by the shape of the mark, never by colour: colour is for state.
 */
const ITEMS: [name: string, change: number][] = [
  ['INDEX A', 0.8],
  ['INDEX B', -0.3],
  ['METALS', 1.1],
  ['ENERGY', -0.6],
  ['BONDS 10Y', 0.1],
];

const WIDE = 4096;
const TALL = 128;

export class Ticker {
  readonly group = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;
  private readonly material: MeshBasicMaterial;

  /** A square room `half` to each wall from (x, z); the band runs from y0 to y1. */
  constructor(x: number, z: number, half: number, y0: number, y1: number) {
    this.canvas.width = WIDE;
    this.canvas.height = TALL;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.wrapS = RepeatWrapping;
    this.texture.anisotropy = 8;
    this.material = new MeshBasicMaterial({ map: this.texture, toneMapped: false, transparent: true });

    // One sheet is this long on the wall; the room's four walls take a whole number of them, so it never breaks.
    const side = half * 2;
    const sheet = (side * 4) / Math.max(1, Math.round((side * 4) / (((y1 - y0) * WIDE) / TALL)));
    const inset = 0.03;
    const y = (y0 + y1) / 2;
    // Round the room the way you read: north wall, then east, south, west.
    const walls: [px: number, pz: number, turn: number][] = [
      [x, z + half - inset, Math.PI],
      [x + half - inset, z, -Math.PI / 2],
      [x, z - half + inset, 0],
      [x - half + inset, z, Math.PI / 2],
    ];
    walls.forEach(([px, pz, turn], i) => {
      const geometry = new PlaneGeometry(side, y1 - y0);
      const uv = geometry.getAttribute('uv');
      for (let v = 0; v < uv.count; v++) uv.setX(v, (i * side + uv.getX(v) * side) / sheet);
      const mesh = new Mesh(geometry, this.material);
      mesh.position.set(px, y, pz);
      mesh.rotation.y = turn;
      this.group.add(mesh);
    });
    this.draw();
  }

  /** How far you have come through the room, 0 to 1. */
  set(progress: number): void {
    this.texture.offset.x = progress * 0.9;
  }

  setOpacity(amount: number): void {
    this.material.opacity = amount;
    this.group.visible = amount > 0.004;
  }

  /** Draws again, for when the faces have loaded. */
  draw(): void {
    const c = this.canvas.getContext('2d')!;
    c.fillStyle = ui.panelDeep;
    c.fillRect(0, 0, WIDE, TALL);
    c.fillStyle = ui.brass;
    c.fillRect(0, 0, WIDE, 5);
    c.fillRect(0, TALL - 5, WIDE, 5);
    c.font = '62px "Share Tech Mono", monospace';
    c.textBaseline = 'middle';
    const y = TALL / 2 + 4;
    const gap = 78;
    // Lay the list out once to measure it, then space it to fill the sheet exactly.
    const widths = ITEMS.map(([name, change]) => c.measureText(name).width + 22 + 34 + 16 + c.measureText(`${Math.abs(change).toFixed(1)} %`).width);
    const mark = c.measureText('✱').width;
    const run = widths.reduce((sum, w) => sum + w + gap, 0) + mark + gap;
    const times = Math.max(1, Math.floor(WIDE / run));
    const slack = (WIDE - run * times) / (times * (ITEMS.length + 1));
    let x = gap / 2;
    for (let k = 0; k < times; k++) {
      ITEMS.forEach(([name, change]) => {
        c.fillStyle = ui.ivorySecondary;
        c.fillText(name, x, y);
        x += c.measureText(name).width + 22;
        c.fillStyle = ui.ivory;
        c.beginPath();
        if (change >= 0) {
          c.moveTo(x, y + 18);
          c.lineTo(x + 34, y + 18);
          c.lineTo(x + 17, y - 14);
        } else {
          c.moveTo(x, y - 14);
          c.lineTo(x + 34, y - 14);
          c.lineTo(x + 17, y + 18);
        }
        c.closePath();
        c.fill();
        x += 34 + 16;
        const figure = `${Math.abs(change).toFixed(1)} %`;
        c.fillText(figure, x, y);
        x += c.measureText(figure).width + gap + slack;
      });
      c.fillStyle = SAMPLE_MARK;
      c.fillText('✱', x, y);
      x += mark + gap + slack;
    }
    this.texture.needsUpdate = true;
  }
}
