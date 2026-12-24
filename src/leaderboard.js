import { getLeaderboard } from './results-api.js';
import { PAGE_SIZE } from './leaderboard-pages.js';

export function createLeaderboard({ showScreen }) {
  const section = document.getElementById('leaderboard');
  const status = section.querySelector('[role="status"]');
  const body = section.querySelector('tbody');
  const scope = section.querySelector('#leaderboard-scope');
  const previous = section.querySelector('#previous-page');
  const next = section.querySelector('#next-page');
  const pageNumber = section.querySelector('#page-number');
  let page = 1;
  let version = 0;
  async function open(requestedPage = 1) {
    showScreen('leaderboard');
    const current = ++version;
    body.replaceChildren();
    scope.textContent = '';
    previous.disabled = true;
    next.disabled = true;
    pageNumber.textContent = '';
    status.classList.add('leaderboard-loading');
    status.textContent = 'Результаты загружаются';
    try {
      const { entries, mode, page: currentPage, pages } = await getLeaderboard(requestedPage);
      if (current !== version) return;
      page = currentPage;
      previous.disabled = page <= 1;
      next.disabled = page >= pages;
      pageNumber.textContent = `Страница ${page} из ${pages}`;
      scope.textContent = mode === 'local'
        ? 'Локальные результаты в этом браузере.'
        : 'Топ-100 результатов всех игроков.';
      entries.forEach((entry, index) => {
        const row = document.createElement('tr');
        for (const value of [(page - 1) * PAGE_SIZE + index + 1, entry.nickname, new Intl.NumberFormat('ru-RU').format(entry.score), entry.health + ' HP']) {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.append(cell);
        }
        body.append(row);
      });
      status.textContent = entries.length ? '' : 'Пока нет результатов. Сыграй первым!';
    } catch {
      if (current === version) status.textContent = 'Не удалось загрузить результаты. Попробуй ещё раз.';
    } finally {
      if (current === version) status.classList.remove('leaderboard-loading');
    }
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
