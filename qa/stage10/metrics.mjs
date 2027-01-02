import { readFileSync } from 'node:fs';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

export const round = x => Math.round(x * 100) / 100;
export function stats(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const p = q => round(sorted[Math.ceil(sorted.length * q) - 1]);
  return sorted.length ? [sorted.length, p(.5), p(.95), p(.99), p(1)] : [0];
}

export function telemetry(reset, snapshot) {
  const loop = monitorEventLoopDelay({ resolution: 5 });
  loop.enable();
  let start, cpu, elu, high;
  const rss = () => process.memoryUsage.rss() / 1048576;
  setInterval(() => { high = Math.max(high, rss()); }, 100).unref();
  process.on('disconnect', () => process.exit(0));
  process.on('message', msg => {
    if (msg === 'begin') {
      reset();
      start = performance.now();
      cpu = process.cpuUsage();
      elu = performance.eventLoopUtilization();
      high = rss();
      loop.reset();
      process.send({ type: msg });
    } else if (msg === 'end') {
      const ms = performance.now() - start;
      const used = process.cpuUsage(cpu);
      process.send({ type: msg,
        cpu: round((used.user + used.system) / (10 * ms)),
        busy: round(100 * performance.eventLoopUtilization(elu).utilization),
        loop: [loop.percentile(50), loop.percentile(95), loop.percentile(99), loop.max].map(n => round(n / 1e6)),
        rss: round(Math.max(high, rss())), heap: round(process.memoryUsage().heapUsed / 1048576),
        ...snapshot()
      });
    } else if (msg === 'collect') {
      global.gc();
      process.send({ type: msg, rss: round(rss()), heap: round(process.memoryUsage().heapUsed / 1048576) });
    }
  });
}

function host() {
  const read = path => readFileSync('/proc/' + path, 'utf8');
  const cpu = read('stat').split('\n')[0].trim().split(/\s+/).slice(1, 9).map(Number);
  const mem = Object.fromEntries([...read('meminfo').matchAll(/^(\w+):\s+(\d+)/gm)].map(m => [m[1], +m[2]]));
  const disk = read('diskstats').match(/ vda +(.+)/)[1].split(/\s+/).map(Number);
  const dev = read('net/dev');
  const nic = name => dev.match(new RegExp(name + ': +(.+)'))[1].split(/\s+/).map(Number);
  return { time: performance.now(), total: cpu.reduce((a,b) => a+b), idle: cpu[3], wait: cpu[4], steal: cpu[7],
    free: mem.MemAvailable / 1024, swap: (mem.SwapTotal - mem.SwapFree) / 1024,
    read: disk[2], write: disk[6], diskMs: disk[9], rx: nic('ens3')[0], tx: nic('ens3')[8], lo: nic('lo')[0] };
}
function delta(a,b) {
  const pct = name => (b[name] - a[name]) * 100 / (b.total - a.total);
  const ms = b.time - a.time;
  return { seconds: round(ms / 1000), cpu: round(100 - pct('idle') - pct('wait') - pct('steal')),
    wait: round(pct('wait')), steal: round(pct('steal')), disk: round(100 * (b.diskMs - a.diskMs) / ms),
    readMiB: round((b.read-a.read)/2048), writeMiB: round((b.write-a.write)/2048),
    rx: b.rx-a.rx, tx: b.tx-a.tx, loMiB: round((b.lo-a.lo)/1048576) };
}
export function watch() {
  const start = host();
  let prev = start, peak = 0, min = start.free, max = start.swap, hot = 0;
  const timer = setInterval(() => {
    const next = host();
    const d = delta(prev, next);
    prev = next;
    peak = Math.max(peak, d.cpu);
    min = Math.min(min, next.free);
    max = Math.max(max, next.swap);
    hot = d.cpu > 80 || d.wait > 30 || d.disk > 90 ? hot + 1 : 0;
    if (hot >= 3 || min < 1400 || max > start.swap + 8) throw Error('host guard');
  }, 1000);
  return () => {
    clearInterval(timer);
    return { ...delta(start,host()), peak, minMiB: round(min), swapMiB: round(max) };
  };
}
export async function recover() {
  const start = performance.now();
  for (let i = 0; i < 15; i++) {
    const stop = watch();
    await sleep(1010);
    const d = stop();
    if (d.cpu < 15 && d.wait < 10 && d.disk < 20 && d.minMiB > 1600)
      return { elapsed: round(performance.now()-start), ...d };
  }
  throw Error('host not idle');
}
