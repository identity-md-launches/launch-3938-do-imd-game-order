import * as THREE from 'three';

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (lo: number, hi: number, v: number) => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
/** Frame-rate independent approach factor. */
export const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export type Rng = () => number;
export function makeRng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 974711);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise in -1..1. With a period it tiles. */
export function noise2(x: number, y: number, seed: number, period = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const w = period ? (n: number) => ((n % period) + period) % period : (n: number) => n;
  const ax = w(x0), bx = w(x0 + 1), ay = w(y0), by = w(y0 + 1);
  const top = lerp(hash(ax, ay, seed), hash(bx, ay, seed), u), low = lerp(hash(ax, by, seed), hash(bx, by, seed), u);
  return lerp(top, low, v) * 2 - 1;
}
export function fbm(x: number, y: number, seed: number, octaves: number, period = 0) {
  let sum = 0, amp = 0.5, f = 1;
  for (let i = 0; i < octaves; i++) { sum += amp * noise2(x * f, y * f, seed + i * 17, period ? period * f : 0); f *= 2; amp *= 0.5; }
  return sum;
}

type V3 = readonly [number, number, number];

/** Collects simple shapes with vertex colours into one geometry, so a whole street is one draw call. */
export class Mesher {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  private c = new THREE.Color();
  get empty() { return this.idx.length === 0; }

  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.ColorRepresentation = 0xffffff, uv: readonly number[] = [0, 0, 1, 0, 1, 1, 0, 1], shade: readonly number[] = [1, 1, 1, 1]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const base = this.pos.length / 3;
    this.c.set(color);
    [a, b, c, d].forEach((p, i) => {
      this.pos.push(p[0], p[1], p[2]); this.nor.push(nx, ny, nz); this.uv.push(uv[i * 2], uv[i * 2 + 1]);
      const s = shade[i]; this.col.push(this.c.r * s, this.c.g * s, this.c.b * s);
    });
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Box standing on y. uvScale is texture tiles per metre. */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: THREE.ColorRepresentation = 0xffffff, o: { uv?: number; rot?: number; top?: boolean; topColor?: THREE.ColorRepresentation; ao?: number; u0?: number } = {}) {
    const { uv = 0, rot = 0, top = true, ao = 1, u0 = 0 } = o, hx = sx / 2, hz = sz / 2, co = Math.cos(rot), si = Math.sin(rot);
    const P = (px: number, py: number, pz: number): V3 => [x + px * co + pz * si, y + py, z - px * si + pz * co];
    const side = (ax: number, az: number, bx: number, bz: number, w: number) => this.quad(P(ax, 0, az), P(bx, 0, bz), P(bx, sy, bz), P(ax, sy, az), color,
      uv ? [u0, 0, u0 + w * uv, 0, u0 + w * uv, sy * uv, u0, sy * uv] : undefined, [ao, ao, 1, 1]);
    side(-hx, hz, hx, hz, sx); side(hx, -hz, -hx, -hz, sx); side(hx, hz, hx, -hz, sz); side(-hx, -hz, -hx, hz, sz);
    if (top) this.quad(P(-hx, sy, hz), P(hx, sy, hz), P(hx, sy, -hz), P(-hx, sy, -hz), o.topColor ?? color, uv ? [0, 0, sx * uv, 0, sx * uv, sz * uv, 0, sz * uv] : undefined);
  }

  /** Gable roof over a box footprint, ridge along x. */
  roof(x: number, y: number, z: number, sx: number, h: number, sz: number, color: THREE.ColorRepresentation, wall: THREE.ColorRepresentation, rot = 0, uv = 0.25) {
    const co = Math.cos(rot), si = Math.sin(rot), hx = sx / 2, hz = sz / 2, o = 0.5;
    const P = (px: number, py: number, pz: number): V3 => [x + px * co + pz * si, y + py, z - px * si + pz * co];
    const drop = (h / hz) * o, u = [0, 0, sx * uv, 0, sx * uv, hz * uv * 1.3, 0, hz * uv * 1.3];
    this.quad(P(-hx - o, -drop, hz + o), P(hx + o, -drop, hz + o), P(hx + o, h, 0), P(-hx - o, h, 0), color, u);
    this.quad(P(hx + o, -drop, -hz - o), P(-hx - o, -drop, -hz - o), P(-hx - o, h, 0), P(hx + o, h, 0), color, u);
    this.quad(P(-hx - o, h, 0), P(hx + o, h, 0), P(hx + o, -drop, hz + o), P(-hx - o, -drop, hz + o), 0x4a4038, u);
    this.quad(P(hx, 0, hz), P(hx, 0, -hz), P(hx, h, 0), P(hx, h, 0), wall, [0, 0, 0, 0, 0, 0, 0, 0]);
    this.quad(P(-hx, 0, -hz), P(-hx, 0, hz), P(-hx, h, 0), P(-hx, h, 0), wall, [0, 0, 0, 0, 0, 0, 0, 0]);
  }

  /** Any three geometry, moved into place and tinted. */
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.ColorRepresentation) {
    const base = this.pos.length / 3, p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m);
    this.c.set(color);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); this.nor.push(v.x, v.y, v.z);
      this.uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0); this.col.push(this.c.r, this.c.g, this.c.b);
    }
    const ix = g.index;
    if (ix) for (let i = 0; i < ix.count; i++) this.idx.push(base + ix.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }
  cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, color: THREE.ColorRepresentation, sides = 8) {
    this.add(new THREE.CylinderGeometry(r1, r0, h, sides), new THREE.Matrix4().makeTranslation(x, y + h / 2, z), color);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
