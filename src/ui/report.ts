// 월간 결산 helpers shared by the report page and the 감독실 card.

import type { MonthReport, MonthSummary } from '../engine/season.ts'
import { addLine, emptyLine, emptyTotals, type StatLine, type TeamTotals } from '../engine/stats.ts'
import type { Stat } from '../engine/types.ts'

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

export const reportTitle = (reports: MonthReport[]) => {
  const a = reports[0]
  const b = reports[reports.length - 1]
  return reports.length > 1 ? `${a.month}월~${b.month}월 결산` : `${b.runYear}년차 ${b.month}월 결산`
}

