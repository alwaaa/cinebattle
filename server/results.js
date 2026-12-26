import { createPlayer } from '../src/player.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { ENDLESS_MODE } from '../src/endless-mode.js';
import { isGameMode, resultMode } from '../src/game-modes.js';
import { isRunFinished, maxRunHealth, maxRunScore } from '../rules.js';

const maxClassicScore = maxRunScore(CLASSIC_MODE);
const maxClassicHealth = maxRunHealth(CLASSIC_MODE);

function validateClassicValues({ score, health }) {
  if (score > maxClassicScore || health > maxClassicHealth) {
    throw new Error('Некорректные очки или здоровье.');
  }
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
  return {
    ...createPlayer(input.nickname, input.anonymous), score: input.score, health: input.health, id: input.id, mode,
    ...(completedRounds === undefined ? {} : { completedRounds })
  };
}

