// Run the app's own detector (app/js/analysis.js) on a band download.
import { readFileSync } from 'node:fs';
import { analyze, DEFAULTS } from '../app/js/analysis.js';
const prefix = process.argv[2];
const meta = JSON.parse(readFileSync(`${prefix}.json`, 'utf8'));
const buf = readFileSync(`${prefix}.bin`);
const raw = new Int16Array(buf.buffer, buf.byteOffset, buf.length / 2);
const n = raw.length / 6, hz = meta.hz;
const a = analyze({ raw, status: new Uint8Array(n).fill(1), n, hz, accRange: 16, gyrRange: 2000 }, DEFAULTS);
const t = a.totals;
console.log(`totals: ${t.jumps} jumps, ${t.sets} sets, jump time ${t.jumpTimeS}s, avg ${Math.round(t.avgJpm)}/min, best10s ${Math.round(t.bestJpm10s)}/min, streak ${t.longestStreak}, DU ${t.doubleUnders}, max height ${t.maxHeightCm?.toFixed?.(1)} cm`);
for (const b of a.bouts) {
  console.log(`set ${b.start.toFixed(2)}–${b.end.toFixed(2)} s: ${b.jumps} jumps (${b.landings.length} landings), ${b.skill}, ${Math.round(b.jpm)}/min, airtime ${(b.airtime * 1000).toFixed(0)} ms, peak ${b.peakG.toFixed(1)} g`);
  console.log('  landings at: ' + b.landings.map((l) => `${l.t.toFixed(2)}${l.kind === 'double' ? 'D' : ''}`).join(' '));
}
const loose = a.bouts.flatMap((b) => b.landings);
const all = (await import('../app/js/analysis.js')).detectLandings;
