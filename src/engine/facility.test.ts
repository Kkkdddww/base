import { describe, expect, it } from 'vitest'
import { FACILITY, OBSERVATION, SYSTEMS } from './constants.ts'
import { facilityGrowth, facilityStats, fatigueCarry, nextCost, noFacilities } from './facility.ts'
import { advanceMonth, buildFacility, chooseFreshmen, newGame, userSchool } from './season.ts'
import { pickByPotential } from './school.ts'

// Off in the game since v2.3; the code and its rules stay tested.
SYSTEMS.rival = true

describe('facilities (고도화 7단계)', () => {
  it('each level costs more; the top level has no next cost', () => {
    const f = noFacilities()
    expect(nextCost(f, 'weight')).toBe(FACILITY.cost[0])
    f.weight = 2
    expect(nextCost(f, 'weight')).toBeNull()
  })

  it('effects: bench growth, winter, weight room, recovery', () => {
    const f = noFacilities()
    expect(facilityGrowth(f, 12, 0)).toBe(1)
    expect(facilityStats(f)).toBeUndefined()
    f.field = 2
    f.indoor = 1
    f.weight = 1
    f.rehab = 2
    expect(facilityGrowth(f, 5, 1)).toBe(1)
    expect(facilityGrowth(f, 5, 0)).toBeCloseTo(1.0 / 0.8)
    expect(facilityGrowth(f, 1, 1)).toBeCloseTo(1.15)
    expect(facilityStats(f)).toEqual({ power: 1.12, velo: 1.12 })
    expect(fatigueCarry(f)).toBeCloseTo(0.3)
  })

  it('the budget grows every month and builds; the analysis room adds observation points', () => {
    const s = newGame(20261216, 11)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    for (let i = 0; i < 6; i++) advanceMonth(s)
    expect(s.budget).toBeGreaterThanOrEqual(FACILITY.monthlyIncome * 6)
    expect(() => buildFacility(s, 'analysis')).not.toThrow()
    expect(s.facilities.analysis).toBe(1)
    expect(s.observation.points).toBe(OBSERVATION.pointsPerMonth + 1)
    advanceMonth(s)
    expect(s.observation.points).toBe(OBSERVATION.pointsPerMonth + 1)
    s.budget = 0
    expect(() => buildFacility(s, 'weight')).toThrow()
  })
})

describe('rival and school styles (고도화 7단계)', () => {
  it('the rival is a 강호 of our region; each region has one 발굴형 school', () => {
    const s = newGame(20261216, 12)
    const user = userSchool(s)
    const rival = s.schools.find((x) => x.id === s.rivalId)!
    expect(rival.region).toBe(user.region)
    expect(rival.tier).toBe('strong')
    for (const region of new Set(s.schools.map((x) => x.region))) {
      expect(s.schools.filter((x) => x.region === region && x.scouting)).toHaveLength(1)
    }
  })

  it('November brings the rivalry game, counted in the record', () => {
    const s = newGame(20261216, 13)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    let report = advanceMonth(s)
    while (report.month !== 11) report = advanceMonth(s)
    expect(report.games.some((g) => g.tournament === 'rivalry')).toBe(true)
    expect(s.rivalRecord.w + s.rivalRecord.l).toBeGreaterThanOrEqual(1)
  })
})
