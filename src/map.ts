import type { Nav } from './nav';
import type { Scenery } from './scenery';
import type { Terrain } from './terrain';

const S = 2; // metres per pixel of the base picture
const LAND = { meadow: ['#5d7146', '#7d8a62'], desert: ['#a5845a', '#bd9a70'], snow: ['#b9c4cf', '#dfe6ed'] };
const SEA = '#27506b', INK = '#0f1721', ROUTE = '#2f76d8', COIN = '#f2c230';

/** Round map that turns with the car. The land is drawn once per level. */
export class MiniMap {
  private base = document.createElement('canvas'); private g: CanvasRenderingContext2D; private half: number;
  constructor(private view: HTMLCanvasElement, t: Terrain, private nav: Nav, scenery: Scenery) {
    this.g = view.getContext('2d')!; this.half = t.half;
    const n = Math.ceil((t.half * 2) / S), b = this.base, g = b.getContext('2d')!, land = LAND[t.level.ground], at = (v: number) => (v + t.half) / S;
    b.width = b.height = n; g.fillStyle = SEA; g.fillRect(0, 0, n, n);
    for (let z = 0; z < n; z += 4) for (let x = 0; x < n; x += 4) { const y = t.mesh(x * S - t.half, z * S - t.half); if (y < 0) continue; g.fillStyle = y < 2 ? '#c8b487' : y > 26 ? land[1] : land[0]; g.fillRect(x, z, 4, 4); }
    g.fillStyle = '#8f8b84'; for (const w of t.level.towns) g.fillRect(at(w.x - w.blocks[0] * 32 - 6), at(w.z - w.blocks[1] * 32 - 6), (w.blocks[0] * 64 + 12) / S, (w.blocks[1] * 64 + 12) / S);
    g.fillStyle = '#5c5a57'; for (const h of scenery.houses) g.fillRect(at(h.x - h.w / 2), at(h.z - h.d / 2), h.w / S, h.d / S);
    for (const [extra, color] of [[3, '#1b222b'], [0.2, '#f4f5f6']] as const) for (const r of t.roads) {
      g.strokeStyle = color; g.lineWidth = r.width / S + extra; g.lineJoin = 'round'; g.beginPath();
      r.points.forEach(([x, z], i) => (i ? g.lineTo(at(x), at(z)) : g.moveTo(at(x), at(z)))); if (r.loop) g.closePath(); g.stroke();
    }
  }
  draw(x: number, z: number, yaw: number, path: number[], target: { x: number; z: number } | null, coins: { x: number; z: number; got: boolean }[], speed: number) {
    const g = this.g, w = this.view.width, c = w / 2, zoom = 1.75 - Math.min(speed / 60, 1) * 0.6, turn = yaw + Math.PI, at = (vx: number, vz: number) => [(vx - x) / S, (vz - z) / S] as const;
    g.save(); g.clearRect(0, 0, w, w); g.beginPath(); g.arc(c, c, c, 0, 7); g.clip(); g.fillStyle = SEA; g.fillRect(0, 0, w, w);
    g.translate(c, c * 1.25); g.save(); g.rotate(turn); g.scale(zoom, zoom); g.drawImage(this.base, -(x + this.half) / S, -(z + this.half) / S);
    if (path.length > 1) {
      g.lineJoin = g.lineCap = 'round';
      for (const [width, color] of [[8, INK], [5.5, ROUTE]] as const) { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); path.forEach((i, k) => { const p = at(this.nav.xs[i], this.nav.zs[i]); if (k) g.lineTo(...p); else g.moveTo(...p); }); if (target) g.lineTo(...at(target.x, target.z)); g.stroke(); }
    }
    g.strokeStyle = '#4b3705'; g.fillStyle = COIN; g.lineWidth = 0.8;
    for (const o of coins) if (!o.got && Math.hypot(o.x - x, o.z - z) < 260) { g.beginPath(); g.arc(...at(o.x, o.z), 2.1, 0, 7); g.fill(); g.stroke(); }
    g.restore();
    if (target) { // kept on the rim when it is far away
      const [dx, dz] = at(target.x, target.z), cy = c * 0.25, rim = c - 20; let u = (dx * Math.cos(turn) - dz * Math.sin(turn)) * zoom, v = (dx * Math.sin(turn) + dz * Math.cos(turn)) * zoom; const l = Math.hypot(u, v + cy);
      if (l > rim) { u *= rim / l; v = ((v + cy) * rim) / l - cy; }
      g.fillStyle = ROUTE; g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.beginPath(); g.arc(u, v, 13, 0, 7); g.fill(); g.stroke();
    }
    g.fillStyle = '#ffffff'; g.strokeStyle = INK; g.lineWidth = 4; g.beginPath(); g.moveTo(0, -17); g.lineTo(12, 13); g.lineTo(0, 7); g.lineTo(-12, 13); g.closePath(); g.stroke(); g.fill();
    g.restore();
  }
}
