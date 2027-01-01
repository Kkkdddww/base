import { describe, expect, it } from 'vitest'
import { pickByPotential } from '../engine/school.ts'
import { advanceMonth, afterTutorial, chooseFreshmen, newGame, type GameState } from '../engine/season.ts'
import { banners, recapOf, worthOpening } from './report.ts'

function run(seed: number, each: (s: GameState) => void, months = 36) {
  const s = newGame(20261219, seed)
  afterTutorial(s)
  while (s.monthIndex < months && !s.finished) {
    if (s.freshmanCandidates) chooseFreshmen(s, pickByPotential(s.freshmanCandidates))
    advanceMonth(s, undefined, { relays: [], decide: () => ({ tactic: 'auto' }) })
    each(s)
  }
  return s
}

describe('결산 banners and the season recap', () => {
  it('each win is announced once, in the month it came, and every banner says something', { timeout: 30_000 }, () => {
    for (const seed of [1, 2, 3]) {
      const seen: string[] = []
      run(seed, (s) => {
        const list = banners(s, s.reports.slice(-1))
        for (const b of list) expect(b.note).toBeTruthy()
        if (list.length > 0) expect(worthOpening(s.reports.slice(-1))).toBe(true)
        seen.push(...list.map((b) => b.title))
      })
      expect(new Set(seen).size).toBe(seen.length)
      expect(seen).toContain('배지 · 첫 승')
      // An awakening has a scene of its own.
      expect(seen.some((t) => t.includes('각성'))).toBe(false)
    }
  })

  it('a skip over several months reads like the months one by one', { timeout: 30_000 }, () => {
    const one: string[] = []
    const s = run(4, (x) => one.push(...banners(x, x.reports.slice(-1)).map((b) => b.title)), 8)
    const all = banners(s, s.reports).map((b) => b.title)
    for (const t of all) expect(one).toContain(t)
  })

  it('the recap adds up to the reports of that year', { timeout: 30_000 }, () => {
    const s = run(5, () => {}, 24)
    for (const year of [1, 2]) {
      const months = s.reports.filter((r) => r.runYear === year)
      const games = months.flatMap((r) => r.games)
      const r = recapOf(s, year)!
      expect(r.won + r.lost).toBe(games.length)
      expect(r.calls).toHaveLength(games.flatMap((x) => x.showdowns ?? []).length)
      expect(r.to).toBe(months.at(-1)!.summary!.rankAfter)
      expect(r.memos.every((m) => m.state !== 'open')).toBe(true)
    }
    expect(recapOf(s, 1)!.from).toBe(64)
    expect(recapOf(s, 3)).toBeNull()
    expect(worthOpening([s.reports[9]])).toBe(true) // 12월: the recap opens by itself.
  })
})
