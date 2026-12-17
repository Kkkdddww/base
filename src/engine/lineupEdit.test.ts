import { describe, expect, it } from 'vitest'
import { makeLineup } from './fixtures.ts'
import { simulateGame } from './game.ts'
import { moveInOrder, planPlacement, setPitcherRole, staffRoles } from './lineupEdit.ts'
import { createRng } from './rng.ts'
import { pickByCurrent, startersOf } from './school.ts'
import { chooseFreshmen, lineupFor, newGame, userSchool, type GameState } from './season.ts'
import type { Lineup } from './types.ts'

const game = (): GameState => {
  const s = newGame(20261216, 777)
  chooseFreshmen(s, pickByCurrent(s.freshmanCandidates!))
  return s
}
const L = (s: GameState) => lineupFor(s, userSchool(s))

describe('lineup edits (드래그)', () => {
  it('a bench player at the same position becomes the starter without a question', () => {
    const s = game()
    const l = L(s)
    const starters = new Set(l.batters.map((p) => p.id))
    const bench = userSchool(s).players.find((p) => p.position !== 'P' && !starters.has(p.id) && l.batters.some((b) => b.position === p.position))!
    const plan = planPlacement(s, bench.id, bench.position as never)
    expect(plan.ok).toBe(true)
    expect(plan.confirm).toBe(false)
    plan.apply(s)
    expect(L(s).batters.find((p) => p.position === bench.position)?.id).toBe(bench.id)
  })

  it('another position is a conversion and asks first', () => {
    const s = game()
    const ss = L(s).batters.find((p) => p.position === 'SS')!
    const plan = planPlacement(s, ss.id, 'C')
    expect(plan.confirm).toBe(true)
    expect(plan.text).toContain('적응')
    plan.apply(s)
    expect(ss.position).toBe('C')
    expect(L(s).batters.find((p) => p.position === 'C')?.id).toBe(ss.id)
    // The old catcher took the shortstop spot (two starters traded places).
    expect(L(s).batters.find((p) => p.position === 'SS')).toBeDefined()
  })

  it('the DH spot takes the chosen hitter', () => {
    const s = game()
    const l = L(s)
    const starters = new Set(l.batters.map((p) => p.id))
    const bench = userSchool(s).players.find((p) => p.position !== 'P' && !starters.has(p.id))!
    planPlacement(s, bench.id, 'DH').apply(s)
    expect(L(s).batters.find((p) => p.position === 'DH')?.id).toBe(bench.id)
    expect(L(s).batters).toHaveLength(9)
  })

  it('pitchers are refused on the field, batting order moves by insertion and keeps newcomers in place', () => {
    const s = game()
    const ace = L(s).ace
    expect(planPlacement(s, ace.id, 'SS').ok).toBe(false)
    const ids = L(s).batters.map((p) => p.id)
    moveInOrder(s, ids[8], 0)
    expect(L(s).batters.map((p) => p.id)).toEqual([ids[8], ...ids.slice(0, 8)])
    // A newcomer takes the leaver's slot; everyone who stays keeps his.
    const order = L(s).batters
    const fifth = order[4]
    const bench = userSchool(s).players.find((p) => p.position === fifth.position && !order.includes(p))
    if (bench) {
      planPlacement(s, bench.id, fifth.position as never).apply(s)
      const after = L(s).batters.map((p) => p.id)
      expect(after).toContain(bench.id)
      order.forEach((p, i) => { if (after.includes(p.id)) expect(after[i]).toBe(p.id) })
    }
  })

  it('pitcher roles: 필승조, 마무리, moving the ace names another ace', () => {
    const s = game()
    const staff = staffRoles(s)
    const [a, b] = staff.pen
    expect(setPitcherRole(s, a.id, 'setup', 0)).toBeNull()
    expect(setPitcherRole(s, b.id, 'closer')).toBeNull()
    let now = staffRoles(s)
    expect(now.setup.map((p) => p.id)).toEqual([a.id])
    expect(now.closer?.id).toBe(b.id)
    // The ace to the 필승조: another pitcher starts.
    setPitcherRole(s, staff.ace.id, 'setup', 1)
    now = staffRoles(s)
    expect(now.ace.id).not.toBe(staff.ace.id)
    expect(now.setup.map((p) => p.id)).toContain(staff.ace.id)
    // Back to the pen: no closer at all (not the talent suggestion).
    setPitcherRole(s, b.id, 'pen')
    expect(staffRoles(s).closer).toBeNull()
    // 필승조 pitchers count as starters for growth.
    expect(startersOf(L(s)).has(a.id)).toBe(true)
  })
})

describe('필승조 in the game', () => {
  const play = (setup: boolean, n: number) => {
    const rng = createRng(9)
    const out: { g: ReturnType<typeof simulateGame>; A: Lineup }[] = []
    for (let i = 0; i < n; i++) {
      const A = makeLineup({ sp: 50, bp: 50 }, 'h')
      A.bullpen = [...A.bullpen, ...makeLineup({ bp: 50 }, 'x').bullpen]
      if (setup) A.setup = [A.bullpen[2], A.bullpen[1]]
      out.push({ g: simulateGame(rng, A, makeLineup({}, 'v'), { official: true }), A })
    }
    return out
  }

  it('no 필승조 = the validated §6 game, draw for draw', () => {
    const a = play(false, 200)
    const rng = createRng(9)
    const b = Array.from({ length: 200 }, () => {
      const A = makeLineup({ sp: 50, bp: 50 }, 'h')
      A.bullpen = [...A.bullpen, ...makeLineup({ bp: 50 }, 'x').bullpen]
      A.setup = []
      return simulateGame(rng, A, makeLineup({}, 'v'), { official: true })
    })
    expect(b.map((g) => g.score)).toEqual(a.map((x) => x.g.score))
  })

  it('필승조 arms pitch only from the 7th, two innings at most', () => {
    let seen = 0
    for (const { g, A } of play(true, 400)) {
      const setupIds = new Set(A.setup!.map((p) => p.id))
      const pas = g.events.filter((e) => e.kind === 'pa' && e.half === 'away')
      const innings: Record<string, Set<number>> = {}
      for (const e of pas) {
        if (e.kind !== 'pa' || !setupIds.has(e.pitcher)) continue
        seen++
        expect(e.inning).toBeGreaterThanOrEqual(7)
        ;(innings[e.pitcher] ??= new Set()).add(e.inning)
      }
      if (g.innings === 9) for (const set of Object.values(innings)) expect(set.size).toBeLessThanOrEqual(2)
    }
    expect(seen).toBeGreaterThan(500)
  })
})
