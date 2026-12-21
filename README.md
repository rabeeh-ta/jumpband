# Jump: ankle-worn jump rope tracker

**Open the app: https://jumpband.craftit.here/** (Chrome on Android, needs the band)

Signing in with Google is optional: it backs up sessions, profile and badges, and shares recordings to
improve jump detection (switch that off in Settings). The server is a small Go app on CraftIt (`main.go`,
`api.go`, `export.go`); see `AGENTS.md`. The app is no longer on GitHub Pages.

An M5Stack AtomS3R strapped to one ankle records motion at 200 Hz. A phone web app connects to it over
Bluetooth and counts jumps, speed (jumps/min), jump height, double unders and sets. It also splits the
session into jumping, moving and resting time.

```
src/main.cpp           firmware (PlatformIO, Arduino): BMI270 sampling, PSRAM ring buffer, BLE streaming
app/                   phone web app (no build step): open index.html from a server
  js/analysis.js       jump detector + session analytics (pure functions)
  js/session.js        session data model (samples by sequence number, idle ranges, CSV export)
  js/ble.js            Web Bluetooth connection
  js/store.js          sessions saved on the phone (IndexedDB)
  js/cloud.js          optional Google sign-in and cloud backup (talks to the Go server)
  js/sharecard.js      session share image (1080×1350 PNG, current palette + theme)
  js/app.js, charts.js, icons.js   UI
docs/jump-rope-skills.md   skills research: definitions, numbers, what one ankle can and cannot see
```

## Hardware

- M5Stack AtomS3R: ESP32-S3-PICO-1-N8R8 (8 MB flash, 8 MB octal PSRAM), BMI270 IMU at I2C 0x68
  (SDA 45, SCL 0). The display has been removed, and with it the usable button (it sat under the
  screen) and any visible light: the band has no controls or indicators. Check it from the app's
  connection status, or over Bluetooth with `recordings/read_band.py`.
- No battery: power it from a small USB-C power bank.
- Wear it on the outside of the ankle, the same way round every time, strapped snug.

## Firmware

```
pio run -t upload        # build + flash (USB port is auto-detected)
pio device monitor       # serial log; status line every 5 s
```

- IMU: accel ±16 g, gyro ±2000 dps, both at 400 Hz internally, read at exactly 200 Hz.
- Every sample since boot goes into a PSRAM ring buffer of about 54.6 minutes. It keeps recording
  with or without a phone connected.
- Idle compression: after 1 s of stillness (|a| between 0.95 and 1.05 g, all gyro axes under 8 dps)
  the band sends "idle from A to B" instead of samples. It keeps 0.25 s before movement resumes.
- To line up a video, stomp 3 times with the band foot, 2 seconds apart, while filming (the gaps
  keep the stomps from counting as jumps). Older sessions may also hold marks from the app's former
  flag button; `markSync` still records them if called.
- Without the display, M5Unified detects the board as an "AtomS3R-Ext" (board 143). The firmware
  still reads G41 and drives the LP5562 in case a button or light is wired up later.
- Don't open the USB serial port while the band holds data you need: opening it can reset the
  band, and a reset erases its memory. Download over Bluetooth instead (`recordings/read_band.py`).

### BLE protocol

Service `6a756d70-0000-4a52-8000-000000000001`:

| Char | UUID suffix | Props | Format |
|---|---|---|---|
| DATA | …0002 | notify | samples: `u32 firstSeq, u8 count, u8 flags, count × (ax ay az gx gy gz int16 LE)`; idle: `u32 firstSeq, u8 0, u8 flags\|0x02, u32 endSeq`. flags bit0 = catching up |
| CTRL | …0003 | write | `'S' u32 fromSeq [u8 opts]` stream from seq (0xFFFFFFFF = live; opts bit0 = no idle skipping); `'P'` pause; `'M'` sync mark |
| INFO | …0004 | read | JSON: fw, boot id, hz, acc/gyr range, current seq, buffer capacity, MTU, counters, markers |

Sequence numbers count samples since boot (200 per second). After a dropout the app asks for the
first sequence number it is missing, so nothing is lost while it is still in the band's buffer.

## App

Web Bluetooth needs Chrome (Android, Mac, PC) and a secure page: `https://…` or `http://localhost`.

```
cd app && python3 -m http.server 5174      # then open http://localhost:5174
```

On an Android phone over USB or wireless debugging: `adb reverse tcp:5174 tcp:5174`, then open
`http://localhost:5174` in Chrome on the phone.

### Detector (v2, tuned on filmed sessions)

- A landing is an |accel| peak above 2.5 g. Since the previous landing, the ankle must read light
  (under 0.8 g) for at least 40 ms and dip under 0.5 g at least once. The leg tucks and swings in the
  air, so there is no clean 0 g window to wait for.
- The rope keeps a steady beat whatever the feet do, and the band reads each set against it:
  - a landing one beat after the last one is 1 jump (bounce, both feet);
  - about two beats after, with the band foot up meanwhile, is 2 jumps (alternate step: the other foot
    landed in between);
  - 1.2–1.6 beats after and much harder than the set's usual landing is a double under (1 jump, 2 rope
    turns). Its airtime comes from the rhythm, because a double under's ankle barely reads light.
- Walking never makes a set: the band foot lands only every 1.0–1.4 s and is up for a short time. A set
  needs 3 landings with real beats, or 4 alternate steps.
- Height = g·t²/8 from airtime, from bounces and double unders only.
- Checked against video and soundtrack (filmed test sessions; the raw recordings aren't in the repo): a basic bounce 22 of 22; bounce,
  one-two steps and double unders mixed 86 of 87 and 106 of 107, with every double under found; walking
  0. Known misses: a hard final landing can read as a double under, and quick stomps (under 1 s apart)
  count as jumps.
- The thresholds live in `DEFAULTS` in `js/analysis.js`. Tune them only against filmed sessions
  (`recordings/read_band.py` downloads the band over Bluetooth, `recordings/run_detector.mjs` runs the
  counter on a download).

### Export for training

The download button exports a CSV and a JSON file (also in Share → "Send the raw data instead"). The Share
button itself makes an image card for social media.

Each session exports a CSV and a JSON file:

- CSV: one row per sample with `index, seq, t_s, wall_ms, status, ax_g … gz_dps`. Idle rows have
  empty values.
- JSON: metadata including sync marks and the clock mapping.

`wall_ms` is the phone clock at that sample, for lining up with the video. The 3 stomps (2 s apart) and
any sync marks give an exact offset.
