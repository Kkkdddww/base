import { describe, expect, it } from 'vitest'
import { makeLineup } from './fixtures.ts'
import { teamStrength } from './strength.ts'

describe('team strength (§6.1)', () => {
  it('a team with every stat X has strength X', () => {
    for (const x of [30, 50, 65]) expect(teamStrength(makeLineup({ all: x })).total).toBeCloseTo(x, 10)
  })

  it('weights each component', () => {
    expect(teamStrength(makeLineup({ bat: 60 })).total).toBeCloseTo(54.8)
    expect(teamStrength(makeLineup({ sp: 60 })).total).toBeCloseTo(52.3)
    expect(teamStrength(makeLineup({ bp: 60 })).total).toBeCloseTo(51.4)
    expect(teamStrength(makeLineup({ def: 60 })).total).toBeCloseTo(51.5)
  })

  it('defense uses aptitude', () => {
    const l = makeLineup({ all: 50 })
    l.batters.find((p) => p.position === 'SS')!.aptitude.SS = 0.8
    expect(teamStrength(l).defense).toBeCloseTo(50 - (50 * 0.2) / 8)
  })
})
