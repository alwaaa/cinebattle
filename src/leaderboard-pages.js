export const LEADERBOARD_LIMIT = 100;
export const PAGE_SIZE = 10;

const byNickname = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

export function sortLeaderboard(entries, column, direction) {
  return entries.slice(0, LEADERBOARD_LIMIT)
    .map((entry, index) => ({ ...entry, place: index + 1 }))
    .sort((a, b) => {
      if (column === 'completedRounds') {
        const missingA = !(Number.isSafeInteger(a.completedRounds) && a.completedRounds > 0);
        const missingB = !(Number.isSafeInteger(b.completedRounds) && b.completedRounds > 0);
        if (missingA || missingB) return Number(missingA) - Number(missingB);
      }
      const difference = column === 'nickname'
        ? byNickname.compare(a.nickname, b.nickname)
        : a[column] - b[column];
      return direction === 'ascending' ? difference : -difference;
    });
}

export function paginateResults(entries, page) {
  const top = entries.slice(0, LEADERBOARD_LIMIT);
  const pages = Math.max(1, Math.ceil(top.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const offset = (currentPage - 1) * PAGE_SIZE;
  return { entries: top.slice(offset, offset + PAGE_SIZE), page: currentPage, pages };
}

export function leaderboardPage(results, column, direction, requestedPage) {
  const ordered = sortLeaderboard(results, column, direction);
  const { entries, page, pages } = paginateResults(ordered, requestedPage);
  if (page !== 1 || column !== 'place' || direction !== 'ascending') {
    return { page, pages, leaders: [], rows: entries };
  }
  const leaders = [2, 1, 3].map(place => entries.find(entry => entry.place === place)).filter(Boolean);
  return { page, pages, leaders, rows: entries.filter(entry => entry.place > 3) };
}
