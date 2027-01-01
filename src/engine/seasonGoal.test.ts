import { describe, expect, it } from 'vitest'
import { pickByPotential } from './school.ts'
import { advanceMonth, afterTutorial, chooseFreshmen, currentMonth, newGame, userSchool } from './season.ts'
import { badges, checkSeasonGoals, seasonGoals, type GoalMet } from './seasonGoal.ts'
import { LEAGUE_ROUND_ORDER, roundRobinPairs } from './tournament.ts'

describe('season goals (v2.3 §4.4)', () => {
  it('year 1: three league wins and one awakening, each met once, then the badge and 명예 200', () => {
    let complete = 0
    for (let seed = 1; seed <= 12; seed++) {
      const s = newGame(20261219, seed)
      afterTutorial(s)
      chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
      expect(seasonGoals(s, 1)).toEqual([
        { id: 'league3', text: '주말리그 3승', need: 3, done: false, now: 0 },
        { id: 'awaken', text: '숨은 재능 1명 각성', need: 1, done: false, now: 0 },
      ])
      const met: GoalMet[] = []
      let earned = s.honor
      for (let i = 0; i < 12; i++) {
        const r = advanceMonth(s)
        const now = r.goalsMet!.filter((x) => x.text !== '주연 2명 각성')
        met.push(...now)
        earned += now.reduce((sum, x) => sum + (x.honor ?? 0), 0) + r.memos!.filter((v) => v.hit).length * 30
        // His card turns gold as May opens: the goal counts from that moment, in the same report.
        if (r.month === 4) expect(now.map((x) => x.id)).toContain('awaken')
        const wins = s.league?.find((g) => g.schoolIds.includes('user'))?.wins.user ?? 0
        expect(seasonGoals(s, 1)[0]).toMatchObject({ done: wins >= 3, now: Math.min(3, wins) })
      }
      expect(s.honor).toBe(earned)
      expect(new Set(met.map((x) => x.id)).size).toBe(met.length)
      const both = met.length === 2
      expect(met.reduce((sum, x) => sum + (x.honor ?? 0), 0)).toBe(both ? 200 : 0)
      expect(badges(s).find((b) => b.id === 'year1')!.when !== null).toBe(both)
      if (both) complete++
    }
    expect(complete).toBeGreaterThanOrEqual(6)
  })

  it('later years ask for more', () => {
    const s = newGame(20261219, 1)
    expect(seasonGoals(s, 2).map((g) => g.text)).toEqual(['전국대회 본선 진출', '주연 2명 각성'])
    expect(seasonGoals(s, 3).map((g) => g.text)).toEqual(['전국 8강', '전국 4강', '전국 우승'])
    s.bestResult[3] = '6|전국대회 본선 4강'
    expect(checkSeasonGoals(s, 3).map((x) => x.id)).toEqual(['national', 'last4'])
    s.bestResult[2] = '4|전국대회 본선 진출'
    for (const p of userSchool(s).players.slice(0, 2)) p.awakened = { monthIndex: 13, from: 'D', to: 'C' }
    expect(checkSeasonGoals(s, 2)).toEqual([{ id: 'national', text: '전국대회 본선 진출' }, { id: 'awaken', text: '주연 2명 각성', honor: 400 }])
    expect(checkSeasonGoals(s, 2)).toEqual([])
  })

  it('a gold card that graduates in September still counts that year, and not the next', () => {
    const s = newGame(20261219, 4)
    afterTutorial(s)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    const gold = () => seasonGoals(s, currentMonth(s).runYear).find((g) => g.id === 'awaken')!.now
    while (s.monthIndex < 12) advanceMonth(s)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    const team = userSchool(s).players
    for (const p of team) delete p.awakened
    expect(gold()).toBe(0) // 백도현's gold card left last September
    const senior = team.find((p) => p.schoolYear === 3)!
    senior.awakened = { monthIndex: 11, from: 'D', to: 'C' }
    const seen: number[] = []
    for (; currentMonth(s).runYear === 2; advanceMonth(s)) {
      // Only his card counts here: anyone else who turns gold on the way is set back.
      for (const p of userSchool(s).players) if (p.id !== senior.id) delete p.awakened
      seen.push(gold())
    }
    expect(userSchool(s).players.some((p) => p.id === senior.id)).toBe(false)
    expect(seen).toEqual(Array(12).fill(1))
  })
})

describe('badges', () => {
  it('the tutorial opens with a find, and every first carries the month it came in', () => {
    const s = newGame(20261219, 3)
    expect(badges(s).every((b) => b.when === null)).toBe(true)
    afterTutorial(s)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    const when = () => Object.fromEntries(badges(s).map((b) => [b.id, b.when]))
    expect(when()).toMatchObject({ find: 0, win: null, hit: null, awaken: null })
    for (let i = 0; i < 5; i++) advanceMonth(s)
    const firstWin = s.reports.findIndex((r) => r.games.some((g) => g.won))
    // 백도현's awakening: the guess from the tutorial comes true as May opens.
    expect(when()).toMatchObject({ find: 0, win: firstWin < 0 ? null : firstWin, hit: 2, awaken: 2 })
    const june = s.reports[3].results.find((r) => r.tournament === 'qualifier')!.result
    expect(when().semi).toBe(['semifinal', 'runner_up', 'champion'].includes(june) ? 3 : null)
    expect(when().national).toBe(['runner_up', 'champion'].includes(june) ? 3 : null)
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
