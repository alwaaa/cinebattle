import { inventoryEntries } from './inventory.js';
import { itemCharges } from './items.js';
import { getItemTheme } from './item-appearance.js';

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
function label(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

const illustratedItems = new Set([
  'golden_ticket', 'vip_ticket', 'popcorn', 'directors_cut', 'second_take', 'devils_deal', 'race_against_time', 'low_budget',
  'oscar', 'perfect_take',
]);

export function itemIcon(item) {
  const composite = Array.isArray(item.icon);
  const node = label('span', composite ? '' : item.icon, 'item-icon');
  if (illustratedItems.has(item.id)) {
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.onerror = () => { node.textContent = item.icon; };
    image.src = new URL(`../images/items/${item.id}.png`, import.meta.url).href;
    node.replaceChildren(image);
  } else if (composite) {
    const parts = label('span', '', 'item-icon-parts');
    parts.append(...item.icon.map(emoji => label('span', emoji)));
    node.append(parts);
  }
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
  stunt_double: ['Остаётся 1 HP при смертельном уроне'],
  post_credits: ['+150% очков за верный ответ', 'В каждом 5-м раунде'],
  energy_drink: ['+4 HP', 'За верный ответ быстрее 3 секунд'],
  sequel: ['+0,75 к множителю очков', 'Если прошлый фильм угадан быстрее 3 секунд'],
  low_budget: ['−25% урона за ошибки, −15% к получаемым очкам'],
  hero_return: ['+100% очков', 'После неудачного раунда'],
  blood_contract: ['+100% очков', '−7 HP за каждый верный ответ'],
  big_popcorn: ['+50 HP', '−0,25 к базовому множителю до конца забега, минимум ×0,5'],
  combo_pack: ['+5 HP за каждый вид предмета в инвентаре', 'Максимум 40 HP'],
  rewind: ['+10 HP за следующий верный ответ', 'После ошибки, пропуска или тайм-аута'],
  stunt_medkit: ['Восстанавливает 25% недостающего здоровья'],
};

function itemStatuses({ effects }) {
  const charges = itemCharges(effects);
  const statuses = effects.instant
    ? [['Сразу', 'Применяется при получении.', 'bolt']]
    : charges > 1
      ? [[`${charges} заряда`, 'Заряды расходуются по одному при срабатывании эффекта. После последнего заряда копия исчезает.', 'shield']]
    : charges
      ? [['1 заряд', 'Один экземпляр даёт один заряд. Заряд расходуется при срабатывании эффекта.', 'shield']]
      : [['На весь забег', 'Действует до конца забега.', 'infinity']];
  if (effects.unique) statuses.push(['Уникальный', 'Можно взять только один раз за забег. После получения больше не появляется при выборе предметов.', 'star']);
  if (effects.runLimit) statuses.push([`Лимит: ${effects.runLimit}`, `Можно взять не более ${effects.runLimit} раз за забег. После достижения лимита больше не появляется при выборе предметов.`, 'layers']);
  return statuses;
}

let disposeReward = () => {};

export function createItemTooltip(id, panel) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const tooltip = label('div', '', 'item-status-tooltip');
  tooltip.id = id;
  tooltip.setAttribute('role', 'tooltip');
  tooltip.hidden = true;
  document.body.append(tooltip);
  let active;
  let closeTimer;
  const observer = panel && new ResizeObserver(position);
  function hide() {
    clearTimeout(closeTimer);
    observer?.disconnect();
    active?.removeAttribute('aria-describedby');
    active = null;
    tooltip.hidden = true;
  }
  function position() {
    if (!active) return;
    const rect = active.getBoundingClientRect();
    if (!rect.width) return hide();
    const viewport = panel && window.visualViewport;
    const width = viewport?.width ?? document.documentElement.clientWidth;
    const height = viewport?.height ?? document.documentElement.clientHeight;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    if (panel) {
      tooltip.style.maxWidth = `${width - 16}px`;
      tooltip.style.maxHeight = `${height - 16}px`;
    }
    const box = tooltip.getBoundingClientRect();
    const right = left + width - box.width - 8;
    const bottom = top + height - box.height - 8;
    let x = rect.left + (rect.width - box.width) / 2;
    let y = rect.bottom + 8 <= bottom ? rect.bottom + 8 : rect.top - box.height - 8;
    // Keep adjacent slots reachable. On narrow screens use the space above/below the row.
    const rail = panel?.getBoundingClientRect();
    if (rail && (rect.right <= rail.left || rect.left >= rail.right ||
        rect.bottom <= rail.top || rect.top >= rail.bottom)) return hide();
    if (rail && (rail.right + 8 <= right || rail.left - box.width >= left + 16)) {
      x = rail.right + 8 <= right ? rail.right + 8 : rail.left - box.width - 8;
      y = rect.top + (rect.height - box.height) / 2;
    }
    tooltip.style.left = `${Math.max(left + 8, Math.min(x, right))}px`;
    tooltip.style.top = `${Math.max(top + 8, Math.min(y, bottom))}px`;
  }
  function show(badge, content) {
    if (panel && badge === active) {
      clearTimeout(closeTimer);
      return;
    }
    hide();
    active = badge;
    tooltip.replaceChildren(content);
    tooltip.hidden = false;
    badge.setAttribute('aria-describedby', tooltip.id);
    observer?.observe(badge);
    position();
  }
  const scheduleHide = () => {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(hide, 80);
  };
  tooltip.addEventListener('pointerenter', () => clearTimeout(closeTimer), options);
  tooltip.addEventListener('pointerleave', scheduleHide, options);
  document.addEventListener('pointerdown', event => {
    if (!active?.contains(event.target) && !tooltip.contains(event.target)) hide();
  }, options);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); }, options);
  window.addEventListener('resize', panel ? position : hide, options);
  if (panel) window.visualViewport?.addEventListener('resize', position, options);
  window.addEventListener('scroll', event => {
    if (event.target === tooltip) return;
    // The browser may finish scrolling a newly focused or hovered slot into view.
    if (panel && active?.matches(':focus-visible, :hover')) position();
    else hide();
  }, { ...options, capture: true });
  function dispose() {
    hide();
    controller.abort();
    tooltip.remove();
  }
  return { show, hide, scheduleHide, dispose };
}

// A sign alone doesn't tell us whether a change in damage helps the player.
function effectTone(id, value, followingText, before) {
  if (followingText.startsWith(' урона')) return value.startsWith('−') ? 'benefit' : 'penalty';
  if (value.startsWith('×')) return Number(value.slice(1).replace(',', '.')) < 1 ? 'penalty' : 'benefit';
  if (/^[−-]/.test(value)) return 'penalty';
  if (value.startsWith('+')) return 'benefit';
  if (/(теряешь|на|стоит|теряет) $/.test(before) &&
      ['devils_deal', 'burning_ticket', 'race_against_time', 'blood_contract', 'big_popcorn'].includes(id)) return 'penalty';
  if (id === 'low_budget') return before.endsWith('очки на ') ? 'penalty' : 'benefit';
  if (/восстанавливает $/i.test(before) || id === 'perfect_take' || id === 'large_cola') return 'benefit';
  if (['season_pass', 'stunt_double', 'stunt_medkit', 'combo_pack'].includes(id)) return 'benefit';
}

function effectLine(text, className, ticketId) {
  const line = label('span', '', className);
  const pattern = ticketId ? /([+−×-]?\d+(?:[,.]\d+)?%?)/ : /([+−-]?\d+(?:[,.]\d+)?%?)/;
  const parts = text.split(pattern);
  parts.forEach((part, index) => {
    if (index % 2) {
      const tone = ticketId && effectTone(ticketId, part, parts[index + 1], parts[index - 1]);
      line.append(label('b', part, tone));
    } else {
      line.append(part);
    }
  });
  return line;
}

export function renderReward(container, choices, onChoose) {
  disposeReward();
  const tooltip = createItemTooltip('item-status-tooltip');
  disposeReward = tooltip.dispose;
  const tickets = container.id === 'reward-choices';
  container.replaceChildren(...choices.map((item, index) => {
    const card = document.createElement('div');
    card.className = tickets ? 'item-ticket' : 'item-card';
    if (tickets) card.dataset.theme = getItemTheme(item);
    const title = label('strong', item.name);
    title.id = `reward-title-${item.id}`;
    const choose = label('button', '', 'item-choice');
    choose.type = 'button';
    choose.setAttribute('aria-labelledby', title.id);
    choose.setAttribute('aria-describedby', `reward-effect-${item.id}`);
    const statuses = label('span', '', 'item-statuses');
    for (const [text, explanation] of itemStatuses(item)) {
      const badge = label('button', text, 'item-status');
      badge.type = 'button';
      badge.setAttribute('aria-label', `${text}. ${explanation}`);
      badge.addEventListener('pointerenter', () => tooltip.show(badge, explanation));
      badge.addEventListener('pointerleave', tooltip.scheduleHide);
      badge.addEventListener('focus', () => tooltip.show(badge, explanation));
      badge.addEventListener('blur', tooltip.hide);
      badge.addEventListener('click', () => tooltip.show(badge, explanation));
      statuses.append(badge);
    }
    const description = label('span', '', 'item-description');
    description.id = `reward-effect-${item.id}`;
    const cleanDescription = item.description.replace(/\s*Уникальн(?:ый|ая|ое)\./g, '').replace(/\s*Расходует один заряд\./g, '');
    const [effect, detail] = rewardEffects[item.id] ?? [cleanDescription];
    const ticketId = tickets ? item.id : undefined;
    description.append(effectLine(effect, '', ticketId));
    if (detail) {
      const { healthFactor, correctDamage, baseScorePenaltyHundredths } = item.effects;
      const tone = healthFactor || correctDamage || baseScorePenaltyHundredths ? 'item-cost' : 'item-condition';
      description.append(effectLine(detail, tone, ticketId));
    }
    card.append(choose);
    const face = tickets ? label('div', '', 'ticket-face') : card;
    face.append(itemIcon(item), title, statuses, description);
    if (tickets) {
      face.prepend(label('span', '', 'ticket-surface'));
      const stub = label('span', '№ ' + String(index + 1).padStart(4, '0'), 'ticket-stub');
      stub.setAttribute('aria-hidden', 'true');
      face.append(stub);
      card.append(face);
    }
    choose.addEventListener('click', () => {
      disposeReward();
      onChoose(item);
    });
    return card;
  }));
  return tooltip.dispose;
}

function catalogStatus(text, explanation, icon) {
  const badge = label('button', '', 'catalog-status');
  badge.type = 'button';
  badge.dataset.icon = icon;
  badge.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-${icon}"/></svg>`;
  badge.append(text);

  const tip = label('span', explanation, 'catalog-tip');
  tip.popover = 'auto';
  tip.tabIndex = -1;
  tip.setAttribute('role', 'tooltip');
  badge.popoverTargetElement = tip;
  badge.setAttribute('aria-label', `${text}. ${explanation}`);

  function position() {
    if (!tip.matches(':popover-open')) return;
    const rect = badge.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = viewport.offsetLeft + 8;
    const top = viewport.offsetTop + 12;
    const right = left + viewport.width - 16;
    const bottom = top + viewport.height - 24;
    if (!rect.width || rect.top >= bottom || rect.bottom <= top) return tip.hidePopover();
    tip.style.maxWidth = `min(22em, ${right - left}px)`;
    tip.style.maxHeight = `${bottom - top}px`;
    const box = tip.getBoundingClientRect();
    tip.style.overflow = box.height >= bottom - top ? 'auto' : 'visible';
    const center = rect.left + rect.width / 2;
    const x = Math.max(left, Math.min(center - box.width / 2, right - box.width));
    const above = rect.top - top >= box.height + 10 || rect.top - top > bottom - rect.bottom;
    const y = above ? rect.top - box.height - 10 : rect.bottom + 10;
    tip.style.left = `${x}px`;
    tip.style.top = `${Math.max(top, Math.min(y, bottom - box.height))}px`;
    tip.style.setProperty('--pointer', `${center - x}px`);
    tip.classList.toggle('below', !above);
  }

  // The native popover handles keyboard activation, light dismissal and Escape.
  tip.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    requestAnimationFrame(position);
    const controller = new AbortController();
    const options = { signal: controller.signal };
    window.visualViewport.addEventListener('resize', position, options);
    window.visualViewport.addEventListener('scroll', position, options);
    document.addEventListener('scroll', event => {
      if (event.target !== tip) tip.hidePopover();
    }, { capture: true, ...options });
    document.addEventListener('focusin', event => {
      if (event.target !== badge && event.target !== tip) tip.hidePopover();
    }, options);
    tip.addEventListener('beforetoggle', () => controller.abort(), { once: true });
  });
  return [badge, tip];
}

export function createItemCatalogPage(items) {
  const list = label('ul', '', 'item-catalog-list');
  list.setAttribute('role', 'list');
  list.append(...items.map(item => {
    const card = label('li', '', 'item-catalog-card');
    card.dataset.theme = getItemTheme(item);
    const heading = label('div', '', 'item-catalog-heading');
    heading.append(itemIcon(item), label('h2', item.name));
    const details = label('div', '', 'item-catalog-details');
    for (const status of itemStatuses(item)) details.append(...catalogStatus(...status));
    const effect = label('p', '', 'item-catalog-effect');
    effect.append(effectLine(item.description));
    card.append(label('span', '', 'ticket-surface'), heading, effect, details);
    return card;
  }));
  return list;
}

function inventoryProgress({ id, effects }, inventory) {
  const progress = inventory.progress?.[id];
  const answers = progress?.answers ?? 0;
  if (effects.correctInterval) {
    const nextEarnsBonus = answers + 1 === effects.correctInterval;
    return `Верных ответов: ${answers}/${effects.correctInterval}` +
      (nextEarnsBonus ? ' · следующий верный ответ принесёт тройные очки' : '');
  }
  if (effects.streakInterval) {
    const bonusHundredths = progress?.bonusHundredths ?? 0;
    const bonus = '+' + number.format(bonusHundredths / 100);
    if (bonusHundredths >= effects.streakLimitHundredths) return `К множителю: ${bonus} (макс.)`;
    return `К множителю: ${bonus} · верных подряд: ${answers}/${effects.streakInterval}`;
  }
  if (effects.streakScoreHundredths) {
    return 'Бонус серии: +' + number.format(inventory.streakBonusHundredths / 100);
  }
  if (effects.streakHeal) return `Верных подряд: ${inventory.healingStreak}/3`;
  if (progress?.pendingHeal) return 'Лечение готово к следующему верному ответу';
  return '';
}

let inventoryTooltip;
let currentInventory;

export function renderInventory(section, inventory) {
  inventoryTooltip ??= createItemTooltip('inventory-tooltip', section);
  inventoryTooltip.hide();
  currentInventory = inventory;
  const entries = inventoryEntries(inventory);
  section.hidden = entries.length === 0;
  const items = section.querySelector('.inventory-items');
  const contents = entries.map(({ item, count }) => `${item.id}:${count}`).join(',');
  if (items.dataset.contents !== contents) {
    items.dataset.contents = contents;
    items.replaceChildren(...entries.map(({ item, count }) => {
      const button = label('button', '', 'inventory-button');
      button.dataset.theme = getItemTheme(item);
      const hasCharges = itemCharges(item.effects);
      const countLabel = hasCharges ? `Осталось зарядов — ${count}` : `Экземпляров — ${count}`;
      button.type = 'button';
      button.setAttribute('aria-label', `${item.name}. ${countLabel}`);
      const badge = label('span', '×' + count, 'inventory-count');
      badge.setAttribute('aria-hidden', 'true');
      button.append(itemIcon(item), badge);

      const description = label('div', '', 'inventory-description');
      description.dataset.theme = button.dataset.theme;
      const progress = label('small', '');
      description.append(label('strong', item.name), effectLine(item.description, '', item.id), progress);
      const show = () => {
        const text = inventoryProgress(item, currentInventory);
        progress.textContent = text;
        progress.hidden = !text;
        inventoryTooltip.show(button, description);
      };
      // Replacing or scrolling the grid can fire pointerenter under a stationary cursor.
      let hovered = false;
      button.addEventListener('pointermove', event => {
        if (event.pointerType === 'touch' || hovered) return;
        hovered = true;
        show();
      });
      button.addEventListener('pointerleave', event => {
        hovered = false;
        if (event.pointerType !== 'touch') inventoryTooltip.scheduleHide();
      });
      button.addEventListener('focus', show);
      button.addEventListener('blur', inventoryTooltip.hide);
      button.addEventListener('click', show);
      return button;
    }));
  }

}
