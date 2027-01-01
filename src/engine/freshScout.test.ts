import { describe, expect, it } from 'vitest'
import { GRADES } from './constants.ts'
import { freshmanRumor, pickByRange, potentialWindow, windowMid } from './freshScout.ts'
import { currentOverall, currentPotential, gradeIndex, potentialGrade } from './player.ts'
import { dailyCandidates, laterCandidates } from './school.ts'

const all = Array.from({ length: 20 }, (_, i) => 20261201 + i).flatMap(dailyCandidates).concat(laterCandidates(5, 2, 0.5))

describe('freshman potential window (첫 시즌 개선 1번)', () => {
  it('always holds the true grade, three grades wide, exact after two looks', () => {
    const at = new Array(3).fill(0)
    for (const p of all) {
      const t = gradeIndex(potentialGrade(currentPotential(p)))
      let prevWidth = 4
      for (let n = 0; n <= 3; n++) {
        const w = potentialWindow(p, n)
        const hi = gradeIndex(w.hi)
        const lo = gradeIndex(w.lo)
        expect(hi).toBeLessThanOrEqual(t)
        expect(lo).toBeGreaterThanOrEqual(t)
        expect(lo - hi + 1).toBe(Math.max(1, 3 - n))
        expect(lo - hi + 1).toBeLessThanOrEqual(prevWidth)
        prevWidth = lo - hi + 1
        expect(w.exact).toBe(n >= 2)
      }
      const w0 = potentialWindow(p)
      if (gradeIndex(w0.hi) > 0 && gradeIndex(w0.lo) < GRADES.length - 1) at[t - gradeIndex(w0.hi)]++
    }
    // The truth is not always in the same slot (the window would give it away).
    const counted = at.reduce((a, b) => a + b, 0)
    for (const n of at) expect(n).toBeGreaterThan(counted * 0.2)
  })

  it('맡기기 takes the best ranges on the screen, then whoever plays best today, never the true ceiling', () => {
    const day = dailyCandidates(20261219)
    const ids = pickByRange(day, 7)
    const of = (id: string) => day.find((p) => p.id === id)!
    const mid = (id: string) => windowMid(potentialWindow(of(id)))
    expect(new Set(ids).size).toBe(7)
    for (const out of day.filter((p) => !ids.includes(p.id))) for (const id of ids) expect(mid(id)).toBeLessThanOrEqual(mid(out.id))
    for (let i = 1; i < 7; i++) if (mid(ids[i]) === mid(ids[i - 1])) expect(currentOverall(of(ids[i]))).toBeLessThanOrEqual(currentOverall(of(ids[i - 1])))
    // A ceiling 감독의 눈 has opened counts as it reads now.
    const last = day.find((p) => !ids.includes(p.id) && windowMid(potentialWindow(p, 99)) < mid(ids[6]))
    if (last) expect(pickByRange(day, 7, (p) => potentialWindow(p, p.id === last.id ? 99 : 0))).toContain(last.id)
  })

  it('is the same on every device (seeded by player id only)', () => {
    const a = dailyCandidates(20261219)
    const b = dailyCandidates(20261219)
    expect(a.map((p) => `${potentialWindow(p).lo}${potentialWindow(p).hi}${freshmanRumor(p)}`))
      .toEqual(b.map((p) => `${potentialWindow(p).lo}${potentialWindow(p).hi}${freshmanRumor(p)}`))
  })
})
