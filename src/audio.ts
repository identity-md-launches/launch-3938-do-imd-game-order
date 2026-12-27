import { clamp } from './util';

/** All sound is synthesised. The context is only made on the first click or key press. */
export class Sound {
  private c?: AudioContext; private out!: GainNode; private noise!: AudioBuffer; private eng!: { a: OscillatorNode; b: OscillatorNode; d: OscillatorNode; f: BiquadFilterNode; g: GainNode }; private skid!: GainNode; private wind!: GainNode; private windF!: BiquadFilterNode; private rain!: GainNode; private dirt!: GainNode;
  muted = false; private live = false;
  wake() {
    if (this.c) { void this.c.resume(); return; }
    let c: AudioContext; try { c = this.c = new AudioContext(); } catch { return; }
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.8; const comp = c.createDynamicsCompressor(); this.out.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const f = c.createBiquadFilter(), g = c.createGain(), shape = c.createWaveShaper(), curve = new Float32Array(257); for (let i = 0; i < 257; i++) curve[i] = Math.tanh((i / 128 - 1) * 2.6); shape.curve = curve; f.type = 'lowpass'; f.Q.value = 1.6; g.gain.value = 0;
    const osc = (type: OscillatorType, v: number) => { const o = c.createOscillator(), k = c.createGain(); o.type = type; k.gain.value = v; o.connect(k).connect(shape); o.start(); return o; };
    shape.connect(f).connect(g).connect(this.out); this.eng = { a: osc('sawtooth', 0.5), b: osc('square', 0.32), d: osc('triangle', 0.55), f, g };
    const bed = (type: BiquadFilterType, freq: number, q: number) => { const s = c.createBufferSource(), bf = c.createBiquadFilter(), bg = c.createGain(); s.buffer = this.noise; s.loop = true; bf.type = type; bf.frequency.value = freq; bf.Q.value = q; bg.gain.value = 0; s.connect(bf).connect(bg).connect(this.out); s.start(); return [bg, bf] as const; };
    this.skid = bed('bandpass', 1050, 5)[0]; [this.wind, this.windF] = bed('lowpass', 500, 0.4); this.rain = bed('highpass', 2600, 0.3)[0]; this.dirt = bed('lowpass', 260, 0.8)[0];
  }
  mute(m: boolean) { this.muted = m; if (this.c) this.out.gain.setTargetAtTime(m ? 0 : 0.8, this.c.currentTime, 0.02); }
  engine(on: boolean, rpm = 0, throttle = 0, speed = 0, skid = 0, loose = false, rain = false) {
    const c = this.c; if (!c) return; this.live = on; const t = c.currentTime, set = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.045), hz = 30 + rpm * 92;
    set(this.eng.a.frequency, hz * 2); set(this.eng.b.frequency, hz); set(this.eng.d.frequency, hz * 0.5); set(this.eng.f.frequency, 180 + rpm * 900 + throttle * 900); set(this.eng.g.gain, on ? 0.05 + throttle * 0.055 + rpm * 0.03 : 0);
    set(this.skid.gain, on && !loose ? skid * 0.16 : 0); set(this.dirt.gain, on && loose ? clamp(speed / 22, 0, 1) * 0.42 : 0); set(this.wind.gain, on ? clamp(speed / 55, 0, 1) ** 2 * 0.3 : 0); set(this.windF.frequency, 260 + speed * 16); set(this.rain.gain, on && rain ? 0.05 : 0);
  }
  private tone(freq: number, at: number, len: number, v: number, type: OscillatorType = 'sine', to = freq) {
    const c = this.c; if (!c) return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at; o.type = type; o.frequency.setValueAtTime(freq, t); if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g).connect(this.out); o.start(t); o.stop(t + len + 0.02);
  }
  private burst(freq: number, len: number, v: number, type: BiquadFilterType = 'lowpass') {
    const c = this.c; if (!c) return; const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime; s.buffer = this.noise; f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(freq * 0.25, t + len); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + len);
  }
  coin(chain: number) { const k = 2 ** (Math.min(chain, 9) / 12); this.tone(988 * k, 0, 0.09, 0.16, 'triangle'); this.tone(1480 * k, 0.065, 0.32, 0.17, 'triangle'); this.tone(2960 * k, 0.065, 0.2, 0.04); }
  load() { this.burst(420, 0.16, 0.4); this.tone(392, 0.05, 0.16, 0.14, 'triangle'); this.tone(587, 0.16, 0.26, 0.15, 'triangle'); }
  task() { [523, 659, 784, 1047].forEach((f, i) => { this.tone(f, i * 0.09, 0.4, 0.15, 'triangle'); this.tone(f * 1.5, i * 0.09, 0.25, 0.04); }); }
  crash(v: number) { const k = clamp(v / 16, 0.15, 1); this.burst(900 + k * 2200, 0.28 + k * 0.4, 0.35 + k * 0.6); this.tone(95, 0, 0.22, 0.4 * k, 'sine', 42); if (k > 0.4) this.burst(6000, 0.5, 0.12 * k, 'highpass'); }
  knock() { this.burst(1500, 0.12, 0.3, 'bandpass'); this.tone(210, 0, 0.09, 0.16, 'triangle', 90); }
  thud(v: number) { this.burst(240, 0.2, clamp(v / 9, 0.1, 0.7)); }
  horn(near = 1) { for (const f of [392, 494]) this.tone(f, 0, 0.42, 0.07 * near, 'sawtooth'); }
  splash() { this.burst(2400, 0.9, 0.5); }
  tick(low: boolean) { this.tone(low ? 1175 : 880, 0, 0.07, 0.1, 'square'); }
  end(won: boolean) { (won ? [523, 659, 784, 1047, 1319] : [440, 392, 330, 262]).forEach((f, i) => this.tone(f, i * (won ? 0.12 : 0.2), won ? 0.55 : 0.5, 0.16, 'triangle')); }
  press() { this.tone(520, 0, 0.05, 0.06, 'triangle'); }
  get running() { return this.live; }
}
