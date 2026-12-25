import type { Group } from 'three';
import { page, valet } from './Service';
import { archivist, sol } from './House';
import { owl, orrery } from './Familiars';

export interface Study {
  root: Group;
  pose(seconds: number, greeting: number): void;
}

/** Each design has its own proportions, materials and gesture. Only the stage is shared. */
export const studies = [
  {
    id: 'valet',
    create: valet,
    name: 'The Valet',
    tone: 'Formal',
    angle: 0.22,
    light: '#876849',
    copy: 'A quiet host in a tailored coat. He greets you with a bow, keeps the tea level and brings you one decision at a time.',
    line: 'Good morning. I have one release for your approval.',
  },
  {
    id: 'owl',
    create: owl,
    name: 'The Owl',
    tone: 'Wise',
    angle: -0.22,
    light: '#77654b',
    copy: 'A little bronze and porcelain owl, inspired by Athena. A tilt of the head says it’s listening. Its wings open when it finds a connection between rooms.',
    line: 'This looks familiar. Shall we revisit your notes?',
  },
  {
    id: 'archivist',
    create: archivist,
    name: 'The Archivist',
    tone: 'Architectural',
    angle: -0.27,
    light: '#496864',
    copy: 'The arch you just walked through, brought to life. A tiny portico frames its expression. The open ledger is where it keeps your place.',
    line: 'We left off in Engineering. Your build is ready.',
  },
  {
    id: 'page',
    create: page,
    name: 'The Page',
    tone: 'Playful',
    angle: 0.28,
    light: '#955132',
    copy: 'A pocket-sized courier with a dispatch bag. A cheerful wave lets you know there’s news. When you’re busy, the message stays in the bag.',
    line: 'You have a delivery from the shop!',
  },
  {
    id: 'orrery',
    create: orrery,
    name: 'The Orrery',
    tone: 'Abstract',
    angle: 0.02,
    light: '#49576f',
    copy: 'A living astronomical instrument. Each planet could represent an agent. As the team works, you could read its progress in the spacing of the orbits.',
    line: 'Three agents are working. One is waiting for you.',
  },
  {
    id: 'sol',
    create: sol,
    name: 'Sol',
    tone: 'Joyful',
    angle: -0.2,
    light: '#995d39',
    copy: 'A winged sun carrying a miniature world. Sol dips in greeting, then beams when a project ships. Designed to read clearly even at desktop scale.',
    line: 'All clear. Your release is live!',
  },
];
