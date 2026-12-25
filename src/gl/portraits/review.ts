import { Group } from 'three';
import type { Stage } from '../Stage';
import { picker } from '../auditions/review';
import { cast, Persona, type Intent, type Projection } from './Persona';

/** One mark and one moving light for the whole cast. A selection changes
 * the visible portrait without interrupting an arrival or a call. */
export function review(id: string, stage: Stage): Projection | undefined {
  const first = cast.findIndex((design) => design.id === id);
  if (first < 0) return;
  const root = new Group();
  const models = new Map<number, Persona>();
  let active = new Persona(cast[first], true);
  models.set(first, active);
  const relay = active.relay;
  let intent: Intent = 'rest';
  let tracking = 0;
  let pitch = 0;

  picker('guide', cast, first, stage, (i) => {
    active = models.get(i) ?? new Persona(cast[i], true);
    models.set(i, active);
    active.pose(intent, 0, relay.presence, true, tracking, pitch);
    root.clear();
    root.add(active.root);
  });

  return {
    root,
    relay,
    pose(next, dt, appearance, snap, yaw, tilt) {
      intent = next;
      tracking = yaw;
      pitch = tilt;
      active.pose(intent, dt, appearance, snap, tracking, pitch);
    },
  };
}
