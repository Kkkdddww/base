import { describe, expect, it } from 'vitest'
import { makePlayer } from './fixtures.ts'
import { applyMonthlyGrowth } from './growth.ts'
import { isRegular, monthShare, playOf, settlePlayingTime } from './playtime.ts'
import { pickByPotential } from './school.ts'
import { advanceMonth, chooseFreshmen, currentMonth, lineupFor, newGame, userSchool, type GameState } from './season.ts'

describe('playing time (밸런스 개선 1)', () => {
  it('hitters by plate appearances, pitchers by outs, each on its own scale', () => {
    const b = makePlayer({ position: 'SS' })
    b.career.monthPa = 14
    expect(monthShare(b, 4)).toBe(1) // 3.5 PA a game = a regular
    const p = makePlayer({ position: 'P' })
    p.career.monthOuts = 12
    expect(monthShare(p, 4)).toBeCloseTo(0.5) // 2 outs a game of 6
    p.career.monthPa = 99 // a pitcher's batting doesn't count for him
    expect(monthShare(p, 4)).toBeCloseTo(0.5)
  })

  it('one appearance earns almost nothing; a month without games keeps the last value', () => {
    const p = makePlayer({ position: 'SS' })
    p.career.play = 0
    p.career.monthPa = 1
    settlePlayingTime([p], 4)
    expect(playOf(p)).toBeLessThan(0.06)
    expect(isRegular(p)).toBe(false)
    p.career.play = 0.9
    settlePlayingTime([p], 0)
    expect(playOf(p)).toBe(0.9)
    expect(p.career.monthPa).toBeUndefined()
  })

  it('growth runs from bench (×0.8) to regular (×1.0) with playing time', () => {
    const grow = (play: number) => {
      const p = makePlayer({ position: 'SS' })
      p.bat.contact = { start: 30, cur: 30, cap: 80 }
      return applyMonthlyGrowth(p, { month: 5, starter: false, play }).contact!
    }
    expect(grow(0) / grow(1)).toBeCloseTo(0.8)
    expect(grow(0.5) / grow(1)).toBeCloseTo(0.9)
  })

  it('pinning a prospect in a month without games changes nothing (the old exploit)', () => {
    const s = newGame(20261217, 31)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    while (currentMonth(s).month !== 8) advanceMonth(s) // August: no games
    const clone = JSON.parse(JSON.stringify(s)) as GameState
    const starters = new Set(lineupFor(s, userSchool(s)).batters.map((p) => p.id))
    const prospect = userSchool(s).players.find((p) => p.position !== 'P' && !starters.has(p.id))!
    clone.pinnedStarters = [prospect.id]
    advanceMonth(s)
    advanceMonth(clone)
    const a = userSchool(s).players.find((p) => p.id === prospect.id)!
    const b = userSchool(clone).players.find((p) => p.id === prospect.id)!
    expect(b.bat.contact.cur).toBe(a.bat.contact.cur)
    expect(b.career.play).toBe(a.career.play)
  })

  it('players who sat through the league play little; regulars play fully', () => {
    const s = newGame(20261217, 32)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    advanceMonth(s) // March, no games
    const starters = new Set(lineupFor(s, userSchool(s)).batters.map((p) => p.id))
    advanceMonth(s) // April, league
    for (const p of userSchool(s).players) {
      if (p.position === 'P') continue
      if (starters.has(p.id)) expect(playOf(p)).toBe(1)
      else expect(playOf(p)).toBeLessThan(0.15)
    }
  })
})
