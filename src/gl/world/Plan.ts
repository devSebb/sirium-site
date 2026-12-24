/**
 * The headquarters, in plan. Metres. Floors are y = 0; you walk in along -z; east is +x.
 *
 * A door above five steps. A low vault. Then the hub: a tall square hall open to the sky
 * through one round eye, with a way out on each side. West, the trading floor, sunk and dark.
 * South, on the door's own axis, the shop: long and bright, ending in its sun. East, a
 * colonnade onto the garden, where the idea room stands as a tower. Along the garden's far
 * side, an arcade of more rooms. Its last arch has no room behind it: it opens onto an empty
 * hall, for the room you ask for. At the south end, one arch onto the Orbital.
 *
 * Every measure sits on the 2.4 m module unless a sight line asked otherwise.
 */
export const PLAN = {
  forecourt: -0.8,
  facade: { front: 10, back: 9.2, halfWidth: 7.2, top: 8.4 },
  door: { halfWidth: 1.5, spring: 2.67 },
  /** Five steps, top to bottom: half width and front edge. */
  steps: [
    { half: 2.2, front: 11.3 },
    { half: 3.1, front: 12.5 },
    { half: 4.1, front: 13.8 },
    { half: 5.2, front: 15.2 },
    { half: 6.4, front: 16.7 },
  ],
  rise: 0.16,
  wall: 0.6,
  /** The way in: the door's arch carried back as a vault through this block. */
  vestibule: { top: 5.2 },
  /** The hub. `eye` is the radius of the opening in its roof; `colonnade` the height of the east openings. */
  hub: { x: 0, z: -6.4, west: -9.6, east: 9.6, north: 3.2, south: -16, height: 16.8, eye: 3, colonnade: 7.2, pier: 0.9 },
  /** The low way into the trading floor. */
  /** The way to the trading floor: a stair down through the hub's floor, beginning at `head`, under its west wall. */
  stair: { half: 1.5, head: -3.6, rise: 0.2, tread: 0.32, steps: 30 },
  /** The trading floor is under the ground: `level` is its gallery, a stair below the hub. */
  trading: { x: -20.4, z: -6.4, level: -6, half: 7.2, height: 4.8, tiers: 3, drop: 0.4, tread: 1.2, table: 2, band: 3.2 },
  /** The shop: one long hall. Its sun hangs on the end wall. */
  shop: {
    west: -4,
    east: 4,
    north: -19.6,
    south: -43.6,
    height: 6,
    arch: { half: 1.8, spring: 1.6, top: 3.9 },
    columns: { x: 4.4, first: -20.8, pitch: 2.4, count: 10 },
    sun: { y: 2.6, radius: 2 },
  },
  /** The garden: east of the hub and the shop, as far as the arcade and the end wall. */
  garden: { walk: 4.9, east: 26, north: 8.6 },
  /** The idea room: a tower in the garden, with a low gallery inside each door. */
  idea: { x: 13.9, z: -34, half: 4.8, height: 12, gallery: 2.6, deep: 2.4, arch: { half: 1.2, spring: 1.2 } },
  /**
   * The arcade of more rooms. The last bay is a way through to the empty hall behind the row:
   * `hall` is that hall, centred on the last arch, from the back of the row east as far as `east`.
   */
  doors: {
    face: 26,
    back: 33.8,
    height: 7.2,
    rooms: [-34, -40, -46, -52, -58],
    inside: 2.7,
    arch: { half: 2, spring: 2.2 },
    hall: { east: 51.2, half: 7.2, height: 9.6 },
  },
  /** The south end: one arch onto the Orbital, and a balcony beyond it. */
  end: { z: -66, x: 18, arch: { half: 2.1, spring: 2.3 }, top: 7.6, balcony: -70.6 },
  /** Your desk, by the last arch. */
  desk: { x: 20.9, z: -63.7, top: 0.75 },
} as const;

/** The middle of the hub, where its table stands under the eye. */
export const HUB = PLAN.hub;

const ROW = PLAN.doors;
const LAST = ROW.rooms[ROW.rooms.length - 1];
/** The empty hall behind the row, by its inner faces. `axis` is the line of the arch you come in by. */
export const HALL = {
  west: ROW.back + PLAN.wall,
  east: ROW.hall.east,
  north: LAST + ROW.hall.half,
  south: LAST - ROW.hall.half,
  axis: LAST,
  height: ROW.hall.height,
} as const;
