import { ITEM_EVENTS, processItemEvent } from './item-effects.js';

function item(id, icon, name, description, effects) {
  return Object.freeze({ id, icon, name, description, effects: Object.freeze(effects) });
}

export const ITEMS = Object.freeze([
  item('golden_ticket', '🎟️', 'Золотой билет', '+0,5 к множителю очков',
    { scoreAdd: 0.5 }),
  item('popcorn', '🍿', 'Попкорн', 'Восстанавливает 20 HP',
    { heal: 20 }),
  item('directors_cut', '🎬', 'Режиссёрская версия', '+3 секунды к таймеру каждого раунда',
    { timeAddMs: 3000 }),
  item('vip_ticket', '🎫', 'VIP-билет', '+10 к максимальному и текущему здоровью',
    { maxHealthAdd: 10 }),
  item('second_take', '🛡️', 'Второй дубль', 'Защищает от следующего неправильного ответа',
    { shield: 1 }),
  item('premiere', '🌟', 'Премьера', '+50% очков за ответы быстрее 3 секунд',
    { fastScore: 0.5, thresholdMs: 3000 }),
  item('perfect_take', '🎯', 'Безупречный дубль',
    'Каждый правильный ответ увеличивает множитель на 0,15. Ошибка сбрасывает накопленный бонус',
    { streakScoreHundredths: 15 }),
  item('devils_deal', '😈', 'Сделка с дьяволом', '+1,5 к множителю очков, но теряешь 50% текущего здоровья',
    { scoreAdd: 1.5, healthFactor: 0.5 }),
  item('adrenaline', '⚡', 'Адреналин', 'Двойные очки при 10 HP или меньше',
    { lowHealthScore: 1, thresholdHealth: 10 }),
  item('race_against_time', '⏱️', 'Гонка со временем', '+50% очков, но на 30% меньше времени на ответ',
    { scorePercent: 0.5, timeFactor: 0.7 }),
  item('directors_clapper', '🎬', 'Режиссёрская хлопушка', 'Каждый третий правильный ответ подряд восстанавливает 15 HP.',
    { streakHeal: 15 }),
  item('large_cola', '🥤', 'Большая кола', 'После неправильного ответа следующий раунд длится на 1 секунду дольше.',
    { mistakeTimeAddMs: 1000 }),
  item('burning_ticket', '🔥', 'Горящий билет', '+1 к множителю очков, но получаемый за ошибки урон увеличивается на 50%.',
    { scoreAdd: 1, mistakeDamageAdd: 0.5 })
]);

export function eligibleItems(health, maxHealth, context = {}) {
  return ITEMS.filter(item => processItemEvent(ITEM_EVENTS.REWARD, {
    ...context, health, maxHealth, entries: [{ item, count: 1 }]
  }));
}
