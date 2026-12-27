// The one set of level rules. The game and tools/validate-level.mjs both import this file,
// so a level that passes the tool is a level the game will load. Plain JavaScript, no dependencies.

export const FORMAT = 1;
export const SKIES = ['day', 'sunset', 'night', 'storm'];
export const GROUNDS = ['meadow', 'desert', 'snow'];
export const LANDMARKS = ['none', 'lighthouse', 'windmill', 'barn', 'mast', 'warehouse', 'shop'];
export const LANES = ['left', 'middle', 'right'];
export const BLOCK = 64; // metres between two streets of a town
export const STREET_WIDTH = 11;
export const JOIN = 9; // two roads this close at any point count as joined

export const LIMITS = {
  name: [3, 24], note: [10, 60], seed: [1, 999999], size: [1200, 2400], hills: [0, 90], trees: [0, 100],
  roads: [1, 12], roadPoints: [2, 40], width: [8, 14], pointGap: 40, edge: 130,
  towns: [0, 4], blocks: [1, 6], floors: [1, 14],
  places: [3, 16], placeName: [3, 22], placeToRoad: [8, 40],
  deliveries: [4, 10], item: [3, 26], legMin: 150,
  pace: [25, 90], traffic: [0, 24],
  coinGroups: [6, 24], coinCount: [1, 10], ringRadius: [4, 20], ringToRoad: 90,
  roundValue: [700, 1000],
};

/** Smooth curve through the control points, resampled about every 4 m. Returns [x, z] pairs. */
export function sampleRoad(points, loop, step = 4) {
  const n = points.length, raw = [];
  const at = (i) => (loop ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const spans = loop ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    const m = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 3));
    for (let k = 0; k < m; k++) {
      const t = k / m, t2 = t * t, t3 = t2 * t;
      raw.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3)));
    }
  }
  raw.push(loop ? raw[0] : points[n - 1]);
  let length = 0;
  for (let i = 1; i < raw.length; i++) length += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
  const count = Math.max(2, Math.round(length / step)), gap = length / count, out = [raw[0]];
  let walked = 0, next = gap;
  for (let i = 1; i < raw.length && out.length < count; i++) {
    const [ax, az] = raw[i - 1], [bx, bz] = raw[i], seg = Math.hypot(bx - ax, bz - az);
    while (walked + seg >= next && out.length < count) {
      const t = seg ? (next - walked) / seg : 0;
      out.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      next += gap;
    }
    walked += seg;
  }
  if (!loop) out.push(points[n - 1]);
  return out;
}

/** Every drivable line of a level: its own roads first (same order), then the streets of its towns. */
export function roadNetwork(level) {
  const roads = level.roads.map((r) => ({ width: r.width, loop: !!r.loop, street: false, points: sampleRoad(r.points, !!r.loop) }));
  for (const t of level.towns) {
    const [nx, nz] = t.blocks, w = (nx * BLOCK) / 2, d = (nz * BLOCK) / 2;
    const add = (a, b) => roads.push({ width: STREET_WIDTH, loop: false, street: true, points: sampleRoad([a, b], false) });
    for (let i = 0; i <= nx; i++) add([t.x - w + i * BLOCK, t.z - d], [t.x - w + i * BLOCK, t.z + d]);
    for (let i = 0; i <= nz; i++) add([t.x - w, t.z - d + i * BLOCK], [t.x + w, t.z - d + i * BLOCK]);
  }
  return roads;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nearest = (roads, x, z) => {
  let best = Infinity;
  for (const r of roads) for (const p of r.points) best = Math.min(best, Math.hypot(p[0] - x, p[1] - z) - r.width / 2);
  return best;
};

/** Returns a list of problems. An empty list means the level is good. */
export function checkLevel(level, fileId) {
  const bad = [];
  const say = (where, what) => bad.push(`${where}: ${what}`);
  const known = (o, where, keys) => { for (const k of Object.keys(o)) if (!keys.includes(k)) say(where, `unknown field "${k}"`); };
  const num = (v, where, [lo, hi], whole = false) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return say(where, 'must be a number'), false;
    if (whole && !Number.isInteger(v)) return say(where, 'must be a whole number'), false;
    if (v < lo || v > hi) return say(where, `must be from ${lo} to ${hi}, got ${v}`), false;
    return true;
  };
  const text = (v, where, [lo, hi]) => {
    if (typeof v !== 'string' || v.trim() !== v) return say(where, 'must be text without spaces at the ends'), false;
    if (v.length < lo || v.length > hi) return say(where, `must have ${lo} to ${hi} characters, got ${v.length}`), false;
    if (/[<>\u0000-\u001f]/.test(v)) return say(where, 'must be plain text'), false;
    return true;
  };
  const list = (v, where, [lo, hi]) => {
    if (!Array.isArray(v)) return say(where, 'must be a list'), false;
    if (v.length < lo || v.length > hi) return say(where, `must have ${lo} to ${hi} entries, got ${v.length}`), false;
    return true;
  };
  const oneOf = (v, where, options) => options.includes(v) || (say(where, `must be one of ${options.join(', ')}`), false);

  if (!isObject(level)) return ['level: must be a JSON object'];
  known(level, 'level', ['format', 'id', 'name', 'note', 'seed', 'size', 'sky', 'ground', 'hills', 'trees', 'paint', 'roads', 'towns', 'places', 'start', 'deliveries', 'pace', 'traffic', 'coins']);
  if (level.format !== FORMAT) say('format', `must be ${FORMAT}`);
  if (typeof level.id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(level.id) || level.id.length > 32) say('id', 'must be 1 to 32 lowercase letters, digits and single hyphens');
  else if (fileId !== undefined && level.id !== fileId) say('id', `must match the file name "${fileId}"`);
  text(level.name, 'name', LIMITS.name);
  text(level.note, 'note', LIMITS.note);
  num(level.seed, 'seed', LIMITS.seed, true);
  const sized = num(level.size, 'size', LIMITS.size);
  oneOf(level.sky, 'sky', SKIES);
  oneOf(level.ground, 'ground', GROUNDS);
  num(level.hills, 'hills', LIMITS.hills);
  num(level.trees, 'trees', LIMITS.trees);
  if (typeof level.paint !== 'string' || !/^#[0-9a-f]{6}$/i.test(level.paint)) say('paint', 'must be a colour such as "#b3261e"');

  const reach = (sized ? level.size : LIMITS.size[0]) / 2 - LIMITS.edge;
  const span = [-reach, reach];
  let shapes = sized;

  if (list(level.roads, 'roads', LIMITS.roads)) level.roads.forEach((r, i) => {
    const w = `roads[${i}]`;
    if (!isObject(r)) return void ((shapes = false), say(w, 'must be an object'));
    known(r, w, ['loop', 'width', 'points']);
    if (typeof r.loop !== 'boolean') { shapes = false; say(`${w}.loop`, 'must be true or false'); }
    if (!num(r.width, `${w}.width`, LIMITS.width)) shapes = false;
    if (!list(r.points, `${w}.points`, [r.loop ? 4 : LIMITS.roadPoints[0], LIMITS.roadPoints[1]])) return void (shapes = false);
    let good = true;
    r.points.forEach((p, k) => {
      if (!Array.isArray(p) || p.length !== 2) return void ((good = false), say(`${w}.points[${k}]`, 'must be [x, z]'));
      if (!num(p[0], `${w}.points[${k}][0]`, span) || !num(p[1], `${w}.points[${k}][1]`, span)) good = false;
    });
    if (!good) return void (shapes = false);
    const m = r.points.length;
    for (let k = r.loop ? 0 : 1; k < m; k++) {
      const a = r.points[(k + m - 1) % m], b = r.points[k], gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (gap < LIMITS.pointGap) { shapes = false; say(`${w}.points[${k}]`, `must be at least ${LIMITS.pointGap} m from the point before it, got ${Math.round(gap)}`); }
      if (!r.loop && k === m - 1) continue;
      const c = r.points[(k + 1) % m], gap2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const dot = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (gap * gap2 || 1);
      if (dot < -0.26) say(`${w}.points[${k}]`, 'turns by more than 105 degrees, add points to make the bend wider');
    }
  }); else shapes = false;

  if (list(level.towns, 'towns', LIMITS.towns)) level.towns.forEach((t, i) => {
    const w = `towns[${i}]`;
    if (!isObject(t)) return void ((shapes = false), say(w, 'must be an object'));
    known(t, w, ['x', 'z', 'blocks', 'floors']);
    num(t.floors, `${w}.floors`, LIMITS.floors, true);
    if (!list(t.blocks, `${w}.blocks`, [2, 2]) || !num(t.blocks[0], `${w}.blocks[0]`, LIMITS.blocks, true) || !num(t.blocks[1], `${w}.blocks[1]`, LIMITS.blocks, true)) return void (shapes = false);
    const hx = reach - (t.blocks[0] * BLOCK) / 2, hz = reach - (t.blocks[1] * BLOCK) / 2;
    if (!num(t.x, `${w}.x`, [-hx, hx]) || !num(t.z, `${w}.z`, [-hz, hz])) shapes = false;
  }); else shapes = false;

  const roads = shapes ? roadNetwork(level) : null;
  if (roads) {
    const seen = new Set([0]), queue = [0];
    while (queue.length) {
      const a = roads[queue.pop()];
      roads.forEach((b, j) => {
        if (!seen.has(j) && a.points.some((p) => b.points.some((q) => Math.abs(p[0] - q[0]) < JOIN && Math.abs(p[1] - q[1]) < JOIN && Math.hypot(p[0] - q[0], p[1] - q[1]) < JOIN))) { seen.add(j); queue.push(j); }
      });
    }
    roads.forEach((r, i) => {
      if (seen.has(i)) return;
      say(r.street ? 'towns' : `roads[${i}]`, `is not joined to roads[0] (roads join where they pass within ${JOIN} m of each other)`);
    });
  }

  const places = new Map();
  if (list(level.places, 'places', LIMITS.places)) level.places.forEach((p, i) => {
    const w = `places[${i}]`;
    if (!isObject(p)) return say(w, 'must be an object');
    known(p, w, ['id', 'name', 'x', 'z', 'landmark']);
    if (typeof p.id !== 'string' || !/^[a-z0-9-]{2,24}$/.test(p.id)) return say(`${w}.id`, 'must be 2 to 24 lowercase letters, digits and hyphens');
    if (places.has(p.id)) say(`${w}.id`, `"${p.id}" is used twice`);
    places.set(p.id, p);
    text(p.name, `${w}.name`, LIMITS.placeName);
    oneOf(p.landmark, `${w}.landmark`, LANDMARKS);
    if (!num(p.x, `${w}.x`, span) || !num(p.z, `${w}.z`, span) || !roads) return;
    const d = nearest(roads, p.x, p.z), [lo, hi] = LIMITS.placeToRoad;
    if (d < lo || d > hi) say(w, `"${p.id}" must be ${lo} to ${hi} m from the edge of a road, got ${Math.round(d)}`);
  });

  if (!isObject(level.start)) say('start', 'must be an object');
  else {
    known(level.start, 'start', ['road', 'at']);
    num(level.start.road, 'start.road', [0, Math.max(0, (level.roads?.length ?? 1) - 1)], true);
    num(level.start.at, 'start.at', [0, 1]);
  }

  let jobs = 0;
  if (list(level.deliveries, 'deliveries', LIMITS.deliveries)) level.deliveries.forEach((d, i) => {
    const w = `deliveries[${i}]`;
    jobs++;
    if (!isObject(d)) return say(w, 'must be an object');
    known(d, w, ['item', 'from', 'to']);
    text(d.item, `${w}.item`, LIMITS.item);
    const a = places.get(d.from), b = places.get(d.to);
    if (!a) say(`${w}.from`, `no place has the id "${d.from}"`);
    if (!b) say(`${w}.to`, `no place has the id "${d.to}"`);
    if (a && b && Math.hypot(a.x - b.x, a.z - b.z) < LIMITS.legMin) say(w, `"${d.from}" and "${d.to}" must be at least ${LIMITS.legMin} m apart`);
    if (level.deliveries.slice(0, i).some((e) => e?.from === d.from && e?.to === d.to)) say(w, 'repeats an earlier delivery');
  });

  for (const [key, whole] of [['pace', false], ['traffic', true]]) {
    const v = level[key];
    if (!isObject(v)) { say(key, 'must be an object'); continue; }
    known(v, key, ['first', 'last']);
    if (num(v.first, `${key}.first`, LIMITS[key], whole) && num(v.last, `${key}.last`, LIMITS[key], whole) && v.last < v.first) say(key, 'last must not be lower than first');
  }

  let coins = 0;
  if (list(level.coins, 'coins', LIMITS.coinGroups)) level.coins.forEach((c, i) => {
    const w = `coins[${i}]`;
    if (!isObject(c)) return say(w, 'must be an object');
    if (num(c.count, `${w}.count`, LIMITS.coinCount, true)) coins += c.count;
    if ('road' in c) {
      known(c, w, ['road', 'at', 'lane', 'count']);
      num(c.road, `${w}.road`, [0, Math.max(0, (level.roads?.length ?? 1) - 1)], true);
      num(c.at, `${w}.at`, [0, 1]);
      oneOf(c.lane, `${w}.lane`, LANES);
    } else {
      known(c, w, ['x', 'z', 'radius', 'count']);
      num(c.radius, `${w}.radius`, LIMITS.ringRadius);
      if (num(c.x, `${w}.x`, span) && num(c.z, `${w}.z`, span) && roads) {
        const d = nearest(roads, c.x, c.z);
        if (d > LIMITS.ringToRoad) say(w, `must be at most ${LIMITS.ringToRoad} m from a road, got ${Math.round(d)}`);
      }
    }
  });
  const value = coins * 10 + jobs * 50, [lo, hi] = LIMITS.roundValue;
  if (value < lo || value > hi) say('level', `coins x 10 + deliveries x 50 must be from ${lo} to ${hi}, got ${value} (${coins} coins, ${jobs} deliveries)`);
  return bad;
}
