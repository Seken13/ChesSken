import type { Played } from './review';

/** Base de partidas no próprio aparelho (IndexedDB). Sem ela, vale só enquanto a página estiver aberta. */
let open: Promise<IDBDatabase | null> | undefined;
const db = () => (open ??= new Promise((ok) => {
  try {
    const r = indexedDB.open('chessken', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('partidas', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = r.onblocked = () => ok(null);
  } catch { ok(null); }
}));
const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
  const d = await db();
  if (!d) return;
  return new Promise((ok, no) => {
    const t = d.transaction('partidas', mode), r = f(t.objectStore('partidas'));
    t.oncomplete = () => ok(r ? r.result : undefined);
    t.onerror = t.onabort = () => no(t.error);
  });
};
export const allGames = async (): Promise<Played[]> => (await run<Played[]>('readonly', (s) => s.getAll())) ?? [];
export const putGames = (g: Played[]) => run('readwrite', (s) => { for (const x of g) s.put(x); });
export const clearGames = () => run('readwrite', (s) => { s.clear(); });
export const canSave = async () => !!(await db());
