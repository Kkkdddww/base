// 신입생 선택 (§4.7, 첫 시즌 개선 1번): 12 candidates, pick 7. The current grade is plain; the
// ceiling shows only as a window of grades until they join. Looks, previews, the middle-school
// coach and the personality narrow it down. Joining day shows where each one really stood.

import { useState } from 'react'
import { POSITION_LABEL, STARTING_ROSTER } from '../../engine/constants.ts'
import { freshmanRumor, windowLabel, type PotentialWindow } from '../../engine/freshScout.ts'
import { PERSONALITIES } from '../../engine/personality.ts'
import { chooseFreshmen, currentMonth, userSchool } from '../../engine/season.ts'
import { GradeBadge, TopBar } from '../components/common.tsx'
import { candidateWindow } from '../candidates.ts'
import { gradeNow, gradePot } from '../format.ts'
import { useRun } from '../gameContext.ts'
import { useNav } from '../nav.tsx'

const ORDER = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH']

export function RangeBadge({ w }: { w: PotentialWindow }) {
  return <span className={`grade grade--pot grade--sm ${w.exact ? '' : 'grade--range'}`}>{windowLabel(w)}</span>
}

export function Freshmen() {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const [picked, setPicked] = useState<string[]>([])
  const [joined, setJoined] = useState<{ id: string; w: PotentialWindow }[] | null>(null)
  const cands = [...(s.freshmanCandidates ?? [])].sort((a, b) => ORDER.indexOf(a.position) - ORDER.indexOf(b.position))
  const need = STARTING_ROSTER.freshmenPicks
  const { runYear } = currentMonth(s)

  if (joined) return <JoiningDay joined={joined} onDone={nav.back} />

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
    const snap = cands.filter((p) => picked.includes(p.id)).map((p) => ({ id: p.id, w: candidateWindow(s, g.save, p) }))
    g.act((st) => chooseFreshmen(st, picked), 'freshmen')
    setJoined(snap)
  }

  return (
    <main className="app app--bare stack">
      <TopBar title={`${runYear}년차 신입생`} onBack={nav.back} />
      <p className="p muted">
        입부를 원하는 후보 {cands.length}명 중 {need}명을 받는다. 클 수 있는 끝(파란색)은 아직 범위로만 보인다.
        선수 카드에서 관찰하면 범위가 좁아지고, 입부하면 정확히 보인다.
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
                  <span className="row__sub">{POSITION_LABEL[p.position]}{p.personality ? ` · ${PERSONALITIES[p.personality].name}` : ''}</span>
                  <span className="pick-note">{freshmanRumor(p)}</span>
                </span>
                <span className="grade-pair">
                  <GradeBadge grade={gradeNow(p)} size="sm" />
                  <span className="grade-pair__arrow" aria-hidden>›</span>
                  <RangeBadge w={candidateWindow(s, g.save, p)} />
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

/** 입부식: each window collapses to the true ceiling. */
function JoiningDay({ joined, onDone }: { joined: { id: string; w: PotentialWindow }[]; onDone: () => void }) {
  const { state: s } = useRun()
  const players = userSchool(s).players
  const rows = joined.flatMap(({ id, w }) => {
    const p = players.find((x) => x.id === id)
    return p ? [{ p, w }] : []
  })
  const top = rows.filter(({ w, p }) => !w.exact && gradePot(p) === w.hi).length
  return (
    <main className="app app--bare stack">
      <TopBar title="입부식" onBack={onDone} />
      <p className="p muted">이제 이 선수들이 클 수 있는 끝이 정확히 보인다.</p>
      <section className="card">
        {rows.map(({ p, w }) => (
          <div key={p.id} className="reveal-row">
            <span className="row__main">
              <span className="row__name">{p.name}</span>
              <span className="row__sub">{POSITION_LABEL[p.position]}</span>
            </span>
            <span className="grade-pair">
              <RangeBadge w={w} />
              <span className="grade-pair__arrow" aria-hidden>›</span>
              <GradeBadge grade={gradePot(p)} kind="pot" size="sm" />
            </span>
          </div>
        ))}
      </section>
      {top > 0 && <p className="p">범위의 맨 위까지 클 수 있는 선수가 {top}명 있었다.</p>}
      <p className="p faint">보이는 끝까지 실제로 클지는 노력과 멘탈, 기용에 달렸다.</p>
      <div className="sticky-bottom">
        <button type="button" className="btn-primary" onClick={onDone}>감독실로</button>
      </div>
    </main>
  )
}
