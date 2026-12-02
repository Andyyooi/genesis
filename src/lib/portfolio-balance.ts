type Position = { ticker: string; sector: string | null; value: number | null };

export function portfolioBalance(positions: readonly Position[]) {
  const values = new Map<string, number>();
  const sectorValues = new Map<string, number>();
  let total = 0;
  let missing = 0;
  for (const { ticker, sector, value } of positions) {
    if (value === null || !Number.isFinite(value) || value < 0) {
      missing++;
      continue;
    }
    const label = sector?.trim() || "Other / unknown";
    values.set(ticker, value);
    sectorValues.set(label, (sectorValues.get(label) ?? 0) + value);
    total += value;
  }
  const shares = new Map<string, number>();
  const sectors = [];
  if (total > 0 && Number.isFinite(total)) {
    for (const [ticker, value] of values) shares.set(ticker, value / total * 100);
    for (const [name, value] of sectorValues) sectors.push({ name, value, percent: value / total * 100 });
    sectors.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  }
  return { shares, sectors, missing };
}
