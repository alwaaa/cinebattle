import { getFullLeaderboard, LeaderboardModeUnavailableError } from './results-api.js';
import { leaderboardPage } from './leaderboard-pages.js';
import { CLASSIC_MODE } from './classic-mode.js';
import { ENDLESS_MODE } from './endless-mode.js';
import { createLeaderboardItems } from './leaderboard-items.js';

export function createLeaderboard({ showScreen }) {
  const section = document.getElementById('leaderboard');
  const status = section.querySelector('[role="status"]');
  const body = section.querySelector('tbody');
  const content = section.querySelector('.leaderboard-results');
  const podium = section.querySelector('.podium');
  const podiumPlayer = section.querySelector('#podium-player').content;
  const refresh = section.querySelector('#refresh-leaderboard');
  const runStat = section.querySelector('#leaderboard-run-stat');
  const scope = section.querySelector('#leaderboard-scope');
  const previous = section.querySelector('#previous-page');
  const next = section.querySelector('#next-page');
  const pageNumber = section.querySelector('#page-number');
  const modeButtons = section.querySelectorAll('[data-mode]');
  const sortButtons = section.querySelectorAll('[data-sort]');
  const itemHistory = createLeaderboardItems(document.getElementById('leaderboard-items-dialog'));
  const format = new Intl.NumberFormat('ru-RU');
  let gameMode = CLASSIC_MODE.id;
  let results = [];
  let sortColumn = 'place';
  let direction = 'ascending';
  let page = 1;
  let version = 0;

  function updateSortHeaders() {
    for (const button of sortButtons) {
      const heading = button.closest('th');
      if (button.dataset.sort === sortColumn) heading.setAttribute('aria-sort', direction);
      else heading.removeAttribute('aria-sort');
    }
  }

  function runValue({ completedRounds, health }, endless) {
    if (!endless) return health + ' HP';
    return Number.isSafeInteger(completedRounds) && completedRounds > 0 ? formatNumber(completedRounds) : '—';
  }

  function formatNumber(value) {
    // Allow very large numbers to wrap between groups of digits.
    return format.format(value).replaceAll('\u00a0', ' ');
  }

  function renderLeader(entry, endless) {
    const player = podiumPlayer.firstElementChild.cloneNode(true);
    player.dataset.place = entry.place;
    player.setAttribute('aria-label', `Место ${entry.place}`);
    player.querySelector('.podium-place').textContent = entry.place;
    player.querySelector('.podium-name').textContent = entry.nickname;
    player.querySelector('.podium-score').textContent = formatNumber(entry.score);
    player.querySelector('.podium-stat').textContent = (endless ? 'Раунд ' : '') + runValue(entry, endless);
    player.append(itemHistory.render(entry.items, 'div'));
    return player;
  }

  function render(requestedPage) {
    const endless = gameMode === ENDLESS_MODE.id;
    const column = sortColumn === 'runStat' ? (endless ? 'completedRounds' : 'health') : sortColumn;
    const { leaders, rows, page: currentPage, pages } = leaderboardPage(results, column, direction, requestedPage);
    page = currentPage;
    previous.disabled = page <= 1;
    next.disabled = page >= pages;
    pageNumber.textContent = `Страница ${page} из ${pages}`;
    itemHistory.hideTooltip();
    content.hidden = results.length === 0;
    content.classList.toggle('classic-stats', !endless);
    content.classList.toggle('podium-only', !rows.length);
    podium.hidden = !leaders.length;
    podium.replaceChildren(...leaders.map(entry => renderLeader(entry, endless)));
    body.replaceChildren(...rows.map(entry => {
      const row = document.createElement('tr');
      for (const value of [entry.place, entry.nickname, formatNumber(entry.score), runValue(entry, endless)]) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      row.append(itemHistory.render(entry.items));
      return row;
    }));
  }

  async function open(requestedPage = 1) {
    if (section.hidden) {
      content.hidden = true;
      pageNumber.textContent = '';
      showScreen('leaderboard');
    }
    const current = ++version;
    itemHistory.hideTooltip();
    refresh.disabled = true;
    content.setAttribute('aria-busy', 'true');
    content.inert = true;
    for (const button of sortButtons) button.disabled = true;
    scope.textContent = '';
    previous.disabled = true;
    next.disabled = true;
    status.classList.add('leaderboard-loading');
    status.textContent = 'Результаты загружаются';
    try {
      const { entries, mode } = await getFullLeaderboard(gameMode);
      if (current !== version || section.hidden) return;
      results = entries;
      runStat.textContent = gameMode === ENDLESS_MODE.id ? 'Раунд' : 'Здоровье';
      updateSortHeaders();
      scope.textContent = mode === 'local'
        ? 'Локальные результаты в этом браузере.'
        : 'Топ-100 результатов всех игроков.';
      render(requestedPage);
      for (const button of sortButtons) button.disabled = entries.length === 0;
      status.textContent = entries.length ? '' : 'Пока нет результатов. Сыграй первым!';
    } catch (error) {
      if (current !== version || section.hidden) return;
      content.hidden = true;
      pageNumber.textContent = '';
      status.textContent = error instanceof LeaderboardModeUnavailableError
        ? 'Сервер пока не отдаёт отдельную таблицу для этого режима.'
        : 'Не удалось загрузить результаты. Попробуй ещё раз.';
    } finally {
      if (current === version) {
        status.classList.remove('leaderboard-loading');
        refresh.disabled = false;
        content.inert = false;
        content.removeAttribute('aria-busy');
      }
    }
  }

  function openWithDefaultSort() {
    page = 1;
    sortColumn = 'place';
    direction = 'ascending';
    return open();
  }

  for (const button of sortButtons) {
    button.addEventListener('click', () => {
      const column = button.dataset.sort;
      if (column === sortColumn) {
        direction = direction === 'ascending' ? 'descending' : 'ascending';
      } else {
        sortColumn = column;
        direction = column === 'place' || column === 'nickname' ? 'ascending' : 'descending';
      }
      updateSortHeaders();
      render(1);
    });
  }
  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      if (button.dataset.mode === gameMode) return;
      gameMode = button.dataset.mode;
      for (const option of modeButtons) option.setAttribute('aria-pressed', String(option === button));
      void openWithDefaultSort();
    });
  }
  document.getElementById('open-leaderboard').addEventListener('click', openWithDefaultSort);
  refresh.addEventListener('click', () => open(page));
  previous.addEventListener('click', () => render(page - 1));
  next.addEventListener('click', () => render(page + 1));
  section.querySelector('#back-home').addEventListener('click', () => {
    version++;
    itemHistory.hideTooltip();
    showScreen('start');
    document.getElementById('open-leaderboard').focus();
  });
}
