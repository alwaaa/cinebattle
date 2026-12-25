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

export function renderReward(container, choices, onChoose) {
  container.replaceChildren(...choices.map(item => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'item-card';
    const description = label('span', '', 'item-description');
    description.append(
      label('span', 'Эффект', 'item-effect-label'),
      label('span', item.description, 'item-effect-text'),
    );
    card.append(icon(item), label('strong', item.name), description);
    card.addEventListener('click', () => onChoose(item));
    return card;
  }));
}

export function renderInventory(section, inventory, mods) {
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

  const bonuses = [];
  if (mods.streakScore > 0) bonuses.push('Серия +' + number.format(mods.streakScore));
  if (mods.lowHealthScore > 1) bonuses.push('Адреналин ×' + number.format(mods.lowHealthScore));
  if (mods.otherScore > 1) bonuses.push('Гонка со временем ×' + number.format(mods.otherScore));
  section.querySelector('.inventory-bonuses').textContent = bonuses.join(' · ');
}
