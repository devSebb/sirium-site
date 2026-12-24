import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  Vector2,
  type Material,
} from 'three';
import { SAMPLE_MARK, stateColour, ui } from '../../tokens';
import { Batch } from './kit';

/**
 * What a board hangs in. A dark frame that stands off the wall with the face set back in it,
 * a brass sill under it, a sheet of glass over the figures, and the light the face leaves on
 * the concrete round it. The frame and sill are the building's own finishes, so they keep its
 * hour and fade with it in the glasses; the face itself is a light and stays.
 */
const BORDER = 0.05;
/** A face hangs this far off its wall; the frame reaches back to the wall and a little forward of the face. */
const BACK = -0.066;
const FRONT = 0.02;
const REACH = 0.55;

/** How much of what the glass catches is shown: a glint, never a glare over the reading. */
const SHEEN = 0.3;
const hung: { frame: Material | null; brass: Material | null } = { frame: null, brass: null };
const glass = new MeshStandardMaterial({
  color: 0x000000,
  roughness: 0.34,
  metalness: 0,
  transparent: true,
  opacity: SHEEN,
  blending: AdditiveBlending,
  depthWrite: false,
});
const pools: ShaderMaterial[] = [];
const POOL = new Color(ui.ivory).multiplyScalar(0.05);

/** The building hands over the finishes its boards are framed in. */
export function frameBoards(frame: Material, brass: Material): void {
  hung.frame = frame;
  hung.brass = brass;
}

/** 1 as built; 0 as the glasses show it: the glass and the light on the wall go with the wall. */
export function fadeBoards(amount: number): void {
  glass.opacity = amount * SHEEN;
  for (const pool of pools) pool.uniforms.uAmount!.value = amount;
}

/** Hangs a face, `width` by `height` metres, in its frame. */
export function hang(face: Mesh, width: number, height: number): void {
  if (!hung.frame || !hung.brass) return;
  const w = width / 2;
  const h = height / 2;
  const frame = new Batch()
    .slab(-w - BORDER, w + BORDER, h, h + BORDER, BACK, FRONT)
    .slab(-w - BORDER, w + BORDER, -h - BORDER, -h, BACK, FRONT)
    .slab(-w - BORDER, -w, -h, h, BACK, FRONT)
    .slab(w, w + BORDER, -h, h, BACK, FRONT)
    .mesh(hung.frame, false);
  const sill = new Batch()
    .slab(-w - BORDER - 0.05, w + BORDER + 0.05, -h - BORDER - 0.028, -h - BORDER, BACK, 0.085)
    .mesh(hung.brass, false);

  const sheet = new Mesh(face.geometry, glass);
  sheet.position.z = 0.012;
  sheet.renderOrder = 2;

  const pool = new ShaderMaterial({
    uniforms: { uHalf: { value: new Vector2(w + BORDER, h + BORDER) }, uColour: { value: POOL }, uAmount: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uHalf;
      uniform vec3 uColour;
      uniform float uAmount;
      varying vec2 vAt;
      void main() {
        float away = length( max( abs( vAt ) - uHalf, 0.0 ) ) / ${REACH.toFixed(2)};
        gl_FragColor = vec4( uColour * exp( -away * away * 3.0 ) * uAmount, 1.0 );
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  pools.push(pool);
  const light = new Mesh(new PlaneGeometry(width + (BORDER + REACH) * 2.4, height + (BORDER + REACH) * 2.4), pool);
  light.position.z = BACK + 0.004;
  light.renderOrder = -1;

  face.add(frame, sill, sheet, light);
}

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

  constructor(content: BoardContent, width = 3.2, framed = false) {
    this.content = content;
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    // A board is a light: it shows its own colours whatever the hour, and it stays in the glasses.
    const material = new MeshBasicMaterial({ map: this.texture, toneMapped: false, transparent: true });
    this.mesh = new Mesh(new PlaneGeometry(width, (width * H) / W), material);
    if (framed) hang(this.mesh, width, (width * H) / W);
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
