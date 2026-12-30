# Steward workshop

Aureole remains the production Steward until the owner explicitly changes that decision. Work in the `steward-workshop` worktree. Leave the landing page, `Companion.ts`, `Aureole.ts`, `kit.ts` and the illustrated tour intact. Votes have no effect on the tour.

## Open the workshop

The [LAN workshop](http://192.168.68.134:5210/) and [local workshop](http://127.0.0.1:5210/companions.html) on the Mac mini use the same files. A local copy on another Mac has its own `workshop/verdicts.json`. Preserve that machine’s file when deploying a new version. There is no automatic sync. To restart it from this worktree if needed, run the following commands. Install dependencies with `npm ci` on a fresh checkout.

```sh
cd /Users/jessica/projects/sirium-workshop
nohup npx vite --port 5210 --strictPort --host 0.0.0.0 > workshop.log 2>&1 < /dev/null &
```

For offline review, run `node tools/pocket.mjs` with this server running and `CHROME_PATH` set as below. Open `.vite/relight/Sirium.html` in a browser. The file bundles the 84 models, the rendered contact sheets and the pose sheets. With WebGL available, drag a figure to turn it and use **Play all**, **Travel**, **Portrait** or **Night**. A viewer without WebGL shows a still of each selected pose. Use the server for voting, comparing with the original artwork and walking into the hall. No private feedback goes into the portable file.

Use this server on a trusted network. Anyone who can open it can review designs and edit the shared file. The bare root on 5210 opens the grid. The [normal tour](http://127.0.0.1:5210/index.html) and [audition links](http://127.0.0.1:5210/?steward=lucius3#ask) still use the real building. The main server runs independently on 5199.

## What to carry forward

The owner reviewed all 49 earlier studies and disliked most. Only Fold (`fold`), Datum (`lucius3`), Lucius (`lucius`), Visage (`visage`) and Rainkeeper (`rainkeeper`) were “not fully disliked”. None won. They start without ratings. The archive is available at [d7aa4ef](https://github.com/devSebb/sirium-site/tree/d7aa4ef/src/gl/candidates).

Treat the local brief and research as earlier background. Their push toward friendly cartoon characters predates this verdict. The five references suggest questions for the next batch. Can one change of silhouette explain a state as clearly as Fold? Can layers of light, a mask or negative space suggest a person at a distance? These are hypotheses to test. Treat these as questions about the earlier round.

## Direction after the owner's review

The owner rejected **all 36** concepts in Forms of attention as creepy and unpleasant to see every day. The batch was removed after commit `a2c4b23`. Preserve its No votes in the local file and never recycle the IDs. The owner kept the original five references and Aureole. They asked for a new exploration based specifically on three of those references.

In **Good company**, the owner liked Survey and Edition, found Edition far too animated and saw some potential in Cadence. The other 18 designs were rejected. Treat the request to move away from a Disney look as applying to the drawing as well as the acting. A still can already feel overacted through a swoop of hair, a lifted eyebrow or a theatrical lean. The owner also asked to see robots and designs specific to Sirium. Nothing has been selected for production.

The next round, **At Sirium**, tested four ideas.

- **Survey** keeps the long diagonal coat and its thin sections of light. Test whether carrying the hall's model table makes the Steward's job clearer than holding a single ring.
- **Edition** keeps a single handoff. Lower the elbows and give the visitor time to read. Try the arch as a cutout in the work itself. A loose corner can carry the rhythm of speech while the shoulders stay still.
- **Cadence** makes the team visible. Count the agents at thumbnail size and watch which one leaves. The first pass lost small lights against the stone. Keep daylight between the lights and use a darker surface behind them.
- **Robots** use the same three actions. Give them weight, an obvious way to turn toward someone and a small task for their hands. The hall supplies the proportions of the arch, the flutes on a column and the joints between warm materials. An empty hoop in place of a head can read as a missing part. Avoid exaggerated boots, toy proportions, armour, dark visors with paired eyes, butler costumes and almost-real faces.

The test is whether you would be glad to share the room on an ordinary morning. Let the head and shoulders turn toward the visitor, then stop. Keep champagne as the identifying light, amber for a decision and mint #7DF5C4 for approval. Check each change of state in greyscale.

### Light shift

[Open Light shift](http://localhost:5210/companions.html?batch=Light+shift) for 30 independent 3D variations. The owner liked the direction of Day shift and wanted to feel the projection in the design. No individual Day shift favourites were named, so each number has a counterpart. Use **Compare with** to play the two performances together, for example [Loom and Brocade](http://localhost:5210/companions.html?batch=Light+shift&id=shift-loom,light-brocade). The `redo` field points back to the source. The new ID keeps each verdict independent. The grid uses live renders. The art style filter separates 25 hologram studies and five robot studies.

Three questions guided this pass.

- **What does the light do?** [Double Negative’s account of holographic VFX](https://www.awn.com/vfxworld/double-negative-delivers-joi-blade-runner-2049) prompted a test of depth during a turn. Watch the layers pass each other in Brocade’s sleeves and Citadel’s streets. Keep the brightest edge on the thing offered to the visitor.
- **Can you see someone move through the room without seeing their face?** [Kazuchika Kise describes how water spray made an invisible action legible](https://theghostintheshell.jp/en/feature/interview05_2). With Nimbus the canopy turns first, then the rain gathers into a fan. Follow the rain at room distance and check that the handoff remains readable.
- **What would the robot look like on a day off?** [Christopher Nolan describes the range of actions hidden in a simple machine](https://phys.org/news/2014-10-qa-interstellar-filmmaker-nolan-robots.html). Look at the resting shape of Foliofin’s lamp and Campana’s bell. See whether tipping one joint toward a visitor gives it attention before any lights switch on.

These are moving design studies. Judge the idea, likeness and motion separately in the note. A useful test is to let the idle loop run while reading, then call the Steward, ask it to listen and leave a decision pending. A gesture that works once can become distracting over a working day.

### Day shift

[Open Day shift](http://localhost:5210/companions.html?batch=Day+shift) to judge 30 new helpers. At desktop width each column follows one family. On a phone use the family filter. Read the action before the name. What has the Steward noticed, and what are they offering to do for you? Would that gesture still feel welcome on the hundredth morning?

- **Androids and robots** separate two ways to make a machine attentive. Aperture dispatches agents with a hand. Understairs offers its whole body as a set of steps. Compare both against Low Table, which can do most of its work from beside your chair.
- **Cyborgs and humanoids** put a skill into the body. Span bridges a gap for two agents with his forearm. Rookery sends the birds in her coat to work. Check that a person with a clear intention comes through before you inspect the mechanism.
- **Butlers and avatars** test how far service can bend the room. Valet offers a view through a closed lift. Waypoint carries a walkable city. Darkroom pulls a real chair out of a drawing. Keep the invitation legible when the spectacle stops.

Three research questions shaped the acting notes.

1. Does the gesture survive without effects? Spielberg used conventional video of actors alongside capture footage to choose performances for [Ready Player One](https://www.fxguide.com/fxfeatured/ready-player-one-inside-the-oasis/). Try Waypoint's turn and outstretched hand with the city hidden. The invitation should already read.
2. Can a rigid head listen? The animators interviewed by [Sight and Sound](https://www.bfi.org.uk/sight-and-sound/interviews/wild-robot-dreamworks-animation-chris-sanders) studied silent comedy for whole-body expression. Test Bowline by freezing the head and shifting weight over the working foot. Give Understairs a pause after it kneels so the visitor has time to step up.
3. Where does useful motion become a social cue? [Apple's ELEGNT study](https://machinelearning.apple.com/research/elegnt-expressive-functional-movement) explored both in a lamp-like robot. Test Pendulum turning toward the reader before aiming the light at the book, then remove the first turn. Keep it only if the reader can tell who the lamp is attending to.

All 30 [Day shift](http://localhost:5210/companions.html?batch=Day+shift) cards open on a moving full figure. Choose **Original art** to inspect the illustration or **Side by side** to compare it with the live model. **Portrait** brings the camera closer. The [illustration prompts](../workshop/day-shift-prompts.json) are keyed by ID. The new geometry interprets the artwork, so check faces and hands as well as the silhouette.

### After hours

[After hours](http://localhost:5210/companions.html?batch=After+hours) defaults to full figures. All 24 cards open in live 3D. Choose **Original portraits** on the grid or use [the portrait grid](http://localhost:5210/companions.html?batch=After+hours&bodies=0) for the earlier square artwork. In detail use **Original art** to switch between illustrations or **Side by side** for a [direct comparison with the performance](http://localhost:5210/companions.html?batch=After+hours&id=hours-daybreak&view=pair). Both illustrations and the moving figure share one ID, note and verdict. See the [full figure prompts](../workshop/after-hours-bodies-prompts.json).

The [dated bookmark](http://localhost:5210/companions.html?batch=2026-12-29+%C2%B7+After+hours) opens this same batch. The owner preferred the likeness and detail of the original Atrium illustration even after we revised the 3D heads. All 24 original portraits use Atrium as their visual reference. Each has an independent vote, a full 1254 × 1254 PNG, a face crop and eight written gestures. Keep the [original prompts](../workshop/after-hours-prompts.json) keyed by the new IDs.

- **01–09** revisit Parallax, Eclipse, Bridge, Palimpsest, Arcade, Murmuration, Armillary, Iris and Ephemeris, in that order. Look at the eyes and the set of the shoulders before reading the concept. Can you tell who is listening?
- **10–17** explore the eight earlier picks. Compare Keystone against Atrium for likeness, Reed against Dial for a mechanical head, and Typesetter against Folio for age and character.
- **18–24** explore [different materials](http://192.168.68.134:5210/companions.html?batch=After%20hours&family=Materials). The rain, reflections, light and walnut can change the face itself. The more disruptive cuts and moving parts work better in the collar, the coat or the architecture. Check that they leave the gaze readable.

Use **Portraits** to compare faces across the grid. Open **Original art** and choose **Compare with Atrium** to pin the original on the left. [Start with Cross Section](http://192.168.68.134:5210/companions.html?batch=After%20hours&id=hours-cross-section&view=atrium). The arrows change the new picture on the right. Only that picture gets a vote. **Full portrait** restores the complete composition and **Full size** opens the source PNG. Use **View in 3D** to return to the performance. On a variation the link to the earlier 3D study plays the two models together.

### Earlier motion studies

The nine previous 3D entries are now in [Motion studies](http://192.168.68.134:5210/companions.html?batch=Motion%20studies). Their IDs and links still work. The eight original picks retain their art, models and votes.

The owner marked **Atrium, Contour and Baton** Love and **Survey, Index, Folio, Concourse and Dial** Maybe. These votes describe the illustrations at the start of the motion round. Read the live file again before planning another batch. The owner asked for bolder variations and wanted to see movement before judging the look. A vote for an illustration leaves the performance open for review.

The eight picks now have articulated 3D studies. The nine variations each test one of the three Loves. Compare the moment when the Steward asks for a decision, then look away for a few seconds and come back. Can you see what needs your attention without reading a label?

| Starting point | Variations | What to watch |
| --- | --- | --- |
| Atrium | Parallax, Arcade, Palimpsest | Can a projecting floor or one raised arch identify a room at a glance? |
| Contour | Eclipse, Armillary, Iris | Can two crossing discs, rotating rings or an opening fan make the pause legible? |
| Baton | Murmuration, Bridge, Ephemeris | Can you track the agent that leaves a flock, a vibrating string or an orbit? |

Arcade and Bridge explore physical robots. The other seven variations are projections. The shared body rig makes the hand gestures easy to compare but gives the figures similar posture. Judge the stance and the object separately. The early studies still need individual gait and tailoring work before a final selection.

### Portrait direction

[Original artwork](http://192.168.68.134:5210/companions.html?portrait=1&verdict=shortlist) leads the gallery. The owner prefers the faces and finish of these eight illustrations. Keep the files intact and show them even when a model exists. The illustration and live study use one verdict. **Full size** opens the actual illustration, **View in 3D** switches to the live study and **Side by side** keeps the illustration visible as the model turns. [Compare Atrium](http://192.168.68.134:5210/companions.html?portrait=1&id=survey-atrium&view=pair) and use the arrows to step through the other originals. Use `view=art` to share the still alone.

The owner preferred the faces in the eight original illustrations to the simplified mannequin heads in the first motion pass. They asked for a more creative interpretation of each head. Keep the quiet, adult profile, fine contours and characteristic hair of the earlier drawings. Use the turn toward the visitor to communicate attention. The clearest departures in the variations come from the work each character does. Parallax carries the building's sections through the crown, Murmuration sheds gold from the hair, and the robot Arcade holds a receding hall inside the head.

Open [Portraits](http://192.168.68.134:5210/companions.html?portrait=1) for the illustrations and all 17 articulated studies, or [compare the three Loves](http://192.168.68.134:5210/companions.html?portrait=1&id=survey-atrium,survey-contour,cadence-baton). **Portraits** switches the grid between head studies and the full catalogue. Inside a study, **Portrait** switches the camera between the head and the whole figure. Drag to turn it, including in comparisons. **Travel** follows the subject during a close-up. Portrait playback opens on the face. **Summon** replays arrival, and **Away** pulls back to show the empty floor ring.

### What the earlier rounds taught us

The same face, proportions and materials kept returning under different names. A builder could make that language more intricate without testing whether anyone wanted it. The owner had to judge dozens of finished pieces to reject a premise. Ask for a verdict on the silhouette and one action first. Inspect a different artist's work at thumbnail size before reading the explanation.

In the workshop's distance view the folded letter and single question stroke separated clearly from the floor. One projected figure held a request over its torso, where it merged into the costume. Another let the request clear the elbow against open space. Preserve that gap. The useful part of a uniformed host is the timing of an offer. Leave the uniform behind.

### Research translated into acting tests

- **Keep weight when the substance changes.** [Universal Everything's motion studies](https://www.universaleverything.com/art/presence) start from recorded dancers, and [its material transformations](https://www.universaleverything.com/art/transfiguration-2024) keep a steady stride. Block the load-bearing side, the free shoulder and a pause before a turn. A cloud should still have a stance when its particles stop.
- **Project a performance.** [Fuel's film breakdown](https://www.fxguide.com/fxfeatured/prometheus-rebuilding-hallowed-vfx-space/) relates point-cloud playback to captured human motion. Concentrate samples at the pivot, supporting edge and handoff. Let the quieter planes dissolve. Check that a side view still has a front and a back.
- **Give the light thickness.** [Anthony McCall's projected light](https://shop.tate.org.uk/face-to-face-2024-anthony-mccall-limited-edition-54-/53024.html) becomes a surface through haze. [Orange's anime material studies](https://cgworld.jp/feature/201710-cgw231T2-houseki04-2.html) place reflective fibres inside a second layer. Try one bright contour with an interior at a visibly different depth. Rotate it against sunlit stone and check the far edge stays subordinate.
- **Make attention cost a movement.** [Apple's expressive robotics study](https://machinelearning.apple.com/research/elegnt-expressive-functional-movement) separates functional goals from expressive choices. Interrupt the idle activity, rotate the upper mass first, catch up with the base and hold. Send a speaking pulse through a different part so the turn toward the owner lasts through the sentence.
- **Let the room describe the visitor.** [Random International's rain installation](https://www.random-international.com/rain-room/) makes an interruption reveal presence. [Sucker Punch's game effects](https://blog.playstation.com/?p=345372) carry wind across many materials. Test a single cause shared by an outline, a cast pool and a wake. A missing part of the field must move with its owner.
- **Change the rules at dusk.** In [a director's account of a forest spirit](https://www.nausicaa.net/miyazaki/interviews/m_on_mh.html), its different forms follow what it does at night. Try a daylight body that intercepts light and a night body that sends it out through the same edges. Preserve silhouette and attention through the change.
- **Restrict the vocabulary.** [A game designer's account of nonverbal cooperation](https://gamecenter.nyu.edu/game-designers-in-detail-chris-bell/) and [Territory's hologram motion tests](https://territorystudio.com/project/ghost-in-the-shell/) suggest testing what a gesture lets a viewer do. Keep thinking inside the silhouette. For a request, isolate one thing outside it and wait. For approval change the gap or release the load once. Shuffle greyscale stills and ask who moves next.
- **Let each light retain a history.** [Rafael Lozano-Hemmer's pulse installation](https://www.lozano-hemmer.com/pulse_room.php) advances a recorded rhythm through a grid. When a light joins a figure or receives an instruction, let the eye follow that same light back out. Check the remaining figure when the last agent leaves.

## Review loop

Open [Light shift](http://localhost:5210/companions.html?batch=Light+shift), [Day shift](http://localhost:5210/companions.html?batch=Day+shift), [After hours](http://192.168.68.134:5210/companions.html?batch=After%20hours), [Love + Maybe](http://192.168.68.134:5210/companions.html?verdict=shortlist) or the [new robots](http://localhost:5210/companions.html?batch=Day+shift&family=Robots). Open a motion study to see arrival followed by all seven states. It returns to idle after one pass. Choose a state in the controls or click its description to interrupt. **Space** steps through poses. **Play all** restarts the sequence. Reduced motion opens on a still pose and allows deliberate state changes.

On an earlier pick use **Original art** to check the source illustration and **View in 3D** to resume. **Compare with** puts a study beside its predecessor. Select a name to return to one design. For example, [Contour and Eclipse](http://192.168.68.134:5210/companions.html?id=survey-contour,contour-eclipse) play the same states together. The remaining concept cards show a single illustration and highlight written gestures with **Space**. Only models have a hall link.

The landing grid starts with **Hide rejected** on. Clear it or open [Good company](http://192.168.68.134:5210/companions.html?batch=Good%20company) directly to inspect the previous 21. Image prompts for [At Sirium](../workshop/at-sirium-prompts.json) and [Good company](../workshop/good-company-prompts.json) are keyed by ID. Keep notes from a conversation distinct from explicit Love or Maybe votes.

Stop after presenting concepts. Build from Love and Maybe votes, including variations on those picks when the owner requests motion studies. Give every variation a new ID and let the owner judge it separately. Check each selected study in the real hall by day and night, through travel, arrival and all seven states. Take two or three owner favourites to the final round and inspect frame sequences for every transition. Keep independent critiques separate from owner votes.

1. Read `workshop/verdicts.json` and the matched takes before planning a batch. Keep the owner's words separate from your interpretation. Record which idea each new design tests in its one-line description. Try a cheap silhouette when the premise is uncertain.
2. Choose a batch, optionally filter to **Unreviewed**, and press **Start review**. The originals appear first, sorted by verdict. Dated batches follow from newest to oldest, then the references and production. Search matches names, IDs, family, tone and idea. The counter tracks progress within the selected batch and search.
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

Use an SVG silhouette, PNG, JPEG or WebP. Images stay outside `public/`. For a square or vertical illustration, add `"face": [41, 31, 1.58]` to enable portrait review. The first two numbers are the centre in percent from the left and top of the source image. The last is the zoom, greater than 1 and at most 8. For 2∶3 full figures set `"tall": true`. The crop is square and zoom is relative to source width. To pair an existing square illustration with a second 2∶3 full figure, leave `image` and `face` intact and add `"body": "arc-body.webp"`. Inspect the face sheet for cropped chins and allow room above the hair. Use `redo` for the ID of the earlier study. Concepts can be compared, rated and annotated immediately. The 3D controls and hall link appear when a model is added.

Optional `family`, `artStyle`, `movement`, `palette` and `agents` strings supply the filters. Add a `states` object with one line each for `arriving`, `idle`, `listening`, `thinking`, `speaking`, `needs-you`, `approved` and `unbound` (Away). See [Survey](../src/gl/candidates/takes/datum-survey.json) for a complete take. Keep a stable numeric `order` for matching cards to a sheet. Concept batches use up to 36 images per PNG. Interleave the families in a repeating order for one column per family.

## Add a model

Keep `image`, `face` and any `body` in the same take and add `file` and `export` to retain the illustrated grid card and open in live 3D. The older `artwork` field puts the original on a separate shelf. Omit both image fields for a rendered thumbnail. For a separate variation create a fresh take and set `redo` to the original ID. No registry edit is needed.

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

For a variation on the shared rig, add a hyphenated file under `src/gl/candidates/motion/` and its matching take. Follow [Eclipse](../src/gl/candidates/motion/contour-eclipse.ts) and [its take](../src/gl/candidates/takes/contour-eclipse.json). Use `"file": "motion/contour-eclipse"` and `"export": "create"` with the appropriate ID. The factory passes a body profile and an [instrument](../src/gl/candidates/motion/instrument.ts) to [perform](../src/gl/candidates/motion/perform.ts). Build the object once, then set its pose and the two palm targets in the returned frame function. The rig solves the elbows after that function runs. Use the state's elapsed time for single gestures and the reduced-motion clock `g.t` for repeating actions. Include all eight descriptions to enable the guided playback and clickable rows.

The discovery globs live in [roster.ts](../src/gl/candidates/roster.ts). Write the JSON first to reserve a card. Set `"pending": true` while drafting. In development, missing files, invalid JSON, failed imports and throwing factories or updates show **In progress**. Refresh after fixing a failed load. Finish syntax and type fixes before building. The studio build compiles every model.

The shared rig takes a `sitter` from [portrait.ts](../src/gl/candidates/motion/portrait.ts). Human profiles use [sculpt.ts](../src/gl/candidates/motion/sculpt.ts) for proportions, [locks.ts](../src/gl/candidates/motion/locks.ts) for hair and accessories and [etch.ts](../src/gl/candidates/motion/etch.ts) to batch the surfaces into a single mesh. Sculpt in millimetres relative to the neck pivot. The renderer converts to metres. Each robot has its own head factory. The portrait camera is available for takes whose file path begins with `motion/`. Set `portraitFrame` to the close camera's vertical centre and visible height in metres. Set `artCenter` to the horizontal position of the head as a percentage of the illustration width. Both are optional. Compare a resting profile and a front-facing listening pose against the source. Preserve the full resolution image and its original composition.

[Head lighting](../src/gl/candidates/motion/radiance.ts) estimates exposure to the sky on the sculpt once at construction and uses small depth-tested lights to soften its silhouette. Inspect the hairline and jaw in motion. A close-up can reveal a mismatch even when the whole figure reads well at room scale.

## Contract and limits

- Use Three.js 0.188 and strict TypeScript. Keep the model procedural and self-contained. Reuse the kit palette, finishes, glow, rim light and motion helpers. Allow canvas textures and shaders. Avoid new dependencies or postprocessing.
- Work in metres with the floor at the origin, +Y up and +Z forward. Fit a 0.6 m radius by 1.85 m high cylinder throughout gestures. Centre a hovering figure near y = 1.25 m, where agents orbit. Check the silhouette at about 40 pixels tall and above the model table.
- Make idle, listening, thinking, speaking, needs-you, approved and unbound distinct in shape and motion. Use the eased `weight` values for transitions, `beat` for a one-shot gesture and `voice` for speech. Respect `look` (positive yaw toward +X, positive pitch down), local velocity `travel`, `presence` from zero to one, `night` from day to night and a still pose for `reduced`. Reserve mint for confirmation. Check contrast against pale stone.
- Keep a model under about 90 draws and 150,000 triangles. Time construction separately and keep it under 150 ms. Merge static geometry by material. Allocate outside the frame loop, seed any randomness, and use only `time` and `dt` as clocks. Handle zero delta. Avoid browser DOM dependencies in worker-rendered models. The workshop shares one WebGL renderer and caches visible portraits.

## Capture and check

Run against the workshop dev server. The hall tool waits for the selected model, then reads the real WebGL canvas at `/?steward=<id>&still&t=2.6` without the page controls. The batch tool places day, night and hall together for each model, labels concepts and drafts, and splits every 32 rows into numbered PNGs. Choose the unique batch name or its complete dated menu label. The aliases `reference` and `production` select the retained groups.

```sh
export CHROME_PATH="$HOME/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
export BASE=http://127.0.0.1:5210
mkdir -p .vite
node tools/shoot-hall.mjs .vite/hall.png lucius3
node tools/contact-sheet.mjs .vite/references.png reference
node tools/contact-sheet.mjs .vite/good-company.png "Good company"
node tools/contact-sheet.mjs .vite/at-sirium.png "At Sirium"
node tools/contact-sheet.mjs .vite/after-hours.png "After hours"
node tools/contact-sheet.mjs .vite/after-hours-faces.png "After hours" --faces
node tools/contact-sheet.mjs .vite/after-hours-bodies.png "After hours" --bodies
node tools/performances.mjs .vite/light.png "Light shift" --audit
node tools/performances.mjs .vite/light-night.png "Light shift" --night
node tools/performances.mjs .vite/light-heads.png "Light shift" --portrait
node tools/performances.mjs .vite/light-poses.png "Light shift" --poses --reduced
node tools/contact-sheet.mjs .vite/light-hall.png "Light shift" --live
node tools/contact-sheet.mjs .vite/day-shift.png "Day shift"
node tools/contact-sheet.mjs .vite/day-shift-details.png "Day shift" --faces
node tools/verify-figures.mjs
node tools/contact-sheet.mjs .vite/motion-studies.png "Motion studies"
node tools/verify-portraits.mjs
node tools/portrait-sheet.mjs .vite/portraits.png
node tools/portrait-sheet.mjs .vite/portraits-night.png --front --night
node tools/verify-motion.mjs
node tools/shoot.mjs .vite/day.png "sheet=fold"
node tools/shoot.mjs .vite/night.png "sheet=fold&night=1"
node tools/shoot.mjs .vite/gesture.png "sheet=fold&at=0.35"
node tools/shoot.mjs .vite/far.png "solo=fold&mood=speaking&t=3.1&yaw=0.5&far=1" 900 900
```

Use `--live` on a contact sheet to capture day, night and the real hall for each model even when the grid uses illustrations. The performance sheet shows six across at 2.6 seconds. Its `--audit` JSON measures one foreground render and construction with the module already loaded. Bounds sample CPU vertices across poses. Shader displacement, proxy geometry and transparent effects require visual inspection. Use `--poses` with and without `--reduced` to catch duplicated frames across the seven states. Pixel differences alone cannot tell whether a human can distinguish those states.

The figure check opens all 30 Light shift thumbnails and all 54 full-length illustrations and checks their framing, navigation and comparison controls. Set `PROOF_DIR=.vite/ensemble` to save desktop and phone screenshots. The portrait check opens the owner's dated link, decodes every original, checks the pinned comparison, switches to 3D and exercises mobile and three-way views. The motion check opens every completed model with an arrival description in Chromium. It checks canvas changes, gesture controls, original art where present, comparison playback and reduced motion. It leaves votes and notes untouched. Inspect the resulting images for clipping, both lights, the offered decision and the distance read.

Run `npx tsc --noEmit`, `npm run build` and `npm run build:studio`. The public output in `dist/` must stay identical to v1. The studio goes to `.vite/studio/`. For release verification while 5199 is occupied, run `npx vite preview --host 127.0.0.1 --port 5211 --strictPort`, then `npm run verify:v1 -- http://127.0.0.1:5211/ --tour` in a second terminal with `CHROME_PATH` set.
