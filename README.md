# Sirium · Continuum v1

**Walk into your work.** An interactive concept for a spatial headquarters shared by you and your AI agents. This repository contains the landing page only. All activity in the walkthrough is simulated. Approval, model choice and room selection last for the current page visit.

## Run locally

```sh
npm ci
npm run dev
```

Open [the tour](http://localhost:5199/). The app uses Vite, TypeScript and Three.js. Run `npm run build` to typecheck and write the static site to `dist/`. Run `npm run preview` after stopping the dev server to review the build on the same port.

## Verify the release

Run `npm run build` and `npm run preview`. With Chrome or Playwright Chromium installed, use a second terminal to run the full browser suite.

```sh
npm run verify:v1 -- http://127.0.0.1:5199/ --tour
```

The interactive tests cover the loader, lighting, navigation, summoned character, release approval, model switch, room choices and XR simulation. The suite also checks a phone viewport, reduced motion, missing and stalled portico models, the illustrated tour and recovery with WebGL or JavaScript disabled. The final playback runs in real time and checks the order of every chapter and caption. The tests operate on loopback and simulate any access submission locally.

Omit `--tour` for the shorter run. Use `--only desktop`, `--only mobile`, `--only illustrated`, `--only assets` or `--only tour` to isolate a group. Set `CHROME_PATH` to choose a browser executable or `SOFTWARE_GL=1` to exercise software WebGL.

## Touring the headquarters

Scroll at your own pace, press **Play tour** or jump directly to a chapter. The arrows step between chapters. A scroll gesture or interaction pauses a playing tour. The room menu has direct links to individual examples. The light follows the walk from day through dusk to night. Select a light or press **N** to keep that lighting through the rest of your visit. Reload to restore the automatic cycle.

| Stop | What to look for |
| --- | --- |
| [The entrance](http://localhost:5199/#enter) | Five steps, a bronze vault and a suspended dial under the oculus |
| [The model](http://localhost:5199/#see) | The state of each room in miniature |
| [The Steward](http://localhost:5199/#ask) | Hold for 850 ms or activate by keyboard to approve the sample release. Three more agents join the team. |
| [The model choice](http://localhost:5199/#mind) | Switch between a cloud model and an on-device model |
| [Trading](http://localhost:5199/#rooms) | A market relief, a price line and an alert |
| [The shop](http://localhost:5199/#shop) | Parcels, a failed payment and the hourly sales sun |
| [The idea room](http://localhost:5199/#ideas) | The note wall becomes a constellation |
| [Engineering](http://localhost:5199/#doors) | The release board reflects the decision made with the Steward |
| [Room design](http://localhost:5199/#yours) | Switch between a workshop and living quarters for Launch |
| [Spatial XR](http://localhost:5199/#carry) | A simulated desk with the room instruments in miniature |
| [About Sirium](http://localhost:5199/#access) | Product status and the view of the Orbital |

[The illustrated edition](http://localhost:5199/?read) uses the same copy in normal document order with stills captured from the live scenes. It is also the fallback if WebGL cannot start or scripts are disabled. System reduced motion cuts between readable frames. For visual review, `?still&t=3.42` disables easing at a specific time on the path. `?film` enables the experimental higher-cost finish.

## Aureole

Aureole is the Steward in the live tour and its illustrations. One line of champagne light draws a different figure for each state. Five smaller lights are the agents. The amber one brings you a release to approve.

| State | What Aureole draws | Where to see it |
| --- | --- | --- |
| `idle` | A ring | The entrance and the spaces between tasks |
| `listening` | An open bowl | Call Steward, or approach the Steward in the atrium |
| `speaking` | A wave | The start of the release conversation |
| `needs-you` | An amber question mark | The release is waiting for your decision |
| `approved` | A mint tick | The first 1.8 seconds after you approve |
| `unbound` | A short resting line | The 0.9 seconds while you switch models |
| `thinking` | A ball of thread | The agents draw the Launch room |

`src/gl/Director.ts` sets the state and the marks along the walk. `src/gl/steward/Companion.ts` imports `aureole()` directly from `src/gl/candidates/Aureole.ts`. It uses `Moods` and `Frame` from `kit.ts` to pass along the state, gaze, movement, light and a simulated voice level. The character draws its own pool. `Attendants.ts` moves the agents around its centre, 1.25 metres above the floor at full scale.

The line draws itself as the hall opens, on a chapter cut and when you call it. Reduced motion shows the complete figure at once. On the XR desk the figure and its orbit shrink to one fifth of their size. The Steward stays out of the closing view from the water, where the line would be a few pixels wide.

### Recapture the illustrated tour

With `npm run dev` running, run `node tools/capture-v1.mjs` in another terminal to replace the WebPs in `public/tour/`. Pass a directory to write a review set elsewhere. Set `CHROME_PATH` as for the browser tests. The script reads the WebGL canvas before the page adds text and controls.

The plates use each chapter’s `data-stop` and automatic light, with four camera positions chosen for a clear view of the work. Trading uses 5.49, the shop 6.78, the idea room 7.57 and Engineering 8.15. Inspect a frame with [`?still&t=5.49`](http://localhost:5199/?still&t=5.49). The landscape images are 1280 × 800. The phone cover uses a 390 × 844 viewport at double resolution. `front.webp` is also the social image.

## Steward studies

The private build has a [portrait studio](http://127.0.0.1:5288/presence.html) with Adrian, Luca and Cael. Run `npm run build:studio` and then `npm run preview:studio`. During development, use [the studio on the dev server](http://localhost:5199/presence.html).

Choose **Compare in motion** to watch all three at once. Select an individual portrait and choose **Play sequence** or trigger each gesture yourself. Drag to turn, or focus the portrait and use the arrow keys. **Close up** shows the eyes and small changes in expression. **In the hall** opens the landing page with that design. The selector and the **[** and **]** keys switch Stewards without changing the camera, light or approval state. The sample lines illustrate tone of voice.

The heads and tailoring in `src/gl/portraits/` are procedural Three.js meshes. `Persona.ts` controls the gaze, eyelids, smile, head and shoulders. `Relay.ts` dissolves the bust on its mark and moves a light between places. The figure reforms once the destination settles. Reduced motion cuts to the destination pose. The studio uses a single WebGL context and captures the three thumbnails from the live models.

The [first six designs](http://127.0.0.1:5288/stewards.html) are still available in `src/gl/auditions/`. The regular `npm run build` includes Aureole and excludes the galleries, their pickers and all other studies.

### Steward workshop

Open the [workshop](http://192.168.68.134:5210/) on the LAN or [browse locally](http://127.0.0.1:5210/companions.html). On the `steward-workshop` branch, start it with `npx vite --port 5210 --strictPort --host 0.0.0.0`. Keep the main server on 5199. Only the bare root on 5210 redirects to the workshop. Use `/index.html` for the unmodified tour or `/?steward=fold#ask` to audition a design.

Choose a batch and **Start review**. Use ← / → to browse, **1** for Love, **2** for Maybe, **3** for No and **Space** to cycle states. Verdicts and notes are saved in the worktree under `workshop/verdicts.json`. See [the workshop guide](docs/workshop.md) for the design contract, concept cards and review loop.

With the workshop server running and `CHROME_PATH` set as above, capture an individual study, its place in the hall or an entire batch.

```sh
node tools/shoot.mjs .vite/states.png "sheet=fold"
node tools/shoot-hall.mjs .vite/hall.png lucius3
node tools/contact-sheet.mjs .vite/references.png reference
```

The original 49 studies, their metadata and their registry are preserved in [commit `d7aa4ef`](https://github.com/devSebb/sirium-site/tree/d7aa4ef/src/gl/candidates). This branch keeps production Aureole and five references, Fold, Datum, Lucius, Visage and Rainkeeper. The separate earlier galleries still use `?steward=owl` and `?guide=adrian` in development and studio builds.

## One continuous world

The same Three.js camera travels through the portico, across the atrium and into the rooms, then out past the study to the islands. The sky, water and buildings share a lighting system. In `src/gl/world/`, edit `Portico.ts` for the entrance, `Rotunda.ts` for the domed gallery and solar dial, `Sky.ts` and `Water.ts` for the horizon, `Acropolis.ts` and `Grove.ts` for the landscape, and `Study.ts` for the XR desk.

Blender builds the individual arch stones and bronze lining. The exported model is checked in at `public/models/portico.glb`. To regenerate it with Blender 5.2.5, run this command from the repository root.

```sh
blender -b --factory-startup -t 4 --python-exit-code 1 --python tools/blender/portico.py
```

## Where to edit

- `index.html` contains the narrative, navigation, accessible HTML controls and fallback images. Each section specifies a chapter number, a direct navigation stop and an optional scroll length. Each passage specifies its visible time range.
- `src/main.ts` coordinates native scroll, guided playback, reduced motion and controls. `src/styles/site.css` lays out the page and both editions.
- `src/gl/Stage.ts` defines the camera path, responsive framing, lighting and render budget. `src/gl/Director.ts` coordinates the Steward, agents and room instruments.
- `src/gl/world/Plan.ts` defines the building in metres. `Building.ts`, `Atrium.ts` and `Joinery.ts` provide shared materials, architectural details, mouldings and contact lighting.
- `src/gl/steward/` connects the character to the walk and draws the agents. `src/gl/instruments/` contains the market relief, ticker, sales sun and constellation.
- The animated seal is inline SVG in `index.html`. Production styles ship in the first HTML response. The line under the wordmark follows initialization milestones. The seal fades after the fonts and portico settle and the scene has rendered. A missing portico model leaves the entrance without its bronze lining. If the 3D scene fails to start or loading takes more than 45 seconds, the page opens the illustrated tour. Select **View illustrated tour** at any point to skip the 3D load.
- `public/tour/` contains stills captured from the live world for the illustrated tour. Recapture the stills after substantial scene changes.
- `archive/aurea/orbital/` preserves the five original Aurea images outside the published site.
- `src/tokens.ts` and `src/gl/look/LookRig.ts` define and blend the material palette. The five state colours are paired with labels. Champagne gold identifies Aureole. Mint confirms approval. An asterisk marks sample data.
- `archive/first-walk/`, the optional bake tools and the earlier trading room lightmaps remain for reference.

## Before publishing

`ACCESS_ENDPOINT` in `src/config.ts` is empty. The default page shows **About Sirium** and collects no email addresses. Setting a URL enables the request form, which sends a JSON POST containing an `email` field. Test that integration against the intended service before publishing. The social image path is root-relative until a public origin is chosen.

The browser previews were checked at desktop and emulated phone sizes. Test the live scene on physical phones and headsets before making performance claims.

## Licences

Michroma, Share Tech Mono and Inter are bundled locally under the SIL Open Font License. The licence texts are in `public/fonts/`.
