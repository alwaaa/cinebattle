import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { sealFrame } from '../../server/frame-delivery.js';
import { watch, stats, round } from './metrics.mjs';

// Standalone microbenchmark, no HTTP, journal, socket or CDN.
const jpg = readFileSync('images/mulholland-drive/scene-01.jpg');
for (const size of [92732,141268,226723,1048576]) {
  const bytes = Buffer.alloc(size);
  jpg.copy(bytes);
  const seal = () => sealFrame({ frames:['fixture'] },async ()=>bytes);
  for (let i=0;i<5;i++) await seal();
  const times = [];
  const stop = watch();
  for (let i=0;i<100;i++) {
    await sleep(5);
    const start = performance.now();
    const packet = await seal();
    times.push(performance.now()-start);
    if (packet.length!==size+28) throw Error('size');
  }
  console.log(JSON.stringify({ label:'seal-'+size, host:stop(), ms:stats(times),
    MiBs:round(100000*size/1048576/times.reduce((a,b)=>a+b)) }));
}
