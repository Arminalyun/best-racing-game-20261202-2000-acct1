# Lantern Coast GP

[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/Arminalyun/best-racing-game-20261202-2000-acct1/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/Arminalyun/best-racing-game-20261202-2000-acct1/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

Race a golden-hour cliff circuit as the sun sinks into the sea. **Lantern
Coast GP** is a complete arcade racer: a fishhook coastal track with a
hairpin, an arch bridge over the bay and a tunnel through the headland, five
AI rivals, a best-lap ghost, drift physics, boost pads and drafting — all
art drawn procedurally on canvas, all sound synthesized with the Web Audio
API, and the game runs fully offline from static files.

## How to play

Open `game/index.html` in a desktop browser (or `node serve.ts` and open
http://localhost:8080).

- **Steer** ← → or A / D — **Accelerate** ↑ or W — **Brake** ↓ or S
- **Handbrake** Space (throw the car into a drift) — **Boost** Shift
- **Reset** R — **Mute** M — **Pause** P or Esc
- Pick your car colour on the title screen (click a swatch or press Enter).

Three laps, six cars. The lap counter, lap times (best lap highlighted),
position, minimap, speed gauge and boost bar are all on the glass HUD.
Draft behind a rival or hit a glowing boost pad to fill the boost meter;
beat your best lap and a ghost car shows you the line to beat.

## The circuit

Lantern Coast is a fishhook loop around a cliff bay: the start straight runs
the south coast past the striped lighthouse, the road sweeps east, hooks
back west over the arch bridge, dives through the headland tunnel, and
returns along the cliff road. The sky fades from golden hour to dusk across
the three laps — the sun drops, the sea darkens, and the stars come out by
the finish.

## The cars

Every car — yours and the five rivals — is a procedural 3D GT mesh rendered
with hand-written WebGL2 (`game/src/car3d.js`, no libraries): a body lofted
from spline-interpolated cross-sections (sculpted fenders, roof canopy,
rear diffuser, carbon rear wing with endplates), four wheels with alloy
rims, brake discs and calipers, and PBR-style shading — clearcoat metallic
paint with flake sparkle, Fresnel reflections from a procedural golden-hour
environment, dark glass, and glowing tail lights that flare when you brake.
The mesh renders once per paint colour / brake state / dusk level into a
sprite that the Canvas 2D renderer composites, so the race still runs at
60 fps; if a browser has no WebGL2, the game falls back to its 2D car
drawing and keeps working.

## Files

- `game/index.html` — the page; `game/src/` — the game, one module per
  concern (`config`, `track`, `renderer`, `car`, `car3d`, `ai`, `audio`,
  `hud`, `input`, `shots`, `main`).
- `screenshots/` — the four trailer shots (start grid, hairpin drift,
  bridge at dusk, finish), rendered from the game itself at 1280×720.
- `tools/shoot.mjs` — re-takes the screenshots; `tools/sanity-check.mjs`
  — play-tests the game in a real browser (title → race → reset → pause,
  zero console errors, zero network requests).

100% original art, sounds and names. No network requests, no assets, no
libraries — just the browser.
