// Optional cloud backup. Signing in with Google (the server's /auth/google) saves every finished
// session in full, the profile and the badges to the account, and brings them back on another phone.
// Signed out, or where there is no server (a plain static server in development), nothing here sends
// anything. The phone's copy is the working copy: sync runs in the background, never holds up
// recording or finishing a session, and whatever fails is retried later.

import * as store from './store.js';
import { CHUNK } from './session.js';

const K_ME = 'cloud.me'; // last known account, so Settings can show it offline
const K_SYNCED = 'cloud.synced'; // { sessionId: accountKey }: uploaded to, or downloaded from, that account
const K_DELETES = 'cloud.deletes'; // [{ id, key }]: deletions still to send to that account
const K_PROFILE_AT = 'profileAt'; // ms of the last profile edit on this phone

const read = (k, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (k, v) => {
  try {
    v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v));
  } catch {}
};

export const events = new EventTarget(); // 'change': account or sync status · 'data': new data on this phone
export const acct = {
  available: null, // null: not checked yet · false: no server here · true
  me: read(K_ME, null), // { key, email, name, avatar, share, owner } or null
  syncing: false,
  pending: 0, // finished sessions on this phone not uploaded yet
  backedUp: 0, // sessions of this account on this phone
  offline: !navigator.onLine,
  error: null,
};

const emit = (type) => events.dispatchEvent(new Event(type));

class HttpError extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}

async function api(path, { method = 'GET', json, body, binary = false, timeoutMs = 30000 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const headers = { 'X-Jump': '1' };
    if (json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (body) headers['Content-Type'] = 'application/octet-stream';
    const res = await fetch(path, { method, headers, body, credentials: 'same-origin', cache: 'no-store', signal: ctl.signal });
    if (!res.ok) {
      let msg = `${res.status}`;
      try {
        msg = (await res.json()).error || msg;
      } catch {}
      throw new HttpError(res.status, msg);
    }
    if (res.status === 204) return null;
    return binary ? res.arrayBuffer() : res.json();
  } finally {
    clearTimeout(timer);
  }
}

function setMe(me) {
  acct.me = me ? { key: me.key, email: me.email, name: me.name, avatar: me.avatar || '', share: !!me.share, owner: !!me.owner } : null;
  write(K_ME, acct.me);
  countLocal();
}

async function countLocal() {
  const key = acct.me?.key;
  const synced = read(K_SYNCED, {});
  let pending = 0, backedUp = 0;
  try {
    for (const m of await store.listSessions()) {
      if (synced[m.id] && synced[m.id] === key) backedUp++;
      else if (key && !synced[m.id] && isUploadable(m)) pending++;
    }
  } catch {}
  acct.pending = pending;
  acct.backedUp = backedUp;
  emit('change');
}

const isUploadable = (m) => m.status === 'done' && !m.demo && !m.remote;

// ---------- account ----------

let started = false;
export async function init() {
  if (!started) {
    started = true;
    addEventListener('online', () => {
      acct.offline = false;
      refresh();
    });
    addEventListener('offline', () => {
      acct.offline = true;
      emit('change');
    });
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh());
  }
  await refresh();
}

let refreshing = null;
async function refresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const res = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store' });
      const json = (res.headers.get('content-type') || '').includes('application/json');
      if (!res.ok || !json) throw new HttpError(res.status, 'no server');
      const me = await res.json();
      acct.available = true;
      acct.offline = false;
      setMe(me.signedIn ? me : null);
    } catch (e) {
      if (e instanceof HttpError && (e.status === 404 || e.status === 200)) {
        acct.available = false; // no backup server at this address (a plain static server)
        acct.me = null;
      } else if (!(e instanceof HttpError)) acct.offline = true; // offline: keep showing the account we knew
      emit('change'); // a server error (5xx) changes nothing: try again later
    }
  })();
  try {
    await refreshing;
  } finally {
    refreshing = null;
  }
  if (acct.me && acct.available) sync();
}

export function signIn() {
  location.assign('/auth/google');
}

export async function signOut() {
  try {
    await api('/auth/signout', { method: 'POST' });
  } catch {}
  setMe(null);
}

export async function setShare(on) {
  if (!acct.me) return;
  const was = acct.me.share;
  acct.me.share = on;
  write(K_ME, acct.me);
  try {
    await api('/api/me', { method: 'PUT', json: { share: on } });
  } catch (e) {
    acct.me.share = was;
    write(K_ME, acct.me);
    emit('change');
    throw new Error(acct.offline ? 'Connect to the internet to change this' : "Couldn't save that. Try again.");
  }
  emit('change');
}

// Deletes everything saved in the account; this phone keeps its sessions and signs out. Signing in
// again later uploads them afresh.
export async function deleteCloud() {
  const key = acct.me?.key;
  await api('/api/me', { method: 'DELETE' });
  const synced = read(K_SYNCED, {});
  for (const id of Object.keys(synced)) if (synced[id] === key) delete synced[id];
  write(K_SYNCED, synced);
  write(K_DELETES, read(K_DELETES, []).filter((d) => d.key !== key));
  setMe(null);
}

// ---------- sync ----------

let running = false, again = false, retryTimer = 0, backoffMs = 0, pulledFor = null, profileTimer = 0;

export async function sync() {
  if (!acct.me || !acct.available) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  acct.syncing = true;
  clearTimeout(retryTimer);
  emit('change');
  try {
    do {
      again = false;
      const key = acct.me?.key;
      if (!key) break;
      await flushDeletes(key);
      if (pulledFor !== key) {
        await pullSessions(key);
        pulledFor = key;
      }
      await syncProfile();
      await pushSessions(key);
    } while (again && acct.me);
    acct.error = null;
    backoffMs = 0;
  } catch (e) {
    if (e.status === 401) {
      setMe(null); // signed out elsewhere, or the sign-in expired
    } else {
      acct.error = e.status ? "Couldn't upload. Trying again soon." : null; // no status: offline or timed out
      backoffMs = Math.min(10 * 60e3, backoffMs ? backoffMs * 2 : 30e3);
      retryTimer = setTimeout(sync, backoffMs);
    }
    console.warn('cloud sync', e);
  } finally {
    running = false;
    acct.syncing = false;
    await countLocal();
  }
}

// The profile or badges changed on this phone.
export function profileChanged() {
  try {
    localStorage.setItem(K_PROFILE_AT, String(Date.now()));
  } catch {}
  badgesChanged();
}
export function badgesChanged() {
  if (!acct.me) return;
  clearTimeout(profileTimer);
  profileTimer = setTimeout(sync, 1500);
}

// A session was deleted on this phone: delete it from the account it was saved to as well.
export function sessionDeleted(id) {
  const synced = read(K_SYNCED, {});
  const key = synced[id] || acct.me?.key;
  delete synced[id];
  write(K_SYNCED, synced);
  if (key) {
    write(K_DELETES, [...read(K_DELETES, []).filter((d) => d.id !== id), { id, key }]);
    sync();
  }
  countLocal();
}

async function flushDeletes(key) {
  for (const d of read(K_DELETES, [])) {
    if (d.key !== key) continue;
    await api(`/api/sessions/${encodeURIComponent(d.id)}`, { method: 'DELETE' });
    write(K_DELETES, read(K_DELETES, []).filter((x) => !(x.id === d.id && x.key === d.key)));
  }
}

// Sessions in the account that this phone doesn't have: their info now, their raw data when opened.
async function pullSessions(key) {
  const { sessions } = await api('/api/sessions');
  const local = new Set((await store.listSessions()).map((m) => m.id));
  const deleting = new Set(read(K_DELETES, []).map((d) => d.id));
  const synced = read(K_SYNCED, {});
  let added = 0;
  for (const { id, meta } of sessions) {
    if (local.has(id) || deleting.has(id) || !meta || meta.id !== id) continue;
    await store.putMeta({ ...meta, remote: true });
    synced[id] = key;
    added++;
  }
  if (added) {
    write(K_SYNCED, { ...read(K_SYNCED, {}), ...synced });
    emit('data');
  }
}

async function pushSessions(key) {
  const todo = (await store.listSessions()).filter((m) => isUploadable(m) && !read(K_SYNCED, {})[m.id]);
  acct.pending = todo.length;
  emit('change');
  for (const m of todo.reverse()) { // oldest first
    if (acct.me?.key !== key) return; // signed out meanwhile
    const { have } = await api(`/api/sessions/${encodeURIComponent(m.id)}`, { method: 'PUT', json: m });
    const got = new Set(have);
    const n = Math.ceil(m.n / CHUNK);
    for (let c = 0; c < n; c++) {
      if (got.has(c)) continue;
      const len = Math.min(CHUNK, m.n - c * CHUNK);
      const v = await store.getChunk(m.id, c);
      const body = new Uint8Array(len * 13); // raw (len × 6 int16 LE) then status (len bytes)
      if (v) {
        const raw = new Int16Array(body.buffer, 0, len * 6);
        raw.set(v.raw.subarray(0, Math.min(v.raw.length, len * 6)));
        body.set(v.status.subarray(0, Math.min(v.status.length, len)), len * 12);
      }
      await api(`/api/sessions/${encodeURIComponent(m.id)}/chunks/${c}`, { method: 'PUT', body });
    }
    if (!(await store.getMeta(m.id))) { // deleted on the phone while uploading
      sessionDeleted(m.id);
      continue;
    }
    write(K_SYNCED, { ...read(K_SYNCED, {}), [m.id]: key });
    acct.pending = Math.max(0, acct.pending - 1);
    acct.backedUp++;
    emit('change');
  }
}

// Profile: the most recent edit wins. Badges: every unlocked badge, with its earliest date.
async function syncProfile() {
  const server = await api('/api/profile');
  const localP = read('profile', {}) || {};
  const localB = read('badges', {}) || {};
  const localAt = +localStorage.getItem(K_PROFILE_AT) || 0;
  const serverAt = server.updatedAt || 0;

  let profile = localP, at = localAt;
  if (serverAt > localAt) {
    profile = server.profile || {};
    at = serverAt;
  }
  const badges = { ...localB };
  for (const [k, v] of Object.entries(server.badges || {})) if (!badges[k] || v < badges[k]) badges[k] = v;

  let newHere = false;
  if (!same(profile, localP)) {
    write('profile', profile);
    newHere = true;
  }
  if (at !== localAt) localStorage.setItem(K_PROFILE_AT, String(at));
  if (!same(badges, localB)) {
    write('badges', badges);
    newHere = true;
  }
  if (newHere) emit('data');
  if (at !== serverAt || !same(profile, server.profile || {}) || !same(badges, server.badges || {})) {
    await api('/api/profile', { method: 'PUT', json: { profile, badges, updatedAt: at } });
  }
}

function same(a, b) {
  const norm = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  return norm(a) === norm(b);
}

// ---------- sessions saved only in the account ----------

// True when the session's raw data still has to come down from the account.
export async function isRemote(id) {
  return !!(await store.getMeta(id))?.remote;
}

// Downloads a session's raw data so it opens like any other (and offline from then on).
export async function download(id) {
  const meta = await store.getMeta(id);
  if (!meta?.remote) return;
  if (!acct.me) throw new Error('Sign in to open this session');
  if (acct.offline || !navigator.onLine) throw new Error('Connect to the internet to open this session');
  const n = Math.ceil(meta.n / CHUNK);
  const out = [];
  let next = 0;
  const worker = async () => {
    while (next < n) {
      const c = next++;
      try {
        const buf = await api(`/api/sessions/${encodeURIComponent(id)}/chunks/${c}`, { binary: true });
        const len = buf.byteLength / 13;
        out.push([c, { raw: new Int16Array(buf.slice(0, len * 12)), status: new Uint8Array(buf.slice(len * 12)) }]);
      } catch (e) {
        if (e.status !== 404) throw e; // never uploaded: stays missing
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(6, n) }, worker));
  } catch (e) {
    throw new Error(e.status ? "Couldn't download this session. Try again." : 'Connect to the internet to open this session');
  }
  await store.putChunks(id, out);
  const local = { ...meta };
  delete local.remote;
  await store.putMeta(local);
}
