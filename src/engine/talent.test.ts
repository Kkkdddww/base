import { describe, expect, it } from 'vitest'
import { DISCOVERY, TALENT } from './constants.ts'
import { addEvidence, knownTalents, needed, noteLooked, proveTalent, talentView, type DiscoveryBook } from './discovery.ts'
import { makeLineup, makePlayer } from './fixtures.ts'
import { simulateGame } from './game.ts'
import { generatePlayer } from './player.ts'
import { createRng } from './rng.ts'
import { dailyCandidates } from './school.ts'
import { clutchFactor, rangeBonus, rollTalents, TALENTS, type TalentId } from './talent.ts'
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
const talent = (id: TalentId) => [{ id, difficulty: 1 as const }]

describe('talents work in games (고도화: 재능은 실제 효과를 낸다)', () => {
  const base = winRate(() => {})

  it.each([
    ['fireball', (l: Lineup) => { l.ace.talents = talent('fireball') }],
    ['release', (l: Lineup) => { l.ace.talents = talent('release') }],
    ['catcherLead', (l: Lineup) => { l.batters.find((p) => p.position === 'C')!.talents = talent('catcherLead') }],
    ['batEye', (l: Lineup) => { for (const p of l.batters.slice(0, 3)) p.talents = talent('batEye') }],
  ] as const)('%s raises the win rate', (_id, give) => {
    expect(winRate(give)).toBeGreaterThan(base + 0.005)
  })

  it('rubberArm keeps the starter in longer', () => {
    const outs = (rubber: boolean) => {
      const A = makeLineup({}, 'a')
      if (rubber) A.ace.talents = talent('rubberArm')
      const g = simulateGame(createRng(3), A, makeLineup({}, 'b'), { official: false })
      return g.pitching['asp'].outs
    }
    expect(outs(true)).toBeGreaterThan(outs(false))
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

  it('광역 수비 adds to team defense', () => {
    const fielders = makeLineup().batters.filter((p) => p.position !== 'DH')
    expect(rangeBonus(fielders)).toBe(0)
    fielders[0].talents = talent('range')
    expect(rangeBonus(fielders)).toBeCloseTo(TALENT.effect.rangeDefense / 8)
  })
})

describe('discovery stages (truth and knowledge kept apart)', () => {
  const player = (): Player => {
    const p = makePlayer({ position: 'P' })
    p.id = 'd1'
    p.name = '관찰'
    p.talents = [{ id: 'fireball', difficulty: 2 }]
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

  it('a player without talents can show a false lead that closes as a coincidence', () => {
    const book: DiscoveryBook = {}
    const p = makePlayer()
    p.talents = []
    const rng = createRng(1)
    let opened = false
    for (let i = 0; i < 60 && !opened; i++) opened = noteLooked(book, p, 1, rng, 'bat', 'n')?.stage === 1
    expect(opened).toBe(true)
    expect(talentView(book, p).leads[0].stage).toBe(1)
    for (let i = 0; i < DISCOVERY.falseLeadCloses + 1; i++) noteLooked(book, p, 1, rng, 'bat', 'n')
    const v = talentView(book, p)
    expect(v.leads[0].closed).toBe(true)
    expect(v.nothingSeen).toBe(true)
  })

  it('evidence for a talent the player lacks does nothing', () => {
    const book: DiscoveryBook = {}
    const p = player()
    expect(addEvidence(book, p, 3, 50)).toBeNull()
    expect(book[p.id]).toBeUndefined()
  })
})
