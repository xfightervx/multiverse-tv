/** Small deterministic PRNG (mulberry32): same seed → same sequence, in Node and the browser. */
export function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T>(rand: () => number, items: readonly T[]): T => items[Math.floor(rand() * items.length)];

function fmix32(n: number): number {
  let h = n | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Scrambles nearby integers (channel 17 vs 18) into unrelated seeds (murmur3 finalizer).
 * Numbers ≥ 2^32 (10-digit channels) fold in their high bits instead of being truncated;
 * smaller numbers hash exactly as before, so existing channels keep their identity.
 */
export function hashSeed(n: number): number {
  const hi = Math.floor(n / 2 ** 32);
  if (hi === 0) return fmix32(n);
  return fmix32((n % 2 ** 32) ^ fmix32(hi));
}
