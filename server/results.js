import { createPlayer } from '../src/player.js';
import { RULES } from '../rules.js';

export function validateResult(input) {
  if (!input || typeof input !== 'object' || typeof input.anonymous !== 'boolean') throw new Error('Некорректный результат.');
  if (!Number.isInteger(input.score) || input.score < 0 || input.score > RULES.rounds * RULES.maxPoints ||
      !Number.isInteger(input.health) || input.health < 0 || input.health > RULES.maxHealth ||
      input.health % RULES.penalty !== 0) throw new Error('Некорректные очки или здоровье.');
  if (!input.anonymous && typeof input.nickname !== 'string') throw new Error('Некорректный ник.');
  if (typeof input.id !== 'string' || !/^[0-9a-f]{32}$/.test(input.id)) throw new Error('Некорректный идентификатор.');
  return { ...createPlayer(input.nickname, input.anonymous), score: input.score, health: input.health, id: input.id };
}

