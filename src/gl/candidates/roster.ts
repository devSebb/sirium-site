import { CylinderGeometry, Group, Mesh } from 'three';
import type { Stage } from '../Stage';
import { picker } from '../auditions/review';
import { Moods, TONE, finish, type Candidate, type Frame, type Mood } from './kit';

// Each design loads on its own, so one file that is mid-edit cannot take the studio down.
const files = import.meta.glob<Record<string, () => Candidate>>(['./*.ts', '!./kit.ts', '!./roster.ts']);
const lazy = (file: string, name: string) => async () => (await files['./' + file + '.ts']())[name]();

export type Family = 'Robot' | 'Humanoid' | 'Drone' | 'Light' | 'Hologram' | 'Creature' | 'Object' | 'Abstract';

/** How the studio arranges them. */
export const GROUPS = ['New takes', 'Figures', 'Holograms', 'Machines and objects', 'Creatures', 'Light and form'] as const;
export type Group_ = (typeof GROUPS)[number];

export interface Entry {
  id: string;
  create: () => Promise<Candidate>;
  name: string;
  family: Family;
  /** One word for the feeling. */
  tone: string;
  /** The idea in a sentence. */
  idea: string;
  /** How it behaves, for the detail page. */
  copy: string;
  /** A sample line in its voice. */
  line: string;
  /** Why it belongs in this building. */
  fits: string;
  /** How the final asset would be made. */
  build: string;
  /** Backdrop tint for its card. */
  light: string;
  /** Portrait framing: the height the lens centres on and the height it shows, in metres. */
  frame: [centre: number, height: number];
  /** Resting turn for the portrait, radians. */
  angle: number;
  /** Where it stands in the studio. */
  group?: Group_;
  /** Passed over in review. Kept for comparison, out of the line-up. */
  shelved?: boolean;
  /** The earlier design this one reimagines. */
  redo?: string;
  /** The lead it was drawn from: anime, used-future, realist and so on. */
  style?: string;
  /** The one going into the v1 tour. */
  chosen?: boolean;
  /** The take is still a draft or its module has not landed yet. */
  pending?: boolean;
}

/** A new take describes itself in takes/<id>.json, so each can be written without touching this file. */
interface Take extends Omit<Entry, 'create' | 'group'> {
  file: string;
  export: string;
}
const takes = Object.values(import.meta.glob<Take>('./takes/*.json', { eager: true, import: 'default' }))
  .sort((a, b) => a.id.localeCompare(b.id))
  .map(({ file, export: name, ...entry }): Entry => ({
    ...entry,
    create: lazy(file, name),
    group: 'New takes',
    pending: entry.idea === 'In progress.' || !files['./' + file + '.ts'],
  }));

/** The first ten. Three went forward. */
const earlier: Entry[] = [
  {
    id: 'oculus',
    create: lazy('Oculus', 'oculus'),
    name: 'Oculus',
    family: 'Robot',
    tone: 'Architectural',
    idea: 'The rotunda, shrunk to a robot: a bronze dome with one lens for an eye.',
    copy: 'A hovering machine built like the building. The dome is its head and the oculus is its eye. An iris of bronze leaves opens when it listens and narrows when it thinks.',
    line: 'Engineering needs one decision. I have it ready.',
    fits: 'It repeats the dome, the oculus and the bronze lining you walk through to reach it, so it reads as part of the headquarters and not a visitor.',
    build: 'Hard-surface model in Blender, exported as one GLB with a rigged iris and neck. Bronze and ceramic PBR materials, a shader for the lens.',
    light: '#8a6a44',
    frame: [1.12, 1.5],
    angle: 0.3,
  },
  {
    id: 'pilot',
    create: lazy('Pilot', 'pilot'),
    name: 'Pilot',
    family: 'Robot',
    tone: 'Friendly',
    idea: 'A small maglev helper in three floating pieces, with a face of light on dark glass.',
    copy: 'Head, body and hands float a finger apart and never quite touch. The face is two soft lights that blink, squint and smile. It bounces when the news is good.',
    line: 'Morning! Three things moved overnight. Want the short version?',
    fits: 'The friendliest option. Ceramic and brass keep it in the palette, and the gaps of light between its parts echo the slits in the concrete walls.',
    build: 'Stylised model in Blender, exported as GLB with separate parts for the floating pieces. The face is an animated texture, so expressions cost nothing.',
    light: '#9a5a36',
    frame: [1.05, 1.5],
    angle: -0.28,
  },
  {
    id: 'quorum',
    create: lazy('Quorum', 'quorum'),
    name: 'Quorum',
    family: 'Drone',
    tone: 'Coordinated',
    idea: 'Not one body but five small drones that fly as one and take a new formation for every state.',
    copy: 'A ring at rest, a dish when it listens, a turning helix when it thinks. When it needs you, four hold back and one comes forward. Your agents are the same craft, one size down.',
    line: 'Four of us are on it. One of us needs you.',
    fits: 'The Steward orchestrates a team, and this is the only design that looks like one. It shares a species with the agent lights already in every room.',
    build: 'One drone modelled in Blender and instanced five times. The formations are code, so a new state is a new set of positions and no new art.',
    light: '#4c5f72',
    frame: [1.25, 1.35],
    angle: 0.22,
  },
  {
    id: 'kite',
    create: lazy('Kite', 'kite'),
    name: 'Kite',
    family: 'Drone',
    tone: 'Graceful',
    idea: 'A ceramic glider with a brass spine that banks through the rooms like a ray through water.',
    copy: 'One wing, one eye, one trailing ribbon of light. It banks into every turn and hangs nearly still when it listens. The fastest of the designs, and the one that most enjoys the building.',
    line: 'Follow me. The shop has something for you.',
    fits: 'The tour is a long flight through tall rooms. A character that flies beautifully makes the journey between stops part of the show.',
    build: 'A sculpted wing in Blender with a short bone chain for the flex, exported as GLB. The ribbon is a shader trail.',
    light: '#3f6a68',
    frame: [1.25, 1.3],
    angle: -0.42,
  },
  {
    id: 'ember',
    create: lazy('Ember', 'ember'),
    name: 'Ember',
    family: 'Light',
    tone: 'Warm',
    idea: 'A small star with a soul: a core of gold light in a soft shell, with eyes.',
    copy: 'It has no body to speak of, only light that leans, swells and gathers. Two eyes give it a gaze. It brightens when it speaks and turns mint for a moment when you approve.',
    line: 'I kept your place. Shall we go on?',
    fits: 'Sirium is named for a star, and the agents already orbit the Steward like planets. Ember makes the Steward the star they orbit.',
    build: 'No mesh to speak of: layered shaders and particles. It runs in real time on a phone and holds up in a headset at any distance.',
    light: '#a8672f',
    frame: [1.2, 1.25],
    angle: 0,
  },
  {
    id: 'aureole',
    create: lazy('Aureole', 'aureole'),
    name: 'Aureole',
    family: 'Light',
    tone: 'Abstract',
    idea: 'A single line of light that writes itself into a new figure for each state.',
    copy: 'A ring at rest. It opens into a bowl to listen, winds into a ball of thread to think and runs as a wave when it speaks. It draws an amber question mark when it needs you and strikes a mint tick when you approve. No face and no body, only gestures you learn in a minute.',
    line: 'Listening.',
    fits: 'The most restrained option, and the closest to the inlaid brass lines that already run through the floors and walls.',
    build: 'Built already: a ribbon drawn entirely in a shader, with a pearl that runs the line, silk threads behind it and a pool on the floor. Six draw calls and no assets.',
    light: '#57507a',
    frame: [1.25, 1.2],
    angle: 0,
  },
  {
    id: 'echo',
    create: lazy('Echo', 'echo'),
    name: 'Echo',
    family: 'Hologram',
    tone: 'Sci-fi',
    idea: 'A figure of light cast from a brass disc on the floor: a person-shaped presence with no face to get wrong.',
    copy: 'A slim mannequin drawn in scan lines, with one band of light where the eyes would be. It gestures like a person and dissolves into points when it travels.',
    line: 'Here is the release. Hold to approve.',
    fits: 'It keeps the human scale and gestures of a host, and the projector disc gives it a believable reason to exist in each room.',
    build: 'A stylised body sculpted and rigged in Blender, rendered with a hologram shader. Standard skeleton, so motion capture or library animation would apply.',
    light: '#3d6072',
    frame: [0.95, 1.95],
    angle: 0.24,
  },
  {
    id: 'visage',
    create: lazy('Visage', 'visage'),
    name: 'Visage',
    family: 'Hologram',
    tone: 'Classical',
    idea: 'A theatre mask drawn in light inside a brass halo: a face without a head.',
    copy: 'Brows, eyes and a mouth made of a few bright strokes that redraw for each mood. The halo behind it turns like the solar dial in the hall.',
    line: 'I have read all of it. Two things matter.',
    fits: 'The building is classical and the product is futuristic. A mask of light is both at once, and it is the most expressive face of the ten.',
    build: 'A brass frame modelled in Blender. The face is vector strokes drawn in a shader, so it stays sharp at any size.',
    light: '#7a5a3a',
    frame: [1.3, 1.15],
    angle: 0.2,
  },
  {
    id: 'hound',
    create: lazy('Hound', 'hound'),
    name: 'Sirius',
    family: 'Creature',
    tone: 'Loyal',
    idea: 'The Dog Star as a companion: a small hound of ceramic and light with a comet for a tail.',
    copy: 'Ears up when it listens, head tilted when it thinks, a turn on the spot when the release goes out. It leads the way through the building and waits at each door.',
    line: 'This way. I found something in Trading.',
    fits: 'Sirius is the Dog Star, so the name was already a character. A faithful guide is exactly what a steward is.',
    build: 'A stylised quadruped sculpted and rigged in Blender. The most animation work of the ten, and the most personality.',
    light: '#8f6a3c',
    frame: [0.44, 1.12],
    angle: -0.5,
  },
  {
    id: 'keystone',
    create: lazy('Keystone', 'keystone'),
    name: 'Keystone',
    family: 'Abstract',
    tone: 'Brutalist',
    idea: 'A block of the building that woke up: concrete and brass slabs around a seam of light.',
    copy: 'A floating keystone that opens along its joints. The slabs part to listen and turn like a lock to think. It slides out a drawer when it needs you, and closes with a seam of mint when you approve.',
    line: 'Approved. Releasing now.',
    fits: 'The purest expression of warm brutalism. Nothing about it is borrowed from robots or creatures, so it could only be the Sirium Steward.',
    build: 'A handful of bevelled solids from Blender with the concrete and brass materials the site already has. The motion is all code.',
    light: '#6b5c50',
    frame: [1.25, 1.2],
    angle: 0.5,
  },
];

/** The second ten: figures, holograms and one living object. */
const later: Entry[] = [
  {
    id: 'sterling',
    create: lazy('Sterling', 'sterling'),
    name: 'Sterling',
    family: 'Humanoid',
    tone: 'Butler',
    idea: 'The robot butler: a tall Art Deco android in ceramic and brass, with a tailcoat for a body.',
    copy: 'Head, sleeves, gloves, and a coat that ends in two long tails and no legs at all. He glides. Two lights behind dark glass serve for eyes. He draws each decision from his breast pocket, and bows when you approve it.',
    line: 'Good evening. One matter needs your signature.',
    fits: 'He is the butler you already have, rebuilt as a machine from the building’s own materials, and he is plainly the grown-up of Pilot’s family.',
    build: 'Hard-surface model in Blender with a simple rig for the waist, neck and gloves. The coat tails are a cloth simulation baked to bones, or a shader.',
    light: '#8a5f3c',
    frame: [0.98, 1.95],
    angle: 0.3,
  },
  {
    id: 'lucius',
    create: lazy('Lucius', 'lucius'),
    name: 'Lucius',
    family: 'Hologram',
    tone: 'Gentleman',
    idea: 'The butler recast in light: a holographic gentleman you can walk all the way round.',
    copy: 'A full figure in a tailcoat, drawn in gold contour lines, with a moustache of light and two bright eyes. He strokes his moustache to think, presents a calling card when he needs you and sinks back into his projector when dismissed.',
    line: 'Release 2.4 is ready, and I have checked it twice.',
    fits: 'It keeps the host you chose, with his manners and his moustache, and replaces the painted portrait with a real volume of light that belongs in a sci-fi building.',
    build: 'A stylised character sculpted and rigged in Blender, rendered with a contour hologram shader. A standard skeleton, so performance capture would apply.',
    light: '#7c5a34',
    frame: [0.98, 1.95],
    angle: -0.26,
  },
  {
    id: 'muse',
    create: lazy('Muse', 'muse'),
    name: 'Muse',
    family: 'Hologram',
    tone: 'Classical',
    idea: 'A fragment of a travertine statue, floating, with everything it has lost completed in light.',
    copy: 'A serene travertine head and shoulders, broken at the arms and mended with gold seams. Her missing arms pour from the breaks as light, wearing real brass, and hold up a small lit doorway when something is yours to decide.',
    line: 'I remember this. We decided it in the spring.',
    fits: 'The building is a classical ruin rebuilt in orbit. She is exactly that at the size of a person: antiquity repaired by technology.',
    build: 'A sculpt in Blender with a stone material and gold inlay, plus hologram shells for the missing parts. The stillest of the figures, and the most like art.',
    light: '#77664f',
    frame: [1.22, 1.5],
    angle: 0.34,
  },
  {
    id: 'seraph',
    create: lazy('Seraph', 'seraph'),
    name: 'Seraph',
    family: 'Humanoid',
    tone: 'Guardian',
    idea: 'A guardian whose face is a doorway and whose six wings are the staves of a column.',
    copy: 'A dark face with two lights looks out of a travertine arch, on a body that tapers to a fluted pillar. The six staves cup like an ear to listen, stand like organ pipes to think, open into a sunburst on approval, and close round it when nobody is there.',
    line: 'I have it. Stand by.',
    fits: 'The most spectacular silhouette of the set, made of the building\u2019s own arches and fluting. The six staves could each stand for an agent.',
    build: 'A bust on a tapered pillar, modelled and lightly rigged in Blender. The staves are separate rigid parts driven by code, so every formation is free.',
    light: '#5c5f78',
    frame: [1.02, 2.0],
    angle: 0.2,
  },
  {
    id: 'lar',
    create: lazy('Lar', 'lar'),
    name: 'Lar',
    family: 'Humanoid',
    tone: 'Household spirit',
    idea: 'A small hooded keeper of the house, with two lights for eyes and a ring of keys made of light.',
    copy: 'In Rome every home had its Lares, the small guardians of the household. This one steps through a door of light in a ceramic hood that curls like the top of a column. It hurries, it peers, and it holds up the right key when it needs you.',
    line: 'This one! This is the one you wanted.',
    fits: 'A steward keeps the keys. A classical building should have a classical guardian, and this is the cartoon-sized version you would want on your desk.',
    build: 'A stylised model in Blender with a cloak rig. Small, simple and cheap to animate, with a lot of character per polygon.',
    light: '#8f5c3a',
    frame: [0.62, 1.3],
    angle: -0.3,
  },
  {
    id: 'pallas',
    create: lazy('Pallas', 'pallas'),
    name: 'Pallas',
    family: 'Hologram',
    tone: 'Oracle',
    idea: 'An ancient bronze helmet, floating, with a mind of light where the face would be and a crest of light above.',
    copy: 'No body and no face. Two eyes of light look out from the dark of the helm, and the tall crest flares, bristles and settles with its mood. It holds out an olive branch when it needs you, and wears it as a wreath when you approve.',
    line: 'Three paths. I would take the second.',
    fits: 'Athena’s helmet is the oldest symbol of counsel there is. It reads at any distance, and it makes the Steward an adviser rather than a servant.',
    build: 'A bronze helmet modelled in Blender. The cheek guards are hinged; the eyes and the crest are shaders.',
    light: '#5f5a44',
    frame: [1.3, 1.3],
    angle: 0.42,
  },
  {
    id: 'asterism',
    create: lazy('Asterism', 'asterism'),
    name: 'Asterism',
    family: 'Hologram',
    tone: 'Celestial',
    idea: 'A figure made of stars: a constellation in the shape of a person, joined by lines of light.',
    copy: 'A few dozen stars hold the outline of a host. The lines between them redraw as it gestures, and when it travels it scatters into the sky and gathers again where it is needed.',
    line: 'Your team is five stars tonight. One is waiting.',
    fits: 'Sirium is named for a star, and the agents are already lights. A Steward drawn as a constellation makes the whole team one sky.',
    build: 'No sculpt. Points and lines in a shader over a simple animated skeleton, so it is light to run and striking in a headset.',
    light: '#4a4f78',
    frame: [0.98, 1.95],
    angle: 0.12,
  },
  {
    id: 'koi',
    create: lazy('Koi', 'koi'),
    name: 'Koi',
    family: 'Hologram',
    tone: 'Serene',
    idea: 'A porcelain koi with fins of light that swims through the air of the building, with your agents as its shoal.',
    copy: 'It hovers and fans its fins when it listens, turns tight loops when it thinks and comes nose to nose when it needs you. Long fins of light trail behind it through every room.',
    line: 'Come and see. The shop has had a good morning.',
    fits: 'The headquarters stands in water. A creature of light that swims its halls is calm, unmistakable, and beautiful on the long flights between rooms.',
    build: 'A sculpted fish in Blender with a spine rig and a hologram shader. The fins are simulated ribbons.',
    light: '#3d6670',
    frame: [1.25, 1.4],
    angle: -0.2,
  },
  {
    id: 'clef',
    create: lazy('Clef', 'clef'),
    name: 'Clef',
    family: 'Creature',
    tone: 'Cartoon',
    idea: 'A living brass key: the key to your headquarters, with one bright eye in its bow.',
    copy: 'It bobs along at shoulder height, turns in the air as if in a lock when it thinks, waits at a glowing keyhole when something needs unlocking, and turns once when you say yes.',
    line: 'Turn me, and it ships.',
    fits: 'A steward is the keeper of the keys, so the key itself can be the character. It is the simplest idea here to explain, and approval already means holding it down.',
    build: 'One ornate hard-surface model in Blender with two or three bones. The cheapest of all to build, and a natural app icon.',
    light: '#8a6a3a',
    frame: [1.25, 1.3],
    angle: 0.5,
  },
  {
    id: 'pip',
    create: lazy('Pip', 'pip'),
    name: 'Pip',
    family: 'Humanoid',
    tone: 'Cartoon butler',
    idea: 'A pocket butler: a big-headed little robot in a tailcoat, eager to help and slightly too formal for its size.',
    copy: 'Half the height of Sterling and twice the enthusiasm. It straightens its bow tie before it speaks, carries your decisions in on a tray, on tiptoe, and cannot stand still when the news is good.',
    line: 'Ahem. Your release, sir. Madam. Everyone!',
    fits: 'It keeps the butler idea and makes it cartoon. It shares its visor and ceramic with Pilot, so the two could be the same family at different ranks.',
    build: 'A stylised character in Blender with a full but simple rig. Squash and stretch do most of the acting.',
    light: '#96593a',
    frame: [0.66, 1.4],
    angle: -0.3,
  },
  {
    id: 'cuffs',
    create: lazy('Cuffs', 'cuffs'),
    name: 'Cuffs',
    family: 'Humanoid',
    tone: 'Invisible butler',
    idea: 'The butler nobody sees: two white gloves, a bow tie and a monocle, with nothing at all in between.',
    copy: 'You read the whole man from his gloves, his collar and one bright eyeglass. The gloves fold, point, present and applaud. The monocle catches the light when he has an idea.',
    line: 'If I may. This one first.',
    fits: 'The lightest possible way to keep a butler: all manners and no body, so nothing stands in front of the architecture. It is also funny, which none of the others are.',
    build: 'Four small models in Blender and a pair of hand rigs. Everything else is animation, which is where the character is.',
    light: '#7d5b3e',
    frame: [1.3, 1.35],
    angle: 0.18,
  },
  {
    id: 'karya',
    create: lazy('Karya', 'karya'),
    name: 'Karya',
    family: 'Humanoid',
    tone: 'Caryatid',
    idea: 'A caryatid who stepped down from holding the roof: a column that is also a figure.',
    copy: 'Her robe is the fluting of a column and her crown is its capital. She glides without steps, holds out a brass dish with an amber stone in it when she needs you, and steadies her capital with both hands when you say yes.',
    line: 'I have held this place up for a long time. I know where everything is.',
    fits: 'Classical buildings have always had figures for columns. She is the architecture itself, given the task of host.',
    build: 'A sculpt in Blender in travertine and brass with a rig for the head and arms. The robe stays rigid, so she is simple to animate.',
    light: '#7b6a54',
    frame: [0.92, 2.05],
    angle: -0.28,
  },
  {
    id: 'atlas',
    create: lazy('Atlas', 'atlas'),
    name: 'Atlas',
    family: 'Humanoid',
    tone: 'Gentle giant',
    idea: 'A gentle golem of concrete and brass, built from blocks of the building, with light in its joints.',
    copy: 'Broad shoulders, long arms and a small quiet head. It moves slowly and carefully, crouches to listen, holds out the lit doorway from its own chest when something is yours to decide, and stacks itself away when nobody is there.',
    line: 'I will carry it. Tell me where.',
    fits: 'Keystone grown into a body. It is the brutalist option with a heart, in the line of the great gentle robots of animation.',
    build: 'A blocky hard-surface character in Blender with a standard rig. The concrete and brass materials already exist on the site.',
    light: '#665a50',
    frame: [0.95, 1.95],
    angle: 0.32,
  },
  {
    id: 'tether',
    create: lazy('Tether', 'tether'),
    name: 'Tether',
    family: 'Humanoid',
    tone: 'Astronaut',
    idea: 'A small astronaut from the Orbital, in a ceramic suit with a gold visor, on a line of light.',
    copy: 'It floats as if there were no gravity, tumbles slowly when it thinks and kicks off the air to reach you. The visor shows a reflection of the room, and two lights when it looks at you.',
    line: 'Copy that. Bringing it in.',
    fits: 'The headquarters is in orbit, and nothing else in the set says so. A weightless helper makes the setting part of the character.',
    build: 'A stylised suit in Blender with a simple rig. No face to animate: the visor is a shader.',
    light: '#4d5f75',
    frame: [1.15, 1.45],
    angle: 0.3,
  },
  {
    id: 'lucerna',
    create: lazy('Lucerna', 'lucerna'),
    name: 'Lucerna',
    family: 'Hologram',
    tone: 'Lantern',
    idea: 'A floating brass lantern with a tiny figure of light living inside the glass.',
    copy: 'The lantern is real and the figure is not. It sits on the wick, presses an ear to the glass to hear you, knocks and opens the little door when it needs you, and fills the whole lantern with mint when you approve.',
    line: 'Over here! Bring me closer.',
    fits: 'A lantern is a guide in the dark and an object the building would own. By day you read the brass, by night the spirit inside.',
    build: 'A brass lantern built in code, with a figure of light drawn inside the glass. The lantern is as much the actor as the sprite.',
    light: '#8c6534',
    frame: [1.24, 0.95],
    angle: 0.18,
  },
  {
    id: 'lexicon',
    create: lazy('Lexicon', 'lexicon'),
    name: 'Lexicon',
    family: 'Hologram',
    tone: 'Movable type',
    idea: 'A presence made of floating type that stands itself into a dial, a doorway, a question or an answer as needed.',
    copy: 'At rest it is a dial of type around a small sun. The letters stand into a doorway with two eyes to listen, a column of figures to think, and a mouth around the word it is saying. A question mark means it needs you.',
    line: 'Twelve checks. Twelve passes. One question.',
    fits: 'Your agents are made of language. This is the only design that shows what the Steward really is, in the typeface the site already uses.',
    build: 'Instanced type with real edges and lit faces, driven entirely by code.',
    light: '#4b5a5e',
    frame: [1.25, 1.35],
    angle: 0.1,
  },
  {
    id: 'prism',
    create: lazy('Prism', 'prism'),
    name: 'Prism',
    family: 'Abstract',
    tone: 'Crystal',
    idea: 'A cluster of floating crystal shards that catch the gold light and throw it across the room.',
    copy: 'The shards rise like a tulip to listen, close into a colonnade to think and ring like chimes when it speaks. When it needs you, the whole stone leans and one beam lands at your feet.',
    line: 'Here. Look where the light falls.',
    fits: 'It is the jewel in a building of stone and brass, and it turns the sun the hall is built around into a character.',
    build: 'A few faceted solids from Blender with a refraction shader. The beams and caustics are drawn in code.',
    light: '#575a80',
    frame: [1.22, 1.4],
    angle: 0.4,
  },
  {
    id: 'kit',
    create: lazy('Fox', 'kit'),
    name: 'Kit',
    family: 'Creature',
    tone: 'Fox spirit',
    idea: 'A fox of ceramic and light whose tails are your agents: one tail for every agent at work.',
    copy: 'It sits neatly, ears turning to whoever speaks. The tails fan behind it like a peacock when the team is busy, and one reaches forward when an agent needs you.',
    line: 'Five tails out. One has come back with a question.',
    fits: 'In the stories the fox spirit grows a tail for every hundred years of wisdom. This one carries five tails of light, one for each of your agents, and they do most of its talking.',
    build: 'Sculpted, rigged and painted in code. The tails are ribbons of light on springs.',
    light: '#93603a',
    frame: [0.66, 1.6],
    angle: -0.45,
  },
  {
    id: 'aurelia',
    create: lazy('Aurelia', 'aurelia'),
    name: 'Aurelia',
    family: 'Creature',
    tone: 'Luminous',
    idea: 'A jellyfish of light drifting through the halls, with long trailing arms that reach for what matters.',
    copy: 'A glass bell that pulses as it breathes and brightens as it speaks. The arms gather beneath it to think and one lifts toward you when it needs a decision.',
    line: 'Slowly. There is time. Look at this first.',
    fits: 'Aurelia is the moon jellyfish, and Aurelio’s name passes on to it. It is the calmest presence here, and the most beautiful by night.',
    build: 'A bell mesh and a shader. The arms are simulated ribbons. It is light to run and needs no rig.',
    light: '#4f5c86',
    frame: [1.12, 1.6],
    angle: 0.2,
  },
  {
    id: 'fold',
    create: lazy('Fold', 'fold'),
    name: 'Fold',
    family: 'Object',
    tone: 'Origami',
    idea: 'A sheet of ceramic paper that folds itself into whatever the moment needs.',
    copy: 'A crane at rest. A turning pinwheel when it thinks, an open fan when it speaks, a paper dart when it travels, a sealed letter with a wax light when something waits for you, and a star when you approve.',
    line: 'A letter for you. It is short.',
    fits: 'Every state becomes an object you already understand, so nobody has to learn its language. The creases are brass inlay, like the lines in the floor.',
    build: 'Rigid panels on real hinges, folded in code. Each figure is a crease pattern on the same square.',
    light: '#7f6a52',
    frame: [1.2, 1.2],
    angle: 0,
  },
  {
    id: 'wyrm',
    create: lazy('Wyrm', 'wyrm'),
    name: 'Wyrm',
    family: 'Creature',
    tone: 'Dragon',
    idea: 'A small dragon of ceramic segments and brass whiskers that swims the air in long slow curves.',
    copy: 'It coils into a ring to rest and rises above a spiral of itself to listen. It ties its tail in a knot to think, chin on the flame, and stretches out its neck to offer you a pearl when it needs you.',
    line: 'Climb on. It is quicker if I show you.',
    fits: 'A guardian of treasure and of thresholds in every tradition. In a building this tall, a creature that flies in ribbons fills the space like nothing else.',
    build: 'One segment and a head modelled in Blender, instanced along a spline. The motion is all code.',
    light: '#3f6258',
    frame: [1.22, 1.6],
    angle: -0.4,
  },
  {
    id: 'pharos',
    create: lazy('Pharos', 'pharos'),
    name: 'Pharos',
    family: 'Robot',
    tone: 'Lighthouse',
    idea: 'A little lighthouse on three slender legs, whose beam lands on whatever needs your attention.',
    copy: 'It tiptoes. The lamp room turns like a head, the beam narrows to think and sweeps the room when it speaks. When it needs you it simply shines on your feet and waits.',
    line: 'There. That one. I will hold the light.',
    fits: 'The Pharos of Alexandria guided ships home. A guide that literally points with light makes the busy rooms easy to read.',
    build: 'A hard-surface model in Blender with three two-bone legs. The beam is a shader cone.',
    light: '#876a3c',
    frame: [0.682, 1.61],
    angle: 0.34,
  },
  {
    id: 'gemini',
    create: lazy('Gemini', 'gemini'),
    name: 'Gemini',
    family: 'Light',
    tone: 'Twin stars',
    idea: 'Two small stars, one gold and one pale, each with a pair of lights for eyes, that circle each other and act everything out between them.',
    copy: 'They lean together to listen, chase each other to think and pass the words back and forth when they speak. When they need you, one stays and one comes to fetch you.',
    line: 'We agree. Which is rare. You should approve it.',
    fits: 'Sirius is a double star: a bright one and a faint companion. The simplest design here, and the one truest to the name.',
    build: 'Two cut-glass stars, a ribbon of light and a lot of choreography. No rig and no model files.',
    light: '#6a5a86',
    frame: [1.25, 1.2],
    angle: 0,
  },
  {
    id: 'ferry',
    create: lazy('Ferry', 'ferry'),
    name: 'Ferry',
    family: 'Humanoid',
    tone: 'Ferryman',
    idea: 'A tall ceramic ferryman in a long coat who punts himself across the floor with a brass pole.',
    copy: 'He stands with the pole upright and leans on it to listen. He sights along it to think, offers you the grip when something is yours to decide, and pushes off when you approve.',
    line: 'Mind the gap. The next island is yours.',
    fits: 'The headquarters is a set of islands, and somebody has to take you across. One prop does all of his acting, and it reads from the far side of the hall.',
    build: 'A sculpted figure with a cloth coat and a simple arm rig in Blender. The pole stays planted while the body moves round it.',
    light: '#7d6a52',
    frame: [1.0, 2.2],
    angle: 0.45,
  },
  {
    id: 'rainkeeper',
    create: lazy('Rainkeeper', 'rainkeeper'),
    name: 'Rainkeeper',
    family: 'Hologram',
    tone: 'Rain',
    idea: 'A shower of gold light with a person-shaped dry space walking inside it.',
    copy: 'You never see the butler, only where the rain is not: a tailcoat, a bow tie, a cloth over one arm. He cups an ear to listen, the rain runs upward while he thinks, and it all but stops when one drop rests on his palm for you.',
    line: 'One drop left. It has your name on it.',
    fits: 'The most holographic design here, and still plainly a person. It can be anywhere in the building without ever being a body in the room.',
    build: 'Instanced streaks clipped against a few soft volumes, so there is nothing to sculpt. All of the character is in the poses of the hollow.',
    light: '#4f6274',
    frame: [1.05, 2.1],
    angle: 0.3,
  },
  {
    id: 'signet',
    create: lazy('Signet', 'signet'),
    name: 'Signet',
    family: 'Robot',
    tone: 'Seal press',
    idea: 'A small brass seal press that walks on its two curved feet and lives to stamp your approval.',
    copy: 'It rocks on one foot at rest and opens its jaws to listen. It slides a tablet out for you when it needs an answer, and brings the die down with real weight when you give one.',
    line: 'Say the word and I will make it official.',
    fits: 'Approval is the one thing only you can do, and this character is built round that moment. The die carries a plan of the hall.',
    build: 'Hard-surface modelling with a lever linkage, a sliding carriage and two hinges. The simplest rig among the machines.',
    light: '#806848',
    frame: [0.57, 1.24],
    angle: 0.55,
  },
  {
    id: 'gnomon',
    create: lazy('Gnomon', 'gnomon'),
    name: 'Gnomon',
    family: 'Hologram',
    tone: 'Sundial host',
    idea: 'A squat brass sundial pin that casts a tall attendant made of light straight up into the air.',
    copy: 'The attendant is the pin\u2019s shadow turned to gold and stood on end, in a long fluted robe. It bends close to listen, shortens to think, stretches tall to speak and lifts the pin\u2019s cap like a hat when it needs you.',
    line: 'Half past the hour, and one thing is waiting on you.',
    fits: 'The hall is built round a solar dial, and this is the dial\u2019s own host. A figure with a butler\u2019s manners and none of the costume.',
    build: 'A continuous surface of projected light bent by a few bones. The brass pin is a small lathe.',
    light: '#75644a',
    frame: [0.93, 1.95],
    angle: 0.35,
  },
];

const KEPT = ['pilot', 'aureole', 'keystone'];

const GROUPED: Record<Exclude<Group_, 'New takes'>, string[]> = {
  'Figures': ['sterling', 'pip', 'cuffs', 'karya', 'seraph', 'atlas', 'tether', 'lar', 'ferry'],
  'Holograms': ['lucius', 'muse', 'pallas', 'asterism', 'lexicon', 'lucerna', 'rainkeeper', 'gnomon'],
  'Machines and objects': ['pilot', 'clef', 'pharos', 'fold', 'signet'],
  'Creatures': ['koi', 'wyrm', 'kit', 'aurelia'],
  'Light and form': ['aureole', 'keystone', 'prism', 'gemini'],
};
const reviewed = [...earlier, ...later];

/** Showing order: new takes, reviewed groups, then the designs set aside. */
export const roster: Entry[] = [
  ...takes,
  ...(Object.keys(GROUPED) as (keyof typeof GROUPED)[]).flatMap((group) =>
    GROUPED[group].map((id) => ({ ...reviewed.find((entry) => entry.id === id)!, group, chosen: id === 'aureole' })),
  ),
  ...earlier.filter((entry) => !KEPT.includes(entry.id)).map((entry) => ({ ...entry, shelved: true })),
];

export function blankFrame(moods: Moods): Frame {
  return {
    time: 0,
    dt: 0,
    mood: moods.mood,
    weight: moods.weight,
    beat: 0,
    voice: 0,
    night: 0,
    look: { yaw: 0, pitch: 0 },
    travel: { x: 0, y: 0, z: 0 },
    presence: 1,
    reduced: false,
  };
}

/** What the hall asks of a candidate. The Companion supplies the state it already tracks. */
export interface Understudy {
  root: Group;
  drive(mood: Mood, dt: number, more: Pick<Frame, 'voice' | 'night' | 'look' | 'travel' | 'presence' | 'reduced'>): void;
}

/** Local review only: put a candidate in the hall, with the same picker as the earlier studies. */
export function review(id: string, stage: Stage): Understudy | undefined {
  const first = roster.findIndex((entry) => entry.id === id);
  if (first < 0) return;
  const root = new Group();
  // Small floor-standers would hide behind the model table, so the hall stands them on a stone drum.
  const drum = new Group();
  const stone = new Mesh(new CylinderGeometry(0.3, 0.33, 1, 48), finish(TONE.travertine, 0.85));
  const band = new Mesh(new CylinderGeometry(0.335, 0.335, 0.02, 48), finish(TONE.brass, 0.4, 0.9));
  drum.add(stone, band);
  const seat = new Group();
  const models = new Map<number, Candidate>();
  const moods = new Moods();
  const frame = blankFrame(moods);
  let active: Candidate | undefined;
  let chosen = first;
  picker('steward', roster, first, stage, (i) => {
    chosen = i;
    const show = (model: Candidate) => {
      if (chosen !== i) return;
      active = model;
      active.update({ ...frame, dt: 0 });
      const lift = roster[i].frame[0] < 0.9 ? 1.25 - roster[i].frame[0] : 0;
      stone.scale.y = lift || 1;
      stone.position.y = lift / 2;
      band.position.y = lift - 0.03;
      seat.position.y = lift;
      seat.clear();
      seat.add(active.root);
      root.clear();
      root.add(seat);
      if (lift) root.add(drum);
      stage.invalidate();
    };
    const ready = models.get(i);
    if (ready) show(ready);
    else
      void roster[i].create().then((model) => {
        models.set(i, model);
        show(model);
      });
  });
  return {
    root,
    drive(mood, dt, more) {
      moods.set(mood);
      if (more.reduced) moods.snap();
      else moods.step(dt);
      Object.assign(frame, more);
      frame.mood = mood;
      frame.time += dt;
      frame.dt = dt;
      frame.beat = moods.beat;
      active?.update(frame);
    },
  };
}
