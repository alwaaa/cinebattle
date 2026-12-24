import { createPlayer } from '../src/player.js';
import { maxRunHealth, maxRunScore } from '../rules.js';

const maxStoredScore = Math.min(maxRunScore(), 2 ** 31 - 1);
const maxStoredHealth = maxRunHealth();

export function validateResult(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      typeof input.anonymous !== 'boolean') throw new Error('Некорректный результат.');
  if (!Number.isSafeInteger(input.score) || input.score < 0 || input.score > maxStoredScore ||
      !Number.isSafeInteger(input.health) || input.health < 0 || input.health > maxStoredHealth) {
    throw new Error('Некорректные очки или здоровье.');
  }
  if ((!input.anonymous || input.nickname !== undefined) &&
      (typeof input.nickname !== 'string' || !input.nickname.isWellFormed())) throw new Error('Некорректный ник.');
  if (typeof input.id !== 'string' || input.id.length !== 32 || /[^0-9a-f]/.test(input.id)) {
    throw new Error('Некорректный идентификатор.');
  }
  return { ...createPlayer(input.nickname, input.anonymous), score: input.score, health: input.health, id: input.id };
}

