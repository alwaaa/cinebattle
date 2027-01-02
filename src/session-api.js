import { apiBase } from './api-base.js';

export async function gameRequest(path, data, signal) {
  const timeout = AbortSignal.timeout(path === 'frame' ? 60000 : 20000);
  const response = await fetch(apiBase(window.location) + '/api/game/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data), signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  });
  if (!response.ok) {
    const error = new Error('Game request failed');
    error.status = response.status;
    throw error;
  }
  return path === 'frame' ? response.arrayBuffer() : response.json();
}

export async function revealFrame(packet, encodedKey) {
  const raw = Uint8Array.from(atob(encodedKey), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(packet, 0, 12) },
    key, new Uint8Array(packet, 12));
  const first = new Uint8Array(bytes)[0];
  const type = first === 0xff ? 'image/jpeg' : first === 0x89 ? 'image/png' : 'image/webp';
  return URL.createObjectURL(new Blob([bytes], { type }));
}

export async function retryResult({ id }) {
  try {
    const result = await gameRequest('retry', { id });
    return result.saved ? { status: 'saved', place: result.place } : { status: 'retry' };
  } catch (error) {
    return { status: error.status === 410 ? 'rejected' : 'retry' };
  }
}

// A retry uses the very same version. Never turn a lost response into a
// second answer, item choice or new timer.
export async function requestMove(data, signal, waitForRetry) {
  for (let attempt = 0; ; attempt++) {
    try { return await gameRequest('act', data, signal); }
    catch (error) {
      signal.throwIfAborted();
      if ([400, 404, 409, 410, 415].includes(error.status)) throw error;
      if (attempt || error.status === 429) await waitForRetry(signal);
    }
  }
}
