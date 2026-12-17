// 감독실 (§10-2): year·month, 12-month bar, national rank, this month, players to watch, next month.

import { useState } from 'react'
import { track } from '../../analytics/index.ts'
import { monthOfSchoolYear } from '../../engine/calendar.ts'
import { SCHOOL_COLOR_LABEL, TRANSFER } from '../../engine/constants.ts'
import { FACILITIES, FACILITY_IDS, nextCost } from '../../engine/facility.ts'
import { wantsTalk } from '../../engine/morale.ts'
import { currentGrade } from '../../engine/player.ts'
import {
  buildFacility, currentMonth, isEligible, lineupFor, MONTH_INFO, userSchool, type GameState, type MonthReport,
} from '../../engine/season.ts'
import { teamStrength } from '../../engine/strength.ts'
import { TOURNAMENT_NAME } from '../../engine/tournament.ts'
import { Chip, PlayerRow, Sheet } from '../components/common.tsx'
import { talentView } from '../../engine/discovery.ts'
import { betterPosition } from '../format.ts'
import { useRun } from '../gameContext.ts'
import { clearSave } from '../storage.ts'
import { useNav } from '../nav.tsx'

const SCHOOL_MONTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2]

export function Office() {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const user = userSchool(s)
  const [analysis, setAnalysis] = useState(false)

  if (s.finished) return <RunEnd />

  const { runYear, month } = currentMonth(s)
  const info = MONTH_INFO[month]
  const done = monthOfSchoolYear(month)
  const strength = teamStrength(lineupFor(s, user)).total
  const rank = s.rank[user.id] ?? 64
  const pendingFreshmen = s.freshmanCandidates !== null
  const transferOpen = s.transferOffers !== null && s.transferOffers.length > 0

  const watch = user.players.flatMap((p) => {
    const notes: { tone: 'warn' | 'primary' | 'plain' | 'danger'; text: string }[] = []
    if (wantsTalk(p)) notes.push({ tone: 'danger', text: '불만 · 면담 원함' })
    if (p.adaptation) notes.push({ tone: 'warn', text: `${p.adaptation.to === 'P' ? '투수' : '새 포지션'} 적응 ${p.adaptation.elapsed}/${p.adaptation.months}개월` })
    if (p.transfer && !isEligible(s, p)) notes.push({ tone: 'plain', text: `전학 출전 정지 ${p.transfer.monthIndex + TRANSFER.ineligibleMonths - s.monthIndex}개월` })
    if (!p.adaptation && betterPosition(p)) notes.push({ tone: 'warn', text: '다른 포지션 잠재력이 더 높다' })
    for (const text of new Set(talentView(s.discovery, p).leads.filter((l) => !l.closed && l.stage >= 1 && l.stage <= 2).map((l) => (l.stage === 1 ? '이상 징후' : '재능 추정')))) {
      notes.push({ tone: 'warn', text })
    }
    return notes.length ? [{ p, notes }] : []
  }).slice(0, 6)

  return (
    <main className="app stack-lg">
      <section className="stack">
        <div className="spread">
          <h1 className="title">{runYear}년차 {month}월</h1>
          <span className="muted">{user.name}</span>
        </div>
        <div className="months" aria-label={`올해 ${done + 1}번째 달`}>
          {SCHOOL_MONTHS.map((m, i) => <span key={m} className={i < done ? 'done' : i === done ? 'now' : ''} />)}
        </div>
        <div className="months-labels" aria-hidden>{SCHOOL_MONTHS.map((m) => <span key={m}>{m}</span>)}</div>
      </section>

      <section className="stat-pair">
        <div className="kpi"><div className="kpi__label">전국 순위</div><div className="kpi__value">{rank}위</div></div>
        <div className="kpi">
          <div className="kpi__label">팀 전력</div>
          <div className="kpi__value">{currentGrade(strength)} <span className="faint">{strength.toFixed(0)}</span></div>
        </div>
      </section>

      <section className="card stack">
        <div className="spread">
          <h2 className="h2">이번 달: {info.event}</h2>
          {info.tournament && <Chip tone="warn">대회</Chip>}
        </div>
        {info.decision && <p className="p muted">결정할 것: {info.decision}</p>}
        {month === 6 && user.players.some((p) => p.schoolYear === 3) && (
          <p className="p faint">3학년에게는 마지막 여름이다. 세우면 사기와 드래프트 노출이 오르고, 1·2학년을 세우면 그들이 더 빨리 큰다.</p>
        )}
        <p className="p muted">관찰 포인트 {s.observation.points}개 남음 · 선수 카드에서 관찰·포지션 테스트·면담에 쓴다. 다음 달이면 사라진다.</p>
        {pendingFreshmen ? (
          <>
            <p className="callout p">신입생 후보 12명이 기다린다. 7명을 골라야 시즌이 시작된다.</p>
            <button type="button" className="btn-primary" onClick={() => nav.push({ kind: 'freshmen' })}>신입생 고르기</button>
          </>
        ) : (
          <>
            {transferOpen && (
              <button type="button" className="callout callout--warn" style={{ border: 0, textAlign: 'left', cursor: 'pointer' }} onClick={() => nav.setTab('scout')}>
                <b>전학 창구가 열렸다</b>
                <span>다른 학교 선수 {s.transferOffers!.length}명이 전학을 원한다. 이번 달이 지나면 닫힌다.</span>
              </button>
            )}
            <button type="button" className="btn-primary" onClick={() => g.advance(false, s.monthIndex)}>다음 달로</button>
            <button type="button" className="btn-text" onClick={() => g.advance(true, s.monthIndex)}>다음 대회까지 넘기기</button>
          </>
        )}
        {info.tournament && !pendingFreshmen && (
          <button type="button" className="btn-small" onClick={() => { track('ad_button_click', { placement: 'opponent_analysis' }); setAnalysis(true) }}>
            {TOURNAMENT_NAME[info.tournament]} 상대 전력 분석 · 광고
          </button>
        )}
      </section>

      {g.lastReports.length > 0 && <Reports reports={g.lastReports} />}

      {watch.length > 0 && (
        <section className="card">
          <h2 className="h2">챙겨야 할 선수</h2>
          {watch.map(({ p, notes }) => (
            <PlayerRow key={p.id} p={p} onClick={() => nav.push({ kind: 'player', id: p.id })}
              sub={notes.map((n) => <Chip key={n.text} tone={n.tone}>{n.text}</Chip>)} />
          ))}
        </section>
      )}

      <RivalCard />
      <FacilityCard />

      {analysis && <OpponentSheet onClose={() => setAnalysis(false)} />}
    </main>
  )
}

function Reports({ reports }: { reports: MonthReport[] }) {
  const nav = useNav()
  const last = reports[reports.length - 1]
  return (
    <section className="card stack">
      <h2 className="h2">{reports.length > 1 ? `${reports[0].month}월~${last.month}월 결과` : `${last.month}월 결과`}</h2>
      {reports.map((r) => (
        <div key={`${r.runYear}-${r.month}`} className="stack" style={{ gap: 6 }}>
          {reports.length > 1 && <span className="faint">{r.month}월</span>}
          {r.lines.map((l, i) => <p key={i} className="report-line">{l}</p>)}
          {r.games.length > 0 && (
            <ul className="list-plain" style={{ gap: 4 }}>
              {r.games.map((gm, i) => (
                <li key={i} className="game">
                  <span className="muted">{gm.round} · {gm.opponent}</span>
                  <span className={`game__result ${gm.won ? 'game__result--win' : ''}`}>{gm.won ? '승' : '패'} {gm.score}</span>
                </li>
              ))}
            </ul>
          )}
          {r.discoveries.length > 0 && (
            <div className="stack" style={{ gap: 4 }}>
              <span className="faint">경기에서 본 것</span>
              {r.discoveries.map((h, i) => <p key={i} className="report-line">{h}</p>)}
            </div>
          )}
          {r.highlights.length > 0 && (
            <div className="stack" style={{ gap: 4 }}>
              <span className="faint">하이라이트</span>
              {r.highlights.map((h, i) => <p key={i} className="report-line">{h}</p>)}
            </div>
          )}
          {r.draft.length > 0 && (
            <div className="stack" style={{ gap: 4 }}>
              {r.draft.map((d) => (
                <button key={d.playerId} type="button" className="row" onClick={() => nav.push({ kind: 'draft', playerId: d.playerId })}>
                  <span className="row__main">
                    <span className="row__name">{d.name}</span>
                    <span className="row__sub">{d.pick !== null ? `${d.round}라운드 전체 ${d.pick}순위` : '미지명 · 대학 진학'}</span>
                  </span>
                  <span className="btn-text">카드 보기</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      {last.clues.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="faint">훈련장에서</span>
          {reports.flatMap((r) => r.clues).slice(-4).map((c, i) => <p key={i} className="scene">{c.text}</p>)}
        </div>
      )}
    </section>
  )
}

function OpponentSheet({ onClose }: { onClose: () => void }) {
  const { state: s } = useRun()
  const user = userSchool(s)
  const rows = s.schools
    .filter((x) => x.region === user.region)
    .map((x) => ({ x, v: teamStrength(lineupFor(s, x)).total }))
    .sort((a, b) => b.v - a.v)
  return (
    <Sheet title={`${user.region} 권역 전력`} onClose={onClose}>
      <ul className="list-plain">
        {rows.map(({ x, v }) => (
          <li key={x.id} className="spread" style={x.isUser ? { fontWeight: 800, color: 'var(--color-primary-strong)' } : undefined}>
            <span>{x.name} <span className="faint">{s.rank[x.id] ?? '-'}위 · {styleOf(s, x.id)}</span></span>
            <span>{currentGrade(v)} · {v.toFixed(0)}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="btn-primary" onClick={onClose}>닫기</button>
    </Sheet>
  )
}

/** "투수 왕국", plus 라이벌 / 발굴형 tags. */
function styleOf(s: GameState, id: string): string {
  const x = s.schools.find((y) => y.id === id)!
  if (x.isUser) return '우리 학교'
  return [SCHOOL_COLOR_LABEL[x.color], x.scouting && '발굴형', x.id === s.rivalId && '라이벌'].filter(Boolean).join(' · ')
}

/** 지역 라이벌 (고도화 7단계). */
function RivalCard() {
  const { state: s } = useRun()
  const rival = s.schools.find((x) => x.id === s.rivalId)
  if (!rival) return null
  const user = userSchool(s)
  const { w, l } = s.rivalRecord
  return (
    <section className="card stack">
      <div className="spread">
        <h2 className="h2">라이벌 · {rival.name}</h2>
        <span className="muted">{w}승 {l}패</span>
      </div>
      <p className="p muted">{styleOf(s, rival.id)} · 전국 {s.rank[rival.id]}위 (우리 {s.rank[user.id]}위)</p>
      <p className="p faint">이기면 선수단 사기가 오른다. 매년 11월 정기전이 있고, 시즌을 라이벌보다 높은 순위로 마치면 라이벌도 선수 모집에 힘을 쏟는다.</p>
    </section>
  )
}

/** 학교 시설 (고도화 7단계): budget from every month and from results. */
function FacilityCard() {
  const g = useRun()
  const s = g.state
  return (
    <section className="card stack">
      <div className="spread">
        <h2 className="h2">학교 시설</h2>
        <span className="muted">지원금 {s.budget}</span>
      </div>
      <p className="p faint">지원금은 매달 조금씩, 대회에서 순위 점수를 딸 때마다 더 들어온다.</p>
      <ul className="list-plain">
        {FACILITY_IDS.map((id) => {
          const level = s.facilities[id]
          const cost = nextCost(s.facilities, id)
          return (
            <li key={id} className="stack" style={{ gap: 4 }}>
              <div className="spread">
                <span><b>{FACILITIES[id].name}</b> <span className="faint">{level === 0 ? '없음' : `${level}단계`}</span></span>
                {cost !== null && (
                  <button type="button" className="btn-small" disabled={s.budget < cost} onClick={() => g.act((st) => buildFacility(st, id), 'facility')}>
                    {level === 0 ? '짓기' : '확장'} · {cost}
                  </button>
                )}
              </div>
              <span className="faint">{FACILITIES[id].effect(Math.max(1, level === 0 ? 1 : cost === null ? level : level + 1))}{level > 0 && cost !== null ? ' (확장 후)' : level === 0 ? ' (지으면)' : ''}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function RunEnd() {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const user = userSchool(s)
  const results = [1, 2, 3].map((y) => ({ y, text: s.bestResult[y]?.split('|')[1] ?? '-' }))
  const drafted = s.draftHistory.filter((d) => d.pick !== null)
  return (
    <main className="app stack-lg">
      <section className="card stack">
        <h1 className="title">3년의 결산</h1>
        <div className="stat-pair">
          <div className="kpi"><div className="kpi__label">최종 전국 순위</div><div className="kpi__value">{s.rank[user.id] ?? 64}위</div></div>
          <div className="kpi"><div className="kpi__label">프로 지명</div><div className="kpi__value">{drafted.length}명</div></div>
        </div>
        <ul className="list-plain">
          {results.map((r) => <li key={r.y} className="spread"><span className="muted">{r.y}년차</span><span>{r.text}</span></li>)}
        </ul>
        <p className="p faint">명예의 전당에 기록했다.</p>
      </section>
      <section className="card">
        <h2 className="h2">내가 키운 선수들</h2>
        {s.draftHistory.map((d) => (
          <button key={d.playerId} type="button" className="row" onClick={() => nav.push({ kind: 'draft', playerId: d.playerId })}>
            <span className="row__main">
              <span className="row__name">{d.name}</span>
              <span className="row__sub">입학 {d.entryGrade} › 졸업 {d.finalGrade}</span>
            </span>
            <span className="muted">{d.pick !== null ? `${d.round}R` : '미지명'}</span>
          </button>
        ))}
      </section>
      <button type="button" className="btn-primary" onClick={() => { clearSave(); g.quit() }}>로비로</button>
    </main>
  )
}
