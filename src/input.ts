import type { Drive } from './physics';
import { clamp } from './util';

export type Command = 'pause' | 'reset' | 'camera' | 'mute' | 'horn' | 'confirm';
const KEYS: Record<string, string> = { ArrowUp: 'go', KeyW: 'go', ArrowDown: 'stop', KeyS: 'stop', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'hand' };
const COMMANDS: Record<string, Command> = { KeyP: 'pause', Escape: 'pause', KeyR: 'reset', KeyC: 'camera', KeyM: 'mute', KeyH: 'horn', Enter: 'confirm' };

/** Keyboard, mouse and touch end up in the same four numbers. */
export class Input {
  private held = new Set<string>(); private mouse = { on: false, x: 0, go: false, stop: false }; private touch = { steer: 0, go: false, stop: false, hand: false }; private keySteer = 0;
  active = false;
  constructor(stage: HTMLElement, pad: HTMLElement, buttons: Record<'go' | 'stop' | 'hand', HTMLElement>, private command: (c: Command) => boolean, onTouch: () => void) {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = KEYS[e.code], c = COMMANDS[e.code];
      if (k && this.active) { this.held.add(k); e.preventDefault(); } else if (c && !e.repeat && this.command(c)) e.preventDefault();
    });
    addEventListener('keyup', (e) => { const k = KEYS[e.code]; if (k) this.held.delete(k); });
    addEventListener('blur', () => this.release());
    addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') onTouch(); }, { capture: true });
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
    const aim = (e: PointerEvent) => { this.mouse.x = clamp((e.clientX / innerWidth - 0.5) * 3, -1, 1); };
    stage.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || !this.active) return; stage.setPointerCapture(e.pointerId); this.mouse.on = true; if (e.button === 2) this.mouse.stop = true; else this.mouse.go = true; aim(e); });
    stage.addEventListener('pointermove', (e) => { if (this.mouse.on) { aim(e); this.mouse.go = (e.buttons & 1) > 0; this.mouse.stop = (e.buttons & 2) > 0; } });
    const up = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; if (e.button === 2) this.mouse.stop = false; else this.mouse.go = false; if (!e.buttons || e.type === 'pointercancel') this.mouse.on = this.mouse.go = this.mouse.stop = false; };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);

    const knob = pad.firstElementChild as HTMLElement, slide = (e: PointerEvent) => { const b = pad.getBoundingClientRect(), v = clamp(((e.clientX - b.left) / b.width - 0.5) * 2.5, -1, 1); this.touch.steer = Math.sign(v) * Math.abs(v) ** 1.25; knob.style.setProperty('--at', String(v)); };
    let id = -1;
    pad.addEventListener('pointerdown', (e) => { id = e.pointerId; pad.setPointerCapture(id); slide(e); e.preventDefault(); });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) slide(e); });
    const off = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; this.touch.steer = 0; knob.style.setProperty('--at', '0'); };
    pad.addEventListener('pointerup', off); pad.addEventListener('pointercancel', off);
    for (const k of ['go', 'stop', 'hand'] as const) {
      const b = buttons[k], set = (v: boolean) => { this.touch[k] = v; b.toggleAttribute('data-down', v); };
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); set(true); e.preventDefault(); });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => set(false));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  release() { this.held.clear(); this.mouse.on = this.mouse.go = this.mouse.stop = false; this.touch.steer = 0; this.touch.go = this.touch.stop = this.touch.hand = false; }
  read(dt: number): Drive {
    const h = this.held, want = (h.has('right') ? 1 : 0) - (h.has('left') ? 1 : 0), rate = (want === 0 || Math.sign(want) !== Math.sign(this.keySteer) ? 7 : 3.6) * dt; this.keySteer += clamp(want - this.keySteer, -rate, rate);
    return { steer: clamp(this.keySteer + this.touch.steer + (this.mouse.on ? this.mouse.x : 0), -1, 1), throttle: h.has('go') || this.mouse.go || this.touch.go ? 1 : 0, brake: h.has('stop') || this.mouse.stop || this.touch.stop ? 1 : 0, hand: h.has('hand') || this.touch.hand };
  }
}
