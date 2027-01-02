import { createCipheriv, randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { GameError } from './game.js';

// Only the backend chooses a URL. null is a confirmed, non-transient failure.
export function socketLoader(socketPath) {
  return url => new Promise((resolve, reject) => {
    const req = request({ socketPath, path: '/', method: 'POST', signal: AbortSignal.timeout(9000) }, res => {
      if (res.statusCode !== 200) {
        res.resume();
        if (res.statusCode === 404) resolve(null);
        else reject(new Error('Frame service unavailable'));
        return;
      }
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject);
    req.end(url);
  });
}

export async function sealFrame(game, loadImage) {
  const end = performance.now() + 14000;
  for (;;) {
    let transient = false;
    for (const url of game.frames) {
      if (performance.now() > end) throw new GameError(503, 'FRAME_RETRY');
      let bytes;
      try { bytes = await loadImage(url); }
      catch { transient = true; continue; }
      if (!bytes) continue;
      // The key stays on the server until the entire ciphertext has arrived.
      // A retry gets a fresh IV, but can never draw a different film.
      const key = game.frameKey ? Buffer.from(game.frameKey, 'base64') : randomBytes(32);
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const packet = Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
      game.frames = [url];
      game.frameKey = key.toString('base64');
      return packet;
    }
    if (transient || game.frameKey || !game.deck.length || game.replacements >= 7) {
      throw new GameError(503, 'FRAME_RETRY');
    }
    game.replacements++;
    game.frame(true);
  }
}
