import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, resolveRound, roundDurationMs } from '../rules.js';
import { ITEMS, eligibleItems } from '../src/items.js';
import { acquireItem } from '../src/inventory.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';
import { EVENTS } from '../src/event-catalog.js';
import { createEventManager } from '../src/event-manager.js';
import { Game, prepareCatalog } from '../server/game.js';

const films = Array.from({ length: 16 }, (_, i) => ({
  title: 'Премьера ' + i, year: 2000 + i, kinopoiskId: 90000 + i,
  frames: ['still-' + i], aliases: ['Premiere ' + i]
}));
const catalog = prepareCatalog(films);
const player = { mode: 'endless', anonymous: true };
const random = () => 0.99999;

test('duplicate films merge their aliases and frames, missing frames do not count toward the minimum', () => {
  const extra = { ...films[0], title: 'Второе название', aliases: ['Другой вариант'], frames: ['still-0', 'alternate'] };
  const copy = prepareCatalog([...films, extra, { ...extra, kinopoiskId: 20, frames: [] }]);
  assert.equal(copy.films.length, films.length);
  assert.deepEqual(copy.films[0].frames, ['still-0', 'alternate']);
  for (const name of [films[0].title, extra.title, ...extra.aliases, ...films[0].aliases]) {
    assert.equal(copy.answers.classify(name, copy.films[0]), 'exact');
  }
  assert.throws(() => prepareCatalog([...films.slice(0, 9), extra]), /CATALOG_UNAVAILABLE/);
});

function healthy(state) {
  assert.ok(Number.isSafeInteger(state.score) && state.score >= 0);
  assert.ok(Number.isInteger(state.health) && state.health >= 0 && state.health <= state.maxHealth);
  assert.ok(Object.values(state.inventory.counts).every(n => Number.isInteger(n) && n > 0));
}

test('all ordered item pairs respect pickup limits, damage, clocks, scoring and state isolation', t => {
  let cases = 0, pairs = 0, prohibited = 0;
  const distinct = new Set();
  for (const a of ITEMS) for (const b of ITEMS) {
    const start = { ...createRun(), health: 40 };
    const first = acquireItem(start, a);
    // Allow healing items to be picked even after another healing reward.
    const before = { ...first, health: Math.min(35, first.health) };
    const eligible = eligibleItems(before.health, before.maxHealth, { state: before }).includes(b);
    const state = acquireItem(before, b);
    if (!eligible) {
      assert.equal(a.id, b.id);
      assert.ok(b.effects.unique || b.effects.runLimit === 1);
      assert.equal(state, before);
      prohibited++;
      continue;
    }
    assert.notEqual(state, before);
    pairs++;
    if (a !== b) distinct.add([a.id, b.id].sort().join('/'));
    const snapshot = JSON.stringify(state);
    for (const mode of [CLASSIC_MODE, ENDLESS_MODE]) {
      const context = { mode, state, roundNumber: 5 };
      const duration = roundDurationMs(state.inventory, context);
      assert.ok(Number.isFinite(duration) && duration > 0);
      for (const [input, elapsed, expected] of [
        ['exact', 0, 'correct'], ['exact', 1500, 'correct'], ['exact', 3000, 'correct'],
        ['partial', 2100, 'partial'], ['incorrect', 900, 'mistake'], ['skip', 999, 'skip'],
        ['exact', duration - 0.5, 'correct'], ['exact', duration, 'timeout']
      ]) {
        const next = resolveRound(state, input, elapsed, undefined, context);
        healthy(next);
        assert.equal(next.inventory.previousRound.outcome, expected);
        assert.equal(next.valid, expected === 'correct');
        assert.equal(next.score - state.score, next.earned);
        assert.equal(next.correct, Number(expected === 'correct'));
        assert.equal(next.partial, Number(expected === 'partial'));
        if (!next.correct && !next.partial) assert.equal(next.earned, 0);
        if (next.health > 0) {
          const second = resolveRound(next, 'exact', 600, undefined, { mode, roundNumber: 6 });
          healthy(second);
          assert.equal(second.score - next.score, second.earned);
        }
        cases++;
      }
    }
    assert.equal(JSON.stringify(state), snapshot, a.id + ' / ' + b.id);
  }
  assert.equal(distinct.size, ITEMS.length * (ITEMS.length - 1) / 2);
  assert.equal(pairs + prohibited, ITEMS.length ** 2);
  t.diagnostic(JSON.stringify({ items: ITEMS.length, distinctPairs: distinct.size, pairs, prohibited, cases }));
});

function beforeEvent(seed, mode = 'endless') {
  const game = new Game({ ...player, mode }, catalog, { seed, random, now: () => 0 });
  for (let i = 0; i < 7; i++) {
    if (game.phase === 'reward') game.act({ action: 'reward', item: 'golden_ticket' });
    game.act({ action: 'ready' });
    game.act({ action: 'answer', text: 'Premiere ' + (15 - i) });
    game.act({ action: 'next' });
  }
  assert.equal(game.phase, 'event');
  assert.equal(game.completed, 7);
  return game;
}

test('every event choice and skip goes through the server phase machine exactly once', t => {
  const seeds = new Map();
  for (let seed = 0; seed < 1000 && seeds.size < EVENTS.length; seed++) {
    const { event } = createEventManager(seed).open(createRun(), { mode: ENDLESS_MODE, roundNumber: 8 });
    seeds.set(event.id, seed);
  }
  assert.equal(seeds.size, EVENTS.length);
  let choices = 0, skips = 0, disabled = 0;
  for (const [id, seed] of seeds) for (const mode of ['classic', 'endless']) {
    const initial = beforeEvent(seed, mode).view();
    assert.equal(initial.event.event.id, id);
    assert.ok(!('seed' in initial.event));
    for (let index = -1; index < initial.event.choices.length; index++) {
      const game = beforeEvent(seed, mode);
      const old = JSON.stringify(game.view());
      const choice = initial.event.choices[index];
      const ids = [];
      if (choice?.action === 'pick') ids.push(initial.event.offers.pick[0]);
      if (choice?.action === 'cut' || choice?.action === 'exchange') ids.push('golden_ticket');
      if (choice?.action === 'exchange') ids.push(initial.event.offers.golden_ticket[0]);
      const input = { action: 'event', index, ids };
      if (choice?.disabled) {
        assert.throws(() => game.act(input), /INVALID_ACTION/);
        assert.equal(JSON.stringify(game.view()), old);
        disabled++;
        continue;
      }
      assert.throws(() => game.act({ ...input, index: 999 }), /INVALID_ACTION/);
      assert.throws(() => game.act({ ...input, ids: ['invalid-item'] }), /INVALID_ACTION/);
      assert.equal(JSON.stringify(game.view()), old);
      const { eventResult } = game.act(input);
      if (index === -1) {
        assert.equal(eventResult.choice.skip, true);
        assert.deepEqual(game.state, initial.state);
        skips++;
      } else {
        assert.equal(eventResult.choice.title, choice.title);
        choices++;
      }
      assert.equal(game.phase, 'event-result');
      assert.throws(() => game.act(input), /WRONG_PHASE/);
      healthy(game.state);
      game.act({ action: 'next' });
      assert.equal(game.phase, 'frame');
      assert.equal(game.completed, 7);
    }
  }
  assert.equal(skips, 2 * EVENTS.length);
  t.diagnostic(JSON.stringify({ events: seeds.size, choices, skips, disabled }));
});

test('server uses the exact boundaries of the base scoring curve and the modified deadline', () => {
  for (const [elapsed, earned, hp] of [[0, 5000, 100], [1500, 5000, 100], [8175, 2501, 100],
    [14850, 1, 100], [15000, 1, 100], [16999, 1, 100], [17000, 0, 80]]) {
    let ms = 0;
    const game = new Game(player, catalog, { random, now: () => ms });
    game.act({ action: 'reward', item: 'directors_cut' });
    game.act({ action: 'ready' });
    assert.equal(game.view().durationMs, 17000);
    ms = elapsed;
    const { feedback } = game.act({ action: 'answer', text: 'Премьера 15' });
    assert.equal(feedback.earned, earned);
    assert.equal(game.state.score, earned);
    assert.equal(game.state.health, hp);
  }
});
