import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Mesher, clamp, lerp, smooth } from './util';

// Cars are lofted from a few numbers: a rounded lower body, a glass house on top, and fitted parts.
// Forward is +z, the origin is on the ground between the axles.

export interface Shape { L: number; W: number; hood: number; belt: number; tail: number; roof: number; clear: number; screen: [number, number]; rear: [number, number]; axles: [number, number]; R: number; van?: boolean; track: number }
export const SHAPES = {
  player: { L: 4.52, W: 1.9, hood: 0.8, belt: 0.93, tail: 0.98, roof: 1.33, clear: 0.2, screen: [1.02, 0.18], rear: [-1.86, -0.78], axles: [1.36, -1.32], R: 0.345, track: 0.8 },
  hatch: { L: 3.95, W: 1.76, hood: 0.9, belt: 0.96, tail: 1.0, roof: 1.5, clear: 0.22, screen: [1.05, 0.42], rear: [-1.84, -1.5], axles: [1.22, -1.22], R: 0.315, track: 0.74 },
  sedan: { L: 4.6, W: 1.82, hood: 0.88, belt: 0.95, tail: 1.02, roof: 1.45, clear: 0.21, screen: [0.98, 0.3], rear: [-1.55, -0.85], axles: [1.38, -1.36], R: 0.325, track: 0.77 },
  van: { L: 5.0, W: 1.98, hood: 1.12, belt: 1.2, tail: 1.24, roof: 2.2, clear: 0.24, screen: [1.95, 1.3], rear: [-2.4, -2.32], axles: [1.6, -1.5], R: 0.345, van: true, track: 0.82 },
} satisfies Record<string, Shape>;
export type Style = keyof typeof SHAPES;

const pw = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
const track = (z: number, pts: [number, number][]) => { if (z <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (z <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], smooth(pts[i - 1][0], pts[i][0], z)); return pts[pts.length - 1][1]; };

function grid(rows: THREE.Vector3[][], closed: boolean) {
  const pos: number[] = [], idx: number[] = [], n = rows[0].length;
  rows.forEach((r) => r.forEach((p) => pos.push(p.x, p.y, p.z)));
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < (closed ? n : n - 1); j++) { const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

function bodyShell(s: Shape, fine: number) {
  const h = s.L / 2, rows: THREE.Vector3[][] = [], ring = 26 * fine, steps = 34 * fine;
  const top: [number, number][] = [[-h, s.tail - 0.05], [-h + 0.35, s.tail], [s.rear[0] + 0.5, s.belt + 0.02], [s.screen[0] - 0.3, s.belt], [s.screen[0] + 0.35, lerp(s.hood, s.belt, 0.72)], [h - 0.35, s.hood - 0.03], [h, s.hood - 0.1]];
  for (let i = 0; i <= steps + 1; i++) {
    const last = i > steps, t = clamp(i / steps, 0, 1), z0 = -Math.cos(t * Math.PI) * 0.35 * h + (t * 2 - 1) * 0.65 * h, e = clamp((Math.abs(z0) - (h - 0.3)) / 0.3, 0, 1), f = (1 - e ** 2.4) ** (1 / 2.4);
    const yt = track(z0, top), yb = s.clear + 0.1 * smooth(h - 0.7, h, Math.abs(z0)), mid = (yt + yb) / 2 - 0.02, hh = ((yt - yb) / 2) * lerp(0.66, 1, f), hw = (s.W / 2) * (1 - 0.07 * (Math.abs(z0) / h) ** 5) * lerp(0.84, 1, f), row: THREE.Vector3[] = [];
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), y = mid + hh * pw(sn, 0.52), q = (y - yb) / (yt - yb);
      let w = hw * pw(c, 0.36) * (1 - 0.1 * smooth(0.6, 1, q) - 0.06 * smooth(0.32, 0, q));
      const side = Math.abs(pw(c, 0.36)); w += Math.sign(c) * side * (0.014 * Math.exp(-(((q - 0.7) / 0.07) ** 2)) + 0.035 * smooth(0.95, 0.3, q) * s.axles.reduce((m, zw) => m + Math.exp(-(((z0 - zw) / 0.42) ** 2)), 0));
      row.push(new THREE.Vector3(last ? 0 : w, last ? mid : y + (sn > 0 ? 0.03 * (1 - (w / hw) ** 2) * f : 0), last ? h + 0.005 : z0));
    }
    if (i === 0) rows.push(row.map(() => new THREE.Vector3(0, mid, -h - 0.005)));
    rows.push(row);
  }
  return grid(rows, true);
}

/** Glass house in three parts: glass, painted roof and pillars, dark middle pillars. */
function cabin(s: Shape, fine: number) {
  const n = 40 * fine, levels = [0, 0.15, 0.4, 0.65, 0.86, 0.93, 0.965, 0.985, 1], ring = (f: number, shrink: number) => {
    const y = lerp(s.belt - 0.05, s.roof, f < 0.93 ? f : 1 - (1 - f) ** 1.5 * 2.2), k = f ** 1.15, zf = lerp(s.screen[0], s.screen[1], k), zr = lerp(s.rear[0], s.rear[1], k), hw = lerp(s.W * 0.445, s.W * (s.van ? 0.4 : 0.335), f ** 1.4), row: THREE.Vector3[] = [], cz = (zf + zr) / 2, hz = (zf - zr) / 2;
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; row.push(new THREE.Vector3(pw(Math.cos(a), 0.34) * hw * shrink, y, cz + pw(Math.sin(a), 0.42) * hz * shrink)); }
    return row;
  };
  const rows = levels.map((f) => ring(f, f <= 0.93 ? 1 : f === 0.965 ? 0.975 : f === 0.985 ? 0.93 : 0.84)), cap = ring(1, 0.45).map((p) => p.setY(s.roof + 0.022)), dot = ring(1, 0.001).map((p) => p.setY(s.roof + 0.03));
  const all = grid([...rows, cap, dot], true), pos = all.attributes.position, nor = all.attributes.normal, parts = { glass: [] as number[], paint: [] as number[] }, ix = all.index!;
  for (let i = 0; i < ix.count; i += 6) {
    const lv = Math.floor(i / 6 / n), a = (((i / 6) % n) + 0.5) / n * Math.PI * 2, c = Math.abs(Math.cos(a)), v = ix.getX(i), z = pos.getZ(v), x = Math.abs(pos.getX(v));
    let part: keyof typeof parts = 'glass';
    const corner = z > (s.screen[1] + s.rear[1]) / 2 ? c > 0.52 && c < 0.7 : c > 0.44 && c < 0.76;
    if (lv >= 4 || corner) part = 'paint';
    else if (s.van && x > s.W * 0.28 && c > 0.7 && z < s.screen[1]) part = 'paint';
    for (let k = 0; k < 6; k++) parts[part].push(ix.getX(i + k));
  }
  const cut = (list: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setIndex(list); return g.toNonIndexed(); };
  const dark = new Mesher(), pillar = -0.28, at = (f: number, z: number, side: number): [number, number, number] => { // middle pillars, just outside the glass
    const y = lerp(s.belt - 0.05, s.roof, f), k = f ** 1.15, zf = lerp(s.screen[0], s.screen[1], k), zr = lerp(s.rear[0], s.rear[1], k), hw = lerp(s.W * 0.445, s.W * 0.335, f ** 1.4), q = clamp(Math.abs(z - (zf + zr) / 2) / ((zf - zr) / 2), 0, 1) ** (1 / 0.42);
    return [side * ((1 - q * q) ** 0.17 * hw + 0.007), y, z];
  };
  if (!s.van) for (const side of [-1, 1]) for (let i = 1; i < 6; i++) { const a = at(levels[i - 1], pillar - 0.05, side), b = at(levels[i - 1], pillar + 0.05, side), c = at(levels[i], pillar + 0.05, side), d = at(levels[i], pillar - 0.05, side); if (side > 0) dark.quad(b, a, d, c); else dark.quad(a, b, c, d); }
  return { glass: cut(parts.glass), paint: cut(parts.paint), dark: dark.build() };
}

export function wheelGeometry(R: number) {
  const W = 0.235, tyre = new Mesher(), rim = new Mesher(), turn = new THREE.Matrix4().makeRotationZ(-Math.PI / 2), v2 = (x: number, y: number) => new THREE.Vector2(x, y);
  const rr = R * 0.77;
  tyre.add(new THREE.LatheGeometry([v2(rr - 0.01, -W / 2 + 0.03), v2(rr + 0.015, -W / 2 + 0.005), v2(R - 0.04, -W / 2), v2(R - 0.012, -W / 2 + 0.018), v2(R, -W / 2 + 0.05), v2(R, W / 2 - 0.05), v2(R - 0.012, W / 2 - 0.018), v2(R - 0.04, W / 2), v2(rr + 0.015, W / 2 - 0.005), v2(rr - 0.01, W / 2 - 0.03)], 36), turn, 0x17181a);
  rim.add(new THREE.LatheGeometry([v2(rr - 0.03, -W / 2 + 0.02), v2(rr - 0.045, W / 2 - 0.05), v2(rr - 0.028, W / 2 - 0.008), v2(rr, W / 2 - 0.002), v2(rr + 0.004, W / 2 - 0.02)], 36), turn, 0xaeb3b8);
  rim.add(new THREE.CylinderGeometry(rr * 0.62, rr * 0.62, 0.025, 28), turn.clone().setPosition(0.0, 0, 0), 0x6c7074);
  rim.add(new THREE.CylinderGeometry(rr, rr, 0.01, 28), turn.clone().setPosition(-0.05, 0, 0), 0x0c0d0e);
  for (let i = 0; i < 5; i++) for (const o of [-0.13, 0.13]) { const g = new RoundedBoxGeometry(0.03, rr * 0.88, 0.05, 1, 0.01), a = (i / 5) * Math.PI * 2 + o; g.translate(0, rr * 0.52, 0); rim.add(g, new THREE.Matrix4().makeRotationX(a).setPosition(W / 2 - 0.035, 0, 0), 0xc6cbcf); }
  rim.add(new THREE.CylinderGeometry(0.055, 0.062, 0.05, 16), turn.clone().setPosition(W / 2 - 0.02, 0, 0), 0x3a3e42);
  return { tyre: tyre.build(), rim: rim.build() };
}

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
export const carMaterials = {
  glass: std({ color: 0x0a0f13, roughness: 0.04, metalness: 0.2, envMapIntensity: 1.6 }),
  trim: std({ color: 0xffffff, vertexColors: true, roughness: 0.55, metalness: 0.15 }),
  chrome: std({ color: 0xffffff, vertexColors: true, roughness: 0.18, metalness: 0.95 }),
  tyre: std({ color: 0xffffff, vertexColors: true, roughness: 0.88 }),
  well: std({ color: 0x060607, roughness: 1, side: THREE.DoubleSide }),
};
export interface Glow { value: number }
/** Brightness of every headlamp. Tail lamps have one value per car, so brake lights work. */
export const headGlow: Glow = { value: 0.5 };
function paintMaterial(color: THREE.ColorRepresentation, s: Shape, rich: boolean, tail: Glow) {
  const o = { color, metalness: rich ? 0.45 : 0.2, roughness: rich ? 0.34 : 0.4, envMapIntensity: 1, side: THREE.DoubleSide };
  const m = rich ? new THREE.MeshPhysicalMaterial({ ...o, clearcoat: 1, clearcoatRoughness: 0.03 }) : std(o), door = s.van ? [s.screen[1] + 0.35, s.screen[1] - 0.75, -1.1] : [s.screen[0] - 0.12, -0.28, s.axles[1] + 0.48];
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uHead: headGlow, uTail: tail });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position;');
    const f = (v: number) => v.toFixed(3);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; uniform float uHead, uTail; vec3 lampGlow = vec3(0.0); float slot(float d, float r){ return smoothstep(r + 0.003, r - 0.003, d); } float seam(float d){ return smoothstep(0.011, 0.004, abs(d)); }')
      .replace('#include <map_fragment>', `
        for (int i = 0; i < 2; i++) { float zc = i == 0 ? ${f(s.axles[0])} : ${f(s.axles[1])}; if (abs(vL.x) > 0.4 && distance(vL.yz, vec2(${f(s.R + 0.01)}, zc)) < ${f(s.R + 0.055)}) discard; }
        float ax = abs(vL.x), sd = step(${f(s.W * 0.36)}, ax) * smoothstep(${f(s.clear + 0.12)}, ${f(s.clear + 0.14)}, vL.y), ln = 0.0;
        ln = max(ln, sd * max(seam(vL.z - ${f(door[0])}), max(seam(vL.z - ${f(door[1])}), seam(vL.z - ${f(door[2])}))) * step(vL.y, ${f(s.belt)}));
        ln = max(ln, sd * seam(vL.y - ${f(s.clear + 0.14)}) * step(${f(door[2])}, vL.z) * step(vL.z, ${f(door[0])}));
        float up = step(${f(Math.min(s.hood, s.belt) - 0.16)}, vL.y);
        ln = max(ln, up * seam(ax - ${f(s.W * 0.385)}) * step(${f(s.screen[0] + 0.05)}, vL.z) * step(vL.z, ${f(s.L / 2 - 0.22)}));
        ln = max(ln, up * seam(vL.z - ${f(s.L / 2 - 0.22)}) * step(ax, ${f(s.W * 0.385)}));
        diffuseColor.rgb *= 1.0 - 0.88 * ln;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018), smoothstep(${f(s.clear + 0.1)}, ${f(s.clear + 0.07)}, vL.y));
        float hx = ax / ${f(s.W / 2)}, outer = smoothstep(0.36, 0.5, hx), y1 = abs(vL.y - ${f(s.hood - 0.2)} - (hx - 0.4) * 0.05), y2 = abs(vL.y - ${f(s.tail - 0.2)});
        float front = step(${f(s.L / 2 - 0.52)}, vL.z) * step(vL.z - ${f(s.L / 2 - 0.62)}, 1.0 + hx), rear = step(vL.z, ${f(-s.L / 2 + 0.36)});
        float r1 = mix(0.012, 0.046, outer), r2 = mix(0.014, 0.052, outer), led = 0.72 + 0.28 * step(0.45, fract(ax * 16.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), max(front * slot(y1, r1 + 0.02), rear * slot(y2, r2 + 0.02)));
        float a1 = front * slot(y1, r1) * step(0.4, hx), a2 = rear * slot(y2, r2);
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.62, 0.66, 0.7), a1), vec3(0.3, 0.01, 0.008), a2);
        lampGlow = a1 * uHead * vec3(1.0, 0.94, 0.82) * led + a2 * uTail * vec3(1.0, 0.045, 0.02) * mix(1.0, led, outer);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lampGlow;');
  };
  m.customProgramCacheKey = () => JSON.stringify([s, rich]);
  return m;
}

interface Parts { shell: THREE.BufferGeometry; glass: THREE.BufferGeometry; roof: THREE.BufferGeometry; trim: THREE.BufferGeometry; chrome: THREE.BufferGeometry; well: THREE.BufferGeometry; tyre: THREE.BufferGeometry; rim: THREE.BufferGeometry }
const made = new Map<string, Parts>();
function parts(style: Style): Parts {
  const old = made.get(style); if (old) return old;
  const s: Shape = SHAPES[style], fine = style === 'player' ? 2 : 1, h = s.L / 2, c = cabin(s, fine), trim = new Mesher(), chrome = new Mesher(), well = new Mesher(), hw = s.W / 2;
  const block = (m: Mesher, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0) => m.add(new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(sx, sy, sz) * 0.3), new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')).setPosition(x, y, z), color);
  trim.add(c.dark, new THREE.Matrix4(), 0x0b0c0d);
  const back = s.tail - 0.2;
  // The lamps are painted onto the shell by paintMaterial().
  for (const x of [-1, 1]) {
    block(trim, x * hw * 0.68, s.clear + 0.2, h - 0.125, 0.3, 0.15, 0.16, 0x0c0d0f, x * 0.4);
    block(chrome, x * hw * 0.55, s.clear + 0.1, -h + 0.02, 0.15, 0.075, 0.14, 0x9a9da0);
    // Mirrors, handles, sills.
    const mz = s.screen[0] - 0.42, mx = hw * 0.83; block(trim, x * (mx + 0.05), s.belt + 0.07, mz, 0.2, 0.05, 0.07, 0x0c0d0f); block(trim, x * (mx + 0.16), s.belt + 0.11, mz, 0.2, 0.13, 0.11, 0x121416); block(chrome, x * (mx + 0.16), s.belt + 0.11, mz - 0.055, 0.16, 0.1, 0.02, 0x8f989e);
    for (const z of s.van ? [s.screen[1] - 0.6] : [-0.14, s.axles[1] + 0.62]) block(chrome, x * (hw * 0.985), s.belt - 0.13, z, 0.03, 0.03, 0.17, 0x777b7e);
    block(trim, x * hw * 0.93, s.clear + 0.035, 0.02, 0.1, 0.09, s.axles[0] - s.axles[1] - 0.86, 0x0d0e10);
  }
  block(trim, 0, s.clear + 0.21, h - 0.04, hw * 0.98, 0.2, 0.12, 0x0a0b0c); for (let i = 0; i < 3; i++) block(chrome, 0, s.clear + 0.155 + i * 0.055, h + 0.018, hw * 0.88, 0.012, 0.02, 0x4b4f53);
  block(trim, 0, s.clear + 0.075, h - 0.17, s.W * 0.8, 0.05, 0.3, 0x0d0e10); block(chrome, 0, s.clear + 0.2, h + 0.03, 0.42, 0.1, 0.015, 0xd6d2bf);
  // Back: light bar, plate, diffuser.
  block(chrome, 0, back - 0.17, -h - 0.012, 0.46, 0.11, 0.015, 0xd9d4bd);
  block(trim, 0, s.clear + 0.1, -h + 0.05, s.W * 0.7, 0.2, 0.2, 0x0b0c0d); for (let i = -2; i <= 2; i++) block(trim, i * 0.2, s.clear + 0.05, -h + 0.04, 0.025, 0.14, 0.26, 0x050505);
  if (style === 'player') { block(trim, 0, s.tail + 0.005, -h + 0.26, s.W * 0.7, 0.028, 0.2, 0x0d0e10, 0, -0.2); for (const x of [-1, 1]) block(trim, x * 0.5, s.roof + 0.04, -0.3, 0.035, 0.035, 0.86, 0x0d0e10); for (const z of [0.0, -0.6]) block(trim, 0, s.roof + 0.065, z, 1.12, 0.028, 0.06, 0x15171a); }
  if (s.van) block(trim, 0, 1.6, -h + 0.02, 0.02, 1.2, 0.04, 0x0c0d0f);
  for (const zw of s.axles) for (const x of [-1, 1]) { const r = s.R + 0.06; well.add(new THREE.CylinderGeometry(r, r, 0.46, 24, 1, true, -0.15, Math.PI + 0.3), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(x * (hw - 0.27), s.R + 0.01, zw), 0); well.add(new THREE.CircleGeometry(r, 24, -0.15, Math.PI + 0.3), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x * (hw - 0.49), s.R + 0.01, zw), 0); }
  block(well, 0, s.clear + 0.06, 0, s.W * 0.72, 0.1, s.L * 0.86, 0);
  const p: Parts = { shell: bodyShell(s, fine), glass: c.glass, roof: c.paint, trim: trim.build(), chrome: chrome.build(), well: well.build(), ...wheelGeometry(s.R) };
  made.set(style, p); return p;
}

export interface CarModel { root: THREE.Group; body: THREE.Group; wheels: THREE.Group[]; paint: THREE.MeshStandardMaterial; tail: Glow; shape: Shape }
export function makeCar(style: Style, color: THREE.ColorRepresentation, rich = false): CarModel {
  const p = parts(style), s: Shape = SHAPES[style], root = new THREE.Group(), body = new THREE.Group(), tail: Glow = { value: 0.3 }, paint = paintMaterial(color, s, rich, tail), M = carMaterials;
  const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = false) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = rich; body.add(o); };
  add(p.shell, paint, true); add(p.roof, paint, true); add(p.glass, M.glass, true); add(p.trim, M.trim); add(p.chrome, M.chrome); add(p.well, M.well);
  const wheels = [[1, 0], [-1, 0], [1, 1], [-1, 1]].map(([side, axle]) => { const g = new THREE.Group(), spin = new THREE.Group(), a = new THREE.Mesh(p.tyre, M.tyre), b = new THREE.Mesh(p.rim, M.chrome); a.castShadow = true; spin.add(a, b); if (side < 0) spin.rotation.y = Math.PI; const roll = new THREE.Group(); roll.add(spin); g.add(roll); g.position.set(side * s.track, s.R, s.axles[axle]); root.add(g); return g; });
  root.add(body);
  return { root, body, wheels, paint, tail, shape: s };
}
