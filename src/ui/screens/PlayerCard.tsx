// 선수 카드 (§10-5, v2.3): who he is, this month's grade and the range of his ceiling (감독의 눈 opens it),
// a guess to pin on him (감독 메모), positions (포지션 테스트, then a change), stats, records, growth and
// scenes (the §9 clues), starter/ace.

import { setPitcherRole, staffRoles, type PitcherRole } from '../../engine/lineupEdit.ts'
import { useState } from 'react'
import { track } from '../../analytics/index.ts'
import { monthAt } from '../../engine/calendar.ts'
import type { TestResult } from '../../engine/card.ts'
import { EYE, POSITION_LABEL, STAT_LABEL, SYSTEMS, TRANSFER } from '../../engine/constants.ts'
import { adaptationMonths, recommendedFocus } from '../../engine/growth.ts'
import { isLastSummer, monthsLeft } from '../../engine/career.ts'
import { leadOf } from '../../engine/leads.ts'
import { MEMO_LABEL, openMemo, type MemoTag, type Verdict } from '../../engine/memo.ts'
import { goalText, wantsTalk } from '../../engine/morale.ts'
import { moraleLabel, moraleOf, PERSONALITIES } from '../../engine/personality.ts'
import { currentGrade, currentOverall, overallAt } from '../../engine/player.ts'
import {
  canTalk, convertPlayer, currentMonth, isEligible, memoChoices, memoSlot, pinMemo, talkTo, testPosition, testSlot, transferOffers, userSchool,
} from '../../engine/season.ts'
import { BAT_STATS, PITCH_STATS, type FieldPos, type Player, type Stat } from '../../engine/types.ts'
import { Avatar, Chip, HitLines, Moment, Sheet, StatBar, TopBar } from '../components/common.tsx'
import { Icon } from '../components/Icon.tsx'
import { ALL_POSITIONS, cardFor, gradePot, HIT_LINE, moved, positionGrade, rateText, seesAll, traitOf } from '../format.ts'
import { useBlink, useRun } from '../gameContext.ts'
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
  const [found, setFound] = useState<Found | null>(null)
  const blink = useBlink('card', p)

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
  const settled = s.tests.some((t) => t.playerId === p.id && t.result === 'same')
  // An unknown position can be tested first; without a test left, changing is still one tap away.
  const slot = own && !SYSTEMS.observation ? testSlot(s) : null
  const canTest = target !== null && slot !== null && positionGrade(s, g.save, p, target) === null

  const unlock = () => {
    track('ad_button_click', { placement: isOffer ? 'transfer_other_positions' : 'locked_position' })
    g.act((_st, save) => { if (!save.unlocked.includes(p.id)) save.unlocked.push(p.id) })
  }

  const test = () => {
    if (!target) return
    if (slot === 'ad') track('ad_button_click', { placement: 'position_test' })
    let out: { result: TestResult; verdict: Verdict | null } | undefined
    g.act((st) => { out = testPosition(st, p.id, target) })
    if (!out) return
    track('position_test', { playerId: p.id, pos: target, result: out.result })
    if (out.verdict) track('memo_hit', { playerId: p.id, tag: out.verdict.tag, hit: true })
    setFound({ pos: target, ...out })
    if (out.result !== 'rise') setTarget(null)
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
          {settled && <Chip tone="plain">적성 확인</Chip>}
          {pinned && <Chip>주전 고정</Chip>}
          {own && <Chip tone="plain">{playLabel(p)}</Chip>}
          {role && role !== 'pen' && <Chip>{ROLE_CHOICES.find(([r]) => r === role)![1]}</Chip>}
        </div>

        <div className="big-grades">
          <div className={`big-grade ${p.awakened ? 'big-grade--gold' : ''} ${blink}`}>
            <div className="big-grade__label">현재</div>
            <div className="big-grade__value">{card.label}</div>
            <span className="big-grade__note">{card.reason && moved(s, p) ? '흔들림 · ' : ''}{card.reason}</span>
          </div>
          <div className="big-grade big-grade--pot">
            <div className="big-grade__label">최대 잠재력</div>
            <div className={`big-grade__value ${win.exact ? '' : 'big-grade__value--range'}`}>{windowLabel(win)}</div>
            <span className="big-grade__note">{win.exact ? '' : '이 안 어딘가'}</span>
          </div>
        </div>
        {p.awakened && <p className="p" style={{ textAlign: 'center' }}>{monthAt(p.awakened.monthIndex).runYear}년차 {monthAt(p.awakened.monthIndex).month}월 각성 · {p.awakened.from} → {p.awakened.to}</p>}
        {p.slump !== undefined && own && (
          <p className="p muted">슬럼프라 카드가 한 등급 내려와 있고, 더디게 큰다. {trait === '부담' ? '4번에서 내리면 풀린다.' : '한두 달이면 지나간다.'}</p>
        )}
        {(!win.exact || own) && <div className="tools">{!win.exact && <EyeButton p={p} />}{own && <MemoButton p={p} />}</div>}
      </section>

      {cand && <CandidateScout p={p} />}

      {!cand && <section className="card stack">
        <div className="spread">
          <h2 className="h2">{SYSTEMS.observation ? '포지션별 잠재력' : '포지션'}</h2>
          {own && <span className="faint">{slot === 'free' ? '? 칸을 눌러 하루 세워 보기' : '눌러서 전향 검토'}</span>}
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
        {canTest && <p className="callout p">하루 세워 보면 그 자리의 등급이 보인다. 같은 자리는 한 번만 본다.</p>}
        {target && own && !canTest && (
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
          {canTest && slot === 'free'
            ? <button type="button" className="btn-primary" onClick={test}>{POSITION_LABEL[target]} 포지션 테스트 · 이번 달 무료</button>
            : <button type="button" className="btn-primary" onClick={() => setConfirm(true)}>{POSITION_LABEL[target]}로 전향하기</button>}
          {canTest && (slot === 'free'
            ? <button type="button" className="btn-text btn-wide" onClick={() => setConfirm(true)}>테스트 없이 전향하기</button>
            : <button type="button" className="btn-text btn-wide" onClick={test}>먼저 포지션 테스트 · 광고</button>)}
        </div>
      )}

      {found && <TestMoment p={p} found={found} from={card.label} onClose={() => setFound(null)} />}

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

interface Found { pos: FieldPos | 'P'; result: TestResult; verdict: Verdict | null }

/** How a day in another position went: the card turns over to what he reads there. */
function TestMoment({ p, found: { pos, result, verdict }, from, onClose }: { p: Player; found: Found; from: string; onClose: () => void }) {
  const { state: s, save } = useRun()
  const there = positionGrade(s, save, p, pos) ?? '?'
  const rise = result === 'rise'
  const plain = {
    rise: `${POSITION_LABEL[p.position]} ${from} → ${POSITION_LABEL[pos]} ${there}`,
    // A little better there is not "the best place is here": say so.
    same: overallAt(p, pos) > currentOverall(p) ? '조금 낫지만 옮길 만큼의 차이는 아니다.' : `${POSITION_LABEL[pos]}보다는 지금 자리가 최선.`,
    fall: `${POSITION_LABEL[pos]}에서는 지금만 못하다.`,
  }[result]
  return (
    <Moment p={p} front={{ label: POSITION_LABEL[p.position], grade: from }} back={{ label: POSITION_LABEL[pos], grade: there }} gold={rise}
      headline={rise ? '숨은 재능 발견!' : result === 'same' ? '변화 없음' : '하락'} action="계속" onClose={onClose}
      share={rise ? { type: 'talent_find', story: verdict ? [`내 눈이 맞았다. ${MEMO_LABEL.talent} → ${HIT_LINE.talent}.`, `적중률 ${rateText(s.memos)}`] : ['보이는 숫자가 전부는 아니다.'] } : undefined}>
      {verdict ? <><p className="p" style={{ fontWeight: 700 }}>직감 적중!</p><HitLines v={verdict} name={p.name} /></> : (
        <p className="p muted">{plain}</p>
      )}
    </Moment>
  )
}

/** How each guess is settled, in one line. */
const memoHow = (tag: MemoTag, pitcher: boolean): string => ({
  awaken: '두 달 안에 각성한다',
  slump: '두 달 안에 카드가 세 번 내려앉는다',
  talent: '다른 자리 테스트에서 상승이 나온다',
  killer: pitcher ? '이번 달 첫 두 경기에서 6이닝 2실점 이하' : '이번 달 첫 두 경기에서 한 경기 2안타',
  pivot: '이번 달 그가 나온 승부처를 두 번 이긴다',
  recover: '다음 달에 제 등급으로 돌아온다',
})[tag]

/** 감독 메모: one guess a month, one more for an ad. While it is open the button says what it is. */
function MemoButton({ p }: { p: Player }) {
  const g = useRun()
  const [open, setOpen] = useState(false)
  const s = g.state
  const now = openMemo(s.memos, p.id)
  const slot = memoSlot(s)
  const tags = now || !slot ? [] : memoChoices(s, p)
  if (!now && slot && tags.length === 0) return null
  const pin = (tag: MemoTag) => {
    if (slot === 'ad') track('ad_button_click', { placement: 'memo_slot' })
    g.act((st) => pinMemo(st, p.id, tag))
    track('memo_set', { playerId: p.id, tag })
    setOpen(false)
  }
  return (
    <>
      <button type="button" className="choice" disabled={tags.length === 0} onClick={() => setOpen(true)}>
        감독 메모<small>{now ? `[${MEMO_LABEL[now.tag]}]` : slot === 'free' ? '이번 달 1칸' : slot === 'ad' ? '광고로 한 칸 더' : '다음 달에 1칸'}</small>
      </button>
      {open && (
        <Sheet title={`감독 메모 · ${p.name}`} onClose={() => setOpen(false)}>
          <p className="p muted">{slot === 'ad' ? '이번 달 한 칸은 썼다. 광고를 보면 한 칸 더 쓴다.' : '맞으면 바로 알려 준다. 빗나가도 잃는 것은 없다.'}</p>
          <div className="stack" style={{ gap: 8 }}>
            {tags.map((t) => (
              <button key={t} type="button" className="choice choice--left" onClick={() => pin(t)}>{MEMO_LABEL[t]}<small>{memoHow(t, p.position === 'P')}</small></button>
            ))}
          </div>
          <button type="button" className="btn-text" onClick={() => setOpen(false)}>취소</button>
        </Sheet>
      )}
    </>
  )
}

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

/**
 * 감독의 눈: opens one player's exact ceiling. Free a few times a day, then a full 눈 게이지 opens one,
 * then an ad, then it rests (EYE).
 */
function EyeButton({ p }: { p: Player }) {
  const g = useRun()
  const [day] = useState(() => kstDateSeed(new Date()))
  const used = previewsUsed(day)
  const free = Math.max(0, EYE.freePerDay - used)
  const gauge = free === 0 && g.state.eye >= EYE.gaugeFull
  const rest = !gauge && used >= EYE.maxPerDay
  const look = () => {
    if (!gauge) spendPreview(day)
    if (free === 0 && !gauge) track('ad_button_click', { placement: 'potential_preview' })
    g.act((st, save) => {
      if (gauge) st.eye -= EYE.gaugeFull
      save.previewed = [...(save.previewed ?? []), p.id]
    }, 'eye')
  }
  return (
    <button type="button" className="choice" disabled={rest} onClick={look}>
      감독의 눈<small>{free > 0 ? `오늘 무료 ${free}회` : gauge ? '눈 게이지로 1회' : rest ? '오늘은 여기까지' : '광고'}</small>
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
