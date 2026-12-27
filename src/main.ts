import './style.css';
import { Sound } from './audio';
import { earn } from './earn';
import { Game, type Hud, type Result } from './game';
import { Input, type Command } from './input';
import { readIndex, readLevel, type Entry } from './levels';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const store = {
  get(k: string) { try { return localStorage.getItem(`cape-courier.${k}`); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(`cape-courier.${k}`, v); } catch { /* storage is blocked in this frame */ } },
};
const best = (id: string) => Number(store.get(`best.${id}`)) || 0;
const number = (n: number) => n.toLocaleString('en-US');
const bestText = (id: string) => (best(id) ? `Best ${number(best(id))}` : '');
const write = (el: HTMLElement, s: string) => { if (el.textContent !== s) el.textContent = s; };

const menu = $('menu'), hudBox = $('hud'), paused = $('paused'), over = $('over'), loading = $('loading'), startButton = $<HTMLButtonElement>('start'), stage = $<HTMLCanvasElement>('stage'), tally = $('tally');
let entries: Entry[] = [], chosen = '', shown = '', ready: Promise<boolean> = Promise.resolve(false), busy = false, toastTimer = 0;
let game: Game;

const hud: Hud = {
  map: $<HTMLCanvasElement>('map'),
  time(s) { const n = Math.ceil(s); write($('time'), `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`); $('clock').classList.toggle('low', n <= 10); },
  coins(n, pop) { write($('coins'), String(n)); if (pop) { tally.classList.remove('pop'); void tally.offsetWidth; tally.classList.add('pop'); } },
  tasks(n, of) { write($('tasks'), `${n}/${of}`); },
  job(what, where) { write($('job-what'), what); write($('job-where'), where); },
  dash(kmh, health) { write($('speed'), String(Math.round(kmh))); $<HTMLMeterElement>('health').value = health; },
  points(n) { write($('points'), `${number(n)} points`); },
  toast(text, ms = 2000) { const t = $('toast'); write(t, text); t.classList.add('show'); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => t.classList.remove('show'), ms); },
  flash(on) { $('flash').classList.toggle('show', on); },
  over(r: Result) {
    const old = best(chosen), record = r.score > old; if (record) store.set(`best.${chosen}`, String(r.score));
    write($('over-title'), r.title); write($('over-why'), r.why); write($('over-score'), number(r.score)); write($('over-best'), record ? 'points, a new best' : `points, best ${number(old)}`);
    write($('over-coins'), `${r.coins} of ${r.coinsOf}`); write($('over-tasks'), `${r.tasks} of ${r.tasksOf}`); write($('over-clean'), String(r.clean)); write($('over-time'), `${r.time} s`);
    $('next').hidden = !(r.won && nextLevel()); $('toast').classList.remove('show');
    window.setTimeout(() => { if (game.mode !== 'over') return; hudBox.hidden = true; over.hidden = false; $('again').focus({ preventScroll: true }); }, 900);
  },
};
const sound = new Sound(); sound.muted = store.get('muted') === '1';
const touchMode = () => document.documentElement.classList.add('on-touch');
if (matchMedia('(pointer: coarse)').matches) touchMode();
const input = new Input(stage, $('pad'), { go: $('t-go'), stop: $('t-stop'), hand: $('t-hand') }, command, touchMode);

function nextLevel() { const i = entries.findIndex((e) => e.id === chosen); return i >= 0 ? entries[i + 1] : undefined; }
function setMute(m: boolean) { sound.mute(m); store.set('muted', m ? '1' : '0'); $('mute').setAttribute('aria-pressed', String(m)); }
function setPause(on: boolean) {
  if (game?.mode !== 'play' || game.paused === on) return;
  game.pause(on); paused.hidden = !on; hudBox.inert = on; (on ? $('resume') : stage).focus({ preventScroll: true });
}
/** Keyboard commands. Returns true when the key was used. */
function command(c: Command) {
  if (c === 'mute') { setMute(!sound.muted); return true; }
  if (c === 'confirm') { if (menu.hidden || document.activeElement?.tagName === 'BUTTON') return false; void start(); return true; }
  if (game?.mode !== 'play') return false;
  if (c === 'pause') { setPause(!game.paused); return true; }
  if (game.paused) return false;
  if (c === 'reset') game.recover(5, 'Back on the road. That cost 5 seconds.'); else if (c === 'camera') game.nextCamera(); else if (c === 'horn') sound.horn();
  return true;
}
const painted = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/** Drops a level that breaks the rules and moves on to its neighbour. */
function drop(id: string) {
  const i = entries.findIndex((e) => e.id === id); if (i < 0) return;
  entries.splice(i, 1); $(`level-${id}`)?.closest('.level')?.remove(); if (chosen === id) choose((entries[i] ?? entries[i - 1])?.id ?? '');
}
function choose(id: string) {
  chosen = id; startButton.disabled = !id;
  if (!id) { ready = Promise.resolve(false); loading.textContent = 'No playable level found. Check levels/index.json.'; loading.hidden = false; return; }
  const radio = $<HTMLInputElement>(`level-${id}`); if (radio) { radio.checked = true; radio.closest('.level')?.scrollIntoView({ block: 'nearest' }); } store.set('level', id);
  ready = (async (): Promise<boolean> => {
    const level = await readLevel(id); if (chosen !== id) return ready;
    if (!level) { drop(id); return ready; }
    if (shown !== id) { loading.hidden = false; await painted(); await painted(); if (chosen !== id) return ready; game.load(level); shown = id; }
    loading.hidden = true; return true;
  })();
}
async function start() {
  if (busy) return; busy = true; sound.wake(); sound.press();
  try {
    if (!(await ready)) return;
    menu.hidden = over.hidden = paused.hidden = true; hudBox.hidden = hudBox.inert = false; game.start(); stage.focus({ preventScroll: true });
  } finally { busy = false; }
}
function toMenu() {
  game.leave(); over.hidden = paused.hidden = hudBox.hidden = true; menu.hidden = false;
  for (const e of entries) write(document.querySelector<HTMLElement>(`[data-best="${e.id}"]`)!, bestText(e.id));
  startButton.focus({ preventScroll: true });
}
function list() {
  const span = (cls: string, text: string) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; return s; };
  for (const e of entries) {
    const row = document.createElement('label'), radio = document.createElement('input'), top = span('best', bestText(e.id));
    row.className = 'level'; radio.type = 'radio'; radio.name = 'level'; radio.value = e.id; radio.id = `level-${e.id}`; top.dataset.best = e.id;
    radio.addEventListener('change', () => choose(e.id)); row.append(radio, span('name', e.name), top); if (e.note) row.append(span('note', e.note));
    $('levels').append(row);
  }
}

startButton.addEventListener('click', () => void start());
for (const id of ['restart', 'again']) $(id).addEventListener('click', () => void start());
for (const id of ['leave', 'menu-back']) $(id).addEventListener('click', toMenu);
$('next').addEventListener('click', () => { const n = nextLevel(); if (n) { choose(n.id); void start(); } });
$('resume').addEventListener('click', () => setPause(false));
$('pause').addEventListener('click', () => setPause(true));
$('mute').addEventListener('click', () => setMute(!sound.muted));
$('unstick').addEventListener('click', () => { setPause(false); game.recover(5, 'Back on the road. That cost 5 seconds.'); });
for (const d of [paused, over]) d.addEventListener('keydown', (e) => { // keep Tab inside the open dialog
  if (e.key !== 'Tab') return;
  const all = [...d.querySelectorAll('button')].filter((b) => b.offsetParent), a = all[0], z = all[all.length - 1];
  if (e.shiftKey && document.activeElement === a) { z.focus(); e.preventDefault(); } else if (!e.shiftKey && document.activeElement === z) { a.focus(); e.preventDefault(); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) setPause(true); });
addEventListener('blur', () => setPause(true));
addEventListener('pagehide', () => earn.end());
setMute(sound.muted);

async function boot() {
  try { game = new Game(stage, input, sound, hud); } catch { startButton.disabled = true; loading.textContent = 'This browser cannot show 3D graphics. Turn on WebGL 2 or try another browser.'; loading.hidden = false; return; }
  try { entries = await readIndex(); } catch { entries = []; }
  list(); const last = store.get('level'); choose((entries.find((e) => e.id === last) ?? entries[0])?.id ?? '');
  let then = performance.now();
  const tick = (now: number) => { requestAnimationFrame(tick); const dt = (now - then) / 1000; then = now; game.frame(dt); };
  requestAnimationFrame(tick);
  if (await ready) for (const e of [...entries]) if (!(await readLevel(e.id))) drop(e.id); // the rest of the list is checked while the menu is open
  if (import.meta.env.MODE === 'test') Object.assign(window, { cc: { game, sound, input } });
}
void boot();
