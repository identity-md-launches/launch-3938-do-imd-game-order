# Design

## Overview

Cape Courier is a realistic driving game for all ages, played inside an arcade frame or in its own tab. The 3D world is the picture. The interface stays out of its way: a few solid dark plates with large white numbers, readable over snow, sunset and night, and one blue that always means "go here".

Principles that hold on every screen:

- The world is always visible and fills the window. Text never sits directly on it, only on a solid plate.
- One filled blue button per screen: Start driving, Resume, Drive again.
- During play only the facts needed for the next decision are shown: time, coins and deliveries, the current job, the map, speed and car condition.

All styles are in `src/style.css`. The markup is in `index.html`, and `src/main.ts` fills it.

## Colors

The colors are `oklch()` custom properties on `:root`. Primitives are named by hue. Components use only the role tokens.

| Role token | Primitive | Value | Use |
| --- | --- | --- | --- |
| `--surface` | `--ink-950` | `oklch(0.2 0.024 252)` | Panels, plates, touch controls, page background |
| `--surface-control` | `--ink-900` | `oklch(0.255 0.026 252)` | Secondary buttons, level rows |
| `--surface-control-hover`, `--track` | `--ink-800` | `oklch(0.325 0.028 252)` | Hover, selected level row, meter track |
| `--line` | `--ink-600` | `oklch(0.56 0.03 252)` | Ring of an unselected radio |
| `--text-quiet` | `--ink-300` | `oklch(0.82 0.018 252)` | Supporting text |
| `--text`, `--focus` | `--ink-50` | `oklch(0.975 0.004 252)` | Main text, icons, focus ring, meter value |
| `--action` | `--blue-600` | `oklch(0.54 0.17 256)` | The one primary button, gas pedal |
| `--action-hover` | `--blue-700` | `oklch(0.47 0.16 256)` | Its hover state |
| `--route` | `--blue-300` | `oklch(0.79 0.1 252)` | Name and distance of the next stop |
| `--coin` | `--gold-400` | `oklch(0.83 0.155 86)` | Coin icon |
| `--danger` | `--red-400` | `oklch(0.72 0.17 25)` | Last ten seconds, low car condition |

Blue means "go": the button, the route on the map (`#2f76d8` in `src/map.ts`), the arrows on the road, the ring and the pin in the world (`makeBay()` in `src/game.ts`). Gold means coin, on the plate, on the map and in the world. Red always comes with a second cue, a number or a shrinking bar.

The canvas pictures in `src/map.ts` and `src/textures.ts` use hex values, because they are paint and not interface tokens. The light of each level is in `LOOKS` in `src/sky.ts`, and the land colors are in `PALETTE` in `src/terrain.ts`. Measured contrast is in `VALIDATION.md`.

## Typography

One family: Barlow Semi Condensed, weights 500 and 700, latin subset, bundled from `@fontsource/barlow-semi-condensed`. Fallbacks are Arial Narrow and the system sans. Its road-sign shapes suit the subject and keep numbers narrow.

| Token | Size | Used for |
| --- | --- | --- |
| `--size-small` | 15 px | Hints, notes, key list, plate labels |
| `--size-body` | 17 px | Body text, level names, stop name |
| `--size-lead` | 20 px | Sentence under the title, buttons, coin and delivery counts, messages |
| `--size-title` | 28 px | Dialog titles, clock, speed |
| `--size-display` | 44 to 68 px, fluid | Game name, final score |

Body line height is 1.5, the lead 1.4, headings 1 to 1.1. The display size has -0.02em letter spacing and nothing else is tracked. Case is always sentence case. Numbers that change use `tabular-nums`. Titles and messages wrap balanced, longer sentences wrap `pretty`.

## Layout

- Spacing: `--gap-1` 8, `--gap-2` 12, `--gap-3` 16, `--gap-4` 24 px. Inside a group 8 to 12, between groups 24.
- `--edge`, `--top` and `--bottom` are at least 12 px and grow with the safe areas of the device. Everything in play lines up with them.
- Menu: a panel 27rem wide at the leading side, centered vertically. The camera shifts the car into the free part of the window (`frame()` in `src/game.ts`).
- Play: clock and counts at the top leading corner, the job below them, tools at the top trailing corner, map at the bottom leading corner, speed at the bottom trailing corner.
- The page never scrolls. A long level list scrolls inside its own box (`.rows`, 24rem at most), so the start button stays in view. A panel that is still taller than the window scrolls inside itself.

| Condition | Change |
| --- | --- |
| Up to 40rem wide | The menu becomes a sheet at the bottom, the car stays visible above it |
| Up to 23rem wide | Tighter plates, the clock icon is hidden |
| Up to 30rem high (phone on its side) | The menu has two columns, dialog buttons sit two in a row, messages move between counts and tools |
| `.on-touch` on `<html>` (coarse pointer or first touch) | Steering pad and pedals appear, the map moves to the top trailing corner, speed sits above the controls or between them |
| Window narrower than 0.8 of its height | The camera moves back and up and sees wider |

## Elevation & Depth

Two layers only: the world, and plates on it. Panels and the loading note carry `--lift`, a soft two-part shadow. Plates in play have no shadow. There are no borders, gradients or blur in the interface. The map has a solid rim 4 px wide.

## Shapes

`--round` (12 px) for buttons, rows, plates and icon buttons. `--round-outer` (24 px) for panels. Touch pedals 16 px. Round shapes are kept for things that turn: map, steering pad, radio.

Icons are inline SVG on a 20 unit grid, 2 px stroke, round caps, `currentColor`.

## Components

| Component | Classes | Notes |
| --- | --- | --- |
| Button | `.button`, primary `.button.go` | At least 48 px high, primary 56. Hover changes the fill, press scales to 0.96, disabled turns quiet. |
| Icon button | `.icon` | 44 by 44 px with an `aria-label`. The mute button uses `aria-pressed` and swaps its drawing. |
| Level list | `.levels`, `.rows` | A `radiogroup` with a visible title. The list scrolls, the title and the start button do not. The chosen row is scrolled into view. |
| Level row | `.level` in `#levels` | A label around a native radio, so arrow keys move the choice. Built in `list()` in `src/main.ts` from `levels/index.json`. |
| Panel | `.screen > .panel`, dialogs add `.dialog` | Dialogs focus their primary button and keep Tab inside. Paused play controls are `inert`. |
| Plate | `.chip` with `.clock`, `.tally`, `.job`, `.dash` | Solid plate for facts in play. |
| Message | `.toast` | One at a time, `role="status"`, fades in 160 ms. |
| Meter | `<meter id="health">` | Native element, turns red below 35. |
| Touch controls | `.pad`, `.pedal` | 52 to 112 px high. A pressed pedal inverts its colors. |

Every focusable control shows a white 3 px ring with a 3 px gap. On level rows the ring lies inside the row, so the scrolling box cannot cut it off. With reduced motion, messages only fade, the coin icon does not pop, the menu camera stands still and the play camera does not shake.

## Do's and Don'ts

- Put text on `--surface`, never on the 3D picture.
- Use blue only for the main action and the way to the next stop.
- Use one of the five sizes and the two weights.
- Do not add a second filled button to a screen.
- Keep new facts out of the play view unless the player acts on them.

To add a screen: copy the `#paused` section, give it an `h2`, one `.button.go` and plain `.button`s inside `.actions`, show it by removing `hidden`, move focus to the primary button, and add it to the Tab loop in `src/main.ts`.
