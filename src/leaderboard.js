import { getFullLeaderboard, LeaderboardModeUnavailableError } from './results-api.js';
import { paginateResults, sortLeaderboard } from './leaderboard-pages.js';
import { CLASSIC_MODE } from './classic-mode.js';
import { ENDLESS_MODE } from './endless-mode.js';
import { createLeaderboardItems } from './leaderboard-items.js';

export function createLeaderboard({ showScreen }) {
  const section = document.getElementById('leaderboard');
  const status = section.querySelector('[role="status"]');
  const body = section.querySelector('tbody');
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
  let sortSelected = false;
  let page = 1;
  let version = 0;

  function updateSortHeaders() {
    for (const button of sortButtons) {
      const heading = button.closest('th');
      if (sortSelected && button.dataset.sort === sortColumn) heading.setAttribute('aria-sort', direction);
      else heading.removeAttribute('aria-sort');
    }
  }

  function render(requestedPage) {
    const endless = gameMode === ENDLESS_MODE.id;
    const column = sortColumn === 'runStat' ? (endless ? 'completedRounds' : 'health') : sortColumn;
    const ordered = sortLeaderboard(results, column, direction);
    const { entries, page: currentPage, pages } = paginateResults(ordered, requestedPage);
    page = currentPage;
    previous.disabled = page <= 1;
    next.disabled = page >= pages;
    pageNumber.textContent = `Страница ${page} из ${pages}`;
    itemHistory.hideTooltip();
    body.replaceChildren();
    for (const { place, completedRounds, nickname, score, health, items } of entries) {
      const row = document.createElement('tr');
      const round = Number.isSafeInteger(completedRounds) && completedRounds > 0
        ? format.format(completedRounds)
        : '—';
      for (const value of [place, nickname, format.format(score), endless ? round : health + ' HP']) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      row.append(itemHistory.render(items));
      body.append(row);
    }
  }

  async function open(requestedPage = 1) {
    showScreen('leaderboard');
    const current = ++version;
    itemHistory.hideTooltip();
    body.replaceChildren();
    runStat.textContent = gameMode === ENDLESS_MODE.id ? 'Раунд' : 'Здоровье';
    updateSortHeaders();
    for (const button of sortButtons) button.disabled = true;
    scope.textContent = '';
    previous.disabled = true;
    next.disabled = true;
    pageNumber.textContent = '';
    status.classList.add('leaderboard-loading');
    status.textContent = 'Результаты загружаются';
    try {
      const { entries, mode } = await getFullLeaderboard(gameMode);
      if (current !== version || section.hidden) return;
      results = entries;
      scope.textContent = mode === 'local'
        ? 'Локальные результаты в этом браузере.'
        : 'Топ-100 результатов всех игроков.';
      render(requestedPage);
      for (const button of sortButtons) button.disabled = entries.length === 0;
      status.textContent = entries.length ? '' : 'Пока нет результатов. Сыграй первым!';
    } catch (error) {
      if (current !== version || section.hidden) return;
      status.textContent = error instanceof LeaderboardModeUnavailableError
        ? 'Сервер пока не отдаёт отдельную таблицу для этого режима.'
        : 'Не удалось загрузить результаты. Попробуй ещё раз.';
    } finally {
      if (current === version) status.classList.remove('leaderboard-loading');
    }
  }

  function openWithDefaultSort() {
    page = 1;
    sortColumn = 'place';
    direction = 'ascending';
    sortSelected = false;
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
      sortSelected = true;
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
  section.querySelector('#refresh-leaderboard').addEventListener('click', () => open(page));
  previous.addEventListener('click', () => render(page - 1));
  next.addEventListener('click', () => render(page + 1));
  section.querySelector('#back-home').addEventListener('click', () => {
    version++;
    itemHistory.hideTooltip();
    showScreen('start');
    document.getElementById('open-leaderboard').focus();
  });
}
