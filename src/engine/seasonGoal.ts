// Season goals and badges (v2.3 §4.4): small wins one after another, not only the title. Both are read
// from what happened in the run; a goal once met stays met.

import { SEASON_REWARD } from './constants.ts'
import type { GameState, MonthReport, TournamentResult } from './season.ts'
import type { TournamentId } from './tournament.ts'

export interface SeasonGoal {
  id: string
  text: string
  done: boolean
  /** How far along, up to `need`. */
  now: number
  need: number
}

interface GoalDef {
  id: string
  text: string
  need: number
  count: (s: GameState, runYear: number) => number
}

/** Best result rank of a year (see setBest in season.ts): 4 nationals, 6 its semifinal, 8 champion. */
const reached = (rank: number) => (s: GameState, runYear: number) => Number(Number(s.bestResult[runYear]?.split('|')[0] ?? 0) >= rank)
const leagueWins = (s: GameState) => s.league?.find((g) => g.schoolIds.includes('user'))?.wins.user ?? 0
/** Gold cards that stood on the team this school year. The 3rd-years who left in September stay in it, so a year never counts backwards. */
const awakened = (s: GameState, runYear: number) => {
  const left = new Set(s.draftHistory.filter((d) => d.runYear === runYear).map((d) => d.playerId))
  return [...s.schools.find((x) => x.isUser)!.players, ...s.alumni.filter((p) => left.has(p.id))].filter((p) => p.awakened).length
}

const GOALS: Record<number, GoalDef[]> = {
  1: [
    { id: 'league3', text: '주말리그 3승', need: 3, count: leagueWins },
    { id: 'awaken', text: '숨은 재능 1명 각성', need: 1, count: awakened },
  ],
  2: [
    { id: 'national', text: '전국대회 본선 진출', need: 1, count: reached(4) },
    { id: 'awaken', text: '주연 2명 각성', need: 2, count: awakened },
  ],
  3: [
    { id: 'national', text: '전국 8강', need: 1, count: reached(4) },
    { id: 'last4', text: '전국 4강', need: 1, count: reached(6) },
    { id: 'champion', text: '전국 우승', need: 1, count: reached(8) },
  ],
}

const key = (runYear: number, id: string) => `${runYear}:${id}`
const isDone = (s: GameState, runYear: number, id: string) => s.seasonGoalsDone?.[key(runYear, id)] !== undefined

export function seasonGoals(s: GameState, runYear: number): SeasonGoal[] {
  return (GOALS[runYear] ?? []).map(({ id, text, need, count }) => {
    const done = isDone(s, runYear, id)
    return { id, text, need, done, now: done ? need : Math.min(need, count(s, runYear)) }
  })
}

export interface GoalMet {
  id: string
  text: string
  /** 명예점수 for the whole year's goals, on the one that completed them. */
  honor?: number
}

/** Mark the goals met by now; returns the ones met just now. */
export function checkSeasonGoals(s: GameState, runYear: number): GoalMet[] {
  const met = (GOALS[runYear] ?? []).filter((g) => !isDone(s, runYear, g.id) && g.count(s, runYear) >= g.need)
  const done = (s.seasonGoalsDone ??= {})
  for (const g of met) done[key(runYear, g.id)] = s.monthIndex
  const out: GoalMet[] = met.map(({ id, text }) => ({ id, text }))
  const honor = SEASON_REWARD[runYear]
  if (honor && out.length > 0 && GOALS[runYear].every((g) => isDone(s, runYear, g.id))) {
    s.honor += honor
    done[key(runYear, 'all')] = s.monthIndex
    out[out.length - 1].honor = honor
  }
  return out
}

// ── 배지 ────────────────────────────────────────────────────

export interface Badge {
  id: 'find' | 'win' | 'hit' | 'awaken' | 'year1' | 'semi' | 'national' | 'champion'
  text: string
  /** Month it was earned in, or null. */
  when: number | null
}

/** The firsts of a run, in the order they usually come. */
export function badges(s: GameState): Badge[] {
  const first = (xs: number[]) => (xs.length > 0 ? Math.max(0, Math.min(...xs)) : null)
  // One report a month, from the first one on.
  const report = (f: (r: MonthReport) => boolean) => first(s.reports.flatMap((r, i) => (f(r) ? [i] : [])))
  const result = (t: TournamentId, ...xs: TournamentResult[]) => report((r) => r.results.some((x) => x.tournament === t && xs.includes(x.result)))
  return [
    { id: 'find', text: '첫 발견', when: first(s.tests.filter((t) => t.result === 'rise').map((t) => t.monthIndex)) },
    { id: 'win', text: '첫 승', when: report((r) => r.games.some((g) => g.won)) },
    { id: 'hit', text: '첫 적중', when: first(s.memos.flatMap((m) => (m.state === 'hit' ? [m.judged!] : []))) },
    // He awakens as the next month opens.
    { id: 'awaken', text: '첫 각성', when: first(s.reports.flatMap((r, i) => (r.awakenings?.length ? [i + 1] : []))) },
    { id: 'year1', text: '1년차 목표', when: s.seasonGoalsDone?.[key(1, 'all')] ?? null },
    { id: 'semi', text: '예선 4강', when: result('qualifier', 'semifinal', 'runner_up', 'champion') },
    { id: 'national', text: '전국 본선', when: result('qualifier', 'runner_up', 'champion') },
    { id: 'champion', text: '전국 우승', when: result('national', 'champion') },
  ]
}
