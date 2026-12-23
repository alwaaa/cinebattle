import { inventoryEntries, itemModifiers } from './inventory.js';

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

export function renderReward(container, choices, onChoose) {
  container.replaceChildren(...choices.map(item => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'item-card';
    card.append(icon(item), label('strong', item.name), label('span', item.description, 'item-description'));
    card.addEventListener('click', () => onChoose(item));
    return card;
  }));
}

export function renderInventory(section, inventory, health) {
  const entries = inventoryEntries(inventory);
  section.hidden = entries.length === 0;
  section.querySelector('.inventory-items').replaceChildren(...entries.map(({ item, count }) => {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const countLabel = item.effects.shield ? `Осталось зарядов — ${count}` : `Экземпляров — ${count}`;
    summary.setAttribute('aria-label', `${item.name}. ${countLabel}`);
    summary.title = item.name;
    summary.append(icon(item));
    if (count > 1 || item.effects.shield) summary.append(label('span', '×' + count));
    const description = label('div', item.description, 'inventory-description');
    description.prepend(label('strong', item.name));
    details.append(summary, description);
    return details;
  }));

  const mods = itemModifiers(inventory, health);
  const bonuses = ['Множитель очков ×' + number.format(mods.permanentScore)];
  if (mods.streakScore > 0) bonuses.push('Серия +' + number.format(mods.streakScore));
  if (mods.lowHealthScore > 1) bonuses.push('Адреналин ×' + number.format(mods.lowHealthScore));
  if (mods.otherScore > 1) bonuses.push('Гонка со временем ×' + number.format(mods.otherScore));
  section.querySelector('.inventory-bonuses').textContent = bonuses.join(' · ');
}
