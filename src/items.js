import { ITEM_EVENTS, processItemEvent } from './item-effects.js';

function item(id, icon, name, description, effects, { scope = 'normal', bossEffects } = {}) {
  return Object.freeze({ id, icon, name, description, effects: Object.freeze(effects), scope, bossEffects });
}

export const ITEMS = Object.freeze([
  item('golden_ticket', '🎫', 'Золотой билет', '+0,5 к множителю очков',
    { scoreAdd: 0.5 }),
  item('popcorn', '🍿', 'Попкорн', 'Восстанавливает 20 HP',
    { heal: 20, instant: true }),
  item('directors_cut', '📀', 'Режиссёрская версия', '+2 секунды к таймеру каждого раунда',
    { timeAddMs: 2000 }),
  item('vip_ticket', '💎', 'VIP-билет', '+10 к максимальному и текущему здоровью',
    { maxHealthAdd: 10 }),
  item('second_take', '🛡️', 'Второй дубль', 'Защищает от следующего неправильного ответа',
    { shield: 1 }),
  item('premiere', '🌟', 'Премьера', '+50% очков за ответы быстрее 3 секунд',
    { fastScore: 0.5, thresholdMs: 3000 }),
  item('perfect_take', '🎯', 'Безупречный дубль',
    'Каждый правильный ответ увеличивает множитель на 0,15. Ошибка сбрасывает накопленный бонус',
    { streakScoreHundredths: 15 }),
  item('devils_deal', '😈', 'Сделка с дьяволом', '+1,25 к множителю очков, но теряешь 50% текущего здоровья',
    { scoreAdd: 1.25, healthFactor: 0.5 }),
  item('adrenaline', '⚡', 'Адреналин', 'Двойные очки при 10 HP или меньше',
    { lowHealthScore: 1, thresholdHealth: 10 }),
  item('race_against_time', '⏱️', 'Гонка со временем', '+35% очков, но на 30% меньше времени на ответ',
    { scorePercent: 0.35, timeFactor: 0.7 }),
  item('directors_clapper', '🎬', 'Режиссёрская хлопушка', 'Каждый третий правильный ответ подряд восстанавливает 15 HP.',
    { streakHeal: 15 }),
  item('large_cola', '🥤', 'Большая кола', 'После неправильного ответа следующий раунд длится на 3 секунды дольше.',
    { mistakeTimeAddMs: 3000 }),
  item('burning_ticket', '🔥', 'Горящий билет', '+1 к множителю очков, но получаемый за ошибки урон увеличивается на 50%.',
    { scoreAdd: 1, mistakeDamageAdd: 0.5 }),
  item('full_house', '🏟️', 'Аншлаг', '+0,75 к множителю очков при полном здоровье.',
    { fullHealthScoreAdd: 0.75 }),
  item('stunt_double', '🤸', 'Каскадёр', 'При смертельном уроне оставляет 1 HP и расходует один заряд.',
    { lethalGuard: 1 }),
  item('post_credits', '📺', 'Сцена после титров', '+150% очков за правильный ответ в каждом пятом раунде.',
    { periodicScore: 1.5, roundInterval: 5 }),
  item('energy_drink', '🔋', 'Энергетик', 'Правильный ответ быстрее 3 секунд восстанавливает 4 HP.',
    { fastHeal: 4, thresholdMs: 3000 }),
  item('sequel', '🔁', 'Сиквел', '+0,75 к множителю очков, если предыдущий фильм угадан быстрее 3 секунд.',
    { previousFastScoreAdd: 0.75, thresholdMs: 3000 }),
  item('low_budget', '💸', 'Низкобюджетное кино', 'Снижает урон за ошибки на 25% и уменьшает получаемые очки на 15%. Можно взять один раз.',
    { mistakeDamageFactor: 0.75, scoreFactor: 0.85, unique: true }),
  item('hero_return', '🦸', 'Возвращение героя', '+100% очков после неудачного раунда',
    { previousFailureScore: 1 }),
  item('editing_scissors', '🎬', 'Монтажные ножницы', 'Ручной пропуск сохраняет HP и серии. Расходует один заряд.',
    { skipGuard: 1 }),
  item('blood_contract', '🩸', 'Кровавый контракт', '+100% очков. Верный ответ стоит 7 HP и может стать смертельным. Уникальный.',
    { scorePercent: 1, correctDamage: 7, unique: true }),
  item('film_camera', '🎞️', 'Плёночная камера', 'Каждый 4-й верный ответ после получения приносит тройные очки. Ошибки не сбрасывают счётчик. Уникальная.',
    { correctCycleFactor: 3, correctInterval: 4, unique: true }),
  item('oscar', '🏆', 'Оскар', 'За каждые 4 верных ответа подряд даёт +0,5 к множителю до конца забега, максимум +2. Уникальный.',
    { streakAwardHundredths: 50, streakInterval: 4, streakLimitHundredths: 200, unique: true }),
  item('last_screening', '💔', 'Последний сеанс', '+5 секунд, если в начале раунда от 1 до 30 HP. Уникальный.',
    { lowHealthTimeAddMs: 5000, thresholdHealth: 30, unique: true }),
  item('big_popcorn', '🍿', 'Большой попкорн', 'Восстанавливает 50 HP. Базовый множитель теряет 0,25 до конца забега, минимум ×0,5. Можно взять не более двух раз за забег.',
    { heal: 50, baseScorePenaltyHundredths: 25, instant: true, allowAtFullHealth: true, runLimit: 2 }),
  item('stand_in', '🎭', 'Дублёр', 'Сохраняет серии при следующей ошибке, включая тайм-аут и пропуск. Расходует один заряд.',
    { streakGuard: 1 }),
  item('season_pass', '🎟️', 'Абонемент', 'Восстанавливает 5 HP при каждом следующем выборе предмета. Уникальный.',
    { rewardHeal: 5, unique: true }),
  item('word_of_mouth', '📢', 'Сарафанное радио', '+0,15 к множителю за каждый вид предмета в инвентаре, включая само радио, максимум +1,5. Уникальное.',
    { distinctItemScoreHundredths: 15, distinctItemScoreLimitHundredths: 150, unique: true }),
  item('perfect_script', '📜', 'Идеальный сценарий', '+4 секунды за каждый экземпляр, если в начале раунда здоровье полное.',
    { fullHealthTimeAddMs: 4000 }),
  item('combo_pack', Object.freeze(['🍿', '🥤']), 'Комбо-набор',
    'Восстанавливает 5 HP за каждый вид предмета в инвентаре. Максимум 40 HP.',
    { healPerItemType: 5, healLimit: 40, instant: true }),
  item('rewind', Object.freeze(['🎞️', '⏪']), 'Перемотка',
    'После ошибки, пропуска или тайм-аута следующий правильный ответ восстанавливает 10 HP и тратит один заряд. У каждой копии 3 заряда.',
    { mistakeRecoveryHeal: 10, chargesPerPickup: 3 }),
  item('stunt_medkit', Object.freeze(['🧰', '🎬', '✚']), 'Аптечка каскадёра',
    'Мгновенно восстанавливает 25% недостающего здоровья.',
    { missingHealthHealFraction: 0.25, instant: true })
]);

export function itemCharges(effects) {
  return effects.chargesPerPickup || effects.shield || effects.lethalGuard || effects.skipGuard || effects.streakGuard;
}

export function eligibleItems(health, maxHealth, context = {}) {
  return ITEMS.filter(item => item.scope !== 'boss' && processItemEvent(ITEM_EVENTS.REWARD, {
    ...context, health, maxHealth, entries: [{ item, count: 1 }]
  }));
}
