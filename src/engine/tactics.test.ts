import { describe, expect, it } from 'vitest'
import { makeLineup } from './fixtures.ts'
import { simulateGame } from './game.ts'
import { createRng } from './rng.ts'
import { knockout, type Entry, type TournamentBook } from './tournament.ts'
import type { School } from './school.ts'
import type { Tactics } from './types.ts'

const play = (t: Tactics | undefined, n: number, seed = 4, speed?: number) => {
  const rng = createRng(seed)
  const out = []
  for (let i = 0; i < n; i++) {
    const A = makeLineup({ sp: 70, bp: 40 }, 'h')
    if (speed) for (const p of A.batters) p.bat.speed.cur = speed
    A.tactics = t
    out.push({ g: simulateGame(rng, A, makeLineup({}, 'v'), { official: true }), A })
  }
  return out
}

describe('tactics (고도화 6단계)', () => {
  it('default tactics are the validated §6 game, draw for draw', () => {
    const a = play(undefined, 200)
    const b = play({ offense: 'swing', pitching: 'normal' }, 200)
    expect(b.map((x) => x.g.score)).toEqual(a.map((x) => x.g.score))
  })

  it('도루 적극 sends runners far more often', () => {
    const steals = (t?: Tactics) => play(t, 300, 4, 75).reduce((n, x) => n + x.g.events.filter((e) => e.kind === 'stolenBase' || e.kind === 'caughtStealing').length, 0)
    expect(steals({ offense: 'running', pitching: 'normal' })).toBeGreaterThan(steals() * 1.5)
  })

  it('번트 작전: only the weakest bats, late, close, nobody out', () => {
    let bunts = 0
    for (const { g } of play({ offense: 'smallBall', pitching: 'normal' }, 300)) {
      for (const e of g.events) {
        if (e.kind !== 'bunt') continue
        bunts++
        expect(e.inning).toBeGreaterThanOrEqual(7)
        expect(e.half).toBe('home')
      }
    }
    expect(bunts).toBeGreaterThan(20)
  })

  it('투수 운용: a long leash keeps a strong starter in, a quick hook takes him out', () => {
    const outs = (t?: Tactics) => play(t, 300).reduce((n, x) => n + (x.g.pitching[x.A.ace.id]?.outs ?? 0), 0) / 300
    const normal = outs()
    expect(outs({ offense: 'swing', pitching: 'long' })).toBeGreaterThan(normal + 2)
    expect(outs({ offense: 'swing', pitching: 'quick' })).toBeLessThan(normal - 2)
  })

  it('에이스 아끼기: the next-best pitcher starts before the semifinal', () => {
    const entry = (i: number, save: boolean): Entry => ({
      school: { id: `s${i}`, name: `s${i}`, isUser: false } as School,
      lineup: makeLineup({}, `t${i}`),
      saveAce: save,
    })
    const bracket = Array.from({ length: 8 }, (_, i) => entry(i, i === 0))
    const book: TournamentBook = { points: {}, userGames: [], userHighlights: [] }
    knockout(createRng(1), book, 'qualifier', bracket, '예선')
    const f = bracket[0].fatigue ?? {}
    // The saved ace took no first-round innings; the substitute did.
    expect(f[bracket[0].lineup.bullpen[0].id] ?? 0).toBeGreaterThan(0)
  })
})
