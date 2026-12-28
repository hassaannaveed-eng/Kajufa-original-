export function createRotationSeed(): number {
  try {
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return (buf[0] % 2147483647) || 1;
    }
  } catch {
    // Fallback to Math.random below
  }
  return Math.floor(Math.random() * 2147483646) + 1;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fisherYatesShuffle<T>(arr: T[], rand: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Produces a fresh, category-diversified product order for a given seed.
 * Items from different categories are interleaved evenly so shoppers never see
 * the same products stuck at the top/bottom or long runs of one category.
 */
export function rotateProductsDiversified<T extends { id: string; categorySlug: string }>(
  items: T[],
  seed: number
): T[] {
  if (items.length <= 1) return items;
  const rand = mulberry32(seed);

  // Build deterministic baseline grouped by category so identical seeds yield identical order
  const bucketMap = new Map<string, T[]>();
  const sortedBaseline = [...items].sort((a, b) => a.id.localeCompare(b.id));
  for (const item of sortedBaseline) {
    const key = item.categorySlug || 'general';
    const list = bucketMap.get(key);
    if (list) list.push(item);
    else bucketMap.set(key, [item]);
  }

  const buckets = Array.from(bucketMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, list]) => ({
      key,
      items: fisherYatesShuffle(list, rand),
      cursor: 0,
    }));

  const result: T[] = [];
  let lastKey = '';

  while (result.length < items.length) {
    const active = buckets.filter((b) => b.cursor < b.items.length);
    if (active.length === 0) break;

    // Prefer categories other than the last emitted one when available
    const candidates = active.length > 1 ? active.filter((b) => b.key !== lastKey) : active;

    // Weight slightly by remaining count (sqrt) so small and large categories mix evenly from start to end
    let totalWeight = 0;
    const weights = candidates.map((b) => {
      const w = Math.sqrt(b.items.length - b.cursor);
      totalWeight += w;
      return w;
    });

    let pick = rand() * totalWeight;
    let chosen = candidates[candidates.length - 1];
    for (let i = 0; i < candidates.length; i++) {
      pick -= weights[i];
      if (pick <= 0) {
        chosen = candidates[i];
        break;
      }
    }

    result.push(chosen.items[chosen.cursor++]);
    lastKey = chosen.key;
  }

  return result;
}
