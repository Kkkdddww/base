// Seeded randomness for the whole engine (CLAUDE.md §3). No Math.random() in engine code.
// The full RNG state is a single uint32, so it can be stored in the save file (§2 공통 구현 규칙).

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number
  /** Current internal state; restore with createRng(state). */
  state(): number
}

/** mulberry32. Same seed → same sequence on every device. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0
  return {
    next() {
      a = (a + 0x6d2b79f5) >>> 0
      let t = a
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    },
    state() {
      return a
    },
  }
}

/** Uniform float in [min, max). */
export function uniform(rng: Rng, min: number, max: number): number {
  return min + (max - min) * rng.next()
}

/** Uniform integer in [min, max] (inclusive). */
export function int(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng.next() * (max - min + 1))
}

/** Normal distribution via Box–Muller. */
export function normal(rng: Rng, mean: number, sd: number): number {
  const u = 1 - rng.next() // (0, 1], avoids log(0)
  const v = rng.next()
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  if (items.length === 0) throw new Error('pick: empty array')
  return items[Math.floor(rng.next() * items.length)]
}

/** true with probability p. */
export function chance(rng: Rng, p: number): boolean {
  return rng.next() < p
}

/** Derive an independent child seed (e.g. run seed + year) without consuming the parent stream. */
export function deriveSeed(seed: number, salt: number): number {
  let h = (seed ^ Math.imul(salt + 0x9e3779b9, 0x85ebca6b)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/**
 * "오늘의 신입생" seed: YYYYMMDD in Korea time (Asia/Seoul, UTC+9, no DST),
 * regardless of the device's time zone.
 */
export function kstDateSeed(now: Date): number {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  return kst.getUTCFullYear() * 10000 + (kst.getUTCMonth() + 1) * 100 + kst.getUTCDate()
}

/** A shuffled copy (one draw per element). */
export function shuffle<T>(rng: Rng, xs: readonly T[]): T[] {
  return [...xs].map((x) => [rng.next(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x)
}

/** FNV-1a hash of a string, for seeds tied to an id (e.g. a player's talents). */
export function hashString(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}
