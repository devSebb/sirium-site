# Steward workshop

Aureole remains the production Steward until the owner explicitly changes that decision. Work in the `steward-workshop` worktree. Leave the landing page, `Companion.ts`, `Aureole.ts`, `kit.ts` and the illustrated tour intact. Votes have no effect on the tour.

## Open the workshop

The [LAN workshop](http://192.168.68.134:5210/) and [local workshop](http://127.0.0.1:5210/companions.html) use the same files. To restart it from this worktree if needed, run the following commands. Install dependencies with `npm ci` on a fresh checkout.

```sh
cd /Users/jessica/projects/sirium-workshop
nohup npx vite --port 5210 --strictPort --host 0.0.0.0 > workshop.log 2>&1 < /dev/null &
```

Use this server on a trusted network. Anyone who can open it can review designs and edit the shared file. The bare root on 5210 opens the grid. The [normal tour](http://127.0.0.1:5210/index.html) and [audition links](http://127.0.0.1:5210/?steward=lucius3#ask) still use the real building. The main server runs independently on 5199.

## What to carry forward

The owner reviewed all 49 earlier studies and disliked most. Only Fold (`fold`), Datum (`lucius3`), Lucius (`lucius`), Visage (`visage`) and Rainkeeper (`rainkeeper`) were “not fully disliked”. None won. They start without ratings. The archive is available at [d7aa4ef](https://github.com/devSebb/sirium-site/tree/d7aa4ef/src/gl/candidates).

Treat the local brief and research as earlier background. Their push toward friendly cartoon characters predates this verdict. The five references suggest questions for the next batch. Can one change of silhouette explain a state as clearly as Fold? Can layers of light, a mask or negative space suggest a person at a distance? These are hypotheses to test. The owner has not endorsed a particular style.

## Review loop

1. Read `workshop/verdicts.json` and the matched takes before planning a batch. Keep the owner's words separate from your interpretation. Record which idea each new design tests in its one-line description. Try a cheap silhouette when the premise is uncertain.
2. Choose a batch, optionally filter to **Unreviewed**, and press **Start review**. The grid puts dated batches first, newest to oldest, followed by the references and production. Search matches names, IDs, family, tone and idea. The counter tracks progress within the selected batch and search.
3. Vote on a card or in its detail view. **1** means Love, **2** Maybe, **3** No. Click a selected vote again to clear it. Add one line on what to keep or change. Enter leaves the note field. **←** and **→** move through matching designs. **Space** cycles poses. **Esc** returns to the grid. **Hide rejected** removes No votes from view.
4. Compare two or three using the split rectangles on the portraits. **Line-up** shows models at a common scale. Drag or use Shift with an arrow to rotate. Home resets the pose and framing. Try **Play all**, **Travel**, **Summon**, **Across the hall** and **Night**. Use **See in the hall** for the real camera and lighting. Bracket keys switch models there. Share a [detail link](http://192.168.68.134:5210/companions.html?id=fold) or a [comparison](http://192.168.68.134:5210/companions.html?id=fold,lucius3).
5. Wait for **Saved to file**. If saving fails, use **Retry** before leaving. **Copy verdicts** exports all rated or annotated entries, including hidden rejections. Reload another browser to read new edits. Use the notes to narrow the next round and preserve distinct alternatives under new IDs.

The development server and Vite studio preview create `workshop/verdicts.json` in this worktree. It is gitignored and stays on this machine. The server merges edits by ID and field and replaces the file atomically. A row has the form `{"verdict":"maybe","note":"Keep the turn"}`. A note alone has a null verdict. Clearing both fields removes the row. An absent ID is unreviewed. Preserve the file when moving worktrees. The studio HTML on its own has no write endpoint.

## Add a concept

Use a stable ID of up to 80 lowercase letters, digits or hyphens, starting with a letter or digit. Add `src/gl/candidates/takes/arc.json` and a local image beside it. The ID comes from the filename. An explicit `id` must match. Give every member of a batch the same ISO date and batch name. The grid sorts by optional numeric `order`, then name.

```json
{
  "name": "Arc",
  "date": "2026-12-30",
  "batch": "Thresholds",
  "idea": "A sliver of the arch tips forward to offer a decision.",
  "image": "arc.svg"
}
```

Use an SVG silhouette, PNG, JPEG or WebP. Images stay outside `public/`. Concepts can be compared, rated and annotated immediately. The 3D controls and hall link appear when a model replaces the image.

## Add a model

Replace `image` with `file` and `export` in the same take to retain its feedback. For a separate variation create a fresh take and set `redo` to the original ID. No registry edit is needed.

```json
{
  "name": "Arc",
  "date": "2026-12-30",
  "batch": "Thresholds",
  "idea": "A sliver of the arch tips forward to offer a decision.",
  "file": "Arc",
  "export": "arc",
  "family": "Light",
  "tone": "Architectural",
  "frame": [1.25, 1.5],
  "angle": 0.2,
  "light": "#695541"
}
```

Create `src/gl/candidates/Arc.ts` with a named `export function arc(): Candidate`. The factory returns a fresh Three.js `Group` as `root` and an `update(frame: Frame)` method. See [the contract](../src/gl/candidates/kit.ts) and [Fold](../src/gl/candidates/Fold.ts). The factory filename omits the extension. Optional `frame` gives portrait centre and visible height in metres, `angle` is yaw in radians and `light` tints the backdrop. Optional `copy`, `line`, `fits` and `build` describe acting, sample speech, fit and construction.

Both globs live in [roster.ts](../src/gl/candidates/roster.ts). Write the JSON first to reserve a card. Set `"pending": true` while drafting. In development, missing files, invalid JSON, failed imports and throwing factories or updates show **In progress**. Refresh after fixing a failed load. Finish syntax and type fixes before building. The studio build compiles every model.

## Contract and limits

- Use Three.js 0.188 and strict TypeScript. Keep the model procedural and self-contained. Reuse the kit palette, finishes, glow, rim light and motion helpers. Allow canvas textures and shaders. Avoid new dependencies or postprocessing.
- Work in metres with the floor at the origin, +Y up and +Z forward. Fit a 0.6 m radius by 1.85 m high cylinder throughout gestures. Centre a hovering figure near y = 1.25 m, where agents orbit. Check the silhouette at about 40 pixels tall and above the model table.
- Make idle, listening, thinking, speaking, needs-you, approved and unbound distinct in shape and motion. Use the eased `weight` values for transitions, `beat` for a one-shot gesture and `voice` for speech. Respect `look` (positive yaw toward +X, positive pitch down), local velocity `travel`, `presence` from zero to one, `night` from day to night and a still pose for `reduced`. Reserve mint for confirmation. Check contrast against pale stone.
- Aim for about 60 draws and 150,000 triangles per model. Merge static geometry by material. Allocate outside the frame loop, seed any randomness, and use only `time` and `dt` as clocks. Handle zero delta. Avoid browser DOM dependencies in worker-rendered models. The workshop shares one WebGL renderer and caches visible portraits.

## Capture and check

Run against the workshop dev server. The hall tool waits for the selected model, then reads the real WebGL canvas at `/?steward=<id>&still&t=2.6` without the page controls. The batch tool places day, night and hall together for each model, labels concepts and drafts, and splits every 32 rows into numbered PNGs. Choose the unique batch name or its complete dated menu label. The aliases `reference` and `production` select the retained groups.

```sh
export CHROME_PATH="$HOME/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
export BASE=http://127.0.0.1:5210
mkdir -p .vite
node tools/shoot-hall.mjs .vite/hall.png lucius3
node tools/contact-sheet.mjs .vite/references.png reference
node tools/shoot.mjs .vite/day.png "sheet=fold"
node tools/shoot.mjs .vite/night.png "sheet=fold&night=1"
node tools/shoot.mjs .vite/gesture.png "sheet=fold&at=0.35"
node tools/shoot.mjs .vite/far.png "solo=fold&mood=speaking&t=3.1&yaw=0.5&far=1" 900 900
```

Inspect the resulting images. Check the transitions, both lights, the offered decision and the distance read. Run `npx tsc --noEmit`, `npm run build` and `npm run build:studio`. The public output in `dist/` must stay identical to v1. The studio goes to `.vite/studio/`. For release verification while 5199 is occupied, run `npx vite preview --host 127.0.0.1 --port 5211 --strictPort`, then `npm run verify:v1 -- http://127.0.0.1:5211/ --tour` in a second terminal with `CHROME_PATH` set.
