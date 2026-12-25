import { getLeaderboard, LeaderboardModeUnavailableError } from './results-api.js';
import { PAGE_SIZE } from './leaderboard-pages.js';
import { CLASSIC_MODE } from './classic-mode.js';
import { ENDLESS_MODE } from './endless-mode.js';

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
  let gameMode = CLASSIC_MODE.id;
  let page = 1;
  let version = 0;
  async function open(requestedPage = 1) {
    showScreen('leaderboard');
    const current = ++version;
    const endless = gameMode === ENDLESS_MODE.id;
    const format = new Intl.NumberFormat('ru-RU');
    body.replaceChildren();
    runStat.textContent = endless ? 'Раунд' : 'Здоровье';
    scope.textContent = '';
    previous.disabled = true;
    next.disabled = true;
    pageNumber.textContent = '';
    status.classList.add('leaderboard-loading');
    status.textContent = 'Результаты загружаются';
    try {
      const { entries, mode, page: currentPage, pages } = await getLeaderboard(requestedPage, gameMode);
      if (current !== version || section.hidden) return;
      page = currentPage;
      previous.disabled = page <= 1;
      next.disabled = page >= pages;
      pageNumber.textContent = `Страница ${page} из ${pages}`;
      scope.textContent = mode === 'local'
        ? 'Локальные результаты в этом браузере.'
        : 'Топ-100 результатов всех игроков.';
      entries.forEach((entry, index) => {
        const row = document.createElement('tr');
        const { completedRounds, nickname, score, health } = entry;
        const round = Number.isSafeInteger(completedRounds) && completedRounds > 0
          ? format.format(completedRounds)
          : '—';
        const values = [(page - 1) * PAGE_SIZE + index + 1, nickname, format.format(score), endless ? round : health + ' HP'];
        for (const value of values) {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.append(cell);
        }
        body.append(row);
      });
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
  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      if (button.dataset.mode === gameMode) return;
      gameMode = button.dataset.mode;
      page = 1;
      for (const option of modeButtons) option.setAttribute('aria-pressed', String(option === button));
      void open();
    });
  }
  document.getElementById('open-leaderboard').addEventListener('click', () => open());
  section.querySelector('#refresh-leaderboard').addEventListener('click', () => open(page));
  previous.addEventListener('click', () => open(page - 1));
  next.addEventListener('click', () => open(page + 1));
  section.querySelector('#back-home').addEventListener('click', () => {
    version++;
    showScreen('start');
    document.getElementById('open-leaderboard').focus();
  });
}
