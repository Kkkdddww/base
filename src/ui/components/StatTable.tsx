// 선수 기록 tables: batting and pitching lines by run year, with a total row.

import { addLine, battingRates, emptyLine, era, innings, rate3, type StatLine } from '../../engine/stats.ts'
import type { Player } from '../../engine/types.ts'
import { useRun } from '../gameContext.ts'

const batted = (l: StatLine) => l.pa > 0
const pitched = (l: StatLine) => l.app > 0

export function BattingTable({ rows }: { rows: [string, StatLine][] }) {
  return (
    <div className="stat-table" role="table" aria-label="타격 기록">
      <div className="stat-table__row stat-table__head" role="row">
        {['', '경기', '타율', '출루', '장타', '홈런', '타점', '도루'].map((h) => <span key={h} role="columnheader">{h}</span>)}
      </div>
      {rows.map(([label, l]) => {
        const r = battingRates(l)
        return (
          <div key={label} className="stat-table__row" role="row">
            <span role="rowheader">{label}</span>
            <span>{l.g}</span><span>{rate3(r.avg)}</span><span>{rate3(r.obp)}</span><span>{rate3(r.slg)}</span>
            <span>{l.hr}</span><span>{l.rbi}</span><span>{l.sb}</span>
          </div>
        )
      })}
    </div>
  )
}

export function PitchingTable({ rows }: { rows: [string, StatLine][] }) {
  return (
    <div className="stat-table" role="table" aria-label="투구 기록">
      <div className="stat-table__row stat-table__head" role="row">
        {['', '등판', '이닝', '자책', 'ERA', '승패세', '삼진', '볼넷'].map((h) => <span key={h} role="columnheader">{h}</span>)}
      </div>
      {rows.map(([label, l]) => (
        <div key={label} className="stat-table__row" role="row">
          <span role="rowheader">{label}</span>
          <span>{l.app}{l.gs ? `(${l.gs})` : ''}</span><span>{innings(l.outs)}</span><span>{l.er}</span><span>{era(l.er, l.outs).toFixed(2)}</span>
          <span>{l.w}-{l.l}-{l.sv}</span><span>{l.pk}</span><span>{l.pbb}</span>
        </div>
      ))}
    </div>
  )
}

/** 선수 카드 "기록": official games by year and in total. */
export function RecordCard({ p }: { p: Player }) {
  const { state } = useRun()
  const years = Object.keys(p.stats ?? {}).map(Number).sort((a, b) => a - b)
  if (!state) return null
  if (years.length === 0) {
    return (
      <section className="card stack">
        <h2 className="h2">기록</h2>
        <p className="p faint">아직 공식전 기록이 없다. 대회와 라이벌 정기전 기록이 쌓인다.</p>
      </section>
    )
  }
  const rows = years.map((y) => [`${y}년차`, p.stats![y]] as [string, StatLine])
  const total = rows.reduce((a, [, l]) => addLine(a, l), emptyLine())
  const withTotal = rows.length > 1 ? [...rows, ['통산', total] as [string, StatLine]] : rows
  const bat = withTotal.filter(([, l]) => batted(l))
  const pit = withTotal.filter(([, l]) => pitched(l))
  return (
    <section className="card stack">
      <h2 className="h2">기록</h2>
      {bat.length > 0 && <BattingTable rows={bat} />}
      {pit.length > 0 && <PitchingTable rows={pit} />}
      {bat.length === 0 && pit.length === 0 && <p className="p faint">경기에 나섰지만 타석·등판은 아직 없다.</p>}
      <p className="p faint">공식전만 센다. 한 해에 열 경기 남짓이라 숫자가 크게 흔들린다. 평균자책은 실책으로 내준 점수를 뺀 값.</p>
    </section>
  )
}
