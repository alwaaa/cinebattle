// Preloaded in the child running server/frame-service.js. No network fallback.
import { readFileSync } from 'node:fs';
import { subscribe } from 'node:diagnostics_channel';
import { setTimeout as sleep } from 'node:timers/promises';
import { stats, telemetry } from './metrics.mjs';

const jpg = readFileSync('images/mulholland-drive/scene-01.jpg');
const sizes = [92760,105206,121435,124925,129060,138992,191237,226751];
const delays = [95,135,145,323];
const heavy = process.env.PGDATABASE === 'qa10_heavy';
if (heavy) {
  sizes.push(693073,4738722,271930,85094);
  delays.push(135,145,323,95,700,950,323,95);
}
let active = 0, peak = 0, total = 0, times = [], i = 0, rejected = 0;
subscribe('http.server.response.finish', ({ response }) => {
  if (response.statusCode === 503) rejected++;
});
telemetry(() => { times = []; total = peak = rejected = 0; },
  () => ({ active, peak, total, rejected, fetch: stats(times) }));
globalThis.fetch = async (url, { signal }) => {
  const match = /^\/get-kinopoisk-image\/qa10\/(\d+)\/[1-5]$/.exec(url.pathname);
  if (!match) throw Error('not a test frame');
  const start = performance.now();
  const j = i++;
  peak = Math.max(peak, ++active);
  try {
    await sleep(delays[heavy ? j%12 : (j*3 + Math.floor(j/4)) % 4], null, { signal });
    // The test client identifies the film from trailing fixture bytes, after authenticated decryption.
    const bytes = Buffer.alloc(sizes[j % sizes.length] - 28);
    jpg.copy(bytes);
    bytes.writeUInt32BE(Number(match[1]), bytes.length - 4);
    total += bytes.length;
    return new Response(bytes, { headers: { 'Content-Type': 'image/jpeg' } });
  } finally { active--; times.push(performance.now() - start); }
};
