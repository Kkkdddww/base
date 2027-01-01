// Turn an engine month report into the result events of §14. Call right after `advanceMonth`.

import { RUN_MONTHS, userSchool, type GameState, type MonthReport } from '../engine/season.ts'
import { seasonGoals } from '../engine/seasonGoal.ts'
import type { TrackEvent } from './events.ts'

export function reportEvents(state: GameState, report: MonthReport): TrackEvent[] {
  const out: TrackEvent[] = []
  const year = report.runYear
  for (const r of report.results) {
    out.push({ name: 'tournament_end', props: { year, tournament: r.tournament, result: r.result } })
  }
  for (const { playerId, tag, hit } of report.memos ?? []) out.push({ name: 'memo_hit', props: { playerId, tag, hit } })
  if (report.month === 9) {
    const drafted = report.draft.filter((d) => d.round !== null)
    out.push({
      name: 'draft_result',
      props: { year, drafted: drafted.length, best_round: drafted.length ? Math.min(...drafted.map((d) => d.round!)) : null },
    })
  }
  const rank = state.rank[userSchool(state).id] ?? 64
  // A season is 12 clicks: March to February (§7.1). Year 1's is the first-season completion metric.
  if (report.month === 2) {
    const months = state.reports.filter((r) => r.runYear === year)
    out.push({
      name: 'season_complete',
      props: {
        year, national_rank: rank,
        wins: months.flatMap((r) => r.games).filter((x) => x.won).length,
        awakenings: months.flatMap((r) => r.awakenings ?? []).length,
        goals: seasonGoals(state, year).filter((x) => x.done).length,
      },
    })
  }
  if (state.finished && state.monthIndex === RUN_MONTHS) {
    const champion = Object.values(state.bestResult).some((b) => b.endsWith('|전국대회 우승'))
    out.push({ name: 'run_complete', props: { final_rank: rank, champion } })
  }
  return out
}
