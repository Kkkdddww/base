import { describe, expect, it } from 'vitest'
import { chance, createRng, deriveSeed, int, kstDateSeed, normal } from './rng.ts'

describe('createRng', () => {
  it('is deterministic for the same seed', () => {
    const a = createRng(20261216)
    const b = createRng(20261216)
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next())
  })

  it('resumes from a saved state', () => {
    const a = createRng(42)
    for (let i = 0; i < 10; i++) a.next()
    const resumed = createRng(a.state())
    for (let i = 0; i < 50; i++) expect(resumed.next()).toBe(a.next())
  })

  it('stays in [0, 1) with a roughly uniform mean', () => {
    const r = createRng(1)
    let sum = 0
    for (let i = 0; i < 100_000; i++) {
      const x = r.next()
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
      sum += x
    }
    expect(sum / 100_000).toBeCloseTo(0.5, 2)
  })
})

describe('helpers', () => {
  it('int covers both ends', () => {
    const r = createRng(7)
    const seen = new Set<number>()
    for (let i = 0; i < 1000; i++) seen.add(int(r, 1, 6))
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('normal has the requested mean and sd', () => {
    const r = createRng(9)
    const xs = Array.from({ length: 50_000 }, () => normal(r, 50, 15))
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length)
    expect(mean).toBeCloseTo(50, 0)
    expect(Math.abs(sd - 15)).toBeLessThan(0.3)
  })

  it('chance matches p', () => {
    const r = createRng(3)
    let hits = 0
    for (let i = 0; i < 100_000; i++) if (chance(r, 0.15)) hits++
    expect(hits / 100_000).toBeCloseTo(0.15, 2)
  })

  it('deriveSeed differs by salt and is stable', () => {
    expect(deriveSeed(20261216, 1)).toBe(deriveSeed(20261216, 1))
    expect(deriveSeed(20261216, 1)).not.toBe(deriveSeed(20261216, 2))
  })
})

describe('kstDateSeed', () => {
  it('uses Korea time, not UTC', () => {
    // 2026-12-16 15:30 UTC = 2026-12-17 00:30 KST
    expect(kstDateSeed(new Date('2026-12-16T15:30:00Z'))).toBe(20261217)
    // 2026-12-16 14:59 UTC = 2026-12-16 23:59 KST
    expect(kstDateSeed(new Date('2026-12-16T14:59:00Z'))).toBe(20261216)
  })
})
