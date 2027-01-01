// 월간 결산 and 시즌 결산 helpers shared by the report page, the 감독실 card and the 기록 tab.

import { monthAt } from '../engine/calendar.ts'
import { MEMO_LABEL } from '../engine/memo.ts'
import type { GameState, MonthReport, MonthSummary } from '../engine/season.ts'
import { badges } from '../engine/seasonGoal.ts'
import { addLine, emptyLine, emptyTotals, type StatLine, type TeamTotals } from '../engine/stats.ts'
import type { Stat } from '../engine/types.ts'
import { findPlayer } from './players.ts'

/** Several months (a skip) read as one report. */
export function combine(reports: MonthReport[]) {
  const sums = reports.map((r) => r.summary).filter((x): x is MonthSummary => !!x)
  const sumTotals = (pick: (m: MonthSummary) => TeamTotals | null) => {
    const list = sums.map(pick).filter((x): x is TeamTotals => !!x)
    if (list.length === 0) return null
    const t = emptyTotals()
    for (const x of list) for (const k of Object.keys(t) as (keyof TeamTotals)[]) t[k] += x[k]
    return t
  }
  const lines = new Map<string, StatLine>()
  for (const m of sums) for (const { id, line } of m.lines) addLine(lines.get(id) ?? lines.set(id, emptyLine()).get(id)!, line)
  const growth = new Map<string, { id: string; gain: number; stats: Partial<Record<Stat, number>>; focus: Stat[]; drill: MonthSummary['growth'][number]['drill'] }>()
  for (const m of sums) {
    for (const x of m.growth) {
      const g = growth.get(x.id) ?? growth.set(x.id, { id: x.id, gain: 0, stats: {}, focus: x.focus, drill: x.drill }).get(x.id)!
      g.gain += x.gain
      for (const [k, v] of x.top) g.stats[k] = (g.stats[k] ?? 0) + v
      g.focus = x.focus
      g.drill = x.drill
    }
  }
  return {
    first: sums[0],
    last: sums[sums.length - 1],
    team: sumTotals((m) => m.team),
    national: sumTotals((m) => m.national),
    lines: [...lines].map(([id, line]) => ({ id, line })),
    growth: [...growth.values()].sort((a, b) => b.gain - a.gain).slice(0, 6),
  }
}

/** Guesses that missed: one quiet line each, with what was short. */
export const missLines = (s: GameState, reports: MonthReport[]) => reports.flatMap((r) => r.memos ?? []).filter((v) => !v.hit)
  .map((v) => `[${MEMO_LABEL[v.tag]}] ${findPlayer(s, v.playerId)?.name ?? ''} — 이번엔 빗나갔습니다. 이유: ${v.text}.`)

/** Goals met by results. One met by an 각성 is told in that scene instead. */
const goalsIn = (reports: MonthReport[]) => reports.flatMap((r) => r.goalsMet ?? []).filter((x) => x.id !== 'awaken')

/** 월간 결산 opens by itself: games, a draft, a goal, the season's end. */
export const worthOpening = (reports: MonthReport[]) =>
  reports.some((r) => r.games.length > 0 || r.draft.length > 0 || r.month === 12) || goalsIn(reports).length > 0

const NOTE: Record<string, string> = {
  win: '꼴찌 학교의 첫 공식전 승리다.',
  league3: '지난해 꼴찌가 세 번을 이겼다.',
  semi: '권역에서 네 팀만 남은 자리다.',
  national: '전국 여덟 팀만 서는 무대다.',
  last4: '전국 네 팀 안에 들었다.',
  champion: '전국 꼴찌에서 정상까지 왔다.',
}

/** What these months won, at the top of the report: the goals met, then the badges they do not cover. */
export function banners(s: GameState, reports: MonthReport[]): { title: string; note: string; honor?: number }[] {
  const goals = goalsIn(reports)
  const from = s.monthIndex - reports.length
  const fresh = badges(s).filter((b) => b.when !== null && b.when >= from && b.when < s.monthIndex).map((b) => b.id)
  const won = badges(s).filter((b) => b.id in NOTE && fresh.includes(b.id)
    && !goals.some((x) => x.id === b.id) && !(b.id === 'semi' && fresh.includes('national')))
  return [
    ...goals.map((x) => ({ title: `올해 목표 달성 · ${x.text}`, note: NOTE[x.id], honor: x.honor })),
    ...won.map((b) => ({ title: `배지 · ${b.text}`, note: NOTE[b.id] })),
  ]
}

/** 시즌 결산: a school year's ranks, games, 승부처 and judged guesses so far. */
export function recapOf(s: GameState, runYear: number) {
  const months = s.reports.filter((r) => r.runYear === runYear)
  const sums = months.flatMap((r) => r.summary ?? [])
  if (sums.length === 0) return null
  const games = months.flatMap((r) => r.games.map((x) => ({ ...x, month: r.month })))
  const won = games.filter((x) => x.won).length
  return {
    from: sums[0].rankBefore, to: sums[sums.length - 1].rankAfter,
    won, lost: games.length - won,
    calls: games.flatMap((x) => (x.showdowns ?? []).map((note) => ({ ...note, month: x.month }))),
    memos: s.memos.filter((m) => m.judged !== undefined && monthAt(m.judged).runYear === runYear),
  }
}

export const reportTitle = (reports: MonthReport[]) => {
  const a = reports[0]
  const b = reports[reports.length - 1]
  return reports.length > 1 ? `${a.month}월~${b.month}월 결산` : `${b.runYear}년차 ${b.month}월 결산`
}

