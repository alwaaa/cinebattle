import { createRequire } from 'node:module';

// One local writer, one transaction per accepted move. No browser tokens in
// the database: the lookup key and request signature are SHA-256 digests.
export function openJournal(filename) {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS checkpoints (
      kind TEXT NOT NULL, id TEXT NOT NULL, expires INTEGER NOT NULL, data TEXT NOT NULL,
      PRIMARY KEY (kind, id)
    );
  `);
  const upsert = db.prepare('INSERT OR REPLACE INTO checkpoints VALUES (?, ?, ?, ?)');
  const drop = db.prepare('DELETE FROM checkpoints WHERE kind=? AND id=?');
  const all = db.prepare('SELECT id,data FROM checkpoints WHERE kind=?');
  const expire = db.prepare('DELETE FROM checkpoints WHERE expires<=?');
  return {
    entries(kind) { return all.all(kind).map(({ id, data }) => [id, JSON.parse(data)]); },
    put(kind, id, row) { upsert.run(kind, id, Math.ceil(row.until), JSON.stringify(row)); },
    remove(kind, id) { drop.run(kind, id); },
    expire(now) { expire.run(Math.floor(now)); },
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { fn(); db.exec('COMMIT'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    close() { db.close(); }
  };
}
