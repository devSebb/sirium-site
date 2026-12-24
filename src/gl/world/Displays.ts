import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { ui } from '../../tokens';
import { hang, header, type BoardState } from './Boards';

/**
 * What hangs in a room: a board with a picture on it. A chart, a count by the
 * hour, a shelf of stock, ideas growing toward a room of their own.
 *
 * All of it is sample content, so every one carries the sample mark in its
 * header. Up and down are told by shape, never by colour: colour is for state.
 */
type Ctx = CanvasRenderingContext2D;
export type Painter = (c: Ctx, W: number, H: number) => void;

const MONO = '"Share Tech Mono", monospace';
const PAD = 64;
/** Ivory, thinned: the only ink these boards use beside the state mark. */
const ink = (alpha: number): string => `rgba(244,238,227,${alpha})`;

export class Display {
  readonly mesh: Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;

  /** `metres` wide on the wall, drawn on a sheet `w` by `h`, at `density` pixels to the unit. */
  constructor(
    private readonly title: string,
    private readonly state: BoardState,
    metres: number,
    private readonly w: number,
    private readonly h: number,
    private readonly density: number,
    private readonly paint: Painter,
    /** False for a face whose frame is built by the room it hangs in. */
    framed = true,
  ) {
    this.canvas.width = Math.round(w * density);
    this.canvas.height = Math.round(h * density);
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    const material = new MeshBasicMaterial({ map: this.texture, toneMapped: false, transparent: true });
    this.mesh = new Mesh(new PlaneGeometry(metres, (metres * h) / w), material);
    if (framed) hang(this.mesh, metres, (metres * h) / w);
    this.draw();
  }

  /** The picture itself, for a screen that is more than a flat card. */
  get map(): CanvasTexture {
    return this.texture;
  }

  /** The sheet it is drawn on: what the bake reads to know the light a screen gives. */
  get sheet(): HTMLCanvasElement {
    return this.canvas;
  }

  setOpacity(amount: number): void {
    (this.mesh.material as MeshBasicMaterial).opacity = amount;
    this.mesh.visible = amount > 0.004;
  }

  /** Draws again, for when the faces have loaded. */
  draw(): void {
    const c = this.canvas.getContext('2d')!;
    c.setTransform(this.density, 0, 0, this.density, 0, 0);
    c.setLineDash([]);
    header(c, this.w, this.h, this.title, this.state);
    this.paint(c, this.w, this.h);
    this.texture.needsUpdate = true;
  }
}

// ---------- The pieces a board is drawn from ----------

/** The same numbers every time: a board must not change between two looks at it. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function label(c: Ctx, text: string, x: number, y: number, size = 32): void {
  c.fillStyle = ui.ivorySecondary;
  c.font = `${size}px ${MONO}`;
  c.fillText(text, x, y);
}

function reading(c: Ctx, text: string, x: number, y: number, size: number): void {
  c.fillStyle = ui.ivory;
  c.font = `${size}px ${MONO}`;
  c.fillText(text, x, y);
}

function rightward(c: Ctx, text: string, x: number, y: number): void {
  c.fillText(text, x - c.measureText(text).width, y);
}

/** One large reading on the left, and two small ones stacked on the right. */
function lead(c: Ctx, W: number, name: string, value: string, size: number, side: [string, string][]): void {
  label(c, name, PAD, 226);
  reading(c, value, PAD - 4, 226 + size, size);
  let y = 226;
  for (const [key, figure] of side) {
    c.font = `36px ${MONO}`;
    c.fillStyle = ui.ivory;
    rightward(c, figure, W - PAD, y);
    c.fillStyle = ui.ivorySecondary;
    c.fillText(key, W * 0.56, y);
    y += 62;
  }
}

/** Rows of a name and a figure, ruled above. */
function rows(c: Ctx, W: number, list: [string, string][], y: number, gap: number, size = 40): void {
  for (const [name, figure] of list) {
    c.fillStyle = ink(0.12);
    c.fillRect(PAD, y - gap * 0.6, W - PAD * 2, 2);
    c.font = `${size}px ${MONO}`;
    c.fillStyle = ui.ivorySecondary;
    c.fillText(name, PAD, y);
    c.fillStyle = ui.ivory;
    rightward(c, figure, W - PAD, y);
    y += gap;
  }
}

/** Rows of a name, a figure and a bar that shows how full. */
function levels(c: Ctx, W: number, list: [string, string, number][], y: number, gap: number): void {
  for (const [name, figure, amount] of list) {
    c.font = `38px ${MONO}`;
    c.fillStyle = ui.ivorySecondary;
    c.fillText(name, PAD, y);
    c.fillStyle = ui.ivory;
    rightward(c, figure, W - PAD, y);
    c.fillStyle = ink(0.12);
    c.fillRect(PAD, y + 22, W - PAD * 2, 14);
    c.fillStyle = ink(0.82);
    c.fillRect(PAD, y + 22, (W - PAD * 2) * amount, 14);
    y += gap;
  }
}

/** A small triangle: up or down, told by its shape. */
function arrow(c: Ctx, x: number, y: number, size: number, up: boolean): void {
  c.beginPath();
  if (up) {
    c.moveTo(x, y);
    c.lineTo(x + size, y);
    c.lineTo(x + size / 2, y - size * 0.86);
  } else {
    c.moveTo(x, y - size * 0.86);
    c.lineTo(x + size, y - size * 0.86);
    c.lineTo(x + size / 2, y);
  }
  c.closePath();
  c.fill();
}

const whole = (value: number): string => Math.round(value).toLocaleString('en-US');

// ---------- The trading room ----------

/** The day's candles. A rising one is hollow, a falling one is filled. One line is yours. */
const markets: Painter = (c, W) => {
  lead(c, W, 'Portfolio today', '+ 1.24 %', 104, [
    ['Value', '284,910.00'],
    ['Positions', '7'],
  ]);

  const next = seeded(11);
  const candles: { open: number; close: number; high: number; low: number; volume: number }[] = [];
  let price = 3310;
  for (let i = 0; i < 52; i++) {
    const open = price;
    const close = open + (next() - 0.43) * 38;
    const high = Math.max(open, close) + next() * 14;
    const low = Math.min(open, close) - next() * 14;
    candles.push({ open, close, high, low, volume: 0.25 + next() * 0.75 });
    price = close;
  }
  // The line you drew: above everything so far, so nothing has crossed it.
  const yours = Math.ceil((Math.max(...candles.map((k) => k.high)) + 18) / 10) * 10;
  const floor = Math.min(...candles.map((k) => k.low)) - 10;
  const ceiling = yours + 16;

  const x0 = PAD;
  const x1 = W - PAD - 118;
  const y0 = 380;
  const y1 = 636;
  const y = (value: number): number => y1 - ((value - floor) / (ceiling - floor)) * (y1 - y0);

  // The scale.
  c.font = `26px ${MONO}`;
  const step = Math.max(20, Math.round((ceiling - floor) / 4 / 10) * 10);
  for (let tick = Math.ceil(floor / step) * step; tick < yours - step * 0.4; tick += step) {
    c.fillStyle = ink(0.08);
    c.fillRect(x0, y(tick), x1 - x0, 2);
    c.fillStyle = ui.ivorySecondary;
    rightward(c, whole(tick), W - PAD, y(tick) + 9);
  }

  // Your line.
  c.strokeStyle = ink(0.7);
  c.lineWidth = 2;
  c.setLineDash([14, 10]);
  c.beginPath();
  c.moveTo(x0, y(yours));
  c.lineTo(x1, y(yours));
  c.stroke();
  c.setLineDash([]);
  c.fillStyle = ui.ivory;
  c.fillText('Your line', x0, y(yours) - 12);
  rightward(c, whole(yours), W - PAD, y(yours) + 9);

  const pitch = (x1 - x0) / candles.length;
  const body = pitch * 0.58;
  candles.forEach((k, i) => {
    const x = x0 + pitch * i + (pitch - body) / 2;
    const mid = x + body / 2;
    const top = y(Math.max(k.open, k.close));
    const bottom = Math.max(y(Math.min(k.open, k.close)), top + 3);
    const rising = k.close >= k.open;
    c.strokeStyle = c.fillStyle = rising ? ui.ivory : ink(0.6);
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(mid, y(k.high));
    c.lineTo(mid, top);
    c.moveTo(mid, bottom);
    c.lineTo(mid, y(k.low));
    c.stroke();
    if (rising) c.strokeRect(x, top, body, bottom - top);
    else c.fillRect(x, top, body, bottom - top);
    // What changed hands, under each.
    c.fillStyle = ink(0.2);
    c.fillRect(x, 690 - k.volume * 36, body, k.volume * 36);
  });
};

const watchlist: Painter = (c, W) => {
  const list: [string, number][] = [
    ['Index A', 0.8],
    ['Index B', -0.3],
    ['Metals', 1.1],
    ['Energy', -0.6],
    ['Bonds 10y', 0.1],
  ];
  list.forEach(([name, change], i) => {
    const y = 250 + i * 100;
    c.fillStyle = ink(0.12);
    c.fillRect(PAD, y - 62, W - PAD * 2, 2);
    c.font = `40px ${MONO}`;
    c.fillStyle = ui.ivorySecondary;
    c.fillText(name, PAD, y);

    // How it went today, as a line.
    const next = seeded(31 + i * 7);
    c.strokeStyle = ink(0.85);
    c.lineWidth = 3;
    c.beginPath();
    let level = 0;
    for (let k = 0; k < 22; k++) {
      level += (next() - 0.5 + change * 0.06) * 12;
      const px = 400 + k * 11;
      const py = y - 14 - level;
      if (k === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.stroke();

    c.fillStyle = ui.ivory;
    const figure = `${Math.abs(change).toFixed(1)} %`;
    const width = c.measureText(figure).width;
    c.fillText(figure, W - PAD - width, y);
    arrow(c, W - PAD - width - 40, y - 2, 24, change >= 0);
  });
};

const holdings: Painter = (c, W) => {
  levels(c, W, [
    ['Equities', '46 %', 0.46],
    ['Cash', '22 %', 0.22],
    ['Bonds', '18 %', 0.18],
    ['Other', '14 %', 0.14],
  ], 250, 118);
};

// ---------- The shop ----------

/** Orders by the hour: the hours gone are filled, this hour is brightest, the hours to come are outlined. */
const orders: Painter = (c, W) => {
  lead(c, W, 'Orders since midnight', '126', 132, [
    ['Revenue', '6,480.40'],
    ['Failed at payment', '1'],
  ]);

  const next = seeded(5);
  const x0 = PAD;
  const x1 = W - PAD;
  const y1 = 640;
  const tall = 222;
  const pitch = (x1 - x0) / 24;
  const now = 17;
  for (let hour = 0; hour < 24; hour++) {
    const swell = Math.exp(-(((hour - 13) / 5.5) ** 2));
    const value = (0.12 + 0.82 * swell) * (0.78 + next() * 0.3);
    const x = x0 + pitch * hour + 6;
    const height = value * tall;
    if (hour > now) {
      c.strokeStyle = ink(0.24);
      c.lineWidth = 2;
      c.strokeRect(x + 1, y1 - height, pitch - 14, height);
    } else {
      c.fillStyle = hour === now ? ui.ivory : ink(0.5);
      c.fillRect(x, y1 - height, pitch - 12, height);
    }
  }
  c.fillStyle = ink(0.3);
  c.fillRect(x0, y1, x1 - x0, 2);
  c.font = `26px ${MONO}`;
  c.fillStyle = ui.ivorySecondary;
  for (const hour of [0, 6, 12, 18]) c.fillText(String(hour).padStart(2, '0'), x0 + pitch * hour + 6, 684);
  rightward(c, '24', x1, 684);
};

const stock: Painter = (c, W) => {
  levels(c, W, [
    ['Ceramic cup', '164', 0.82],
    ['Linen apron', '71', 0.55],
    ['Olive oil 500 ml', 'Low  9', 0.1],
    ['Brass hook', '230', 0.67],
    ['Notebook', '52', 0.4],
  ], 240, 98);
};

/** The storefront as a customer sees it: six things for sale. */
const storefront: Painter = (c, W, H) => {
  const gap = 24;
  const x0 = PAD;
  const y0 = 190;
  const width = (W - PAD * 2 - gap * 2) / 3;
  const height = (H - y0 - 34 - gap) / 2;
  const prices = ['24.00', '38.00', '12.50', '9.00', '16.00', '21.00'];
  for (let i = 0; i < 6; i++) {
    const x = x0 + (i % 3) * (width + gap);
    const y = y0 + Math.floor(i / 3) * (height + gap);
    c.strokeStyle = ink(0.3);
    c.lineWidth = 2;
    c.strokeRect(x, y, width, height);
    // The thing itself, as a plain shape.
    c.fillStyle = ink(0.2);
    const cx = x + width / 2;
    const base = y + height - 78;
    c.beginPath();
    if (i % 3 === 0) {
      c.moveTo(cx - 42, base);
      c.lineTo(cx - 42, base - 62);
      c.arc(cx, base - 62, 42, Math.PI, 0);
      c.lineTo(cx + 42, base);
    } else if (i % 3 === 1) {
      c.arc(cx, base - 52, 52, 0, Math.PI * 2);
    } else {
      c.rect(cx - 50, base - 96, 100, 96);
    }
    c.fill();
    c.fillStyle = ink(0.45);
    c.fillRect(x + 18, y + height - 40, 92, 10);
    c.font = `28px ${MONO}`;
    c.fillStyle = ui.ivory;
    rightward(c, prices[i], x + width - 18, y + height - 26);
  }
};

// ---------- The idea room ----------

interface Idea {
  x: number;
  y: number;
  /** 0 a seed, 1 growing, 2 ready for a room. */
  stage: 0 | 1 | 2;
  name?: string;
}

const IDEAS: Idea[] = [
  { x: 0.02, y: 0.22, stage: 0 },
  { x: 0.05, y: 0.62, stage: 0 },
  { x: 0.09, y: 0.94, stage: 0 },
  { x: 0.12, y: 0.4, stage: 0 },
  { x: 0.16, y: 0.74, stage: 0 },
  { x: 0.19, y: 0.06, stage: 0 },
  { x: 0.22, y: 0.52, stage: 0 },
  { x: 0.08, y: 0.03, stage: 0 },
  { x: 0.38, y: 0.16, stage: 1, name: 'Pricing by seat' },
  { x: 0.44, y: 0.62, stage: 1, name: 'Roof garden' },
  { x: 0.34, y: 0.92, stage: 1 },
  { x: 0.6, y: 0.36, stage: 1, name: 'First film' },
  { x: 0.58, y: 0.9, stage: 1, name: 'Podcast' },
  { x: 0.9, y: 0.44, stage: 2, name: 'Launch' },
];
/** Which grew from which. The last three are the line that reached a room. */
const GREW: [number, number][] = [
  [0, 8], [5, 8], [7, 8], [1, 9], [6, 9], [4, 10], [2, 10], [10, 12], [9, 13],
  [3, 8], [8, 11], [11, 13],
];

/** Ideas as they grow: seeds on the left, and on the right the one that is ready for a room. */
const ideas: Painter = (c, W) => {
  lead(c, W, 'Ideas growing', '14', 132, [
    ['Ready for a room', '1'],
    ['New this week', '5'],
  ]);

  const x0 = PAD + 12;
  const x1 = W - PAD - 12;
  const y0 = 408;
  const y1 = 630;
  const at = (idea: Idea): [number, number] => [x0 + idea.x * (x1 - x0), y0 + idea.y * (y1 - y0)];

  GREW.forEach(([from, to], i) => {
    const [ax, ay] = at(IDEAS[from]);
    const [bx, by] = at(IDEAS[to]);
    const main = i >= GREW.length - 3;
    c.strokeStyle = main ? ink(0.9) : ink(0.26);
    c.lineWidth = main ? 3 : 2;
    c.beginPath();
    c.moveTo(ax, ay);
    c.bezierCurveTo((ax + bx) / 2, ay, (ax + bx) / 2, by, bx, by);
    c.stroke();
  });

  for (const idea of IDEAS) {
    const [x, y] = at(idea);
    if (idea.stage === 0) {
      c.fillStyle = ink(0.6);
      c.beginPath();
      c.arc(x, y, 6, 0, Math.PI * 2);
      c.fill();
      continue;
    }
    const radius = idea.stage === 1 ? 13 : 24;
    c.fillStyle = ui.panelDeep;
    c.strokeStyle = ui.ivory;
    c.lineWidth = idea.stage === 1 ? 2.5 : 3;
    c.beginPath();
    c.arc(x, y, radius, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = ui.ivory;
    c.beginPath();
    c.arc(x, y, idea.stage === 1 ? 4 : 10, 0, Math.PI * 2);
    c.fill();
    if (idea.stage === 2) {
      c.strokeStyle = ink(0.5);
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y, 36, 0, Math.PI * 2);
      c.stroke();
    }
    if (!idea.name) continue;
    if (idea.stage === 2) {
      c.font = `36px ${MONO}`;
      c.fillStyle = ui.ivory;
      c.fillText(idea.name, x - c.measureText(idea.name).width / 2, y - 54);
    } else {
      // Above the node: the lines leave it sideways.
      c.font = `26px ${MONO}`;
      c.fillStyle = ui.ivorySecondary;
      c.fillText(idea.name, x - c.measureText(idea.name).width / 2, y - radius - 12);
    }
  }

  c.font = `26px ${MONO}`;
  c.fillStyle = ui.ivorySecondary;
  c.fillText('Seed', x0 - 12, 690);
  c.fillText('Growing', x0 + 0.42 * (x1 - x0), 690);
  rightward(c, 'Ready for a room', W - PAD, 690);
};

const notes: Painter = (c, W) => {
  rows(c, W, [
    ['Voice note', '07:12'],
    ['Sketch · roof garden', 'Tue'],
    ['Link · pricing by seat', 'Mon'],
    ['Photo · whiteboard', 'Mon'],
    ['Voice note', 'Sun'],
  ], 250, 100, 38);
};

const research: Painter = (c, W) => {
  label(c, 'Agents reading around', PAD, 226);
  reading(c, 'Launch', PAD - 4, 344, 112);
  rows(c, W, [
    ['Sources read', '12'],
    ['Questions open', '3'],
    ['Drafts', '1'],
  ], 468, 92);
};

/** A room's three boards: the large one on its back wall, and one on each side. */
export interface RoomBoards {
  main: [title: string, paint: Painter];
  north: [title: string, paint: Painter];
  south: [title: string, paint: Painter];
}

export const TRADING: RoomBoards = { main: ['Markets', markets], north: ['Watchlist', watchlist], south: ['Holdings', holdings] };
export const SHOP: RoomBoards = { main: ['Orders', orders], north: ['Stock', stock], south: ['Storefront', storefront] };
export const IDEA: RoomBoards = { main: ['Ideas', ideas], north: ['Notes', notes], south: ['Research', research] };

// ---------- A room that was only just drawn ----------
// Nothing is bound to its boards yet. So each shows its form and no figure: what it will
// hold, in outline, the way an unbound room stands on the table as an outline.

function outline(c: Ctx, dashed = false): void {
  c.strokeStyle = ink(dashed ? 0.3 : 0.42);
  c.lineWidth = 2.5;
  c.setLineDash(dashed ? [12, 10] : []);
}

/** What every unbound board says at its foot. */
function unbound(c: Ctx, W: number, H: number): void {
  c.setLineDash([]);
  c.fillStyle = ink(0.12);
  c.fillRect(PAD, H - 92, W - PAD * 2, 2);
  label(c, 'No source yet', PAD, H - 40, 30);
}

/** The room's own board: what it is bound to, and the weeks ahead, ruled and empty. */
const launch: Painter = (c, W, H) => {
  lead(c, W, 'Bound to', 'Nothing yet', 96, [
    ['Sources', '0'],
    ['Agents', '0'],
  ]);
  const x0 = PAD;
  const span = W - PAD * 2;
  outline(c, true);
  [[0.02, 0.3], [0.2, 0.42], [0.5, 0.36]].forEach(([from, length], lane) => {
    c.strokeRect(x0 + from * span, 404 + lane * 58, length * span, 34);
  });
  c.setLineDash([]);
  c.fillStyle = ink(0.3);
  c.font = `26px ${MONO}`;
  for (let week = 0; week < 6; week++) {
    const x = x0 + (week / 6) * span;
    c.fillRect(x, 388, 2, 186);
    c.fillText(`Wk ${week + 1}`, x + 12, 600);
  }
  unbound(c, W, H);
};

/** Things to do: the boxes, and nothing beside them. */
const tasks: Painter = (c, W, H) => {
  outline(c);
  for (let row = 0; row < 3; row++) {
    const y = 196 + row * 72;
    c.strokeRect(PAD, y, 34, 34);
    c.fillStyle = ink(0.14);
    c.fillRect(PAD + 64, y + 16, (W - PAD * 2 - 64) * (0.9 - row * 0.16), 3);
  }
  unbound(c, W, H);
};

/** Money: a reading with no figure, and a bar with nothing in it. */
const budget: Painter = (c, W, H) => {
  label(c, 'Spent', PAD, 214, 30);
  reading(c, '—', PAD - 4, 318, 104);
  c.font = `36px ${MONO}`;
  c.fillStyle = ui.ivorySecondary;
  rightward(c, 'of —', W - PAD, 318);
  outline(c);
  c.strokeRect(PAD, 356, W - PAD * 2, 34);
  unbound(c, W, H);
};

/** Who works here: five seats, none taken. */
const seats: Painter = (c, W, H) => {
  label(c, 'Seats taken', PAD, 214, 30);
  c.font = `36px ${MONO}`;
  c.fillStyle = ui.ivory;
  rightward(c, '0 of 5', W - PAD, 214);
  outline(c, true);
  const gap = (W - PAD * 2) / 5;
  for (let seat = 0; seat < 5; seat++) {
    c.beginPath();
    c.arc(PAD + gap * (seat + 0.5), 322, 44, 0, Math.PI * 2);
    c.stroke();
  }
  unbound(c, W, H);
};

/** What the world says back: the axes of a chart, and a level line where the readings will go. */
const signals: Painter = (c, W, H) => {
  label(c, 'Readings', PAD, 214, 30);
  c.font = `36px ${MONO}`;
  c.fillStyle = ui.ivory;
  rightward(c, 'None', W - PAD, 214);
  outline(c);
  c.beginPath();
  c.moveTo(PAD, 246);
  c.lineTo(PAD, 404);
  c.lineTo(W - PAD, 404);
  c.stroke();
  outline(c, true);
  c.beginPath();
  c.moveTo(PAD + 16, 338);
  c.lineTo(W - PAD, 338);
  c.stroke();
  unbound(c, W, H);
};

/** A new room's boards: its own, and four beside it. */
export const LAUNCH: { main: [title: string, paint: Painter]; beside: [title: string, paint: Painter][] } = {
  main: ['Launch', launch],
  beside: [['Tasks', tasks], ['Budget', budget], ['Agents', seats], ['Signals', signals]],
};
