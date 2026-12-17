// 기록: season results and every 3rd-year's draft card.

import { bestResultText, currentMonth, userSchool } from '../../engine/season.ts'
import { useRun } from '../gameContext.ts'
import { useNav } from '../nav.tsx'

export function Records() {
  const { state: s } = useRun()
  const nav = useNav()
  const years = [1, 2, 3].filter((y) => y <= currentMonth(s).runYear || s.finished)
  return (
    <main className="app stack-lg">
      <h1 className="title">기록</h1>
      <section className="card stack">
        <h2 className="h2">시즌 성적</h2>
        <ul className="list-plain">
          {years.map((y) => (
            <li key={y} className="spread"><span className="muted">{y}년차</span><span>{bestResultText(s, y) ?? '아직 대회 전'}</span></li>
          ))}
          <li className="spread"><span className="muted">지금 전국 순위</span><span>{s.rank[userSchool(s).id] ?? 64}위</span></li>
        </ul>
      </section>
      <section className="card">
        <h2 className="h2">드래프트</h2>
        {s.draftHistory.length === 0 && <p className="p muted" style={{ marginTop: 8 }}>9월 프로 드래프트가 끝나면 3학년의 카드가 여기 쌓인다.</p>}
        {[...s.draftHistory].reverse().map((d) => (
          <button key={d.playerId} type="button" className="row" onClick={() => nav.push({ kind: 'draft', playerId: d.playerId })}>
            <span className="row__main">
              <span className="row__name">{d.name}</span>
              <span className="row__sub">입학 {d.entryGrade} › 졸업 {d.finalGrade}{d.pick === null && d.path ? ` · ${d.path}` : ''}</span>
            </span>
            <span className={d.pick !== null ? 'btn-text' : 'muted'}>{d.pick !== null ? `${d.round}라운드` : '미지명'}</span>
          </button>
        ))}
      </section>
    </main>
  )
}
