import { describe, expect, it } from 'vitest'
import { monthAt } from './calendar.ts'
import { makePlayer } from './fixtures.ts'
import { adaptationMonths, applyMonthlyGrowth, baseModifier, changePosition, grownValue, recommendedFocus } from './growth.ts'
import { currentGrade, realization } from './player.ts'
import type { GrowthType, Player, SchoolYear } from './types.ts'

/** effort/mental pairs that give exactly r = 0.9 / 0.7 / 0.5 (§4.6). */
const HIDDEN_FOR_R = {
  0.9: { effort: 100, mental: 100 / 3 },
  0.7: { effort: 50, mental: 50 },
  0.5: { effort: 0, mental: 200 / 3 },
} as const

/** The §5 reference player: every batting stat start 25, cap 80. */
function reference(r: keyof typeof HIDDEN_FOR_R, growthType: GrowthType = 'normal'): Player {
  const p = makePlayer({ position: 'SS', all: 25, bat: {}, ...HIDDEN_FOR_R[r] })
  for (const s of Object.values(p.bat)) s.cap = 80
  p.growthType = growthType
  return p
}

/** Run `ticks` months (max 36) from year-1 March, return contact after ticks 12, 24 and 31. */
function run(p: Player, starter = true, ticks = 31): number[] {
  const marks: number[] = []
  for (let n = 0; n < ticks; n++) {
    const { runYear, month } = monthAt(n)
    p.schoolYear = runYear as SchoolYear
    applyMonthlyGrowth(p, { month, starter })
    if (n + 1 === 12 || n + 1 === 24 || n + 1 === 31) marks.push(p.bat.contact.cur)
  }
  return marks
}

describe('§5 verified growth table (±0.5)', () => {
  it.each([
    [0.9, [56.8, 68.2, 70.8], ['C', 'B', 'A']],
    [0.7, [49.7, 58.6, 60.7], ['D', 'C', 'B']],
    [0.5, [42.7, 49.0, 50.5], ['D', 'D', 'C']],
  ] as const)('r = %s', (r, expected, grades) => {
    const p = reference(r)
    expect(realization(p)).toBeCloseTo(r, 10)
    const got = run(p)
    got.forEach((v, i) => {
      expect(Math.abs(v - expected[i])).toBeLessThanOrEqual(0.5)
      expect(currentGrade(v)).toBe(grades[i])
    })
  })

  it('bench only, r 0.9 → 52.6 / 64.8 / 68.2', () => {
    const got = run(reference(0.9), false)
    ;[52.6, 64.8, 68.2].forEach((e, i) => expect(Math.abs(got[i] - e)).toBeLessThanOrEqual(0.5))
  })

  it.each([
    ['early', [63.1, 70.4, 71.5]],
    ['late', [47.5, 64.8, 70.1]],
  ] as const)('%s type, r 0.9', (type, expected) => {
    const got = run(reference(0.9, type))
    expected.forEach((e, i) => expect(Math.abs(got[i] - e)).toBeLessThanOrEqual(0.5))
  })

  it('never passes the cap', () => {
    const p = reference(0.9)
    p.effort = 100
    p.mental = 100
    run(p, true, 36)
    expect(p.bat.contact.cur).toBeLessThanOrEqual(80)
  })
})

describe('modifiers', () => {
  it('stacks winter, tournament, bench, two-way', () => {
    const p = makePlayer()
    expect(baseModifier(p, { month: 4, starter: true })).toBe(1)
    expect(baseModifier(p, { month: 1, starter: true })).toBeCloseTo(1.3)
    expect(baseModifier(p, { month: 7, starter: false })).toBeCloseTo(0.8 * 0.8)
    p.twoWay = true
    expect(baseModifier(p, { month: 4, starter: true })).toBeCloseTo(0.7)
  })

  it('training focus: chosen ×1.5, others ×0.75', () => {
    const p = makePlayer({ all: 30, bat: {} })
    for (const s of Object.values(p.bat)) s.cap = 80
    const gains = applyMonthlyGrowth(p, { month: 4, starter: true, focus: ['power'] })
    expect(gains.power! / gains.contact!).toBeCloseTo(2, 10)
  })

  it('only the active role grows', () => {
    const p = makePlayer({ all: 30, position: 'P' })
    for (const s of [...Object.values(p.bat), ...Object.values(p.pitch)]) s.cap = 80
    applyMonthlyGrowth(p, { month: 4, starter: true })
    expect(p.pitch.velo.cur).toBeGreaterThan(30)
    expect(p.bat.contact.cur).toBe(30)
  })

  it('grownValue moves 8% of the gap at modifier 1', () => {
    expect(grownValue({ start: 25, cur: 25, cap: 80 }, 1, 1)).toBeCloseTo(25 + 55 * 0.08)
  })
})

describe('position change (§4.5)', () => {
  it('adaptation months by group and season', () => {
    expect(adaptationMonths('SS', '2B', 5)).toBe(2)
    expect(adaptationMonths('SS', 'C', 5)).toBe(3)
    expect(adaptationMonths('SS', 'C', 1)).toBe(2) // winter −1
    expect(adaptationMonths('2B', 'SS', 12)).toBe(1)
    expect(adaptationMonths('RF', 'P', 5)).toBe(4)
    expect(adaptationMonths('SS', 'DH', 5)).toBe(0)
    expect(adaptationMonths('SS', 'SS', 5)).toBe(0)
  })

  it('adaptation ends after its months and restarts on another change', () => {
    const p = makePlayer({ position: 'SS' })
    changePosition(p, 'C', 5)
    expect(p.adaptation).toEqual({ to: 'C', months: 3, elapsed: 0 })
    applyMonthlyGrowth(p, { month: 5, starter: true })
    applyMonthlyGrowth(p, { month: 6, starter: true })
    expect(p.adaptation?.elapsed).toBe(2)
    changePosition(p, 'CF', 7)
    expect(p.adaptation).toEqual({ to: 'CF', months: 3, elapsed: 0 })
    for (const m of [7, 8, 9] as const) applyMonthlyGrowth(p, { month: m, starter: true })
    expect(p.adaptation).toBeNull()
  })
})

describe('recommended training direction', () => {
  it('picks the stats with the most team strength left to gain', () => {
    const b = makePlayer({ position: 'SS', bat: { contact: { start: 20, cur: 20, cap: 80 }, arm: { start: 20, cur: 20, cap: 90 } } })
    expect(recommendedFocus(b)[0]).toBe('contact') // arm has no weight in team strength
    expect(recommendedFocus(b)).not.toContain('arm')
    const p = makePlayer({ position: 'P', pitch: { control: { start: 20, cur: 20, cap: 80 } } })
    expect(recommendedFocus(p)).toEqual(['control'])
  })

  it('is empty when nothing is left to grow', () => {
    expect(recommendedFocus(makePlayer())).toEqual([])
  })
})
