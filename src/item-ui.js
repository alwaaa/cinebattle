import { inventoryEntries } from './inventory.js';

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
function label(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function icon(item) {
  const node = label('span', item.icon, 'item-icon');
  node.setAttribute('aria-hidden', 'true');
  return node;
}

const rewardEffects = {
  popcorn: ['+20 HP'],
  directors_cut: ['+2 секунды к таймеру', 'В каждом раунде'],
  second_take: ['Защита от ошибки', 'На один неправильный ответ'],
  premiere: ['+50% очков', 'За ответы быстрее 3 секунд'],
  perfect_take: ['+0,15 к множителю за верный ответ', 'Ошибка сбрасывает бонус'],
  devils_deal: ['+1,25 к множителю очков', '−50% текущего здоровья'],
  adrenaline: ['×2 к очкам', 'При 10 HP или меньше'],
  race_against_time: ['+35% очков', '−30% времени на ответ'],
  directors_clapper: ['+15 HP', 'За каждый 3-й верный ответ подряд'],
  large_cola: ['+3 секунды в следующем раунде', 'После ошибки'],
  burning_ticket: ['+1 к множителю очков', '+50% урона за ошибки'],
  full_house: ['+0,75 к множителю очков', 'При полном здоровье'],
  stunt_double: ['Остаётся 1 HP при смертельном уроне', 'Расходует 1 заряд'],
  post_credits: ['+150% очков за верный ответ', 'В каждом 5-м раунде'],
  energy_drink: ['+4 HP', 'За верный ответ быстрее 3 секунд'],
  sequel: ['+0,75 к множителю очков', 'Если прошлый фильм угадан быстрее 3 секунд'],
  low_budget: ['−25% урона за ошибки, −15% к получаемым очкам', 'Можно взять один раз'],
  hero_return: ['+100% очков', 'После неудачного раунда'],
  blood_contract: ['+100% очков', '−7 HP за каждый верный ответ. Уникальный'],
  big_popcorn: ['+50 HP', '−0,25 к базовому множителю до конца забега, минимум ×0,5. Можно взять не более 2 раз'],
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
