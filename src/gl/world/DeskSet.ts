import { Group } from 'three';
import { Constellation } from '../instruments/Constellation';
import { Relief } from '../instruments/Relief';
import { SalesSun } from '../instruments/SalesSun';
import type { LookRig } from '../look/LookRig';
import type { Building } from './Building';
import { PLAN } from './Plan';

/**
 * What the glasses leave on your desk: each room's instrument, in small.
 * The market as land, the day's sales as a sun, the wall of ideas. Light only; no mass.
 */
export class DeskSet {
  readonly group = new Group();
  private readonly relief: Relief;
  private readonly sun: SalesSun;
  private readonly notes: Constellation;
  private shown = -1;

  constructor(rig: LookRig, building: Building) {
    const d = PLAN.desk;
    // Each is turned to face where you sit.
    const turn = 0.6;

    this.relief = new Relief(rig, 0.44, 22, 0.12, building.finishes.brass);
    this.relief.group.position.set(d.x - 0.6, d.top + 0.002, d.z - 0.04);
    this.relief.group.rotation.y = turn - Math.PI / 2;
    this.relief.set(1);

    this.sun = new SalesSun(rig, 0.17);
    this.sun.group.position.set(d.x - 0.06, d.top + 0.2, d.z - 0.27);
    this.sun.group.rotation.y = turn;
    this.sun.set(1);

    this.notes = new Constellation(rig, 0.3, 0.36, false);
    this.notes.group.position.set(d.x + 0.3, d.top + 0.012, d.z - 0.3);
    this.notes.group.rotation.y = turn;
    this.notes.set(1, 0);

    this.group.add(this.relief.group, this.sun.group, this.notes.group);
    this.set(0);
  }

  /** 1 in the glasses, 0 in the building. */
  set(shown: number): void {
    if (shown === this.shown) return;
    this.shown = shown;
    this.relief.setOpacity(shown);
    this.sun.setOpacity(shown);
    this.notes.setOpacity(shown);
  }

  draw(): void {
    this.sun.draw();
  }
}
