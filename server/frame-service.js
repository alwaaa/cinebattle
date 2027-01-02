import { createServer } from 'node:http';
import { chmodSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const hosts = new Set(['avatars.mds.yandex.net', 'cdnrrviubnyuntopbez5.svc.cdn.yandex.net']);
const limit = 16 * 1024 * 1024;

export async function fetchStill(value, fetcher = fetch) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !hosts.has(url.hostname) || url.username || url.password ||
      url.port || !url.pathname.startsWith('/get-kinopoisk-image/')) throw Error('Disallowed image');
  const response = await fetcher(url, { signal: AbortSignal.timeout(7000), redirect: 'error' });
  if (response.status === 404 || response.status === 410) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok || !/^image\/(?:jpeg|png|webp)(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    throw Error('Unavailable image');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) return null;
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const known = bytes.readUInt16BE(0) === 0xffd8 || bytes.readUInt32BE(0) === 0x89504e47 ||
    (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP');
  if (!known || length < 128) throw Error('Invalid image');
  return bytes;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.env.CINEBATTLE_FRAME_SOCKET;
  if (!path?.startsWith('/run/')) throw Error('Missing socket');
  let active = 0;
  createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/' || active >= 12) return res.writeHead(503).end();
    active++;
    try {
      let url = '';
      for await (const chunk of req) {
        url += chunk;
        if (url.length > 2048) throw Error('Oversized');
      }
      const image = await fetchStill(url);
      if (image) res.writeHead(200, { 'Content-Length': image.length }).end(image);
      else res.writeHead(404).end();
    } catch { res.writeHead(503).end(); }
    finally { active--; }
  }).listen(path, () => chmodSync(path, 0o660));
}
