# Making a level

A level is one JSON file, `levels/<id>.json`. The game builds the whole world from it: land, sea, roads, towns, trees, traffic, deliveries and coins. No code changes are needed.

## Add a level

1. Write `levels/<id>.json`. The complete example at the end is a good start.
2. Check it: `node tools/validate-level.mjs levels/<id>.json`. It prints `ok` and exits with 0, or names every problem and exits with 1.
3. Add one entry to `levels/index.json`, in the place where it should appear in the menu:
   `{ "id": "my-level", "name": "My Level", "note": "One short sentence for the menu." }`
   Use the same `name` and `note` as in the level file. The first screen shows only what this list says.
4. Run `npm run build`, which checks all levels and copies them to `dist/levels/`. Copying the two changed files into `dist/levels/` by hand gives the same result.

The game runs the same checks as the tool (`tools/level-rules.mjs`). A level that is missing or breaks a rule is left out of the menu, and the others keep working.

## Coordinates

- The unit is the metre. `x` grows to the east and `z` grows to the south. `[0, 0]` is the middle of the map.
- All positions of roads, places, towns and coin rings must stay `size / 2 - 130` metres or less from the middle on both axes. For `size` 1600 that is -670 to 670. Beyond that line the land falls into the sea.
- You never give heights. The game shapes the hills and lays roads, towns and stops on a gentle surface, so everything near a road is dry and reachable.

## Fields

Every field is required. Unknown fields are an error.

| Field | Type and range | Meaning |
| --- | --- | --- |
| `format` | `1` | Version of this format. |
| `id` | 1 to 32 characters: `a-z`, `0-9`, single hyphens | Must equal the file name without `.json`. |
| `name` | text, 3 to 24 characters | Shown in the menu. |
| `note` | text, 10 to 60 characters | One short sentence about the level. |
| `seed` | whole number, 1 to 999999 | Shapes hills, bays, trees and houses. Another seed gives another land under the same roads. |
| `size` | number, 1200 to 2400 | Width and depth of the map in metres. |
| `sky` | `day`, `sunset`, `night`, `storm` | Light and weather. `storm` brings rain, or snowfall when `ground` is `snow`. |
| `ground` | `meadow`, `desert`, `snow` | Land colours, plants and dust. |
| `hills` | number, 0 to 90 | Height of the hills between the roads. High values also make the roads rise and fall more. |
| `trees` | number, 0 to 100 | How many trees, plants and rocks there are. |
| `paint` | colour, `#rrggbb` | Paint of the player's car. |
| `roads` | list, 1 to 12 entries | See Roads. |
| `towns` | list, 0 to 4 entries | See Towns. |
| `places` | list, 3 to 16 entries | See Places. |
| `start` | object | See Start. |
| `deliveries` | list, 4 to 10 entries | See Deliveries. |
| `pace` | object | See Difficulty. |
| `traffic` | object | See Difficulty. |
| `coins` | list, 6 to 24 entries | See Coins. |

### Roads

| Field | Type and range | Meaning |
| --- | --- | --- |
| `loop` | `true` or `false` | `true` joins the last point to the first. |
| `width` | number, 8 to 14 | Width of the asphalt in metres. |
| `points` | list of `[x, z]`, 2 to 40 points, at least 4 for a loop | A smooth curve is drawn through them. |

- Two neighbouring points must be at least 40 m apart. 100 to 350 m gives good bends.
- A road may not turn by more than 105 degrees at one point. Use more points for a tight bend.
- Roads join where they pass within 9 m of each other. All roads and towns must form one connected network. The simplest way is to end one road on a point of another road, or on a street corner of a town.

### Towns

A town is a grid of streets, 64 m from one street to the next. Houses, pavements, lamps and street trees are added by the game.

| Field | Type and range | Meaning |
| --- | --- | --- |
| `x`, `z` | number, the whole town inside the map limit | Middle of the town. |
| `blocks` | `[a, b]`, whole numbers 1 to 6 | Blocks from west to east and from north to south. |
| `floors` | whole number, 1 to 14 | Tallest buildings. 1 to 4 gives houses with gardens, 5 or more gives city blocks. |

Street corners lie at `x - 32 * a + 64 * i` and `z - 32 * b + 64 * k`, with `i` from 0 to `a` and `k` from 0 to `b`.

### Places

Places are the stops where parcels are loaded and handed over.

| Field | Type and range | Meaning |
| --- | --- | --- |
| `id` | 2 to 24 characters: `a-z`, `0-9`, hyphen, unique in the level | Used by `deliveries`. |
| `name` | text, 3 to 22 characters | Shown to the player. |
| `x`, `z` | number, 8 to 40 m from the edge of the nearest road or street | Middle of the stop, a ring 15 m wide. |
| `landmark` | `none`, `lighthouse`, `windmill`, `barn`, `mast`, `warehouse`, `shop` | Building next to the stop. Use `none` inside city blocks. It is left out when there is no free ground. |

### Start

| Field | Type and range | Meaning |
| --- | --- | --- |
| `road` | whole number, index in `roads`, from 0 | Road the car starts on. Town streets do not count. |
| `at` | number, 0 to 1 | Position along that road. The car faces the end of the road. |

### Deliveries

Deliveries are done in the given order. Each one is a task.

| Field | Type and range | Meaning |
| --- | --- | --- |
| `item` | text, 3 to 26 characters | What is in the parcel. |
| `from`, `to` | place ids | Where to load and where to hand over. They must be at least 150 m apart. |

The same pair in the same direction may not appear twice. When a delivery starts where the last one ended, the next parcel is loaded at once.

### Difficulty

| Field | Type and range | Meaning |
| --- | --- | --- |
| `pace.first`, `pace.last` | number, 25 to 90, `last` not below `first` | Average speed in km/h that the clock asks for on the first and the last delivery. |
| `traffic.first`, `traffic.last` | whole number, 0 to 24, `last` not below `first` | Cars near the player during the first and the last delivery. |

Both grow evenly from the first delivery to the last. For each leg the clock gets `road distance / pace + 6` seconds. At most 40 spare seconds carry over to the next delivery. The rest turns into points. A pace of 45 to 75 is relaxed and 55 to 90 is demanding.

### Coins

An entry is either a row on a road or a ring on open ground.

| Field | Type and range | Meaning |
| --- | --- | --- |
| `road` | whole number, index in `roads`, from 0 | Row: the road it lies on. |
| `at` | number, 0 to 1 | Row: position of the first coin along the road. |
| `lane` | `left`, `middle`, `right` | Row: seen from the start of the road to its end. Traffic keeps to the right. |
| `x`, `z` | number, at most 90 m from the edge of a road | Ring: its middle. |
| `radius` | number, 4 to 20 | Ring: its radius in metres. |
| `count` | whole number, 1 to 10 | Coins in the row (8 m apart) or ring. |

Coins never come back during a round.

### Value of a round

`coins x 10 + deliveries x 50` must be from 700 to 1000. The arcade pays at most 1000 for one round, so 60 to 70 coins with 6 to 8 deliveries fit well.

## Complete example

This file passes the check as `levels/quiet-island.json`.

```json
{
  "format": 1,
  "id": "quiet-island",
  "name": "Quiet Island",
  "note": "A small green island with one village.",
  "seed": 77,
  "size": 1200,
  "sky": "day",
  "ground": "meadow",
  "hills": 35,
  "trees": 50,
  "paint": "#2c6e63",
  "roads": [
    { "loop": true, "width": 10, "points": [[-380, -300], [0, -390], [360, -280], [420, 60], [250, 370], [-140, 400], [-420, 180]] },
    { "loop": false, "width": 9, "points": [[-64, -64], [-90, -220], [0, -390]] },
    { "loop": false, "width": 9, "points": [[64, 0], [220, -30], [420, 60]] }
  ],
  "towns": [{ "x": 0, "z": 0, "blocks": [2, 2], "floors": 2 }],
  "places": [
    { "id": "post", "name": "Post Office", "x": -16, "z": -48, "landmark": "none" },
    { "id": "farm", "name": "Hill Farm", "x": -445, "z": 160, "landmark": "barn" },
    { "id": "light", "name": "East Light", "x": 445, "z": 70, "landmark": "lighthouse" },
    { "id": "mill", "name": "South Mill", "x": -130, "z": 425, "landmark": "windmill" }
  ],
  "start": { "road": 1, "at": 0.4 },
  "deliveries": [
    { "item": "Morning mail", "from": "post", "to": "farm" },
    { "item": "Fresh eggs", "from": "farm", "to": "light" },
    { "item": "Ship letters", "from": "light", "to": "mill" },
    { "item": "Bags of flour", "from": "mill", "to": "post" }
  ],
  "pace": { "first": 40, "last": 60 },
  "traffic": { "first": 4, "last": 10 },
  "coins": [
    { "road": 0, "at": 0.05, "lane": "right", "count": 9 },
    { "road": 0, "at": 0.3, "lane": "left", "count": 9 },
    { "road": 0, "at": 0.55, "lane": "middle", "count": 9 },
    { "road": 1, "at": 0.4, "lane": "right", "count": 8 },
    { "road": 2, "at": 0.3, "lane": "right", "count": 8 },
    { "x": 300, "z": 60, "radius": 9, "count": 7 }
  ]
}
```
