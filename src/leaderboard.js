import { getLeaderboard } from './results-api.js';

export function createLeaderboard({ showScreen }) {
  const section = document.getElementById('leaderboard');
  const status = section.querySelector('[role="status"]');
  const body = section.querySelector('tbody');
  const scope = section.querySelector('#leaderboard-scope');
  let version = 0;
  async function open() {
    showScreen('leaderboard');
    const current = ++version;
    body.replaceChildren();
    scope.textContent = '';
    status.textContent = 'Загружаем результаты…';
    try {
      const { entries, mode } = await getLeaderboard();
      if (current !== version) return;
      scope.textContent = mode === 'local'
        ? 'Локальные результаты в этом браузере.'
        : 'Лучшие результаты всех игроков.';
      entries.forEach((entry, index) => {
        const row = document.createElement('tr');
        for (const value of [index + 1, entry.nickname, new Intl.NumberFormat('ru-RU').format(entry.score), entry.health + ' / 100']) {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.append(cell);
        }
        body.append(row);
      });
      status.textContent = entries.length ? '' : 'Пока нет результатов. Сыграй первым!';
    } catch {
      if (current === version) status.textContent = 'Не удалось загрузить результаты. Попробуй ещё раз.';
    }
  }
  document.getElementById('open-leaderboard').addEventListener('click', open);
  section.querySelector('#refresh-leaderboard').addEventListener('click', open);
  section.querySelector('#back-home').addEventListener('click', () => {
    version++;
    showScreen('start');
    document.getElementById('open-leaderboard').focus();
  });
}
