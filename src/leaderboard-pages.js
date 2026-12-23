export const LEADERBOARD_LIMIT = 100;
export const PAGE_SIZE = 20;

export function paginateResults(entries, page) {
  const top = entries.slice(0, LEADERBOARD_LIMIT);
  const pages = Math.max(1, Math.ceil(top.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const offset = (currentPage - 1) * PAGE_SIZE;
  return { entries: top.slice(offset, offset + PAGE_SIZE), page: currentPage, pages };
}
