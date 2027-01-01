import { describe, expect, it } from 'vitest'
import { advanceMonth, chooseFreshmen, newGame } from '../engine/season.ts'
import { pickByPotential } from '../engine/school.ts'
import type { TrackEvent } from './events.ts'
import { reportEvents } from './fromReport.ts'

describe('report → result events (§14)', () => {
  it('a full run emits each result event at the right time', { timeout: 30_000 }, () => {
    const s = newGame(20261216, 77)
    const events: TrackEvent[] = []
    while (!s.finished) {
      if (s.freshmanCandidates) chooseFreshmen(s, pickByPotential(s.freshmanCandidates))
      events.push(...reportEvents(s, advanceMonth(s)))
    }
    const of = <K extends TrackEvent['name']>(k: K) => events.filter((e) => e.name === k) as Extract<TrackEvent, { name: K }>[]
    // league, qualifier (absent if not qualified), national, fall: once a year each.
    const ends = of('tournament_end')
    for (const t of ['league', 'qualifier', 'national', 'fall']) {
      expect(ends.filter((e) => e.props.tournament === t).map((e) => e.props.year)).toEqual([1, 2, 3])
    }
    expect(of('season_complete').map((e) => e.props.year)).toEqual([1, 2, 3])
    for (const { props } of of('season_complete')) {
      expect(props.wins).toBe(s.reports.filter((r) => r.runYear === props.year).flatMap((r) => r.games).filter((x) => x.won).length)
      expect(props.goals).toBe(Object.keys(s.seasonGoalsDone!).filter((k) => k.startsWith(`${props.year}:`) && !k.endsWith(':all')).length)
    }
    expect(of('draft_result').map((e) => e.props.year)).toEqual([1, 2, 3])
    for (const d of of('draft_result')) {
      if (d.props.drafted === 0) expect(d.props.best_round).toBeNull()
      else expect(d.props.best_round).toBeGreaterThanOrEqual(1)
    }
    const done = of('run_complete')
    expect(done).toHaveLength(1)
    expect(done[0].props.final_rank).toBeGreaterThanOrEqual(1)
    expect(events.at(-1)!.name).toBe('run_complete')
  })
})
