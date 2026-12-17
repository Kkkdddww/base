// 선수단 (§10-3, §10-4): lineup on a field, batting order by tapping two players, pitchers, bench;
// and the player list with filters.

import { useState } from 'react'
import { POSITION_LABEL, POSITION_SHORT } from '../../engine/constants.ts'
import { isEligible, lineupFor, userSchool } from '../../engine/season.ts'
import { startersOf } from '../../engine/school.ts'
import type { FieldPos, Player, Tactics } from '../../engine/types.ts'
import { Chip, GradeBadge, PlayerRow } from '../components/common.tsx'
import { Icon } from '../components/Icon.tsx'
import { betterPosition, gradeNow } from '../format.ts'
import { useRun } from '../gameContext.ts'
import { useNav } from '../nav.tsx'
import { talentView } from '../../engine/discovery.ts'

/** Discovered talents by name; open leads as a plain "이상 징후 / 재능 추정" mark (never a name early). */
function TalentChips({ p }: { p: Player }) {
  const { state } = useRun()
  const leads = talentView(state.discovery, p).leads.filter((l) => !l.closed)
  return <>{leads.map((l, i) => <Chip key={i} tone={l.stage >= 3 ? 'primary' : 'warn'}>{l.stage >= 3 ? l.title : l.stageLabel}</Chip>)}</>
}

const SPOT: Record<FieldPos | 'P', [number, number]> = {
  C: [50, 90], P: [50, 63], '1B': [77, 58], '2B': [64, 41], SS: [36, 41], '3B': [23, 58], LF: [19, 19], CF: [50, 11], RF: [81, 19],
}

/** Last tab, so coming back from a player card returns to the same view. */
let lastTab: 'lineup' | 'list' = 'lineup'

export function Roster() {
  const [tab, setTabState] = useState<'lineup' | 'list'>(lastTab)
  const setTab = (t: 'lineup' | 'list') => {
    lastTab = t
    setTabState(t)
  }
  return (
    <main className="app stack-lg">
      <h1 className="title">선수단</h1>
      <div className="segment" role="group" aria-label="선수단 보기">
        <button type="button" aria-pressed={tab === 'lineup'} onClick={() => setTab('lineup')}>라인업</button>
        <button type="button" aria-pressed={tab === 'list'} onClick={() => setTab('list')}>선수 목록</button>
      </div>
      {tab === 'lineup' ? <Lineup /> : <List />}
    </main>
  )
}

function Lineup() {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const user = userSchool(s)
  const lineup = lineupFor(s, user)
  const [sel, setSel] = useState<string | null>(null)
  const fielders = lineup.batters.filter((p) => p.position !== 'DH')
  const dh = lineup.batters.find((p) => p.position === 'DH')
  const starters = startersOf(lineup)
  const bench = user.players.filter((p) => !starters.has(p.id))
  const pitchers = user.players.filter((p) => p.position === 'P')
  const open = (id: string) => nav.push({ kind: 'player', id })

  const tapOrder = (id: string) => {
    if (sel === null) return setSel(id)
    if (sel === id) return setSel(null)
    const ids = lineup.batters.map((p) => p.id)
    const a = ids.indexOf(sel)
    const b = ids.indexOf(id)
    ;[ids[a], ids[b]] = [ids[b], ids[a]]
    g.act((st) => { st.battingOrder = ids }, 'batting_order')
    setSel(null)
  }

  return (
    <>
      <section className="card stack">
        <div className="field" aria-label="수비 위치">
          <svg viewBox="0 0 100 90" preserveAspectRatio="none" aria-hidden>
            <path d="M50 82 L78 56 L50 30 L22 56 Z" fill="#D9C7A6" stroke="#fff" strokeWidth="0.8" />
            <path d="M50 82 L4 36 M50 82 L96 36" stroke="#fff" strokeWidth="0.6" />
          </svg>
          {fielders.map((p) => <Spot key={p.id} p={p} pos={p.position as FieldPos} onClick={() => open(p.id)} />)}
          <Spot p={lineup.ace} pos="P" onClick={() => open(lineup.ace.id)} />
        </div>
        {dh && (
          <div className="spread">
            <span className="muted">지명타자</span>
            <button type="button" className="btn-text" onClick={() => open(dh.id)}>{dh.name} · {gradeNow(dh)}</button>
          </div>
        )}
        <p className="p faint">주황색 테두리: 다른 포지션 잠재력이 더 높은 선수. 주전을 바꾸려면 선수 카드에서 주전으로 고정한다.</p>
      </section>

      <section className="card stack">
        <div className="spread">
          <h2 className="h2">타순</h2>
          <button type="button" className="btn-text" disabled={!s.battingOrder} onClick={() => g.act((st) => { st.battingOrder = null }, 'batting_order')}>
            추천 타순
          </button>
        </div>
        <p className="p faint">{sel ? '바꿀 다른 선수를 누르세요.' : '두 선수를 차례로 누르면 자리를 바꾼다.'}</p>
        <ol className="list-plain">
          {lineup.batters.map((p, i) => (
            <li key={p.id}>
              <button type="button" className={`row ${sel === p.id ? 'row--selected' : ''}`} onClick={() => tapOrder(p.id)} aria-pressed={sel === p.id}>
                <span className="hstack">
                  <span className="order__num">{i + 1}</span>
                  <span className="row__main">
                    <span className="row__name">{p.name}</span>
                    <span className="row__sub">{POSITION_LABEL[p.position]}</span>
                  </span>
                </span>
                {sel === p.id ? <Icon name="swap" /> : <GradeBadge grade={gradeNow(p)} size="sm" />}
              </button>
            </li>
          ))}
        </ol>
      </section>

      <TacticsCard />

      <section className="card">
        <h2 className="h2">투수</h2>
        {pitchers.map((p) => (
          <PlayerRow key={p.id} p={p} onClick={() => open(p.id)}
            sub={<>{p.id === lineup.ace.id && <Chip>{s.aceId ? '에이스' : '선발'}</Chip>}{p.id === lineup.closer?.id && <Chip>마무리</Chip>}{!isEligible(s, p) && <Chip tone="danger">출전 정지</Chip>}<TalentChips p={p} /></>} />
        ))}
      </section>

      {bench.length > 0 && (
        <section className="card">
          <h2 className="h2">벤치</h2>
          {bench.filter((p) => p.position !== 'P').map((p) => (
            <PlayerRow key={p.id} p={p} onClick={() => open(p.id)} sub={<>{p.id === lineup.pinchHitter?.id && <Chip>대타</Chip>}{!isEligible(s, p) && <Chip tone="danger">출전 정지</Chip>}<TalentChips p={p} /></>} />
          ))}
        </section>
      )}
    </>
  )
}

const OFFENSE: { v: Tactics['offense']; label: string; note: string }[] = [
  { v: 'swing', label: '강공', note: '치게 둔다.' },
  { v: 'smallBall', label: '번트 작전', note: '7회 이후 1점 차 안팎, 무사에 주자가 있으면 약한 타자가 번트를 댄다. 발이 빠르면 내야안타도 난다.' },
  { v: 'running', label: '도루 적극', note: '1루 주자가 자주 뛴다. 발 빠른 팀이면 득점이 늘고, 느린 팀이면 주자만 잃는다.' },
]
const PITCHING: { v: Tactics['pitching']; label: string; note: string }[] = [
  { v: 'long', label: '선발을 길게', note: '선발이 한 이닝 더 던진다. 에이스가 불펜보다 강할 때. 대회에서는 더 지친다.' },
  { v: 'normal', label: '보통', note: '선발은 체력만큼 던진다.' },
  { v: 'quick', label: '빨리 바꾼다', note: '선발을 한 이닝 반 일찍 내린다. 불펜이 선발보다 강할 때.' },
]

/** 작전 (고도화 6단계): policies set before games. The manager doesn't play the game (§1). */
function TacticsCard() {
  const g = useRun()
  const t = g.state.tactics
  const set = (next: Partial<Tactics>) => g.act((st) => { st.tactics = { ...st.tactics, ...next } }, 'tactics')
  return (
    <section className="card stack">
      <h2 className="h2">작전</h2>
      <span className="faint">공격</span>
      <div className="toggle-chips">
        {OFFENSE.map((o) => (
          <button key={o.v} type="button" className={`btn-small ${t.offense === o.v ? 'btn-small--on' : ''}`} aria-pressed={t.offense === o.v} onClick={() => set({ offense: o.v })}>{o.label}</button>
        ))}
      </div>
      <p className="p faint">{OFFENSE.find((o) => o.v === t.offense)!.note}</p>
      <span className="faint">투수 교체</span>
      <div className="toggle-chips">
        {PITCHING.map((o) => (
          <button key={o.v} type="button" className={`btn-small ${t.pitching === o.v ? 'btn-small--on' : ''}`} aria-pressed={t.pitching === o.v} onClick={() => set({ pitching: o.v })}>{o.label}</button>
        ))}
      </div>
      <p className="p faint">{PITCHING.find((o) => o.v === t.pitching)!.note}</p>
      <span className="faint">토너먼트 에이스 운용</span>
      <div className="toggle-chips">
        <button type="button" className={`btn-small ${!g.state.saveAce ? 'btn-small--on' : ''}`} aria-pressed={!g.state.saveAce} onClick={() => g.act((st) => { st.saveAce = false }, 'ace')}>매 경기 투입</button>
        <button type="button" className={`btn-small ${g.state.saveAce ? 'btn-small--on' : ''}`} aria-pressed={g.state.saveAce} onClick={() => g.act((st) => { st.saveAce = true }, 'ace')}>4강까지 아끼기</button>
      </div>
      <p className="p faint">예선·본선·가을 대회에서 4강 전까지 두 번째 투수가 선발로 나가고, 에이스는 덜 지친 채 4강과 결승을 맡는다. 두 번째 투수가 에이스와 비슷할 때만 남는 장사다. 차이가 크면 초반에 떨어질 수 있다.</p>
    </section>
  )
}

function Spot({ p, pos, onClick }: { p: Player; pos: FieldPos | 'P'; onClick: () => void }) {
  const better = betterPosition(p) !== null
  const [x, y] = SPOT[pos]
  return (
    <button type="button" className={`field__spot ${better ? 'field__spot--better' : ''}`} style={{ left: `${x}%`, top: `${y}%` }} onClick={onClick}
      aria-label={`${POSITION_LABEL[pos]} ${p.name} ${gradeNow(p)}${better ? ', 다른 포지션 잠재력이 더 높음' : ''}`}>
      <span className="faint" style={{ fontSize: 11 }}>{POSITION_SHORT[pos]}</span>
      <b>{p.name} {gradeNow(p)}</b>
    </button>
  )
}

type Filter = 'all' | 'pitch' | 'field' | 'convert'
const FILTERS: [Filter, string][] = [['all', '전체'], ['pitch', '투수'], ['field', '야수'], ['convert', '전향 후보']]

function List() {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const [f, setF] = useState<Filter>('all')
  const players = userSchool(s).players.filter((p) =>
    f === 'all' ? true : f === 'pitch' ? p.position === 'P' : f === 'field' ? p.position !== 'P' : betterPosition(p) !== null)
  return (
    <>
      <div className="filters" role="group" aria-label="필터">
        {FILTERS.map(([k, label]) => (
          <button key={k} type="button" className={`btn-small ${f === k ? 'btn-small--on' : ''}`} aria-pressed={f === k} onClick={() => setF(k)}>{label}</button>
        ))}
      </div>
      {[3, 2, 1].map((y) => {
        const group = players.filter((p) => p.schoolYear === y)
        if (group.length === 0) return null
        return (
          <section key={y} className="card">
            <h2 className="h2">{y}학년 <span className="faint">{group.length}명</span></h2>
            {group.map((p) => (
              <PlayerRow key={p.id} p={p} onClick={() => nav.push({ kind: 'player', id: p.id })}
                sub={<>
                  {p.adaptation && <Chip tone="warn">적응 중</Chip>}
                  {betterPosition(p) && <Chip tone="warn">전향 후보</Chip>}
                  {!isEligible(s, p) && <Chip tone="danger">출전 정지</Chip>}
                  <TalentChips p={p} />
                </>} />
            ))}
          </section>
        )
      })}
      {players.length === 0 && <p className="p muted">해당하는 선수가 없다.</p>}
    </>
  )
}
