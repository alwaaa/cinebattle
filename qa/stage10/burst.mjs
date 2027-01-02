import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

export async function exercise(measure,log) {
  // One bounded wave, one request above the capacity of the service. No further escalation.
  await measure('simultaneous-13',async c => {
    const players = Array.from({length:13},(_,i)=>c.player(i,'classic'));
    await Promise.all(players.map(async p => { await p.start(); await p.advance(); }));
    const first = await Promise.all(players.map(p=>p.packet([200,503])));
    let retries = 0;
    for (let i=0;i<players.length;i++) if (first[i]===503) {
      retries++;
      await sleep(350);
      first[i] = await players[i].packet();
    }
    await Promise.all(players.map(async (p,i) => {
      await p.reveal(first[i]);
      await p.answer('correct');
      assert.ok((await p.cancel()).cancelled);
    }));
    log('burst-retries',{ retries });
  });
}
