# Sirium

**Walk into your work.** An interactive concept for a spatial headquarters shared by you and your AI agents. This repository contains the landing page only. All activity in the walkthrough is simulated. Approval, model choice and room selection last for the current page visit.

## Run locally

```sh
npm ci
npm run dev
```

Open [the tour](http://localhost:5199/). The app uses Vite, TypeScript and Three.js. Run `npm run build` to typecheck and write the static site to `dist/`. Run `npm run preview` after stopping the dev server to review the build on the same port.

## Touring the headquarters

Scroll at your own pace, press **Play tour** or jump directly to a chapter. The arrows step between chapters. A scroll gesture or interaction pauses a playing tour. The room menu has direct links to individual examples. The light follows the walk from day through dusk to night. Select a light or press **N** to override it until the next scheduled change.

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

## Where to edit

- `index.html` contains the narrative, navigation, accessible HTML controls and fallback images. Each section specifies a chapter number, a direct navigation stop and an optional scroll length. Each passage specifies its visible time range.
- `src/main.ts` coordinates native scroll, guided playback, reduced motion and controls. `src/styles/site.css` lays out the page and both editions.
- `src/gl/Stage.ts` defines the camera path, responsive framing, lighting and render budget. `src/gl/Director.ts` coordinates the Steward, agents and room instruments.
- `src/gl/world/Plan.ts` defines the building in metres. `Building.ts`, `Atrium.ts` and `Joinery.ts` provide shared materials, architectural details, mouldings and contact lighting.
- `src/gl/steward/` contains the geometry and shaders of the figure and agents. `src/gl/instruments/` contains the market relief, ticker, sales sun and constellation.
- `public/orbital/` holds the three original entrance images, the distant night vista and the study backdrop. Inside, the geometry, lighting, instruments and characters are rendered live. `public/tour/` contains the fallback WebP stills. Recapture them after substantial scene changes.
- `src/tokens.ts` and `src/gl/look/LookRig.ts` define and blend the material palette. The five state colours are paired with labels. Mint identifies the Steward. An asterisk marks sample data.
- `archive/first-walk/`, the optional bake tools and the earlier trading room lightmaps remain for reference.

## Before publishing

`ACCESS_ENDPOINT` in `src/config.ts` is empty. The default page shows **About Sirium** and collects no email addresses. Setting a URL enables the request form, which sends a JSON POST containing an `email` field. Test that integration against the intended service before publishing. The social image path is root-relative until a public origin is chosen.

The browser previews were checked at desktop and emulated phone sizes. Test the live scene on physical phones and headsets before making performance claims.

## Licences

Michroma, Share Tech Mono and Inter are bundled locally under the SIL Open Font License. The licence texts are in `public/fonts/`.
