export function rankResults(results) {
  return [...results].sort((a, b) =>
    b.score - a.score || b.health - a.health || a.createdAt.localeCompare(b.createdAt)
  );
}

export function topTenPlace(rankedResults, id) {
  const index = rankedResults.slice(0, 10).findIndex(entry => entry.id === id);
  return index < 0 ? null : index + 1;
}
