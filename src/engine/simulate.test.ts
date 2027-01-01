import { describe, expect, it } from 'vitest'
import { simulateSeason, tableOf, type Policy } from './simulate.ts'

const first = (policy: Policy, n: number, ads = false) => Array.from({ length: n }, (_, i) => simulateSeason({ seed: i + 1, policy, ads, years: 1 }))

describe('simulateSeason (v2.3 §4.5)', () => {
  it('is the same run for the same seed and policy', { timeout: 30_000 }, () => {
    for (const policy of ['auto', 'smart', 'random'] as const) expect(simulateSeason({ seed: 5, policy, years: 1 })).toEqual(simulateSeason({ seed: 5, policy, years: 1 }))
  })

  // The targets of §4.5 that a small sample can hold. The full table: simulateTable() in the console.
  it('year 1 keeps its promises: a first win, a first right guess, 8~12 showdowns', { timeout: 60_000 }, () => {
    const runs = [...first('auto', 20), ...first('smart', 20)]
    expect(runs.every((r) => r.tutorialHit && r.awakenings[0] >= 1)).toBe(true)
    expect(runs.filter((r) => r.wins[0] >= 1).length).toBeGreaterThanOrEqual(38)
    const each = runs.reduce((a, r) => a + r.showdowns[0], 0) / runs.length
    expect(each).toBeGreaterThan(7)
    expect(each).toBeLessThan(12)
    const table = tableOf(runs)
    expect(Object.keys(table['1년차 첫 승'])).toEqual(['기준', 'auto', 'smart'])
    expect(table['판'].auto).toBe('20')
  })

  it('runs on when a player has no position left to test', { timeout: 30_000 }, () => {
    expect(simulateSeason({ seed: 8, policy: 'random', ads: true }).rank[2]).toBeGreaterThan(0)
  })

  it('a policy pins and tests no more than a month allows', { timeout: 30_000 }, () => {
    for (const r of first('random', 4)) expect(r.memos.of).toBeLessThanOrEqual(12)
    for (const r of first('random', 4, true)) expect(r.memos.of).toBeLessThanOrEqual(24)
  })
})
