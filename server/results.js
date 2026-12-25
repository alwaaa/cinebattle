import { createPlayer } from '../src/player.js';
import { CLASSIC_MODE } from '../src/classic-mode.js';
import { maxRunHealth, maxRunScore } from '../rules.js';

const maxClassicScore = Math.min(maxRunScore(CLASSIC_MODE), 2 ** 31 - 1);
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
  validateClassicValues(input);
  if ((!input.anonymous || input.nickname !== undefined) &&
      (typeof input.nickname !== 'string' || !input.nickname.isWellFormed())) throw new Error('Некорректный ник.');
  if (typeof input.id !== 'string' || input.id.length !== 32 || /[^0-9a-f]/.test(input.id)) {
    throw new Error('Некорректный идентификатор.');
  }
  return { ...createPlayer(input.nickname, input.anonymous), score: input.score, health: input.health, id: input.id };
}

