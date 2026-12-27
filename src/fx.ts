import * as THREE from 'three';
import { softDot } from './textures';

const MAX = 420;
/** Dust, smoke, sparks and spray in one draw call. */
export class Puffs {
  private p = Array.from({ length: MAX }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 1, grow: 0, r: 1, g: 1, b: 1, a: 1, fall: 0 })); private next = 0; private g = new THREE.BufferGeometry(); readonly mesh: THREE.Points; private c = new THREE.Color();
  constructor() {
    this.g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3)); this.g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(MAX * 4), 4)); this.g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(MAX), 1));
    this.mesh = new THREE.Points(this.g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { map: { value: softDot() }, h: { value: 600 } }, vertexShader: 'attribute vec4 tint; attribute float size; varying vec4 vT; uniform float h; void main(){ vT = tint; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = min(size * h / max(-m.z, 0.5), 300.0); }', fragmentShader: 'varying vec4 vT; uniform sampler2D map; void main(){ float a = texture2D(map, gl_PointCoord).a * vT.a; if (a < 0.004) discard; gl_FragColor = vec4(vT.rgb, a); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }' }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  add(x: number, y: number, z: number, o: { v?: [number, number, number]; spread?: number; life?: number; size?: number; grow?: number; color?: number; a?: number; fall?: number }) {
    const q = this.p[this.next]; this.next = (this.next + 1) % MAX; const s = o.spread ?? 0, j = () => (Math.random() - 0.5) * s; this.c.set(o.color ?? 0xffffff);
    Object.assign(q, { x, y, z, vx: (o.v?.[0] ?? 0) + j(), vy: (o.v?.[1] ?? 0) + j(), vz: (o.v?.[2] ?? 0) + j(), life: o.life ?? 1, max: o.life ?? 1, size: o.size ?? 1, grow: o.grow ?? 0, r: this.c.r, g: this.c.g, b: this.c.b, a: o.a ?? 1, fall: o.fall ?? 0 });
  }
  update(dt: number, height: number) {
    const pos = this.g.attributes.position as THREE.BufferAttribute, tint = this.g.attributes.tint as THREE.BufferAttribute, size = this.g.attributes.size as THREE.BufferAttribute;
    (this.mesh.material as THREE.ShaderMaterial).uniforms.h.value = height;
    this.p.forEach((q, i) => { if (q.life > 0) { q.life -= dt; q.vy -= q.fall * dt; const k = Math.exp(-1.2 * dt); q.vx *= k; q.vz *= k; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.size += q.grow * dt; } const t = Math.max(0, q.life / q.max); pos.setXYZ(i, q.x, q.y, q.z); tint.setXYZW(i, q.r, q.g, q.b, q.a * t * Math.min(1, (1 - t) * 8 + 0.3)); size.setX(i, t > 0 ? q.size : 0); });
    pos.needsUpdate = tint.needsUpdate = size.needsUpdate = true;
  }
}

const MARKS = 700;
/** Tyre marks: a ring of flat quads. */
export class Marks {
  private pos = new Float32Array(MARKS * 12); private col = new Float32Array(MARKS * 16); private n = 0; private last: (number[] | null)[] = [null, null, null, null]; private g = new THREE.BufferGeometry(); readonly mesh: THREE.Mesh;
  constructor() {
    const idx: number[] = []; for (let i = 0; i < MARKS; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    this.g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); this.g.setAttribute('color', new THREE.BufferAttribute(this.col, 4)); this.g.setIndex(idx);
    this.mesh = new THREE.Mesh(this.g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 })); this.mesh.frustumCulled = false;
  }
  lay(wheel: number, x: number, y: number, z: number, dx: number, dz: number, a: number) {
    if (a <= 0.02) { this.last[wheel] = null; return; }
    const w = 0.11, l = Math.hypot(dx, dz) || 1, now = [x - (dz / l) * w, y, z + (dx / l) * w, x + (dz / l) * w, y, z - (dx / l) * w, a], old = this.last[wheel];
    if (old && Math.hypot(old[0] - now[0], old[2] - now[2]) < 0.35) return;
    if (old && Math.hypot(old[0] - now[0], old[2] - now[2]) < 4) { const i = this.n; this.n = (this.n + 1) % MARKS; this.pos.set([...old.slice(0, 6), ...now.slice(0, 6)], i * 12); [old[6], old[6], a, a].forEach((v, k) => this.col.set([0.018, 0.017, 0.017, v * 0.62], i * 16 + k * 4)); this.g.attributes.position.needsUpdate = this.g.attributes.color.needsUpdate = true; }
    this.last[wheel] = now;
  }
  clear() { this.col.fill(0); this.g.attributes.color.needsUpdate = true; this.last.fill(null); }
}

/** Rain or snow in a box that moves with the camera. */
export class Weather {
  readonly mesh: THREE.LineSegments | THREE.Points; private u = { t: { value: 0 }, eye: { value: new THREE.Vector3() }, v: { value: new THREE.Vector3() } };
  constructor(snow: boolean, count: number) {
    const g = new THREE.BufferGeometry(), a: number[] = [], e: number[] = []; for (let i = 0; i < count; i++) { const p = [Math.random() * 40, Math.random() * 24, Math.random() * 40]; a.push(...p); e.push(0); if (!snow) { a.push(...p); e.push(1); } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.setAttribute('end', new THREE.Float32BufferAttribute(e, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...this.u, map: { value: softDot() } }, vertexShader: `attribute float end; uniform float t; uniform vec3 eye, v; varying float vA; void main(){ vec3 p = position; ${snow ? 'p.x += sin(t * 0.8 + position.y) * 0.8; p.y -= t * 2.4;' : 'p.y -= t * 19.0;'} vec3 b = vec3(40.0, 24.0, 40.0); p = mod(p - eye, b) - b * 0.5 + eye; ${snow ? '' : 'p += end * (vec3(0.0, 0.62, 0.0) + v * 0.022);'} vec4 q = viewMatrix * vec4(p, 1.0); vA = smoothstep(20.0, 6.0, -q.z) * smoothstep(0.5, 2.5, -q.z); gl_Position = projectionMatrix * q; gl_PointSize = 90.0 / max(-q.z, 1.0); }`, fragmentShader: snow ? 'uniform sampler2D map; varying float vA; void main(){ gl_FragColor = vec4(vec3(0.95), texture2D(map, gl_PointCoord).a * vA * 0.85); }' : 'varying float vA; void main(){ gl_FragColor = vec4(0.72, 0.78, 0.84, vA * 0.26); }' });
    this.mesh = snow ? new THREE.Points(g, m) : new THREE.LineSegments(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }
  update(t: number, eye: THREE.Vector3, vx: number, vz: number) { this.u.t.value = t; this.u.eye.value.copy(eye); this.u.v.value.set(vx, 0, vz); }
}
