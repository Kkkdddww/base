import { describe, expect, it } from 'vitest'
import { STRENGTH_WEIGHTS } from './constants.ts'
import { makeLineup, makePlayer, type LineupFixture } from './fixtures.ts'
import { findWinningHit, highlightCandidates, pickHighlights, simulateGame, starterInnings, type GameEvent } from './game.ts'
import { createRng } from './rng.ts'
import type { Player } from './types.ts'

/** Strong team plays half its games at home. */
function series(strong: LineupFixture, weak: LineupFixture, n: number, seed: number) {
  const rng = createRng(seed)
  const A = makeLineup(strong, 'a')
  const B = makeLineup(weak, 'b')
  let wins = 0
  let runs = 0
  let pas = 0
  for (let i = 0; i < n; i++) {
    const aHome = i % 2 === 0
    const g = simulateGame(rng, aHome ? A : B, aHome ? B : A, { official: false })
    const aSide = aHome ? 'home' : 'away'
    if (g.winner === aSide) wins++
    runs += g.score[aSide]
    pas += g.events.filter((e) => e.kind === 'pa').length
  }
  return { win: wins / n, runs: runs / n, pa: pas / n }
}

const logit = (p: number) => Math.log(p / (1 - p))

describe('§6.2 verified win table (±2%p)', () => {
  // [strength, win% range from CLAUDE.md, avg runs range]
  it.each([
    [50, [0.49, 0.51], [3.2, 3.6]],
    [55, [0.58, 0.59], [3.7, 4.0]],
    [60, [0.67, 0.69], [4.1, 4.5]],
    [70, [0.81, 0.83], [5.2, 5.7]],
  ] as const)('%s vs 50', (x, [lo, hi], [rlo, rhi]) => {
    const r = series({ all: x }, { all: 50 }, 20_000, x)
    expect(r.win).toBeGreaterThanOrEqual(lo - 0.02)
    expect(r.win).toBeLessThanOrEqual(hi + 0.02)
    expect(r.runs).toBeGreaterThanOrEqual(rlo)
    expect(r.runs).toBeLessThanOrEqual(rhi)
  })

  it('about 80 plate appearances per game', () => {
    const r = series({ all: 50 }, { all: 50 }, 2_000, 1)
    expect(r.pa).toBeGreaterThan(74)
    expect(r.pa).toBeLessThan(86)
  })
})

describe('§6.1 strength weights match the simulation (logit share ±0.05)', () => {
  it('each component +10 contributes its weight', { timeout: 60_000 }, () => {
    const N = 40_000
    const all = logit(series({ all: 60 }, {}, N, 11).win)
    const share = {
      batting: logit(series({ bat: 60 }, {}, N, 12).win) / all,
      starter: logit(series({ sp: 60 }, {}, N, 13).win) / all,
      bullpen: logit(series({ bp: 60 }, {}, N, 14).win) / all,
      defense: logit(series({ def: 60 }, {}, N, 15).win) / all,
    }
    for (const k of Object.keys(share) as (keyof typeof share)[]) {
      expect(Math.abs(share[k] - STRENGTH_WEIGHTS[k]), `${k}: ${share[k].toFixed(3)}`).toBeLessThanOrEqual(0.05)
    }
  })
})

describe('game rules', () => {
  it('is deterministic for a seed', () => {
    const a = simulateGame(createRng(5), makeLineup({}, 'h'), makeLineup({}, 'v'), { official: true })
    const b = simulateGame(createRng(5), makeLineup({}, 'h'), makeLineup({}, 'v'), { official: true })
    expect(a).toEqual(b)
  })

  it('always ends with a winner after at least 9 innings', () => {
    const rng = createRng(2)
    for (let i = 0; i < 500; i++) {
      const g = simulateGame(rng, makeLineup({}, 'h'), makeLineup({}, 'v'), { official: false })
      expect(g.score.home).not.toBe(g.score.away)
      expect(g.innings).toBeGreaterThanOrEqual(9)
    }
  })

  it('starter innings follow stamina: 5 to 8', () => {
    expect(starterInnings(30)).toBe(5)
    expect(starterInnings(50)).toBe(6)
    expect(starterInnings(90)).toBe(8)
    expect(starterInnings(100)).toBe(8)
  })

  it('a weak-armed catcher allows more steals than a strong one', () => {
    const run = (arm: number) => {
      const rng = createRng(9)
      const fast = makeLineup({ all: 50 }, 'f')
      for (const p of fast.batters) p.bat.speed.cur = 85
      const d = makeLineup({ all: 50 }, 'd')
      d.batters.find((p) => p.position === 'C')!.bat.arm.cur = arm
      let caught = 0
      let stolen = 0
      for (let i = 0; i < 400; i++) {
        for (const e of simulateGame(rng, d, fast, { official: false }).events) {
          if (e.kind === 'caughtStealing') caught++
          if (e.kind === 'stolenBase') stolen++
        }
      }
      return caught / (caught + stolen)
    }
    expect(run(85)).toBeGreaterThan(run(30) + 0.15)
  })

  it('strong mental helps in close late innings of official games only', () => {
    const play = (mental: number, official: boolean) => {
      const rng = createRng(21)
      const A = makeLineup({ all: 50 }, 'a')
      for (const p of [...A.batters, A.ace, ...A.bullpen]) p.mental = mental
      let w = 0
      for (let i = 0; i < 8_000; i++) if (simulateGame(rng, A, makeLineup({ all: 50 }, 'b'), { official }).winner === 'home') w++
      return w / 8_000
    }
    expect(play(90, true)).toBeGreaterThan(play(10, true) + 0.03)
    expect(Math.abs(play(90, false) - play(10, false))).toBeLessThan(0.001)
  })
})

describe('winning hit and highlights (§6.3)', () => {
  const pa = (half: 'home' | 'away', batter: string, rbi: number, away: number, home: number): GameEvent => ({
    kind: 'pa', inning: 1, half, batter, pitcher: 'x', result: rbi ? '1B' : 'OUT', runs: rbi, rbi, scoreAfter: { away, home }, clutch: false,
  })

  it('winning hit = the RBI that took the final lead', () => {
    const ev = [pa('away', 'a1', 1, 1, 0), pa('home', 'h1', 2, 1, 2), pa('away', 'a2', 1, 2, 2), pa('home', 'h2', 1, 2, 3)]
    expect(findWinningHit(ev, 'home')).toBe('h2')
    expect(findWinningHit(ev.slice(0, 2), 'home')).toBe('h1')
  })

  it('picks three lines, favors freshmen and converted players, one line per player', () => {
    const rng = createRng(3)
    const home = makeLineup({ all: 65 }, 'h')
    const away = makeLineup({ all: 45 }, 'v')
    const players = new Map<string, Player>()
    for (const p of [...home.batters, home.ace, ...home.bullpen, ...away.batters, away.ace, ...away.bullpen]) {
      p.name = `선수${p.id}`
      p.schoolYear = 2
      players.set(p.id, p)
    }
    home.batters[3].schoolYear = 1
    let found = 0
    for (let i = 0; i < 200; i++) {
      const g = simulateGame(rng, home, away, { official: true })
      const picked = pickHighlights(highlightCandidates(g, 'home', players, '결승'))
      expect(picked.length).toBeLessThanOrEqual(3)
      const ids = picked.map((h) => h.playerId).filter(Boolean)
      expect(new Set(ids).size).toBe(ids.length)
      if (picked.some((h) => h.text.startsWith('1학년'))) found++
      for (const h of picked) expect(h.text).toContain('결승')
    }
    expect(found).toBeGreaterThan(0)
  })

  it('a converted player is tagged', () => {
    const p = makePlayer({ position: 'C' })
    p.conversions.push({ from: 'SS', to: 'C' })
    p.name = '김도윤'
    const g = {
      score: { away: 0, home: 1 }, winner: 'home' as const, innings: 9, batting: {}, pitching: {},
      pitchersUsed: { home: ['sp1', 'sp2'], away: ['x'] }, winningHit: p.id,
      events: [pa('home', p.id, 1, 0, 1)],
    }
    const [h] = pickHighlights(highlightCandidates(g, 'home', new Map([[p.id, p]])))
    expect(h.text).toBe('전향한 김도윤, 1회 결승타')
  })
})
