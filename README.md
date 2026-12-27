# Cape Courier

An open world 3D driving game for the browser. You are a courier with a fast car. Load parcels, follow the blue route, and hand every parcel over before the clock runs out. Grab coins on the way, keep the car in one piece, and beat your best score.

Everything you see and hear is made in code: the car, the land, the towns, the textures and the sounds. The finished site is in `dist/`.

![The game in play](cover.webp)

## How a round works

- **Goal:** finish all deliveries of the level, in order. Stop inside the blue ring (below 30 km/h) to load or hand over a parcel.
- **You lose** when the clock reaches zero or the car is wrecked. Crashes damage the car, and each delivery repairs it a little.
- **It gets harder:** every delivery gives less time for its distance and brings more traffic.
- **Score:** 100 per coin, 1,000 per delivery, 500 more when nothing was hit on the way, 10 per spare second. The best score of each level is kept in this browser.
- **Levels:** Saltmarsh Bay (sunny coast), Red Mesa (desert at sunset), Frostpine Pass (snowfall in the mountains), Harbour Lights (city at night). [LEVELS.md](LEVELS.md) explains how to make more.

## Controls

| Action | Keyboard | Mouse | Touch |
| --- | --- | --- | --- |
| Drive | Up arrow or W | Hold the left button | Gas |
| Brake, reverse | Down arrow or S | Hold the right button | Brake |
| Steer | Left and right arrows, or A and D | Point left or right while a button is held | Slide on the round pad |
| Handbrake | Space | | Drift |
| Back to the road, costs 5 seconds | R | Pause menu | Pause menu |
| Camera: near, far, bonnet | C | | |
| Horn | H | | |
| Mute | M | Speaker button | Speaker button |
| Pause | P or Esc | Pause button | Pause button |
| Start, drive again | Enter | Click | Tap |

## Install, preview, rebuild

You need Node 22 or newer.

```sh
npm install        # once
npm run dev        # play while you change the source
npm run build      # typecheck, level check, then write dist/
npm run preview    # serve dist/ to look at the finished site
```

`npm run typecheck` and `npm run levels` run those two checks alone. `node tools/validate-level.mjs levels/<id>.json` checks one level.

`dist/` is a plain static site with relative paths. Put it on any web host, in any folder. Opening `dist/index.html` straight from disk does not work, because browsers block modules and level files there.

## Where things are

| Path | What it is |
| --- | --- |
| `levels/` | Level files and `index.json`, the ordered list the menu shows |
| `tools/level-rules.mjs` | The level rules, shared by the game and the checker |
| `src/game.ts` | A round: clock, deliveries, coins, damage, camera |
| `src/physics.ts`, `src/car.ts` | How the car drives, how cars are built |
| `src/terrain.ts`, `src/scenery.ts`, `src/sky.ts`, `src/textures.ts` | The world |
| `src/traffic.ts`, `src/nav.ts`, `src/map.ts` | Other drivers, route finding, round map |
| `src/main.ts`, `index.html`, `src/style.css` | Screens and buttons |
| `src/earn.ts` | Reports to `window.PlayToEarn` when the arcade provides it |
| `DESIGN.md`, `VALIDATION.md` | Interface design, checks and their results |

The game uses three.js and plain TypeScript. There is no interface framework, because the interface is three panels and a few numbers over a 3D canvas.

## Play to earn

When the page has a `window.PlayToEarn` object, the game calls `start()` when a round starts, `coin()` for each coin, `task()` for each finished delivery, and `end()` when the round is won, lost, restarted or left. Without the object the game plays the same. The game knows no amounts, addresses or accounts, and makes no request except for its own files.

## Checks

| Command or check | Result |
| --- | --- |
| `npm run build` | Passes: typecheck, level check and production build |
| `npm run levels` | `ok` for all four levels |
| Taste probe on `dist/` | 16 of 16 |
| Autopilot that sets steering and pedals | Finished every level |
| Touch, mouse and keyboard scripts in Chromium | Passed at 360x640, 390x844, 844x390 and 1440x900 |

The browser ran without a graphics card, so the frame rate on real phones and computers is not measured. Details and limits are in [VALIDATION.md](VALIDATION.md).

## License

MIT, see [LICENSE](LICENSE). three.js (MIT) and the Barlow Semi Condensed typeface (SIL Open Font License) keep their own licenses, which are in `public/third-party.txt` and ship with the site.
