import { createAppServer } from '../../server/index.js';
import { connect, measurePool } from './database.mjs';
import { stats, telemetry } from './metrics.mjs';
import { StatementSync } from 'node:sqlite';

const pool = await connect();
const db = measurePool(pool);
let writes = [];
const run = StatementSync.prototype.run;
StatementSync.prototype.run = function (...args) {
  const start = performance.now();
  try { return run.apply(this, args); }
  finally { writes.push(performance.now() - start); }
};
telemetry(() => { db.reset(); writes = []; }, () => ({ ...db.snapshot(), sqlite: stats(writes) }));
const app = createAppServer({ pool });
app.listen(0, '127.0.0.1', () => process.send({ type: 'port', port: app.address().port }));
