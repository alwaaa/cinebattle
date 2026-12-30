import { ENDLESS_MODE } from './endless-mode.js';
import { isRewardRound } from '../rules.js';

export const DAVEL = Object.freeze({
  id: 'davel',
  name: 'Давел Перевянко',
  bossMaxHp: 100,
  playerStartHp: 100,
  playerMaxHp: 100,
  damageToBoss: 20,
  partialDamageMultiplier: 0.5,
  damageToPlayer: 20,
  questionMs: 10000,
  points: 50000,
  healFraction: 0.5
});

export function partialBossDamage(config) {
  return Math.round(config.damageToBoss * config.partialDamageMultiplier);
}

// First matching rule wins. Put specific rounds before recurring encounters.
export const BOSS_SCHEDULE = {
  enabled: true,
  rules: [{ boss: DAVEL, every: 20 }]
};

export function planRound(state, mode, roundNumber, schedule = BOSS_SCHEDULE) {
  const completed = roundNumber - 1;
  const endless = mode.id === ENDLESS_MODE.id;
  const boss = endless && schedule.enabled && roundNumber > (state.lastBossRound ?? 0)
    ? schedule.rules.find(({ every, rounds, when }) =>
      (rounds?.includes(roundNumber) || (every > 0 && roundNumber % every === 0)) &&
      (!when || when({ state, mode, roundNumber })))?.boss
    : undefined;
  // Ordinary drops follow completed rounds. A boss replaces that round's drop.
  const reward = !boss && state.lastBossRound !== completed &&
    isRewardRound(completed, mode.rounds, mode.rewardEvery);
  return { boss, reward };
}
