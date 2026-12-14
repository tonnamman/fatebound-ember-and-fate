/**
 * Deterministic 32-bit seeded PRNG (Mulberry32).
 * Purely deterministic without unseeded global randomness.
 */
export function normalizeSeed(seed: number): number {
  const n = Math.floor(Number.isFinite(seed) ? seed : 1) >>> 0;
  return n === 0 ? 0x6d2b79f5 : n;
}

export function nextRandom(state: number): { value: number; nextState: number } {
  let t = (normalizeSeed(state) + 0x6d2b79f5) | 0;
  const nextState = t >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

export function randomInt(
  state: number,
  minInclusive: number,
  maxInclusive: number
): { value: number; nextState: number } {
  const { value, nextState } = nextRandom(state);
  const min = Math.ceil(minInclusive);
  const max = Math.floor(maxInclusive);
  if (max <= min) {
    return { value: min, nextState };
  }
  return {
    value: min + Math.floor(value * (max - min + 1)),
    nextState,
  };
}

export function randomChance(
  state: number,
  probability: number
): { hit: boolean; nextState: number } {
  const { value, nextState } = nextRandom(state);
  return {
    hit: value < probability,
    nextState,
  };
}

export function pickOne<T>(
  state: number,
  items: readonly T[]
): { item: T; nextState: number } {
  if (items.length === 0) {
    throw new Error('pickOne called on empty array');
  }
  const { value, nextState } = randomInt(state, 0, items.length - 1);
  return { item: items[value], nextState };
}

export function shuffleDeterministic<T>(
  state: number,
  items: readonly T[]
): { items: T[]; nextState: number } {
  const copy = [...items];
  let current = state;
  for (let i = copy.length - 1; i > 0; i--) {
    const { value: j, nextState } = randomInt(current, 0, i);
    current = nextState;
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return { items: copy, nextState: current };
}
