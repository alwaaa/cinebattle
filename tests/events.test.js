import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, resolveRound, roundDurationMs, skipRound } from '../rules.js';
import { createEventManager } from '../src/event-manager.js';
import { EVENTS } from '../src/event-catalog.js';
import { eventIcon } from '../src/event-icons.js';
import { inventorySize, removableItems, safeGifts, withoutItem } from '../src/event-items.js';
import { acquireItem, scoreModifiers } from '../src/inventory.js';
import { eligibleItems, ITEMS } from '../src/items.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE as mode } from '../src/endless-mode.js';
import { DAVEL } from '../src/boss-config.js';
import { createBossBattle } from '../src/boss-battle.js';

const context = { mode, roundNumber: 8 };
// Stable replay fixtures. Each seed starts with the named event.
const seeds = { film: 0, horror: 2, awards: 3, screening: 4, pace: 6, recut: 7,
  rehearsal: 9, studio: 17, slot: 18, break: 20, deal: 38 };
function open(id, state = createRun(), seed = seeds[id], options = context) {
  const pending = createEventManager(seed).open(state, options);
  assert.equal(pending.event.id, id);
  return pending;
}
const pick = (id, index, state, ...ids) => open(id, state).choose(index, ...ids).state;
const run = health => ({ ...createRun(), health });
const take = (state, ...ids) => ids.reduce((s, id) => acquireItem(s, ITEMS.find(i => i.id === id)), state);
const answer = state => resolveRound(state, true, 500);
const time = state => roundDurationMs(state.inventory, { state });
const mods = state => scoreModifiers(state.inventory, state.health, 0, { state });

test('events occur once after every seventh completed round while alive, with fresh bags per run', () => {
  const state = createRun();
  const manager = createEventManager(0);
  const seen = [];
  for (let i = 0; i <= 770; i++) {
    const next = { mode, roundNumber: i + 1 };
    const pending = manager.open(state, next);
    assert.equal(Boolean(pending), i > 0 && i % 7 === 0);
    if (!pending) continue;
    assert.equal(manager.open(state, next), null);
    assert.equal(pending.choose(-1).state, state);
    assert.equal(pending.choose(-1), null);
    assert.notEqual(pending.event.id, seen.at(-1));
    seen.push(pending.event.id);
    if (seen.length % 11 === 0) assert.equal(new Set(seen.slice(-11)).size, 11);
  }
  assert.equal(createEventManager(0).open(run(0), context), null);
  assert.equal(createEventManager(0).open(state, context).event.id, seen[0]);
  assert.deepEqual(createRun().events, {});
});

test('each of 11 events can appear first regardless of stats, has its own icon and accepts a neutral choice', () => {
  assert.equal(EVENTS.length, 11);
  assert.equal(new Set(EVENTS.map(e => eventIcon(e.id))).size, 11);
  for (const { id } of EVENTS) {
    assert.doesNotMatch(eventIcon(id), /undefined/);
    const state = take(run(1), 'golden_ticket');
    const pending = open(id, state);
    assert.equal(pending.choices.length, 3);
    const index = pending.choices.findIndex(choice => choice.skip);
    assert.equal(pending.choose(index).state, state);
    assert.equal(pending.choose(0), null);
  }
});

test('intermission, film and fixed rewards respect caps and do not advance answers or streaks', () => {
  const before = answer(take(run(90), 'golden_ticket', 'perfect_take'));
  assert.equal(pick('break', 0, before).health, 100);
  const rest = pick('break', 1, before);
  assert.equal(rest.health, 100);
  assert.equal(rest.maxHealth, 110);
  const paid = pick('break', 2, before);
  assert.equal(paid.score, before.score + 15000);
  assert.equal(paid.inventory, before.inventory);
  assert.equal(paid.correct, 1);
  assert.equal(pick('film', 1, before).score, before.score + 10000);
  assert.equal(pick('film', 2, run(50)).health, 65);
  for (const health of [40, 100]) {
    const film = pick('film', 0, run(health));
    assert.equal(film.maxHealth, 70);
    assert.equal(film.health, Math.min(health, 70));
    assert.equal(answer(film).earned, 12500);
  }
  assert.equal(pick('film', 0, { ...run(40), maxHealth: 40 }).health, 10);
  assert.equal(open('film', { ...run(39), maxHealth: 39 }).choose(0), null);
});

test('deals charge exact HP regardless of defenses and reject lethal choices, even on repeated calls', () => {
  for (const [index, cost, bonus] of [[0, 15, 0.35], [1, 35, 1]]) {
    const denied = open('deal', run(cost));
    assert.ok(denied.choices[index].disabled);
    assert.equal(denied.choose(index), null);
    assert.ok(denied.choose(2));
    const state = take(run(cost + 1), 'low_budget', 'stunt_double', 'second_take');
    const pending = open('deal', state);
    const next = pending.choose(index).state;
    assert.equal(next.health, 1);
    assert.equal(next.inventory, state.inventory);
    assert.equal(mods(next).permanentScore, 1 + bonus);
    assert.equal(pending.choose(index), null);
    assert.equal(pending.choose(2), null);
  }
});

test('slot has a guaranteed payout, independent 75% and 50% thresholds, no reroll or stake', () => {
  const state = { ...createRun(), score: 123 };
  assert.equal(pick('slot', 0, state).score, 10123);
  for (const [seed, cautious, allIn] of [[18, 20000, 35000], [37, 20000, 0], [114, 0, 0]]) {
    for (const [index, amount] of [[1, cautious], [2, allIn]]) {
      const slot = open('slot', state, seed);
      assert.equal(slot.choose(index).state.score, 123 + amount);
      assert.equal(slot.choose(index), null);
    }
  }
});

test('studio contracts pay once, fail on mistakes, skips and timeouts, including protected skips', () => {
  for (const [index, target, prize, penalty] of [[0, 3, 25000, 10], [1, 5, 75000, 25]]) {
    const start = pick('studio', index, take(createRun(), 'golden_ticket'));
    let state = start;
    for (let i = 0; i < target; i++) {
      assert.equal(state.events.contract.progress, i);
      state = answer(state);
    }
    assert.equal(state.events.contract, undefined);
    assert.equal(state.score, target * 7500 + prize);
    assert.equal(answer(state).score, state.score + 7500);
    for (const outcome of ['mistake', 'skip', 'timeout']) {
      const failed = resolveRound(answer(start), false, outcome === 'timeout' ? 15000 : 100, undefined, { outcome });
      assert.equal(failed.events.contract, undefined);
      assert.equal(failed.health, 80 - penalty);
      assert.equal(answer(failed).score, 15000);
    }
    const protectedSkip = take({ ...start, health: penalty }, 'editing_scissors', 'stunt_double');
    const dead = skipRound(protectedSkip);
    assert.equal(dead.health, 0);
    assert.equal(dead.inventory.counts.stunt_double, 1);
  }
  const classic = { ...context, mode: CLASSIC_MODE };
  assert.equal(open('studio', createRun(), 17, classic).choose(1), null);
  assert.equal(open('rehearsal', createRun(), 9, classic).choose(0), null);
});

test('horror multiplies only ordinary points and mistake damage for exactly five rounds', () => {
  for (const [index, factor] of [[0, 2], [1, 0.5]]) {
    const start = pick('horror', index, take(createRun(), 'blood_contract', 'burning_ticket', 'low_budget'));
    let state = start;
    for (let i = 5; i > 0; i--) {
      assert.equal(state.events.horror.left, i);
      state = answer(state);
      assert.equal(state.earned, 17000 * factor);
    }
    assert.equal(state.health, 65);
    assert.equal(state.events.horror, undefined);
    assert.equal(answer(state).earned, 17000);
    const failed = skipRound(start);
    assert.equal(failed.events.horror.left, 4);
    assert.equal(failed.health, 100 - Math.round(30 * 0.75 * factor));
    assert.equal(skipRound(take(start, 'second_take')).health, 100);
    assert.equal(pick('deal', 1, start).health, 65);
    assert.equal(pick('screening', 2, start).score, 20000);
  }
});

test('screening uses eligible items, recalculates both gifts, avoids automatic risks, limits offers and blocks retries', () => {
  const state = take(run(1), 'big_popcorn', 'big_popcorn', 'film_camera', 'season_pass');
  const excluded = ['blood_contract', 'low_budget', 'devils_deal', 'burning_ticket', 'race_against_time',
    'big_popcorn', 'season_pass', 'film_camera', 'popcorn'];
  assert.ok(safeGifts(state, context).every(item => !excluded.includes(item.id)));
  const pending = open('screening', state);
  const offer = pending.offer();
  assert.equal(new Set(offer).size, 5);
  assert.deepEqual(pending.offer(), offer);
  assert.equal(pending.choose(1, 'film_camera'), null);
  assert.deepEqual(pending.choose(1, offer[0].id).state, acquireItem(state, offer[0], context));
  assert.equal(pending.choose(1, offer[1].id), null);
  for (let seed = 0; seed < 1000; seed++) {
    const event = createEventManager(seed).open(state, context);
    if (event.event.id !== 'screening') continue;
    const result = event.choose(0);
    assert.equal(result.items.length, 2);
    let next = state;
    for (const item of result.items) {
      assert.ok(safeGifts(next, context).includes(item));
      next = acquireItem(next, item, context);
    }
    assert.deepEqual(result.state, next);
  }
});

test('recut removes one permanent copy and preserves earned actions, other copies and historical limits', () => {
  const noItems = open('recut', take(run(10), 'second_take', 'rewind', 'popcorn', 'stand_in'));
  assert.ok(noItems.choices[0].disabled && noItems.choices[1].disabled);
  assert.equal(noItems.choose(0, 'second_take'), null);
  assert.equal(noItems.choose(2).state.score, 5000);
  let state = answer(take(run(20), 'perfect_take', 'oscar', 'rewind'));
  state = answer(take(state, 'perfect_take'));
  assert.equal(state.inventory.streakBonusHundredths, 45);
  const cut = pick('recut', 0, state, 'perfect_take');
  assert.equal(cut.inventory.counts.perfect_take, 1);
  assert.equal(cut.inventory.streakBonusHundredths, 30);
  const older = removableItems(state).find(entry => entry.bonus === 30);
  assert.equal(pick('recut', 0, state, older.key).inventory.streakBonusHundredths, 15);
  assert.equal(cut.health, 50);
  assert.equal(cut.score, state.score);
  const retired = withoutItem(cut, 'oscar');
  assert.equal(retired.inventory.progress.oscar, undefined);
  assert.equal(take(retired, 'oscar'), retired);
  assert.ok(!eligibleItems(retired.health, retired.maxHealth, { state: retired }).some(i => i.id === 'oscar'));
  assert.equal(removableItems(retired).length, 1);
  const vip = take(pick('break', 1, createRun()), 'vip_ticket');
  assert.equal(withoutItem(vip, 'vip_ticket').health, 110);
  assert.equal(withoutItem(vip, 'vip_ticket').maxHealth, 110);
  const cola = skipRound(take(createRun(), 'large_cola', 'large_cola'));
  assert.equal(time(withoutItem(cola, 'large_cola')), 18000);
  const extra = take(cola, 'large_cola');
  assert.equal(time(withoutItem(extra, 'large_cola')), 21000);
  assert.equal(time(withoutItem(extra, 'large_cola:1')), 18000);
  const deal = pick('deal', 0, take(createRun(), 'devils_deal'));
  const removed = withoutItem(deal, 'devils_deal');
  assert.equal(removed.health, 35);
  assert.equal(mods(removed).permanentScore, 1.35);
});

test('exchange previews cannot mutate the run or obtain a replacement outside the offer', () => {
  const state = take(run(40), 'golden_ticket', 'season_pass', 'word_of_mouth');
  const snapshot = structuredClone(state);
  const pending = open('recut', state);
  const offer = pending.offer('golden_ticket');
  assert.equal(offer.length, 3);
  assert.deepEqual(pending.offer('golden_ticket'), offer);
  assert.equal(pending.choose(1, 'golden_ticket', 'golden_ticket'), null);
  assert.equal(pending.choose(1, 'unknown', offer[0].id), null);
  assert.deepEqual(state, snapshot);
  const result = pending.choose(1, 'golden_ticket', offer[0].id);
  assert.deepEqual(result.state, acquireItem(withoutItem(state, 'golden_ticket'), offer[0], context));
  assert.deepEqual(state, snapshot);
});

test('pace changes final seconds after item factors, excludes conditional bonuses from payment and respects both minima', () => {
  const state = take(createRun(), 'race_against_time', 'directors_cut');
  const fast = pick('pace', 0, state);
  assert.equal(time(fast), time(state) - 2000);
  assert.equal(mods(fast).permanentScore, 1.5);
  const slow = pick('pace', 1, state);
  assert.equal(time(slow), time(state) + 3000);
  assert.equal(mods(slow).permanentScore, 0.75);
  const short = take(state, 'race_against_time', 'race_against_time', 'perfect_script');
  assert.equal(open('pace', short).choose(0), null);
  const low = pick('pace', 1, take(createRun(), 'big_popcorn', 'big_popcorn'));
  assert.equal(mods(low).permanentScore, 0.25);
  assert.equal(open('pace', take(low, 'full_house')).choose(1), null);
  assert.equal(time(take(fast, 'race_against_time', 'race_against_time')), 5000);
});

test('awards count remaining copies instead of item types or charges and cap both prizes', () => {
  const state = take(run(5), 'golden_ticket', 'golden_ticket', 'rewind', 'rewind', 'second_take');
  assert.equal(inventorySize(state.inventory), 5);
  assert.equal(pick('awards', 0, state).score, 10000);
  assert.equal(pick('awards', 1, state).health, 20);
  assert.equal(mods(pick('awards', 2, state)).permanentScore, 2.3);
  const many = take(state, ...Array(25).fill('golden_ticket'));
  assert.equal(pick('awards', 0, many).score, 50000);
  assert.equal(pick('awards', 1, many).health, 55);
});

test('rehearsal protects against all first misses or enhances every hit, while ordinary effects pause in battle', () => {
  const ordinary = pick('studio', 0, pick('horror', 0, pick('pace', 0, createRun())));
  for (const outcome of ['skip', 'timeout', 'mistake']) {
    const state = pick('rehearsal', 1, ordinary);
    const fight = createBossBattle(DAVEL, 20, state);
    assert.equal(fight.config.questionMs, 10000);
    fight.beginQuestion();
    assert.deepEqual(fight.answer(outcome, outcome === 'timeout' ? 10000 : 10), { correct: false, loss: 0, blocked: true });
    assert.equal(fight.battle.correct + fight.battle.wrong, 0);
    assert.equal(fight.battle.bossHp, 100);
    fight.beginQuestion();
    assert.equal(fight.answer('mistake', 10).loss, 20);
  }
  const ready = answer(pick('rehearsal', 0, ordinary));
  const fight = createBossBattle({ ...DAVEL, id: 'future' }, 20, ready);
  for (let i = 0; i < 4; i++) {
    fight.beginQuestion();
    assert.equal(fight.answer('correct', 100).loss, 25);
  }
  const next = fight.reward.state;
  assert.equal(next.score - ready.score, 50000);
  assert.equal(next.events.horror.left, 4);
  assert.equal(next.events.contract.progress, 1);
  assert.equal(next.events.rehearsal, undefined);
  assert.equal(pick('rehearsal', 2, run(90)).health, 100);
});

test('preparations survive ordinary rounds, combine across bags, and never leak into a later battle or run', () => {
  let state = pick('rehearsal', 0, createRun());
  for (let i = 0; i < 14; i++) state = answer(state);
  const second = open('rehearsal', state);
  assert.equal(second.choose(0), null);
  state = second.choose(1).state;
  const battle = createBossBattle(DAVEL, 40, state);
  battle.beginQuestion();
  assert.equal(battle.answer('skip', 20).blocked, true);
  while (battle.beginQuestion()) battle.answer('correct', 20);
  assert.equal(battle.questions.length, 5);
  const next = createBossBattle(DAVEL, 60, battle.reward.state);
  next.beginQuestion();
  assert.equal(next.answer('correct', 20).loss, 20);
  const fresh = createRun();
  assert.deepEqual(fresh.events, {});
  assert.equal(mods(fresh).permanentScore, 1);
  assert.equal(time(fresh), 15000);
  assert.equal(fresh.health, 100);
});
