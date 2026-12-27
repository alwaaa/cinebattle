import { inventoryEntries } from './inventory.js';

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const svgNamespace = 'http://www.w3.org/2000/svg';
const itemPaths = new Map([
  ['golden_ticket', 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4V7Zm5 3v4m4-2h5'],
  ['popcorn', 'M5 10 7 22h10l2-12H5Zm4 3 1 6m5-6-1 6M6 10a2.5 2.5 0 0 1 2-4 3 3 0 0 1 5-2 2.5 2.5 0 0 1 4 2q4 0 2 4'],
  ['directors_cut', 'M3 10h18v10H3V10Zm0 0L2 6l17-4 1 4L3 10Zm3-5 3 3m4-5 3 3m-6 5 5 3-5 3v-6Z'],
  ['vip_ticket', 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4V7Zm9 2v6m-3-3h6'],
  ['second_take', 'M12 2c2 2 5 3 8 4v5c0 5-3 8-8 11-5-3-8-6-8-11V6c3-1 6-2 8-4Zm-4 10 3 3 5-6'],
  ['premiere', 'm12 2 2.8 6.2 6.7.7-5 4.5 1.4 6.6-5.9-3.4L6.1 20l1.4-6.6-5-4.5 6.7-.7L12 2Z'],
  ['perfect_take', 'M19 11a8 8 0 1 1-6-6m2 8a4 4 0 1 1-4-4m1 4 7-7m0 0V3m0 3h3'],
  ['devils_deal', 'M4 10 3 3l6 4m11 3 1-7-6 4M4 13a8 7 0 1 0 16 0 8 7 0 1 0-16 0Zm4-2 2 1m6-1-2 1m-5 4c2 2 4 2 6 0'],
  ['adrenaline', 'M13 2 4 14h7l-1 8 10-12h-7l1-8Z'],
  ['race_against_time', 'M9 2h6m-3 0v3m5 1 2-2m-7 5v4l3 2m4.5-2a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Z'],
  ['directors_clapper', 'M3 10h18v11H3V10Zm0 0L2 6l17-4 1 4L3 10Zm3-5 3 3m4-5 3 3m-4 8v4m-2-2h4'],
  ['large_cola', 'M5 8h14l-2 13H7L5 8ZM4 8h16m-9 0 2-5 4-1M6 13h12'],
  ['burning_ticket', 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4V7Zm9 8c-2 0-3-2-1-3l1-3 2 3c1 2 0 3-2 3Z'],
  ['full_house', 'M3 5h18v5H3zM4 20v-3a2 2 0 0 1 4 0v3m2 0v-3a2 2 0 0 1 4 0v3m2 0v-3a2 2 0 0 1 4 0v3M3 20h18'],
  ['stunt_double', 'M4 15v-3a8 8 0 0 1 16 0v5h-6l-3 3H7l-3-5Zm16-3h-7l-3 3h10'],
  ['post_credits', 'M4 3h16v18H4zM7 3v18m10-18v18M4 8h3m10 0h3M4 16h3m10 0h3m-10-6h4m-4 4h4'],
  ['energy_drink', 'M8 3h8l2 4v13l-2 1H8l-2-1V7l2-4ZM6 7h12M6 18h12m-5-9-3 4h4l-3 3'],
  ['sequel', 'm16 3 4 4-4 4m4-4H8a4 4 0 0 0-4 4m4 10-4-4 4-4m-4 4h12a4 4 0 0 0 4-4'],
  ['low_budget', 'M4 6h16l1 14H3L4 6Zm4 0V5a4 4 0 0 1 8 0v1m-7 7h6'],
  ['hero_return', 'M3 16c1-5 5-7 9-7V4l8 7-8 7v-5c-4 0-7 1-9 3Zm1 3h3m-1 2h3'],
]);

function label(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function icon(item) {
  const pathData = itemPaths.get(item.id);
  const node = label('span', pathData ? '' : item.icon, 'item-icon');
  node.setAttribute('aria-hidden', 'true');
  if (pathData) {
    const svg = document.createElementNS(svgNamespace, 'svg');
    const path = document.createElementNS(svgNamespace, 'path');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    path.setAttribute('d', pathData);
    svg.append(path);
    node.append(svg);
  }
  return node;
}

const rewardEffects = {
  popcorn: ['+20 HP'],
  directors_cut: ['+1 секунда к таймеру', 'В каждом раунде'],
  second_take: ['Защита от ошибки', 'На один неправильный ответ'],
  premiere: ['+50% очков', 'За ответы быстрее 3 секунд'],
  perfect_take: ['+0,15 к множителю за верный ответ', 'Ошибка сбрасывает бонус'],
  devils_deal: ['+1,5 к множителю очков', '−50% текущего здоровья'],
  adrenaline: ['×2 к очкам', 'При 10 HP или меньше'],
  race_against_time: ['+50% очков', '−30% времени на ответ'],
  directors_clapper: ['+15 HP', 'За каждый 3-й верный ответ подряд'],
  large_cola: ['+1 секунда в следующем раунде', 'После ошибки'],
  burning_ticket: ['+1 к множителю очков', '+50% урона за ошибки'],
  full_house: ['+0,75 к множителю очков', 'При полном здоровье'],
  stunt_double: ['Остаётся 1 HP при смертельном уроне', 'Расходует 1 заряд'],
  post_credits: ['+100% очков за верный ответ', 'В каждом 5-м раунде'],
  energy_drink: ['+5 HP', 'За верный ответ быстрее 3 секунд'],
  sequel: ['+0,75 к множителю очков', 'Если прошлый фильм угадан быстрее 3 секунд'],
  low_budget: ['−25% урона за ошибки, −25% к получаемым очкам', 'Можно взять один раз'],
  hero_return: ['+75% очков', 'После неудачного раунда'],
  blood_contract: ['+100% очков', '−5 HP за каждый верный ответ. Уникальный'],
  big_popcorn: ['+50 HP', '−0,25 к базовому множителю до конца забега, минимум ×0,5'],
};

function effectLine(text, className) {
  const line = label('span', '', className);
  const parts = text.split(/([+−-]?\d+(?:[,.]\d+)?%?)/);
  parts.forEach((part, index) => {
    line.append(index % 2 ? label('b', part) : part);
  });
  return line;
}

export function renderReward(container, choices, onChoose) {
  container.replaceChildren(...choices.map(item => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'item-card';
    const description = label('span', '', 'item-description');
    const [effect, detail] = rewardEffects[item.id] ?? [item.description];
    description.append(effectLine(effect));
    if (detail) {
      const { healthFactor, correctDamage, baseScorePenaltyHundredths } = item.effects;
      const tone = healthFactor || correctDamage || baseScorePenaltyHundredths ? 'item-cost' : 'item-condition';
      description.append(effectLine(detail, tone));
    }
    card.append(icon(item), label('strong', item.name), description);
    card.addEventListener('click', () => onChoose(item));
    return card;
  }));
}

export function renderInventory(section, inventory, mods) {
  const entries = inventoryEntries(inventory);
  section.hidden = entries.length === 0 && !inventory.baseScorePenaltyHundredths;
  const items = section.querySelector('.inventory-items');
  const contents = entries.map(({ item, count }) => `${item.id}:${count}`).join(',');
  if (items.dataset.contents !== contents) {
    items.dataset.contents = contents;
    items.replaceChildren(...entries.map(({ item, count }) => {
      const slot = label('div', '', 'inventory-slot');
      const button = label('button', '', 'inventory-button');
      const { shield, lethalGuard, skipGuard, streakGuard } = item.effects;
      const hasCharges = shield || lethalGuard || skipGuard || streakGuard;
      const countLabel = hasCharges ? `Осталось зарядов — ${count}` : `Экземпляров — ${count}`;
      const effect = label('span', item.description);
      effect.id = `inventory-effect-${item.id}`;
      button.type = 'button';
      button.setAttribute('aria-label', `${item.name}. ${countLabel}`);
      button.setAttribute('aria-describedby', effect.id);
      button.append(icon(item));
      if (count > 1 || hasCharges) {
        const badge = label('span', '×' + count, 'inventory-count');
        badge.setAttribute('aria-hidden', 'true');
        button.append(badge);
      }

      const description = label('div', '', 'inventory-description');
      description.append(label('strong', item.name), effect);
      slot.append(button, description);

      const showDescription = () => slot.removeAttribute('data-dismissed');
      slot.addEventListener('pointerenter', showDescription);
      button.addEventListener('focus', showDescription);
      button.addEventListener('click', () => {
        button.focus({ preventScroll: true });
        showDescription();
      });
      button.addEventListener('keydown', event => {
        if (event.key === 'Escape') slot.setAttribute('data-dismissed', '');
      });
      return slot;
    }));
  }

  const bonuses = [];
  if (mods.streakScore > 0) bonuses.push('Серия +' + number.format(mods.streakScore));
  if (mods.lowHealthScore > 1) bonuses.push('Адреналин ×' + number.format(mods.lowHealthScore));
  if (mods.otherScore > 1) bonuses.push('Бонус к очкам ×' + number.format(mods.otherScore));
  if (mods.scoreFactor < 1) bonuses.push('Штраф к очкам ×' + number.format(mods.scoreFactor));
  if (inventory.baseScorePenaltyHundredths) {
    bonuses.push('Базовый множитель ×' + number.format(1 - inventory.baseScorePenaltyHundredths / 100));
  }
  for (const { item } of entries) {
    const { answers = 0, bonusHundredths = 0 } = inventory.progress?.[item.id] ?? {};
    const { correctInterval, streakInterval, streakLimitHundredths } = item.effects;
    if (correctInterval) bonuses.push(`${item.name} ${answers}/${correctInterval}`);
    if (streakInterval) {
      const bonus = '+' + number.format(bonusHundredths / 100);
      bonuses.push(bonusHundredths >= streakLimitHundredths
        ? `${item.name} ${bonus} (макс.)`
        : `${item.name} ${bonus} · ${answers}/${streakInterval}`);
    }
  }
  section.querySelector('.inventory-bonuses').textContent = bonuses.join(' · ');
}
