// 신입생 선택 (§4.7): 12 candidates, pick 7. Current grade is visible to everyone; the ceiling is
// what this manager sees.

import { useState } from 'react'
import { POSITION_LABEL, STARTING_ROSTER } from '../../engine/constants.ts'
import { chooseFreshmen, currentMonth } from '../../engine/season.ts'
import { GradeBadge, TopBar } from '../components/common.tsx'
import { gradeNow, gradePot } from '../format.ts'
import { useRun } from '../gameContext.ts'
import { useNav } from '../nav.tsx'

const ORDER = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH']

export function Freshmen() {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const [picked, setPicked] = useState<string[]>([])
  const cands = [...(s.freshmanCandidates ?? [])].sort((a, b) => ORDER.indexOf(a.position) - ORDER.indexOf(b.position))
  const need = STARTING_ROSTER.freshmenPicks
  const { runYear } = currentMonth(s)

  if (!s.freshmanCandidates) {
    return (
      <main className="app app--bare stack-lg">
        <TopBar title="신입생" onBack={nav.back} />
        <p className="p muted">올해 신입생은 이미 입부했다.</p>
      </main>
    )
  }

  const toggle = (id: string) =>
    setPicked((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : xs.length < need ? [...xs, id] : xs))

  const confirm = () => {
    g.act((st) => chooseFreshmen(st, picked), 'freshmen')
    nav.back()
  }

  return (
    <main className="app app--bare stack">
      <TopBar title={`${runYear}년차 신입생`} onBack={nav.back} />
      <p className="p muted">
        입부를 원하는 후보 {cands.length}명 중 {need}명을 받는다. 지금 실력(회색)과 이 선수가 클 수 있는 끝(파란색)을 같이 본다.
      </p>
      {runYear > 1 && s.reputation >= 0.3 && (
        <p className="callout p">작년 성적이 알려져 지원자 수준이 높아졌다.</p>
      )}
      <div className="stack" style={{ gap: 8 }}>
        {cands.map((p) => {
          const on = picked.includes(p.id)
          return (
            <div key={p.id} className="hstack" style={{ alignItems: 'stretch' }}>
              <button type="button" className={`pick-card ${on ? 'pick-card--on' : ''}`} aria-pressed={on} onClick={() => toggle(p.id)}>
                <span className="row__main">
                  <span className="row__name">{p.name}</span>
                  <span className="row__sub">{POSITION_LABEL[p.position]}</span>
                </span>
                <span className="grade-pair">
                  <GradeBadge grade={gradeNow(p)} size="sm" />
                  <span className="grade-pair__arrow" aria-hidden>›</span>
                  <GradeBadge grade={gradePot(p)} kind="pot" size="sm" />
                </span>
              </button>
              <button type="button" className="btn-small" style={{ whiteSpace: 'nowrap' }} onClick={() => nav.push({ kind: 'player', id: p.id })}>자세히</button>
            </div>
          )
        })}
      </div>
      <div className="sticky-bottom">
        <button type="button" className="btn-primary" disabled={picked.length !== need} onClick={confirm}>
          {picked.length === need ? `이 ${need}명으로 입부` : `${need - picked.length}명 더 고르기 (${picked.length}/${need})`}
        </button>
      </div>
    </main>
  )
}
