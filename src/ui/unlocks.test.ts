import { afterEach, describe, expect, it } from 'vitest'
import { SYSTEMS } from '../engine/constants.ts'
import { pickByPotential } from '../engine/school.ts'
import { advanceMonth, chooseFreshmen, memoChoices, newGame, pinMemo, testPosition, userSchool, type GameState } from '../engine/season.ts'
import { hiddenSpot, TEST_POSITIONS } from '../engine/card.ts'
import type { Save } from './storage.ts'
import { features, monthTasks } from './unlocks.ts'

const save = (state: GameState, unlocked: string[] = []): Save => ({ version: 0, runId: 'x', unlocked, state })
const all = (on: boolean) => { for (const k of Object.keys(SYSTEMS) as (keyof typeof SYSTEMS)[]) SYSTEMS[k] = on }
afterEach(() => all(false))

function started(seed: number) {
  const s = newGame(20261216, seed)
  chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
  return s
}

describe('v2.3: the old management cards are off the screen', () => {
  it('stays off all year, for a veteran too', () => {
    const off = { tactics: false, staff: false, facility: false, rival: false, talk: false }
    const s = started(7)
    for (let i = 0; i < 9; i++) {
      expect(features(s, false)).toEqual(off)
      expect(features(s, true)).toEqual(off)
      // Nothing to manage either: only the league opener, the transfer window and last month's signs ask for a look.
      for (const t of monthTasks(s, save(s))) expect(['league', 'transfer', 'spot', 'hunger']).toContain(t.id)
      advanceMonth(s)
    }
  })

  it('April of year 1 points at the lineup first', () => {
    const s = started(3)
    expect(monthTasks(s, save(s)).filter((t) => t.id === 'league')).toEqual([])
    advanceMonth(s)
    expect(monthTasks(s, save(s))[0].id).toBe('league')
  })

  it('a sign leads to that player once: gone when the month’s test or memo is used', () => {
    let spots = 0
    let hungers = 0
    for (let seed = 1; seed <= 8; seed++) {
      const s = started(seed)
      for (let i = 0; i < 6; i++) {
        const tasks = monthTasks(s, save(s))
        expect(tasks.length).toBeLessThanOrEqual(2)
        for (const t of tasks) {
          if (t.id !== 'spot' && t.id !== 'hunger') continue
          const go = t.go as { page: { kind: string; id: string } }
          const p = userSchool(s).players.find((x) => x.id === go.page.id)!
          expect(go.page.kind).toBe('player')
          // The scene never says where he belongs, nor what is coming.
          expect(t.text).not.toMatch(/포수|유격수|외야수|내야수|1루수|2루수|3루수|각성/)
          const copy = structuredClone(s)
          if (t.id === 'spot') {
            spots++
            testPosition(copy, p.id, hiddenSpot(p) ?? TEST_POSITIONS.find((x) => x !== p.position)!)
          } else {
            hungers++
            expect(memoChoices(copy, p)).toContain('awaken')
            pinMemo(copy, p.id, 'awaken')
          }
          expect(monthTasks(copy, save(copy)).map((x) => x.id)).not.toContain(t.id)
        }
        advanceMonth(s)
      }
    }
    expect(spots).toBeGreaterThan(5)
    expect(hungers).toBeGreaterThan(5)
  })

  it('no tasks while the freshmen choice is pending', () => {
    const s = newGame(20261216, 9)
    expect(monthTasks(s, save(s))).toEqual([])
  })
})

describe('a system switched back on opens step by step (첫 시즌 개선 3번)', () => {
  it('opens tactics in April, roles in June; a veteran sees everything from the start', () => {
    all(true)
    const s = started(7)
    const f0 = features(s, false)
    expect(f0.tactics).toBe(false)
    expect(f0.staff).toBe(false)
    expect(features(s, true)).toEqual({ tactics: true, staff: true, facility: true, rival: true, talk: true })
    advanceMonth(s)
    expect(features(s, false).tactics).toBe(true)
    expect(features(s, false).staff).toBe(false)
    advanceMonth(s); advanceMonth(s)
    expect(features(s, false).staff).toBe(true)
  })

  it('year-1 March shows the conversion tutorial as a task until the manager opens that player', () => {
    all(true)
    for (const seed of [1, 2, 3]) {
      const s = started(seed)
      expect(s.tutorialId).toBeTruthy()
      const tasks = monthTasks(s, save(s))
      expect(tasks.length).toBeLessThanOrEqual(2)
      const tut = tasks.find((t) => t.id === 'tutorial')
      expect(tut?.go).toEqual({ page: { kind: 'player', id: s.tutorialId } })
      // The scene never names the position.
      expect(tut!.text).not.toMatch(/포수|유격수|외야수|내야수|1루수|2루수|3루수/)
      expect(monthTasks(s, save(s, [s.tutorialId!])).some((t) => t.id === 'tutorial')).toBe(false)
    }
  })
})
