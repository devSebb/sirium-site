/**
 * Warm Brutalism Orbital, web tier.
 *
 * The landing page adapts the daylight and stone of Sirium's design contract (the app's DESIGN.md)
 * and its look tokens (warm-brutalism.json). Cite a role; do not retype a hex elsewhere.
 */

export type LightState = 'day' | 'dusk' | 'night';

export const LIGHT_ORDER: LightState[] = ['day', 'dusk', 'night'];

/** Seconds. "Day, dusk, night: 0.6 s ease" (DESIGN.md §8). */
export const LIGHT_EASE = 0.6;
/** Seconds. "A board's value changes: one 0.35 s step" (DESIGN.md §8). */
export const STEP_EASE = 0.35;

export interface LookRoles {
  concreteWall: string;
  concreteFloor: string;
  cofferPanel: string;
  slitLight: string;
  inlayBrass: string;
  inlayLight: string;
  walnut: string;
  brass: string;
  felt: string;
  stonePale: string;
  frame: string;
  leaf: string;
  hermesCore: string;
  hermesShell: string;
  /** The Orbital outside: the sky, the ring's two tones, the far Hub, the lights on the land. */
  sky: {
    top: string;
    mid: string;
    horizon: string;
    ground: string;
    sun: string;
    ring: string;
    ringShade: string;
    spire: string;
    lights: string;
  };
}

export const look: Record<LightState, LookRoles> = {
  day: {
    concreteWall: '#BBA387',
    concreteFloor: '#9C8977',
    cofferPanel: '#FFE8B9',
    slitLight: '#FFF0D0',
    inlayBrass: '#C9A45C',
    inlayLight: '#F3E0B8',
    walnut: '#5A3A26',
    brass: '#B08D57',
    felt: '#864529',
    stonePale: '#D3B999',
    frame: '#3A3836',
    leaf: '#445837',
    hermesCore: '#7DF5C4',
    hermesShell: '#E2D6C4',
    sky: {
      top: '#9DB8D0',
      mid: '#C6D5DC',
      horizon: '#E9ECE4',
      ground: '#6A8A5A',
      sun: '#FFDEA9',
      ring: '#EFE8DC',
      ringShade: '#8FA8C8',
      spire: '#A59C8E',
      lights: '#FFE8B9',
    },
  },
  dusk: {
    concreteWall: '#9A826E',
    concreteFloor: '#7D7973',
    cofferPanel: '#FFE6C4',
    slitLight: '#FFE2C4',
    inlayBrass: '#C9A45C',
    inlayLight: '#F3E0B8',
    walnut: '#5A3A26',
    brass: '#B08D57',
    felt: '#864529',
    stonePale: '#B3AEA5',
    frame: '#3A3836',
    leaf: '#445837',
    hermesCore: '#7DF5C4',
    hermesShell: '#E2D6C4',
    sky: {
      top: '#2B2350',
      mid: '#C46A8A',
      horizon: '#F6A47B',
      ground: '#2F4A40',
      sun: '#FFD9A0',
      ring: '#F4E6D8',
      ringShade: '#9AA8D8',
      spire: '#54434F',
      lights: '#FFCF9A',
    },
  },
  night: {
    concreteWall: '#4D4446',
    concreteFloor: '#3C3A3E',
    cofferPanel: '#A8CBE0',
    slitLight: '#BFF5E1',
    inlayBrass: '#C9A45C',
    inlayLight: '#BFF5E1',
    walnut: '#3A2A20',
    brass: '#8A7048',
    felt: '#5A3448',
    stonePale: '#6A6670',
    frame: '#2A2A30',
    leaf: '#2F6A58',
    hermesCore: '#7DF5C4',
    hermesShell: '#CFC4B2',
    sky: {
      top: '#141A33',
      mid: '#1C2752',
      horizon: '#3A4A7A',
      ground: '#18262E',
      sun: '#DFE6F5',
      ring: '#9FB0D8',
      ringShade: '#5A6A9A',
      spire: '#171A2A',
      lights: '#FFCF9A',
    },
  },
};

/**
 * The five reserved state colours (DESIGN.md §5). Never decoration, never alone:
 * a state always carries its word.
 */
export const stateColour = {
  unbound: '#4F737C',
  working: '#39C7A8',
  waiting: '#F2BE62',
  stale: '#BA91C8',
  disconnected: '#77808D',
} as const;

/** The Steward's identity mint. Identity, not "working". */
export const identity = {
  mint: '#7DF5C4',
  /** Solid day variant from the look lab, so the core reads in daylight. */
  mintDay: '#2FBF96',
} as const;

/** Flat-screen palette (DESIGN.md §7, Sirium Workspace). */
export const ui = {
  graphite: '#1B1A18',
  panel: '#292624',
  panelDeep: '#201E1C',
  ivory: '#F4EEE3',
  ivorySecondary: '#DDD5C8',
  brass: '#C5A875',
  brassPressed: '#A88A56',
  ink: '#161412',
} as const;

/** The night aurora: one soft band from mint into a muted violet. */
export const aurora = { from: '#7DF5C4', to: '#6A5A9A' } as const;

/** Sample content is marked with a pale asterisk in a colour that is no state colour. */
export const SAMPLE_MARK = '#F7F3FF';

/** No pure black: the darkest lit surface (DESIGN.md §3). */
export const DARKEST = '#2A2A30';
