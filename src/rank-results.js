export function rankResults(results) {
  return [...results].sort((a, b) =>
    b.score - a.score || b.health - a.health || a.createdAt.localeCompare(b.createdAt)
  );
}
