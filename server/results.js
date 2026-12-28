import { createPlayer } from '../src/player.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';
import { isGameMode, resultMode } from '../src/game-modes.js';
import { createRun, isRunFinished, maxRunHealth, maxRunScore, resolveRound } from '../rules.js';
import { planRound } from '../src/boss-config.js';
import { createBossBattle } from '../src/boss-battle.js';
import { eligibleItems } from '../src/items.js';
import { acquireItem } from '../src/inventory.js';
import { BOSS_HISTORY_VERSION, collectedItems, MAX_RECORDED_ROUNDS, MAX_RESULT_ITEMS } from '../src/run-history.js';

const maxClassicScore = maxRunScore(CLASSIC_MODE);
const maxClassicHealth = maxRunHealth(CLASSIC_MODE);

function validateClassicValues({ score, health }) {
  if (score > maxClassicScore || health > maxClassicHealth) {
    throw new Error('Некорректные очки или здоровье.');
  }
}

function validateHistory(input, mode) {
  const { roundHistory, completedRounds } = input;
  const invalid = () => { throw new Error('Некорректная история раундов.'); };
  if (!Array.isArray(roundHistory) || roundHistory.length !== completedRounds ||
      roundHistory.length > MAX_RECORDED_ROUNDS) invalid();

  let state = createRun();
  // Pending results from older clients used ordinary rounds throughout.
  const schedule = input.historyVersion === undefined ? { enabled: false } : undefined;
  for (const [index, round] of roundHistory.entries()) {
    if (isRunFinished(state.health, index, mode) || !Array.isArray(round)) invalid();
    const [outcome, elapsedMs, itemId] = round;
    const context = { roundNumber: index + 1, mode };
    const { boss, reward: hasReward } = planRound(state, mode, context.roundNumber, schedule);
    if (boss) {
      const [kind, id, questions] = round;
      if (round.length !== 3 || kind !== 'boss' || id !== boss.id || !Array.isArray(questions)) invalid();
      const fight = createBossBattle(boss, context.roundNumber, state);
      for (const question of questions) {
        if (!Array.isArray(question) || question.length !== 2 ||
            !fight.beginQuestion() || !fight.answer(...question)) invalid();
      }
      if (fight.battle.status === 'lost') {
        if (index + 1 !== completedRounds || input.health !== 0 || state.score !== input.score) invalid();
        return;
      }
      if (!fight.reward) invalid();
      state = fight.reward.state;
      continue;
    }
    if (round.length !== (hasReward ? 3 : 2) ||
        !['correct', 'mistake', 'skip', 'timeout'].includes(outcome) ||
        !Number.isFinite(elapsedMs) || elapsedMs < 0) invalid();
    if (hasReward) {
      const item = eligibleItems(state.health, state.maxHealth, { ...context, state }).find(item => item.id === itemId);
      if (!item) invalid();
      state = acquireItem(state, item, context);
    }
    state = resolveRound(state, outcome === 'correct', elapsedMs, undefined, { ...context, outcome });
    if (state.inventory.previousRound.outcome !== outcome) invalid();
  }
  if (!isRunFinished(state.health, completedRounds, mode) ||
      state.score !== input.score || state.health !== input.health) invalid();
}

export function validateResult(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      typeof input.anonymous !== 'boolean') throw new Error('Некорректный результат.');
  if (!Number.isSafeInteger(input.score) || input.score < 0 ||
      !Number.isSafeInteger(input.health) || input.health < 0) {
    throw new Error('Некорректные очки или здоровье.');
  }
  const mode = resultMode(input);
  const { completedRounds } = input;
  if (input.historyVersion !== undefined && (input.historyVersion !== BOSS_HISTORY_VERSION ||
      mode !== ENDLESS_MODE.id || input.roundHistory === undefined)) {
    throw new Error('Некорректная история раундов.');
  }
  if (!isGameMode(mode)) throw new Error('Некорректный режим.');
  if (mode === ENDLESS_MODE.id) {
    if (input.health !== 0 || !Number.isSafeInteger(completedRounds) || completedRounds < 1) {
      throw new Error('Некорректный результат забега.');
    }
  } else {
    validateClassicValues(input);
    if ((input.mode !== undefined || completedRounds !== undefined) &&
        (!Number.isSafeInteger(completedRounds) || completedRounds < 1 || completedRounds > CLASSIC_MODE.rounds ||
          !isRunFinished(input.health, completedRounds, CLASSIC_MODE))) {
      throw new Error('Некорректное число раундов.');
    }
  }
  if ((!input.anonymous || input.nickname !== undefined) &&
      (typeof input.nickname !== 'string' || !input.nickname.isWellFormed())) throw new Error('Некорректный ник.');
  if (typeof input.id !== 'string' || input.id.length !== 32 || /[^0-9a-f]/.test(input.id)) {
    throw new Error('Некорректный идентификатор.');
  }
  let { items } = input;
  // Accept stable identifiers from older clients even after an item leaves the catalog.
  if (items !== undefined && (!Array.isArray(items) || items.length > MAX_RESULT_ITEMS ||
      !items.every(id => typeof id === 'string' && /^[a-z][a-z0-9_]{0,47}$/.test(id)))) {
    throw new Error('Некорректная история предметов.');
  }
  if (input.roundHistory !== undefined) validateHistory(input, mode === ENDLESS_MODE.id ? ENDLESS_MODE : CLASSIC_MODE);
  if (input.historyVersion === BOSS_HISTORY_VERSION) {
    const recorded = collectedItems(input.roundHistory);
    if (items && (items.length !== recorded.length || items.some((id, i) => id !== recorded[i]))) {
      throw new Error('Некорректная история предметов.');
    }
    items = recorded;
  }
  return {
    ...createPlayer(input.nickname, input.anonymous), score: input.score, health: input.health, id: input.id, mode,
    ...(completedRounds === undefined ? {} : { completedRounds }),
    ...(items === undefined ? {} : { items })
  };
}

