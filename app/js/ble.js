// Connection to the JumpBand over Web Bluetooth.
// Events: 'status' {state, detail}, 'info' {info}, 'samples' {seq, count, flags, view, offset, arrival},
//         'idle' {seq, end, flags, arrival}

export const SVC = '6a756d70-0000-4a52-8000-000000000001';
const DATA = '6a756d70-0000-4a52-8000-000000000002';
const CTRL = '6a756d70-0000-4a52-8000-000000000003';
const INFO = '6a756d70-0000-4a52-8000-000000000004';
export const LIVE = 0xffffffff;

export const bluetoothSupported = () => !!navigator.bluetooth;

function emit(target, type, detail) {
  target.dispatchEvent(new CustomEvent(type, { detail }));
}

function parsePacket(target, view, arrival) {
  if (view.byteLength < 6) return;
  const seq = view.getUint32(0, true);
  const count = view.getUint8(4);
  const flags = view.getUint8(5);
  if (flags & 0x02) {
    if (view.byteLength >= 10) emit(target, 'idle', { seq, end: view.getUint32(6, true), flags, arrival });
  } else if (count > 0 && view.byteLength >= 6 + count * 12) {
    emit(target, 'samples', { seq, count, flags, view, offset: 6, arrival });
  }
}

export class Band extends EventTarget {
  constructor() {
    super();
    this.device = null;
    this.chars = null;
    this.info = null;
    this.state = 'idle';
    this.wantConnected = false;
    this.queue = Promise.resolve();
    this.stats = { packets: 0, bytes: 0, idlePackets: 0, reconnects: 0 };
    this.onValue = (e) => {
      this.stats.packets++;
      this.stats.bytes += e.target.value.byteLength;
      parsePacket(this, e.target.value, performance.timeOrigin + e.timeStamp);
    };
    this.onDisconnect = () => this.handleDisconnect();
  }

  get name() {
    return this.device?.name || 'JumpBand';
  }

  setState(state, detail = '') {
    this.state = state;
    emit(this, 'status', { state, detail });
  }

  // Serialize GATT operations: Chrome rejects overlapping ones.
  op(fn) {
    const p = this.queue.then(fn, fn);
    this.queue = p.catch(() => {});
    return p;
  }

  async connect() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [SVC] }, { namePrefix: 'JumpBand' }],
      optionalServices: [SVC],
    });
    this.device.addEventListener('gattserverdisconnected', this.onDisconnect);
    this.wantConnected = true;
    await this.open();
  }

  // After a reload: reconnect to a band this site was already allowed to use, without the picker.
  // Uses Chrome's getDevices() + watchAdvertisements() (experimental). Resolves false when that isn't
  // possible (API missing, no remembered band, band not heard within timeoutMs); the user taps Connect.
  async reconnectKnown(timeoutMs = 15000) {
    if (!navigator.bluetooth?.getDevices) return false;
    const dev = (await navigator.bluetooth.getDevices()).find((d) => (d.name || '').startsWith('JumpBand'));
    if (!dev) return false;
    this.device = dev;
    this.setState('connecting', 'looking for the band');
    // Chrome connects to a remembered device only after hearing it advertise.
    if (dev.watchAdvertisements) {
      const heard = await new Promise((resolve) => {
        const ac = new AbortController();
        const done = (v) => { clearTimeout(timer); ac.abort(); resolve(v); };
        const timer = setTimeout(() => done(false), timeoutMs);
        dev.addEventListener('advertisementreceived', () => done(true), { once: true });
        dev.watchAdvertisements({ signal: ac.signal }).catch(() => done(true)); // can't watch: just try
      });
      if (!heard) { this.setState('idle'); return false; }
    }
    dev.addEventListener('gattserverdisconnected', this.onDisconnect);
    this.wantConnected = true;
    try {
      await this.open();
    } catch {
      this.wantConnected = false;
      dev.removeEventListener('gattserverdisconnected', this.onDisconnect);
      if (dev.gatt.connected) dev.gatt.disconnect();
      this.setState('idle');
      return false;
    }
    return true;
  }

  async open() {
    this.setState('connecting');
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(SVC);
    const [data, ctrl, info] = await Promise.all([DATA, CTRL, INFO].map((u) => svc.getCharacteristic(u)));
    this.chars = { data, ctrl, info };
    data.addEventListener('characteristicvaluechanged', this.onValue);
    await data.startNotifications();
    await this.readInfo();
    this.setState('connected');
  }

  async readInfo() {
    const v = await this.op(() => this.chars.info.readValue());
    this.info = JSON.parse(new TextDecoder().decode(v));
    emit(this, 'info', { info: this.info });
    return this.info;
  }

  streamFrom(seq, sendAll = false) {
    const b = new Uint8Array(6);
    b[0] = 0x53; // 'S'
    new DataView(b.buffer).setUint32(1, seq >>> 0, true);
    b[5] = sendAll ? 1 : 0;
    return this.op(() => this.chars.ctrl.writeValueWithResponse(b));
  }

  mark() {
    return this.op(() => this.chars.ctrl.writeValueWithResponse(Uint8Array.of(0x4d)));
  }

  async handleDisconnect() {
    this.chars = null;
    if (!this.wantConnected) {
      this.setState('disconnected');
      return;
    }
    // Keep trying: the band keeps recording, and we catch up once it's back.
    let delay = 1000;
    while (this.wantConnected && !this.device.gatt.connected) {
      this.setState('reconnecting', `retrying in ${Math.round(delay / 1000)} s`);
      await new Promise((r) => {
        const timer = setTimeout(r, delay);
        this.wake = () => { clearTimeout(timer); r(); }; // retryNow() skips the wait
      });
      this.wake = null;
      if (!this.wantConnected) break;
      try {
        await this.open();
        this.stats.reconnects++;
        return;
      } catch (e) {
        delay = Math.min(delay * 2, 10000);
      }
    }
  }

  // Retry at once (the app calls this when it comes back to the foreground).
  retryNow() {
    this.wake?.();
  }

  disconnect() {
    this.wantConnected = false;
    if (this.device?.gatt.connected) this.device.gatt.disconnect();
    this.setState('disconnected');
  }
}
