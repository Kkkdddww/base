// Season goals (첫 시즌 보완 1번): one reachable goal and one stretch goal per year, so a losing first
// year still has something to reach. Derived from results; once met, a goal stays met.

import type { GameState } from './season.ts'

export interface SeasonGoal {
  id: string
  text: string
  done: boolean
}

interface GoalDef {
  id: string
  text: string
  met: (s: GameState, runYear: number) => boolean
}

/** Best result rank of a year (see setBest in season.ts): 2 league passed, 4 national, 8 champion. */
const bestRank = (s: GameState, runYear: number) => Number(s.bestResult[runYear]?.split('|')[0] ?? 0)
const leagueWins = (s: GameState) => s.league?.find((g) => g.schoolIds.includes('user'))?.wins.user ?? 0

const GOALS: Record<number, GoalDef[]> = {
  1: [
    { id: 'firstWin', text: '주말리그 첫 승', met: (s) => leagueWins(s) >= 1 },
    { id: 'top50', text: '전국 50위 안으로', met: (s) => (s.rank.user ?? 64) <= 50 },
  ],
  2: [
    { id: 'qualifier', text: '전국대회 예선 진출', met: (s, y) => bestRank(s, y) >= 2 },
    { id: 'national', text: '전국대회 본선 진출', met: (s, y) => bestRank(s, y) >= 4 },
  ],
  3: [
    { id: 'national', text: '전국대회 본선 진출', met: (s, y) => bestRank(s, y) >= 4 },
    { id: 'champion', text: '전국대회 우승', met: (s, y) => s.bestResult[y]?.endsWith('전국대회 우승') ?? false },
  ],
}

const key = (runYear: number, id: string) => `${runYear}:${id}`

export function seasonGoals(s: GameState, runYear: number): SeasonGoal[] {
  return (GOALS[runYear] ?? []).map((g) => ({ id: g.id, text: g.text, done: (s.seasonGoalsDone ?? []).includes(key(runYear, g.id)) }))
}

/** Mark goals met by this month's results; returns the texts of the ones met just now. */
export function checkSeasonGoals(s: GameState, runYear: number): string[] {
  const done = (s.seasonGoalsDone ??= [])
  const out: string[] = []
  for (const g of GOALS[runYear] ?? []) {
    if (done.includes(key(runYear, g.id)) || !g.met(s, runYear)) continue
    done.push(key(runYear, g.id))
    out.push(g.text)
  }
  return out
}
