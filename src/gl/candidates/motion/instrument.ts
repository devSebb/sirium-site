import { Color, Group, Mesh, MeshBasicMaterial, SphereGeometry, TorusGeometry } from 'three';
import { glow, TONE, type Frame } from '../kit';

/** Local coordinates of the moving figure. +X is the offering hand, +Z is forward.
 * The origin of the instrument, the two hand targets and the head turn are set
 * before each update. A study can move any of them before the arm IK runs. */
export interface Gesture extends Frame {
  t: number;
  phase: number;
  voice: number;
  yaw: number;
  pitch: number;
  right: import('three').Vector3;
  left: import('three').Vector3;
}
export type Instrument = (root: Group) => (g: Gesture) => void;

export const gold = TONE.light;
export const ivory = TONE.lightHot;
export const amber = TONE.amber;
export const mint = TONE.mint;
export const ink = (color: number = gold) => new MeshBasicMaterial({color, toneMapped:false});

export function ring(radius: number, width = .003, color: number = gold, span = 2 * Math.PI) {
  const circle = new Mesh(new TorusGeometry(radius, width, 7, 72, span), ink(color));
  circle.rotation.x = -Math.PI / 2;
  return circle;
}

const pearl = new SphereGeometry(1, 18, 12);
const warm = new Color(ivory);
const waiting = new Color(amber);
const accepted = new Color(mint);

/** A pin of white-hot light with a soft, coloured penumbra. */
export function light(radius = .018, color: number = gold) {
  const dot = new Mesh(pearl, ink(ivory));
  const halo = glow(color, 8, .85);
  dot.add(halo);
  dot.scale.setScalar(radius);
  return Object.assign(dot, {
    signal(wait: number, approve: number) {
      dot.material.color.copy(warm).lerp(waiting, wait).lerp(accepted, approve);
      halo.material.color.setHex(color).lerp(waiting, wait).lerp(accepted, approve);
    },
  });
}
