import {
  CanvasTexture, CircleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, Shape, ShapeGeometry, TorusGeometry, Vector2,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ui } from '../../tokens';
import { Bounce, dial } from './Joinery';
import { Batch } from './kit';
import { Constellation } from '../instruments/Constellation';
import { Relief } from '../instruments/Relief';
import { SalesSun } from '../instruments/SalesSun';
import type { LookRig } from '../look/LookRig';
import type { Building } from './Building';
import { furnishStudy } from './Study';
import { PLAN } from './Plan';

/**
 * What the glasses leave on your desk: each room's instrument, in small.
 * The market as land, the day's sales as a sun, the wall of ideas. The desk objects stay solid.
 */
export class DeskSet {
  readonly group = new Group();
  private readonly relief: Relief;
  private readonly sun: SalesSun;
  private readonly notes: Constellation;
  private readonly glow: Bounce;
  private readonly glass = new MeshBasicMaterial({ color: ui.graphite, transparent: true, depthWrite: false });
  private readonly trace = new MeshBasicMaterial({ transparent: true, depthWrite: false });
  private shown = -1;

  constructor(rig: LookRig, building: Building) {
    furnishStudy(this.group, rig, building);
    const d = PLAN.desk;
    // The keyboard and notebook stay put before, during and after the simulation.
    const { x, z, top } = d;
    const dark = new Batch();
    const paper = new Batch();
    const bronze = new Batch();
    const shadow = new Bounce(rig);
    const glow = this.glow = new Bounce(rig);
    const deck = z + 0.206;
    // Staggered key rows and a metal reveal between the body and its keycaps.
    bronze.add(new RoundedBoxGeometry(.521, .002, .181, 1, .00085).translate(x, top + .006, deck));
    const legends = document.createElement('canvas');
    legends.width = 1040;
    legends.height = 360;
    const ctx = legends.getContext('2d')!;
    const rows = ['·1234567890-=⌫↖', '⇥QWERTYUIOP[]↵↑', '⇪ASDFGHJKL;:#+↓', '⇧ZXCVBNM,./⇧←→↓', '·⌃⌥⌘·     ·⌘⌥⌃·'];
    ctx.font = '600 21px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ui.ivory;
    dark.add(new RoundedBoxGeometry(0.52, 0.017, 0.18, 2, 0.007).translate(x, top + 0.009, deck));
    for (let row = 0; row < 5; row++) {
      const v = deck + (row - 2) * 0.032;
      for (let i = -7; i <= 7; i++) {
        if (row === 4 && Math.abs(i) < 3 && i !== 0) continue;
        const half = row === 4 && i === 0 ? 0.078 : 0.014;
        const step = (row === 1 || row === 3) && i > -7 && i < 7 ? .003 : 0;
        const u = x + i * .033 + step;
        const bank = row === 0 && i === -7 ? bronze : paper;
        bank.slab(u - half, u + half, top + .017, top + .026 - row * .0008, v - .013, v + .013);
        ctx.fillText(rows[row][i + 7], 520 + (u - x) * 2000, 180 + (v - deck) * 2000);
      }
    }
    // The legends share one atlas. Its angle matches the fall of the key bed.
    const lettering = new Mesh(new PlaneGeometry(.52, .18), new MeshBasicMaterial({
      color: ui.panel, alphaMap: new CanvasTexture(legends), transparent: true, depthWrite: false,
    }));
    lettering.rotation.x = -Math.PI / 2 - .025;
    lettering.position.set(x, top + .0252, deck);
    this.group.add(lettering);
    shadow.stamp(x, top + 0.0006, deck, 0.86, 0.38, -0.85);
    const book = x + 0.421;
    dark.add(new RoundedBoxGeometry(0.194, 0.022, 0.255, 1, 0.005).translate(book, top + 0.011, deck));
    paper.slab(book - 0.093, book + 0.095, top + 0.004, top + 0.017, deck - 0.125, deck + 0.13);
    bronze.slab(book - 0.067, book - 0.063, top + 0.021, top + 0.023, deck - 0.123, deck + 0.123);
    bronze.add(new TorusGeometry(0.016, 0.001, 4, 28).rotateX(Math.PI / 2).translate(book + 0.01, top + 0.022, deck));
    // Capped pen, held by the cover's loop.
    const pen = (r: number, a: number, b: number) => new CylinderGeometry(r, r, b - a, 12)
      .rotateX(Math.PI / 2).translate(book - .107, top + .012, deck + (a + b) * .5);
    dark.add(pen(.006, -.09, .083));
    for (const v of [-.09, -.028, .078]) bronze.add(pen(.0065, v, v + .005));
    bronze.slab(book - .109, book - .106, top + .018, top + .02, deck - .09, deck - .039);
    dark.add(pen(.01, .012, .055));
    shadow.stamp(book, top + 0.0006, deck, 0.37, 0.4, -0.7);
    const keys = new MeshStandardMaterial({ color: ui.ivorySecondary, roughness: 0.76 });
    const ink = new MeshStandardMaterial({ color: ui.panelDeep, roughness: 0.66 });
    const trim = new MeshStandardMaterial({ color: ui.brass, roughness: 0.33, metalness: 0.72 });
    this.group.add(dark.mesh(ink, false), paper.mesh(keys, false), bronze.mesh(trim, false));
    shadow.into(this.group);

    // Each is turned to face where you sit.
    const turn = 0.6;

    this.relief = new Relief(rig, 0.4, 22, 0.13, trim);
    this.relief.group.position.set(d.x - 0.58, d.top + 0.004, d.z - 0.065);
    this.relief.group.rotation.y = turn - Math.PI / 2;
    this.relief.set(1);

    this.sun = new SalesSun(rig, 0.17);
    this.sun.group.position.set(d.x - 0.195, d.top + 0.208, d.z - 0.179);
    this.sun.group.rotation.y = turn;
    this.sun.set(1);

    this.notes = new Constellation(rig, 0.3, 0.36, false);
    this.notes.group.position.set(d.x + 0.233, d.top + 0.027, d.z - 0.22);
    this.notes.group.rotation.y = turn;
    this.notes.set(1, 0);

    // Dark translucent glass keeps the readouts legible against the changing sky.
    const round = new Mesh(new CircleGeometry(.169, 84), this.glass);
    round.position.z = -.005;
    this.sun.group.add(round);
    const shape = new Shape();
    shape.moveTo(-.164, -.012);
    shape.lineTo(-.164, .224);
    shape.absarc(0, .224, .164, Math.PI, 0, true);
    shape.lineTo(.164, -.012);
    shape.closePath();
    const arch = new Mesh(new ShapeGeometry(shape, 28), this.glass);
    arch.position.z = -.017;
    this.notes.group.add(arch);
    const border = new Shape(shape.getPoints(32));
    const opening = shape.getPoints(32).map(p => new Vector2(p.x * .985, p.y * .988 + .002));
    border.holes.push(new Shape(opening.reverse()));
    const rim = new Mesh(new ShapeGeometry(border), this.trace);
    rim.position.z = -.016;
    this.notes.group.add(rim);

    // Reflected light and a pair of registration marks anchor the projections to the desk.
    const marks = new Batch();
    rig.bind(this.trace.color, r => r.inlayLight);
    for (const instrument of [this.sun, this.notes]) {
      const p = instrument.group.position;
      marks.add(dial(p.x, top + 0.003, p.z, 0.112, 0.002, 64));
      marks.add(dial(p.x, top + 0.003, p.z, 0.124, 0.001, 64));
      glow.stamp(p.x, top + 0.002, p.z, 0.44, 0.365, 0.42);
    }
    glow.stamp(x - 0.58, top + 0.002, z - 0.065, 0.7, 0.7, 0.43);
    glow.into(this.group);
    this.group.add(marks.mesh(this.trace, false), this.relief.group, this.sun.group, this.notes.group);
    this.set(0);
  }

  /** 1 in the glasses, 0 in the building. */
  set(shown: number): void {
    if (shown === this.shown) return;
    this.shown = shown;
    this.trace.opacity = shown * 0.83;
    this.glow.set(shown);
    this.glass.opacity = shown * .638;
    this.relief.setOpacity(shown);
    this.sun.setOpacity(shown);
    this.notes.setOpacity(shown);
  }

  draw(): void {
    this.sun.draw();
  }
}
