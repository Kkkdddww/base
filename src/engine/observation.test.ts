import { describe, expect, it } from 'vitest'
import { OBSERVATION } from './constants.ts'
import { talentView, type DiscoveryBook } from './discovery.ts'
import { makeLineup, makePlayer } from './fixtures.ts'
import type { GameEvent } from './game.ts'
import { canObserve, gameEvidence, newObservation, observe, refreshObservation, type ObservationContext } from './observation.ts'
import { advanceMonth, chooseFreshmen, newGame, observePlayer, userSchool } from './season.ts'
import { pickByPotential } from './school.ts'
import type { TalentId } from './talent.ts'
import type { Player } from './types.ts'

const ctx = (book: DiscoveryBook = {}): ObservationContext => ({
  book, obs: newObservation(0, 1), runSeed: 7, monthIndex: 0, runYear: 1, month: 3,
})
const withTalent = (id: TalentId, o: Parameters<typeof makePlayer>[0] = {}, pid = 'w'): Player => {
  const p = makePlayer(o)
  p.id = pid
  p.name = '관찰대상'
  p.talents = [{ id, difficulty: 1, level: 1, train: 0 }]
  return p
}
const progress = (c: ObservationContext, p: Player) => c.book[p.id]?.leads.find((l) => l.talent === 0)?.progress ?? 0

describe('observation points', () => {
  it('costs points, one look of each kind per player per month, refilled monthly', () => {
    const c = ctx()
    const p = withTalent('fireball', { position: 'P' })
    observe(c, p, 'training')
    expect(c.obs.points).toBe(OBSERVATION.pointsPerMonth - 1)
    expect(canObserve(c.obs, p.id, 'training')).toBe(false)
    observe(c, p, 'analysis')
    expect(c.obs.points).toBe(OBSERVATION.pointsPerMonth - 3)
    while (c.obs.points > 0) observe(c, withTalent('range', {}, `x${c.obs.points}`), 'training')
    expect(() => observe(c, withTalent('range', {}, 'last'), 'training')).toThrow()
    refreshObservation(c.obs, 1, 1)
    expect(c.obs.points).toBe(OBSERVATION.pointsPerMonth)
    expect(canObserve(c.obs, p.id, 'training')).toBe(true)
  })

  it('looking at the same player again counts less within a school year', () => {
    const c = ctx()
    const p = withTalent('range', { position: 'SS' })
    p.talents![0].difficulty = 3
    observe(c, p, 'training')
    const first = progress(c, p)
    refreshObservation(c.obs, 1, 1)
    observe(c, p, 'training')
    const second = progress(c, p) - first
    expect(second).toBeLessThan(first * 0.95)
  })
})

describe('evidence follows what the player actually does', () => {
  it('watching a pitcher finds pitching talents; a fielder hides 강속구 until he is put on the mound', () => {
    const c = ctx()
    const pitcher = withTalent('fireball', { position: 'P' }, 'a')
    observe(c, pitcher, 'training')
    expect(progress(c, pitcher)).toBeGreaterThan(0)

    const fielder = withTalent('fireball', { position: 'RF' }, 'b')
    refreshObservation(c.obs, 1, 1)
    observe(c, fielder, 'training')
    observe(c, fielder, 'analysis')
    // From outside its role it only grows to a hint that says where to look.
    const hinted = talentView(c.book, fielder).leads[0]
    expect(hinted?.stage ?? 0).toBeLessThanOrEqual(1)
    if (hinted) expect(hinted.title).toContain('마운드')
    const before = progress(c, fielder)
    refreshObservation(c.obs, 2, 1)
    observe(c, fielder, 'positionTest', 'P')
    expect(progress(c, fielder)).toBeGreaterThan(before + 1)
  })

  it('포수 리드 shows only behind the plate', () => {
    const c = ctx()
    const p = withTalent('catcherLead', { position: '3B' })
    observe(c, p, 'training')
    observe(c, p, 'positionTest', 'SS')
    expect(talentView(c.book, p).leads[0]?.stage ?? 0).toBeLessThanOrEqual(1)
    const before = progress(c, p)
    refreshObservation(c.obs, 1, 1)
    observe(c, p, 'positionTest', 'C')
    expect(progress(c, p)).toBeGreaterThan(before + 1)
  })

  it('a player without talents still gives a plain fact every look', () => {
    const c = ctx()
    const p = makePlayer({ position: 'CF' })
    p.id = 'plain'
    p.talents = []
    const r = observe(c, p, 'training')
    expect(r.lines.length).toBeGreaterThan(0)
    expect(c.obs.revealed).toContain('plain') // other-position potential seen without the ad
    refreshObservation(c.obs, 1, 1)
    observe(c, p, 'training')
    expect(c.obs.facts.plain.length).toBe(2)
  })
})

describe('no leaks', () => {
  it('a look that moves hidden progress reads the same as a look at a player with nothing', () => {
    const c = ctx()
    const talented = withTalent('range', { position: 'SS' }, 'h1')
    talented.talents![0].difficulty = 3
    const plain = makePlayer({ position: 'SS' })
    plain.id = 'h2'
    plain.name = '관찰대상'
    plain.talents = []
    const a = observe(c, talented, 'training')
    expect(progress(c, talented)).toBeGreaterThan(0)
    expect(talentView(c.book, talented).leads).toEqual([]) // still stage 0
    const b = observe(c, plain, 'training')
    expect(a.lines[0]).toBe(b.lines[0])
  })
})

describe('game observation (free) and proof', () => {
  const pa = (batter: string, result: 'BB' | '1B' | 'OUT', clutch: boolean): GameEvent => ({
    kind: 'pa', inning: clutch ? 8 : 2, half: 'home', batter, pitcher: 'opp', result, runs: 0, rbi: 0, scoreAfter: { away: 0, home: 0 }, clutch,
  })

  it('클러치 evidence comes only from close late at-bats, and proof needs a confirmed talent', () => {
    const c = ctx()
    const p = withTalent('clutch', { position: 'LF' }, 'cl')
    const lineup = makeLineup()
    const quiet = [{ events: [pa('cl', '1B', false), pa('cl', 'OUT', false)], ourHalf: 'home' as const }]
    gameEvidence(c, [p], lineup, quiet)
    expect(progress(c, p)).toBe(0)

    const tense = [{ events: [pa('cl', '1B', true), pa('cl', 'OUT', true), pa('cl', '1B', true)], ourHalf: 'home' as const }]
    for (let i = 0; i < 4; i++) gameEvidence(c, [p], lineup, tense)
    const v = talentView(c.book, p).leads[0]
    expect(v.stage).toBe(4) // confirmed, then proven by a clutch hit
    expect(v.notes.some((n) => n.includes('실전 검증'))).toBe(true)
  })
})

describe('season integration', () => {
  it('the turn guard refuses a second advance of the same month', () => {
    const s = newGame(20261217, 3)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    const m = s.monthIndex
    advanceMonth(s, m)
    expect(() => advanceMonth(s, m)).toThrow()
  })

  it('a manager who watches finds talents on his roster over three years', () => {
    const s = newGame(20261217, 11)
    let found = 0
    while (!s.finished) {
      if (s.freshmanCandidates) chooseFreshmen(s, pickByPotential(s.freshmanCandidates))
      // Follow open leads with an analysis, otherwise watch the least-watched players.
      const open = (id: string) => (s.discovery[id]?.leads ?? []).some((l) => !l.closed && l.stage >= 1 && l.stage < 3)
      const players = [...userSchool(s).players].sort((a, b) => Number(open(b.id)) - Number(open(a.id)) || (s.observation.looks[a.id] ?? 0) - (s.observation.looks[b.id] ?? 0))
      for (const p of players) {
        if (s.observation.points >= 2 && open(p.id) && !s.observation.done.includes(`${p.id}:analysis`)) observePlayer(s, p.id, 'analysis')
        else if (s.observation.points >= 1 && !s.observation.done.includes(`${p.id}:training`)) observePlayer(s, p.id, 'training')
      }
      advanceMonth(s)
    }
    for (const p of [...userSchool(s).players, ...s.alumni]) {
      found += talentView(s.discovery, p).leads.filter((l) => l.stage >= 3).length
    }
    expect(found).toBeGreaterThanOrEqual(3)
  })
})
