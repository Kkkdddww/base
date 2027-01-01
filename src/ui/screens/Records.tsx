// 기록: the seasons one by one, the badges of the run, and every 3rd-year's draft card.

import { hitRate } from '../../engine/memo.ts'
import { bestResultText, currentMonth } from '../../engine/season.ts'
import { badges, type Badge } from '../../engine/seasonGoal.ts'
import { TACTIC_LABEL } from '../../engine/showdown.ts'
import { Icon, type IconName } from '../components/Icon.tsx'
import { monthLabel, percent } from '../format.ts'
import { useRun } from '../gameContext.ts'
import { useNav } from '../nav.tsx'
import { findPlayer } from '../players.ts'
import { recapOf } from '../report.ts'

export function Records() {
  const { state: s } = useRun()
  const nav = useNav()
  const now = currentMonth(s).runYear
  return (
    <main className="app stack-lg">
      <h1 className="title">기록</h1>
      <section className="card">
        <h2 className="h2">시즌 성적</h2>
        {[1, 2, 3].filter((y) => y <= now || s.finished).map((y) => (
          <details key={y} className="year" open={y === now && !s.finished}>
            <summary><b>{y}년차</b><span>{bestResultText(s, y) ?? '아직 대회 전'}</span><Icon name="chevron" size={18} /></summary>
            <div className="stack"><SeasonRecap year={y} /></div>
          </details>
        ))}
      </section>
      <Badges />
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

/** 시즌 결산: where the year started and ended, how often the manager read it right, every 승부처 called. */
export function SeasonRecap({ year }: { year: number }) {
  const { state: s } = useRun()
  const r = recapOf(s, year)
  if (!r) return <p className="p muted">첫 달이 지나면 여기에 쌓인다.</p>
  const memo = hitRate(r.memos)
  const good = r.calls.filter((x) => x.good).length
  return (
    <>
      <div className="stat-pair">
        <div className="kpi"><div className="kpi__label">전국 순위</div><div className="kpi__value">{r.from} › {r.to}위</div></div>
        <div className="kpi"><div className="kpi__label">공식전</div><div className="kpi__value">{r.won}승 {r.lost}패</div></div>
      </div>
      {memo.of > 0 && <p className="p spread"><span>감독의 눈 적중률 <b>{percent(memo.hit, memo.of)}%</b></span><span className="muted">{memo.of}번 중 {memo.hit}번</span></p>}
      {r.calls.length > 0 && (
        <>
          <p className="p spread"><span>승부처 성공률 <b>{percent(good, r.calls.length)}%</b></span><span className="muted">{r.calls.length}번 중 {good}번</span></p>
          <ul className="calls">
            {r.calls.map((x, i) => (
              <li key={i} className={x.good ? 'calls__good' : ''}>
                <span>{x.month}월 {x.text}</span>
                <span>{findPlayer(s, x.playerId)?.name} {TACTIC_LABEL[x.tactic]}</span>
                <b>{x.good ? '성공' : '실패'}</b>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

const BADGE_ICON: Record<Badge['id'], IconName> = {
  find: 'scout', win: 'ball', hit: 'eye', awaken: 'star', year1: 'check', semi: 'medal', national: 'flag', champion: 'records',
}

/** The firsts of this run: won ones lit, with the month. */
export function Badges() {
  const { state: s } = useRun()
  const list = badges(s)
  return (
    <section className="card stack">
      <div className="spread">
        <h2 className="h2">배지</h2>
        <span className="muted">{list.filter((b) => b.when !== null).length}/{list.length}</span>
      </div>
      <ul className="badges">
        {list.map((b) => (
          <li key={b.id} className={b.when !== null ? 'badges__on' : ''}>
            <span className="badges__disc"><Icon name={BADGE_ICON[b.id]} /></span>
            <b>{b.text}</b>
            <small>{b.when !== null ? monthLabel(b.when) : '아직'}</small>
          </li>
        ))}
      </ul>
    </section>
  )
}
