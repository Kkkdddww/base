import { describe, expect, it } from 'vitest'
import { MASTERY, TALENT } from './constants.ts'
import { addEvidence, needed, proveTalent, type DiscoveryBook } from './discovery.ts'
import { makePlayer } from './fixtures.ts'
import { applyMonthlyGrowth } from './growth.ts'
import { addExperience, tickTraining, trainingBlock, trainingMultipliers } from './mastery.ts'
import { fireballK } from './talent.ts'
import type { Player } from './types.ts'

function pitcher(discovered: boolean): { p: Player; book: DiscoveryBook } {
  const p = makePlayer({ position: 'P', pitch: { velo: { start: 40, cur: 40, cap: 75 } } })
  p.id = 'm1'
  p.name = '숙련'
  p.talents = [{ id: 'fireball', difficulty: 1, level: 1, train: 0 }]
  const book: DiscoveryBook = {}
  if (discovered) addEvidence(book, p, 0, needed(1))
  return { p, book }
}

describe('specialized training (3단계)', () => {
  it('drilled ×1.5, related ×1.0, unrelated ×0.85, replacing the training focus', () => {
    const { p, book } = pitcher(true)
    p.talentFocus = 'fireball'
    const m = trainingMultipliers(book, p)!
    expect(m.velo).toBe(MASTERY.drilled)
    expect(m.stamina).toBe(MASTERY.related)
    expect(m.control).toBe(MASTERY.unrelated)
    p.talentFocus = null
    expect(trainingMultipliers(book, p)).toBeUndefined()
  })

  it('only a discovered talent can be drilled; 클러치 has no drill', () => {
    const hidden = pitcher(false)
    expect(trainingBlock(hidden.book, hidden.p, 'fireball')).not.toBeNull()
    const known = pitcher(true)
    expect(trainingBlock(known.book, known.p, 'fireball')).toBeNull()
    const c = makePlayer()
    c.talents = [{ id: 'clutch', difficulty: 1, level: 1, train: 0 }]
    const b: DiscoveryBook = {}
    addEvidence(b, c, 0, needed(1))
    expect(trainingBlock(b, c, 'clutch')).toContain('경험')
  })

  it('speeds the talent stat but never passes its ceiling', () => {
    const { p, book } = pitcher(true)
    p.talentFocus = 'fireball'
    const twin = structuredClone(p)
    twin.talentFocus = null
    for (let i = 0; i < 40; i++) {
      applyMonthlyGrowth(p, { month: 5, starter: true, statMultipliers: trainingMultipliers(book, p) })
      applyMonthlyGrowth(twin, { month: 5, starter: true, statMultipliers: trainingMultipliers(book, twin) })
      if (i === 5) expect(p.pitch.velo.cur).toBeGreaterThan(twin.pitch.velo.cur + 1)
    }
    expect(p.pitch.velo.cur).toBeLessThanOrEqual(p.pitch.velo.cap)
  })

  it('Lv2 after months of drill; Lv3 needs proof in an official game first', () => {
    const { p, book } = pitcher(true)
    p.talentFocus = 'fireball'
    for (let i = 0; i < MASTERY.monthsPerLevel; i++) tickTraining(book, p)
    expect(p.talents![0].level).toBe(2)
    for (let i = 0; i < MASTERY.monthsPerLevel * 2; i++) tickTraining(book, p)
    expect(p.talents![0].level).toBe(2) // not proven yet
    proveTalent(book, p, 0, 5, 'n')
    tickTraining(book, p)
    expect(p.talents![0].level).toBe(3)
    p.pitch.velo.cur = 70
    expect(fireballK(p)).toBeCloseTo(TALENT.effect.fireballK * TALENT.levelMult[2])
  })

  it('클러치 grows from close-game experience once discovered', () => {
    const c = makePlayer()
    c.id = 'c1'
    c.talents = [{ id: 'clutch', difficulty: 1, level: 1, train: 0 }]
    const b: DiscoveryBook = {}
    expect(addExperience(b, c, 'clutch', MASTERY.monthsPerLevel)).toBeNull()
    addEvidence(b, c, 0, needed(1))
    expect(addExperience(b, c, 'clutch', MASTERY.monthsPerLevel)?.level).toBe(2)
  })
})
