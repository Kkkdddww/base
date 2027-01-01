// 감독실 (§10-2, v2.3): year·month, 12-month bar, national rank, this year's goals, the leads, this month.

import { useState } from 'react'
import { track } from '../../analytics/index.ts'
import { monthOfSchoolYear } from '../../engine/calendar.ts'
import { POSITION_LABEL, SCHOOL_COLOR_LABEL, SYSTEMS, TRANSFER } from '../../engine/constants.ts'
import { FACILITIES, FACILITY_IDS, nextCost } from '../../engine/facility.ts'
import { hitRate, MEMO_LABEL, openMemo } from '../../engine/memo.ts'
import { wantsTalk } from '../../engine/morale.ts'
import { currentGrade } from '../../engine/player.ts'
import {
  buildFacility, currentMonth, isEligible, lineupFor, MONTH_INFO, playsThisMonth, userSchool, type GameState, type MonthReport,
} from '../../engine/season.ts'
import { teamStrength } from '../../engine/strength.ts'
import type { Player } from '../../engine/types.ts'
import { TOURNAMENT_NAME } from '../../engine/tournament.ts'
import { Avatar, Chip, EyeGauge, PlayerRow, Sheet } from '../components/common.tsx'
import { talentView } from '../../engine/discovery.ts'
import { betterPosition, cardFor, percent, seesAll, traitOf } from '../format.ts'
import { featured } from '../players.ts'
import { useBlink, useRun } from '../gameContext.ts'
import { clearSave } from '../storage.ts'
import { useNav } from '../nav.tsx'
import { combine, missLines, reportTitle } from '../report.ts'
import { moraleOf } from '../../engine/personality.ts'
import { Icon } from '../components/Icon.tsx'
import { seasonGoals } from '../../engine/seasonGoal.ts'
import { features, monthTasks, type Task } from '../unlocks.ts'
import { Badges } from './Records.tsx'

const SCHOOL_MONTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2]

export function Office() {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const user = userSchool(s)
  const [analysis, setAnalysis] = useState(false)
  const [facilityOpen, setFacilityOpen] = useState(false)

  if (s.finished) return <RunEnd />

  const { runYear, month } = currentMonth(s)
  const info = MONTH_INFO[month]
  const done = monthOfSchoolYear(month)
  const strength = teamStrength(lineupFor(s, user)).total
  const rank = s.rank[user.id] ?? 64
  const pendingFreshmen = s.freshmanCandidates !== null
  const inIt = playsThisMonth(s)
  const open = features(s)
  const goals = s.finished ? [] : seasonGoals(s, runYear)
  const tasks = monthTasks(s, g.save)
  const runTask = (t: Task) => {
    track('decision', { type: 'task_click' })
    if ('tab' in t.go) nav.setTab(t.go.tab)
    else if ('page' in t.go) nav.push(t.go.page)
    else {
      setFacilityOpen(true)
      window.setTimeout(() => document.getElementById('facility')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
    }
  }

  // Complaints: only the two unhappiest get a badge; the rest are one line (첫 시즌 보완 3번).
  const unhappy = SYSTEMS.morale ? user.players.filter(wantsTalk).sort((a, b) => moraleOf(a) - moraleOf(b)) : []
  const badged = new Set(unhappy.slice(0, 2).map((p) => p.id))
  const watch = user.players.flatMap((p) => {
    const notes: { tone: 'warn' | 'primary' | 'plain' | 'danger'; text: string }[] = []
    if (badged.has(p.id)) notes.push({ tone: 'danger', text: '불만 · 면담 원함' })
    if (p.slump !== undefined) notes.push({ tone: 'danger', text: '슬럼프' })
    const memo = openMemo(s.memos, p.id)
    if (memo) notes.push({ tone: 'warn', text: `메모 · ${MEMO_LABEL[memo.tag]}` })
    if (p.adaptation) notes.push({ tone: 'warn', text: `${p.adaptation.to === 'P' ? '투수' : '새 포지션'} 적응 ${p.adaptation.elapsed}/${p.adaptation.months}개월` })
    if (p.transfer && !isEligible(s, p)) notes.push({ tone: 'plain', text: `전학 출전 정지 ${p.transfer.monthIndex + TRANSFER.ineligibleMonths - s.monthIndex}개월` })
    if (SYSTEMS.observation) {
      if (!p.adaptation && betterPosition(p, seesAll(s, g.save, p.id))) notes.push({ tone: 'warn', text: '다른 포지션 잠재력이 더 높다' })
      for (const text of new Set(talentView(s.discovery, p).leads.filter((l) => !l.closed && l.stage >= 1 && l.stage <= 2).map((l) => (l.stage === 1 ? '이상 징후' : '재능 추정')))) {
        notes.push({ tone: 'warn', text })
      }
    }
    return notes.length ? [{ p, notes }] : []
  }).slice(0, 6)

  return (
    <main className="app stack-lg">
      <section className="stack">
        <div className="spread">
          <h1 className="title">{runYear}년차 {month}월</h1>
          <span className="honor"><EyeGauge n={s.eye} /> 명예 {s.honor}</span>
        </div>
        <div className="months" aria-label={`올해 ${done + 1}번째 달`}>
          {SCHOOL_MONTHS.map((m, i) => <span key={m} className={i < done ? 'done' : i === done ? 'now' : ''} />)}
        </div>
        <div className="months-labels" aria-hidden>{SCHOOL_MONTHS.map((m) => <span key={m}>{m}</span>)}</div>
      </section>

      <section className="stat-pair">
        <div className="kpi"><div className="kpi__label">{month === 3 ? '지난해 전국 순위' : '전국 순위'}</div><div className="kpi__value">{rank}위</div></div>
        <div className="kpi">
          <div className="kpi__label">팀 전력</div>
          <div className="kpi__value">{currentGrade(strength)} <span className="faint">{strength.toFixed(0)}</span></div>
        </div>
      </section>

      {goals.length > 0 && (
        <section className="goals" aria-label="올해 목표">
          <span className="eyebrow">올해 목표</span>
          {goals.map((x) => (
            <span key={x.id} className={`goal ${x.done ? 'goal--done' : ''}`}>
              {x.done ? <Icon name="check" size={16} label="달성" /> : <span className="goal__dot" aria-hidden />}
              {x.text}{!x.done && x.need > 1 && <span className="faint">{x.now}/{x.need}</span>}
            </span>
          ))}
        </section>
      )}

      <Leads />

      <section className="card stack">
        <div className="spread">
          <h2 className="h2">이번 달: {info.event}</h2>
          {info.tournament && (inIt ? <Chip tone="warn">대회</Chip> : <Chip tone="plain">출전 없음</Chip>)}
        </div>
        {info.decision && (month !== 3 || pendingFreshmen) && (inIt || !info.tournament) && <p className="p muted">결정할 것: {info.decision}</p>}
        {month === 6 && inIt && user.players.some((p) => p.schoolYear === 3) && (
          <p className="p faint">3학년에게는 마지막 여름이다. 세우면 {SYSTEMS.morale ? '사기와 ' : ''}드래프트 노출이 오르고, 1·2학년을 세우면 그들이 더 빨리 큰다.</p>
        )}
        {SYSTEMS.observation && <p className="p muted">관찰 포인트 {s.observation.points}개 남음 · 선수 카드에서 관찰·포지션 테스트{open.talk ? '·면담' : ''}에 쓴다. 다음 달이면 사라진다.</p>}
        {tasks.length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <span className="eyebrow">이번 달 할 일</span>
            {tasks.map((t) => (
              <button key={t.id} type="button" className="task" onClick={() => runTask(t)}>
                <span>{t.text}</span>
                <b>{t.action} ›</b>
              </button>
            ))}
          </div>
        )}
        {pendingFreshmen && <p className="callout p">신입생 후보 12명이 기다린다. 7명을 골라야 시즌이 시작된다.</p>}
        {info.tournament && inIt && (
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
          {unhappy.length > 2 && <p className="p faint">그 밖에 {unhappy.length - 2}명도 출전 기회를 원한다. 공식전에 내보내면 풀린다.</p>}
        </section>
      )}

      {open.rival && <RivalCard />}
      {open.facility && <FacilityCard open={facilityOpen} setOpen={setFacilityOpen} />}

      {/* The month's one decision stays in reach, however long the page above it gets. */}
      <div className="dock">
        {pendingFreshmen ? (
          <button type="button" className="btn-primary" onClick={() => nav.push({ kind: 'freshmen' })}>신입생 고르기</button>
        ) : (
          <div className="foot-pair">
            <button type="button" className="btn-secondary" onClick={() => g.advance(true, s.monthIndex)}>다음 대회까지</button>
            <button type="button" className="btn-primary" onClick={() => g.advance(false, s.monthIndex)}>이번 달 진행</button>
          </div>
        )}
      </div>

      {analysis && <OpponentSheet onClose={() => setAnalysis(false)} />}
    </main>
  )
}

/** 주연: who they are this month, one tap from their cards. */
function Leads() {
  const { state: s } = useRun()
  const nav = useNav()
  const players = featured(s)
  if (players.length === 0) return null
  return (
    <section className="card" aria-label="우리 팀의 주연" style={{ padding: 'var(--space-4) var(--space-2)' }}>
      <h2 className="h2" style={{ padding: '0 var(--space-3) var(--space-1)' }}>우리 팀의 주연</h2>
      <div className="leads">
        {players.map((p) => <Lead key={`${s.monthIndex}:${p.id}`} p={p} onClick={() => nav.push({ kind: 'player', id: p.id })} />)}
      </div>
    </section>
  )
}

function Lead({ p, onClick }: { p: Player; onClick: () => void }) {
  const { state: s } = useRun()
  const blink = useBlink('lead', p)
  const c = cardFor(s, p)
  return (
    <button type="button" className={`lead ${blink}`} onClick={onClick}>
      <Avatar p={p} size={48} />
      <b>{p.name}</b>
      <span>{POSITION_LABEL[p.position]} <b>{c.label}</b>{c.reason && <span aria-label={c.reason}>{c.reason.endsWith('↑') ? '↑' : '↓'}</span>}</span>
      <span>{p.awakened ? '각성' : traitOf(p)}</span>
    </button>
  )
}

/** The last month in one card; the full 월간 결산 is a page. */
function Reports({ reports }: { reports: MonthReport[] }) {
  const nav = useNav()
  const { state } = useRun()
  const games = reports.flatMap((r) => r.games)
  const wins = games.filter((x) => x.won).length
  const c = combine(reports)
  const lines = [...missLines(state, reports), ...reports.flatMap((r) => [...r.lines, ...(SYSTEMS.observation ? r.discoveries : [])])]
  return (
    <section className="card stack">
      <div className="spread">
        <h2 className="h2">{reportTitle(reports)}</h2>
        {games.length > 0 && <Chip tone="plain">{wins}승 {games.length - wins}패</Chip>}
      </div>
      {c.first && c.last && c.first.rankBefore !== c.last.rankAfter && (
        <p className="report-line">전국 {c.first.rankBefore}위 → {c.last.rankAfter}위</p>
      )}
      {lines.slice(0, 3).map((l, i) => <p key={i} className="report-line">{l}</p>)}
      {c.growth[0] && <p className="report-line muted">가장 많이 큰 선수: {userSchool(state).players.find((p) => p.id === c.growth[0].id)?.name ?? '-'} +{c.growth[0].gain.toFixed(1)}</p>}
      <button type="button" className="btn-small" onClick={() => nav.push({ kind: 'report' })}>결산 자세히 보기</button>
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

/** "투수 왕국", plus 라이벌 / 발굴형 tags while those systems are on. */
function styleOf(s: GameState, id: string): string {
  const x = s.schools.find((y) => y.id === id)!
  if (x.isUser) return '우리 학교'
  return [SCHOOL_COLOR_LABEL[x.color], SYSTEMS.observation && x.scouting && '발굴형', SYSTEMS.rival && x.id === s.rivalId && '라이벌'].filter(Boolean).join(' · ')
}

/** 지역 라이벌 (고도화 7단계). */
function RivalCard() {
  const { state: s } = useRun()
  const [more, setMore] = useState(false)
  const rival = s.schools.find((x) => x.id === s.rivalId)
  if (!rival) return null
  const user = userSchool(s)
  const { w, l } = s.rivalRecord
  return (
    <section className="card stack">
      <button type="button" className="fold" aria-expanded={more} onClick={() => setMore(!more)}>
        <span className="h2">라이벌 · {rival.name}</span>
        <span className="muted">{w}승 {l}패 ›</span>
      </button>
      {more && (
        <>
          <p className="p muted">{styleOf(s, rival.id)} · 전국 {s.rank[rival.id]}위 (우리 {s.rank[user.id]}위)</p>
          <p className="p faint">이기면 선수단 사기가 오른다. 매년 11월 정기전이 있고, 시즌을 라이벌보다 높은 순위로 마치면 라이벌도 선수 모집에 힘을 쏟는다.</p>
        </>
      )}
    </section>
  )
}

/** 학교 시설 (고도화 7단계): budget from every month and from results. */
function FacilityCard({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const g = useRun()
  const s = g.state
  const affordable = FACILITY_IDS.some((id) => { const c = nextCost(s.facilities, id); return c !== null && s.budget >= c })
  if (!open) {
    return (
      <section className="card" id="facility">
        <button type="button" className="fold" aria-expanded={false} onClick={() => setOpen(true)}>
          <span className="h2">학교 시설</span>
          <span className="muted">지원금 {s.budget} · {affordable ? '지을 수 있다' : '아직 모자란다'} ›</span>
        </button>
      </section>
    )
  }
  return (
    <section className="card stack" id="facility">
      <button type="button" className="fold" aria-expanded onClick={() => setOpen(false)}>
        <span className="h2">학교 시설</span>
        <span className="muted">지원금 {s.budget} ‹</span>
      </button>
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
  const drafted = s.draftHistory.filter((d) => d.pick !== null).sort((a, b) => a.pick! - b.pick!)
  const calls = s.reports.flatMap((r) => r.games).flatMap((x) => x.showdowns ?? [])
  const memo = hitRate(s.memos)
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
          <li className="spread"><span className="muted">감독의 눈 적중률</span><span>{memo.of > 0 ? `${percent(memo.hit, memo.of)}%` : '-'}</span></li>
          <li className="spread"><span className="muted">승부처</span><span>{calls.length}번 중 {calls.filter((x) => x.good).length}번 성공</span></li>
          <li className="spread"><span className="muted">명예</span><span>{s.honor}</span></li>
        </ul>
        <p className="p faint">명예의 전당에 기록했다.</p>
      </section>
      <Badges />
      <section className="card">
        <h2 className="h2">내가 프로에 보낸 선수</h2>
        {drafted.length === 0 && <p className="p muted">이번에는 지명된 선수가 없다.</p>}
        {drafted.map((d) => (
          <button key={d.playerId} type="button" className="row" onClick={() => nav.push({ kind: 'draft', playerId: d.playerId })}>
            <span className="row__main">
              <span className="row__name">{d.name}</span>
              <span className="row__sub">입학 {d.entryGrade} › 졸업 {d.finalGrade}</span>
            </span>
            <span className="btn-text">{d.round}라운드</span>
          </button>
        ))}
      </section>
      <div className="dock">
        <div className="foot-pair">
          <button type="button" className="btn-secondary" onClick={() => { clearSave(); g.quit() }}>로비로</button>
          <button type="button" className="btn-primary" onClick={() => g.start()}>다시 도전</button>
        </div>
      </div>
    </main>
  )
}
