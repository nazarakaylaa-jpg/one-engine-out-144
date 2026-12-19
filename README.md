# ONE ENGINE OUT: 144 seeded island landings

![License: MIT](https://img.shields.io/badge/license-MIT-green)
![Node 22](https://img.shields.io/badge/node-22%2B-brightgreen)
![Offline, no dependencies](https://img.shields.io/badge/offline-no%20dependencies-blue)

**The one-sentence rule:** your right engine just died over an island chain,
so counter the asymmetric yaw pull with rudder, thread the glowing rings to
spend altitude on purpose, and put the twin down on the one runway before
the glide runs out.

![Engine out, ring ahead, lit instruments](screenshots/1-engine-out-ring.jpg)

## The 144, proved not claimed

**144 missions = 12 islands x 12 seeded slots.** Every tile on the mission
map is a real, flyable landing. Each seeded slot changes the aircraft
(4 twins), the failure mode (6: seized, fire, fuel starvation, oil loss,
bird strike, gear stuck down), the weather (5: dawn, trade-wind noon,
golden hour, dusk squall, storm edge), wind speed and direction, start
altitude, start distance, and ring count (4-7). Nothing is decorative:
`node test/playtest.mjs` asserts 12 x 12 = 144 unique missions against the
exact data structures in `game/src/sim.js` that the browser flies, checks
every aircraft/failure/weather is used, and flies a full mission on
autopilot (7/7 rings, landed) to prove the game is winnable.

![Mission map: 12 islands x 12 seeded slots](screenshots/2-mission-map-144.jpg)

## How to play

- **Mission map:** arrow keys or click to choose a tile, Enter (or click
  again) to fly it, `R` for a random mission.
- **Stick:** mouse, or WASD / arrow keys (pitch and roll). Pull gently:
  stall kills your glide.
- **`Q` / `E` rudder.** The dead right engine yaws you right, harder at
  high throttle and low speed. Hold left rudder (`Q`) against it. This
  pull is the game.
- **Throttle (one engine only):** `Shift` / `Ctrl` or mouse wheel. More
  power buys altitude and sells heading.
- **`Space`** air brake, **`C`** camera, **`P`** pause, **`H`** help,
  **`R`** restart mission, **`Esc`** back to the mission map.
- Thread every gold ring in order (+250 each), then land on the runway:
  aligned within 22 degrees, under 112 kt, sink gentler than 950 ft/min,
  wings near level. Centreline and soft touchdowns pay bonus. Terrain,
  sea and hard arrivals end the mission.

![Close chase view at noon](screenshots/3-cockpit-noon.jpg)
![Short final, runway in sight](screenshots/4-final-approach.jpg)

## Run it

Offline, no build, no dependencies, no network requests. Desktop browser:

```sh
node serve.ts            # serves game/ on http://localhost:8080
```

Or open `game/index.html` from any static file server. Node 22+ for the
entry program and tests:

```sh
node test/playtest.mjs   # 20 checks: the 144, physics, autopilot landing
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes out/dossier.json
```

## How it is built

- `game/src/sim.js` — pure deterministic simulation and mission data (no
  DOM, no `Math.random`, no clock): seeded islands with heightfield
  terrain and a flattened runway strip, ring placement on a convex glide
  profile, flight model with stall, glide sink, wind drift, asymmetric
  thrust yaw, ring scoring and landing detection. The browser and the
  Node playtest import this same file.
- `game/src/main.js` — Canvas 2D software 3D: projected heightfield
  terrain at three levels of detail, runway with threshold stripes,
  centreline, edge and PAPI lights, hangars and trees, glowing rings,
  chase view of the twin (spinning left prop, feathered right prop, smoke
  trail, lit cabin windows), a lit five-gauge instrument panel with
  flashing `R ENG OUT` annunciator, HUD altitude/speed/heading, mission
  map, help/pause/end screens, and synthesized WebAudio (one engine hum,
  ring chime, stall warning). No libraries, fonts or assets loaded.
- `main.ts` — Node 22 entry program; copies `game/` and `screenshots/`
  to the output directory and writes `dossier.json` via
  `vendor/makefun-game.ts` (unchanged from the kit).

MIT licensed; see `LICENSE` (SPDX-License-Identifier: MIT).
