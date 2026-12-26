export const LEADERBOARD_LIMIT = 100;
export const PAGE_SIZE = 20;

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
