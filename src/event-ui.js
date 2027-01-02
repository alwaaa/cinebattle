import { renderReward, itemIcon } from './item-ui.js';
import { inventorySize, removableItems } from './event-items.js';
import { eventIcon } from './event-icons.js';

const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format;
let disposeItems;

function node(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
}

function button(label, className, onClick) {
  const element = node('button', className, label);
  element.type = 'button';
  element.addEventListener('click', () => {
    if (element.isConnected && !element.disabled) onClick();
  });
  return element;
}

export function renderEventStatus({ events }, battle) {
  const { contract, horror, rehearsal, timeMs } = events;
  const labels = [];
  if (!battle) {
    if (contract) labels.push('Контракт со студией • ' + contract.progress + '/' + contract.target);
    if (horror) labels.push('Ужасы • очки и урон ×' + fmt(horror.factor) + ' • осталось ' + horror.left);
    if (timeMs) labels.push('Темп • ' + (timeMs > 0 ? '+' : '') + fmt(timeMs / 1000) + ' с');
  }
  const prep = battle ?? rehearsal;
  if (prep?.attack) labels.push('Репетиция • +' + prep.attack + ' урона боссу');
  if (prep?.defense) labels.push('Репетиция • защита от первой ошибки в бою');
  const status = $('event-status');
  status.hidden = !labels.length;
  status.replaceChildren(...labels.map(text => node('span', '', text)));
}

export function closeEvent() {
  disposeItems?.();
  disposeItems = undefined;
  $('random-event').hidden = true;
  $('event-content').replaceChildren();
  $('event-status').hidden = true;
}

function stats(state, normalMs) {
  const seconds = normalMs / 1000;
  $('event-stats').textContent = 'Предметов • ' + inventorySize(state.inventory) + '   /   Обычный раунд • ' + fmt(seconds) + ' с';
}

export function showEvent(pending, onResolve, onContinue) {
  const { event, choices, state } = pending;
  const content = $('event-content');
  $('event-icon').innerHTML = eventIcon(event.id);
  $('event-name').textContent = event.name;
  $('event-story').textContent = event.story;
  $('random-event').hidden = false;
  stats(state, pending.normalMs);

  function page(...nodes) {
    disposeItems?.();
    disposeItems = undefined;
    content.replaceChildren(...nodes);
    $('event-name').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  async function commit(index, ...ids) {
    if (content.inert) return;
    content.inert = true;
    const result = await pending.choose(index, ...ids);
    if (!result) return;
    content.inert = false;
    onResolve(result);
    if (result.choice.skip) return onContinue();
    stats(result.state, result.normalMs);
    const notice = node('div', 'event-result');
    notice.setAttribute('role', 'status');
    const { choice, state: next, items, removedId } = result;
    notice.append(node('strong', '', choice.title));
    if (removedId) {
      const removed = removableItems(state).find(entry => entry.key === removedId);
      notice.append(node('span', 'event-cost', 'Убран предмет «' + removed.item.name + '»'));
    }
    for (const item of items) {
      const gift = node('span', 'event-gain', item.name);
      gift.prepend(itemIcon(item));
      notice.append(gift);
    }
    if (choice.action === 'gifts' && items.length < 2) notice.append('Других доступных предметов нет');
    if (event.id === 'slot') {
      notice.classList.add('event-slot');
      notice.append(node('span', 'slot-reels', next.score > state.score ? '7 7 7' : '7 7 0'));
      if (next.score === state.score) notice.append('Без выигрыша. Твои очки сохранены.');
    }
    function delta(value, suffix) {
      if (value) notice.append(node('span', value > 0 ? 'event-gain' : 'event-cost',
        (value > 0 ? '+' : '') + fmt(value) + suffix));
    }
    delta(next.score - state.score, ' очков');
    delta(next.health - state.health, ' HP');
    delta(next.maxHealth - state.maxHealth, ' к максимуму HP');
    if (choice.stats?.hp > 0 && next.health === state.health) notice.append('Здоровье уже на максимуме');
    if (choice.stats?.multiplier) delta(choice.stats.multiplier / 100, ' к множителю');
    if (choice.stats?.time) delta(choice.stats.time / 1000, ' с на ответ');
    if (choice.stats?.contract || choice.stats?.horror || choice.stats?.rehearsal) {
      notice.append(node('span', 'event-gain', choice.good));
      if (choice.bad) notice.append(node('span', 'event-cost', choice.bad));
    }
    page(notice, button('Продолжить', 'primary', onContinue));
  }

  function pick(index, removed) {
    const offer = pending.offer(removed?.key);
    const cards = node('div', 'reward-choices event-items');
    const back = button('Назад', 'quiet', () => removed ? selectRemoval(index) : main());
    const prompt = removed ? 'Обменять «' + removed.item.name + '» на один из предметов' : 'Выбери один подарок';
    page(node('h2', '', offer.length ? prompt : 'Нет доступных предметов. Инвентарь сохранён.'), cards, back);
    if (!offer.length) return;
    disposeItems = renderReward(cards, offer, item => {
      if (!cards.isConnected) return;
      if (removed) commit(index, removed.key, item.id);
      else commit(index, item.id);
    });
  }

  function selectRemoval(index) {
    const list = node('div', 'event-removals');
    for (const entry of removableItems(state)) {
      const { item, count, bonus, key } = entry;
      let label = item.name + (count > 1 ? ' ×' + count : '');
      if (bonus !== undefined) {
        label += item.effects.mistakeTimeAddMs ? ' (+' + fmt(bonus / 1000) + ' с)' : ' (+' + fmt(bonus / 100) + ' к серии)';
      }
      const option = button(label, 'quiet', () => {
        if (choices[index].action === 'exchange') return pick(index, entry);
        page(node('h2', '', 'Убрать «' + item.name + '» и восстановить 30 HP?'),
          node('p', 'muted', item.description),
          button('Убрать предмет', 'primary', () => commit(index, key)),
          button('Назад', 'quiet', () => selectRemoval(index)));
      });
      option.prepend(itemIcon(item));
      list.append(option);
    }
    page(node('h2', '', 'Выбери один предмет для удаления'), list, button('Назад', 'quiet', main));
  }

  function main() {
    const cards = node('div', 'event-options');
    choices.forEach(({ title, action, good, bad, note, disabled }, index) => {
      const card = button('', 'event-option', () => {
        if (action === 'pick') pick(index);
        else if (action === 'cut' || action === 'exchange') selectRemoval(index);
        else commit(index);
      });
      card.append(node('strong', '', title));
      if (note) card.append(node('span', 'event-note', note));
      if (good) card.append(node('span', 'event-gain', good));
      if (bad) card.append(node('span', 'event-cost', bad));
      if (disabled) {
        card.disabled = true;
        card.append(node('span', 'event-reason', disabled));
      }
      cards.append(card);
    });
    page(cards);
    if (!choices.some(choice => choice.skip)) content.append(button('Пропустить событие', 'quiet', () => commit(-1)));
  }
  content.inert = false;
  main();
}
