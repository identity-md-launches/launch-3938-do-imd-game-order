import * as THREE from 'three';
import type { Level } from '../tools/level-rules.mjs';
import type { Sound } from './audio';
import { headGlow, makeCar, type CarModel } from './car';
import { earn } from './earn';
import { Marks, Puffs, Weather } from './fx';
import type { Input } from './input';
import { MiniMap } from './map';
import { Nav } from './nav';
import { CarBody, type Drive } from './physics';
import { Scenery, type Quality } from './scenery';
import { Sky } from './sky';
import { Terrain } from './terrain';
import { beamFade, pinPicture, setAnisotropy } from './textures';
import { Traffic } from './traffic';
import { Mesher, clamp, ease, lerp, wrapAngle } from './util';

export interface Hud {
  time(s: number): void; coins(n: number, pop: boolean): void; tasks(n: number, of: number): void; job(what: string, where: string): void;
  dash(kmh: number, health: number): void; points(n: number): void; toast(text: string, ms?: number): void; flash(on: boolean): void; over(r: Result): void; map: HTMLCanvasElement;
}
export interface Result { won: boolean; title: string; why: string; score: number; coins: number; coinsOf: number; tasks: number; tasksOf: number; clean: number; time: number }
interface Coin { x: number; y: number; z: number; got: boolean }

const BAY = 7.5, SLOW = 30 / 3.6, STEP = 1 / 120;
/** Seconds that carry over to the next delivery. The rest turns into points, so late legs stay tense. */
const SPARE = 40;
const freshRound = () => ({ time: 12, job: 0, carrying: false, coins: 0, tasks: 0, health: 100, clean: 0, hurt: false, score: 0, chain: 0, chainT: 0, ticked: 99, hint: 0 });

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.4, 6000);
  private scene = new THREE.Scene();
  private quality: Quality;
  private maxPixels: number;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)');

  // The current world.
  level?: Level;
  terrain!: Terrain; sky!: Sky; scenery!: Scenery; nav!: Nav; traffic!: Traffic; car!: CarBody;
  private map!: MiniMap; private model!: CarModel; private puffs!: Puffs; private marks!: Marks; private weather?: Weather;
  coins: Coin[] = [];
  private coinMesh!: THREE.InstancedMesh; private bay = new THREE.Group(); private bayRing!: THREE.Mesh; private bayParcel!: THREE.Mesh; private roofParcel!: THREE.Mesh; private chevrons!: THREE.InstancedMesh;

  // The current round.
  mode: 'menu' | 'play' | 'over' = 'menu';
  paused = false;
  round = freshRound();
  target: { x: number; z: number; name: string } | null = null;
  path: number[] = [];
  private safe = { x: 0, z: 0 }; private drowned = 0; private bumpT = 0; private begun = 0;

  // Timers and camera.
  private t = 0; private left = 0; private routeAt = 0; private mapAt = 0; private slow = 0.016; private quick = 0;
  private cameraKind = 0; private camYaw = 0; private camPos = new THREE.Vector3(); private look = new THREE.Vector3(); private shake = 0;
  fixedQuality = false;

  constructor(stage: HTMLCanvasElement, private input: Input, private sound: Sound, private hud: Hud) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: true, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping;
    setAnisotropy(Math.min(8, r.capabilities.getMaxAnisotropy()));
    const small = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4;
    this.quality = small ? { trees: 0.55, grass: 900, shadow: 1024, pixels: 1.35, traffic: 0.8 } : { trees: 1, grass: 3200, shadow: 2048, pixels: 1.75, traffic: 1 };
    this.maxPixels = this.quality.pixels; r.setPixelRatio(Math.min(devicePixelRatio, this.maxPixels));
    addEventListener('resize', () => this.resize()); this.resize();
  }
  private resize() {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** Builds the world of a level and shows it behind the menu. */
  load(level: Level) {
    this.unload(); this.level = level;
    const scene = this.scene, t = (this.terrain = new Terrain(level));
    this.sky = new Sky(this.renderer, scene, t, this.quality.shadow);
    scene.add(t.build());
    this.scenery = new Scenery(t, this.quality); scene.add(this.scenery.group);
    this.nav = new Nav(t);
    this.traffic = new Traffic(t, this.nav, this.scenery.group, Math.round(level.traffic.last * this.quality.traffic));
    this.map = new MiniMap(this.hud.map, t, this.nav, this.scenery);
    this.car = new CarBody((x, z) => t.ground(x, z), 0.345);
    this.model = makeCar('player', level.paint, true); scene.add(this.model.root);
    const dark = level.sky === 'night' || level.sky === 'storm'; headGlow.value = dark ? 3 : 0.5;
    if (dark) { const l = new THREE.SpotLight(0xffefd2, level.sky === 'night' ? 620 : 160, 95, 0.52, 0.65, 1.5); l.position.set(0, 1.1, 1.6); l.target.position.set(0, -0.6, 22); this.model.root.add(l, l.target); }
    this.puffs = new Puffs(); this.marks = new Marks(); scene.add(this.puffs.mesh, this.marks.mesh);
    if (level.sky === 'storm') { this.weather = new Weather(level.ground === 'snow', this.quality.trees < 1 ? 900 : 2200); scene.add(this.weather.mesh); }
    this.makeCoins(); this.makeBay(); this.home(); this.showBay(false);
    this.renderer.compile(scene, this.camera); this.mode = 'menu';
  }
  private unload() {
    if (!this.level) return;
    this.sky.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.scene.clear(); this.weather = undefined; this.bay = new THREE.Group();
  }
  private home() {
    const s = this.level!.start, r = this.terrain.roads[s.road], n = r.points.length, i = Math.min(Math.floor(s.at * n), n - 2), a = r.points[i], b = r.points[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, fx = (b[0] - a[0]) / l, fz = (b[1] - a[1]) / l;
    this.car.place(a[0] - fz * r.width * 0.25, a[1] + fx * r.width * 0.25, Math.atan2(fx, fz)); this.safe = { x: this.car.x, z: this.car.z };
  }

  private makeCoins() {
    this.coins = [];
    const put = (x: number, z: number) => this.coins.push({ x, z, y: Math.max(this.terrain.ground(x, z).y, 0) + 0.95, got: false });
    for (const c of this.level!.coins) {
      if ('road' in c) {
        const r = this.terrain.roads[c.road], n = r.points.length, off = { left: 0.25, middle: 0, right: -0.25 }[c.lane] * r.width, start = Math.floor(c.at * (n - 1));
        for (let k = 0; k < c.count; k++) {
          let i = start + k * 2; i = r.loop ? i % n : clamp(i > n - 2 ? start - (i - (n - 2)) : i, 0, n - 2);
          const a = r.points[i], b = r.points[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          put(a[0] + ((b[1] - a[1]) / l) * off, a[1] - ((b[0] - a[0]) / l) * off);
        }
      } else for (let k = 0; k < c.count; k++) { const a = (k / c.count) * Math.PI * 2; put(c.x + Math.cos(a) * c.radius, c.z + Math.sin(a) * c.radius); }
    }
    const m = new Mesher(), star = new THREE.Shape();
    m.add(new THREE.CylinderGeometry(0.62, 0.62, 0.1, 32), new THREE.Matrix4().makeRotationX(Math.PI / 2), 0xf0b51e);
    m.add(new THREE.TorusGeometry(0.6, 0.075, 10, 32), new THREE.Matrix4(), 0xffd34d);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, q = i % 2 ? 0.17 : 0.38; if (i) star.lineTo(Math.cos(a) * q, Math.sin(a) * q); else star.moveTo(Math.cos(a) * q, Math.sin(a) * q); }
    m.add(new THREE.ExtrudeGeometry(star, { depth: 0.16, bevelEnabled: false }), new THREE.Matrix4().makeTranslation(0, 0, -0.08), 0xffe58a);
    this.coinMesh = new THREE.InstancedMesh(m.build(), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.24, emissive: 0xd98a00, emissiveIntensity: 0.42 }), Math.max(1, this.coins.length));
    this.coinMesh.castShadow = true; this.coinMesh.frustumCulled = false; this.scene.add(this.coinMesh);
  }
  private makeBay() {
    const fade = beamFade();
    const glow = (o: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial({ color: 0x3f8cff, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, ...o });
    const flat = { polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 };
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(BAY, BAY, 5, 48, 1, true), glow({ map: fade, opacity: 0.6 })); wall.position.y = 2.4;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 130, 20, 1, true), glow({ map: fade, opacity: 0.75 })); beam.position.y = 65;
    const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: pinPicture(), sizeAttenuation: false, depthTest: false, depthWrite: false, fog: false, toneMapped: false })); pin.scale.set(0.044, 0.055, 1); pin.center.set(0.5, 0); pin.position.y = 6.5; pin.renderOrder = 9;
    this.bayRing = new THREE.Mesh(new THREE.BufferGeometry(), glow({ opacity: 0.9, ...flat }));
    const box = new Mesher(); box.box(0, 0, 0, 0.9, 0.55, 0.75, 0xb98a56, { ao: 0.8 }); box.box(0, 0.003, 0, 0.16, 0.556, 0.756, 0xe2cfa6); box.box(0, 0.003, 0, 0.906, 0.556, 0.14, 0x2f76d8);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), g = box.build();
    this.bayParcel = new THREE.Mesh(g, mat); this.bayParcel.scale.setScalar(2.2);
    this.roofParcel = new THREE.Mesh(g, mat); this.roofParcel.position.set(0, 1.41, -0.3); this.model.body.add(this.roofParcel);
    this.bayParcel.castShadow = this.roofParcel.castShadow = true;
    this.bay.add(wall, beam, pin, this.bayParcel);
    const c = new Mesher(); for (const s of [-1, 1]) c.quad([s * 1.35, 0, -1.9], [s * 1.35, 0, -0.5], [0, 0, 1.9], [0, 0, 0.5]);
    this.chevrons = new THREE.InstancedMesh(c.build(), glow({ opacity: 0.8, ...flat }), 7); this.chevrons.frustumCulled = false;
    this.scene.add(this.bay, this.bayRing, this.chevrons);
  }
  private showBay(on: boolean) { this.bay.visible = this.bayRing.visible = this.chevrons.visible = on; this.roofParcel.visible = on && this.round.carrying; this.bayParcel.visible = on && !this.round.carrying; }
  private setBay(x: number, z: number) {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      for (const r of [BAY - 0.45, BAY]) { const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; pos.push(px, this.terrain.ground(px, pz).y + 0.1, pz); }
      if (i < 64) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = this.bayRing.geometry; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeBoundingSphere();
    this.bay.position.set(x, this.terrain.ground(x, z).y, z);
  }

  start() {
    this.paused = false; this.mode = 'play'; this.home(); this.traffic.clear(); this.scenery.props.reset(); this.marks.clear();
    this.coins.forEach((c) => (c.got = false)); this.round = freshRound(); this.camYaw = this.car.yaw; this.drowned = this.left = 0; this.begun = this.t;
    this.input.release(); this.input.active = true;
    this.hud.coins(0, false); this.hud.tasks(0, this.level!.deliveries.length); this.aim(); this.follow(1);
    earn.start(); this.hud.toast('Follow the blue arrows to the first parcel', 3200);
  }
  /** Points at the next stop and adds the time that leg deserves. */
  private aim() {
    const l = this.level!, r = this.round, d = l.deliveries[r.job], p = l.places.find((q) => q.id === (r.carrying ? d.to : d.from))!, n = l.deliveries.length;
    const pace = lerp(l.pace.first, l.pace.last, n > 1 ? r.job / (n - 1) : 0) / 3.6, way = this.nav.route(this.car.x, this.car.z, p.x, p.z);
    this.target = { x: p.x, z: p.z, name: p.name }; this.path = way.path; r.time += way.length / pace + 6;
    this.setBay(p.x, p.z); this.showBay(true); this.routeAt = 0;
  }
  private arrive() {
    const r = this.round, all = this.level!.deliveries, item = all[r.job].item;
    for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283; this.puffs.add(this.car.x + Math.cos(a) * 2, this.car.y + 0.6, this.car.z + Math.sin(a) * 2, { v: [Math.cos(a) * 5, 3 + Math.random() * 3, Math.sin(a) * 5], life: 0.9, size: 0.5, color: r.carrying ? 0xffd34d : 0x6aa8ff, a: 0.9, fall: 7 }); }
    if (!r.carrying) { r.carrying = true; r.hurt = false; this.sound.load(); this.aim(); this.hud.toast(`${item} loaded. Take it to ${this.target!.name}.`, 2600); return; }
    const clean = !r.hurt; r.carrying = false; r.tasks++; r.job++; r.score += 1000;
    if (clean) { r.clean++; r.score += 500; }
    r.health = Math.min(100, r.health + 20); this.sound.task(); earn.task(); this.hud.tasks(r.tasks, all.length);
    if (r.job >= all.length) { r.score += Math.floor(r.time) * 10; this.finish(true, 'All parcels delivered', 'Every parcel reached its door in time.'); return; }
    if (r.time > SPARE) { r.score += Math.floor(r.time - SPARE) * 10; r.time = SPARE; }
    this.aim(); this.hud.toast(`Delivery ${r.tasks} done${clean ? ' without a scratch' : ''}. Car repaired a little.`, 2800);
  }
  private finish(won: boolean, title: string, why: string) {
    if (this.mode !== 'play') return;
    const r = this.round; this.mode = 'over'; this.input.active = false; this.input.release(); this.sound.end(won); this.sound.engine(false); earn.end(); this.showBay(false);
    this.hud.over({ won, title, why, score: r.score, coins: r.coins, coinsOf: this.coins.length, tasks: r.tasks, tasksOf: this.level!.deliveries.length, clean: r.clean, time: Math.max(0, Math.floor(r.time)) });
  }
  leave() {
    earn.end(); this.mode = 'menu'; this.paused = false; this.input.active = false; this.input.release(); this.sound.engine(false); this.target = null;
    this.showBay(false); this.traffic.clear(); this.scenery.props.reset(); this.coins.forEach((c) => (c.got = false)); this.home();
  }
  pause(on: boolean) { if (this.mode !== 'play') return; this.paused = on; this.input.release(); if (on) this.sound.engine(false); }
  nextCamera() { this.cameraKind = (this.cameraKind + 1) % 3; }
  /** Puts the car back on the nearest road. */
  recover(cost: number, text: string) {
    if (this.mode !== 'play') return;
    const c = this.car, nav = this.nav, at = this.drowned ? this.safe : c, i = nav.nearest(at.x, at.z), j = nav.links[i].filter((k) => nav.road[k] === nav.road[i]).pop()!;
    let yaw = Math.atan2(nav.xs[j] - nav.xs[i], nav.zs[j] - nav.zs[i]); if (Math.cos(yaw - c.yaw) < 0) yaw += Math.PI;
    const w = this.terrain.roads[nav.road[i]].width * 0.25;
    c.place(nav.xs[i] - Math.cos(yaw) * w, nav.zs[i] + Math.sin(yaw) * w, yaw); this.camYaw = yaw; this.follow(1); this.drowned = 0; this.routeAt = 0;
    this.round.time = Math.max(3, this.round.time - cost); this.hud.flash(true); setTimeout(() => this.hud.flash(false), 120); this.hud.toast(text, 1800);
  }

  private hurt(speed: number, soft = 1) {
    if (speed < 3.2) return;
    if (this.t - this.bumpT > 0.12) this.sound.crash(speed); this.bumpT = this.t; this.shake = Math.max(this.shake, clamp(speed / 18, 0.1, 1));
    const loss = Math.max(0, speed - 4.5) * 1.9 * soft, r = this.round, c = this.car; if (loss < 1) return;
    r.health -= loss; r.hurt = true;
    for (let i = 0; i < Math.min(18, 4 + speed); i++) this.puffs.add(c.x + Math.sin(c.yaw) * 1.8, c.y + 0.6, c.z + Math.cos(c.yaw) * 1.8, { v: [c.vx * 0.3, 2, c.vz * 0.3], spread: 8, life: 0.45, size: 0.14, color: 0xffc36a, fall: 12 });
    if (r.health <= 0) { r.health = 0; this.finish(false, 'Car wrecked', 'Slow down for bends and traffic. Each delivery repairs the car a little.'); }
  }
  private collide() {
    const c = this.car, sin = Math.sin(c.yaw), cos = Math.cos(c.yaw), RAD = 0.93;
    for (const o of [1.32, 0, -1.32]) {
      const x = c.x + sin * o, z = c.z + cos * o;
      for (const s of this.scenery.solids.near(x, z)) {
        let nx = x - s.x, nz = z - s.z, depth: number;
        if (s.r) { const l = Math.hypot(nx, nz) || 1e-3; depth = s.r + RAD - l; nx /= l; nz /= l; } else {
          const dx = nx, dz = nz; nx = dx - clamp(dx, -s.hx, s.hx); nz = dz - clamp(dz, -s.hz, s.hz); const l = Math.hypot(nx, nz);
          if (l > 1e-4) { depth = RAD - l; nx /= l; nz /= l; } else { const ex = s.hx - Math.abs(dx), ez = s.hz - Math.abs(dz), side = ex < ez; nx = side ? Math.sign(dx) || 1 : 0; nz = side ? 0 : Math.sign(dz) || 1; depth = RAD + Math.min(ex, ez); }
        }
        if (depth > 0) this.hurt(c.bump(nx, nz, depth, o));
      }
      const hit = this.scenery.props.hit(x, z, RAD, c.vx, c.vz);
      if (hit.mass) { const k = 1 - Math.min(0.45, hit.mass * 0.3); c.vx *= k; c.vz *= k; this.sound.knock(); if (hit.mass > 0.3 && c.speed > 12) this.shake = Math.max(this.shake, 0.3); }
      for (const q of this.traffic.cars) if (q.on && Math.hypot(q.x - x, q.z - z) < 5) for (const p of [1.3, 0, -1.3]) {
        const dx = x - q.x - Math.sin(q.yaw) * p, dz = z - q.z - Math.cos(q.yaw) * p, l = Math.hypot(dx, dz) || 1e-3, depth = RAD * 2 - 0.05 - l; if (depth <= 0) continue;
        const nx = dx / l, nz = dz / l, v = c.bump(nx, nz, depth, o, 0.2, q.vx, q.vz, 0.55);
        q.x -= nx * depth * 0.45; q.z -= nz * depth * 0.45; if (v <= 0) continue;
        q.vx -= nx * v * 0.6; q.vz -= nz * v * 0.6;
        if (v > 2) { q.spin += (nx * Math.cos(q.yaw) - nz * Math.sin(q.yaw)) * p * v * 0.12; q.hit = Math.max(q.hit, 0.01); }
        this.hurt(v, 0.8);
      }
    }
  }

  private play(dt: number) {
    const c = this.car, r = this.round, l = this.level!, d = this.input.read(dt);
    this.left = Math.min(this.left + dt, 0.12);
    while (this.left >= STEP && this.mode === 'play') {
      c.step(STEP, d); this.collide(); this.left -= STEP;
      if (c.landed > 4.5) { this.sound.thud(c.landed); this.shake = Math.max(this.shake, clamp(c.landed / 14, 0.1, 0.7)); }
    }
    if (this.mode !== 'play') return;
    r.time -= dt;
    if (r.time <= 0) { r.time = 0; this.hud.time(0); this.finish(false, 'Out of time', 'Plan the bends early and keep your speed up between stops.'); return; }
    const s = Math.ceil(r.time); if (s <= 10 && s < r.ticked) this.sound.tick(s <= 3); r.ticked = s;

    const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
    r.chainT -= dt; if (r.chainT <= 0) r.chain = 0;
    for (const q of this.coins) {
      const dx = q.x - c.x, dz = q.z - c.z; if (q.got || Math.abs(dx) > 3.6 || Math.abs(dz) > 3.6 || Math.abs(q.y - c.y) > 4 || Math.abs(dx * sin + dz * cos) > 2.9 || Math.abs(dx * cos - dz * sin) > 1.9) continue;
      q.got = true; r.coins++; r.score += 100; this.sound.coin(r.chain++); r.chainT = 2.5; earn.coin(); this.hud.coins(r.coins, true);
      for (let i = 0; i < 12; i++) this.puffs.add(q.x, q.y, q.z, { v: [c.vx * 0.5, 3, c.vz * 0.5], spread: 6, life: 0.55, size: 0.24, color: 0xffd34d, fall: 9 });
    }

    const goal = this.target!, dist = Math.hypot(goal.x - c.x, goal.z - c.z); r.hint -= dt;
    if (dist < BAY + 1) {
      if (c.speed < SLOW) { this.arrive(); if (this.mode !== 'play') return; } else if (r.hint <= 0) { this.hud.toast('Too fast. Slow to 30 km/h inside the ring.', 1500); r.hint = 2; }
    }

    if (c.surface === 'road' && c.contacts === 4) this.safe = { x: c.x, z: c.z };
    if (c.y < -0.9) {
      if (!this.drowned) { this.sound.splash(); for (let i = 0; i < 40; i++) this.puffs.add(c.x, 0.2, c.z, { v: [0, 6, 0], spread: 9, life: 1.1, size: 0.7, color: 0xdfeaf0, a: 0.8, fall: 10 }); }
      this.drowned += dt; c.vx *= Math.exp(-3 * dt); c.vz *= Math.exp(-3 * dt);
      if (this.drowned > 0.8) { r.hurt = true; r.health = Math.max(5, r.health - 10); this.recover(5, 'Fished out of the water. That cost 5 seconds.'); }
    } else this.drowned = 0;

    const phase = l.deliveries.length > 1 ? r.job / (l.deliveries.length - 1) : 0;
    this.traffic.update(dt, c, Math.round(lerp(l.traffic.first, l.traffic.last, phase) * this.quality.traffic), this.t - this.begun < 1, (far) => this.sound.horn(clamp(1 - far / 60, 0.1, 0.7)));
    this.effects(dt, d); this.sound.engine(true, c.rpm, d.throttle, c.speed, c.slide, c.surface === 'loose' && c.contacts > 0, l.sky === 'storm' && l.ground !== 'snow');
    if ((this.routeAt -= dt) <= 0) { this.path = this.nav.route(c.x, c.z, this.target!.x, this.target!.z).path; this.routeAt = 0.7; this.placeChevrons(); }
    if ((this.mapAt -= dt) <= 0) { this.mapAt = 0.06; this.map.draw(c.x, c.z, c.yaw, this.path, this.target, this.coins, c.speed); }
    const now = this.target!, item = l.deliveries[r.job].item, far = Math.hypot(now.x - c.x, now.z - c.z);
    this.hud.time(r.time); this.hud.points(r.score); this.hud.dash(Math.abs(c.forward) * 3.6, r.health); this.hud.job(r.carrying ? `Carrying: ${item}` : `Pick up: ${item}`, `${now.name}, ${Math.round(far / 10) * 10} m`);
  }
  private placeChevrons() {
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), nav = this.nav; let n = 0;
    for (let k = 5; k < this.path.length - 2 && n < 7; k += 6) {
      const i = this.path[k], j = this.path[k + 1], x = nav.xs[i], z = nav.zs[i], y = this.terrain.low(x, z), dx = nav.xs[j] - x, dz = nav.zs[j] - z, l = Math.hypot(dx, dz) || 1;
      E.set(-Math.atan2(this.terrain.low(x + (dx / l) * 2, z + (dz / l) * 2) - y, 2), Math.atan2(dx, dz), 0, 'YXZ'); this.chevrons.setMatrixAt(n++, M.compose(P.set(x, y + 0.14, z), Q.setFromEuler(E), S));
    }
    this.chevrons.count = n; this.chevrons.instanceMatrix.needsUpdate = true;
  }
  private effects(dt: number, d: Drive) {
    const c = this.car, l = this.level!, sin = Math.sin(c.yaw), cos = Math.cos(c.yaw), loose = c.surface === 'loose', wet = l.sky === 'storm' && l.ground !== 'snow', on = c.contacts > 1;
    const dust = { snow: 0xf3f7fb, desert: 0xc79c6c, meadow: 0x9c8a68 }[l.ground];
    for (const i of [2, 3]) {
      const lx = i === 2 ? 0.8 : -0.8, x = c.x + cos * lx - sin * 1.32, z = c.z - sin * lx - cos * 1.32;
      this.marks.lay(i, x, this.terrain.ground(x, z).y + (loose ? 0.06 : 0.09), z, c.vx, c.vz, on ? (loose ? clamp(c.speed / 60, 0, 0.35) : clamp(c.slide * 1.3 - 0.1, 0, 1)) : 0);
      const rate = loose ? clamp(c.speed / 9, 0, 1) * 34 : wet ? clamp(c.speed / 16, 0, 1) * 26 : c.slide > 0.25 ? c.slide * 26 : 0;
      if (on && Math.random() < rate * dt) this.puffs.add(x, c.y + 0.15, z, { v: [c.vx * 0.12, loose ? 1.3 : 0.7, c.vz * 0.12], spread: 1.4, life: loose ? 1.2 : 0.9, size: 0.65, grow: 2.4, color: loose ? dust : wet ? 0xc3ccd2 : 0xd7d8da, a: loose ? 0.4 : wet ? 0.22 : 0.34 });
    }
    const h = this.round.health;
    if (h < 40 && Math.random() < dt * (h < 20 ? 26 : 11)) this.puffs.add(c.x + sin * 1.7, c.y + 0.95, c.z + cos * 1.7, { v: [c.vx * 0.5, 1.6, c.vz * 0.5], spread: 0.6, life: 1.3, size: 0.4, grow: 1.4, color: h < 20 ? 0x26282b : 0x9a9da0, a: 0.5 });
    this.model.tail.value = d.brake || d.hand ? 3.4 : l.sky === 'day' ? 0.35 : 0.9;
  }

  private pose() {
    const c = this.car, m = this.model;
    m.root.position.set(c.x, c.y, c.z); m.root.rotation.set(0, c.yaw, 0); m.body.rotation.set(-c.pitch, 0, c.roll);
    m.wheels.forEach((w, i) => {
      const lz = m.shape.axles[i < 2 ? 0 : 1], lx = (i % 2 ? -1 : 1) * m.shape.track;
      w.position.y = m.shape.R + lz * Math.sin(c.pitch) + lx * Math.sin(c.roll) * 0.9 + c.travel[i] - 0.1; w.children[0].rotation.x = c.turn[i < 2 ? 0 : 1]; if (i < 2) w.rotation.y = c.steer;
    });
  }
  private follow(k: number) {
    const c = this.car, v = c.speed, tall = this.camera.aspect < 0.8;
    const want = v > 4 && c.forward > 0 ? c.yaw + wrapAngle(Math.atan2(c.vx, c.vz) - c.yaw) * 0.45 : c.yaw; this.camYaw += wrapAngle(want - this.camYaw) * k;
    if (this.cameraKind === 2) { const s = Math.sin(c.yaw), q = Math.cos(c.yaw), up = Math.sin(c.pitch); this.camPos.set(c.x + s * 0.55, c.y + 1.32 + up * 0.6, c.z + q * 0.55); this.look.set(c.x + s * 20, c.y + 1 + up * 20, c.z + q * 20); return; }
    const wide = this.cameraKind === 1, s = Math.sin(this.camYaw), q = Math.cos(this.camYaw), high = wide ? 3.7 : tall ? 2.8 : 2.15; let d = (wide ? 9.5 : tall ? 7.2 : 6.1) + v * 0.022;
    for (let i = 1; i <= 8; i++) { // stay on this side of walls
      const e = (d * i) / 8, x = c.x - s * e, z = c.z - q * e;
      if ([...this.scenery.solids.near(x, z)].some((o) => !o.r && Math.abs(o.x - x) < o.hx + 0.35 && Math.abs(o.z - z) < o.hz + 0.35)) { d = Math.max(2.2, (d * (i - 1)) / 8); break; }
    }
    const x = c.x - s * d, z = c.z - q * d, y = Math.max(c.y + high, this.terrain.ground(x, z).y + 0.9, 0.8);
    this.camPos.set(x, k >= 1 ? y : lerp(this.camPos.y, y, Math.min(1, k * 1.6)), z); this.look.set(c.x + s * 5, c.y + (tall ? 0.75 : 1.05), c.z + q * 5);
  }

  frame(real: number) {
    if (!this.level) return;
    const dt = Math.min(real, 0.1), c = this.car, cam = this.camera, tall = cam.aspect < 0.8;
    if (!this.paused) this.t += dt;
    if (this.mode === 'play' && !this.paused) this.play(dt);
    else if (this.mode === 'over') for (let i = 0; i < Math.min(12, Math.round(dt / STEP)); i++) c.step(STEP, { throttle: 0, brake: c.forward > 0.5 ? 0.6 : 0, steer: 0, hand: false });
    this.pose();
    if (this.mode === 'menu') { // slow drift around the parked car, kept clear of the panel
      const a = c.yaw + Math.PI + 0.75 + (this.reduced.matches ? 0 : Math.sin(this.t * 0.09) * 0.45), r = tall ? 7.6 : 6.4, x = c.x + Math.sin(a) * r, z = c.z + Math.cos(a) * r, w = innerWidth, h = innerHeight;
      this.camPos.set(x, Math.max(c.y + 1.75, this.terrain.ground(x, z).y + 0.8), z); this.look.set(c.x, c.y + 0.75, c.z);
      if (w > 640) cam.setViewOffset(w, h, -Math.min(w * 0.17, 250), 0, w, h); else cam.setViewOffset(w, h, 0, h * 0.27, w, h);
      cam.fov = tall ? 62 : 46;
    } else {
      if (cam.view?.enabled) cam.clearViewOffset();
      if (!this.paused) this.follow(ease(5.5, dt));
      cam.fov += ((this.cameraKind === 2 ? 74 : tall ? 76 : 60) + Math.min(c.speed, 60) * 0.26 - cam.fov) * ease(3, dt);
    }
    this.shake *= Math.exp(-5 * dt);
    const k = this.reduced.matches || this.paused ? 0 : this.shake * 0.35 + (this.mode === 'play' && c.surface === 'loose' ? Math.min(c.speed / 40, 1) * 0.035 : 0), j = () => (Math.random() - 0.5) * k;
    cam.position.set(this.camPos.x + j(), this.camPos.y + j(), this.camPos.z + j()); cam.lookAt(this.look); cam.updateProjectionMatrix();
    this.model.root.visible = this.cameraKind !== 2 || this.mode === 'menu';
    this.spinCoins(); (this.bayRing.material as THREE.MeshBasicMaterial).opacity = 0.8 + 0.2 * Math.sin(this.t * 3); this.bayParcel.rotation.y = this.t * 0.8; this.bayParcel.position.y = 0.5 + Math.sin(this.t * 2) * 0.15;
    const step = this.paused ? 0 : dt;
    this.scenery.update(step, this.t, cam.position); this.puffs.update(step, this.renderer.domElement.height / (2 * Math.tan((cam.fov * Math.PI) / 360))); this.weather?.update(this.t, cam.position, c.vx, c.vz);
    this.sky.water.position.set(cam.position.x, 0, cam.position.z);
    this.sky.update(this.t, this.model.root.position, new THREE.Vector3(this.look.x - cam.position.x, 0, this.look.z - cam.position.z).normalize());
    this.renderer.render(this.scene, cam); this.adapt(real);
  }
  private spinCoins() {
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), P = new THREE.Vector3();
    this.coins.forEach((q, i) => this.coinMesh.setMatrixAt(i, M.compose(P.set(q.x, q.y + Math.sin(this.t * 2.4 + i) * 0.1, q.z), Q.setFromAxisAngle(U, this.t * 2.6 + i * 0.5), S.setScalar(q.got ? 0 : 1)))); this.coinMesh.instanceMatrix.needsUpdate = true;
  }
  /** Trades sharpness, then shadows, for a steady frame rate. */
  private adapt(dt: number) {
    if (this.fixedQuality || dt > 0.25 || document.hidden) return;
    this.slow += (dt - this.slow) * 0.04; this.quick += dt; if (this.quick < 1.6) return;
    const r = this.renderer, p = r.getPixelRatio(), top = Math.min(devicePixelRatio, this.maxPixels);
    if (this.slow > 0.0215) { this.quick = 0; if (p > 0.62) r.setPixelRatio(Math.max(0.6, p * 0.84)); else if (this.slow > 0.03) this.sky.sun.castShadow = false; }
    else if (this.slow < 0.0145 && p < top && this.quick > 5) { this.quick = 0; r.setPixelRatio(Math.min(top, p * 1.1)); }
  }
}
