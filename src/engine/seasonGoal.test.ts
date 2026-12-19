import { describe, expect, it } from 'vitest'
import { pickByPotential } from './school.ts'
import { advanceMonth, chooseFreshmen, newGame } from './season.ts'
import { seasonGoals } from './seasonGoal.ts'
import { LEAGUE_ROUND_ORDER, roundRobinPairs } from './tournament.ts'

describe('season goals (첫 시즌 보완 1번)', () => {
  it('year 1: the first league win is reported once and stays met', () => {
    let reached = 0
    for (let seed = 1; seed <= 12; seed++) {
      const s = newGame(20261219, seed)
      chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
      expect(seasonGoals(s, 1).map((g) => g.done)).toEqual([false, false])
      const met: string[] = []
      for (let i = 0; i < 12; i++) met.push(...(advanceMonth(s).goalsMet ?? []))
      expect(new Set(met).size).toBe(met.length)
      if (met.includes('주말리그 첫 승')) {
        reached++
        expect(seasonGoals(s, 1)[0].done).toBe(true)
      }
      expect(seasonGoals(s, 2).map((g) => g.text)).toEqual(['전국대회 예선 진출', '전국대회 본선 진출'])
    }
    expect(reached).toBeGreaterThanOrEqual(8)
  })
})

describe('league round order', () => {
  it('is still a full round robin, and the bottom seed meets the others weakest first', () => {
    const met = new Set<string>()
    const bottom: number[] = []
    for (const r of LEAGUE_ROUND_ORDER) {
      for (const [a, b] of roundRobinPairs(8, r)) {
        met.add([a, b].sort().join('-'))
        if (a === 7) bottom.push(b)
        if (b === 7) bottom.push(a)
      }
    }
    expect(met.size).toBe(28)
    expect(bottom[0]).toBe(6)
    expect(bottom[bottom.length - 1]).toBe(0)
  })
})
