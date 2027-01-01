import { afterEach, describe, expect, it } from 'vitest'
import { SYSTEMS } from '../engine/constants.ts'
import { pickByPotential } from '../engine/school.ts'
import { advanceMonth, chooseFreshmen, newGame, type GameState } from '../engine/season.ts'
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
      // Nothing to manage either: only the league opener and the transfer window ask for a look.
      for (const t of monthTasks(s, save(s))) expect(['league', 'transfer']).toContain(t.id)
      advanceMonth(s)
    }
  })

  it('April of year 1 points at the lineup once', () => {
    const s = started(3)
    expect(monthTasks(s, save(s))).toEqual([])
    advanceMonth(s)
    expect(monthTasks(s, save(s)).map((t) => t.id)).toEqual(['league'])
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
