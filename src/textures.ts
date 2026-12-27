import * as THREE from 'three';
import { clamp, fbm, lerp, makeRng, noise2, smooth } from './util';

// Every picture in the game is drawn here in code. They are made once and shared by all levels.

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
let anisotropy = 4;
export const setAnisotropy = (n: number) => { anisotropy = n; };

function finish<T extends THREE.Texture>(t: T, color: boolean, wrap = true): T {
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
export function canvasTexture(w: number, h: number, draw: Draw, color = true, wrap = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  return finish(new THREE.CanvasTexture(c), color, wrap);
}
function field(size: number, f: (x: number, y: number) => number) {
  const a = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) a[y * size + x] = f(x / size, y / size);
  return a;
}
function normalMap(size: number, h: Float32Array, strength: number) {
  const d = new Uint8Array(size * size * 4), at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength, ny = (at(x, y - 1) - at(x, y + 1)) * strength, l = Math.hypot(nx, ny, 1), i = (y * size + x) * 4;
    d[i] = (nx / l * 0.5 + 0.5) * 255; d[i + 1] = (ny / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  return finish(new THREE.DataTexture(d, size, size), false);
}

const cache = new Map<string, unknown>();
const once = <T>(key: string, make: () => T) => () => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key) as T; };

/** R grass, G rock, B sand, A soil: four tiling brightness patterns in one texture. */
export const groundDetail = once('ground', () => {
  const n = 512, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, i = (y * n + x) * 4;
    const blades = noise2(u * 128, v * 64, 3, 0) * 0.5, g = 0.5 + fbm(u * 8, v * 8, 5, 5, 8) * 0.55 + (x > 6 && y > 6 ? blades * 0.22 : 0);
    const r = 1 - Math.abs(fbm(u * 6, v * 10, 21, 5, 0) * 1.5), rock = 0.25 + r * 0.55;
    d[i] = clamp(g, 0, 1) * 255; d[i + 1] = clamp(rock, 0, 1) * 255;
    d[i + 2] = clamp(0.55 + fbm(u * 16, v * 16, 31, 4, 16) * 0.35, 0, 1) * 255;
    d[i + 3] = clamp(0.5 + fbm(u * 32, v * 32, 41, 3, 32) * 0.7, 0, 1) * 255;
  }
  return finish(new THREE.DataTexture(d, n, n), false);
});
export const groundNormal = once('groundN', () => normalMap(256, field(256, (u, v) => fbm(u * 12, v * 12, 7, 5, 12)), 5));
export const waterNormal = once('waterN', () => normalMap(256, field(256, (u, v) => {
  const a = fbm(u * 6, v * 6, 61, 5, 6); return 1 - Math.abs(a) * 1.6;
}), 3.2));

function asphaltBase(g: CanvasRenderingContext2D, w: number, h: number, seed: number, base: number) {
  const img = g.createImageData(w, h), r = makeRng(seed);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, big = fbm((x / w) * 4, (y / h) * 8, seed, 4, 0) * smooth(0, 60, y) * smooth(0, 60, h - y);
    const v = base + big * 26 + (r() - 0.5) * 30 + (r() > 0.985 ? 34 : 0);
    img.data[i] = v; img.data[i + 1] = v + 1; img.data[i + 2] = v + 3; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
function cracks(g: CanvasRenderingContext2D, w: number, h: number, count: number, seed: number) {
  const r = makeRng(seed);
  g.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    let x = w * (0.15 + r() * 0.7), y = h * (0.12 + r() * 0.6), a = r() * 6.3;
    g.strokeStyle = `rgba(12,12,14,${0.35 + r() * 0.35})`; g.lineWidth = 1 + r() * 1.4; g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 14; k++) { a += (r() - 0.5) * 1.1; x += Math.cos(a) * 9; y += Math.sin(a) * 9; g.lineTo(x, y); }
    g.stroke();
  }
}
/** Road texture, 12 m long. The outer 9% on each side is the shoulder. */
function roadCanvas(street: boolean) {
  return canvasTexture(512, 1024, (g, w, h) => {
    asphaltBase(g, w, h, street ? 5 : 9, street ? 74 : 82);
    for (const c of [0.27, 0.41, 0.59, 0.73]) { // worn wheel tracks
      const s = g.createLinearGradient(w * (c - 0.055), 0, w * (c + 0.055), 0);
      s.addColorStop(0, 'rgba(20,20,22,0)'); s.addColorStop(0.5, 'rgba(20,20,22,.3)'); s.addColorStop(1, 'rgba(20,20,22,0)');
      g.fillStyle = s; g.fillRect(0, 0, w, h);
    }
    cracks(g, w, h, street ? 6 : 9, 12);
    g.fillStyle = 'rgba(28,28,31,.55)'; g.fillRect(w * 0.2, h * 0.55, w * 0.24, h * 0.13); // a repair patch
    const paint = (x: number, y: number, pw: number, ph: number, color: string) => {
      const r = makeRng(77); g.fillStyle = color; g.fillRect(x, y, pw, ph);
      g.fillStyle = 'rgba(84,85,88,.42)';
      for (let i = 0; i < pw * ph * 0.06; i++) g.fillRect(x + r() * pw, y + r() * ph, 1, 1 + r() * 1.5);
    };
    if (street) { paint(w / 2 - 4, h * 0.05, 8, h * 0.2, '#c9c9c4'); paint(w / 2 - 4, h * 0.55, 8, h * 0.2, '#c9c9c4'); }
    else {
      paint(w / 2 - 5, h * 0.2, 10, h * 0.42, '#d3d2cb');
      paint(w * 0.125, 0, 8, h, '#d0cfc8'); paint(w * 0.875 - 8, 0, 8, h, '#d0cfc8');
    }
    const r = makeRng(3), edge = w * 0.09, img = g.getImageData(0, 0, w, h);
    for (let y = 0; y < h; y++) for (const s of [0, 1]) for (let x = 0; x < edge + 12; x++) { // loose gravel or a kerb
      const over = x - (street ? edge : edge + noise2(y / 32, s * 9, 4, 32) * 6 + noise2(y / 6, s * 5, 6) * 3) + (street ? 0 : (r() - 0.5) * 5); if (over > 0) continue;
      const v = street ? 120 + r() * 20 : 104 + r() * 48 + (r() > 0.93 ? 34 : 0), i = (y * w + (s ? w - 1 - x : x)) * 4; img.data[i] = v; img.data[i + 1] = v * (street ? 0.99 : 0.94); img.data[i + 2] = v * (street ? 0.96 : 0.84);
    }
    g.putImageData(img, 0, 0);
  });
}
export const roadMap = once('road', () => roadCanvas(false));
export const streetMap = once('street', () => roadCanvas(true));
export const plainAsphalt = once('plain', () => canvasTexture(512, 512, (g, w, h) => { asphaltBase(g, w, h, 15, 78); cracks(g, w, h, 5, 4); }));
export const paving = once('paving', () => canvasTexture(256, 256, (g, w, h) => {
  const r = makeRng(8); g.fillStyle = '#8a8880'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = 158 + r() * 26; g.fillStyle = `rgb(${v},${v - 3},${v - 10})`; g.fillRect(x * 64 + 1, y * 64 + 1, 62, 62); }
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 240 : 0},.07)`; g.fillRect(r() * w, r() * h, 2, 2); }
}));
export const roofTiles = once('roof', () => canvasTexture(256, 256, (g, w, h) => {
  const r = makeRng(18); g.fillStyle = '#777'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < 16; y++) for (let x = -1; x < 16; x++) {
    const v = 176 + r() * 70; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x * 16 + (y % 2) * 8 + 1, y * 16, 14, 14);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x * 16 + (y % 2) * 8, y * 16 + 13, 16, 3);
  }
}));

export interface Facade { map: THREE.Texture; surface: THREE.Texture; glow: THREE.Texture }
export type FacadeKind = 'glass' | 'brick' | 'plaster' | 'shop';
/** Four bays by four floors, 12.8 m square. */
export const facade = (kind: FacadeKind) => once(`facade-${kind}`, (): Facade => {
  const n = 1024, cell = n / 4, seed = { glass: 31, brick: 41, plaster: 51, shop: 61 }[kind];
  const windows = (g: CanvasRenderingContext2D, paint: (x: number, y: number, w: number, h: number, r: number, i: number) => void) => {
    const r = makeRng(seed);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const v = r();
      if (kind === 'glass') paint(x * cell + 6, y * cell + 8, cell - 12, cell * 0.72, v, y * 4 + x);
      else if (kind === 'shop') paint(x * cell + 16, y * cell + 62, cell - 32, cell - 92, v, y * 4 + x);
      else for (const s of kind === 'brick' ? [0.12, 0.56] : [0.25]) paint(x * cell + cell * s, y * cell + cell * 0.2, cell * (kind === 'brick' ? 0.32 : 0.5), cell * 0.56, (v * 7.3 + s) % 1, y * 4 + x);
    }
    void g;
  };
  const map = canvasTexture(n, n, (g) => {
    const r = makeRng(seed + 1);
    g.fillStyle = kind === 'glass' ? '#9aa1a6' : kind === 'shop' ? '#8b8680' : '#e4ded2'; g.fillRect(0, 0, n, n);
    if (kind === 'brick') for (let y = 0; y < 128; y++) for (let x = -1; x < 32; x++) {
      const v = 205 + r() * 50; g.fillStyle = `rgb(${v},${v * 0.97},${v * 0.94})`; g.fillRect(x * 32 + (y % 2) * 16 + 1, y * 8 + 1, 30, 6);
    } else for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '60,50,40'},.05)`; const s = 2 + r() * 14; g.fillRect(r() * n, r() * n, s, s); }
    if (kind !== 'glass') for (let i = 0; i < 26; i++) { // rain streaks under sills
      const x = r() * n, y = r() * n, s = g.createLinearGradient(0, y, 0, y + 90); s.addColorStop(0, 'rgba(60,52,44,.14)'); s.addColorStop(1, 'rgba(60,52,44,0)'); g.fillStyle = s; g.fillRect(x, y, 5 + r() * 12, 90);
    }
    windows(g, (x, y, w, h, v) => {
      if (kind !== 'glass') { g.fillStyle = 'rgba(40,34,30,.35)'; g.fillRect(x - 7, y - 8, w + 14, h + 12); g.fillStyle = kind === 'shop' ? '#3a3b3d' : '#f3efe6'; g.fillRect(x - 5, y - 5, w + 10, h + 10); }
      const s = g.createLinearGradient(x, y, x + w * 0.4, y + h), k = 30 + v * 26;
      s.addColorStop(0, `rgb(${k * 1.1},${k * 1.45},${k * 1.75})`); s.addColorStop(0.55, `rgb(${k * 0.6},${k * 0.8},${k})`); s.addColorStop(1, `rgb(${k * 0.9},${k * 1.15},${k * 1.35})`);
      g.fillStyle = s; g.fillRect(x, y, w, h);
      if (kind !== 'glass' && kind !== 'shop') {
        if (v > 0.45) { g.fillStyle = `rgba(228,220,205,${0.35 + v * 0.35})`; const c = w * 0.26; g.fillRect(x, y, c, h); g.fillRect(x + w - c, y, c, h); }
        g.fillStyle = '#ece7dc'; g.fillRect(x + w / 2 - 3, y, 6, h); g.fillRect(x, y + h * 0.4, w, 5);
        g.fillStyle = 'rgba(20,18,16,.45)'; g.fillRect(x, y, w, 8);
        g.fillStyle = '#cfc8ba'; g.fillRect(x - 10, y + h + 4, w + 20, 9);
      } else if (kind === 'glass') { g.fillStyle = 'rgba(20,24,28,.6)'; g.fillRect(x + w / 2 - 2, y, 4, h); g.fillStyle = '#6f777d'; g.fillRect(x - 6, y + h + 2, w + 12, cell - h - 10); }
      else { g.fillStyle = '#2d2e30'; g.fillRect(x + w * 0.62, y, 7, h); g.fillStyle = 'rgba(235,222,190,.22)'; for (let i = 0; i < 5; i++) g.fillRect(x + 12 + i * w * 0.115, y + h * (0.45 + ((v * 9 * (i + 1)) % 1) * 0.25), w * 0.08, h * 0.3); }
    });
    if (kind === 'shop') for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x += 2) { // plain awnings
      const colors = ['#9c3b32', '#2f5d56', '#37507d', '#a8702c'], c = colors[(y * 2 + x / 2) % 4];
      for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#eae4d6' : c; g.fillRect(x * cell + 10 + i * ((2 * cell - 20) / 16), y * cell + 18, (2 * cell - 20) / 16 + 1, 46); }
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x * cell + 10, y * cell + 64, 2 * cell - 20, 10);
    }
  });
  const surface = canvasTexture(n / 2, n / 2, (g) => {
    g.scale(0.5, 0.5); g.fillStyle = 'rgb(0,226,0)'; g.fillRect(0, 0, n, n);
    windows(g, (x, y, w, h) => { g.fillStyle = 'rgb(0,22,150)'; g.fillRect(x, y, w, h); });
  }, false);
  const glow = canvasTexture(n / 2, n / 2, (g) => {
    g.scale(0.5, 0.5); g.fillStyle = '#000'; g.fillRect(0, 0, n, n);
    windows(g, (x, y, w, h, v, i) => {
      if (kind === 'shop' ? v < 0.2 : (v * 13.7 + i * 0.37) % 1 > (kind === 'glass' ? 0.24 : 0.4)) return;
      const s = g.createLinearGradient(x, y, x, y + h), t = lerp(150, 215, (v * 5) % 1); s.addColorStop(0, `rgb(255,${t},${t * 0.55})`); s.addColorStop(1, `rgb(150,${t * 0.5},${t * 0.24})`);
      g.fillStyle = s; g.fillRect(x, y, w, h);
    });
  });
  return { map, surface, glow };
})();

/** Leaves in the left half and top, bark in the right strip. One texture for all trees of a kind. */
export const treeAtlas = (kind: 'leaf' | 'pine' | 'palm' | 'snow' | 'cactus') => once(`tree-${kind}`, () => canvasTexture(512, 512, (g, w, h) => {
  const r = makeRng(kind.length * 7 + 3), bark = w * 0.875;
  g.clearRect(0, 0, w, h);
  const leaf = (x: number, y: number, s: number, a: number, c: string) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = c; g.beginPath(); g.ellipse(0, 0, s, s * 0.45, 0, 0, 7); g.fill(); g.restore(); };
  if (kind === 'leaf') for (let i = 0; i < 1500; i++) {
    const a = r() * 6.3, d = Math.sqrt(r()) * 205, k = 0.55 + 0.6 * r() - (d > 150 ? 0 : 0.14), x = 220 + Math.cos(a) * d * (0.94 + 0.1 * Math.sin(a * 7)), y = 256 + Math.sin(a) * d * (1.05 + 0.1 * Math.sin(a * 5));
    if (noise2(x / 34, y / 34, 5) < -0.35) continue;
    leaf(x, y, 9 + r() * 9, r() * 6.3, `rgb(${92 * k + 14},${126 * k + 12},${48 * k})`);
  } else if (kind === 'pine' || kind === 'snow') {
    g.strokeStyle = '#4a3a2a'; g.lineWidth = 6; g.beginPath(); g.moveTo(220, 20); g.lineTo(220, 480); g.stroke();
    for (let b = 0; b < 15; b++) for (const s of [-1, 1]) { // twigs with needles, open between them
      const y0 = 26 + b * 29 + (s > 0 ? 12 : 0), len = (90 + 110 * Math.sin((Math.PI * (b + 2)) / 18)) * (0.8 + r() * 0.3);
      for (let i = 0; i < len / 2.2; i++) { const t = (i * 2.2) / len, x = 220 + s * t * len, y = y0 + t * len * 0.42, k = 0.5 + r() * 0.75, cold = kind === 'snow' && r() > 0.4 + t * 0.2, l = (17 - t * 8) * (0.7 + r() * 0.6); g.strokeStyle = cold ? `rgb(${212 + r() * 40},${220 + r() * 32},${230 + r() * 25})` : `rgb(${58 * k + 10},${92 * k + 14},${50 * k + 10})`; g.lineWidth = 2.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + s * l * 0.55, y + l * (i % 2 ? 0.9 : -0.55)); g.stroke(); }
    }
  } else if (kind === 'palm') {
    g.strokeStyle = '#7a7a3c'; g.lineWidth = 7; g.beginPath(); g.moveTo(220, 500); g.lineTo(220, 14); g.stroke();
    for (let i = 0; i < 90; i++) for (const s of [-1, 1]) { const y = 480 - i * 5.1, l = 150 * Math.sin(Math.PI * clamp(i / 95 + 0.08, 0, 1)) ** 0.6, k = 0.6 + r() * 0.5; g.strokeStyle = `rgb(${104 * k},${132 * k},${56 * k})`; g.lineWidth = 4; g.beginPath(); g.moveTo(220, y); g.quadraticCurveTo(220 + s * l * 0.6, y - 26, 220 + s * l, y + 14 + r() * 14); g.stroke(); }
  } else { g.fillStyle = '#5f7a48'; g.fillRect(0, 0, bark, h); for (let x = 0; x < bark; x += 16) { g.fillStyle = 'rgba(28,44,22,.5)'; g.fillRect(x, 0, 5, h); g.fillStyle = 'rgba(226,226,190,.8)'; for (let y = 0; y < h; y += 14) g.fillRect(x + 10, y + (x % 32 ? 7 : 0), 2, 4); } }
  for (let x = bark; x < w; x += 2) for (let y = 0; y < h; y += 6) { const v = 58 + noise2(x / 5, y / 40, 9) * 26 + r() * 22; g.fillStyle = `rgb(${v * 1.12},${v * 0.94},${v * 0.76})`; g.fillRect(x, y, 2, 6); }
}, true, false))();

export const grassTuft = once('tuft', () => canvasTexture(128, 128, (g, w, h) => {
  const r = makeRng(6);
  for (let i = 0; i < 46; i++) { const x = 14 + r() * (w - 28), l = 50 + r() * 70, b = (r() - 0.5) * 44, k = 0.75 + r() * 0.4; const s = g.createLinearGradient(0, h, 0, h - l); s.addColorStop(0, `rgb(${120 * k},${124 * k},${90 * k})`); s.addColorStop(1, `rgb(${235 * k},${238 * k},${180 * k})`); g.fillStyle = s; g.beginPath(); g.moveTo(x - 3, h); g.quadraticCurveTo(x, h - l * 0.6, x + b, h - l); g.quadraticCurveTo(x + 4, h - l * 0.5, x + 3, h); g.fill(); }
}, true, false));

export const softDot = once('dot', () => canvasTexture(64, 64, (g) => {
  const s = g.createRadialGradient(32, 32, 0, 32, 32, 32); s.addColorStop(0, 'rgba(255,255,255,1)'); s.addColorStop(0.4, 'rgba(255,255,255,.5)'); s.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = s; g.fillRect(0, 0, 64, 64);
}, true, false));

/** Light that fades upwards, for the ring and the beam of a stop. */
export const beamFade = once('fade', () => canvasTexture(4, 128, (g, w, h) => { const s = g.createLinearGradient(0, h, 0, 0); s.addColorStop(0, 'rgba(255,255,255,.85)'); s.addColorStop(0.25, 'rgba(255,255,255,.3)'); s.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = s; g.fillRect(0, 0, w, h); }, true, false));
/** Map pin that floats over the next stop. */
export const pinPicture = once('pin', () => canvasTexture(128, 160, (g) => { g.fillStyle = '#2f76d8'; g.strokeStyle = '#ffffff'; g.lineWidth = 9; g.beginPath(); g.arc(64, 62, 50, Math.PI * 0.82, Math.PI * 2.18); g.lineTo(64, 150); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(64, 62, 19, 0, 7); g.fill(); }, true, false));
