const round2 = (n: number) => Math.round(n * 100) / 100;

/** Even split with the rounding remainder on the last person (the API's rule). */
export function evenShares(ids: string[], total: number): Record<string, number> {
  return sharesSplit(Object.fromEntries(ids.map((id) => [id, 1])), total);
}

/**
 * Split `total` by whole-number share counts: each person pays
 * total × their shares ÷ all shares. People with 0 shares are left out, and
 * the rounding remainder lands on the last person counted, like an even split.
 */
export function sharesSplit(counts: Record<string, number>, total: number): Record<string, number> {
  const ids = Object.keys(counts).filter((id) => counts[id] > 0);
  const sum = ids.reduce((s, id) => s + counts[id], 0);
  const out: Record<string, number> = {};
  if (!sum) return out;
  for (const id of ids) out[id] = round2((total * counts[id]) / sum);
  const last = ids[ids.length - 1];
  const diff = round2(total - ids.reduce((s, id) => s + out[id], 0));
  if (Math.abs(diff) > 0.001) out[last] = round2(out[last] + diff);
  return out;
}
