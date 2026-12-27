import * as THREE from 'three';
import type { Level } from '../tools/level-rules.mjs';
import type { Terrain } from './terrain';
import { waterNormal } from './textures';
import { fbm } from './util';

export interface SkyLook { sun: THREE.Vector3; sunColor: number; sunPower: number; zenith: number; horizon: number; ground: number; cloud: number; cloudLit: number; cloudDark: number; fog: number; env: number; exposure: number; stars: number; deep: number; shallow: number }
const dir = (elev: number, turn: number) => new THREE.Vector3().setFromSphericalCoords(1, ((90 - elev) * Math.PI) / 180, (turn * Math.PI) / 180);
export const LOOKS: Record<Level['sky'], SkyLook> = {
  day: { sun: dir(42, 38), sunColor: 0xfff0da, sunPower: 3.6, zenith: 0x3570b6, horizon: 0xb4d0e6, ground: 0x4c5344, cloud: 0.5, cloudLit: 0xffffff, cloudDark: 0x9fb0c2, fog: 0.00052, env: 0.75, exposure: 0.92, stars: 0, deep: 0x0d4a63, shallow: 0x3f9c9c },
  sunset: { sun: dir(11, 62), sunColor: 0xffa663, sunPower: 3.9, zenith: 0x3a5588, horizon: 0xf0b27e, ground: 0x4d3a2e, cloud: 0.55, cloudLit: 0xffc59a, cloudDark: 0x6d6480, fog: 0.00066, env: 0.75, exposure: 0.88, stars: 0, deep: 0x1c4258, shallow: 0x5c8580 },
  night: { sun: dir(38, 150), sunColor: 0x9fb9ec, sunPower: 1.7, zenith: 0x0d1730, horizon: 0x2c3f66, ground: 0x1a2130, cloud: 0.35, cloudLit: 0x40506f, cloudDark: 0x141c2e, fog: 0.0008, env: 1.7, exposure: 1.3, stars: 1, deep: 0x071522, shallow: 0x143040 },
  storm: { sun: dir(52, 200), sunColor: 0xd8e0ea, sunPower: 1.15, zenith: 0x545f6b, horizon: 0x98a3ab, ground: 0x565c5e, cloud: 1.0, cloudLit: 0xa9b2ba, cloudDark: 0x4a535d, fog: 0.0016, env: 1, exposure: 0.92, stars: 0, deep: 0x23393f, shallow: 0x51706e },
};

const skyShader = {
  vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `varying vec3 vD; uniform vec3 uSun, uSunC, uZen, uHor, uGro, uLit, uDark; uniform float uCloud, uStars, uDisc, uPower;
    float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
    float fb(vec2 p){ float s = 0.0, a = 0.5; for(int i=0;i<6;i++){ s += a*n(p); p = mat2(1.6,1.2,-1.2,1.6)*p + 3.1; a *= 0.5; } return s; }
    void main(){
      vec3 d = normalize(vD); float up = max(d.y, 0.0), sd = max(dot(d, uSun), 0.0);
      vec3 c = mix(uHor, uZen, 1.0 - pow(1.0 - up, 3.2));
      c += uSunC * (pow(sd, 6.0) * 0.10 + pow(sd, 90.0) * 0.35) * min(uPower, 2.0) * 0.5;
      if (uStars > 0.5) { vec2 g = vec2(atan(d.x, d.z) * 90.0, d.y * 160.0); float s = h(floor(g)); vec2 q = fract(g) - 0.5; c += step(0.986, s) * smoothstep(0.13, 0.0, length(q)) * (0.3 + 0.9 * fract(s * 91.0)) * smoothstep(0.02, 0.25, d.y) * 0.9; }
      float disc = smoothstep(0.99945, 0.99975, dot(d, uSun)) * uDisc; c += uSunC * disc * (uStars > 0.5 ? 2.2 : 26.0);
      if (d.y > 0.0) {
        vec2 p = d.xz / (d.y + 0.11) * 1.15; float q = fb(p + fb(p * 0.5) * 1.1), cover = mix(0.72, 0.18, uCloud);
        float a = smoothstep(cover, cover + 0.34, q), thick = smoothstep(cover, cover + 0.55, fb(p + uSun.xz * 0.14 + fb(p * 0.5) * 1.1));
        vec3 cc = mix(uLit, uDark, thick * 0.85) + uSunC * pow(sd, 10.0) * (1.0 - thick) * 0.5 * min(uPower, 2.0) * 0.5;
        c = mix(c, cc, a * smoothstep(0.02, 0.22, d.y) * 0.94);
      } else c = mix(uHor, uGro, smoothstep(0.0, -0.18, d.y));
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export class Sky {
  readonly look: SkyLook; readonly sun: THREE.DirectionalLight; readonly water: THREE.Mesh;
  private cube: THREE.WebGLCubeRenderTarget; private env: THREE.WebGLRenderTarget; private time = { value: 0 }; private bed: THREE.Texture;
  constructor(renderer: THREE.WebGLRenderer, private scene: THREE.Scene, terrain: Terrain, shadow: number) {
    const look = (this.look = LOOKS[terrain.level.sky]), col = (c: number) => ({ value: new THREE.Color(c) });
    const mat = new THREE.ShaderMaterial({ ...skyShader, side: THREE.BackSide, depthWrite: false, toneMapped: false, uniforms: { uSun: { value: look.sun }, uSunC: col(look.sunColor), uZen: col(look.zenith), uHor: col(look.horizon), uGro: col(look.ground), uLit: col(look.cloudLit), uDark: col(look.cloudDark), uCloud: { value: look.cloud }, uStars: { value: look.stars }, uDisc: { value: 1 }, uPower: { value: look.sunPower } } });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), mat), room = new THREE.Scene(); room.add(dome);
    this.cube = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: false });
    const cam = new THREE.CubeCamera(1, 100, this.cube), tone = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
    cam.update(renderer, room); mat.uniforms.uDisc.value = 0;
    const pm = new THREE.PMREMGenerator(renderer); this.env = pm.fromScene(room, 0, 1, 100); pm.dispose(); renderer.toneMapping = tone;
    dome.geometry.dispose(); mat.dispose();
    scene.background = this.cube.texture; scene.environment = this.env.texture; scene.environmentIntensity = look.env; renderer.toneMappingExposure = look.exposure;
    scene.fog = new THREE.FogExp2(new THREE.Color(look.horizon).lerp(new THREE.Color(look.zenith), 0.12), look.fog);

    this.sun = new THREE.DirectionalLight(look.sunColor, look.sunPower);
    this.sun.castShadow = shadow > 0; this.sun.shadow.mapSize.setScalar(shadow || 512);
    const s = this.sun.shadow.camera; s.left = s.bottom = -72; s.right = s.top = 72; s.near = 10; s.far = 520; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.06;
    scene.add(this.sun, this.sun.target);

    this.bed = terrain.heightTexture();
    const wm = new THREE.MeshStandardMaterial({ color: look.deep, roughness: 0.12, metalness: 0.0, normalMap: waterNormal(), transparent: true, envMapIntensity: 1.2 });
    wm.normalScale.set(0.55, 0.55);
    wm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uT: this.time, tH: { value: this.bed }, uHalf: { value: terrain.half }, uShal: { value: new THREE.Color(look.shallow) } });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = (modelMatrix * vec4(position, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vP; uniform float uT, uHalf; uniform sampler2D tH; uniform vec3 uShal;
        float bed(vec2 p){ vec2 s = vec2(textureSize(tH, 0)), q = (p + uHalf) / 6.0; if (q.x < 0.0 || q.y < 0.0 || q.x > s.x - 2.0 || q.y > s.y - 2.0) return -14.0; ivec2 i = ivec2(q); vec2 f = fract(q); return mix(mix(texelFetch(tH, i, 0).r, texelFetch(tH, i + ivec2(1,0), 0).r, f.x), mix(texelFetch(tH, i + ivec2(0,1), 0).r, texelFetch(tH, i + ivec2(1,1), 0).r, f.x), f.y); }`)
        .replace('#include <map_fragment>', `float depth = max(-bed(vP), 0.0); float murk = 1.0 - exp(-depth * 0.42);
          diffuseColor.rgb = mix(uShal, diffuseColor.rgb, murk);
          float wave = sin(depth * 5.0 - uT * 1.4 + texture2D(normalMap, vP / 23.0).r * 7.0);
          float foam = smoothstep(0.9, 0.0, depth) * smoothstep(0.1, 0.8, wave) + smoothstep(0.16, 0.0, depth) * 0.7;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93), clamp(foam, 0.0, 0.85)); diffuseColor.a = clamp(0.3 + murk * 0.68 + foam * 0.5, 0.0, 0.98);`)
        .replace('#include <normal_fragment_maps>', `
          vec3 w1 = texture2D(normalMap, vP / 19.0 + uT * vec2(0.021, 0.013)).xyz * 2.0 - 1.0, w2 = texture2D(normalMap, vP / 7.3 - uT * vec2(0.017, 0.028)).xyz * 2.0 - 1.0, w3 = texture2D(normalMap, vP / 90.0 + uT * 0.006).xyz * 2.0 - 1.0;
          vec2 wn = (w1.xy + w2.xy * 0.7 + w3.xy) * normalScale * (0.25 + 0.75 / (1.0 + length(vViewPosition) * 0.006));
          normal = normalize((viewMatrix * vec4(normalize(vec3(wn.x, 1.0, wn.y)), 0.0)).xyz);`);
    };
    const wg = new THREE.CircleGeometry(5200, 48); wg.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(wg, wm); this.water.receiveShadow = false; scene.add(this.water);

    // Hazy land across the sea closes the horizon.
    const ring = new THREE.BufferGeometry(), pos: number[] = [], idx: number[] = [], N = 220, seed = terrain.level.seed;
    for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 2, k = i % N, r = 2500 + 260 * Math.sin(a * 3 + seed), y = Math.max(-8, fbm(k / 11, 3, seed + 90, 5, 0) * 420 * Math.min(1, k / 8, (N - k) / 8) + 40 * Math.sin(a * 2 + seed)); pos.push(Math.cos(a) * r, -10, Math.sin(a) * r, Math.cos(a) * (r + 240), y, Math.sin(a) * (r + 240)); if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    ring.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ring.setIndex(idx); ring.computeVertexNormals();
    const far = new THREE.Mesh(ring, new THREE.MeshStandardMaterial({ color: terrain.level.ground === 'snow' ? 0xc9d3de : terrain.level.ground === 'desert' ? 0x94704f : 0x4c5b45, roughness: 1, side: THREE.DoubleSide })); scene.add(far);
  }
  update(t: number, focus: THREE.Vector3, ahead: THREE.Vector3) {
    this.time.value = t;
    const g = 144 / this.sun.shadow.mapSize.x, x = Math.round((focus.x + ahead.x * 34) / g) * g, z = Math.round((focus.z + ahead.z * 34) / g) * g;
    this.sun.target.position.set(x, focus.y, z); this.sun.position.copy(this.sun.target.position).addScaledVector(this.look.sun, 260);
  }
  dispose() { this.bed.dispose(); this.cube.dispose(); this.env.dispose(); this.sun.shadow.map?.dispose(); this.scene.background = null; this.scene.environment = null; }
}
