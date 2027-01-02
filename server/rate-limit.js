import { isIP } from 'node:net';

export const API_LIMITS = Object.freeze({
  'POST /api/game/start': { max: 15, windowMs: 60000 },
  'POST /api/game/frame': { max: 90, windowMs: 60000 },
  'POST /api/game/act': { max: 360, windowMs: 60000 },
  'POST /api/game/retry': { max: 30, windowMs: 60000 },
  'POST /api/results': { max: 30, windowMs: 60000 },
  'GET /api/movies': { max: 30, windowMs: 60000 },
  'GET /api/leaderboard': { max: 90, windowMs: 60000 }
});

export function clientAddress(req, trustRenderProxy) {
  const peer = req.socket.remoteAddress;
  const header = req.headers['x-forwarded-for'];
  // Public Render ingress is the trusted hop. Earlier entries can come from the caller.
  const forwarded = trustRenderProxy && typeof header === 'string' ? header.split(',').at(-1).trim() : '';
  return isIP(forwarded) ? forwarded : peer ?? 'unknown';
}

export function createRateLimiter({
  limits = API_LIMITS, trustRenderProxy = process.env.RENDER === 'true' && process.env.TRUST_RENDER_PROXY !== 'false',
  now = () => performance.now(), cleanupMs = 30000, maxBuckets = 20000
} = {}) {
  const routes = new Map(Object.entries(limits).map(([route, limit]) => [
    route, { ...limit, counters: new Map() }
  ]));
  const timer = setInterval(() => {
    const time = now();
    for (const { counters } of routes.values()) {
      for (const [address, bucket] of counters) {
        if (bucket.expires <= time) counters.delete(address);
      }
    }
  }, cleanupMs);
  timer.unref();

  return {
    retryAfter(req, path) {
      const rule = routes.get(req.method + ' ' + path);
      if (!rule) return 0;
      const time = now();
      const address = clientAddress(req, trustRenderProxy);
      let bucket = rule.counters.get(address);
      if (!bucket || bucket.expires <= time) {
        if (!bucket && rule.counters.size >= maxBuckets) return Math.ceil(cleanupMs / 1000);
        bucket = { count: 0, expires: time + rule.windowMs };
        rule.counters.set(address, bucket);
      }
      if (bucket.count >= rule.max) return Math.ceil((bucket.expires - time) / 1000);
      bucket.count++;
      return 0;
    },
    close() { clearInterval(timer); }
  };
}
