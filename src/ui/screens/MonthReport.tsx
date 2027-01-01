// 월간 결산: what this month (or the skipped months) did. Games and the national average in
// tournament months, the player of the month, who grew most, the month's scenes, what comes next.

import { STAT_LABEL, SYSTEMS } from '../../engine/constants.ts'
import { MEMO_LABEL } from '../../engine/memo.ts'
import { currentGrade } from '../../engine/player.ts'
import { TRAINING_NAME } from '../../engine/mastery.ts'
import { currentMonth, MONTH_INFO, userSchool, type MonthSummary } from '../../engine/season.ts'
import { TACTIC_LABEL } from '../../engine/showdown.ts'
import { battingRates, era, innings, rate3, type StatLine, type TeamTotals } from '../../engine/stats.ts'
import { hitText, rateText } from '../format.ts'
import { banners, combine, missLines, reportTitle } from '../report.ts'
import type { Player, Stat } from '../../engine/types.ts'
import { Avatar, Chip, TopBar } from '../components/common.tsx'
import { useRun } from '../gameContext.ts'
import { useNav } from '../nav.tsx'
import { findPlayer } from '../players.ts'
import { SeasonRecap } from './Records.tsx'

/** One line about the ranks: change, and how it compares to what the team's strength predicts. */
function rankLine(first: MonthSummary, last: MonthSummary): string {
  const moved = first.rankBefore - last.rankAfter
  const change = moved > 0 ? `${moved}계단 올랐다` : moved < 0 ? `${-moved}계단 내려갔다` : '그대로다'
  const gap = last.strengthRank - last.rankAfter
  const vs = gap >= 5 ? '전력보다 잘 싸우고 있다' : gap <= -5 ? '전력만큼 성적이 나지 않고 있다' : '전력만큼 하고 있다'
  return `전국 ${last.rankAfter}위, ${change}. 팀 전력은 전국 ${last.strengthRank}위라 ${vs}.`
}

/** Lead with how much the team grew; say nothing when it did not (3rd-years leaving, etc.). */
function strengthLine(before: number | undefined, after: number | undefined, losing: boolean): string | null {
  if (before === undefined || after === undefined || after - before < 0.5) return null
  const a = currentGrade(before)
  const b = currentGrade(after)
  return a !== b
    ? `팀 전력이 ${a}에서 ${b}가 됐다 (${before.toFixed(0)} → ${after.toFixed(0)}).`
    : `팀 전력 ${before.toFixed(0)} → ${after.toFixed(0)}. ${losing ? '지는 동안에도 팀은 크고 있다' : '팀이 크고 있다'}.`
}

const playerScore = (l: StatLine) => ({
  bat: l.pa >= 4 ? l.h + l.xbh + 3 * l.hr + l.bb + l.rbi + l.sb - 0.3 * l.k : -1,
  pitch: l.outs >= 6 ? l.outs / 3 - 1.5 * l.er + 0.3 * l.pk + 2 * l.w + 2 * l.sv : -1,
})

const tag = (p: Player) => (p.transfer ? '전학 온 ' : p.conversions.length > 0 ? '전향한 ' : '')

export function MonthReportPage() {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const reports = g.lastReports
  if (reports.length === 0) return null
  const c = combine(reports)
  const user = userSchool(s)
  const player = (id: string) => findPlayer(s, id)
  const games = reports.flatMap((r) => r.games)
  const wins = games.filter((x) => x.won).length

  // Player of the month: best game contribution, else the biggest grower.
  const best = c.lines
    .map(({ id, line }) => ({ id, line, ...playerScore(line) }))
    .flatMap((x) => [{ ...x, kind: 'bat' as const, score: x.bat }, { ...x, kind: 'pitch' as const, score: x.pitch }])
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)[0]
  const mvp = best ? player(best.id) : undefined
  const grower = c.growth[0] ? player(c.growth[0].id) : undefined

  const { runYear, month } = currentMonth(s)
  const next = MONTH_INFO[month]
  const season = reports.find((r) => r.month === 12)
  const growthLine = strengthLine(c.first?.strengthBefore, c.last?.strengthAfter, wins * 2 < games.length)
  const growers = SYSTEMS.training ? c.growth : c.growth.slice(0, 3)
  const found = SYSTEMS.observation ? reports.flatMap((r) => r.discoveries) : []
  // Signs first: they are the ones worth following up.
  const clues = reports.flatMap((r) => r.clues).reverse()
  const scenes = [...clues.filter((x) => x.sign), ...clues.filter((x) => !x.sign)].slice(0, 4)
  const hits = reports.flatMap((r) => r.memos ?? []).filter((v) => v.hit)
  const misses = missLines(s, reports)
  const judged = hits.length + misses.length
  const monthRate = `${hits.length}/${judged} (${Math.round((100 * hits.length) / Math.max(1, judged))}%)`

  return (
    <main className="app app--bare stack-lg">
      <TopBar title={reportTitle(reports)} onBack={nav.back} />

      {banners(s, reports).map((b) => (
        <div key={b.title} className="goal-met">
          {b.title}
          <small>{b.note}</small>
          {b.honor && <span>{runYear}년차 목표를 모두 이뤘다 · 명예 +{b.honor}</span>}
        </div>
      ))}

      {season && (
        <section className="card stack">
          <h2 className="h2">{season.runYear}년차 시즌 결산</h2>
          <SeasonRecap year={season.runYear} />
        </section>
      )}

      <section className="card stack">
        {growthLine && <p className="p" style={{ fontWeight: 700 }}>{growthLine}</p>}
        {games.length > 0 && (
          <div className="stat-pair">
            <div className="kpi"><div className="kpi__label">전적</div><div className="kpi__value">{wins}승 {games.length - wins}패</div></div>
            <div className="kpi"><div className="kpi__label">전국 순위</div><div className="kpi__value">{c.last?.rankAfter ?? s.rank[user.id]}위</div></div>
          </div>
        )}
        {c.first && c.last && <p className="p">{rankLine(c.first, c.last)}</p>}
        {games.length > 0 && (
          <ul className="list-plain" style={{ gap: 4 }}>
            {games.map((gm, i) => (
              <li key={i} className="game">
                <span className="muted">{gm.round} · {gm.opponent}</span>
                <span className={`game__result ${gm.won ? 'game__result--win' : ''}`}>{gm.won ? '승' : '패'} {gm.score}</span>
                {gm.showdowns?.map((x, k) => (
                  <small key={k} className="game__call">{x.text}, {TACTIC_LABEL[x.tactic]}{x.auto ? '(맡김)' : ''} {x.good ? '성공' : '실패'}</small>
                ))}
              </li>
            ))}
          </ul>
        )}
        {reports.some((r) => r.highlights.length > 0) && (
          <div className="stack" style={{ gap: 4 }}>
            <span className="faint">하이라이트</span>
            {reports.flatMap((r) => r.highlights).slice(0, 5).map((h, i) => <p key={i} className="report-line">{h}</p>)}
          </div>
        )}
      </section>

      {(mvp || grower) && (
        <section className="card stack">
          <span className="eyebrow">이번 달의 한 사람</span>
          {mvp && best ? (
            <>
              <button type="button" className="row" onClick={() => nav.push({ kind: 'player', id: mvp.id })}>
                <span className="row__who">
                  <Avatar p={mvp} />
                  <span className="row__main">
                    <span className="row__name">{tag(mvp)}{mvp.name}</span>
                    <span className="row__sub">{mvp.schoolYear}학년 · {best.kind === 'pitch' ? '투수' : '타자'}</span>
                  </span>
                </span>
                <span className="kpi__value">{best.kind === 'pitch' ? era(best.line.er, best.line.outs).toFixed(2) : rate3(battingRates(best.line).avg)}</span>
              </button>
              <p className="p muted">{best.kind === 'pitch'
                ? `${best.line.app}경기 ${innings(best.line.outs)}이닝, 자책 ${best.line.er}, 삼진 ${best.line.pk}${best.line.w ? `, ${best.line.w}승` : ''}${best.line.sv ? `, ${best.line.sv}세이브` : ''}`
                : `${best.line.ab}타수 ${best.line.h}안타${best.line.hr ? ` ${best.line.hr}홈런` : ''}, ${best.line.rbi}타점${best.line.bb ? `, 볼넷 ${best.line.bb}` : ''}${best.line.sb ? `, 도루 ${best.line.sb}` : ''}`}</p>
            </>
          ) : grower && (
            <button type="button" className="row" onClick={() => nav.push({ kind: 'player', id: grower.id })}>
              <span className="row__who">
                <Avatar p={grower} />
                <span className="row__main">
                  <span className="row__name">{tag(grower)}{grower.name}</span>
                  <span className="row__sub">{grower.schoolYear}학년 · 이번 달 가장 많이 컸다</span>
                </span>
              </span>
            </button>
          )}
        </section>
      )}

      {hits.length + misses.length > 0 && (
        <section className="card stack">
          <h2 className="h2">감독 메모</h2>
          <p className="p muted">이번 달 적중 {monthRate} · 통산 {rateText(s.memos)}</p>
          {hits.map((v) => <p key={`${v.playerId}${v.tag}`} className="report-line"><b>적중</b> {hitText(v, MEMO_LABEL[v.tag], player(v.playerId)?.name ?? '')}</p>)}
          {misses.map((l) => <p key={l} className="report-line">{l}</p>)}
        </section>
      )}

      {found.length + scenes.length > 0 && (
        <section className="card stack">
          <h2 className="h2">{SYSTEMS.observation ? '발견과 단서' : '이번 달 장면'}</h2>
          {found.map((h, i) => <p key={`d${i}`} className="report-line">{h}</p>)}
          {scenes.map((cl, i) => (player(cl.playerId)
            ? <button key={`c${i}`} type="button" className="scene scene--open" onClick={() => nav.push({ kind: 'player', id: cl.playerId })}>{cl.text} ›</button>
            : <p key={`c${i}`} className="scene">{cl.text}</p>))}
        </section>
      )}

      {growers.length > 0 && (
        <section className="card stack">
          <h2 className="h2">{SYSTEMS.training ? '훈련 성과' : '많이 큰 선수'}</h2>
          {growers.map((x) => {
            const p = player(x.id)
            if (!p) return null
            const top = (Object.entries(x.stats) as [Stat, number][]).sort((a, b) => b[1] - a[1]).slice(0, 2)
            const how = x.drill ? TRAINING_NAME[x.drill] : x.focus.length ? `${x.focus.map((k) => STAT_LABEL[k]).join('·')} 훈련` : '방향 없음'
            return (
              <button key={x.id} type="button" className="row" onClick={() => nav.push({ kind: 'player', id: x.id })}>
                <span className="row__main">
                  <span className="row__name">{p.name}</span>
                  <span className="row__sub">{SYSTEMS.training ? `${how} · ` : ''}{top.map(([k, v]) => `${STAT_LABEL[k]} +${v.toFixed(1)}`).join(' · ')}</span>
                </span>
                <span className="kpi__value" style={{ fontSize: 17 }}>+{x.gain.toFixed(1)}</span>
              </button>
            )
          })}
          <p className="p faint">오른쪽은 능력치 합이 오른 폭. 같은 훈련을 해도 선수마다 크는 폭이 다르다.</p>
        </section>
      )}

      {c.team && c.national && <Performance team={c.team} national={c.national} />}

      {reports.some((r) => r.lines.length > 0 || r.draft.length > 0) && (
        <section className="card stack">
          <h2 className="h2">선수단 소식</h2>
          {reports.flatMap((r) => r.lines).map((l, i) => <p key={i} className="report-line">{l}</p>)}
          {reports.flatMap((r) => r.draft).map((d) => (
            <button key={d.playerId} type="button" className="row" onClick={() => nav.push({ kind: 'draft', playerId: d.playerId })}>
              <span className="row__main">
                <span className="row__name">{d.name}</span>
                <span className="row__sub">{d.pick !== null ? `${d.round}라운드 전체 ${d.pick}순위` : `미지명 · ${d.path ?? '대학 진학'}`}</span>
              </span>
              <span className="btn-text">카드 보기</span>
            </button>
          ))}
        </section>
      )}

      {!s.finished && (
        <section className="card stack">
          <div className="spread">
            <h2 className="h2">다음: {runYear}년차 {month}월 · {next.event}</h2>
            {next.tournament && <Chip tone="warn">대회</Chip>}
          </div>
          {next.decision && <p className="p muted">결정할 것: {next.decision}</p>}
          {s.freshmanCandidates && <p className="p muted">신입생 후보 12명 중 7명을 골라야 한다.</p>}
          {s.transferOffers && s.transferOffers.length > 0 && <p className="p muted">전학 창구가 열렸다. 이번 달이 지나면 닫힌다.</p>}
        </section>
      )}

      <div className="sticky-bottom">
        <button type="button" className="btn-primary" onClick={nav.back}>감독실로</button>
      </div>
    </main>
  )
}

/** 경기력: our rates against the national average of every official game this month. */
function Performance({ team, national }: { team: TeamTotals; national: TeamTotals }) {
  const us = battingRates(team)
  const all = battingRates(national)
  const per = (t: TeamTotals, k: 'runs' | 'runsAllowed' | 'errors') => t[k] / Math.max(1, t.games)
  const rows: [string, string, string][] = [
    ['타율', rate3(us.avg), rate3(all.avg)],
    ['출루율', rate3(us.obp), rate3(all.obp)],
    ['장타율', rate3(us.slg), rate3(all.slg)],
    ['경기당 득점', per(team, 'runs').toFixed(1), per(national, 'runs').toFixed(1)],
    ['평균자책', era(team.earnedAllowed, team.outs).toFixed(2), era(national.earnedAllowed, national.outs).toFixed(2)],
    ['경기당 실책', per(team, 'errors').toFixed(1), per(national, 'errors').toFixed(1)],
  ]
  const notes: string[] = []
  const ops = us.ops - all.ops
  if (ops >= 0.04) notes.push('타선은 전국 평균보다 잘 쳤다.')
  else if (ops <= -0.04) notes.push('타선이 전국 평균에 못 미쳤다. 타순을 볼 때다.')
  const ra = per(team, 'runsAllowed') - per(national, 'runsAllowed')
  if (ra <= -0.7) notes.push('마운드가 평균보다 점수를 덜 내줬다.')
  else if (ra >= 0.7) notes.push(`평균보다 경기당 ${ra.toFixed(1)}점을 더 내줬다. 선발을 다시 볼 만하다.`)
  const err = per(team, 'errors') - per(national, 'errors')
  if (err >= 0.5) notes.push('실책이 평균보다 많았다. 수비 좋은 선수를 세워 보자.')
  if (team.games <= 3) notes.push(`${team.games}경기뿐이라 운이 크게 섞인 숫자다.`)
  return (
    <section className="card stack">
      <h2 className="h2">경기력</h2>
      <div className="stat-table" role="table" aria-label="팀 기록과 전국 평균">
        <div className="stat-table__row stat-table__row--3 stat-table__head" role="row">
          <span role="columnheader" />
          <span role="columnheader">우리</span>
          <span role="columnheader">전국 평균</span>
        </div>
        {rows.map(([label, a, b]) => (
          <div key={label} className="stat-table__row stat-table__row--3" role="row">
            <span role="rowheader">{label}</span><span><b>{a}</b></span><span className="muted">{b}</span>
          </div>
        ))}
      </div>
      {notes.map((n, i) => <p key={i} className="report-line">{n}</p>)}
    </section>
  )
}
