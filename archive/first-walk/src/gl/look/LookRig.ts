import { Color } from 'three';
import { LIGHT_EASE, look, type LightState, type LookRoles } from '../../tokens';

type ColourPick = (roles: LookRoles) => string;
type Levels = Record<LightState, number>;

/**
 * One building, three lights.
 *
 * Everything that changes between day, dusk and night is bound here, by role,
 * and eased together over 0.6 s. The architecture never moves.
 */
export class LookRig {
  private readonly colours: { target: Color; pick: ColourPick; from: Color; to: Color }[] = [];
  private readonly numbers: { apply: (value: number) => void; levels: Levels; from: number; to: number; now: number }[] = [];
  private progress = 1;
  private current: LightState;

  constructor(initial: LightState) {
    this.current = initial;
  }

  get state(): LightState {
    return this.current;
  }

  /** Binds a colour to a role of the look. */
  bind(target: Color, pick: ColourPick): Color {
    const value = new Color(pick(look[this.current]));
    target.copy(value);
    this.colours.push({ target, pick, from: value.clone(), to: value.clone() });
    return target;
  }

  /** Binds a number that has one level per light. */
  level(levels: Levels, apply: (value: number) => void): void {
    const value = levels[this.current];
    apply(value);
    this.numbers.push({ apply, levels, from: value, to: value, now: value });
  }

  set(state: LightState, immediate = false): void {
    if (state === this.current) {
      // Already on its way there: let the ease run, or finish it at once when asked to.
      if (immediate && this.progress < 1) {
        this.progress = 1;
        this.apply();
      }
      return;
    }
    for (const c of this.colours) {
      c.from.copy(c.target);
      c.to.set(c.pick(look[state]));
    }
    for (const n of this.numbers) {
      n.from = n.now;
      n.to = n.levels[state];
    }
    this.current = state;
    this.progress = immediate ? 1 : 0;
    this.apply();
  }

  /** Returns true while the light is still changing. */
  update(dt: number): boolean {
    if (this.progress >= 1) return false;
    this.progress = Math.min(1, this.progress + dt / LIGHT_EASE);
    this.apply();
    return true;
  }

  private apply(): void {
    const p = this.progress;
    const t = p * p * (3 - 2 * p);
    for (const c of this.colours) c.target.lerpColors(c.from, c.to, t);
    for (const n of this.numbers) {
      n.now = n.from + (n.to - n.from) * t;
      n.apply(n.now);
    }
  }
}
