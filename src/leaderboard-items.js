import { ITEMS } from './items.js';
import { createItemTooltip, itemIcon } from './item-ui.js';

const catalog = new Map(ITEMS.map(item => [item.id, item]));
const visibleLimit = 6;
const format = new Intl.NumberFormat('ru-RU');

function itemDetails(item, count, showCount = count > 1) {
  const details = document.createElement('div');
  details.className = 'leaderboard-item-details';
  const title = document.createElement('strong');
  title.textContent = item.name;
  const effect = document.createElement('span');
  effect.textContent = item.description;
  details.append(title, effect);
  if (showCount) {
    const total = document.createElement('small');
    total.textContent = `Получено ×${format.format(count)}`;
    details.append(total);
  }
  return details;
}

export function createLeaderboardItems(dialog) {
  const tooltip = createItemTooltip('leaderboard-item-tooltip');
  const list = dialog.querySelector('ul');

  function render(items, tag = 'td') {
    const cell = document.createElement(tag);
    cell.className = 'leaderboard-items-cell';
    if (!Array.isArray(items) || items.length === 0) {
      cell.textContent = Array.isArray(items) ? 'Нет предметов' : '—';
      cell.classList.add('muted');
      return cell;
    }

    const counts = new Map();
    for (const id of items) counts.set(id, (counts.get(id) ?? 0) + 1);
    const entries = Array.from(counts, ([id, count]) => ({
      count,
      item: catalog.get(id) ?? {
        icon: '❔', name: 'Неизвестный предмет', description: `Эффект недоступен. Код предмета — ${id}.`
      }
    }));
    const preview = document.createElement('div');
    preview.className = 'leaderboard-items';
    for (const { item, count } of entries.slice(0, visibleLimit)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'leaderboard-item';
      button.setAttribute('aria-label', count > 1 ? `${item.name}, получено ×${count}` : item.name);
      button.append(itemIcon(item));
      if (count > 1) {
        const badge = document.createElement('span');
        badge.className = 'leaderboard-item-count';
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = `×${count}`;
        button.append(badge);
      }
      const details = itemDetails(item, count);
      const show = () => tooltip.show(button, details);
      button.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') show(); });
      button.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') tooltip.scheduleHide(); });
      button.addEventListener('focus', show);
      button.addEventListener('blur', tooltip.hide);
      button.addEventListener('click', show);
      preview.append(button);
    }

    if (entries.length > visibleLimit) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'leaderboard-item leaderboard-items-more';
      more.textContent = `+${entries.length - visibleLimit}`;
      more.setAttribute('aria-label', `Все предметы забега (${entries.length})`);
      more.setAttribute('aria-haspopup', 'dialog');
      more.addEventListener('click', () => {
        tooltip.hide();
        list.replaceChildren(...entries.map(({ item, count }) => {
          const entry = document.createElement('li');
          entry.append(itemIcon(item), itemDetails(item, count, true));
          return entry;
        }));
        dialog.showModal();
        list.scrollTop = 0;
      });
      preview.append(more);
    }

    cell.append(preview);
    return cell;
  }

  return { render, hideTooltip: tooltip.hide };
}
