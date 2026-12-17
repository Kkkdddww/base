import { describe, expect, it } from 'vitest'
import { makeLineup } from './fixtures.ts'
import { simulateGame } from './game.ts'
import { createRng } from './rng.ts'
import { pickByPotential } from './school.ts'
import { advanceMonth, chooseFreshmen, newGame, userSchool, type MonthReport } from './season.ts'
import { addGame, battingRates, decisions, emptyTotals, era, gameLines, innings, rate3 } from './stats.ts'

describe('game records (선수 기록)', () => {
  it('lines add up to the box score: hits, runs, outs, one win and one loss', () => {
    const rng = createRng(3)
    for (let i = 0; i < 300; i++) {
      const g = simulateGame(rng, makeLineup({}, 'h'), makeLineup({}, 'v'), { official: true })
      for (const side of ['home', 'away'] as const) {
        const lines = Object.values(gameLines(g, side))
        const t = emptyTotals()
        addGame(t, g, side)
        expect(lines.reduce((a, l) => a + l.pa, 0)).toBe(t.pa)
        expect(lines.reduce((a, l) => a + l.h, 0)).toBe(t.h)
        expect(lines.reduce((a, l) => a + l.outs, 0)).toBe(t.outs)
        expect(lines.reduce((a, l) => a + l.gs, 0)).toBe(1)
        // Runs allowed by this side's pitchers = the other side's score.
        expect(lines.reduce((a, l) => a + l.r, 0)).toBe(g.score[side === 'home' ? 'away' : 'home'])
      }
      const d = decisions(g)
      expect(d.win).not.toBeNull()
      expect(d.loss).not.toBeNull()
      expect(g.pitchersUsed[d.side]).toContain(d.win)
    }
  })

  it('rates and formats', () => {
    const r = battingRates({ pa: 10, ab: 8, h: 3, xbh: 1, hr: 1, bb: 2 })
    expect(r.avg).toBeCloseTo(0.375)
    expect(r.obp).toBeCloseTo(0.5)
    expect(r.slg).toBeCloseTo(7 / 8) // 1B + 2B×2 + HR×4
    expect(rate3(0.3125)).toBe('.313')
    expect(era(3, 27)).toBe(3)
    expect(innings(20)).toBe('6 2/3')
  })
})

describe('month summary (월간 결산)', () => {
  const s = newGame(20261216, 4242)
  chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
  const reports: MonthReport[] = []
  while (s.monthIndex < 12) reports.push(advanceMonth(s))

  it('tournament months have our games and a national average; quiet months have growth only', () => {
    const april = reports[1]
    expect(april.summary!.team!.games).toBeGreaterThan(0)
    expect(april.summary!.national!.games).toBeGreaterThan(100)
    const nat = battingRates(april.summary!.national!)
    expect(nat.avg).toBeGreaterThan(0.2)
    expect(nat.avg).toBeLessThan(0.35)
    const august = reports[5]
    expect(august.summary!.team).toBeNull()
    expect(august.summary!.growth.length).toBe(6)
  })

  it('players keep their year records, matching the months', () => {
    const user = userSchool(s)
    const year1 = user.players.concat(s.alumni).reduce((a, p) => a + (p.stats?.[1]?.pa ?? 0), 0)
    const months = reports.reduce((a, r) => a + (r.summary?.team?.pa ?? 0), 0)
    expect(year1).toBe(months)
    const wins = user.players.concat(s.alumni).reduce((a, p) => a + (p.stats?.[1]?.w ?? 0), 0)
    expect(wins).toBe(reports.reduce((a, r) => a + (r.summary?.team?.wins ?? 0), 0))
  })
})
