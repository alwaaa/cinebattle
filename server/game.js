import { randomBytes } from 'node:crypto';
import { createRun, isRunFinished, rewardChoices, roundDurationMs, roundOutcome, resolveRound, shuffled, RULES } from '../rules.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';
import { createPlayer } from '../src/player.js';
import { createAnswerIndex } from '../src/answer-validation.js';
import { createEventManager } from '../src/event-manager.js';
import { removableItems } from '../src/event-items.js';
import { planRound } from '../src/boss-config.js';
import { createBossBattle } from '../src/boss-battle.js';
import { acquireItem, scoreModifiers } from '../src/inventory.js';
import { MAX_RESULT_ITEMS } from '../src/run-history.js';
import { ITEMS } from '../src/items.js';

// Monotonic within a process, with an epoch shared across restarts.
export const gameClock = () => performance.timeOrigin + performance.now();

export class GameError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function requireInput(valid) {
  if (!valid) throw new GameError(400, 'INVALID_ACTION');
}

export function prepareCatalog(rows) {
  const unique = new Map();
  for (const movie of rows ?? []) {
    if (!movie.frames?.length) continue;
    const prev = unique.get(movie.kinopoiskId);
    unique.set(movie.kinopoiskId, prev ? {
      ...prev, frames: [...new Set([...prev.frames, ...movie.frames])],
      aliases: [...new Set([...(prev.aliases ?? []), movie.title, ...(movie.aliases ?? [])])]
    } : movie);
  }
  const films = [...unique.values()];
  if (films.length < RULES.rounds) throw new GameError(503, 'CATALOG_UNAVAILABLE');
  return { films, answers: createAnswerIndex(films), byId: unique };
}

// Mutations are synchronous. Nothing from a request is merged into the run.
export class Game {
  constructor({ mode, nickname, anonymous }, catalog, { now = gameClock, seed, random = Math.random, loadImage } = {}) {
    requireInput([CLASSIC_MODE.id, ENDLESS_MODE.id].includes(mode) && typeof anonymous === 'boolean');
    requireInput((anonymous && nickname == null) || (typeof nickname === 'string' && nickname.isWellFormed()));
    try { this.player = createPlayer(nickname, anonymous); }
    catch { throw new GameError(400, 'INVALID_PLAYER'); }
    this.mode = mode === CLASSIC_MODE.id ? CLASSIC_MODE : ENDLESS_MODE;
    this.catalog = catalog;
    this.now = now;
    this.random = random;
    this.sealed = Boolean(loadImage);
    this.events = createEventManager(seed);
    this.state = createRun();
    this.completed = 0;
    this.deck = [];
    this.items = [];
    this.plan();
  }

  snapshot() {
    const { state, completed, phase, player, frames, issued, started, durationMs, items, result, boss,
      opening, frameKey, replacements } = this;
    return { state, completed, phase, player, frames, issued, started, durationMs, items, result, boss,
      opening, frameKey, replacements, mode: this.mode.id, events: this.events.snapshot(),
      offer: this.offer?.map(item => item.id), movie: this.movie?.kinopoiskId,
      deck: this.deck.map(movie => movie.kinopoiskId),
      fight: this.fight && { round: this.fight.battle.roundNumber, questions: this.fight.questions,
        initial: this.battleStart, active: this.fight.battle.status === 'active' } };
  }

  static restore(data, catalog, { now = gameClock, random = Math.random, loadImage } = {}) {
    const { mode, events, offer, movie, deck, fight, ...fields } = data;
    const game = Object.assign(Object.create(Game.prototype), fields, {
      mode: mode === 'classic' ? CLASSIC_MODE : ENDLESS_MODE, catalog, now, random, sealed: Boolean(loadImage),
      events: createEventManager(events.seed, events), offer: offer?.map(id => ITEMS.find(item => item.id === id)),
      movie: catalog.byId.get(movie), deck: deck.map(id => catalog.byId.get(id)).filter(Boolean)
    });
    if (movie != null && !game.movie) throw new GameError(503, 'CATALOG_CHANGED');
    if (game.phase === 'event') game.pending = game.events.resume(game.state, game.context);
    if (fight) {
      game.battleStart = fight.initial;
      game.fight = createBossBattle(game.boss, fight.round, fight.initial);
      for (const [outcome, ms] of fight.questions) {
        game.fight.beginQuestion();
        game.fight.answer(outcome, ms);
      }
      if (fight.active) game.fight.beginQuestion();
    }
    return game;
  }

  get context() {
    return { roundNumber: this.completed + 1, mode: this.mode, state: this.state };
  }

  plan() {
    const { boss, reward } = planRound(this.state, this.mode, this.completed + 1);
    this.boss = boss;
    if (!reward) return this.afterReward();
    this.offer = rewardChoices(this.state, this.context, this.random);
    this.phase = 'reward';
  }

  afterReward() {
    this.pending = this.events.open(this.state, this.context);
    if (this.pending) this.phase = 'event';
    else this.begin();
  }

  begin() {
    if (this.boss) this.phase = 'boss-intro';
    else this.frame();
  }

  frame(replacement = false) {
    if (!this.deck.length) this.deck = shuffled(this.catalog.films, this.random);
    this.movie = this.deck.pop();
    this.frames = shuffled(this.movie.frames, this.random);
    this.phase = 'frame';
    this.frameKey = null;
    this.durationMs = this.fight?.config.questionMs ?? roundDurationMs(this.state.inventory, this.context);
    if (!replacement) {
      this.issued = this.now();
      this.replacements = 0;
    }
  }

  ready() {
    if (this.sealed) {
      requireInput(this.frameKey);
      this.opening = this.now();
      this.phase = 'revealed';
      return;
    }
    // Compatibility for offline fixtures without the image delivery service.
    this.started = Math.min(this.now(), this.issued + 1500);
    this.phase = 'active';
    this.fight?.beginQuestion();
  }

  presented() {
    // Both the display acknowledgement and answer travel in the same direction.
    // Bound the allowance for delivery of the key, image decode and painting.
    this.started = Math.min(this.now(), this.opening + 500);
    this.phase = 'active';
    this.frameKey = null;
    this.fight?.beginQuestion();
  }

  finish(health = this.state.health) {
    this.phase = 'finished';
    this.result = { ...this.player, id: randomBytes(16).toString('hex'), mode: this.mode.id,
      health, score: this.state.score, completedRounds: this.completed, items: this.items };
  }

  settleBattle() {
    const { battle, reward } = this.fight;
    if (battle.status === 'ready') {
      this.phase = 'battle-feedback';
      return;
    }
    this.completed++;
    if (reward) this.state = reward.state;
    if (battle.status === 'lost') this.finish(0);
    else this.phase = 'feedback';
  }

  answer(action, text) {
    const elapsed = Math.max(0, this.now() - this.started);
    if (action === 'answer') requireInput(typeof text === 'string' && text.trim() && text.length <= 160 && text.isWellFormed());
    if (action === 'timeout' && elapsed < this.durationMs) return {};
    const guess = action === 'answer' ? this.catalog.answers.classify(text, this.movie) : action;
    const outcome = roundOutcome(guess, elapsed, this.durationMs);
    const feedback = { outcome, title: this.movie.title, year: this.movie.year, elapsed };
    this.movie = this.frames = null;
    if (this.fight) {
      const hit = this.fight.answer(outcome, elapsed);
      this.settleBattle();
      return { feedback: { ...feedback, ...hit } };
    }
    const { valid, earned, damageFeedback, ...state } =
      resolveRound(this.state, outcome, elapsed, this.durationMs, this.context);
    this.state = state;
    this.completed++;
    if (isRunFinished(state.health, this.completed, this.mode)) this.finish();
    else this.phase = 'feedback';
    return { feedback: { ...feedback, valid, earned, damageFeedback } };
  }

  remember(item) {
    if (this.items?.length === MAX_RESULT_ITEMS) this.items = undefined;
    this.items?.push(item.id);
  }

  act({ action, item, index, ids, text }) {
    if (this.phase === 'reward' && action === 'reward') {
      const selected = this.offer.find(entry => entry.id === item);
      requireInput(selected);
      this.state = acquireItem(this.state, selected, this.context);
      this.remember(selected);
      this.offer = null;
      this.afterReward();
    } else if (this.phase === 'event' && action === 'event') {
      requireInput(Array.isArray(ids) && ids.length <= 2);
      const result = this.pending.choose(index, ...ids);
      requireInput(result);
      this.pending = null;
      this.state = result.state;
      result.items.forEach(gift => this.remember(gift));
      this.phase = 'event-result';
      return { eventResult: { choice: result.choice, items: result.items.map(x => x.id), removedId: result.removedId } };
    } else if (this.phase === 'event-result' && action === 'next') {
      this.begin();
    } else if (this.phase === 'boss-intro' && action === 'boss') {
      this.battleStart = this.state;
      this.fight = createBossBattle(this.boss, this.completed + 1, this.state);
      if (this.fight.battle.status === 'ready') this.frame();
      else this.settleBattle();
    } else if (this.phase === 'battle-feedback' && action === 'next') {
      this.frame();
    } else if (this.phase === 'feedback' && action === 'next') {
      this.fight = null;
      this.battleStart = null;
      this.plan();
    } else if (!this.sealed && this.phase === 'frame' && action === 'unavailable') {
      // Clients never select a replacement film, even on the local preview.
      if (this.frames.length > 1) this.frames.shift();
      else return { exhausted: true };
    } else if (this.phase === 'frame' && action === 'ready') {
      this.ready();
    } else if (this.phase === 'revealed' && action === 'shown') {
      this.presented();
    } else if (this.phase === 'active' && ['answer', 'skip', 'timeout'].includes(action)) {
      return this.answer(action, text);
    } else throw new GameError(409, 'WRONG_PHASE');
    return {};
  }

  view() {
    const { state, phase, completed, fight, pending } = this;
    const view = { phase, state, completed,
      multiplier: scoreModifiers(state.inventory, state.health, Infinity, this.context).permanentScore };
    if (phase === 'reward') view.offer = this.offer.map(item => item.id);
    if (phase === 'event' || phase === 'event-result') view.normalMs = roundDurationMs(state.inventory, this.context);
    if (pending) {
      const { id, name, story } = pending.event;
      const offers = {};
      if (pending.choices.some(c => c.action === 'pick')) offers.pick = pending.offer().map(x => x.id);
      if (pending.choices.some(c => c.action === 'exchange')) {
        for (const { key } of removableItems(state)) offers[key] = pending.offer(key).map(x => x.id);
      }
      view.event = { event: { id, name, story }, choices: pending.choices, offers };
    }
    if (phase === 'boss-intro') view.boss = this.boss;
    if (fight) {
      const { effects, ...battle } = fight.battle;
      view.fight = { config: fight.config, battle };
      if (fight.reward) view.fight.reward = { points: fight.reward.points, heal: fight.reward.heal };
    }
    if (phase === 'frame') {
      if (this.sealed) view.sealed = true;
      else view.frame = this.frames[0];
    }
    if (phase === 'revealed') {
      view.frameKey = this.frameKey;
      view.durationMs = this.durationMs;
    }
    if (phase === 'active') {
      view.durationMs = this.durationMs;
      view.remainingMs = Math.max(0, this.durationMs - (this.now() - this.started));
    }
    return view;
  }
}
