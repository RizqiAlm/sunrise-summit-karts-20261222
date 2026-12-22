# Sunrise Summit Karts

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/RizqiAlm/sunrise-summit-karts-20261222/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/RizqiAlm/sunrise-summit-karts-20261222/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

Entry for the make.fun bounty [Make the best kart racer game](https://make.fun/bounty/best-kart-racer-game-20261222-1600).

Dawn kart racing above the clouds. Eight karts, three laps of a
mountain-ridge circuit at sunrise: cream asphalt, teal pines, festival
flags, balloons and a huge low sun. You start at the back of the grid —
drift the bends to charge boosts, grab item crates, and cross the
chequered gantry first.

## How to play

Open `game/index.html` in a desktop browser (or serve `game/` with any
static server). No network, no build step, no dependencies.

| Input | Action |
| --- | --- |
| ↑ / W (or hold mouse) | Accelerate |
| ↓ / S | Brake |
| ← → / A D | Steer |
| Shift / Space + steer | Drift — release to fire the charged boost |
| E / Ctrl / click | Use held item |
| P / Esc | Pause |
| M | Mute |
| R | Restart race |

## Items

Driving through a glowing crate deals one item, weighted by position
(leaders get defence, trailers get speed):

- **Sunburst Boost** — stored sunrise: extra top speed with flames.
- **Pine Shield** — nine seconds of protection from sap and bumps.
- **Sap Slick** — golden pine sap dropped behind you; rivals spin on it.

Off the asphalt the ridge gravel drags hard, and past the edge you are
fished out of the cloud sea back onto the road.

## Source layout

- `game/src/track.js` — the segmented ridge circuit, scenery, item rows.
- `game/src/kart.js` — kart physics, drift, the eight-racer roster.
- `game/src/ai.js` — seven rival drivers with temperaments and items.
- `game/src/items.js` — the three pickup items and their rules.
- `game/src/render.js` — pseudo-3D road, dawn sky, karts, HUD, screens.
- `game/src/audio.js` — procedural WebAudio engine and effects.
- `game/src/main.js` — game flow, input, race loop, screenshot staging
  (`?shot=cover|race|boost|finish`) and an autopilot test hook
  (`?autopilot=1`).

`main.ts` copies `game/` and `screenshots/` to `/output` (or
`MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` via `vendor/makefun-game.ts`.
