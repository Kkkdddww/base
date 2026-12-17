import { describe, expect, it } from 'vitest'
import { AI_SCOUTING, DISCOVERY, TALENT } from './constants.ts'
import { addEvidence, knownTalents, needed, noteLooked, proveTalent, talentView, type DiscoveryBook } from './discovery.ts'
import { makeLineup, makePlayer } from './fixtures.ts'
import { simulateGame } from './game.ts'
import { generatePlayer } from './player.ts'
import { createRng } from './rng.ts'
import { dailyCandidates } from './school.ts'
import {
  aiEvaluate, aiKnows, catcherLeadBonus, clutchFactor, fatigueGain, fireballK, rangeBonus, releaseHitShift, rollTalents, TALENTS, type TalentId,
} from './talent.ts'
import type { Lineup, Player } from './types.ts'

describe('talent generation', () => {
  it('about 35% have one talent, 5% two, the rest none', () => {
    const rng = createRng(1)
    const n = 10_000
    const counts = [0, 0, 0]
    for (let i = 0; i < n; i++) {
      const p = generatePlayer(rng, { schoolYear: 1, role: i % 3 === 0 ? 'P' : 'SS', potential: 60, current: 30 })
      counts[p.talents!.length]++
    }
    expect(counts[1] / n).toBeGreaterThan(TALENT.oneChance - 0.03)
    expect(counts[1] / n).toBeLessThan(TALENT.oneChance + 0.03)
    expect(counts[2] / n).toBeGreaterThan(TALENT.twoChance - 0.015)
    expect(counts[2] / n).toBeLessThan(TALENT.twoChance + 0.015)
  })

  it('pitcher talents only for pitchers, batter talents only for fielders', () => {
    for (let i = 0; i < 2000; i++) {
      for (const t of rollTalents(`x${i}`, 'P')) expect(TALENTS[t.id].role).not.toBe('bat')
      for (const t of rollTalents(`y${i}`, 'CF')) expect(TALENTS[t.id].role).not.toBe('P')
    }
  })

  it('is seeded by the player id: same freshmen, same talents for everyone', () => {
    const a = dailyCandidates(20261217)
    const b = dailyCandidates(20261217)
    expect(a.map((p) => p.talents)).toEqual(b.map((p) => p.talents))
    expect(rollTalents('p123', 'P')).toEqual(rollTalents('p123', 'P'))
  })
})

/** Team A (one talented player) vs identical team B, official games. */
function winRate(give: (l: Lineup) => void, n = 30_000): number {
  const A = makeLineup({ bp: 40 }, 'a')
  const B = makeLineup({ bp: 40 }, 'b')
  give(A)
  const rng = createRng(99)
  let w = 0
  for (let i = 0; i < n; i++) {
    const home = i % 2 === 0
    const g = simulateGame(rng, home ? A : B, home ? B : A, { official: true })
    if (g.winner === (home ? 'home' : 'away')) w++
  }
  return w / n
}
const talent = (id: TalentId, level: 1 | 2 | 3 = 1) => [{ id, difficulty: 1 as const, level, train: 0 }]

describe('talents are conditional and change decisions (재능 설계 2판)', () => {
  const base = winRate(() => {})

  it('강속구 pays off only at or above the velocity threshold', () => {
    const slow = makePlayer({ position: 'P', pitch: { velo: TALENT.effect.fireballThreshold - 5 } })
    const fast = makePlayer({ position: 'P', pitch: { velo: TALENT.effect.fireballThreshold } })
    slow.talents = talent('fireball')
    fast.talents = talent('fireball')
    expect(fireballK(fast)).toBeCloseTo(TALENT.effect.fireballK)
    expect(fireballK(slow)).toBeLessThan(fireballK(fast) / 3)
    // A fielder can be born with it: it only shows when he pitches.
    const pool = Array.from({ length: 3000 }, (_, i) => rollTalents(`f${i}`, 'RF')).flat()
    expect(pool.some((t) => t.id === 'fireball')).toBe(true)
  })

  it('독특한 릴리스 works the first time through the order only', () => {
    const p = makePlayer({ position: 'P' })
    p.talents = talent('release')
    expect(releaseHitShift(p, 0)).toBeLessThan(0)
    expect(releaseHitShift(p, 8)).toBeLessThan(0)
    expect(releaseHitShift(p, 9)).toBe(0)
  })

  it('광역 수비 is worth most at short and center, least at first', () => {
    const at = (pos: Player['position']) => {
      const p = makePlayer({ position: pos })
      p.talents = talent('range')
      return rangeBonus([p])
    }
    expect(at('SS')).toBeGreaterThan(at('3B'))
    expect(at('CF')).toBeGreaterThan(at('1B') * 3)
  })

  it('포수 리드 grows with the battery and helps wild pitchers most', () => {
    const c = makePlayer({ position: 'C' })
    c.talents = talent('catcherLead')
    const wild = makePlayer({ position: 'P', pitch: { control: 35 } })
    wild.id = 'wild'
    const sharp = makePlayer({ position: 'P', pitch: { control: 70 } })
    sharp.id = 'sharp'
    const fresh = catcherLeadBonus(c, wild)
    c.battery = { wild: 6 }
    expect(catcherLeadBonus(c, wild)).toBeGreaterThan(fresh * 1.5)
    expect(catcherLeadBonus(c, wild)).toBeGreaterThan(catcherLeadBonus(c, sharp))
    const notCatching = makePlayer({ position: '1B' })
    notCatching.talents = talent('catcherLead')
    expect(catcherLeadBonus(notCatching, wild)).toBe(0)
  })

  it('mastery multiplies the effect (Lv1 → Lv3)', () => {
    const p = makePlayer({ position: 'P', pitch: { velo: 70 } })
    p.talents = talent('fireball', 3)
    expect(fireballK(p)).toBeCloseTo(TALENT.effect.fireballK * TALENT.levelMult[2])
  })

  it.each([
    ['fireball (fast ace)', (l: Lineup) => { l.ace.pitch.velo.cur = 65; l.ace.talents = talent('fireball') }, (l: Lineup) => { l.ace.pitch.velo.cur = 65 }],
    ['release', (l: Lineup) => { l.ace.talents = talent('release') }, () => {}],
    ['batEye', (l: Lineup) => { for (const p of l.batters.slice(0, 3)) p.talents = talent('batEye') }, () => {}],
  ] as const)('%s raises the win rate', (_id, give, same) => {
    const ref = same.length ? winRate((l) => same(l)) : base
    expect(winRate((l) => { same(l); give(l) })).toBeGreaterThan(ref + 0.008)
  })

  it('a named closer takes the 9th of close games', () => {
    const withCloser = (heart: boolean) => (l: Lineup) => {
      const c = l.bullpen.pop()!
      if (heart) c.talents = talent('bigHeart', 2)
      l.closer = c
    }
    const A = makeLineup({ bp: 40 }, 'a')
    withCloser(true)(A)
    const g = Array.from({ length: 200 }, (_, i) => simulateGame(createRng(i), A, makeLineup({ bp: 40 }, 'b'), { official: true }))
    const saves = g.filter((x) => x.events.some((e) => e.kind === 'closer'))
    expect(saves.length).toBeGreaterThan(10)
    for (const x of saves) {
      const e = x.events.find((ev) => ev.kind === 'closer')!
      expect(e.inning).toBeGreaterThanOrEqual(9)
    }
  })

  it('pinch hitter comes in at a close late at-bat, official games only', () => {
    const A = makeLineup({}, 'a')
    const ph = makePlayer({ position: 'LF' })
    ph.id = 'ph'
    ph.talents = talent('clutch')
    A.pinchHitter = ph
    const used = (official: boolean) => Array.from({ length: 300 }, (_, i) => simulateGame(createRng(i), A, makeLineup({}, 'b'), { official }))
      .filter((g) => g.events.some((e) => e.kind === 'pinchHit')).length
    expect(used(true)).toBeGreaterThan(30)
    expect(used(false)).toBe(0)
  })

  it('tournament fatigue shortens the ace; 고무팔 takes less of it', () => {
    const tired = makeLineup({}, 'a')
    tired.aceFatigue = 1
    const outs = (l: Lineup) => simulateGame(createRng(3), l, makeLineup({}, 'b'), { official: true }).pitching['asp'].outs
    expect(outs(tired)).toBeLessThan(outs(makeLineup({}, 'a')))
    const rubber = makePlayer({ position: 'P' })
    rubber.talents = talent('rubberArm')
    expect(fatigueGain(rubber)).toBeLessThan(0.6)
    expect(fatigueGain(makePlayer({ position: 'P' }))).toBe(1)
  })

  it('talentless games are unchanged (validated §6 tables stay valid)', () => {
    const A = makeLineup({}, 'a')
    const B = makeLineup({}, 'b')
    const r1 = simulateGame(createRng(5), A, B, { official: true })
    for (const p of [...A.batters, A.ace, ...A.bullpen]) p.talents = []
    const r2 = simulateGame(createRng(5), A, B, { official: true })
    expect(r2.score).toEqual(r1.score)
  })

  it('강심장 never plays weaker than strong; 클러치 adds to the swing', () => {
    const weak = makePlayer({ mental: 20 })
    weak.talents = talent('bigHeart')
    expect(clutchFactor(weak, 0.9, true)).toBeCloseTo(1 + TALENT.effect.bigHeart)
    const c = makePlayer()
    c.talents = talent('clutch')
    expect(clutchFactor(c, 1, true)).toBeCloseTo(1 + TALENT.effect.clutch)
    expect(clutchFactor(c, 1, false)).toBe(1)
  })

  it('AI schools recognize talents in yearly evaluations, harder ones and role-locked ones later', () => {
    let easy = 0
    let hard = 0
    let locked = 0
    for (let i = 0; i < 2000; i++) {
      const a = makePlayer({ position: 'P' })
      a.id = `e${i}`
      a.talents = [{ id: 'fireball', difficulty: 1, level: 1, train: 0 }]
      aiEvaluate(a, 'mid', 1)
      if (aiKnows(a).length) easy++
      const b = makePlayer({ position: 'P' })
      b.id = `h${i}`
      b.talents = [{ id: 'bigHeart', difficulty: 3, level: 1, train: 0 }]
      aiEvaluate(b, 'mid', 1)
      if (aiKnows(b).length) hard++
      const c = makePlayer({ position: 'RF' })
      c.id = `l${i}`
      c.talents = [{ id: 'fireball', difficulty: 1, level: 1, train: 0 }]
      aiEvaluate(c, 'mid', 1)
      if (aiKnows(c).length) locked++
    }
    expect(easy / 2000).toBeCloseTo(AI_SCOUTING.base.mid, 1)
    expect(hard).toBeLessThan(easy * 0.75)
    expect(locked).toBeLessThan(easy * 0.4)
    // Known stays known; a fresh player knows nothing.
    const p = makePlayer()
    p.talents = [{ id: 'clutch', difficulty: 1, level: 1, train: 0 }]
    expect(aiKnows(p)).toEqual([])
    for (let y = 1; y < 30 && !aiKnows(p).length; y++) aiEvaluate(p, 'elite', y)
    expect(aiKnows(p)).toEqual(['clutch'])
    aiEvaluate(p, 'elite', 99)
    expect(aiKnows(p)).toEqual(['clutch'])
  })
})

describe('discovery stages (truth and knowledge kept apart)', () => {
  const player = (): Player => {
    const p = makePlayer({ position: 'P' })
    p.id = 'd1'
    p.name = '관찰'
    p.talents = [{ id: 'fireball', difficulty: 2, level: 1, train: 0 }]
    return p
  }

  it('moves 미발견 → 이상 징후 → 추정 → 발견 → 실전 검증', () => {
    const book: DiscoveryBook = {}
    const p = player()
    const need = needed(2)
    expect(talentView(book, p).leads).toEqual([])

    addEvidence(book, p, 0, need * DISCOVERY.anomalyAt * 0.5)
    expect(talentView(book, p).leads).toEqual([]) // stage 0 is invisible

    const c1 = addEvidence(book, p, 0, need * DISCOVERY.anomalyAt)
    expect(c1?.stage).toBe(1)
    const v1 = talentView(book, p).leads[0]
    expect(v1.stage).toBe(1)
    expect(v1.talentId).toBeNull()
    expect(JSON.stringify(v1)).not.toContain('강속구') // no name at stage 1

    const c2 = addEvidence(book, p, 0, need * DISCOVERY.suspectAt)
    expect(c2?.stage).toBe(2)
    const v2 = talentView(book, p).leads[0]
    expect(v2.title).toContain('강속구')
    expect(v2.title).toContain('또는') // one of two candidates
    expect(knownTalents(book, p)).toEqual([])

    const c3 = addEvidence(book, p, 0, need)
    expect(c3?.stage).toBe(3)
    expect(talentView(book, p).leads[0].title).toBe('강속구')
    expect(knownTalents(book, p)).toEqual(['fireball'])

    expect(proveTalent(book, p, 0, 10, 'note')?.stage).toBe(4)
    expect(talentView(book, p).leads[0].stageLabel).toBe('실전 검증')
  })

  it('false leads are rare, at most one per player per school year, and close as a coincidence', () => {
    let opened = 0
    for (let i = 0; i < 400; i++) {
      const book: DiscoveryBook = {}
      const p = makePlayer()
      p.id = `n${i}`
      p.talents = []
      for (let k = 0; k < 3; k++) if (noteLooked(book, p, 1, 1, 'bat', 'n')?.stage === 1) opened++
      const v = talentView(book, p)
      if (v.leads.length) {
        for (let k = 0; k < DISCOVERY.falseLeadCloses + 1; k++) noteLooked(book, p, 1, 1, 'bat', 'n')
        const after = talentView(book, p)
        expect(after.leads[0].closed).toBe(true)
        expect(after.nothingSeen).toBe(true)
        // Same year: no second false lead however much you look.
        for (let k = 0; k < 10; k++) noteLooked(book, p, 1, 1, 'bat', 'n')
        expect(talentView(book, p).leads.length).toBe(1)
      }
    }
    expect(opened / 400).toBeGreaterThan(DISCOVERY.falseLeadChance - 0.06)
    expect(opened / 400).toBeLessThan(DISCOVERY.falseLeadChance + 0.06)
  })

  it('a player with an undiscovered talent never shows a false lead', () => {
    for (let i = 0; i < 200; i++) {
      const book: DiscoveryBook = {}
      const p = player()
      p.id = `t${i}`
      for (let k = 0; k < 5; k++) noteLooked(book, p, 1, 1, 'pitch', 'n')
      expect(book[p.id].leads.filter((l) => l.talent === -1)).toEqual([])
    }
  })

  it('evidence for a talent the player lacks does nothing', () => {
    const book: DiscoveryBook = {}
    const p = player()
    expect(addEvidence(book, p, 3, 50)).toBeNull()
    expect(book[p.id]).toBeUndefined()
  })
})
