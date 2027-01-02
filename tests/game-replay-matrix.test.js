import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, prepareCatalog } from '../server/game.js';
import { validateResult } from '../server/results.js';
import { createRunHistory, EVENT_HISTORY_VERSION } from '../src/run-history.js';
import { ITEMS } from '../src/items.js';
import { EVENTS } from '../src/event-catalog.js';

const films = Array.from({ length: 19 }, (_, i) => ({
  kinopoiskId: i ? 7000000 + i : 328,
  title: i ? 'Кинокартина ' + i : 'Властелин колец: Братство кольца',
  year: 2001 + i, frames: ['still' + i]
}));
const catalog = prepareCatalog(films);

// Fixed seeds make the first divergent game reproducible, including its event bag.
function play(seed, mode, stats) {
  let ms = 0, x = seed + 1;
  function random() {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  }
  const pick = arr => arr[Math.floor(random() * arr.length)];
  const game = new Game({ mode, anonymous: true }, catalog, { seed, random, now: () => ms });
  const history = createRunHistory(EVENT_HISTORY_VERSION, seed);
  const seen = new Set();
  let item;
  for (let step = 0; step < 1500 && !game.result; step++) {
    const view = game.view();
    switch (view.phase) {
      case 'reward':
        assert.equal(view.offer.length, 3);
        assert.equal(new Set(view.offer).size, 3);
        item = pick(view.offer);
        game.act({ action: 'reward', item });
        stats.items.add(item);
        break;
      case 'event': {
        const { choices, event, offers } = view.event;
        stats.events.add(event.id);
        stats.draws++;
        const options = choices.flatMap((c, i) => c.disabled ? [] : [i]);
        const index = pick([...options, -1]);
        const ids = [];
        const choice = choices[index];
        if (choice?.action === 'pick') ids.push(pick(offers.pick));
        if (choice?.action === 'cut' || choice?.action === 'exchange') {
          const key = pick(Object.keys(offers));
          ids.push(key);
          if (choice.action === 'exchange') ids.push(pick(offers[key]));
        }
        const { eventResult } = game.act({ action: 'event', index, ids });
        history.recordEvent({ record: [event.id, index, ...ids], items: eventResult.items.map(id => ({ id })) });
        break;
      }
      case 'boss-intro':
        assert.equal((view.completed + 1) % 20, 0);
        game.act({ action: 'boss' });
        break;
      case 'frame': {
        if (seen.size === films.length) seen.clear();
        assert.ok(!seen.has(view.frame));
        seen.add(view.frame);
        const movie = films.find(f => f.frames[0] === view.frame);
        ms += Math.floor(random() * 400);
        game.act({ action: 'ready' });
        const deadline = game.view().durationMs;
        assert.ok(deadline > 0 && Number.isFinite(deadline));
        const fail = view.completed >= 119 || random() < (seed % 2 ? 0.13 : 0.35);
        const kind = fail ? pick(['skip', 'mistake', 'timeout'])
          : movie === films[0] && random() < 0.7 ? 'partial' : 'correct';
        const elapsed = kind === 'timeout' ? Math.ceil(deadline) + 1
          : Math.min(Math.floor(deadline / 2), pick([0, 1499, 1500, 1501, 2999, 3000, 4100]));
        ms += elapsed;
        const text = kind === 'partial' ? 'Властелин колец' : kind === 'correct' ? movie.title : 'Ошибочный ответ';
        const action = kind === 'timeout' || kind === 'skip' ? kind : 'answer';
        const { feedback } = game.act({ action, text });
        assert.equal(feedback.outcome, kind);
        stats[kind]++;
        if (view.fight) {
          assert.equal(deadline, 10000);
          assert.deepEqual(view.state.inventory, game.state.inventory);
          assert.equal(game.state.score - view.state.score, game.fight.reward ? 50000 : 0);
          if (game.fight.battle.status !== 'ready') {
            stats[game.fight.reward ? 'won' : 'lost']++;
            history.recordBoss(game.fight);
          }
        } else history.record(kind, elapsed, item);
        item = undefined;
        break;
      }
      default:
        assert.ok(['feedback', 'battle-feedback', 'event-result'].includes(view.phase));
        game.act({ action: 'next' });
    }
  }
  assert.ok(game.result, 'game did not finish');
  stats.rounds += game.completed;
  if (mode === 'classic') assert.ok(game.completed <= 10 && (game.completed === 10 || !game.result.health));
  else assert.equal(game.result.health, 0);
  // Separate replay checks the order of effects and the persisted item log.
  const recorded = history.result();
  assert.deepEqual(validateResult({ ...game.result, ...recorded }), game.result);
}

test('replay mixed full games, including boss rewards, exchanges, partial answers and deaths', t => {
  const count = Number(process.env.CINEBATTLE_QA_RUNS ?? 100);
  assert.ok(Number.isInteger(count) && count >= 100 && count <= 10000);
  const stats = { items: new Set(), events: new Set(), draws: 0, rounds: 0, won: 0, lost: 0,
    correct: 0, partial: 0, mistake: 0, timeout: 0, skip: 0 };
  for (const mode of ['classic', 'endless']) for (let seed = 0; seed < count; seed++) {
    try { play(seed, mode, stats); }
    catch (e) { t.diagnostic(mode + ' seed ' + seed); throw e; }
  }
  assert.equal(stats.items.size, ITEMS.length);
  assert.equal(stats.events.size, EVENTS.length);
  assert.ok(stats.won && stats.lost && stats.partial);
  t.diagnostic(JSON.stringify({ perMode: count, ...stats, items: stats.items.size, events: stats.events.size }));
});
