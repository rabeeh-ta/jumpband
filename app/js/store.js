// Sessions are kept on the phone in IndexedDB: metadata in 'sessions', raw data in 10 s chunks.

import { Session } from './session.js';

const DB_NAME = 'jumpband';
let dbp = null;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        d.createObjectStore('sessions', { keyPath: 'id' });
        d.createObjectStore('chunks');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

function tx(stores, mode, fn) {
  return db().then(
    (d) =>
      new Promise((resolve, reject) => {
        const t = d.transaction(stores, mode);
        const out = fn(t);
        t.oncomplete = () => resolve(out);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

const reqP = (r) => new Promise((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));

// Ask the browser not to evict our data when the phone is low on space.
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {}
  return false;
}

export async function saveSession(session, all = false) {
  const chunks = all
    ? Array.from({ length: Math.ceil(session.n / 2000) }, (_, i) => i)
    : [...session.dirtyChunks];
  session.dirtyChunks.clear();
  const meta = { ...session.meta };
  await tx(['sessions', 'chunks'], 'readwrite', (t) => {
    t.objectStore('sessions').put(meta);
    const cs = t.objectStore('chunks');
    for (const c of chunks) cs.put(session.chunkData(c), `${meta.id}:${c}`);
  });
}

export async function listSessions() {
  const all = await tx(['sessions'], 'readonly', (t) => reqP(t.objectStore('sessions').getAll()));
  return (await all).sort((a, b) => b.startedAt - a.startedAt);
}

export async function loadSession(id) {
  const d = await db();
  const meta = await reqP(d.transaction('sessions').objectStore('sessions').get(id));
  if (!meta) return null;
  const s = new Session(meta);
  const nChunks = Math.ceil(meta.n / 2000);
  const store = d.transaction('chunks').objectStore('chunks');
  const parts = await Promise.all(
    Array.from({ length: nChunks }, (_, c) => reqP(store.get(`${id}:${c}`)).then((v) => [c, v])),
  );
  for (const [c, v] of parts) if (v) s.loadChunk(c, v.raw, v.status);
  s.firstGap = 0;
  s.advanceGap();
  return s;
}

export async function deleteSession(id, n) {
  await tx(['sessions', 'chunks'], 'readwrite', (t) => {
    t.objectStore('sessions').delete(id);
    const cs = t.objectStore('chunks');
    for (let c = 0; c < Math.ceil(n / 2000) + 1; c++) cs.delete(`${id}:${c}`);
  });
}

// ---------- for cloud backup (cloud.js) ----------

export async function getMeta(id) {
  const d = await db();
  return reqP(d.transaction('sessions').objectStore('sessions').get(id));
}

export async function putMeta(meta) {
  await tx(['sessions'], 'readwrite', (t) => t.objectStore('sessions').put(meta));
}

// One stored chunk ({ raw: Int16Array, status: Uint8Array }), or undefined.
export async function getChunk(id, c) {
  const d = await db();
  return reqP(d.transaction('chunks').objectStore('chunks').get(`${id}:${c}`));
}

// [[c, { raw, status }], ...] downloaded from the account.
export async function putChunks(id, list) {
  await tx(['chunks'], 'readwrite', (t) => {
    const cs = t.objectStore('chunks');
    for (const [c, v] of list) cs.put(v, `${id}:${c}`);
  });
}

export async function storageEstimate() {
  try {
    return await navigator.storage.estimate();
  } catch {
    return null;
  }
}
