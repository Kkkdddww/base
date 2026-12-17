import { describe, expect, it } from 'vitest'
import { makePlayer } from '../engine/fixtures.ts'
import { bestOtherPotential, currentPotential, gradeIndex, potentialGrade } from '../engine/player.ts'
import { betterPosition, openPositions } from './format.ts'

describe('betterPosition (개선 3: one rule for every conversion hint)', () => {
  it('only counts positions the manager can see', () => {
    const p = makePlayer({ position: 'SS' })
    // A shortstop who would be far better behind the plate (another group, locked by default).
    p.aptitude = { ...p.aptitude, SS: 0.75, '2B': 0.8, '3B': 0.8, C: 1.2 }
    p.bat.arm.cap = 95
    p.bat.defense.cap = 85
    expect(openPositions(p).has('C')).toBe(false)
    expect(bestOtherPotential(p).pos).toBe('C')
    expect(gradeIndex(potentialGrade(currentPotential(p)))).toBeGreaterThan(gradeIndex(potentialGrade(bestOtherPotential(p).value)))
    expect(betterPosition(p, false)?.pos).not.toBe('C')
    expect(betterPosition(p, true)?.pos).toBe('C')
  })
})
