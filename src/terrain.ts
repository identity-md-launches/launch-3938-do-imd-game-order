import * as THREE from 'three';
import { BLOCK, STREET_WIDTH, roadNetwork, type Level, type RoadLine } from '../tools/level-rules.mjs';
import { clamp, fbm, lerp, noise2, smooth } from './util';
import { groundDetail, groundNormal } from './textures';

export type Surface = 'road' | 'paved' | 'loose' | 'water';
const CELL = 6;
export const WATER_Y = 0;
export const KERB = 0.14;

const PALETTE = {
  meadow: { grass: [0x6f8240, 0x55702f], rock: 0x86807a, sand: 0xcdb68c, soil: 0x8a7452 },
  desert: { grass: [0xc39a66, 0xa9854f], rock: 0xa8694a, sand: 0xdcbf92, soil: 0xb18457 },
  snow: { grass: [0xe9eef4, 0xd4dde8], rock: 0x6d7078, sand: 0xb4b3b0, soil: 0xa7a5a2 },
};

/**
 * Two height fields. low() is a gentle surface that carries roads, towns and bays, so any two
 * roads agree where they cross. The hills are added on top, growing with the distance to a road.
 */
export class Terrain {
  readonly half: number; readonly n: number; readonly roads: RoadLine[];
  readonly h: Float32Array; readonly near: Float32Array;
  private townY: number[]; private hash = new Map<number, number[]>(); private seed: number;

  constructor(readonly level: Level) {
    this.seed = level.seed; this.half = level.size / 2 + 60;
    this.n = Math.ceil((this.half * 2) / CELL) + 1;
    this.roads = roadNetwork(level);
    this.townY = level.towns.map((t) => clamp(this.swell(t.x, t.z), 4.5, 16));
    this.near = new Float32Array(this.n * this.n).fill(400);
    this.h = new Float32Array(this.n * this.n);
    this.measureRoads();
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) this.h[j * this.n + i] = this.full(i * CELL - this.half, j * CELL - this.half, this.near[j * this.n + i]);
  }

  private swell(x: number, z: number) {
    const rise = 5 + this.level.hills * 0.22;
    const v = 7 + rise * (noise2(x / 420, z / 420, this.seed) * 0.8 + noise2(x / 190, z / 190, this.seed + 5) * 0.11 + 0.2);
    return v > 5 ? v : 5 - 2 * Math.tanh((5 - v) / 6);
  }
  /** The surface under roads, towns and bays. */
  low(x: number, z: number) {
    let y = this.swell(x, z);
    this.level.towns.forEach((t, i) => {
      const d = Math.max(Math.abs(x - t.x) - (t.blocks[0] * BLOCK) / 2, Math.abs(z - t.z) - (t.blocks[1] * BLOCK) / 2);
      if (d < 130) y = lerp(this.townY[i], y, smooth(8, 130, d));
    });
    return y;
  }

  private measureRoads() {
    const stamp = (x: number, z: number, r: number) => {
      const reach = 150 + r, i0 = Math.max(0, Math.floor((x - reach + this.half) / CELL)), i1 = Math.min(this.n - 1, Math.ceil((x + reach + this.half) / CELL));
      const j0 = Math.max(0, Math.floor((z - reach + this.half) / CELL)), j1 = Math.min(this.n - 1, Math.ceil((z + reach + this.half) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(i * CELL - this.half - x, j * CELL - this.half - z) - r, k = j * this.n + i; if (d < this.near[k]) this.near[k] = d; }
    };
    this.roads.forEach((r, ri) => r.points.forEach((p, i) => {
      if (i % 2 === 0) stamp(p[0], p[1], r.width / 2);
      const key = this.key(p[0], p[1]), a = this.hash.get(key); if (a) a.push(ri, i); else this.hash.set(key, [ri, i]);
    }));
    for (const p of this.level.places) stamp(p.x, p.z, 22);
    for (const t of this.level.towns) for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) {
      const dx = Math.abs(i * CELL - this.half - t.x) - (t.blocks[0] * BLOCK) / 2, dz = Math.abs(j * CELL - this.half - t.z) - (t.blocks[1] * BLOCK) / 2;
      const d = Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0) - 12, k = j * this.n + i; if (d < this.near[k]) this.near[k] = d;
    }
  }
  private key(x: number, z: number) { return Math.floor((x + 4000) / 16) * 4096 + Math.floor((z + 4000) / 16); }

  private full(x: number, z: number, near: number) {
    const s = this.seed, base = this.low(x, z) - 0.28;
    if (near < 3) return base;
    const shape = fbm(x / 340, z / 340, s + 40, 5), ridge = 1 - Math.abs(fbm(x / 230, z / 230, s + 80, 4)) * 2.4;
    let y = base + this.level.hills * (shape * 1.15 + Math.max(0, ridge) * 0.42 - 0.08) * smooth(8, 150, near) * 1.25;
    y += fbm(x / 26, z / 26, s + 9, 3) * 1.5 * smooth(6, 40, near);
    const edge = this.level.size / 2 - 105 + noise2(x / 130, z / 130, s + 3) * 62, r = (Math.abs(x) ** 5 + Math.abs(z) ** 5) ** 0.2;
    y = lerp(y, -14, smooth(edge, edge + 75, r));
    return lerp(base, y, smooth(3, 46, near));
  }

  /** Height of the drawn ground mesh. */
  mesh(x: number, z: number) {
    const fx = clamp((x + this.half) / CELL, 0, this.n - 1.001), fz = clamp((z + this.half) / CELL, 0, this.n - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const k = j * this.n + i, a = this.h[k], b = this.h[k + 1], c = this.h[k + this.n], d = this.h[k + this.n + 1];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  nearRoad(x: number, z: number) {
    const i = clamp(Math.round((x + this.half) / CELL), 0, this.n - 1), j = clamp(Math.round((z + this.half) / CELL), 0, this.n - 1);
    return this.near[j * this.n + i];
  }
  /** Nearest road sample within 16 m or so. */
  roadAt(x: number, z: number) {
    let best = Infinity, road = -1, index = 0;
    for (let dx = -16; dx <= 16; dx += 16) for (let dz = -16; dz <= 16; dz += 16) {
      const a = this.hash.get(this.key(x + dx, z + dz)); if (!a) continue;
      for (let i = 0; i < a.length; i += 2) {
        const r = this.roads[a[i]], p = r.points[a[i + 1]], d = Math.hypot(p[0] - x, p[1] - z) - r.width / 2;
        if (d < best) { best = d; road = a[i]; index = a[i + 1]; }
      }
    }
    return { edge: best, road, index };
  }
  inBlock(x: number, z: number) {
    for (const t of this.level.towns) {
      const lx = x - t.x + (t.blocks[0] * BLOCK) / 2, lz = z - t.z + (t.blocks[1] * BLOCK) / 2;
      if (lx < 0 || lz < 0 || lx > t.blocks[0] * BLOCK || lz > t.blocks[1] * BLOCK) continue;
      const bx = lx % BLOCK, bz = lz % BLOCK, w = STREET_WIDTH / 2;
      if (bx > w && bx < BLOCK - w && bz > w && bz < BLOCK - w) return true;
    }
    return false;
  }
  /** What a wheel stands on. */
  ground(x: number, z: number): { y: number; surface: Surface } {
    if (this.inBlock(x, z) && this.roadAt(x, z).edge > 0.2) return { y: this.low(x, z) + KERB, surface: 'paved' };
    const m = this.mesh(x, z);
    if (this.nearRoad(x, z) < 12 && this.roadAt(x, z).edge < 0.6) { const y = this.low(x, z) + 0.065; if (y > m) return { y, surface: 'road' }; }
    return { y: m, surface: m < WATER_Y - 0.5 ? 'water' : 'loose' };
  }

  build() {
    const group = new THREE.Group(), { n, h } = this, pal = PALETTE[this.level.ground], c = [0, 1].map((i) => new THREE.Color(pal.grass[i]));
    const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, normalMap: groundNormal(), normalScale: new THREE.Vector2(0.32, 0.32) });
    const uni = { tDetail: { value: groundDetail() }, cGrassA: { value: c[0] }, cGrassB: { value: c[1] }, cRock: { value: new THREE.Color(pal.rock) }, cSand: { value: new THREE.Color(pal.sand) }, cSoil: { value: new THREE.Color(pal.soil) }, uSnow: { value: this.level.ground === 'snow' ? 1 : 0 } };
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 mixing; varying vec3 vMix; varying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMix = mixing; vW = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vMix; varying vec3 vW; uniform sampler2D tDetail; uniform vec3 cGrassA, cGrassB, cRock, cSand, cSoil; uniform float uSnow;`)
        .replace('#include <map_fragment>', `
        vec4 dNear = texture2D(tDetail, vW.xz / 7.0), dFar = texture2D(tDetail, vW.zx / 61.0), dWide = texture2D(tDetail, vW.xz / 370.0);
        float gd = dNear.r * 0.55 + dFar.r * 0.45;
        vec3 grass = mix(cGrassA, cGrassB, smoothstep(0.35, 0.65, dWide.r * 0.6 + dFar.r * 0.4)) * mix(0.55 + 0.9 * gd, 0.92 + 0.14 * gd, uSnow);
        grass = mix(grass, cSoil, smoothstep(0.56, 0.78, dFar.a * 0.5 + dWide.b * 0.5) * 0.38 * (1.0 - uSnow));
        float rk = texture2D(tDetail, vec2(vW.x + vW.z, vW.y * 2.0) / 22.0).g * 0.6 + texture2D(tDetail, vW.xz / 34.0).g * 0.4;
        vec3 rock = cRock * (0.4 + rk * 1.05);
        vec3 sand = cSand * (0.72 + dNear.b * 0.5);
        vec3 soil = cSoil * (0.6 + dNear.a * 0.75);
        float kR = smoothstep(0.35, 0.65, vMix.x + (dFar.g - 0.5) * 0.7);
        float kS = smoothstep(0.35, 0.65, vMix.y + (dNear.b - 0.5) * 0.4 + (dFar.r - 0.5) * 0.4);
        float kD = smoothstep(0.3, 0.8, vMix.z + (dNear.a - 0.5) * 0.9 + (dFar.a - 0.5) * 0.5);
        vec3 land = mix(grass, soil, kD); land = mix(land, sand, kS); land = mix(land, rock, kR);
        diffuseColor.rgb = land;`);
    };
    const chunk = 30;
    const at = (i: number, j: number) => h[clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1)];
    for (let cj = 0; cj < n - 1; cj += chunk) for (let ci = 0; ci < n - 1; ci += chunk) {
      const w = Math.min(chunk, n - 1 - ci), d = Math.min(chunk, n - 1 - cj), count = (w + 1) * (d + 1);
      const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2), mix = new Float32Array(count * 3), idx: number[] = [];
      let top = -99;
      for (let b = 0, k = 0; b <= d; b++) for (let a = 0; a <= w; a++, k++) {
        const i = ci + a, j = cj + b, x = i * CELL - this.half, z = j * CELL - this.half, y = at(i, j), gx = (at(i + 1, j) - at(i - 1, j)) / (2 * CELL), gz = (at(i, j + 1) - at(i, j - 1)) / (2 * CELL), l = Math.hypot(gx, 1, gz), near = this.near[j * n + i];
        top = Math.max(top, y);
        pos.set([x, y, z], k * 3); nor.set([-gx / l, 1 / l, -gz / l], k * 3); uv.set([x / 9, z / 9], k * 2);
        mix.set([smooth(0.42, 0.85, Math.hypot(gx, gz)), smooth(3.6, 1.4, y), 1 - smooth(1, 6, near)], k * 3);
        if (a < w && b < d) idx.push(k, k + w + 1, k + 1, k + 1, k + w + 1, k + w + 2);
      }
      if (top < -13.5) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('mixing', new THREE.BufferAttribute(mix, 3)); g.setIndex(idx);
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m);
    }
    return group;
  }
  heightTexture() {
    const t = new THREE.DataTexture(this.h, this.n, this.n, THREE.RedFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
  }
}
