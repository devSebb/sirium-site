# Sirium — the landing page

One page for Sirium as it will be: a headquarters for your work, your businesses and your AI agents.
The scroll is a walk through the building. Everything behind the words is drawn live in the browser.

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5199. `npm run build` typechecks and writes the site to `dist/`.

## The idea

**Five steps to the door.** Sirium's mark is an arched doorway above five steps. The page is that mark, walked.

**This is the rough version of the longer walk** (22 December 2026): every room at its real size, with its real camera
moves and its instrument working simply, in plain shapes. It is here to settle the story by scrolling it. The finish
comes after, room by room.

| Step | Where you are | What it says |
| --- | --- | --- |
| Approach | The building on the Orbital, by day | Walk into your work. |
| 01 Enter | A low vault, then the hall: 17 m tall, open to the sky. You stop under the eye of the hall and look straight up for a full screen of scrolling | Your work has an address. The light is built in. Everything you run is one door away. |
| 02 See | A table in the hall with the whole headquarters on it, every room live | Know before you ask. |
| 03 Ask | The Steward and its agents; one thing waits on you | Agents propose. Only you approve. |
| 03 Ask | The mind | The Steward is a body; the model is yours to choose. |
| 04 Build | **The trading floor**: down a stair, sunk and dark; the market as land on a table, the tape round the walls | Draw a line. An agent keeps it. It never trades. It asks. |
| 04 Build | **The shop**: a long bright hall open to the garden; orders as parcels of light on a line; the day as a sun | One stopped. An agent is already on it. |
| 04 Build | **The idea room**: a tower in the garden; a wall of notes that climbs; at night the roof draws back | Leave a note. It grows. |
| 04 Build | **More doors**: engineering, the studio, memory, clients, one arch each | Examples, not limits. |
| 04 Build | **Yours**: the last arch opens on an empty hall; two rooms for a project are proposed (a workshop, or quarters), you choose, five agents draw it and it turns solid, with a wall of five boards that all say Unbound; the arch takes the project's name | Ask for a room. Watch it drawn. |
| 05 Carry | The glasses: the concrete goes; each room's instrument stands on your desk | Then take it with you. |
| The Orbital | The ring at night, part of it still unbuilt | Request access. |

The rooms open off three sides of the hall, so you always come back through it and always know where you are:
the trading floor below it to the west, the shop to the south, the garden and its tower to the east, and the row of doors beyond.
Each room has a different size, light and instrument, so you know what you do there before you read a word.

The light goes from day to dusk to night across the walk. `N`, or the hour in the top bar, steps it by hand, as it does in Sirium.

**The Steward.** A lantern in the shape of a figure: a head and narrow shoulders over a column of pleats that hangs to just above the floor. It goes where you go; its pleats trail when it travels, part at the chest when it listens, and carry a climbing band of light when it thinks. By day it is smoked mint, at night it is light. It is not a statue and has no fixed place:
it follows, turns to what matters, and comes when called ("Call your Steward"). Its mint is identity, never a state.
The small warm lights around it are your other agents: one light, one agent at work, each with a short tail while it moves. Send one and it goes; the one
that needs you turns amber and is held out toward you, with the words "Waiting on you".
When you approve what is waiting, it raises three more and sends one to each room: a job too big for one gets a team.
The Steward ships as Hermes and answers to the name you give it; the page says "your Steward" because the model behind it is yours to choose.

## Rules the page keeps

These come from Sirium's design contract (`DESIGN.md` in the app's repository). `src/tokens.ts` holds every colour; nothing else retypes a hex.

- **Warm Brutalism Orbital.** Concrete, walnut, brass, light from the architecture itself: coffers, slits in pairs, a brass inlay on a 2.4 m module. No pure black.
- **Five state colours, each with its word.** Working, Waiting on you, Stale, Disconnected, Unbound. Colour never carries a state alone. Brass is a metal, not a status.
- **Nothing invented is passed off as real.** Every figure is sample data and carries the sample mark ✱. The scene is labelled a concept, the glasses view is labelled simulated, and the product is "in development".
- **Nothing moves without a signal.** Here the signals are your scroll and your presses. The scene draws a frame only when something changed.
- **Reduced motion means cuts.** With `prefers-reduced-motion`, the walk, the light and the Steward change at once instead of easing.
- **No vendor names.** The page says the model is yours to choose and shows no one's logo.

## How it is built

Vite, TypeScript and three.js. No framework, no animation library, no scroll library: the page uses native scroll and its own damped time.

```
index.html              every word on the page; reads as a plain document if the scene cannot start.
                        Each block of words says when it shows, in walk time (data-from, data-to)
src/main.ts             scroll → walk time; which words show; the light; approve, mind, the two rooms, summon; the access form
src/config.ts           where "Request access" posts (empty until there is somewhere)
src/tokens.ts           the look: every colour, by role and by light
src/styles/site.css     type and layout; a section's length is its --screens
src/gl/Stage.ts         renderer, the camera's path through the walk (SHOTS), the light by act
src/gl/Director.ts      who is where, when: Steward (MARKS), agents, what each room's instrument shows
src/gl/look/LookRig.ts  eases every bound colour and level between day, dusk and night
src/gl/world/Plan.ts    the plan: where every room stands and how big it is, in metres
src/gl/world/           Building (façade, vault, hall, garden), Model (the table), TradingFloor, Shop, IdeaRoom,
                        Doors (the row), YourRoom and DrawnRoom, DeskSet (the glasses), Sky (the Orbital), kit (shared shapes)
src/gl/instruments/     Relief (the market as land), Ticker, SalesSun, Constellation
src/gl/steward/         the Steward's form and material, and its agents' lights
archive/first-walk/     the walk before this one, whole; with the dev server running: http://localhost:5199/archive/first-walk/
```

To move a room, change `Plan.ts`. To change what you see when, change `SHOTS` in `Stage.ts`, the Steward's `MARKS` in
`Director.ts` and the `data-from` / `data-to` on the words in `index.html`: those three are the walk.

### Parked: the finish

The first walk ended with a trial of the finished standard in one room (light worked out ahead of time by a path tracer
written for this page, materials that reflect the room, a film finish). It was liked, and it waits until the story is settled.
Nothing in the page uses it by default; `?film` puts the film finish alone over the whole walk, as a trial. Its parts are kept for that stage: `src/gl/bake/`, `src/gl/look/` (`Lightmap`, `baked`, `Probe`,
`Finish`, `quality`), `tools/bakeSink.mjs` and the old room's bake in `public/baked/` (116 kB, copied into `dist/` but never fetched;
remove it before going live if the finish has not replaced it by then).

The first paint is HTML and CSS: about 8 kB of markup and styles and 3 kB of script, gzipped, plus 57 kB of fonts
(Latin subsets, WOFF2). The scene (three.js and the world, about 196 kB gzipped) loads after, and fades in when its first frame is drawn.
There are no model, picture or video files in use: the building, the sky, the instruments and the textures are made in code.

Measured on one machine (an Apple M4 laptop, a 1440 × 900 window), 22 December 2026, after the hall and the Steward were rebuilt:
drawing a frame costs 1.5 ms at the median and 2.9 ms for the slowest twentieth, across a 30-second scroll from top to bottom, with one
frame of 38 ms as the glasses go on. The most the page draws at once is 204 batches and about 97,000 triangles (it was about 130,000
before the Steward was rebuilt). Whether that scroll holds 60 frames a second was last measured before those two changes (it did, with
the one hitch at the glasses); it could not be re-measured this time because the test window was not on screen. Not measured on a phone, a headset or an older computer.

### Reviewing

- `?t=5.5` opens the walk at that moment (0 approach, 1 enter, 2 see, 3 ask, 4 the mind, 5 the trading floor, 6 the shop, 7 the idea room, 8 more doors, 9 yours, 10 carry, 11 the ring).
- `?still` shows the page as reduced motion does. Use it for screenshots.
- `?film` shows the walk through the film finish (glow, soft focus, darker corners, grain). A trial: it costs frames as it stands.

## Next

The real version: how to draw it, what to make in code and what to download, the boards and the Steward. The working notes
behind the rooms and the finish are kept in a local `docs/` folder, which is not part of this repository.

## Not done

- **The wall boards have a first pass of their real form** (frame, brass sill, glass, light on the wall). The rest of the boards' proposal is in the working notes.
- **It is rough on purpose.** Plain shapes, a few lamps, simple furniture. The finish (see Parked, above) comes room by room once the story is agreed.
- **On a phone the longest blocks of words cover much of their scene** (Ask, where only the Steward's head and shoulders show above the words; Yours, where the boards and the lights show but the floor does not; and Carry, where the desk does not fit a narrow window). Checked in an emulated phone window only.
- **One hitch as the glasses go on**, while the browser prepares the see-through versions of the materials.
- **The mark is a placeholder.** The logo will change. The top bar uses it as the progress through the walk, so the two change together.
- **Request access goes nowhere yet.** `ACCESS_ENDPOINT` in `src/config.ts` is empty, and the form says so instead of pretending. Give it a URL that accepts `POST { email }`.
- **No hosting, analytics or social preview image.**
- **Not measured on real phones or headsets.** Layouts for tall and short windows exist and were checked in an emulated viewport only.
- **The typefaces carry Latin only** (subset to keep them small).

## Licences

Michroma, Share Tech Mono and Inter are under the SIL Open Font License; the licence texts are in `public/fonts/`.
