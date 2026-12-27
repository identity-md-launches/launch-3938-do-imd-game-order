import { checkLevel, type Level } from '../tools/level-rules.mjs';

export interface Entry { id: string; name: string; note?: string }

const read = async (file: string): Promise<unknown> => {
  const r = await fetch(new URL(`./levels/${file}`, document.baseURI));
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return r.json();
};

/** The level list. The menu shows what is in this file and nothing else. */
export async function readIndex(): Promise<Entry[]> {
  const data = await read('index.json'), seen = new Set<string>();
  if (!Array.isArray(data)) return [];
  return data.filter((e): e is Entry => {
    const good = typeof e?.id === 'string' && /^[a-z0-9-]{1,32}$/.test(e.id) && typeof e.name === 'string' && !seen.has(e.id);
    if (good) seen.add(e.id);
    return good;
  });
}

const store = new Map<string, Promise<Level | null>>();
/** One level, or null when the file is missing or breaks a rule from tools/level-rules.mjs. */
export function readLevel(id: string): Promise<Level | null> {
  const old = store.get(id); if (old) return old;
  const next = read(`${id}.json`).then((data) => {
    const bad = checkLevel(data, id);
    if (bad.length) console.info(`Level ${id} skipped. ${bad[0]}`);
    return bad.length ? null : (data as Level);
  }).catch(() => null);
  store.set(id, next); return next;
}
