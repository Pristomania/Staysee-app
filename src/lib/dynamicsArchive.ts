export function groupDynamicsArchive<T extends { id: string; created_at: string }>(entries: T[]) {
  const years = new Map<number, Map<number, T[]>>();
  for (const entry of [...entries].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const date = new Date(entry.created_at);
    if (!Number.isFinite(date.getTime())) continue;
    const year = date.getFullYear();
    const month = date.getMonth();
    if (!years.has(year)) years.set(year, new Map());
    const months = years.get(year)!;
    if (!months.has(month)) months.set(month, []);
    months.get(month)!.push(entry);
  }
  return [...years].sort(([a], [b]) => b - a).map(([year, months]) => ({
    year,
    months: [...months].sort(([a], [b]) => b - a).map(([month, items]) => ({
      month, label: new Date(year, month, 15).toLocaleDateString('ru-RU', { month: 'long' }), items,
    })),
  }));
}
