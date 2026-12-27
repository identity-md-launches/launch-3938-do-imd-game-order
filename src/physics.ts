import type { Surface } from './terrain';
import { clamp, ease } from './util';

export interface Drive { throttle: number; brake: number; steer: number; hand: boolean }
const G = 9.81, LF = 1.36, LR = 1.32, BASE = LF + LR, HALF = 0.8, REST = 0.2, SPRING = 24, DAMP = 3.1;

/**
 * A car with four springs for heave, pitch and roll, and one tyre curve per axle for grip.
 * Yaw 0 looks along +z and grows to the left. Velocities are in metres per second.
 */
export class CarBody {
  x = 0; y = 0; z = 0; yaw = 0; pitch = 0; roll = 0;
  vx = 0; vy = 0; vz = 0; spin = 0; pitchV = 0; rollV = 0;
  steer = 0; gear = 1; rpm = 0.2; slide = 0; contacts = 4; surface: Surface = 'road'; travel = [0, 0, 0, 0]; turn = [0, 0]; landed = 0; air = 0;
  constructor(private ground: (x: number, z: number) => { y: number; surface: Surface }, readonly R: number) {}

  get forward() { return this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw); }
  get speed() { return Math.hypot(this.vx, this.vz); }
  place(x: number, z: number, yaw: number) {
    Object.assign(this, { x, z, yaw, y: this.ground(x, z).y, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, spin: 0, pitchV: 0, rollV: 0, steer: 0, gear: 1, rpm: 0.2, slide: 0, contacts: 4, air: 0 });
  }

  step(dt: number, d: Drive) {
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), vf = this.vx * sin + this.vz * cos, vl = this.vx * cos - this.vz * sin, fast = Math.abs(vf);
    // Springs.
    let lift = 0, tp = 0, tr = 0, hits = 0, loose = 0, gx = 0, gz = 0; this.landed = 0;
    const hs: number[] = [];
    for (let i = 0; i < 4; i++) {
      const lx = i % 2 === 0 ? HALF : -HALF, lz = i < 2 ? LF : -LR, wx = this.x + cos * lx + sin * lz, wz = this.z - sin * lx + cos * lz, g = this.ground(wx, wz);
      hs.push(g.y);
      const rest = SPRUNG, body = this.y + lz * Math.sin(this.pitch) + lx * Math.sin(this.roll), squash = g.y + rest - body, rate = -(this.vy + lz * this.pitchV + lx * this.rollV);
      this.travel[i] = clamp(squash, -REST * 0.6, REST * 0.55);
      if (squash <= -0.0) continue;
      hits++; if (g.surface === 'loose' || g.surface === 'water') loose++;
      if (rate > 3) this.landed = Math.max(this.landed, rate);
      const f = Math.max(0, SPRING * squash + (squash > 0.22 ? (squash - 0.22) * 160 : 0) + DAMP * rate * (squash > 0.22 ? 1.8 : 1));
      lift += f; tp += f * lz; tr += f * lx;
    }
    gx = ((hs[0] + hs[1]) - (hs[2] + hs[3])) / 2 / BASE; gz = ((hs[0] + hs[2]) - (hs[1] + hs[3])) / 2 / (HALF * 2);
    this.contacts = hits; this.surface = loose >= 2 ? 'loose' : 'road'; this.air = hits ? 0 : this.air + dt;
    const hold = hits / 4, grip = this.surface === 'loose' ? 0.78 : 1.18;

    // Steering reaches the angle of best grip and no further; a slide is met with some counter steer.
    const limit = Math.min(0.56, 31 / Math.max(vf * vf, 1) + 0.135), slipR = fast > 2 ? Math.atan2(vl - LR * this.spin, fast) : 0;
    const want = -d.steer * limit + (fast > 6 && vf > 0 ? clamp(slipR * 0.55, -0.3, 0.3) : 0);
    this.steer += (want - this.steer) * ease(d.steer === 0 ? 11 : 8, dt);

    // Engine and brakes.
    let push = 0; const power = this.surface === 'loose' ? 92 : 128;
    const reverse = d.brake > 0 && vf < 0.6 && d.throttle === 0;
    if (d.throttle > 0) push += vf < -0.5 ? 9 * d.throttle : d.throttle * Math.min(7.6, power / Math.max(fast, 1));
    if (reverse) push -= d.brake * Math.max(0, 5 * (1 - fast / 11)); else if (d.brake > 0) push -= Math.sign(vf) * d.brake * 10.5 * Math.min(1, fast);
    if (d.hand) push -= Math.sign(vf) * 4.2 * Math.min(1, fast);
    push = clamp(push, -grip * G * 0.98, grip * G * 0.9);
    const drag = Math.sign(vf) * (fast * fast * 0.0011 + (this.surface === 'loose' ? 0.5 + fast * 0.05 : 0.12) * Math.min(1, fast) + (d.throttle === 0 ? 0.55 * Math.min(1, fast) : 0));
    let ax = push * hold - drag;

    // Tyres.
    const curve = (s: number, b: number) => Math.sin(1.45 * Math.atan(b * s));
    const slipF = Math.atan2(vl + LF * this.spin, Math.max(fast, 2.5)) - this.steer * (vf < 0 ? -1 : 1), used = clamp(Math.abs(push) / (grip * G), 0, 0.92), rearGrip = (d.hand ? 0.5 : 1.14) * Math.sqrt(1 - used * used * (d.hand ? 0.2 : 0.55));
    const load = G / 2, fF = -curve(slipF, 9.5) * grip * load * hold, fR = -curve(Math.atan2(vl - LR * this.spin, Math.max(fast, 2.5)), 11) * grip * rearGrip * load * hold;
    let ay = fF * Math.cos(this.steer) + fR, turn = (LF * fF * Math.cos(this.steer) - LR * fR) / 1.75;
    // Stability help: the tail comes back once it steps out too far, and the car never turns faster than its grip allows.
    const loose1 = Math.sign(slipR) * Math.max(0, Math.abs(slipR) - (d.hand ? 0.5 : 0.1)), most = (grip * G * 1.15) / Math.max(fast, 6);
    if (vf > 5 && hits) { turn += loose1 * 13; if (!d.hand && Math.abs(this.spin) > most) turn -= (this.spin - Math.sign(this.spin) * most) * 9; }
    this.slide = hold * clamp((Math.abs(slipR) - 0.13) * 3.2 + (used > 0.85 && d.brake > 0.8 && fast > 12 ? 0.35 : 0), 0, 1);
    if (hits) { ax -= G * gx * 0.92; ay -= G * gz * 0.5 * smoothStop(fast); }
    const calm = clamp((fast - 1) / 4, 0, 1); // below walking pace the car simply follows its wheels
    this.spin += turn * dt * calm; this.spin *= Math.exp(-(0.55 + (hits ? 0 : 0.8)) * dt);
    let nf = vf + (ax + this.spin * vl * 0) * dt, nl = vl + ay * dt * calm;
    if (calm < 1 && hits) { const k = ease(14 * (1 - calm), dt); this.spin += ((vf * Math.tan(this.steer)) / BASE - this.spin) * k; nl += (0 - nl) * k; if (fast < 0.3 && d.throttle === 0 && d.brake === 0) nf *= Math.exp(-6 * dt); }
    this.vx = nf * sin + nl * cos; this.vz = nf * cos - nl * sin;

    // Body motion.
    this.vy += (lift - G) * dt; this.pitchV += (tp / 1.7 + (hits ? ax * 0.2 : 0)) * dt; this.rollV += (tr / 0.62 - (hits ? ay * 0.55 : 0)) * dt;
    if (!hits) { this.pitchV += (-0.12 - this.pitch) * 0.9 * dt; this.rollV -= this.roll * 1.5 * dt; }
    this.pitchV *= Math.exp(-1.2 * dt); this.rollV *= Math.exp(-2.2 * dt);
    this.pitch = clamp(this.pitch + this.pitchV * dt, -0.7, 0.7); this.roll = clamp(this.roll + this.rollV * dt, -0.6, 0.6);
    this.yaw += this.spin * dt; this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
    const floor = Math.min(...hs) - 0.05; if (this.y < floor) { this.y = floor; this.vy = Math.max(0, this.vy); }

    for (const a of [0, 1]) this.turn[a] += ((a === 1 && d.hand ? 0 : a === 1 && d.throttle > 0.5 && fast < 6 && this.surface === 'loose' ? vf + 7 : vf) / this.R) * dt;
    // Gears exist for the engine note.
    const top = [0, 13, 23, 34, 45, 62], g = this.gear;
    if (fast > top[g] * 0.97 && g < 5) this.gear++; else if (g > 1 && fast < top[g - 1] * 0.72) this.gear--;
    const lo = this.gear === 1 ? 0 : top[this.gear - 1] * 0.45, rev = clamp((fast - lo) / (top[this.gear] - lo), 0, 1) * 0.8 + 0.2 + (hits ? 0 : d.throttle * 0.15);
    this.rpm += (rev - this.rpm) * ease(9, dt);
  }

  /** Pushes the car out of an obstacle along (nx, nz) at arm o along the car. Returns the impact speed. */
  bump(nx: number, nz: number, depth: number, o: number, bounce = 0.22, ovx = 0, ovz = 0, share = 1) {
    this.x += nx * depth * share; this.z += nz * depth * share;
    const rx = Math.sin(this.yaw) * o, rz = Math.cos(this.yaw) * o, px = this.vx + this.spin * rz - ovx, pz = this.vz - this.spin * rx - ovz, vn = px * nx + pz * nz;
    if (vn >= 0) return 0;
    const arm = rz * nx - rx * nz, j = (-(1 + bounce) * vn * share) / (1 + (arm * arm) / 1.75);
    this.vx += nx * j; this.vz += nz * j; this.spin += (arm * j) / 1.75 * 0.75;
    const tx = -nz, tz = nx, vt = px * tx + pz * tz, k = clamp(vt, -0.16 * j, 0.16 * j); this.vx -= tx * k; this.vz -= tz * k;
    return -vn;
  }
}
const SPRUNG = G / 4 / SPRING; // springs settle with the origin on the ground
const smoothStop = (v: number) => clamp(v / 4, 0, 1);
