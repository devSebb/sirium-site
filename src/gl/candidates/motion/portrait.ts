import type { Group } from 'three';
import { Engraving } from './etch';
import { sculpt, type Human } from './sculpt';
import { coiffure } from './locks';
import type { Finish } from './projection';
import type { Gesture } from './instrument';
import { arcadeHead } from './arcadeHead';
import { bridgeHead } from './bridgeHead';
import { dialHead } from './dialHead';

export type Sitter = Human | 'bridge' | 'dial' | 'arcade';
export const machine = (id: Sitter) => id === 'bridge' || id === 'dial' || id === 'arcade';

export function portrait(head: Group, id: Sitter, m: Finish): ((g: Gesture) => void) | undefined {
  if (id === 'dial') return dialHead(head,m);
  if (id === 'bridge') return bridgeHead(head,m);
  if (id === 'arcade') return arcadeHead(head,m);
  const pen = new Engraving();
  const bust = sculpt(id,pen);
  coiffure(id,bust,pen);
  // 0 section, 1 fluting, 2 stipple, 3 glass, 4 continuous contours, 5 close crop.
  const mode = id === 'contour' ? 4 : id === 'atrium' ? 5 : id === 'baton' || id === 'iris' ? 1 : id === 'folio' || id === 'palimpsest' ? 2 :
    id === 'index' || id === 'murmuration' ? 3 : 0;
  const action = pen.mount(head, m, mode, id === 'eclipse');
  return g => {
    action.value = g.weight.thinking + .68*g.weight['needs-you'];
  };
}
