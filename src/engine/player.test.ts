import { describe, expect, it } from 'vitest'
import { FRESHMAN_CURRENT, FRESHMAN_POTENTIAL } from './constants.ts'
import { makePlayer } from './fixtures.ts'
import {
  bestOtherPotential, currentGrade, currentOverall, currentPotential, effectiveAptitude, fieldOverall,
  generatePlayer, gradeIndex, mentalTier, pitcherOverall, potentialGrade, potentialValueInBand,
  randomName, REAL_NAMES, realization, rollPotentialGrade,
} from './player.ts'
import { createRng, hashString, pick, uniform } from './rng.ts'
import { FIELD_POSITIONS, type FieldPos } from './types.ts'

describe('grades (§4.2)', () => {
  it('current grade uses 10-point bands', () => {
    expect(currentGrade(29.9)).toBe('F')
    expect(currentGrade(30)).toBe('E')
    expect(currentGrade(49.7)).toBe('D')
    expect(currentGrade(50.5)).toBe('C')
    expect(currentGrade(70.8)).toBe('A')
    expect(currentGrade(80)).toBe('S')
  })

  it('potential grade uses representative ±5 bands', () => {
    expect(potentialGrade(80)).toBe('A')
    expect(potentialGrade(84.9)).toBe('A')
    expect(potentialGrade(85)).toBe('S')
    expect(potentialGrade(74.9)).toBe('B')
    expect(potentialGrade(60)).toBe('C')
    expect(potentialGrade(34)).toBe('F')
  })
})

describe('position overall (§4.3)', () => {
  it('a player with every stat = X and aptitude 1 has overall X everywhere', () => {
    const p = makePlayer({ all: 63 })
    for (const pos of [...FIELD_POSITIONS, 'DH'] as const) expect(fieldOverall(p, pos)).toBeCloseTo(63, 10)
    expect(pitcherOverall(p)).toBeCloseTo(63, 10)
  })

  it('reproduces the §4.4 example: SS 59 (C) vs catcher 76 (A)', () => {
    const p = makePlayer({
      bat: { contact: 60, power: 60, defense: 70, speed: 50, arm: 85 },
      aptitude: { SS: 0.8, C: 1.1 },
    })
    expect(fieldOverall(p, 'SS', 'cap')).toBeCloseTo(59.1, 1)
    expect(fieldOverall(p, 'C', 'cap')).toBeCloseTo(76.3, 1)
    expect(potentialGrade(fieldOverall(p, 'SS', 'cap'))).toBe('C')
    expect(potentialGrade(fieldOverall(p, 'C', 'cap'))).toBe('A')
    expect(bestOtherPotential(p).pos).toBe('C')
  })

  it('DH ignores aptitude', () => {
    const p = makePlayer({ all: 50, aptitude: { C: 0.75, SS: 0.75 } })
    expect(fieldOverall(p, 'DH')).toBe(50)
  })
})

describe('adaptation (§4.5)', () => {
  it('effective aptitude ramps from 85% to 100% over the adaptation months', () => {
    const p = makePlayer({ aptitude: { C: 1.1 } })
    p.adaptation = { to: 'C', months: 3, elapsed: 0 }
    expect(effectiveAptitude(p, 'C')).toBeCloseTo(1.1 * 0.85)
    p.adaptation.elapsed = 1
    expect(effectiveAptitude(p, 'C')).toBeCloseTo(1.1 * 0.9)
    p.adaptation.elapsed = 3
    expect(effectiveAptitude(p, 'C')).toBeCloseTo(1.1)
  })

  it('potential ignores adaptation, current overall does not', () => {
    const p = makePlayer({ all: 60, position: 'C', aptitude: { C: 1 } })
    p.adaptation = { to: 'C', months: 2, elapsed: 0 }
    expect(fieldOverall(p, 'C', 'cap')).toBe(60)
    expect(fieldOverall(p, 'C', 'cur')).toBeLessThan(60)
  })
})

describe('realization and mental (§4.6)', () => {
  it('matches the documented examples', () => {
    expect(realization({ effort: 50, mental: 50 })).toBeCloseTo(0.70)
    expect(realization({ effort: 90, mental: 70 })).toBeCloseTo(0.91)
    expect(realization({ effort: 20, mental: 30 })).toBeCloseTo(0.535)
  })

  it('is clamped to 0.40–0.95', () => {
    expect(realization({ effort: 0, mental: 0 })).toBe(0.4)
    expect(realization({ effort: 100, mental: 100 })).toBe(0.95)
  })

  it('mental tiers', () => {
    expect(mentalTier(65)).toBe('strong')
    expect(mentalTier(64)).toBe('normal')
    expect(mentalTier(35)).toBe('normal')
    expect(mentalTier(34)).toBe('weak')
  })
})

describe('generatePlayer', () => {
  const freshman = (seed: number, role?: FieldPos | 'P', misplaced?: boolean) => {
    const rng = createRng(seed)
    const r = role ?? pick(rng, FIELD_POSITIONS)
    const potential = potentialValueInBand(rng, rollPotentialGrade(rng, FRESHMAN_POTENTIAL))
    const current = uniform(rng, ...FRESHMAN_CURRENT)
    return { p: generatePlayer(rng, { schoolYear: 1, role: r, potential, current, misplaced }), potential, current }
  }

  it('is deterministic for a seed', () => {
    expect(freshman(123).p).toEqual(freshman(123).p)
  })

  it('hits the requested current overall and potential (fielders and pitchers)', () => {
    let missed = 0
    for (let i = 0; i < 2000; i++) {
      const { p, potential, current } = freshman(i, i % 5 === 0 ? 'P' : undefined)
      expect(currentOverall(p)).toBeCloseTo(current, 6)
      if (Math.abs(currentPotential(p) - potential) > 1) missed++
    }
    // Only S-potential misplaced players can miss (stats clamp at 100).
    expect(missed / 2000).toBeLessThan(0.005)
  })

  it('keeps every stat within 0 ≤ start = cur ≤ cap ≤ 100 and hidden stats in 0–100', () => {
    for (let i = 0; i < 500; i++) {
      const { p } = freshman(i)
      for (const s of [...Object.values(p.bat), ...Object.values(p.pitch)]) {
        expect(s.start).toBe(s.cur)
        expect(s.start).toBeGreaterThanOrEqual(0)
        expect(s.start).toBeLessThanOrEqual(s.cap)
        expect(s.cap).toBeLessThanOrEqual(100)
      }
      expect(p.mental).toBeGreaterThanOrEqual(0)
      expect(p.mental).toBeLessThanOrEqual(100)
      expect(p.effort).toBeGreaterThanOrEqual(0)
      expect(p.effort).toBeLessThanOrEqual(100)
    }
  })

  it('a forced misplaced player has a better position elsewhere', () => {
    let better = 0
    for (let i = 0; i < 300; i++) {
      const { p } = freshman(i, 'SS', true)
      if (gradeIndex(potentialGrade(bestOtherPotential(p).value)) < gradeIndex(potentialGrade(currentPotential(p)))) better++
    }
    expect(better / 300).toBeGreaterThan(0.6)
  })

  // §4.4 test: 1+ grade 15–30%, 2+ grades 3–8% among random fielders.
  it('hidden position upside matches the §4.4 distribution', () => {
    const N = 10_000
    let oneUp = 0
    let twoUp = 0
    for (let i = 0; i < N; i++) {
      const { p } = freshman(100_000 + i)
      const own = gradeIndex(potentialGrade(currentPotential(p)))
      const best = Math.min(
        ...FIELD_POSITIONS.filter((q) => q !== p.position).map((q) => gradeIndex(potentialGrade(fieldOverall(p, q, 'cap')))),
      )
      if (own - best >= 1) oneUp++
      if (own - best >= 2) twoUp++
    }
    expect(oneUp / N).toBeGreaterThanOrEqual(0.15)
    expect(oneUp / N).toBeLessThanOrEqual(0.30)
    expect(twoUp / N).toBeGreaterThanOrEqual(0.03)
    expect(twoUp / N).toBeLessThanOrEqual(0.08)
  })

  it('freshman potential grades follow the distribution', () => {
    const rng = createRng(77)
    const counts = { S: 0, A: 0, B: 0, C: 0, D: 0 }
    for (let i = 0; i < 20_000; i++) counts[rollPotentialGrade(rng, FRESHMAN_POTENTIAL)]++
    for (const g of ['S', 'A', 'B', 'C', 'D'] as const) expect(counts[g] / 20_000).toBeCloseTo(FRESHMAN_POTENTIAL[g], 1)
  })
})

describe('randomName', () => {
  it('makes 3-syllable names and never a blocked one', () => {
    const rng = createRng(5)
    for (let i = 0; i < 5000; i++) {
      const n = randomName(rng)
      expect(n).toHaveLength(3)
      expect([618197431, 658639861]).not.toContain(hashString(n))
    }
  })

  it('never spells a well-known real player', () => {
    expect(REAL_NAMES.size).toBe(291)
    const rng = createRng(9)
    for (let i = 0; i < 20_000; i++) expect(REAL_NAMES.has(hashString(randomName(rng)))).toBe(false)
  })
})
