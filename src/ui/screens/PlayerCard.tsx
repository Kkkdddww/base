// 선수 카드 (§10-5, v2.3): who he is, this month's grade and the range of his ceiling (감독의 눈 opens it),
// positions, stats, records, growth and scenes (the §9 clues), starter/ace, position change.

import { setPitcherRole, staffRoles, type PitcherRole } from '../../engine/lineupEdit.ts'
import { useState } from 'react'
import { track } from '../../analytics/index.ts'
import { monthAt } from '../../engine/calendar.ts'
import { EYE, POSITION_LABEL, STAT_LABEL, SYSTEMS, TRANSFER } from '../../engine/constants.ts'
import { adaptationMonths, recommendedFocus } from '../../engine/growth.ts'
import { isLastSummer, monthsLeft } from '../../engine/career.ts'
import { leadOf } from '../../engine/leads.ts'
import { goalText, wantsTalk } from '../../engine/morale.ts'
import { moraleLabel, moraleOf, PERSONALITIES } from '../../engine/personality.ts'
import { currentGrade } from '../../engine/player.ts'
import { canTalk, convertPlayer, currentMonth, isEligible, talkTo, transferOffers, userSchool } from '../../engine/season.ts'
import { BAT_STATS, PITCH_STATS, type FieldPos, type Player, type Stat } from '../../engine/types.ts'
import { Avatar, Chip, Sheet, StatBar, TopBar } from '../components/common.tsx'
import { Icon } from '../components/Icon.tsx'
import { ALL_POSITIONS, cardFor, gradePot, positionGrade, seesAll, traitOf } from '../format.ts'
import { useRun } from '../gameContext.ts'
import { useNav } from '../nav.tsx'
import { findPlayer, isOwn } from '../players.ts'
import { TalentCard } from './TalentCard.tsx'
import { features } from '../unlocks.ts'
import { ceilingOf, isCandidate } from '../candidates.ts'
import { freshmanRumor, windowLabel } from '../../engine/freshScout.ts'
import { kstDateSeed } from '../../engine/rng.ts'
import { previewsUsed, spendPreview } from '../storage.ts'
import { RecordCard } from '../components/StatTable.tsx'

/** Playing time in words (PLAYING_TIME): never a number. */
function playLabel(p: Player): string {
  if (p.career.play === undefined) return '공식전 출전 전'
  const v = p.career.play
  return v >= 0.75 ? '출전 많음' : v >= 0.5 ? '꾸준히 출전' : v >= 0.2 ? '가끔 출전' : '출전 거의 없음'
}

const ROLE_CHOICES: [PitcherRole, string][] = [['ace', '선발'], ['setup', '필승조'], ['closer', '마무리'], ['pen', '계투']]

export function PlayerCard({ id }: { id: string }) {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const p = findPlayer(s, id)
  const [target, setTarget] = useState<FieldPos | 'P' | null>(null)
  const [confirm, setConfirm] = useState(false)

  if (!p) {
    return (
      <main className="app app--bare stack">
        <TopBar title="선수" onBack={nav.back} />
        <p className="p muted">이 선수는 더 이상 명단에 없다.</p>
      </main>
    )
  }

  const own = isOwn(s, p.id)
  const isOffer = transferOffers(s).some((o) => o.player.id === p.id)
  const unlocked = seesAll(s, g.save, p.id)
  const { month } = currentMonth(s)
  const pitcher = p.position === 'P'
  const stats: readonly Stat[] = pitcher ? PITCH_STATS : BAT_STATS
  const set = (k: Stat) => (pitcher ? p.pitch[k as keyof Player['pitch']] : p.bat[k as keyof Player['bat']])
  const cand = isCandidate(s, p.id)
  const win = ceilingOf(s, g.save, p)
  const card = cardFor(s, p)
  const lead = leadOf(p)
  const trait = traitOf(p)
  const mineGrade = SYSTEMS.observation ? gradePot(p) : card.grade

  const unlock = () => {
    track('ad_button_click', { placement: isOffer ? 'transfer_other_positions' : 'locked_position' })
    g.act((_st, save) => { if (!save.unlocked.includes(p.id)) save.unlocked.push(p.id) })
  }

  const doConvert = () => {
    if (!target) return
    g.act((st) => {
      const me = findPlayer(st, p.id)!
      convertPlayer(st, me.id, target)
      st.pinnedStarters = st.pinnedStarters.filter((x) => x !== me.id)
      if (st.aceId === me.id && target !== 'P') st.aceId = null
    }, 'position_change')
    setConfirm(false)
    setTarget(null)
  }

  const setFocus = (focus: Stat[]) => g.act((st) => { const q = findPlayer(st, p.id)!; q.focus = focus; q.manualFocus = true }, 'training')
  const setAuto = () => g.act((st) => { const q = findPlayer(st, p.id)!; q.manualFocus = false; q.focus = recommendedFocus(q) }, 'training')
  const shownFocus = p.manualFocus ? p.focus : recommendedFocus(p)
  const toggleFocus = (k: Stat) => {
    const cur = shownFocus.filter((x) => stats.includes(x))
    setFocus(cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k].slice(-2))
  }

  const pinned = s.pinnedStarters.includes(p.id)
  const staff = pitcher && own ? staffRoles(s) : null
  const role: PitcherRole | null = !staff ? null : staff.ace.id === p.id ? 'ace' : staff.closer?.id === p.id ? 'closer' : staff.setup.some((x) => x.id === p.id) ? 'setup' : 'pen'
  const pinch = s.pinchHitterId === p.id
  const feat = features(s)

  return (
    <main className="app app--bare stack-lg">
      <TopBar title="선수 카드" onBack={nav.back} />
      <section className="card stack">
        <div className="who">
          <Avatar p={p} size={64} />
          <div>
            <h2 className="who__name">{p.name}</h2>
            <p className="p muted">{p.schoolYear}학년{lead?.captain ? ' · 주장' : ''} · {lead && pitcher ? `${lead.hand} ` : ''}{POSITION_LABEL[p.position]}{trait ? ` · [${trait}]` : ''}</p>
            {lead && <p className="p faint">{lead.line}</p>}
          </div>
        </div>
        <div className="hstack" style={{ flexWrap: 'wrap' }}>
          {p.adaptation && <Chip tone="warn">{POSITION_LABEL[p.adaptation.to]} 적응 {p.adaptation.elapsed}/{p.adaptation.months}개월</Chip>}
          {p.transfer && <Chip tone="plain">{p.transfer.from}에서 전학</Chip>}
          {p.transfer && !isEligible(s, p) && <Chip tone="danger">출전 정지 {p.transfer.monthIndex + TRANSFER.ineligibleMonths - s.monthIndex}개월</Chip>}
          {own && monthsLeft(p, month) > 0 && <Chip tone={isLastSummer(month) ? 'warn' : 'plain'}>{isLastSummer(month) ? '마지막 여름 · ' : ''}드래프트까지 {monthsLeft(p, month)}개월</Chip>}
          {pinned && <Chip>주전 고정</Chip>}
          {own && <Chip tone="plain">{playLabel(p)}</Chip>}
          {role && role !== 'pen' && <Chip>{ROLE_CHOICES.find(([r]) => r === role)![1]}</Chip>}
        </div>

        <div className="big-grades">
          <div className={`big-grade ${p.awakened ? 'big-grade--gold' : ''}`}>
            <div className="big-grade__label">현재</div>
            <div className="big-grade__value">{card.label}</div>
            <span className="big-grade__note">{card.reason}</span>
          </div>
          <div className="big-grade big-grade--pot">
            <div className="big-grade__label">최대 잠재력</div>
            <div className={`big-grade__value ${win.exact ? '' : 'big-grade__value--range'}`}>{windowLabel(win)}</div>
            <span className="big-grade__note">{win.exact ? '' : '이 안 어딘가'}</span>
          </div>
        </div>
        {p.awakened && <p className="p" style={{ textAlign: 'center' }}>{monthAt(p.awakened.monthIndex).runYear}년차 {monthAt(p.awakened.monthIndex).month}월 각성 · {p.awakened.from} → {p.awakened.to}</p>}
        {!win.exact && <EyeButton p={p} />}
      </section>

      {cand && <CandidateScout p={p} />}

      {!cand && <section className="card stack">
        <div className="spread">
          <h2 className="h2">{SYSTEMS.observation ? '포지션별 잠재력' : '포지션'}</h2>
          {own && <span className="faint">눌러서 전향 검토</span>}
        </div>
        <div className="pos-grid">
          {ALL_POSITIONS.map((pos) => {
            const grade = positionGrade(s, g.save, p, pos)
            const better = grade !== null && pos !== p.position && gradeRank(grade) < gradeRank(mineGrade)
            const cls = ['pos-cell', pos === p.position && 'pos-cell--current', target === pos && 'pos-cell--target', better && 'pos-cell--better', grade === null && 'pos-cell--locked']
              .filter(Boolean).join(' ')
            return (
              <button key={pos} type="button" className={cls} disabled={(SYSTEMS.observation && grade === null) || !own || pos === p.position}
                onClick={() => setTarget(target === pos ? null : pos)} aria-label={`${POSITION_LABEL[pos]} ${grade ?? '모름'}`}>
                <span className="pos-cell__label">{POSITION_LABEL[pos]}</span>
                <span className="pos-cell__grade">{grade ?? (SYSTEMS.observation ? <Icon name="lock" size={18} /> : '?')}</span>
              </button>
            )
          })}
        </div>
        {!unlocked && (SYSTEMS.observation || isOffer) && ALL_POSITIONS.some((pos) => positionGrade(s, g.save, p, pos) === null) && (
          <button type="button" className="btn-small" onClick={unlock}>{SYSTEMS.observation ? '다른 포지션 잠재력 보기' : '다른 포지션 등급 보기'} · 광고</button>
        )}
        {target && own && (
          <p className="callout p">
            {POSITION_LABEL[target]}로 바꾸면 적응에 {adaptationMonths(p.position, target, month)}개월이 걸린다.
            적응하는 동안은 수비가 잠시 떨어진다.
            {[12, 1, 2].includes(month) ? ' 동계훈련이라 한 달 짧다.' : ' 12~2월 동계훈련에 시작하면 한 달 짧다.'}
          </p>
        )}
      </section>}

      <section className="card stack">
        <h2 className="h2">능력치</h2>
        <p className="p faint">{win.exact ? '진한 막대는 지금, 연한 막대는 이 능력치가 클 수 있는 끝.' : '진한 막대는 지금. 끝은 감독의 눈으로 보인다.'}</p>
        {stats.map((k) => {
          const v = set(k)
          return <StatBar key={k} label={STAT_LABEL[k]} cur={v.cur} cap={win.exact ? v.cap : 0} grade={currentGrade(v.cur)} />
        })}
      </section>

      {(own || p.stats) && <RecordCard p={p} />}

      {SYSTEMS.morale && <PersonCard p={p} own={own} />}

      {SYSTEMS.observation && <TalentCard p={p} own={own} />}

      {own && <GrowthCard p={p} />}

      {own && SYSTEMS.training && (
        <section className="card stack">
          <div className="spread">
            <h2 className="h2">훈련 방향</h2>
            {p.manualFocus
              ? <button type="button" className="btn-text" onClick={setAuto}>추천으로 되돌리기</button>
              : <span className="faint">추천 자동</span>}
          </div>
          <p className="p faint">
            {p.manualFocus ? '직접 고른 방향으로 훈련한다.' : '코치가 매달 더 클 여지가 큰 능력치 2개를 골라 훈련한다. 능력치를 누르면 직접 고른다.'}
            {' '}고른 능력치(최대 2개)는 1.5배, 나머지는 0.75배로 큰다. 클 수 있는 끝은 그대로다.
            {p.talentFocus ? ' 지금은 특화 훈련이 우선이다.' : ''}
          </p>
          <div className="toggle-chips">
            {stats.map((k) => (
              <button key={k} type="button" className={`btn-small ${shownFocus.includes(k) ? 'btn-small--on' : ''}`} aria-pressed={shownFocus.includes(k)} onClick={() => toggleFocus(k)}>
                {STAT_LABEL[k]}
              </button>
            ))}
          </div>
        </section>
      )}

      {own && (
        <section className="card stack">
          <h2 className="h2">기용</h2>
          {pitcher ? (
            <div className="toggle-chips" role="group" aria-label="투수 역할">
              {ROLE_CHOICES.filter(([r]) => feat.staff || r === 'ace' || r === 'pen').map(([r, label]) => (
                <button key={r} type="button" className={`btn-small ${role === r ? 'btn-small--on' : ''}`} aria-pressed={role === r}
                  onClick={() => g.act((st) => { setPitcherRole(st, p.id, r) }, r === 'pen' ? 'setup' : r === 'ace' ? 'ace' : r)}>
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <div className="toggle-chips">
              <button type="button" className={`btn-small ${pinned ? 'btn-small--on' : ''}`} aria-pressed={pinned}
                onClick={() => g.act((st) => { st.pinnedStarters = pinned ? st.pinnedStarters.filter((x) => x !== p.id) : [...st.pinnedStarters, p.id]; if (st.pinchHitterId === p.id) st.pinchHitterId = null }, 'starter')}>
                {pinned ? '주전 고정됨 · 해제' : `${POSITION_LABEL[p.position]} 주전으로 고정`}
              </button>
              {feat.staff && <button type="button" className={`btn-small ${pinch ? 'btn-small--on' : ''}`} aria-pressed={pinch} disabled={pinned}
                onClick={() => g.act((st) => { st.pinchHitterId = pinch ? null : p.id }, 'pinch_hitter')}>
                {pinch ? '대타 지정됨 · 해제' : '대타로 지정'}
              </button>}
            </div>
          )}
          <p className="p faint">
            {!feat.staff ? '공식전에 실제로 나간 만큼 빨리 큰다.' : pitcher
              ? '필승조는 7회부터 접전에 두 이닝씩, 마무리는 9회 이후 1~3점 차로 앞설 때 나온다. 선수단 탭 마운드 칸에서 끌어다 놓아도 된다.'
              : '대타는 벤치에 있을 때만, 공식전 7회 이후 접전에서 약한 타자 대신 한 번 나간다. 지정하지 않으면 클러치로 밝혀진 벤치 선수가 맡는다.'}
            {feat.staff ? ' 성장은 공식전에 실제로 나간 만큼 빨라진다(거의 못 나가면 0.8배, 꾸준히 나가면 1배). 경기가 없는 달은 직전 대회의 출전을 따른다.' : ''}
          </p>
        </section>
      )}

      {own && target && (
        <div className="sticky-bottom">
          <button type="button" className="btn-primary" onClick={() => setConfirm(true)}>{POSITION_LABEL[target]}로 전향하기</button>
        </div>
      )}

      {confirm && target && (
        <Sheet title={`${p.name}, ${POSITION_LABEL[target]}로`} onClose={() => setConfirm(false)}>
          <p className="p muted">
            적응 {adaptationMonths(p.position, target, month)}개월. {MONTHS_WARN.includes(month) ? '이번 달 대회에 낮아진 수비로 뛴다.' : ''}
            {target === 'P' ? ' 투수로 바꾸면 타자 능력은 더 크지 않는다.' : p.position === 'P' ? ' 타자로 바꾸면 투수 능력은 더 크지 않는다.' : ''}
          </p>
          <button type="button" className="btn-primary" onClick={doConvert}>전향하기</button>
          <button type="button" className="btn-text" onClick={() => setConfirm(false)}>취소</button>
        </Sheet>
      )}
    </main>
  )
}

const MONTHS_WARN: number[] = [4, 5, 6, 7, 10]

/** 성격·사기·개인 목표 (고도화 4단계). Other schools' players show their personality only. */
function PersonCard({ p, own }: { p: Player; own: boolean }) {
  const g = useRun()
  const s = g.state
  if (!p.personality) return null
  const def = PERSONALITIES[p.personality]
  const m = moraleOf(p)
  const goal = p.goal
  return (
    <section className="card stack">
      <div className="spread">
        <h2 className="h2">성격 · {def.name}</h2>
        {own && <Chip tone={m <= -2 ? 'danger' : m < 0 ? 'warn' : 'plain'}>사기 {moraleLabel(m)}</Chip>}
      </div>
      <p className="p muted">{def.text}</p>
      {own && goal && (
        <p className="p">
          올해 목표 · {goalText(goal)}
          {goal.state === 'done' ? ' (이뤘다)' : goal.state === 'failed' ? ' (못 이뤘다)' : ''}
        </p>
      )}
      {own && (p.goalsDone?.length ?? 0) > 0 && <p className="p faint">이룬 목표: {p.goalsDone!.join(', ')}</p>}
      {own && (
        <>
          {wantsTalk(p) && <p className="callout p">감독과 이야기하고 싶어 한다.</p>}
          {features(s).talk && <button type="button" className="btn-small" disabled={!canTalk(s, p.id)}
            onClick={() => g.act((st) => talkTo(st, p.id), 'talk')}>
            면담하기 · 관찰 포인트 1
          </button>}
          <p className="p faint">사기는 성장 속도와 공식전 접전 집중력에 영향을 준다. 목표를 이루면 사기가 오르고 더 열심히 한다.</p>
        </>
      )}
    </section>
  )
}
const gradeRank = (g: string) => 'SABCDEF'.indexOf(g[0])

function GrowthCard({ p }: { p: Player }) {
  const { state: s } = useRun()
  const gains = p.career.monthlyGain.slice(-12)
  if (gains.length === 0) {
    return (
      <section className="card stack">
        <h2 className="h2">월간 성장</h2>
        <p className="p faint">한 달이 지나면 성장 기록이 쌓인다.</p>
      </section>
    )
  }
  // Same year only: saying "same ceiling" would give the ceiling away.
  const peers = userSchool(s).players.filter((q) => q.id !== p.id && q.schoolYear === p.schoolYear && q.career.monthlyGain.length > 0)
  const peerAvg = peers.length
    ? peers.reduce((a, q) => a + avg(q.career.monthlyGain.slice(-gains.length)), 0) / peers.length
    : null
  const max = Math.max(...gains, peerAvg ?? 0, 0.5)
  const clues = s.clues.filter((c) => c.playerId === p.id).slice(-4).reverse()
  return (
    <section className="card stack">
      <div className="spread">
        <h2 className="h2">월간 성장</h2>
        {peerAvg !== null && <span className="faint">점선: {p.schoolYear}학년 {peers.length}명 평균</span>}
      </div>
      <div className="bars" role="img" aria-label="최근 월별 성장폭">
        {Array.from({ length: 12 }, (_, i) => {
          const v = gains[i - (12 - gains.length)]
          return <span key={i} className="bars__bar" style={{ height: v === undefined ? 0 : `${(Math.max(0, v) / max) * 100}%`, opacity: v === undefined ? 0 : 1 }} />
        })}
        {peerAvg !== null && <span className="bars__ref" style={{ bottom: `${(peerAvg / max) * 100}%` }} />}
      </div>
      {clues.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="faint">최근에 본 장면</span>
          {clues.map((c, i) => <p key={i} className="scene">{c.runYear}년차 {c.month}월 · {c.text.replace(`${p.name}: `, '')}</p>)}
        </div>
      )}
    </section>
  )
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** 감독의 눈: opens one player's exact ceiling. Free a few times a day, then an ad, then it rests (EYE). */
function EyeButton({ p }: { p: Player }) {
  const g = useRun()
  const [day] = useState(() => kstDateSeed(new Date()))
  const used = previewsUsed(day)
  const free = Math.max(0, EYE.freePerDay - used)
  if (used >= EYE.maxPerDay) return <p className="p faint" style={{ textAlign: 'center' }}>감독의 눈은 오늘은 여기까지.</p>
  const look = () => {
    spendPreview(day)
    if (free === 0) track('ad_button_click', { placement: 'potential_preview' })
    g.act((_st, save) => { save.previewed = [...(save.previewed ?? []), p.id] }, 'eye')
  }
  return (
    <button type="button" className="btn-secondary" onClick={look}>
      감독의 눈으로 보기 · {free > 0 ? `오늘 무료 ${free}회` : '광고'}
    </button>
  )
}

/** Before joining: what his middle-school coach says. */
function CandidateScout({ p }: { p: Player }) {
  return (
    <section className="card stack">
      <h2 className="h2">입부 전</h2>
      <p className="scene">{freshmanRumor(p)}</p>
      <p className="p faint">중학교 감독의 말은 대체로 맞지만 늘 맞지는 않는다.</p>
    </section>
  )
}
