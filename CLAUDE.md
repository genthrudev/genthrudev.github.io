# GenthruDev portfolio — rules for every session

Interactive 3D portfolio (three.js, no build step) for **GenthruDev**, a Roblox game developer.
Live: https://genthrudev.github.io · Repo: github.com/genthrudev/genthrudev.github.io (remote `origin`).

## Content rules (non-negotiable)
- **Game-related content only.** No web apps, video editing or non-Roblox work until the owner says otherwise.
- **Never invent accolades, stats, clients or quotes.** Unknown numbers stay as "—". Only real, verifiable items.
- Works slots in `js/content.js` stay as placeholders until real projects + footage are provided.
- No personal info (real name, phone, personal email). Public contact = genthrudev@gmail.com, Discord `genthrudev`,
  Roblox https://www.roblox.com/users/11858704544/profile, GitHub `genthrudev`.

## Brand
- Name: GENTHRU**DEV** (second half emphasised). Mascot: the red slime (`favicon.svg`). Persona avatar: `assets/avatar-*.jpg`.
- Colours: black `#000`/`#010102` + red `#ff0033`. Font: Inter Tight (UI), JetBrains Mono (labels).
- Style reference: samsy.ninja (HUD, fonts, smooth character, Works layout), igloo.inc (dark, particle feel).

## Map of the code
- `main.js` — loop, state machine (phases: pre/intro/free/approach/mount/rise/takeoff/fly/freefly/land/…), camera, input, modes.
- `js/works.js` — Works theatre (venom water reflection, screen that follows the mouse). `js/about.js` — About void run.
- `js/slime.js` — player/NPC slime (limbs, poses) + `makeTrail`. `js/npcs.js` — NPC slimes on the cliff.
- `js/dragonModel.js` — rigged dragon GLB + saddle + fur. `js/world.js`, `js/structures.js`, `js/terrain.js`, `js/sky.js`.
- `js/content.js` — ALL editable copy (regions, works, about, contact). `style.css` — layered versions; append new rules at the end.

## Workflow
1. Run locally: `python -m http.server 5173` (or the no-cache server) and open http://127.0.0.1:5173.
2. Test every change in the browser (screenshot + console errors) before pushing. The PC is low on RAM: stop servers when done.
3. Commit with a clear message, then `git push origin main`. Pages redeploys in ~1 min; hard-refresh to see it.
4. Commit/push only when the owner asks.
