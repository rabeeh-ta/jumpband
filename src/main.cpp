// JumpBand firmware for the M5Stack AtomS3R, worn on the ankle.
//
// Samples the BMI270 (accel ±16 g, gyro ±2000 dps) at 200 Hz, keeps every sample since boot in a
// PSRAM ring buffer (~55 min), and streams them over BLE. The app tells the device which sample to
// stream from, so after a dropped connection it can ask for exactly what it missed.
//
// BLE protocol (service 6a756d70-0000-4a52-8000-000000000001, "jump"):
//   DATA  ...0002  notify  samples: [u32 firstSeq][u8 count][u8 flags][count × 12 B: ax ay az gx gy gz int16 LE]
//                          idle:    [u32 firstSeq][u8 0][u8 flags|0x02][u32 endSeq]  = band was still for
//                                   samples firstSeq..endSeq-1 (not sent; they stay in the band's buffer)
//                          flags bit0 = catching up (not live), bit1 = idle range
//   CTRL  ...0003  write   'S' + u32 fromSeq [+ u8 opts]  stream from fromSeq (0xFFFFFFFF = from now);
//                                   opts bit0 = send everything (no idle skipping)
//                          'P'                pause streaming
//                          'M'                sync marker (LED flashes white, marker saved)
//   INFO  ...0004  read    JSON: fw, boot id, sample rate, ranges, current seq, buffer size, markers
//
// The band has no screen (the display was removed). Status shows on the RGB LED only.
// Button (G41): sync marker, same as 'M'. Use it on camera to line video up with data.

#include <M5Unified.h>
#include <NimBLEDevice.h>
#include "nimble/porting/nimble/include/os/os_mbuf.h"  // os_msys_num_free()
#include <esp_random.h>

// ---------- config ----------
static constexpr const char* FW_VERSION = "0.1.0";
static constexpr uint32_t SAMPLE_HZ = 200;
static constexpr uint8_t BMI270_ADDR = 0x68;
static constexpr uint32_t I2C_FREQ = 400000;
static constexpr int ACC_RANGE_G = 16;
static constexpr int GYR_RANGE_DPS = 2000;
static constexpr size_t HEADER_BYTES = 6;
static constexpr size_t SAMPLE_BYTES = 12;
static constexpr int MAX_MARKERS = 32;
// Keep this many NimBLE buffers free so replies to reads/writes are never starved by sensor data.
static constexpr int MBUF_RESERVE = 6;

// Idle compression: after IDLE_AFTER still samples, stop sending samples and send idle ranges instead,
// but always send the PRE_ROLL samples before movement resumes.
static constexpr uint32_t IDLE_AFTER = SAMPLE_HZ;      // 1 s
static constexpr uint32_t PRE_ROLL = SAMPLE_HZ / 4;    // 0.25 s
static constexpr uint32_t IDLE_SCAN_MAX = 4000;        // samples scanned ahead per loop (20 s)
static constexpr int32_t ACC_STILL_LO2 = 1946 * 1946;  // (0.95 g)^2 in raw units (2048 LSB/g)
static constexpr int32_t ACC_STILL_HI2 = 2150 * 2150;  // (1.05 g)^2
static constexpr int16_t GYR_STILL = 131;              // 8 dps (16.384 LSB/dps)

#define SVC_UUID  "6a756d70-0000-4a52-8000-000000000001"
#define DATA_UUID "6a756d70-0000-4a52-8000-000000000002"
#define CTRL_UUID "6a756d70-0000-4a52-8000-000000000003"
#define INFO_UUID "6a756d70-0000-4a52-8000-000000000004"

struct Sample {
  int16_t ax, ay, az, gx, gy, gz;
};
static_assert(sizeof(Sample) == SAMPLE_BYTES, "Sample must be 12 bytes");

// ---------- shared state ----------
static Sample* ring = nullptr;
static uint32_t ringCap = 0;
static uint32_t writeSeq = 0;  // index of the next sample to write; only the sampler task writes it
static uint32_t bootId = 0;
static volatile uint32_t i2cErrors = 0;
static volatile float liveAccelG = 1.0f;  // latest |accel| in g, for the serial log

static uint32_t markers[MAX_MARKERS];
static volatile int markerCount = 0;
static volatile uint32_t flashUntil = 0;

static NimBLEServer* server = nullptr;
static NimBLECharacteristic* dataChr = nullptr;
static NimBLECharacteristic* infoChr = nullptr;
static volatile bool connected = false;
static volatile bool subscribed = false;
static volatile bool streaming = false;
static volatile uint16_t connHandle = 0;
static volatile uint16_t peerMtu = 23;
static volatile uint32_t cursorSeq = 0;
static volatile uint32_t notifyFails = 0, notifyOk = 0;
static volatile uint16_t connItvl = 0;  // units of 1.25 ms
static volatile uint8_t connPhy = 1;     // 1 = 1M, 2 = 2M
static volatile uint32_t pendingFrom = 0;
static volatile bool hasPendingFrom = false;
static volatile bool pendingNoIdle = false;
static bool sendAllSamples = false;  // set by 'S' opts bit0
static uint32_t stillStreak = 0;     // consecutive still samples just before cursorSeq
static volatile uint32_t idlePackets = 0;

static inline uint32_t currentSeq() { return __atomic_load_n(&writeSeq, __ATOMIC_ACQUIRE); }

// ---------- IMU ----------
static bool writeReg(uint8_t reg, uint8_t val) {
  return M5.In_I2C.writeRegister8(BMI270_ADDR, reg, val, I2C_FREQ);
}
static uint8_t readReg(uint8_t reg) { return M5.In_I2C.readRegister8(BMI270_ADDR, reg, I2C_FREQ); }

// M5Unified uploads the BMI270 config blob; we then set our own rates and ranges.
static bool configureImu() {
  writeReg(0x7D, 0x0E);  // PWR_CTRL: temp + gyro + accel on, aux (magnetometer) off
  delay(2);
  writeReg(0x40, 0x9A);  // ACC_CONF: performance mode, OSR2 (~80 Hz cutoff), 400 Hz ODR
  writeReg(0x41, 0x03);  // ACC_RANGE: ±16 g (landings at the ankle can exceed 8 g)
  writeReg(0x42, 0xDA);  // GYR_CONF: performance + low noise, OSR2, 400 Hz ODR
  writeReg(0x43, 0x00);  // GYR_RANGE: ±2000 dps
  delay(5);
  uint8_t acc = readReg(0x40), accR = readReg(0x41), gyr = readReg(0x42), gyrR = readReg(0x43);
  uint8_t err = readReg(0x02);
  Serial.printf("IMU conf: ACC_CONF=%02X ACC_RANGE=%02X GYR_CONF=%02X GYR_RANGE=%02X ERR=%02X\n", acc, accR,
                gyr, gyrR, err);
  return acc == 0x9A && accR == 0x03 && gyr == 0xDA && gyrR == 0x00 && (err & 0x1F) == 0;
}

// Polls at 200 Hz from the ESP32 clock. The IMU runs at 400 Hz, so each read is a fresh sample.
// Status LED colour wanted by the main loop, as 0xRRGGBB. The sampler task owns the I2C bus,
// so it writes the LED (LP5562 B/G/R PWM registers 0x02..0x04) right after a sensor read.
static volatile uint32_t ledWanted = 0;
static uint32_t ledShown = 0xFFFFFFFF;
static bool ledPresent = false;  // LP5562 answered at boot; if not, never touch it

static void samplerTask(void*) {
  TickType_t last = xTaskGetTickCount();
  const TickType_t period = pdMS_TO_TICKS(1000 / SAMPLE_HZ);
  Sample s{0, 0, 2048, 0, 0, 0};
  for (;;) {
    vTaskDelayUntil(&last, period);
    uint8_t b[SAMPLE_BYTES];
    if (M5.In_I2C.readRegister(BMI270_ADDR, 0x0C, b, SAMPLE_BYTES, I2C_FREQ)) {
      memcpy(&s, b, SAMPLE_BYTES);  // ACC x,y,z then GYR x,y,z, little-endian int16
    } else {
      i2cErrors = i2cErrors + 1;  // repeat the last good sample so timing stays exact
    }
    uint32_t seq = currentSeq();
    ring[seq % ringCap] = s;
    __atomic_store_n(&writeSeq, seq + 1, __ATOMIC_RELEASE);

    float ax = s.ax / 2048.0f, ay = s.ay / 2048.0f, az = s.az / 2048.0f;
    liveAccelG = sqrtf(ax * ax + ay * ay + az * az);

    const uint32_t want = ledWanted;
    if (ledPresent && want != ledShown) {
      const uint8_t bgr[3] = {(uint8_t)want, (uint8_t)(want >> 8), (uint8_t)(want >> 16)};
      if (M5.In_I2C.writeRegister(0x30, 0x02, bgr, 3, I2C_FREQ)) ledShown = want;
    }
  }
}

static void addMarker() {
  uint32_t seq = currentSeq();
  if (markerCount < MAX_MARKERS) {
    markers[markerCount] = seq;
    markerCount = markerCount + 1;
  }
  flashUntil = millis() + 400;
  Serial.printf("marker at seq %lu\n", (unsigned long)seq);
}

// ---------- BLE ----------
static void updateInfo() {
  char buf[400];
  int n = snprintf(buf, sizeof(buf),
                   "{\"fw\":\"%s\",\"boot\":%lu,\"hz\":%lu,\"acc\":%d,\"gyr\":%d,\"seq\":%lu,\"cap\":%lu,"
                   "\"mtu\":%u,\"itvl\":%u,\"phy\":%u,\"nfail\":%lu,\"nok\":%lu,\"i2cErr\":%lu,\"idleAfter\":%lu,\"preRoll\":%lu,\"idlePk\":%lu,\"markers\":[",
                   FW_VERSION, (unsigned long)bootId, (unsigned long)SAMPLE_HZ, ACC_RANGE_G, GYR_RANGE_DPS,
                   (unsigned long)currentSeq(), (unsigned long)ringCap, (unsigned)peerMtu, (unsigned)connItvl, (unsigned)connPhy,
                   (unsigned long)notifyFails, (unsigned long)notifyOk, (unsigned long)i2cErrors,
                   (unsigned long)IDLE_AFTER, (unsigned long)PRE_ROLL, (unsigned long)idlePackets);
  for (int i = 0; i < markerCount && n < (int)sizeof(buf) - 16; i++) {
    n += snprintf(buf + n, sizeof(buf) - n, i ? ",%lu" : "%lu", (unsigned long)markers[i]);
  }
  snprintf(buf + n, sizeof(buf) - n, "]}");
  infoChr->setValue((uint8_t*)buf, strlen(buf));
}

class ServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* s, NimBLEConnInfo& info) override {
    connHandle = info.getConnHandle();
    connItvl = info.getConnInterval();
    connected = true;
    streaming = false;
    // Ask for a short connection interval (7.5–15 ms) so catch-up after a dropout is fast.
    s->updateConnParams(info.getConnHandle(), 6, 12, 0, 400);
    s->setDataLen(info.getConnHandle(), 251);
    // Don't request 2M PHY here: on the ESP32-S3 controller it can collide with the connection
    // update and trip an internal assert (llc_phy_upd.c 153), dropping the link.
    Serial.printf("BLE connected: %s\n", info.getAddress().toString().c_str());
  }
  void onDisconnect(NimBLEServer*, NimBLEConnInfo&, int reason) override {
    connected = false;
    connPhy = 1;
    subscribed = false;
    streaming = false;
    peerMtu = 23;
    Serial.printf("BLE disconnected (reason %d)\n", reason);
    NimBLEDevice::startAdvertising();
  }
  void onConnParamsUpdate(NimBLEConnInfo& info) override {
    connItvl = info.getConnInterval();
    Serial.printf("conn interval %.2f ms\n", connItvl * 1.25f);
  }
  void onPhyUpdate(NimBLEConnInfo&, uint8_t tx, uint8_t rx) override {
    connPhy = tx;
    Serial.printf("PHY tx=%u rx=%u\n", tx, rx);
  }
  void onMTUChange(uint16_t mtu, NimBLEConnInfo&) override {
    peerMtu = mtu;
    Serial.printf("MTU %u\n", mtu);
  }
};

class DataCallbacks : public NimBLECharacteristicCallbacks {
  void onSubscribe(NimBLECharacteristic*, NimBLEConnInfo&, uint16_t subValue) override {
    subscribed = (subValue & 0x01) != 0;
  }
};

class CtrlCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c, NimBLEConnInfo&) override {
    NimBLEAttValue v = c->getValue();
    if (v.size() < 1) return;
    switch (v[0]) {
      case 'S':
        if (v.size() >= 5) {
          uint32_t from;
          memcpy(&from, v.data() + 1, 4);
          pendingFrom = from;
          pendingNoIdle = v.size() >= 6 && (v[5] & 0x01);
          hasPendingFrom = true;  // applied by the sender loop, which owns the cursor
          streaming = true;
        }
        break;
      case 'P':
        streaming = false;
        break;
      case 'M':
        addMarker();
        break;
    }
  }
};

class InfoCallbacks : public NimBLECharacteristicCallbacks {
  void onRead(NimBLECharacteristic*, NimBLEConnInfo&) override { updateInfo(); }
};

static void setupBle() {
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_BT);
  char name[24];
  snprintf(name, sizeof(name), "JumpBand-%02X%02X", mac[4], mac[5]);

  NimBLEDevice::init(name);
  NimBLEDevice::setPower(9);  // dBm; the ankle is close to the floor and the body blocks signal
  NimBLEDevice::setMTU(247);

  server = NimBLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());

  NimBLEService* svc = server->createService(SVC_UUID);
  dataChr = svc->createCharacteristic(DATA_UUID, NIMBLE_PROPERTY::NOTIFY);
  dataChr->setCallbacks(new DataCallbacks());
  NimBLECharacteristic* ctrl =
      svc->createCharacteristic(CTRL_UUID, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR);
  ctrl->setCallbacks(new CtrlCallbacks());
  infoChr = svc->createCharacteristic(INFO_UUID, NIMBLE_PROPERTY::READ);
  infoChr->setCallbacks(new InfoCallbacks());
  updateInfo();
  svc->start();

  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->setName(name);
  adv->addServiceUUID(SVC_UUID);
  adv->enableScanResponse(true);
  adv->start();
  Serial.printf("BLE advertising as %s\n", name);
}

static inline bool isStill(uint32_t seq) {
  const Sample& s = ring[seq % ringCap];
  int32_t a2 = (int32_t)s.ax * s.ax + (int32_t)s.ay * s.ay + (int32_t)s.az * s.az;
  return a2 >= ACC_STILL_LO2 && a2 <= ACC_STILL_HI2 && abs(s.gx) < GYR_STILL && abs(s.gy) < GYR_STILL &&
         abs(s.gz) < GYR_STILL;
}

// Count still samples immediately before seq (up to IDLE_AFTER), after the cursor jumps.
static uint32_t stillStreakBefore(uint32_t seq, uint32_t oldest) {
  uint32_t n = 0;
  while (n < IDLE_AFTER && seq > oldest + n && isStill(seq - 1 - n)) n++;
  return n;
}

// Sends buffered samples from cursorSeq onward. Returns when caught up or the stack is out of buffers.
static void pumpBle() {
  static uint32_t lastSendMs = 0;
  static uint8_t pkt[HEADER_BYTES + 20 * SAMPLE_BYTES];

  if (hasPendingFrom) {
    hasPendingFrom = false;
    uint32_t now = currentSeq();
    uint32_t from = pendingFrom;
    cursorSeq = (from == 0xFFFFFFFFu || from > now) ? now : from;
    sendAllSamples = pendingNoIdle;
    uint32_t oldest = now > ringCap ? now - ringCap : 0;
    if (cursorSeq < oldest) cursorSeq = oldest;
    stillStreak = stillStreakBefore(cursorSeq, oldest);
  }
  if (!connected || !subscribed || !streaming) return;

  uint32_t now = currentSeq();
  uint32_t oldest = now > ringCap ? now - ringCap : 0;
  if (cursorSeq < oldest) {  // that part of the buffer was overwritten
    cursorSeq = oldest;
    stillStreak = 0;
  }

  size_t perPkt = (peerMtu > 3 + HEADER_BYTES) ? (peerMtu - 3 - HEADER_BYTES) / SAMPLE_BYTES : 1;
  if (perPkt > 20) perPkt = 20;
  if (perPkt < 1) perPkt = 1;

  for (int burst = 0; burst < 12; burst++) {
    now = currentSeq();
    uint32_t pending = now - cursorSeq;
    if (pending == 0) return;

    // Idle compression: inside a still stretch that has lasted IDLE_AFTER, skip ahead to PRE_ROLL
    // samples before the next movement (or before "now", if still ongoing).
    if (!sendAllSamples && stillStreak >= IDLE_AFTER && isStill(cursorSeq)) {
      uint32_t c = cursorSeq;
      uint32_t limit = (pending > IDLE_SCAN_MAX) ? c + IDLE_SCAN_MAX : now;
      uint32_t runEnd = c;
      while (runEnd < limit && isStill(runEnd)) runEnd++;
      bool movementFound = runEnd < limit;
      uint32_t skipEnd = runEnd > c + PRE_ROLL ? runEnd - PRE_ROLL : c;
      if (skipEnd > c) {
        // While still ongoing, only report idle about once a second (a heartbeat for the app).
        if (!movementFound && limit == now && skipEnd - c < SAMPLE_HZ) return;
        if (os_msys_num_free() < MBUF_RESERVE) return;
        uint8_t idlePkt[10];
        memcpy(idlePkt, &c, 4);
        idlePkt[4] = 0;
        idlePkt[5] = 0x02 | ((pending > SAMPLE_HZ / 4 + PRE_ROLL) ? 0x01 : 0x00);
        memcpy(idlePkt + 6, &skipEnd, 4);
        if (!dataChr->notify(idlePkt, sizeof(idlePkt), connHandle)) {
          notifyFails = notifyFails + 1;
          return;
        }
        notifyOk = notifyOk + 1;
        idlePackets = idlePackets + 1;
        stillStreak += skipEnd - c;
        cursorSeq = skipEnd;
        lastSendMs = millis();
        continue;
      }
      if (!movementFound && limit == now) return;  // still, but inside the pre-roll: wait for more
      // Otherwise movement is within PRE_ROLL: send these samples normally below.
    }

    // Live data: wait for a full packet, but never hold samples longer than 60 ms.
    if (pending < perPkt && millis() - lastSendMs < 60) return;

    if (os_msys_num_free() < MBUF_RESERVE) return;  // link is busy; leave room for control traffic

    uint8_t n = (uint8_t)(pending < perPkt ? pending : perPkt);
    uint32_t first = cursorSeq;
    memcpy(pkt, &first, 4);
    pkt[4] = n;
    pkt[5] = (pending > SAMPLE_HZ / 4) ? 0x01 : 0x00;  // more than 250 ms behind = catching up
    for (uint8_t i = 0; i < n; i++) {
      memcpy(pkt + HEADER_BYTES + i * SAMPLE_BYTES, &ring[(first + i) % ringCap], SAMPLE_BYTES);
    }
    if (!dataChr->notify(pkt, HEADER_BYTES + n * SAMPLE_BYTES, connHandle)) {
      notifyFails = notifyFails + 1;
      return;  // stack buffers full: try the same samples again next loop
    }
    notifyOk = notifyOk + 1;
    for (uint8_t i = 0; i < n; i++) stillStreak = isStill(first + i) ? stillStreak + 1 : 0;
    cursorSeq = first + n;
    lastSendMs = millis();
  }
}


// ---------- status LED (LP5562 at 0x30: channels R, G, B, W) ----------
static constexpr uint8_t LED_ADDR = 0x30;
static void ledWrite(uint8_t reg, uint8_t v) { M5.In_I2C.writeRegister8(LED_ADDR, reg, v, I2C_FREQ); }
static void ledInit() {
  ledWrite(0x00, 0x40);  // ENABLE: chip on
  delay(1);
  ledWrite(0x08, 0x01);  // CONFIG: internal clock
  ledWrite(0x70, 0x00);  // LED_MAP: all four channels under direct I2C control
}
static void ledSet(uint8_t r, uint8_t g, uint8_t b, uint8_t w) {
  ledWrite(0x04, r); ledWrite(0x03, g); ledWrite(0x02, b); ledWrite(0x0E, w);
}
// Status light on the RGB LED (U5). Priority, highest first:
//   white flash    sync mark added (button press)
//   red, fast      sensor read errors in the last 3 s
//   blue, blink    no phone connected (still recording into band memory)
//   amber, blink   sending saved data to the phone (catching up)
//   green          live: the phone gets every movement as it happens
//   cyan           phone connected, not streaming yet
// Steady colours dip off for 0.1 s every 3 s: a heartbeat that shows the band has not frozen.
static uint32_t ledErrSeen = 0, ledErrMs = 0;
static void updateLed() {
  const uint32_t now = millis();
  if (i2cErrors != ledErrSeen) { ledErrSeen = i2cErrors; ledErrMs = now; }
  const uint32_t seq = currentSeq();
  const uint32_t behind = (streaming && seq > cursorSeq) ? seq - cursorSeq : 0;
  const uint8_t L = 90;  // brightness, of 255
  uint32_t c;
  bool on = true;
  if (now < flashUntil) c = 0xFFFFFF;
  else if (ledErrMs && now - ledErrMs < 3000) { c = 0xFF0000; on = (now / 125) % 2; }
  else if (!connected) { c = 0x0000FF; on = (now / 500) % 2; }
  else if (streaming && behind > SAMPLE_HZ) { c = 0xFF5000; on = (now / 250) % 2; }
  else if (streaming) { c = 0x00FF00; on = now % 3000 > 100; }
  else { c = 0x00C8C8; on = now % 3000 > 100; }
  if (!on) { ledWanted = 0; return; }
  const uint8_t r = ((c >> 16) & 0xFF) * L / 255, g = ((c >> 8) & 0xFF) * L / 255, b = (c & 0xFF) * L / 255;
  ledWanted = ((uint32_t)r << 16) | ((uint32_t)g << 8) | b;
}

// ---------- button (G41, active low) ----------
// Read directly: with the display gone, M5Unified can detect the board as an "AtomS3R-Ext",
// which has no button mapped, so M5.BtnA would never fire.
static constexpr int BTN_PIN = 41;
static constexpr uint32_t BTN_DEBOUNCE_MS = 30;

static void pollButton() {
  static bool pressed = false, lastRaw = false;
  static uint32_t changedMs = 0;
  const bool raw = digitalRead(BTN_PIN) == LOW;
  const uint32_t now = millis();
  if (raw != lastRaw) { lastRaw = raw; changedMs = now; }
  if (raw != pressed && now - changedMs >= BTN_DEBOUNCE_MS) {
    pressed = raw;
    if (pressed) addMarker();
  }
}

// ---------- setup / loop ----------
void setup() {
  auto cfg = M5.config();
  cfg.serial_baudrate = 115200;
  M5.begin(cfg);  // no display attached: its init just finds nothing; the IMU and I2C bus still come up
  pinMode(BTN_PIN, INPUT_PULLUP);

  unsigned long start = millis();
  while (!Serial && millis() - start < 1500) delay(10);
  Serial.printf("\nJumpBand %s on %s, board %d, IMU type %d\n", FW_VERSION, ESP.getChipModel(),
                (int)M5.getBoard(), (int)M5.Imu.getType());

  if (!configureImu()) Serial.println("WARNING: IMU config did not read back as expected");

  uint8_t probe;
  ledPresent = M5.In_I2C.readRegister(LED_ADDR, 0x00, &probe, 1, I2C_FREQ);
  if (ledPresent) {
    ledInit();
    ledSet(0, 0, 0, 0);  // W channel was the screen backlight; keep it off
  }
  Serial.printf("LED driver (LP5562) %s\n", ledPresent ? "found" : "NOT found: no status light");

  size_t psram = ESP.getFreePsram();
  ringCap = (psram - 512 * 1024) / sizeof(Sample);
  ring = (Sample*)ps_malloc((size_t)ringCap * sizeof(Sample));
  if (!ring) {
    ringCap = 20000;
    ring = (Sample*)malloc(ringCap * sizeof(Sample));
  }
  Serial.printf("Ring buffer: %lu samples = %.1f min at %lu Hz\n", (unsigned long)ringCap,
                ringCap / (float)SAMPLE_HZ / 60.0f, (unsigned long)SAMPLE_HZ);

  bootId = esp_random();
  xTaskCreatePinnedToCore(samplerTask, "sampler", 4096, nullptr, 10, nullptr, 1);
  setupBle();
}

void loop() {
  updateLed();
  static uint32_t lastLog = 0;
  pollButton();

  pumpBle();

  // Watchdog: a failed connection attempt can leave advertising stopped, making the band invisible.
  static uint32_t lastAdvCheck = 0;
  if (!connected && millis() - lastAdvCheck > 1000) {
    lastAdvCheck = millis();
    if (!NimBLEDevice::getAdvertising()->isAdvertising()) {
      Serial.println("advertising had stopped; restarting");
      NimBLEDevice::startAdvertising();
    }
  }

  uint32_t ms = millis();
  if (ms - lastLog >= 5000) {
    lastLog = ms;
    Serial.printf("seq=%lu |a|=%.2fg adv=%d conn=%d sub=%d stream=%d mtu=%u itvl=%.1fms cursor=%lu ok=%lu fail=%lu i2cErr=%lu board=%d led=%d marks=%d\n",
                  (unsigned long)currentSeq(), liveAccelG, NimBLEDevice::getAdvertising()->isAdvertising(), connected, subscribed, streaming, peerMtu,
                  connItvl * 1.25f, (unsigned long)cursorSeq, (unsigned long)notifyOk, (unsigned long)notifyFails,
                  (unsigned long)i2cErrors, (int)M5.getBoard(), ledPresent, markerCount);
  }
  delay(2);
}
