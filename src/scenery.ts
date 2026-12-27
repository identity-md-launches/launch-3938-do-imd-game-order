import * as THREE from 'three';
import { BLOCK, STREET_WIDTH } from '../tools/level-rules.mjs';
import { KERB, WATER_Y, type Terrain } from './terrain';
import { facade, grassTuft, paving, plainAsphalt, roadMap, roofTiles, softDot, streetMap, treeAtlas, type FacadeKind } from './textures';
import { Mesher, clamp, fbm, lerp, makeRng, noise2, type Rng } from './util';

export interface Solid { x: number; z: number; r: number; hx: number; hz: number }
/** Round and square obstacles in a coarse grid. */
export class Solids {
  private cells = new Map<number, Solid[]>();
  private key(x: number, z: number) { return Math.floor((x + 4000) / 24) * 4096 + Math.floor((z + 4000) / 24); }
  private put(s: Solid) {
    const ex = s.r || s.hx, ez = s.r || s.hz;
    for (let x = Math.floor((s.x - ex) / 24); x <= Math.floor((s.x + ex) / 24); x++) for (let z = Math.floor((s.z - ez) / 24); z <= Math.floor((s.z + ez) / 24); z++) { const k = this.key(x * 24 + 1, z * 24 + 1), a = this.cells.get(k); if (a) a.push(s); else this.cells.set(k, [s]); }
  }
  round(x: number, z: number, r: number) { this.put({ x, z, r, hx: 0, hz: 0 }); }
  box(x: number, z: number, hx: number, hz: number) { this.put({ x, z, r: 0, hx, hz }); }
  near(x: number, z: number) {
    const out = new Set<Solid>();
    for (const dx of [-4, 4]) for (const dz of [-4, 4]) for (const s of this.cells.get(this.key(x + dx, z + dz)) ?? []) out.add(s);
    return out;
  }
  free(x: number, z: number, r: number) {
    for (const s of this.near(x, z)) if (s.r ? Math.hypot(s.x - x, s.z - z) < s.r + r : Math.abs(s.x - x) < s.hx + r && Math.abs(s.z - z) < s.hz + r) return false;
    return true;
  }
}

export type PropKind = 'lamp' | 'post' | 'cone' | 'bin' | 'crate' | 'bale' | 'bench' | 'fence' | 'arrow';
const PROP: Record<PropKind, { r: number; mass: number }> = { lamp: { r: 0.3, mass: 0.35 }, post: { r: 0.2, mass: 0.03 }, cone: { r: 0.3, mass: 0.03 }, bin: { r: 0.4, mass: 0.12 }, crate: { r: 0.6, mass: 0.16 }, bale: { r: 0.85, mass: 0.3 }, bench: { r: 0.8, mass: 0.2 }, fence: { r: 1.1, mass: 0.12 }, arrow: { r: 0.7, mass: 0.12 } };
function propShape(kind: PropKind) {
  const m = new Mesher();
  switch (kind) {
    case 'lamp': m.cyl(0, 0, 0, 0.14, 0.12, 0.7, 0x3a4044); m.cyl(0, 0.7, 0, 0.08, 0.055, 6.1, 0x4a5156); m.box(0, 6.72, 0.9, 0.07, 0.07, 1.9, 0x4a5156); m.box(0, 6.62, 1.75, 0.28, 0.12, 0.72, 0x343a3e); break;
    case 'post': m.box(0, 0, 0, 0.12, 0.95, 0.09, 0xe9e7e0); m.box(0, 0.68, 0, 0.125, 0.16, 0.095, 0xb63a2a); break;
    case 'cone': m.box(0, 0, 0, 0.42, 0.05, 0.42, 0x2b2b2d); m.cyl(0, 0.05, 0, 0.17, 0.1, 0.32, 0xd9581f, 12); m.cyl(0, 0.37, 0, 0.1, 0.085, 0.1, 0xf1eee6, 12); m.cyl(0, 0.47, 0, 0.085, 0.03, 0.26, 0xd9581f, 12); break;
    case 'bin': m.cyl(0, 0, 0, 0.27, 0.31, 0.92, 0x37554a, 12); m.cyl(0, 0.92, 0, 0.33, 0.24, 0.12, 0x26332f, 12); break;
    case 'crate': m.box(0, 0, 0, 1, 1, 1, 0xa27a4b, { ao: 0.6 }); for (const s of [-1, 1]) { m.box(0, 0.42, s * 0.51, 1.02, 0.14, 0.03, 0x7e5c36); m.box(s * 0.51, 0.42, 0, 0.03, 0.14, 1.02, 0x7e5c36); m.box(s * 0.44, 0, 0.51, 0.13, 1, 0.03, 0x8b683f); m.box(s * 0.44, 0, -0.51, 0.13, 1, 0.03, 0x8b683f); } break;
    case 'bale': { const g = new THREE.CylinderGeometry(0.75, 0.75, 1.3, 20), mt = new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, 0.75, 0); m.add(g, mt, 0xc6a55c); m.add(new THREE.CylinderGeometry(0.76, 0.76, 0.1, 20), mt, 0xa48445); break; }
    case 'bench': m.box(0, 0.42, 0, 1.7, 0.07, 0.45, 0x8a5f38); m.box(0, 0.55, -0.22, 1.7, 0.4, 0.06, 0x8a5f38); for (const s of [-0.65, 0.65]) m.box(s, 0, 0, 0.08, 0.45, 0.4, 0x2f3437); break;
    case 'fence': for (const s of [-1.45, 0]) m.box(s, 0, 0, 0.13, 1.15, 0.13, 0x7b6248); for (const y of [0.4, 0.82]) m.box(0, y, 0.06, 3, 0.13, 0.05, 0x957a5b); break;
    case 'arrow': for (const s of [-0.5, 0.5]) m.box(s, 0, 0, 0.07, 1.5, 0.07, 0x7b8287); m.box(0, 0.75, 0.05, 1.5, 0.75, 0.04, 0x22262a); for (const s of [-0.4, 0.05]) { m.quad([s, 0.82, 0.095], [s + 0.17, 0.82, 0.095], [s + 0.4, 1.125, 0.095], [s + 0.23, 1.125, 0.095], 0xf3efe3); m.quad([s + 0.23, 1.125, 0.095], [s + 0.4, 1.125, 0.095], [s + 0.17, 1.43, 0.095], [s, 1.43, 0.095], 0xf3efe3); } break;
  }
  return m.build();
}
interface Prop { kind: PropKind; i: number; x: number; y: number; z: number; yaw: number; live: Fly | null; down: boolean }
interface Fly { v: THREE.Vector3; q: THREE.Quaternion; axis: THREE.Vector3; spin: number; p: THREE.Vector3; t: number }
/** Street furniture that gives way when a car hits it. */
export class Props {
  private lists = new Map<PropKind, Prop[]>(); private meshes = new Map<PropKind, THREE.InstancedMesh>(); private cells = new Map<number, Prop[]>(); private moving = new Set<Prop>();
  private key(x: number, z: number) { return Math.floor((x + 4000) / 12) * 4096 + Math.floor((z + 4000) / 12); }
  add(kind: PropKind, x: number, y: number, z: number, yaw: number) {
    const l = this.lists.get(kind) ?? []; this.lists.set(kind, l);
    const p: Prop = { kind, i: l.length, x, y, z, yaw, live: null, down: false }; l.push(p);
    const k = this.key(x, z), c = this.cells.get(k); if (c) c.push(p); else this.cells.set(k, [p]);
  }
  build(parent: THREE.Group, night: boolean) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
    for (const [kind, list] of this.lists) {
      const m = new THREE.InstancedMesh(propShape(kind), mat, list.length); m.castShadow = true; m.receiveShadow = true; this.meshes.set(kind, m); parent.add(m);
    }
    this.reset();
    const lamps = this.lists.get('lamp') ?? [];
    if (night && lamps.length) { // pools of light and glowing heads
      const pool = new THREE.PlaneGeometry(19, 19); pool.rotateX(-Math.PI / 2);
      const mk = (g: THREE.BufferGeometry, color: number, opacity: number) => new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map: softDot(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, side: THREE.DoubleSide }), lamps.length);
      const a = mk(pool, 0xffc27a, 0.55), glowG = new THREE.PlaneGeometry(1.7, 1.7), b = mk(glowG, 0xffd9a0, 0.9), c = mk(glowG, 0xffd9a0, 0.9), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), U = new THREE.Vector3(0, 1, 0);
      lamps.forEach((l, i) => { const x = l.x + Math.sin(l.yaw) * 1.8, z = l.z + Math.cos(l.yaw) * 1.8; a.setMatrixAt(i, M.makeTranslation(x, l.y + 0.12, z)); b.setMatrixAt(i, M.compose(new THREE.Vector3(x, l.y + 6.6, z), Q.setFromAxisAngle(U, 0), S)); c.setMatrixAt(i, M.compose(new THREE.Vector3(x, l.y + 6.6, z), Q.setFromAxisAngle(U, Math.PI / 2), S)); });
      parent.add(a, b, c);
    }
  }
  reset() {
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
    this.moving.clear();
    for (const [kind, list] of this.lists) { const m = this.meshes.get(kind)!; for (const p of list) { p.live = null; p.down = false; m.setMatrixAt(p.i, M.compose(P.set(p.x, p.y, p.z), Q.setFromAxisAngle(U, p.yaw), S)); } m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }
  }
  /** Knocks over everything inside the circle. Returns the mass hit, 0 when nothing was. */
  hit(x: number, z: number, r: number, vx: number, vz: number): { mass: number; kind: PropKind | null } {
    let mass = 0, kind: PropKind | null = null;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of this.cells.get(this.key(x + i * 12, z + j * 12)) ?? []) {
      if (p.down || Math.hypot(p.x - x, p.z - z) > r + PROP[p.kind].r) continue;
      p.down = true; mass += PROP[p.kind].mass; kind = p.kind;
      const s = Math.hypot(vx, vz), k = p.kind === 'lamp' ? 0.35 : 0.9;
      p.live = { v: new THREE.Vector3(vx * k, 1.5 + s * (p.kind === 'lamp' ? 0.05 : 0.17), vz * k), q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw), axis: new THREE.Vector3(vz, (Math.random() - 0.5) * s, -vx).normalize(), spin: Math.min(9, 1 + s * (p.kind === 'lamp' ? 0.07 : 0.4)), p: new THREE.Vector3(p.x, p.y, p.z), t: 0 };
      this.moving.add(p);
    }
    return { mass, kind };
  }
  update(dt: number, ground: (x: number, z: number) => number) {
    const M = new THREE.Matrix4(), S = new THREE.Vector3(1, 1, 1), dq = new THREE.Quaternion(), touched = new Set<PropKind>();
    for (const p of this.moving) {
      const f = p.live!; f.t += dt; f.v.y -= 15 * dt; f.p.addScaledVector(f.v, dt); f.q.premultiply(dq.setFromAxisAngle(f.axis, f.spin * dt));
      const g = ground(f.p.x, f.p.z) + 0.1;
      if (f.p.y < g) { f.p.y = g; f.v.y = Math.abs(f.v.y) * 0.3; const k = Math.exp(-6 * dt); f.v.x *= k; f.v.z *= k; f.spin *= Math.exp(-7 * dt); }
      this.meshes.get(p.kind)!.setMatrixAt(p.i, M.compose(f.p, f.q, S)); touched.add(p.kind);
      if (f.t > 3.5) this.moving.delete(p);
    }
    for (const k of touched) this.meshes.get(k)!.instanceMatrix.needsUpdate = true;
  }
}

export interface Quality { trees: number; grass: number; shadow: number; pixels: number; traffic: number }

export class Scenery {
  readonly group = new THREE.Group(); readonly solids = new Solids(); readonly props = new Props(); readonly houses: { x: number; z: number; w: number; d: number }[] = [];
  private rng: Rng; private wind = { value: 0 }; private spinners: THREE.Object3D[] = []; private night: boolean; private wet: boolean;
  private walls = new Map<string, Mesher>(); private plain = new Mesher(); private grass?: THREE.InstancedMesh; private grassAt = [1e9, 1e9]; private lampGlow: THREE.Mesh[] = [];

  constructor(private t: Terrain, private q: Quality) {
    this.rng = makeRng(t.level.seed * 31 + 7); this.night = t.level.sky === 'night'; this.wet = t.level.sky === 'storm';
    this.roads(); this.towns(); this.places(); this.roadside(); this.trees(); this.buildWalls(); this.props.build(this.group, this.night); this.buildGrass();
  }
  private y(x: number, z: number) { return this.t.ground(x, z).y; }

  private roads() {
    const { roads } = this.t, mats = [roadMap(), streetMap(), plainAsphalt()].map((map, i) => new THREE.MeshStandardMaterial({ map, roughness: this.wet ? 0.28 : 0.86, metalness: 0, color: this.wet ? 0x8f9296 : 0xffffff, envMapIntensity: this.wet ? 1.1 : 0.7, bumpMap: map, bumpScale: this.wet ? 0.3 : 0.8, polygonOffset: true, polygonOffsetFactor: i === 2 ? -4 : -2, polygonOffsetUnits: i === 2 ? -4 : -2 }));
    roads.forEach((r, ri) => {
      const n = r.points.length, last = r.loop ? n : n - 1, w = r.width / 2, lift = 0.02 + (ri % 7) * 0.004;
      for (let s = 0; s < last; s += 50) {
        const pos: number[] = [], uv: number[] = [], idx: number[] = [], e = Math.min(last, s + 50);
        for (let i = s; i <= e; i++) {
          const p = r.points[i % n], a = r.points[r.loop ? (i - 1 + n) % n : Math.max(0, i - 1)], b = r.points[r.loop ? (i + 1) % n : Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, sx = -(b[1] - a[1]) / l, sz = (b[0] - a[0]) / l;
          const out = r.street ? 0.6 : 1.3, across: [number, number, number][] = [[-(w + out + 1.4), -0.7, 0], [-(w + out), -0.06, 0.012], [-w * 0.5, 0.03, 0.27], [0, 0.05, 0.5], [w * 0.5, 0.03, 0.73], [w + out, -0.06, 0.988], [w + out + 1.4, -0.7, 1]];
          for (const [o, dy, u] of across) { const x = p[0] + sx * o, z = p[1] + sz * o; pos.push(x, this.t.low(x, z) + lift + dy * (r.street && Math.abs(dy) < 0.5 ? 0.3 : 1), z); uv.push(u, (i * 4) / 12); }
        }
        const k = 7;
        for (let i = 0; i < e - s; i++) for (let a = 0; a < k - 1; a++) { const q = i * k + a; idx.push(q, q + 1, q + k, q + 1, q + k + 1, q + k); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
        const m = new THREE.Mesh(g, mats[r.street ? 1 : 0]); m.receiveShadow = true; this.group.add(m);
      }
    });
    // Plain asphalt where roads meet, with crossings on the streets of a town.
    const patch = (cx: number, cz: number, hx: number, hz: number, round: boolean) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [], N = 8;
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { let u = (i / N) * 2 - 1, v = (j / N) * 2 - 1; if (round) { const a = u * Math.sqrt(1 - (v * v) / 2); v *= Math.sqrt(1 - (u * u) / 2); u = a; } const x = cx + u * hx, z = cz + v * hz; pos.push(x, this.t.low(x, z) + 0.085, z); uv.push(x / 9, z / 9); if (i < N && j < N) { const q = j * (N + 1) + i; idx.push(q, q + N + 1, q + 1, q + 1, q + N + 1, q + N + 2); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); const m = new THREE.Mesh(g, mats[2]); m.receiveShadow = true; this.group.add(m);
    };
    const zebra = new Mesher();
    for (const t of this.t.level.towns) for (let i = 0; i <= t.blocks[0]; i++) for (let j = 0; j <= t.blocks[1]; j++) {
      const x = t.x + (i - t.blocks[0] / 2) * BLOCK, z = t.z + (j - t.blocks[1] / 2) * BLOCK, y = this.t.low(x, z) + 0.1, w = STREET_WIDTH / 2; patch(x, z, w + 0.4, w + 0.4, false);
      const bar = (cx: number, cz: number, sx: number, sz: number) => zebra.quad([cx - sx, y, cz + sz], [cx + sx, y, cz + sz], [cx + sx, y, cz - sz], [cx - sx, y, cz - sz], 0xc9c9c2);
      for (let k = -4; k <= 4; k++) { const o = k * 1.15; if (i > 0) bar(x - w - 2, z + o, 1.3, 0.3); if (i < t.blocks[0]) bar(x + w + 2, z + o, 1.3, 0.3); if (j > 0) bar(x + o, z - w - 2, 0.3, 1.3); if (j < t.blocks[1]) bar(x + o, z + w + 2, 0.3, 1.3); }
    }
    if (!zebra.empty) { const m = new THREE.Mesh(zebra.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 })); m.receiveShadow = true; this.group.add(m); }
    const own = this.t.level.roads.length;
    for (let a = 0; a < own; a++) for (let b = a + 1; b < roads.length; b++) {
      const spots: number[][] = [];
      for (const p of roads[a].points) for (const s of roads[b].points) { const d = Math.hypot(p[0] - s[0], p[1] - s[1]); if (d > 7) continue; const x = (p[0] + s[0]) / 2, z = (p[1] + s[1]) / 2, c = spots.find((o) => Math.hypot(o[0] - x, o[1] - z) < 26); if (!c) spots.push([x, z, d]); else if (d < c[2]) { c[0] = x; c[1] = z; c[2] = d; } }
      for (const [x, z] of spots) { const r = Math.max(roads[a].width, roads[b].width) / 2 + 0.7; patch(x, z, r, r, true); }
    }
  }

  private wall(kind: FacadeKind | 'roof') { let m = this.walls.get(kind); if (!m) this.walls.set(kind, (m = new Mesher())); return m; }

  private towns() {
    const { rng: r } = this, slab = new Mesher(), lawn = new Mesher();
    for (const t of this.t.level.towns) for (let bi = 0; bi < t.blocks[0]; bi++) for (let bj = 0; bj < t.blocks[1]; bj++) {
      const x = t.x + (bi + 0.5 - t.blocks[0] / 2) * BLOCK, z = t.z + (bj + 0.5 - t.blocks[1] / 2) * BLOCK, y = this.t.low(x, z), size = BLOCK - STREET_WIDTH, half = size / 2;
      slab.box(x, y - 0.3, z, size, 0.3 + KERB, size, 0xffffff, { uv: 0.25 });
      const open = (px: number, pz: number, rad: number) => this.t.level.places.every((p) => Math.hypot(p.x - px, p.z - pz) > rad + 15) && this.ownRoadClear(px, pz, rad);
      const centre = 1 - Math.hypot((bi + 0.5) / t.blocks[0] - 0.5, (bj + 0.5) / t.blocks[1] - 0.5) * 1.3, tall = t.floors > 4, floor = y + KERB;
      for (const [sx, sz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) for (const o of [-18, 0, 18]) { // pavement line
        const px = x + sx * (half - 1.1) + sz * o, pz = z + sz * (half - 1.1) + sx * o, face = Math.atan2(sx, sz);
        if (!this.ownRoadClear(px, pz, 1)) continue;
        if (o === 0) this.props.add('lamp', px, floor, pz, face);
        else if (r() < 0.55) this.treeSpots.push([px - sx * 0.8, floor - 0.1, pz - sz * 0.8, 0.5 + r() * 0.2, 0]);
        else this.props.add(r() < 0.5 ? 'bin' : 'bench', px, floor, pz, face + Math.PI);
      }
      const park = r() < 0.1 && bi * bj > 0;
      const green = park || !tall;
      if (green) lawn.box(x, y, z, size - 7, KERB + 0.03, size - 7, this.t.level.ground === 'desert' ? 0xb8946a : this.t.level.ground === 'snow' ? 0xe4e9ef : 0x6c8242);
      if (park) { for (let i = 0; i < 9; i++) { const px = x + (r() - 0.5) * 38, pz = z + (r() - 0.5) * 38; if (open(px, pz, 2)) this.treeSpots.push([px, floor, pz, 0.8 + r() * 0.4, 0]); } continue; }
      const cols = tall ? (r() < 0.35 ? 1 : 2) : 2, rows = tall ? (r() < 0.35 ? 1 : 2) : 2 + (r() < 0.5 ? 1 : 0), lot = [(size - 8) / cols, (size - 8) / rows];
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const cx = x + (i + 0.5 - cols / 2) * lot[0], cz = z + (j + 0.5 - rows / 2) * lot[1];
        if (tall) {
          const w = lot[0] - 1 - r() * 4, d = lot[1] - 1 - r() * 4;
          if (!open(cx, cz, Math.hypot(w, d) / 2 - 3)) continue;
          this.block(cx, floor, cz, w, d, Math.max(2, Math.round(t.floors * clamp(centre, 0.25, 1) * (0.55 + r() * 0.6))));
        } else {
          const w = 9 + r() * 4, d = 8 + r() * 2.5, side = r() < 0.5, hw = side ? d : w, hd = side ? w : d;
          if (r() < 0.1 || !open(cx, cz, 6)) continue;
          this.house(cx + (r() - 0.5) * 3, floor, cz + (r() - 0.5) * 2, w, d, side ? Math.PI / 2 : 0, Math.min(t.floors, r() < 0.4 ? 1 : 2), hw, hd);
          if (r() < 0.7) { const ex = cx + (hw / 2 + 3), ez = cz + (r() - 0.5) * 8; if (this.solids.free(ex, ez, 1.5)) this.treeSpots.push([ex, floor, ez, 0.55 + r() * 0.3, 0]); }
        }
      }
    }
    if (!slab.empty) { const m = new THREE.Mesh(slab.build(), new THREE.MeshStandardMaterial({ map: paving(), roughness: this.wet ? 0.4 : 0.9, vertexColors: true })); m.receiveShadow = true; this.group.add(m); }
    if (!lawn.empty) { const m = new THREE.Mesh(lawn.build(), new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true })); m.receiveShadow = true; this.group.add(m); }
  }
  private ownRoadClear(x: number, z: number, rad: number) {
    const own = this.t.level.roads.length;
    for (let i = 0; i < own; i++) { const r = this.t.roads[i]; for (const p of r.points) if (Math.hypot(p[0] - x, p[1] - z) < r.width / 2 + rad + 1.5) return false; }
    return true;
  }
  private solidHouse(x: number, z: number, w: number, d: number) { this.solids.box(x, z, w / 2, d / 2); this.houses.push({ x, z, w, d }); }

  private block(x: number, y: number, z: number, w: number, d: number, floors: number) {
    const r = this.rng, f = 3.2, kind: FacadeKind = floors > 6 ? (r() < 0.6 ? 'glass' : 'plaster') : r() < 0.5 ? 'brick' : 'plaster', tint = kind === 'glass' ? [0xd8e2ea, 0xc7d6d6, 0xe6e2da, 0xaebccb][Math.floor(r() * 4)] : kind === 'brick' ? [0xb0694c, 0x9c5a45, 0xc49a78, 0xa87f69][Math.floor(r() * 4)] : [0xe6dcc6, 0xd9c7a9, 0xcfd3cf, 0xe3c9ae, 0xbfcad0][Math.floor(r() * 5)];
    const uv = 1 / 12.8, u0 = Math.floor(r() * 4) / 4, h = floors * f;
    this.wall('shop').box(x, y, z, w, f + 0.4, d, 0xffffff, { uv, top: false, ao: 0.7, u0 });
    this.plain.box(x, y + f + 0.4, z, w + 0.5, 0.25, d + 0.5, 0xb9b3a6);
    const y1 = y + f + 0.65; this.wall(kind).box(x, y1, z, w, h - f, d, tint, { uv, top: false, u0 });
    let top = y1 + h - f; const cap = (cw: number, cd: number, cy: number) => { this.plain.box(x, cy, z, cw + 0.5, 0.45, cd + 0.5, 0xa9a59c, { topColor: 0x77756f }); };
    cap(w, d, top);
    if (floors > 7) { const k = 0.6 + r() * 0.2, up = Math.round(floors * 0.35) * f; this.wall(kind).box(x, top, z, w * k, up, d * k, tint, { uv, top: false, u0 }); top += up; cap(w * k, d * k, top); if (r() < 0.6) { this.plain.cyl(x, top, z, 0.16, 0.05, 9, 0x8b9094, 6); } }
    for (let i = 0; i < 3; i++) this.plain.box(x + (r() - 0.5) * w * 0.5, top + 0.4, z + (r() - 0.5) * d * 0.5, 1.4 + r() * 1.8, 0.8 + r() * 1.3, 1.4 + r() * 1.4, 0x8d9090, { ao: 0.7 });
    this.solidHouse(x, z, w, d);
  }
  private house(x: number, y: number, z: number, w: number, d: number, rot: number, floors: number, hw: number, hd: number) {
    const r = this.rng, tint = [0xeee6d4, 0xe2cfae, 0xd6b99a, 0xcfd6d2, 0xc98d6a, 0xdcd9d0][Math.floor(r() * 6)], h = floors * 3.2, tiles = [0x8c4a36, 0x6e4437, 0x545a61, 0x7a5a45][Math.floor(r() * 4)], snow = this.t.level.ground === 'snow';
    this.wall(r() < 0.4 ? 'brick' : 'plaster').box(x, y - 0.2, z, w, h + 0.2, d, tint, { uv: 1 / 12.8, top: false, rot, ao: 0.72, u0: Math.floor(r() * 4) / 4 });
    this.wall('roof').roof(x, y + h, z, w, 2.5 + r() * 1.2, d, snow ? 0xf4f7fb : tiles, tint, rot);
    this.plain.box(x + (rot ? 0.8 : w * 0.28), y + h + 0.6, z + (rot ? w * 0.28 : 0.8), 0.8, 3.1, 0.8, 0x8c5a48);
    const s = Math.sin(rot), c = Math.cos(rot), fx = x + s * (d / 2 + 0.05), fz = z + c * (d / 2 + 0.05); this.plain.box(fx, y, fz, 1.1, 2.15, 0.12, [0x3e5a4c, 0x6b3a2e, 0x39506b][Math.floor(r() * 3)], { rot }); this.plain.box(fx + s * 0.7, y, fz + c * 0.7, 2, 0.16, 1.4, 0x9c968a, { rot }); this.plain.box(fx + s * 0.6, y + 2.5, fz + c * 0.6, 2.2, 0.12, 1.5, tiles, { rot });
    this.solidHouse(x, z, hw, hd);
  }

  private places() {
    const { rng: r, plain: m } = this;
    for (const p of this.t.level.places) {
      if (p.landmark === 'none') continue;
      const e = this.t.roadAt(p.x, p.z); let best = [0, 1], score = -1e9;
      for (let a = 0; a < 16; a++) { const dx = Math.cos((a * Math.PI) / 8), dz = Math.sin((a * Math.PI) / 8), x = p.x + dx * 21, z = p.z + dz * 21, s = Math.min(this.t.roadAt(x, z).edge, 40) + (this.solids.free(x, z, 7) ? 20 : 0) + Math.min(this.t.mesh(x, z), 4); if (s > score) { score = s; best = [dx, dz]; } }
      void e;
      const [dx, dz] = best, x = p.x + dx * 21, z = p.z + dz * 21, y = Math.max(this.y(x, z), 0.6) - 0.1, rot = Math.atan2(-dx, -dz);
      if (!this.solids.free(x, z, 5)) continue;
      const at = (px: number, pz: number): [number, number] => [x + px * Math.cos(rot) + pz * Math.sin(rot), z - px * Math.sin(rot) + pz * Math.cos(rot)];
      switch (p.landmark) {
        case 'lighthouse': {
          m.cyl(x, y - 1, z, 4.6, 4.4, 1.8, 0x9b968b, 20);
          for (let i = 0; i < 6; i++) { const a = 3.1 - i * 0.24; m.cyl(x, y + 0.8 + i * 3.4, z, a, a - 0.24, 3.4, i % 2 ? 0xa93c2e : 0xf2eee4, 24); }
          m.cyl(x, y + 21.2, z, 2.6, 2.6, 0.35, 0x2d3236, 24); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; m.cyl(x + Math.cos(a) * 2.45, y + 21.5, z + Math.sin(a) * 2.45, 0.05, 0.05, 1, 0x2d3236, 5); }
          m.cyl(x, y + 24.1, z, 1.75, 0.1, 1.5, 0x33393d, 20);
          const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.5, 20), new THREE.MeshStandardMaterial({ color: 0xfff2cf, emissive: 0xffdf9a, emissiveIntensity: this.night ? 3 : 0.7, roughness: 0.1 })); lamp.position.set(x, y + 22.8, z); this.group.add(lamp);
          if (this.night) { const beam = new THREE.Group(); for (const s of [0, Math.PI]) { const g = new THREE.ConeGeometry(7, 95, 20, 1, true); g.translate(0, -47.5, 0); g.rotateZ(Math.PI / 2); const c = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffe7b0, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); c.rotation.y = s; beam.add(c); } beam.position.set(x, y + 22.8, z); beam.userData.rate = 0.5; this.spinners.push(beam); this.group.add(beam); }
          this.solids.round(x, z, 4.4); this.houses.push({ x, z, w: 8, d: 8 }); break;
        }
        case 'windmill': {
          m.cyl(x, y, z, 3.6, 2.2, 11, 0xe9e2d2, 14); m.cyl(x, y + 11, z, 2.5, 0.4, 2.6, 0x5c4636, 14); m.box(...([at(0, 3.55)[0], y, at(0, 3.55)[1]] as const), 1.3, 2.3, 0.3, 0x5b3f2b, { rot });
          const w = new Mesher(); for (let i = 0; i < 4; i++) { const g = new Mesher(); g.box(0, 0.6, 0, 0.18, 7.6, 0.14, 0x4d3a2a); g.box(0.62, 1.7, 0, 1.1, 6.2, 0.05, 0xf3ede0); for (let k = 0; k < 7; k++) g.box(0.62, 1.9 + k * 0.95, 0.04, 1.15, 0.07, 0.06, 0x4d3a2a); w.add(g.build(), new THREE.Matrix4().makeRotationZ((i * Math.PI) / 2), 0xffffff); const c = w.col, src = g.col; c.splice(c.length - src.length, src.length, ...src); }
          const sails = new THREE.Mesh(w.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide })); sails.castShadow = true; const hub = new THREE.Group(), [hx, hz] = at(0, 3.1); hub.position.set(hx, y + 11.6, hz); hub.rotation.y = rot; hub.add(sails); sails.userData.rateZ = 0.55; this.spinners.push(sails); this.group.add(hub);
          this.solids.round(x, z, 3.5); this.houses.push({ x, z, w: 7, d: 7 }); break;
        }
        case 'barn': {
          m.box(x, y - 0.3, z, 14, 5.3, 10, 0x8e3b2c, { rot, ao: 0.65 }); this.wall('roof').roof(x, y + 5, z, 14, 4, 10, this.t.level.ground === 'snow' ? 0xf4f7fb : 0x5a5f63, 0x8e3b2c, rot);
          const [bx, bz] = at(0, 5.04); m.box(bx, y, bz, 4.4, 4, 0.14, 0x74301f, { rot }); for (const s of [-2.2, 0, 2.2]) { const [qx, qz] = at(s, 5.1); m.box(qx, y, qz, 0.22, 4.1, 0.12, 0xece5d8, { rot }); } { const [qx, qz] = at(0, 5.1); m.box(qx, y + 3.95, qz, 4.7, 0.22, 0.12, 0xece5d8, { rot }); }
          this.solids.round(x, z, 6.4); this.houses.push({ x, z, w: 13, d: 11 }); for (let i = 0; i < 6; i++) { const [qx, qz] = at(-11 + r() * 3, (r() - 0.5) * 11); this.props.add('bale', qx, this.y(qx, qz), qz, r() * 3); } break;
        }
        case 'mast': {
          for (let s = 0; s < 14; s++) { const a = 2.1 - s * 0.13, b = a - 0.13, y0 = y + s * 3, leg = (u: number, v: number, w0: number, w1: number, w2: number, w3: number) => { const g = new THREE.CylinderGeometry(0.07, 0.07, Math.hypot(w1 - u, 3, w3 - v + w0 * 0), 5), mt = new THREE.Matrix4(), A = new THREE.Vector3(u, 0, v), B = new THREE.Vector3(w1, w2, w3), d = B.clone().sub(A); mt.makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); mt.setPosition(x + (u + w1) / 2, y0 + w2 / 2, z + (v + w3) / 2); m.add(g, mt, s % 2 ? 0xc3c7c9 : 0xb4442f); };
            for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) leg(u * a, v * a, 0, u * b, 3, v * b); leg(a, a, 0, -b, 3, b); leg(-a, -a, 0, b, 3, -b); leg(a, -a, 0, b, 3, b); leg(-a, a, 0, -b, 3, -b); }
          m.cyl(x, y + 42, z, 0.1, 0.04, 7, 0xd0d4d6, 6); m.box(...([at(5, 0)[0], y, at(5, 0)[1]] as const), 4, 2.8, 3.4, 0xcac5b8, { rot, topColor: 0x6d7276 }); for (const h of [24, 31]) { const g = new THREE.SphereGeometry(1.2, 16, 8, 0, 6.3, 0, 1.1); m.add(g, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y + h, z + 1.2), 0xe8e8e4); }
          const red = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3a22 })); red.position.set(x, y + 49, z); red.userData.blink = 1; this.spinners.push(red); this.group.add(red); this.solids.round(x, z, 2.4); { const [qx, qz] = at(5, 0); this.solids.round(qx, qz, 2.3); } this.houses.push({ x, z, w: 6, d: 6 }); break;
        }
        case 'warehouse': {
          m.box(x, y - 0.3, z, 20, 7, 12, 0x7f929c, { rot, ao: 0.7, topColor: 0x676c70 }); for (let i = -9.5; i <= 9.5; i += 1) for (const s of [6.03]) { const [qx, qz] = at(i, s); m.box(qx, y, qz, 0.12, 6.6, 0.08, 0x6b7d87, { rot }); }
          for (const i of [-6, 0, 6]) { const [qx, qz] = at(i, 6.1); m.box(qx, y, qz, 3.8, 3.9, 0.14, 0xd9d6cb, { rot }); m.box(qx, y + 4, qz, 4.2, 0.2, 1, 0x3f474c, { rot }); }
          this.solids.round(...at(-5.5, 0), 6.2); this.solids.round(...at(5.5, 0), 6.2); this.houses.push({ x, z, w: 18, d: 16 }); for (let i = 0; i < 7; i++) { const [qx, qz] = at(-12.5 + r() * 2, (r() - 0.5) * 12); this.props.add('crate', qx, this.y(qx, qz), qz, r() * 3); } break;
        }
        default: this.house(x, y, z, 11, 9, rot, 1, 10, 10); { const [qx, qz] = at(0, 5.2), c = [0x9c3b32, 0x2f5d56, 0x37507d][Math.floor(r() * 3)]; for (let i = 0; i < 9; i++) { const [ax, az] = at(-4 + i, 5.6); m.box(ax, y + 2.7, az, 1, 0.1, 2, i % 2 ? 0xf0ebdf : c, { rot }); } void qx; void qz; }
      }
    }
  }

  private roadside() {
    const r = this.rng, wires: number[] = [];
    this.t.level.roads.forEach((_, ri) => {
      const road = this.t.roads[ri], n = road.points.length, w = road.width / 2; let pole: THREE.Vector3 | null = null;
      for (let i = 2; i < n - 3; i++) {
        const p = road.points[i], q = road.points[i + 1], b = road.points[Math.min(n - 1, i + 3)], a = road.points[Math.max(0, i - 3)], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, fx = (q[0] - p[0]) / l, fz = (q[1] - p[1]) / l, sx = -fz, sz = fx, yaw = Math.atan2(fx, fz);
        const turn = Math.atan2(fx * (b[1] - p[1]) - fz * (b[0] - p[0]), fx * (b[0] - p[0]) + fz * (b[1] - p[1])) - Math.atan2(fx * (p[1] - a[1]) - fz * (p[0] - a[0]), fx * (p[0] - a[0]) + fz * (p[1] - a[1]));
        const clear = (x: number, z: number, m: number) => { const e = this.t.roadAt(x, z); return e.edge > m && !this.t.inBlock(x, z); };
        if (i % 9 === 0) for (const s of [-1, 1]) { const x = p[0] + sx * s * (w + 1.5), z = p[1] + sz * s * (w + 1.5); if (clear(x, z, 1.1)) this.props.add('post', x, this.y(x, z) - 0.05, z, yaw); }
        if (Math.abs(turn) > 0.2 && i % 4 === 0) { const s = turn > 0 ? -1 : 1, x = p[0] + sx * s * (w + 3), z = p[1] + sz * s * (w + 3); if (clear(x, z, 2.5)) this.props.add('arrow', x, this.y(x, z) - 0.05, z, yaw + (s > 0 ? -1 : 1) * -Math.PI / 2 * 0.55 + Math.PI); }
        if (i % 11 === 5) {
          const x = p[0] + sx * (w + 7), z = p[1] + sz * (w + 7);
          if (clear(x, z, 5) && this.t.mesh(x, z) > 1) { const y = this.t.mesh(x, z), top = new THREE.Vector3(x, y + 7.6, z); this.plain.cyl(x, y - 0.5, z, 0.16, 0.11, 8.7, 0x6b5642, 7); this.plain.box(x, y + 7.4, z, 2.2, 0.13, 0.13, 0x5d4a38, { rot: yaw }); this.solids.round(x, z, 0.2);
            if (pole && pole.distanceTo(top) < 70) for (const o of [-1, 1]) for (let k = 0; k < 6; k++) for (const t of [k / 6, (k + 1) / 6]) wires.push(lerp(pole.x, top.x, t) + sx * o, lerp(pole.y, top.y, t) - Math.sin(Math.PI * t) * 1.1, lerp(pole.z, top.z, t) + sz * o); pole = top; } else pole = null;
        }
        if (this.t.level.ground === 'meadow' && noise2(i / 14, ri * 7, this.t.level.seed) > 0.28) { const x = p[0] - sx * (w + 6.5), z = p[1] - sz * (w + 6.5); if (i % 1 === 0 && clear(x, z, 5) && this.t.mesh(x, z) > 1.5) this.props.add('fence', x, this.t.mesh(x, z) - 0.05, z, yaw + Math.PI / 2); }
        const low = [-1, 1].map((s) => this.t.mesh(p[0] + sx * s * (w + 15), p[1] + sz * s * (w + 15)) < WATER_Y);
        if (low[0] || low[1]) [-1, 1].forEach((s, k) => { if (!low[k]) return; const x = p[0] + sx * s * (w + 2), z = p[1] + sz * s * (w + 2); if (!clear(x, z, 1.4)) return; const y = this.y(x, z); this.plain.box(x, y + 0.42, z, 0.09, 0.34, 4.1, 0xb9bfc3, { rot: yaw }); this.plain.box(x, y - 0.3, z, 0.12, 0.95, 0.12, 0x868d92, { rot: yaw }); for (const o of [-1.3, 0, 1.3]) this.solids.round(x + fx * o, z + fz * o, 0.35); });
      }
      if (road.width >= 9) for (const k of [0.33, 0.71]) { const i = Math.floor(n * k), p = road.points[i], q = road.points[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, sx = -(q[1] - p[1]) / l, sz = (q[0] - p[0]) / l; for (let c = 0; c < 5; c++) { const x = p[0] + sx * (w - 0.4 - c * 0.35) + ((q[0] - p[0]) / l) * c * 2.4, z = p[1] + sz * (w - 0.4 - c * 0.35) + ((q[1] - p[1]) / l) * c * 2.4; this.props.add('cone', x, this.y(x, z), z, r() * 3); } }
    });
    if (wires.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)); this.group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x15181a, transparent: true, opacity: 0.6 }))); }
  }

  /** x, y, z, scale, kind (0 main tree, 1 second tree, 2 bush, 3 rock) */
  private treeSpots: [number, number, number, number, number][] = [];
  private trees() {
    const { level, half } = this.t, r = this.rng, want = Math.round((level.trees / 100) * 5200 * (level.size / 1600) ** 2 * this.q.trees);
    for (let i = 0; i < want * 3 && this.treeSpots.length < want; i++) {
      const x = (r() * 2 - 1) * (half - 60), z = (r() * 2 - 1) * (half - 60), wood = fbm(x / 170, z / 170, level.seed + 200, 4);
      if (wood < 0.02 && r() > 0.13) continue;
      const near = this.t.nearRoad(x, z); if (near < 7) continue;
      const y = this.t.mesh(x, z); if (y < 2.2) continue;
      const slope = Math.abs(this.t.mesh(x + 3, z) - y) + Math.abs(this.t.mesh(x, z + 3) - y), steep = slope > 3.2, k = r();
      const kind = steep || k > 0.955 ? 3 : level.ground === 'desert' ? (k < 0.22 ? 0 : k < 0.5 ? 1 : 2) : k < (noise2(x / 240, z / 240, 77) > 0 ? 0.65 : 0.2) ? 0 : k < 0.82 ? 1 : 2, s = 0.75 + r() * 0.6;
      if (!this.solids.free(x, z, 1.5)) continue;
      this.treeSpots.push([x, y - 0.15, z, s, kind]);
      if (kind < 2) this.solids.round(x, z, 0.36 * s); else if (kind === 3 && s > 1) this.solids.round(x, z, s * 1.0);
    }
    const g = level.ground, kinds = g === 'desert' ? (['palm', 'cactus', 'leaf'] as const) : g === 'snow' ? (['snow', 'snow', 'snow'] as const) : (['leaf', 'pine', 'leaf'] as const);
    const shapes = [this.treeShape(kinds[0], 0), this.treeShape(kinds[1], 1), this.treeShape(kinds[2], 2), this.rockShape()];
    const mats = [0, 1, 2].map((i) => {
      const mt = new THREE.MeshStandardMaterial({ map: treeAtlas(kinds[i]), alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.92, vertexColors: true });
      mt.onBeforeCompile = (s) => {
        s.uniforms.uWind = this.wind;
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float bend = max(position.y - 1.0, 0.0); transformed.xz += vec2(sin(uWind * 1.3 + wp.x * 0.3 + position.y * 0.4), cos(uWind * 1.1 + wp.z * 0.3 + position.x)) * bend * 0.012;`);
        s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
      };
      return mt;
    });
    const rock = new THREE.MeshStandardMaterial({ color: g === 'desert' ? 0xa06a4c : g === 'snow' ? 0x8b9098 : 0x8c877e, roughness: 1, flatShading: true });
    const cell = 260, groups = new Map<string, number[]>();
    this.treeSpots.forEach((s, i) => { const k = `${s[4]}|${Math.floor(s[0] / cell)}|${Math.floor(s[2] / cell)}`, a = groups.get(k); if (a) a.push(i); else groups.set(k, [i]); });
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), P = new THREE.Vector3(), C = new THREE.Color();
    for (const [k, list] of groups) {
      const kind = Number(k[0]), m = new THREE.InstancedMesh(shapes[kind], kind === 3 ? rock : mats[kind], list.length);
      list.forEach((i, j) => { const [x, y, z, s] = this.treeSpots[i], v = r(); m.setMatrixAt(j, M.compose(P.set(x, y, z), Q.setFromAxisAngle(U, r() * 6.3), S.set(s * (0.9 + r() * 0.25), s * (0.88 + v * 0.3), s * (0.9 + r() * 0.25)))); m.setColorAt(j, g === 'snow' || kind === 3 ? C.setScalar(0.85 + v * 0.2) : C.setRGB(0.78 + v * 0.42, 0.8 + r() * 0.26, 0.72 + r() * 0.2)); });
      m.castShadow = kind !== 2; m.receiveShadow = kind === 3; m.computeBoundingSphere(); this.group.add(m);
    }
  }
  private treeShape(kind: string, slot: number) {
    const m = new Mesher(), r = makeRng(slot * 5 + kind.length), B = [0.89, 0, 0.99, 0, 0.99, 1, 0.89, 1];
    const trunk = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, a: number, b: number) => { for (let i = 0; i < 6; i++) { const t = (i / 6) * 6.283, u = ((i + 1) / 6) * 6.283; m.quad([x0 + Math.cos(u) * a, y0, z0 + Math.sin(u) * a], [x0 + Math.cos(t) * a, y0, z0 + Math.sin(t) * a], [x1 + Math.cos(t) * b, y1, z1 + Math.sin(t) * b], [x1 + Math.cos(u) * b, y1, z1 + Math.sin(u) * b], 0xffffff, B); } };
    /** A leaf card lit as if it were part of a ball around (0, cy, 0). */
    const card = (c: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, cy: number, dark: number) => {
      const n0 = m.nor.length, p = (a: number, b: number): [number, number, number] => [c.x + right.x * a + up.x * b, c.y + right.y * a + up.y * b, c.z + right.z * a + up.z * b];
      m.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), 0xffffff, [0.02, 0.05, 0.84, 0.05, 0.84, 0.95, 0.02, 0.95], [dark * 0.8, dark * 0.8, dark, dark]);
      for (let i = 0; i < 4; i++) { const k = m.pos.length - 12 + i * 3, v = new THREE.Vector3(m.pos[k], (m.pos[k + 1] - cy) * 0.9 + 0.8, m.pos[k + 2]).normalize(); m.nor[n0 + i * 3] = v.x; m.nor[n0 + i * 3 + 1] = v.y; m.nor[n0 + i * 3 + 2] = v.z; }
    };
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    if (kind === 'cactus') { const arm = (x: number, y: number, z: number, h: number, a: number) => { const g = new THREE.CapsuleGeometry(a, h, 5, 10), n = g.attributes.uv; for (let i = 0; i < n.count; i++) n.setX(i, n.getX(i) * 0.8); m.add(g, new THREE.Matrix4().makeTranslation(x, y + h / 2, z), 0xffffff); }; arm(0, 0, 0, 4.4, 0.36); arm(0.95, 1.9, 0, 1.6, 0.24); arm(-0.85, 2.5, 0.1, 1.1, 0.22); arm(0.5, 1.75, 0, 0.3, 0.22); arm(-0.45, 2.35, 0, 0.3, 0.2); return m.build(); }
    if (kind === 'palm') { trunk(0, 0, 0, 0.35, 4, 0.1, 0.24, 0.17); trunk(0.35, 4, 0.1, 0.9, 7.6, 0.2, 0.17, 0.13); for (let i = 0; i < 13; i++) { const a = (i / 13) * 6.283 * 1.9, tilt = 0.55 - (i / 13) * 1.05, d = V(Math.cos(a) * Math.cos(tilt), Math.sin(tilt), Math.sin(a) * Math.cos(tilt)), side = V(-Math.sin(a), 0, Math.cos(a)), l = 1.75; card(V(0.9, 7.6, 0.2).addScaledVector(d, l), side.multiplyScalar(0.95), d.clone().multiplyScalar(l), 6, 0.95); } return m.build(); }
    if (slot === 2 && kind !== 'pine') { for (let i = 0; i < 6; i++) { const a = r() * 6.283, t = (r() - 0.5) * 0.7; card(V((r() - 0.5) * 0.9, 0.62 + r() * 0.2, (r() - 0.5) * 0.9), V(Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05), V(-Math.sin(a) * t, 0.85, Math.cos(a) * t), 0.2, 0.7 + r() * 0.35); } return m.build(); }
    if (kind === 'leaf') {
      trunk(0, 0, 0, 0.1, 2.6, 0.05, 0.32, 0.2); trunk(0.1, 2.6, 0.05, 0.9, 4.6, 0.5, 0.17, 0.07); trunk(0.1, 2.6, 0.05, -0.8, 4.8, -0.4, 0.17, 0.07); trunk(0.1, 2.6, 0.05, 0.1, 5.4, -0.1, 0.18, 0.06);
      for (let i = 0; i < 24; i++) { const a = i * 2.4, h = 1 - (i / 23) * 1.7, rad = Math.sqrt(Math.max(0, 1 - h * h * 0.75)) * 1.75, c = V(Math.cos(a) * rad, 5.1 + h * 1.9, Math.sin(a) * rad), b = r() * 6.283, s = 1.35 + r() * 0.5, t = r() * 0.9 - 0.45; card(c, V(Math.cos(b) * s, t * s * 0.5, Math.sin(b) * s), V(-Math.sin(b) * t * s, s * 0.95, Math.cos(b) * t * s), 4.6, 0.62 + (h + 1) * 0.2 + r() * 0.12); }
      return m.build();
    }
    trunk(0, 0, 0, 0, 7.6, 0, 0.26, 0.05);
    for (let k = 0; k < 13; k++) { const y = 1.3 + k * 0.58, s = 2.05 * (1 - k / 14.2) + 0.12; for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.283 + k * 0.95 + r() * 0.3, droop = -0.5 + k * 0.035 + (r() - 0.5) * 0.12, d = V(Math.cos(a), droop, Math.sin(a)), side = V(-Math.sin(a), (r() - 0.5) * 0.3, Math.cos(a)); card(V(0, y + 0.15, 0).addScaledVector(d, s * 0.6), side.multiplyScalar(s * 0.7), d.clone().multiplyScalar(-s * 0.66), y - 1, 0.66 + k * 0.028); } }
    for (const [cx, cz] of [[0.3, 0], [0, 0.3]]) card(V(0, 8.7, 0), V(cx, 0, cz), V(0, 0.75, 0), 7, 1);
    return m.build();
  }
  private rockShape() {
    const g = new THREE.IcosahedronGeometry(1.15, 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + fbm(x * 1.1 + 5, z * 1.1 + y * 1.7, 9, 3) * 0.75; p.setXYZ(i, x * k, Math.max(-0.4, y * k * 0.78), z * k); }
    g.computeVertexNormals(); return g;
  }

  private buildWalls() {
    for (const [kind, m] of this.walls) {
      let mat: THREE.MeshStandardMaterial;
      if (kind === 'roof') mat = new THREE.MeshStandardMaterial({ map: roofTiles(), vertexColors: true, roughness: 0.85 });
      else { const f = facade(kind as FacadeKind); mat = new THREE.MeshStandardMaterial({ map: f.map, roughnessMap: f.surface, metalnessMap: f.surface, metalness: 1, roughness: 1, vertexColors: true, emissiveMap: f.glow, emissive: 0xffffff, emissiveIntensity: this.night ? 0.62 : this.t.level.sky === 'day' ? 0 : 0.35, envMapIntensity: 1.25 }); }
      const mesh = new THREE.Mesh(m.build(), mat); mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh);
    }
    if (!this.plain.empty) { const mesh = new THREE.Mesh(this.plain.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 })); mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh); }
    void this.lampGlow;
  }

  private buildGrass() {
    if (!this.q.grass || this.t.level.ground === 'snow') return;
    const g = new Mesher(); for (const a of [0, 1.05, 2.1]) { const c = Math.cos(a) * 0.55, s = Math.sin(a) * 0.55; g.quad([-c, 0, -s], [c, 0, s], [c, 0.62, s], [-c, 0.62, -s]); }
    for (let i = 0; i < g.nor.length; i += 3) { g.nor[i] = 0; g.nor[i + 1] = 1; g.nor[i + 2] = 0; }
    const mt = new THREE.MeshStandardMaterial({ map: grassTuft(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, color: this.t.level.ground === 'desert' ? 0xb99a5e : 0x6f8a3c });
    mt.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); };
    this.grass = new THREE.InstancedMesh(g.build(), mt, this.q.grass); this.grass.receiveShadow = true; this.grass.frustumCulled = false; this.group.add(this.grass);
  }
  private growGrass(px: number, pz: number) {
    const m = this.grass; if (!m) return;
    const R = 62, step = 8; if (Math.abs(px - this.grassAt[0]) < step && Math.abs(pz - this.grassAt[1]) < step) return;
    this.grassAt = [px, pz];
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), P = new THREE.Vector3(); let n = 0;
    const gap = (R * 2) / Math.sqrt(this.q.grass * 1.9), sparse = this.t.level.ground === 'desert' ? 0.75 : 0.1;
    for (let i = Math.floor((px - R) / gap); i < (px + R) / gap && n < this.q.grass; i++) for (let j = Math.floor((pz - R) / gap); j < (pz + R) / gap && n < this.q.grass; j++) {
      const a = noise2(i * 7.31 + 0.5, j * 3.77 + 0.5, 91) * 0.5 + 0.5, b = noise2(i * 5.17 + 0.5, j * 9.13 + 0.5, 92) * 0.5 + 0.5, x = (i + a) * gap, z = (j + b) * gap, d = Math.hypot(x - px, z - pz); if (d > R || a * b < sparse * 0.5) continue;
      const near = this.t.nearRoad(x, z); if (near < 1.6 || this.t.roadAt(x, z).edge < 2.2) continue; const y = this.t.mesh(x, z); if (y < 2.9) continue;
      const s = (0.55 + b * 0.75) * (1 - (d / R) ** 4); m.setMatrixAt(n++, M.compose(P.set(x, y - 0.06, z), Q.setFromAxisAngle(U, a * 6.3), S.set(s * 1.25, s, s * 1.25)));
    }
    m.count = n; m.instanceMatrix.needsUpdate = true;
  }
  update(dt: number, t: number, focus: THREE.Vector3) {
    this.wind.value = t; this.growGrass(focus.x, focus.z); this.props.update(dt, (x, z) => this.y(x, z));
    for (const s of this.spinners) { if (s.userData.rate) s.rotation.y += s.userData.rate * dt; if (s.userData.rateZ) s.rotation.z += s.userData.rateZ * dt; if (s.userData.blink) s.visible = t % 1.6 < 0.8; }
  }
}
