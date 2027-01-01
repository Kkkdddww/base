import { describe, expect, it } from 'vitest'
import { MORALE, SYSTEMS } from './constants.ts'
import { makePlayer } from './fixtures.ts'
import { checkStandingGoals, chooseGoal, conversionMorale, monthlyMorale, reachGoal, wantsTalk } from './morale.ts'
import { personalClutch, rollPersonality, moraleGrowth, PERSONALITY_IDS, type PersonalityId } from './personality.ts'
import { generatePlayer } from './player.ts'
import { createRng } from './rng.ts'
import { canTalk, chooseFreshmen, convertPlayer, newGame, talkTo, userSchool } from './season.ts'
import { pickByPotential } from './school.ts'

// Off in the game since v2.3 (간절함 took its place); the code and its rules stay tested.
SYSTEMS.morale = true

describe('personality (고도화 4단계)', () => {
  it('is fixed by the player id', () => {
    expect(rollPersonality('p1', 50, 50, 60)).toBe(rollPersonality('p1', 50, 50, 60))
  })

  it('leans toward the hidden values but is not the answer', () => {
    const count = (mental: number, effort: number, id: PersonalityId) => {
      let n = 0
      for (let i = 0; i < 2000; i++) if (rollPersonality(`x${i}`, mental, effort, 60) === id) n++
      return n / 2000
    }
    // Hard workers mostly have high effort, yet a low-effort player can still look like one.
    expect(count(50, 85, 'hardWorker')).toBeGreaterThan(count(50, 30, 'hardWorker') * 3)
    expect(count(50, 30, 'hardWorker')).toBeGreaterThan(0)
    expect(count(25, 50, 'fragile')).toBeGreaterThan(count(75, 50, 'fragile') * 3)
    expect(count(80, 50, 'leader')).toBeGreaterThan(0.25)
  })

  it('every generated player has one, and all six appear', () => {
    const rng = createRng(3)
    const seen = new Set<string>()
    for (let i = 0; i < 400; i++) {
      const p = generatePlayer(rng, { schoolYear: 1, role: 'SS', potential: 60, current: 30 })
      expect(p.personality).toBeDefined()
      seen.add(p.personality!)
    }
    expect([...seen].sort()).toEqual([...PERSONALITY_IDS].sort())
  })

  it('a player without personality or morale plays exactly as before', () => {
    expect(personalClutch(makePlayer())).toBe(1)
    expect(moraleGrowth(makePlayer())).toBe(1)
    const c = makePlayer()
    c.personality = 'competitor'
    expect(personalClutch(c)).toBeCloseTo(1.05)
  })
})

describe('morale', () => {
  const team = () => {
    const a = makePlayer()
    a.id = 'a'
    a.personality = 'competitor'
    const b = makePlayer()
    b.id = 'b'
    b.personality = 'hardWorker'
    const c = makePlayer()
    c.id = 'c'
    c.schoolYear = 3
    return [a, b, c]
  }

  it('the bench sours a competitor and a 3rd-year, not a hard worker', () => {
    const t = team()
    monthlyMorale(t, { month: 5, monthIndex: 2, starters: new Set() })
    expect(t.map((p) => p.morale ?? 0)).toEqual([-1, 0, -1])
  })

  it('starting lifts a low mood back up; a 2nd-year leader keeps the floor at −1', () => {
    const t = team()
    t[0].morale = -3
    const lead = makePlayer()
    lead.id = 'L'
    lead.personality = 'leader'
    lead.schoolYear = 2
    monthlyMorale([...t, lead], { month: 5, monthIndex: 2, starters: new Set(['L']) })
    expect(t[0].morale).toBe(-1)
    t[1].morale = -2
    monthlyMorale(t, { month: 5, monthIndex: 2, starters: new Set(['b']) })
    expect(t[1].morale).toBe(-1)
  })

  it('low morale asks for a talk', () => {
    const p = makePlayer()
    p.morale = MORALE.complainAt
    expect(wantsTalk(p)).toBe(true)
  })

  it('a shy player resents a conversion he did not ask for', () => {
    const p = makePlayer()
    p.personality = 'shy'
    conversionMorale(p, 'C')
    expect(p.morale).toBe(-1)
    const q = makePlayer()
    q.personality = 'shy'
    q.goal = { id: 'convert', runYear: 1, target: 'C', state: 'open' }
    conversionMorale(q, 'C')
    expect(q.morale).toBe(MORALE.conversion.wished) // a wish fulfilled lifts him now
  })

  it('an unwished move lands by personality; changing again while adapting stings anyone', () => {
    const calm = makePlayer({ position: 'SS' })
    calm.personality = 'hardWorker'
    conversionMorale(calm, 'C')
    expect(calm.morale ?? 0).toBe(0)
    const comp = makePlayer({ position: 'SS' })
    comp.personality = 'competitor'
    conversionMorale(comp, '2B')
    expect(comp.morale ?? 0).toBe(0) // within his group: fine
    conversionMorale(comp, 'C')
    expect(comp.morale).toBe(MORALE.conversion.competitor)
    const again = makePlayer({ position: 'SS' })
    again.personality = 'leader'
    again.adaptation = { to: 'C', months: 3, elapsed: 1 } as never
    conversionMorale(again, 'LF')
    expect(again.morale).toBe(MORALE.conversion.again)
  })
})

describe('personal goals', () => {
  it('3rd-years think about the draft or one last national tournament', () => {
    const p = makePlayer({ all: 50 })
    p.schoolYear = 3
    expect(chooseGoal(p, [p], new Set(), 1).id).toBe('nationals')
    const star = makePlayer({ all: 80 })
    star.schoolYear = 3
    expect(chooseGoal(star, [star], new Set(), 1).id).toBe('pro')
  })

  it('a starter never picks "주전 자리"; 선배 뛰어넘기 needs a better senior at the same spot', () => {
    for (let i = 0; i < 50; i++) {
      const p = makePlayer({ all: 40 })
      p.id = `g${i}`
      p.personality = 'competitor'
      const g = chooseGoal(p, [p], new Set([p.id]), 1)
      expect(g.id).not.toBe('starter')
      expect(g.id).not.toBe('surpass')
    }
  })

  it('reaching a goal lifts morale and effort (realization)', () => {
    const p = makePlayer()
    p.goal = { id: 'starter', runYear: 1, state: 'open' }
    expect(reachGoal(p)).toContain('주전 자리 잡기')
    expect(p.morale).toBe(MORALE.goalMorale)
    expect(p.effort).toBe(50 + MORALE.goalEffort)
    expect(p.goalsDone).toEqual(['1학년 · 주전 자리 잡기'])
    expect(reachGoal(p)).toBeNull()
  })

  it('선배 뛰어넘기 and 전향 are checked from the roster', () => {
    const senior = makePlayer({ all: 45 })
    senior.id = 's'
    senior.schoolYear = 2
    const p = makePlayer({ all: 50 })
    p.goal = { id: 'surpass', runYear: 1, target: 's', targetName: '선배', state: 'open' }
    const q = makePlayer({ all: 40, position: 'C' })
    q.id = 'q'
    q.goal = { id: 'convert', runYear: 1, target: 'C', state: 'open' }
    expect(checkStandingGoals([senior, p, q])).toHaveLength(2)
  })

  it('every player of ours has a goal after the freshman choice; talks spend points', () => {
    const s = newGame(20261216, 7)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    const team = userSchool(s).players
    expect(team.every((p) => p.goal?.state === 'open')).toBe(true)
    const p = team[0]
    p.morale = -2
    expect(canTalk(s, p.id)).toBe(true)
    const before = s.observation.points
    talkTo(s, p.id)
    expect(p.morale).toBe(-1)
    expect(s.observation.points).toBe(before - MORALE.talkCost)
    expect(canTalk(s, p.id)).toBe(false)
    convertPlayer(s, p.id, p.position === 'C' ? 'SS' : 'C')
    expect(p.conversions).toHaveLength(1)
  })
})
