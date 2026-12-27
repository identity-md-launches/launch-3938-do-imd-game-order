import { JOIN } from '../tools/level-rules.mjs';
import type { Terrain } from './terrain';

/** Shortest way along the roads. Nodes are the 4 m road samples; roads link where they meet. */
export class Nav {
  readonly xs: number[] = []; readonly zs: number[] = []; readonly links: number[][] = []; readonly road: number[] = []; readonly first: number[] = [];
  private grid = new Map<number, number[]>();
  constructor(t: Terrain) {
    t.roads.forEach((r, ri) => {
      const base = this.xs.length, n = r.points.length; this.first.push(base);
      r.points.forEach(([x, z], i) => { this.xs.push(x); this.zs.push(z); this.road.push(ri); this.links.push([]); const k = this.key(x, z), a = this.grid.get(k); if (a) a.push(base + i); else this.grid.set(k, [base + i]); if (i) { this.links[base + i].push(base + i - 1); this.links[base + i - 1].push(base + i); } });
      if (r.loop) { this.links[base].push(base + n - 1); this.links[base + n - 1].push(base); }
    });
    for (let i = 0; i < this.xs.length; i++) for (const j of this.around(this.xs[i], this.zs[i])) if (j > i && this.road[i] !== this.road[j] && Math.hypot(this.xs[i] - this.xs[j], this.zs[i] - this.zs[j]) < JOIN) { this.links[i].push(j); this.links[j].push(i); }
  }
  private key(x: number, z: number) { return Math.floor((x + 4000) / 24) * 4096 + Math.floor((z + 4000) / 24); }
  private around(x: number, z: number) { const out: number[] = []; for (const dx of [-24, 0, 24]) for (const dz of [-24, 0, 24]) out.push(...(this.grid.get(this.key(x + dx, z + dz)) ?? [])); return out; }
  nearest(x: number, z: number) {
    let best = 0, d = Infinity; const near = this.around(x, z), test = (i: number) => { const e = Math.hypot(this.xs[i] - x, this.zs[i] - z); if (e < d) { d = e; best = i; } };
    if (near.length) near.forEach(test); else for (let i = 0; i < this.xs.length; i++) test(i);
    return best;
  }
  route(ax: number, az: number, bx: number, bz: number): { path: number[]; length: number } {
    const from = this.nearest(ax, az), to = this.nearest(bx, bz), n = this.xs.length, cost = new Float32Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), heap: [number, number][] = [[0, from]];
    const h = (i: number) => Math.hypot(this.xs[i] - this.xs[to], this.zs[i] - this.zs[to]);
    cost[from] = 0;
    while (heap.length) {
      const [f, i] = heap[0], last = heap.pop()!;
      if (heap.length) { let k = 0; for (;;) { let c = k * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[k] = heap[c]; k = c; } heap[k] = last; }
      if (i === to) break;
      if (f > cost[i] + h(i) + 0.01) continue;
      for (const j of this.links[i]) { const c = cost[i] + Math.hypot(this.xs[i] - this.xs[j], this.zs[i] - this.zs[j]) + (this.road[i] === this.road[j] ? 0 : 3); if (c < cost[j]) { cost[j] = c; prev[j] = i; let k = heap.length; const e: [number, number] = [c + h(j), j]; heap.push(e); while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= e[0]) break; heap[k] = heap[p]; k = p; } heap[k] = e; } }
    }
    const path: number[] = []; for (let i = to; i >= 0; i = prev[i]) path.push(i); path.reverse();
    return { path, length: (Number.isFinite(cost[to]) ? cost[to] : h(from)) + Math.hypot(this.xs[to] - bx, this.zs[to] - bz) + Math.hypot(this.xs[from] - ax, this.zs[from] - az) };
  }
}
