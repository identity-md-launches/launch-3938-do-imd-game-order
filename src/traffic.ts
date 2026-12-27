import * as THREE from 'three';
import { makeCar, type CarModel, type Style } from './car';
import type { CarBody } from './physics';
import type { Terrain } from './terrain';
import type { Nav } from './nav';
import { clamp, ease, makeRng, wrapAngle, type Rng } from './util';

const PAINT = [0xd8d9d6, 0x2b2f33, 0x8b9196, 0x7a1f1c, 0x24405f, 0x3c5a49, 0xb7a27a, 0x52606b, 0xb4572a];
interface Other { m: CarModel; on: boolean; road: number; s: number; dir: 1 | -1; v: number; cruise: number; x: number; y: number; z: number; yaw: number; vx: number; vz: number; spin: number; hit: number; wait: number; pitch: number; roll: number; turn: number }

/** Everyday drivers. They keep left of nobody: right-hand lane, brake for what is ahead, turn round at dead ends. */
export class Traffic {
  readonly cars: Other[] = []; private r: Rng;
  constructor(private t: Terrain, private nav: Nav, parent: THREE.Group, max: number) {
    this.r = makeRng(t.level.seed + 99);
    for (let i = 0; i < max; i++) { const style = (['hatch', 'sedan', 'van', 'sedan', 'hatch'] as Style[])[i % 5], m = makeCar(style, PAINT[i % PAINT.length]); m.root.visible = false; parent.add(m.root); this.cars.push({ m, on: false, road: 0, s: 0, dir: 1, v: 0, cruise: 14, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, spin: 0, hit: 0, wait: 0, pitch: 0, roll: 0, turn: 0 }); }
  }
  clear() { for (const c of this.cars) { c.on = false; c.m.root.visible = false; } }

  private lane(c: Other, ahead: number): [number, number] {
    const road = this.t.roads[c.road], n = road.points.length; let i = c.s + (ahead / 4) * c.dir;
    i = road.loop ? ((i % n) + n) % n : clamp(i, 0, n - 1.001);
    const a = road.points[Math.floor(i)], b = road.points[road.loop ? (Math.floor(i) + 1) % n : Math.min(n - 1, Math.floor(i) + 1)], f = i % 1, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, fx = ((b[0] - a[0]) / l) * c.dir, fz = ((b[1] - a[1]) / l) * c.dir, off = road.width * 0.25;
    return [a[0] + (b[0] - a[0]) * f - fz * off, a[1] + (b[1] - a[1]) * f + fx * off];
  }
  private spawn(c: Other, p: CarBody, first: boolean) {
    for (let k = 0; k < 30; k++) {
      const i = Math.floor(this.r() * this.nav.xs.length), d = Math.hypot(this.nav.xs[i] - p.x, this.nav.zs[i] - p.z);
      if (d < (first ? 45 : 130) || d > 380) continue;
      const toward = (this.nav.xs[i] - p.x) * Math.sin(p.yaw) + (this.nav.zs[i] - p.z) * Math.cos(p.yaw); if (!first && toward > 0 && d < 200) continue;
      c.road = this.nav.road[i]; c.s = i - this.nav.first[c.road]; c.dir = this.r() < 0.5 ? 1 : -1; [c.x, c.z] = this.lane(c, 0);
      if (this.cars.some((o) => o !== c && o.on && Math.hypot(o.x - c.x, o.z - c.z) < 16)) continue;
      const [nx, nz] = this.lane(c, 6); c.yaw = Math.atan2(nx - c.x, nz - c.z); c.cruise = this.t.roads[c.road].street ? 9 + this.r() * 3 : 14 + this.r() * 6; c.v = c.cruise * 0.7; c.hit = c.wait = c.spin = c.roll = 0; c.y = this.t.ground(c.x, c.z).y; c.on = true; c.m.root.visible = true; return;
    }
  }
  /** Keeps `want` cars near the player. Calls back when a driver loses patience. */
  update(dt: number, p: CarBody, want: number, first: boolean, honk: (d: number) => void) {
    let live = 0;
    for (const c of this.cars) {
      if (c.on) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (d > 430 || (c.hit > 6 && d > 60) || (live >= want && d > 200)) { c.on = false; c.m.root.visible = false; } }
      if (!c.on) { if (live < want) this.spawn(c, p, first); if (!c.on) continue; }
      live++;
      if (c.hit > 0) { // sliding after a crash
        c.hit += dt; const k = Math.exp(-1.5 * dt); c.vx *= k; c.vz *= k; c.spin *= k; c.x += c.vx * dt; c.z += c.vz * dt; c.yaw += c.spin * dt; c.v = 0;
        if (c.hit > 3.2 && Math.hypot(c.x - p.x, c.z - p.z) > 7) { const i = this.nav.nearest(c.x, c.z); c.road = this.nav.road[i]; c.s = i - this.nav.first[c.road]; if (Math.hypot(this.nav.xs[i] - c.x, this.nav.zs[i] - c.z) < 12) c.hit = 0; }
      } else {
        const road = this.t.roads[c.road], n = road.points.length, look = 5 + c.v * 0.55, [tx, tz] = this.lane(c, look), miss = wrapAngle(Math.atan2(tx - c.x, tz - c.z) - c.yaw);
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), gapTo = (x: number, z: number) => { const dx = x - c.x, dz = z - c.z, f = dx * fx + dz * fz, s = Math.abs(dx * fz - dz * fx); return f > 0 && f < 9 + c.v * 1.5 && s < 2.1 ? f - 5 : Infinity; };
        let gap = gapTo(p.x, p.z), mine = gap < Infinity;
        for (const o of this.cars) if (o !== c && o.on) { const g = gapTo(o.x, o.z); if (g < gap && !(g > 0 && Math.cos(o.yaw - c.yaw) < -0.3 && o.hit === 0)) { gap = g; mine = false; } }
        const bend = clamp(1 - Math.abs(miss) * 1.1, 0.3, 1), aim = gap < Infinity ? Math.min(c.cruise * bend, Math.max(0, gap - 2) * 0.9) : c.cruise * bend;
        c.pitch += (clamp((aim - c.v) * -0.006, -0.03, 0.03) - c.pitch) * ease(5, dt); c.v += clamp(aim - c.v, -9 * dt, 3.2 * dt);
        c.m.tail.value = aim < c.v - 0.8 || c.v < 0.5 ? 2.6 : 0.4;
        if (mine && c.v < 1) { c.wait += dt; if (c.wait > 2.2) { c.wait = -3; honk(Math.hypot(c.x - p.x, c.z - p.z)); } } else if (c.wait > 0) c.wait = 0;
        const rate = clamp((c.v * 2 * Math.sin(miss)) / look, -1.4, 1.4); c.yaw += rate * dt; c.turn = clamp(rate * 0.3, -0.5, 0.5); c.roll += (rate * c.v * 0.004 - c.roll) * ease(4, dt);
        c.x += Math.sin(c.yaw) * c.v * dt; c.z += Math.cos(c.yaw) * c.v * dt; c.vx = Math.sin(c.yaw) * c.v; c.vz = Math.cos(c.yaw) * c.v;
        c.s += ((c.v * dt) / 4) * c.dir * clamp(Math.cos(miss), 0.2, 1);
        if (road.loop) c.s = ((c.s % n) + n) % n;
        else if (c.s < 1 || c.s > n - 2) { // end of the road: take any road that joins here, or turn round
          const end = this.nav.first[c.road] + (c.s < 1 ? 0 : n - 1), ways = this.nav.links[end].filter((j) => this.nav.road[j] !== c.road), j = ways[Math.floor(this.r() * ways.length)];
          if (j === undefined) { c.dir = -c.dir as 1 | -1; c.s = clamp(c.s, 1, n - 2); } else { c.road = this.nav.road[j]; const m = this.t.roads[c.road].points.length; c.s = j - this.nav.first[c.road]; c.dir = c.s < 2 ? 1 : c.s > m - 3 ? -1 : this.r() < 0.5 ? 1 : -1; if (!this.t.roads[c.road].loop) c.s = clamp(c.s, 1.01, m - 2.01); c.cruise = this.t.roads[c.road].street ? 9 + this.r() * 3 : 14 + this.r() * 6; }
        }
      }
      const g = this.t.ground(c.x, c.z).y, a = this.t.ground(c.x + Math.sin(c.yaw) * 1.3, c.z + Math.cos(c.yaw) * 1.3).y, b = this.t.ground(c.x - Math.sin(c.yaw) * 1.3, c.z - Math.cos(c.yaw) * 1.3).y;
      c.y += (g - c.y) * ease(16, dt);
      const m = c.m; m.root.position.set(c.x, c.y, c.z); m.root.rotation.set(-Math.atan2(a - b, 2.6), c.yaw, 0, 'YXZ'); m.body.rotation.set(-c.pitch, 0, c.roll);
      m.wheels.forEach((w, i) => { w.children[0].rotation.x += (c.v / m.shape.R) * dt; if (i < 2) w.rotation.y = c.turn; });
    }
  }
}
