"""Download everything in the JumpBand's memory over Bluetooth (from a Mac/PC), without resetting it.

Usage: python read_band.py [out_prefix]
Writes <prefix>.csv (one row per sample), <prefix>.bin (raw int16 ax ay az gx gy gz) and <prefix>.json (band info,
sync marks, and the Mac clock at the moment of reading, for lining samples up with video).
"""
import asyncio, json, struct, sys, time
from bleak import BleakScanner, BleakClient

SVC = '6a756d70-0000-4a52-8000-000000000001'
DATA = '6a756d70-0000-4a52-8000-000000000002'
CTRL = '6a756d70-0000-4a52-8000-000000000003'
INFO = '6a756d70-0000-4a52-8000-000000000004'
prefix = sys.argv[1] if len(sys.argv) > 1 else time.strftime('band-%Y%m%d-%H%M%S')

async def main():
    print('scanning…', flush=True)
    dev = await BleakScanner.find_device_by_filter(
        lambda d, a: (a.local_name or d.name or '').startswith('JumpBand') or SVC in [u.lower() for u in a.service_uuids],
        timeout=20.0)
    if not dev:
        print('JumpBand not found. Is it powered, and is the phone app disconnected from it?'); return
    async with BleakClient(dev) as c:
        info = json.loads(await c.read_gatt_char(INFO))
        t_info = time.time()
        hz, seq_now, cap = info['hz'], info['seq'], info['cap']
        first = max(0, seq_now - cap)
        print(f"{dev.name}: recording for {seq_now / hz / 60:.1f} min ({seq_now} samples), marks {info['markers']}, "
              f"fetching samples {first}…{seq_now}", flush=True)
        n = seq_now - first
        raw = bytearray(n * 12); have = bytearray(n)
        state = {'expected': first, 'got': 0, 'last_req': 0.0, 'gaps': 0}
        done = asyncio.Event()

        def on_data(_, d: bytearray):
            s0, cnt, flags = struct.unpack_from('<IBB', d, 0)
            if cnt == 0:  # idle range (shouldn't happen with send-all)
                return
            for i in range(cnt):
                k = s0 + i - first
                if 0 <= k < n and not have[k]:
                    raw[k * 12:(k + 1) * 12] = d[6 + i * 12: 6 + (i + 1) * 12]; have[k] = 1; state['got'] += 1
            if s0 > state['expected']:
                state['gaps'] += 1
            state['expected'] = max(state['expected'], s0 + cnt)
            if state['got'] >= n: done.set()

        await c.start_notify(DATA, on_data)
        await c.write_gatt_char(CTRL, b'S' + struct.pack('<IB', first, 1), response=True)
        t0 = time.time(); last_print = 0
        while not done.is_set():
            await asyncio.sleep(0.25)
            el = time.time() - t0
            if el - last_print >= 2:
                last_print = el
                print(f"  {state['got']}/{n} samples ({state['got'] / max(el, 1e-3) * 12 / 1024:.1f} KB/s)", flush=True)
            # a hole before what we've received: ask again from the first missing sample
            if state['expected'] - first >= n and state['got'] < n and time.time() - state['last_req'] > 2:
                miss = have.find(0)
                state['last_req'] = time.time(); state['expected'] = first + miss
                await c.write_gatt_char(CTRL, b'S' + struct.pack('<IB', first + miss, 1), response=True)
            if el > 900: print('timed out'); break
        await c.write_gatt_char(CTRL, b'P', response=True)
        await c.stop_notify(DATA)
        info_after = json.loads(await c.read_gatt_char(INFO))

    open(f'{prefix}.bin', 'wb').write(bytes(raw))
    meta = {'device': dev.name, 'info': info, 'info_after': info_after, 'first_seq': first, 'n': n, 'hz': hz,
            'mac_time_at_info': t_info, 'seq_at_info': seq_now, 'missing': n - state['got'],
            'note': 'sample k (seq) wall time ~= mac_time_at_info - (seq_at_info - seq)/hz'}
    json.dump(meta, open(f'{prefix}.json', 'w'), indent=2)
    a_s, g_s = info['acc'] / 32768, info['gyr'] / 32768
    with open(f'{prefix}.csv', 'w') as f:
        f.write('seq,t_s,wall_ms,ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps\n')
        for k in range(n):
            s = first + k
            if not have[k]: f.write(f'{s},{(s - first) / hz:.3f},,,,,,,\n'); continue
            ax, ay, az, gx, gy, gz = struct.unpack_from('<6h', raw, k * 12)
            f.write(f'{s},{(s - first) / hz:.3f},{(t_info - (seq_now - s) / hz) * 1000:.0f},'
                    f'{ax * a_s:.4f},{ay * a_s:.4f},{az * a_s:.4f},{gx * g_s:.2f},{gy * g_s:.2f},{gz * g_s:.2f}\n')
    print(f"saved {prefix}.csv/.bin/.json: {state['got']}/{n} samples, {n - state['got']} missing, "
          f"{time.time() - t0:.0f} s download")

asyncio.run(main())
