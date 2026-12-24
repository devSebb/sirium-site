import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { SAMPLE_MARK, stateColour, ui } from '../../tokens';

/**
 * A board on the wall: what one part of your work is doing right now.
 *
 * Every figure on this page is sample content, so every board carries the
 * sample mark: a pale asterisk in a fixed corner, in a colour that is no state colour.
 */
export type BoardState = 'working' | 'waiting' | 'stale' | 'disconnected' | 'unbound';

const STATE_WORD: Record<BoardState, string> = {
  working: 'Working',
  waiting: 'Waiting on you',
  stale: 'Stale',
  disconnected: 'Disconnected',
  unbound: 'Unbound',
};

export interface BoardContent {
  title: string;
  state: BoardState;
  /** One large reading. */
  lead: { label: string; value: string };
  rows: { label: string; value: string }[];
}

const W = 1280;
const H = 720;

export class Board {
  readonly mesh: Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;
  private content: BoardContent;

  constructor(content: BoardContent, width = 3.2) {
    this.content = content;
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    // A board is a light: it shows its own colours whatever the hour, and it stays in the glasses.
    const material = new MeshBasicMaterial({ map: this.texture, toneMapped: false, transparent: true });
    this.mesh = new Mesh(new PlaneGeometry(width, (width * H) / W), material);
    this.draw();
  }

  /** A second face of the same board, at another size: the one that stands on your desk. */
  twin(width: number): Mesh {
    const material = new MeshBasicMaterial({ map: this.texture, toneMapped: false, transparent: true });
    return new Mesh(new PlaneGeometry(width, (width * H) / W), material);
  }

  set(content: BoardContent): void {
    this.content = content;
    this.draw();
  }

  setOpacity(amount: number): void {
    (this.mesh.material as MeshBasicMaterial).opacity = amount;
    this.mesh.visible = amount > 0.004;
  }

  /** Draws again, for when the faces have loaded. */
  draw(): void {
    const c = this.canvas.getContext('2d')!;
    const { title, state, lead, rows } = this.content;
    const pad = 64;

    header(c, W, H, title, state);

    // The lead reading.
    c.fillStyle = ui.ivorySecondary;
    c.font = '32px "Share Tech Mono", monospace';
    c.fillText(lead.label, pad, 226);
    c.fillStyle = ui.ivory;
    c.font = '132px "Share Tech Mono", monospace';
    c.fillText(lead.value, pad - 4, 360);

    // Rows.
    let y = 458;
    for (const row of rows) {
      c.fillStyle = 'rgba(244,238,227,0.12)';
      c.fillRect(pad, y - 50, W - pad * 2, 2);
      c.font = '40px "Share Tech Mono", monospace';
      c.fillStyle = ui.ivorySecondary;
      c.fillText(row.label, pad, y);
      c.fillStyle = ui.ivory;
      c.fillText(row.value, W - pad - c.measureText(row.value).width, y);
      y += 84;
    }
    this.texture.needsUpdate = true;
  }
}

/** A board's ground and header: the title, the state as a mark and a word, the sample mark, a rule. */
export function header(c: CanvasRenderingContext2D, W: number, H: number, title: string, state: BoardState): void {
  const pad = 64;
  c.fillStyle = ui.panelDeep;
  c.fillRect(0, 0, W, H);
  c.fillStyle = ui.brass;
  c.fillRect(0, 0, W, 6);

  c.textBaseline = 'alphabetic';
  c.fillStyle = ui.ivory;
  c.font = '44px Michroma, sans-serif';
  spaced(c, title.toUpperCase(), pad, 112, 5);

  const colour = stateColour[state];
  const word = STATE_WORD[state];
  c.font = '40px "Share Tech Mono", monospace';
  const wordWidth = c.measureText(word).width;
  const right = W - pad - 52;
  c.fillStyle = ui.ivory;
  c.fillText(word, right - wordWidth, 108);
  c.fillStyle = colour;
  if (state === 'waiting') {
    // Waiting is a filled square: a shape as well as a colour.
    c.fillRect(right - wordWidth - 48, 80, 30, 30);
  } else {
    c.beginPath();
    c.arc(right - wordWidth - 33, 95, 15, 0, Math.PI * 2);
    c.fill();
  }

  // The sample mark.
  c.fillStyle = SAMPLE_MARK;
  c.font = '40px "Share Tech Mono", monospace';
  c.fillText('✱', W - pad - 22, 112);

  c.fillStyle = 'rgba(244,238,227,0.16)';
  c.fillRect(pad, 150, W - pad * 2, 2);
}

function spaced(c: CanvasRenderingContext2D, text: string, x: number, y: number, gap: number): void {
  for (const ch of text) {
    c.fillText(ch, x, y);
    x += c.measureText(ch).width + gap;
  }
}
