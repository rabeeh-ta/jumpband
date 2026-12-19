// A recording session: every sample from the band, indexed by its sequence number since startSeq.
// Samples can arrive out of order (catch-up after a dropout), so everything is placed by index.

import { STATUS } from './analysis.js';

export const CHUNK = 2000; // samples per stored chunk (10 s at 200 Hz)

export class Session {
  constructor(meta) {
    this.meta = {
      id: meta.id || `s_${Date.now()}`,
      startedAt: meta.startedAt || Date.now(),
      endedAt: null,
      status: 'active', // 'active' | 'done'
      deviceName: meta.deviceName || 'JumpBand',
      boot: meta.boot ?? null,
      startSeq: meta.startSeq ?? 0,
      hz: meta.hz || 200,
      accRange: meta.accRange || 16,
      gyrRange: meta.gyrRange || 2000,
      wallOffsetMs: meta.wallOffsetMs ?? null, // wall clock ms of seq 0 (best estimate)
      markers: meta.markers || [], // { seq, wallMs, source }
      n: meta.n || 0,
      summary: meta.summary || null,
      demo: !!meta.demo,
      ...meta,
    };
    this.cap = 0;
    this.raw = new Int16Array(0);
    this.status = new Uint8Array(0);
    this.amag = new Float32Array(0);
    this.gmag = new Float32Array(0);
    this.firstGap = 0; // every index below this is filled
    this.dirtyChunks = new Set();
    this.version = 0; // bumps on every change, so the UI knows when to re-analyze
    this.ensure(Math.max(this.meta.n, 60 * 200));
    this.aS = this.meta.accRange / 32768;
    this.gS = this.meta.gyrRange / 32768;
  }

  get n() {
    return this.meta.n;
  }

  ensure(size) {
    if (size <= this.cap) return;
    const cap = Math.max(size, Math.ceil(this.cap * 1.5), 60 * 200);
    const grow = (Arr, old, k) => {
      const a = new Arr(cap * k);
      a.set(old);
      return a;
    };
    this.raw = grow(Int16Array, this.raw, 6);
    this.status = grow(Uint8Array, this.status, 1);
    const am = new Float32Array(cap).fill(NaN);
    am.set(this.amag);
    const gm = new Float32Array(cap).fill(NaN);
    gm.set(this.gmag);
    this.amag = am;
    this.gmag = gm;
    this.cap = cap;
  }

  // Samples packet: view = DataView of the notification, 12-byte samples starting at `offset`.
  addSamples(seq, count, view, offset) {
    let idx = seq - this.meta.startSeq;
    let k0 = 0;
    if (idx < 0) {
      k0 = -idx;
      idx = 0;
    }
    if (k0 >= count) return;
    const end = seq - this.meta.startSeq + count;
    this.ensure(end);
    for (let k = k0; k < count; k++) {
      const i = seq - this.meta.startSeq + k;
      const o = offset + k * 12;
      const r = i * 6;
      for (let j = 0; j < 6; j++) this.raw[r + j] = view.getInt16(o + j * 2, true);
      this.status[i] = STATUS.SAMPLE;
      this.amag[i] = Math.hypot(this.raw[r], this.raw[r + 1], this.raw[r + 2]) * this.aS;
      this.gmag[i] = Math.hypot(this.raw[r + 3], this.raw[r + 4], this.raw[r + 5]) * this.gS;
      this.dirtyChunks.add(Math.floor(i / CHUNK));
    }
    if (end > this.meta.n) this.meta.n = end;
    this.advanceGap();
    this.version++;
  }

  // Band was still for seq..end-1: fill as idle (1 g, no rotation) where nothing better exists.
  addIdle(seq, end) {
    const a = Math.max(0, seq - this.meta.startSeq);
    const b = end - this.meta.startSeq;
    if (b <= a) return;
    this.ensure(b);
    for (let i = a; i < b; i++) {
      if (this.status[i] === STATUS.SAMPLE) continue;
      this.status[i] = STATUS.IDLE;
      this.amag[i] = 1;
      this.gmag[i] = 0;
    }
    for (let c = Math.floor(a / CHUNK); c <= Math.floor((b - 1) / CHUNK); c++) this.dirtyChunks.add(c);
    if (b > this.meta.n) this.meta.n = b;
    this.advanceGap();
    this.version++;
  }

  advanceGap() {
    while (this.firstGap < this.meta.n && this.status[this.firstGap] !== STATUS.MISSING) this.firstGap++;
  }

  // The band no longer has data before `seq` (its rolling memory moved on): stop asking for it.
  giveUpBefore(seq) {
    const idx = seq - this.meta.startSeq;
    if (idx > this.firstGap) {
      this.firstGap = Math.min(idx, this.meta.n);
      this.advanceGap();
    }
  }

  // Sequence number the band should stream from to fill the first hole (or continue live).
  resumeSeq() {
    return this.meta.startSeq + this.firstGap;
  }

  missingCount() {
    let m = 0;
    for (let i = this.firstGap; i < this.meta.n; i++) if (this.status[i] === STATUS.MISSING) m++;
    return m;
  }

  // Live packets arrive with a small delay; the smallest (arrival - sample time) is the best clock anchor.
  noteArrival(seq, count, arrivalMs) {
    const off = arrivalMs - ((seq + count) * 1000) / this.meta.hz;
    if (this.meta.wallOffsetMs === null || off < this.meta.wallOffsetMs) this.meta.wallOffsetMs = off;
  }

  wallMsAt(index) {
    if (this.meta.wallOffsetMs === null) return this.meta.startedAt + (index * 1000) / this.meta.hz;
    return this.meta.wallOffsetMs + ((this.meta.startSeq + index) * 1000) / this.meta.hz;
  }

  addMarker(seq, source) {
    this.meta.markers.push({ seq, index: seq - this.meta.startSeq, wallMs: Date.now(), source });
    this.version++;
  }

  analysisInput() {
    return {
      raw: this.raw,
      status: this.status,
      n: this.meta.n,
      hz: this.meta.hz,
      accRange: this.meta.accRange,
      gyrRange: this.meta.gyrRange,
      features: { amag: this.amag, gmag: this.gmag },
    };
  }

  chunkData(c) {
    const a = c * CHUNK, b = Math.min(this.meta.n, a + CHUNK);
    return { raw: this.raw.slice(a * 6, b * 6), status: this.status.slice(a, b) };
  }

  loadChunk(c, raw, status) {
    const a = c * CHUNK;
    this.ensure(a + status.length);
    this.raw.set(raw, a * 6);
    this.status.set(status, a);
    for (let i = a; i < a + status.length; i++) {
      if (this.status[i] === STATUS.SAMPLE) {
        const r = i * 6;
        this.amag[i] = Math.hypot(this.raw[r], this.raw[r + 1], this.raw[r + 2]) * this.aS;
        this.gmag[i] = Math.hypot(this.raw[r + 3], this.raw[r + 4], this.raw[r + 5]) * this.gS;
      } else if (this.status[i] === STATUS.IDLE) {
        this.amag[i] = 1;
        this.gmag[i] = 0;
      }
    }
  }

  // CSV for training: one row per sample, physical units, wall clock time for lining up with video.
  toCSV() {
    const { hz } = this.meta;
    const lines = ['index,seq,t_s,wall_ms,status,ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps'];
    const names = ['missing', 'sample', 'idle'];
    for (let i = 0; i < this.meta.n; i++) {
      const st = this.status[i];
      if (st === STATUS.MISSING) continue;
      const r = i * 6;
      const vals = st === STATUS.SAMPLE
        ? [0, 1, 2].map((j) => (this.raw[r + j] * this.aS).toFixed(4)).concat([3, 4, 5].map((j) => (this.raw[r + j] * this.gS).toFixed(2)))
        : ['', '', '', '', '', ''];
      lines.push(`${i},${this.meta.startSeq + i},${(i / hz).toFixed(3)},${Math.round(this.wallMsAt(i))},${names[st]},${vals.join(',')}`);
    }
    return lines.join('\n');
  }
}
