import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { resultMode } from '../src/game-modes.js';

export function createResultStore(file) {
  let queue = Promise.resolve();
  async function read() {
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  return {
    async list(mode = CLASSIC_MODE.id) {
      await queue;
      return (await read()).filter(entry => resultMode(entry) === mode);
    },
    add(result) {
      const operation = queue.then(async () => {
        const entries = await read();
        const existing = entries.find(entry => entry.id === result.id);
        if (existing) return existing;
        const entry = { ...result, createdAt: new Date().toISOString() };
        entries.push(entry);
        await mkdir(dirname(file), { recursive: true });
        const temp = file + '.tmp';
        await writeFile(temp, JSON.stringify(entries, null, 2), 'utf8');
        await rename(temp, file);
        return entry;
      });
      queue = operation.catch(() => {});
      return operation;
    }
  };
}
