# Validation

## Scope

Reviewed: the production build in `dist/`, and a test build of the same source that adds one debug handle (`window.cc`). Screens: menu, play, pause, won, lost. Levels: all four.

Not in scope: themes, right-to-left text and translations, which the game does not have.

Browser: headless Chromium with software rendering. The test scripts are not part of the repository.

## Coverage

| Domain | State | What was looked at | Not done |
| --- | --- | --- | --- |
| Accessibility | Checked | Names of all buttons, Tab order, focus rings, focus on opening pause, keyboard-only start and restart, reduced motion, target sizes | Screen reader, native 200% zoom |
| Layout | Checked | 320 (probe only), 360x640, 390x844, 844x390, 1440x900; a list of 14 levels; the game inside a frame | Real phone with a notch |
| Writing | Checked | All labels, messages, end screens, README and LEVELS.md | |
| Typography | Checked | Sizes, weights, wrapping, steady numbers, one bundled family | |
| Colors | Checked | Contrast of the token pairs below | Color blindness simulation |
| UI | Checked | Hover, pressed, focus, disabled and selected states, icons, motion | |

Contrast, computed from the final tokens:

| Pair | Ratio |
| --- | --- |
| Main text on a panel | 16.81 |
| Quiet text on a panel, on a row, on the chosen row | 10.35, 9.00, 7.14 |
| Start button, normal and hover | 4.80, 6.43 |
| Next stop, on a plate | 9.39 |
| Warning red on a plate | 6.75 |
| Coin icon on a plate | 10.62 |
| Radio ring on a row | 3.38 |

## Findings

All of these were found while testing, fixed, and checked again.

| Severity | Where | Problem | Fix |
| --- | --- | --- | --- |
| High | `src/physics.ts:64` | A sliding car could not be caught while on the gas | More rear grip and a stability force |
| High | `src/style.css:103` | With many levels, the list pushed Start off the screen | The list scrolls in its own box |
| Medium | `index.html:27` | At 360x640 a long list slid under Start, because a scrolling `fieldset` miscounts its title | A labelled `radiogroup` around a plain scrolling list |
| Medium | `src/game.ts:27` | Spare time piled up, so later deliveries got easier | At most 40 s carry over, the rest becomes points |
| Medium | `index.html:53` | The score was missing during play | Added to the job plate |
| Medium | `src/style.css:15` | White on the hovered Start button was 3.71 to 1 | Darker hover blue, now 6.43 |
| Medium | `src/style.css:177` | On phones, messages covered the map | Messages sit below it |
| Medium | `src/sky.ts:91` | Each change of level kept old textures in memory | Textures are shared or released, the count stays level |
| Low | `index.html:12` | A space was missing in the share image tag | Space added |

Open, not fixed:

| Severity | Where | Problem | Possible fix |
| --- | --- | --- | --- |
| Low | `src/main.ts:126` | The menu shows the list from `levels/index.json` at once, then reads the level files in the background to drop broken ones. A broken level can be visible for a moment. | Check a level only when it is chosen |

## Verification

| Command or check | Result |
| --- | --- |
| `npm run build` (typecheck, level check, Vite) | Passed, run again after the last source change |
| `node tools/validate-level.mjs` on the example from LEVELS.md | `ok` |
| The same on 11 broken copies and on invalid JSON | Exit 1 and a named problem each time |
| Level rules on a road that touches no other | Refused by name |
| Taste probe on `dist/` | 16 of 16. It could not measure 26 text boxes that lie over the 3D picture; the table above covers those colors |
| Autopilot, one full round on each level | All four completed with 34 to 44 s left and 21 to 44 coins |
| `PlayToEarn` calls in those rounds | One `start`, one `coin` per coin, one `task` per delivery, one `end` |
| Touch at 360x640, 390x844, 844x390 | Gas and steering together, release, pause, restart, menu, best score: worked |
| Mouse at 1440x900 | Drive, pause, restart, menu, best score: worked |
| Losing | Both ways end the round: a wrecked car and an empty clock. Enter restarts |
| Water, R key, M key, Esc | Car comes back for 5 s, R costs 5 s, M mutes, Esc pauses with focus on Resume |
| Broken and missing level files | Left out of the menu, the game goes on |
| Inside a frame, without `PlayToEarn` | No scrolling, no links, plays normally |
| `dist/` in a subfolder | Starts, collects coins, asks only its own host for files |
| Sound | No audio before the first press, checked in the browser's audio object |

The autopilot sets steering and pedals directly. It tests the car, the clock, the traffic and the scoring, not the keys. It drives without drawing the picture.

## Completion

Complete for the stated scope. Limits:

- Frame rate is not measured. The game needs a try on a real phone and a real graphics card.
- Nobody has listened to the sound. Only its start and mute were checked.
- Firefox and Safari were not tried.
- No person has judged the difficulty. It is tuned with the autopilot.
