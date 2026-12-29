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

The interactive tests cover the loader, lighting, navigation, summoned character, release approval, model switch, room choices and XR simulation. The suite also checks a phone viewport, reduced motion, portrait asset failures, the illustrated tour and recovery with WebGL or JavaScript disabled. The final playback runs in real time and checks the order of every chapter and caption. The tests operate on loopback and simulate any access submission locally.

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

## Aurelio

Aurelio is the default Steward in the tour and the illustrated edition. In `src/gl/steward/`, `Solstice.ts` projects the portrait onto sculpted head and torso surfaces. The glasses and much of the lighting come from `solstice.webp`. The head turns independently, with animated eyelids, gaze and highlights. The tour keeps this projection facing the viewer. A freely walkable version would need a full sculpt and rig.

`Filaments.ts` builds two flowing coattails inspired by Solaria, along with their lining, sparks and floor ring. `Companion.ts` ties them to his posture, movement and interaction state. `Attendants.ts` controls the agents. With reduced motion enabled, each stop shows a stable pose.

## Steward studies

The private build has a [portrait studio](http://127.0.0.1:5288/presence.html) with Adrian, Luca and Cael. Run `npm run build:studio` and then `npm run preview:studio`. During development, use [the studio on the dev server](http://localhost:5199/presence.html).

Choose **Compare in motion** to watch all three at once. Select an individual portrait and choose **Play sequence** or trigger each gesture yourself. Drag to turn, or focus the portrait and use the arrow keys. **Close up** shows the eyes and small changes in expression. **In the hall** opens the landing page with that design. The selector and the **[** and **]** keys switch Stewards without changing the camera, light or approval state. The sample lines illustrate tone of voice.

The heads and tailoring in `src/gl/portraits/` are procedural Three.js meshes. `Persona.ts` controls the gaze, eyelids, smile, head and shoulders. `Relay.ts` dissolves the bust on its mark and moves a light between places. The figure reforms once the destination settles. Reduced motion cuts to the destination pose. The studio uses a single WebGL context and captures the three thumbnails from the live models.

The [first six designs](http://127.0.0.1:5288/stewards.html) are still available in `src/gl/auditions/`. The regular `npm run build` excludes both galleries and all candidate models.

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
- `src/gl/steward/` contains the geometry and shaders of the figure and agents. `src/gl/instruments/` contains the market relief, ticker, sales sun and constellation.
- The animated seal is inline SVG in `index.html`. Production styles ship in the first HTML response. The line under the wordmark follows initialization milestones. The seal fades after the portrait, fonts and portico have settled and the scene has had a frame to render. If the portrait fails or initialization takes more than 45 seconds, the page opens the illustrated tour. Select **View illustrated tour** at any point to skip the 3D load.
- `public/tour/` contains stills captured from the live world for the illustrated tour. Recapture the stills after substantial scene changes.
- `archive/aurea/orbital/` preserves the five original Aurea images outside the published site.
- `src/tokens.ts` and `src/gl/look/LookRig.ts` define and blend the material palette. The five state colours are paired with labels. Champagne gold identifies Aurelio. Mint confirms approval. An asterisk marks sample data.
- `archive/first-walk/`, the optional bake tools and the earlier trading room lightmaps remain for reference.

## Before publishing

`ACCESS_ENDPOINT` in `src/config.ts` is empty. The default page shows **About Sirium** and collects no email addresses. Setting a URL enables the request form, which sends a JSON POST containing an `email` field. Test that integration against the intended service before publishing. The social image path is root-relative until a public origin is chosen.

The browser previews were checked at desktop and emulated phone sizes. Test the live scene on physical phones and headsets before making performance claims.

## Licences

Michroma, Share Tech Mono and Inter are bundled locally under the SIL Open Font License. The licence texts are in `public/fonts/`.
