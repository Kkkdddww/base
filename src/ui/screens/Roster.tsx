// 선수단 (§10-3, §10-4): lineup on a field, batting order, bench and pitching staff, all by drag and drop
// (tapping two order rows still swaps them);
// and the player list with filters.

import { useState } from 'react'
import { POSITION_LABEL, POSITION_SHORT, SYSTEMS } from '../../engine/constants.ts'
import { moveInOrder, planPlacement, setPitcherRole, staffRoles, type FieldTarget, type PitcherRole, type Placement } from '../../engine/lineupEdit.ts'
import { isEligible, lineupFor, userSchool } from '../../engine/season.ts'
import { FIELD_POSITIONS, type FieldPos, type Player, type Tactics } from '../../engine/types.ts'
import { CardBadge, Chip, PlayerRow, Sheet } from '../components/common.tsx'
import { useDrag, type DragApi } from '../components/drag.tsx'
import { Icon } from '../components/Icon.tsx'
import { MEMO_LABEL, openMemo } from '../../engine/memo.ts'
import { betterPosition, cardFor, seesAll } from '../format.ts'
import { useRun } from '../gameContext.ts'
import { useNav } from '../nav.tsx'
import { featured } from '../players.ts'
import { talentView } from '../../engine/discovery.ts'
import { features } from '../unlocks.ts'

/** Discovered talents by name; open leads as a plain "이상 징후 / 재능 추정" mark (never a name early). */
function TalentChips({ p }: { p: Player }) {
  const { state } = useRun()
  if (!SYSTEMS.observation) return null
  const leads = talentView(state.discovery, p).leads.filter((l) => !l.closed)
  return <>{leads.map((l, i) => <Chip key={i} tone={l.stage >= 3 ? 'primary' : 'warn'}>{l.stage >= 3 ? l.title : l.stageLabel}</Chip>)}</>
}

/** A better position the manager already knows of (orange in the lineup, a filter in the list). */
function useBetter(): (p: Player) => boolean {
  const g = useRun()
  return (p) => SYSTEMS.observation && betterPosition(p, seesAll(g.state, g.save, p.id)) !== null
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
  const [pending, setPending] = useState<Placement | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const fielders = lineup.batters.filter((p) => p.position !== 'DH')
  const dh = lineup.batters.find((p) => p.position === 'DH')
  const starters = new Set(lineup.batters.map((p) => p.id))
  const bench = user.players.filter((p) => !starters.has(p.id) && p.position !== 'P')
  const open = (id: string) => nav.push({ kind: 'player', id })
  const feat = features(s)

  const say = (text: string) => {
    setToast(text)
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), 3200)
  }
  const place = (id: string, target: FieldTarget) => {
    const plan = planPlacement(g.state, id, target)
    if (!plan.ok) return say(plan.text)
    if (plan.confirm) return setPending(plan)
    g.act(plan.apply, 'starter')
    say(plan.text)
  }
  const role = (id: string, r: PitcherRole, slot = 0) => {
    let err: string | null = null
    g.act((st) => { err = setPitcherRole(st, id, r, slot) }, r === 'closer' ? 'closer' : r === 'ace' ? 'ace' : 'setup')
    if (err) say(err)
  }
  const onDrop = (id: string, target: string) => {
    const [kind, a, b] = target.split(':')
    const p = user.players.find((x) => x.id === id)
    if (!p) return
    if (kind === 'mound') {
      if (p.position !== 'P') return say('투수만 마운드 역할을 맡는다. 야수를 투수로 쓰려면 선수 카드에서 전향한다')
      return role(id, a as PitcherRole, Number(b ?? 0))
    }
    if (kind === 'field') return place(id, a as FieldTarget)
    if (kind === 'order') {
      const i = Number(a)
      if (starters.has(id)) {
        g.act((st) => moveInOrder(st, id, i), 'batting_order')
        return
      }
      // A bench hitter dropped on a batting slot takes that player's position.
      const at = lineup.batters[i]
      if (at) place(id, at.position as FieldTarget)
    }
  }
  const drag = useDrag(onDrop)
  const dropCls = (key: string) => (drag.over === key ? 'drop-over' : '')
  const dragCls = (id: string) => (drag.dragging === id ? 'is-dragging' : '')
  const src = (p: Player) => drag.source(p.id, `${p.name} ${cardFor(s, p).label}`)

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
      {toast && <div className="toast" role="status">{toast}</div>}
      <p className="p faint">길게 눌러 끌면 자리와 타순이 바뀐다. 누르면 선수 카드가 열린다.</p>
      <section className="card stack">
        <div className="field" aria-label="수비 위치">
          <svg viewBox="0 0 100 90" preserveAspectRatio="none" aria-hidden>
            <path d="M50 82 L78 56 L50 30 L22 56 Z" fill="#D9C7A6" stroke="#fff" strokeWidth="0.8" />
            <path d="M50 82 L4 36 M50 82 L96 36" stroke="#fff" strokeWidth="0.6" />
          </svg>
          {FIELD_POSITIONS.map((pos) => {
            const p = fielders.find((x) => x.position === pos)
            return p
              ? <Spot key={pos} p={p} pos={pos} onClick={() => open(p.id)} drop={`field:${pos}`} extra={`${dropCls(`field:${pos}`)} ${dragCls(p.id)}`} attrs={src(p)} />
              : <EmptySpot key={pos} pos={pos} drop={`field:${pos}`} extra={dropCls(`field:${pos}`)} />
          })}
          <Spot p={lineup.ace} pos="P" onClick={() => open(lineup.ace.id)} drop="mound:ace" extra={`${dropCls('mound:ace')} ${dragCls(lineup.ace.id)}`} attrs={src(lineup.ace)} />
        </div>
        <div className={`spread ${dropCls('field:DH')}`} data-drop="field:DH" style={{ minHeight: 44 }}>
          <span className="muted">지명타자</span>
          {dh
            ? <button type="button" className={`btn-text ${dragCls(dh.id)}`} onClick={() => open(dh.id)} {...src(dh)}>{dh.name} · {cardFor(s, dh).label}</button>
            : <span className="faint">비어 있음</span>}
        </div>
        <p className="p faint">
          {SYSTEMS.observation ? '주황색 테두리: 지금 볼 수 있는 포지션 중에 잠재력이 더 높은 곳이 있는 선수(잠긴 포지션은 관찰하거나 열어야 보인다). ' : ''}
          벤치 선수를 끌어다 놓으면 주전이 된다. 공식전에 나간 만큼 빨리 큰다. 다른 포지션에 놓으면 전향이라 한 번 더 묻는다.
        </p>
      </section>

      <section className="card stack">
        <div className="spread">
          <h2 className="h2">타순</h2>
          <button type="button" className="btn-text" disabled={!s.battingOrder} onClick={() => g.act((st) => { st.battingOrder = null }, 'batting_order')}>
            추천 타순
          </button>
        </div>
        <p className="p faint">{sel ? '바꿀 다른 선수를 누르세요.' : '끌어다 놓거나, 두 선수를 차례로 누르면 자리를 바꾼다.'}</p>
        <ol className="list-plain">
          {lineup.batters.map((p, i) => {
            const pressed = cardFor(s, p).reason === '부담'
            return <li key={p.id} data-drop={`order:${i}`} className={dropCls(`order:${i}`)}>
              <button type="button" className={`row ${sel === p.id ? 'row--selected' : ''} ${dragCls(p.id)}`} onClick={() => tapOrder(p.id)} aria-pressed={sel === p.id} {...src(p)}>
                <span className="hstack">
                  <span className="order__num">{i + 1}</span>
                  <span className="row__main">
                    <span className="row__name">{p.name}</span>
                    <span className="row__sub">{POSITION_LABEL[p.position]}{pressed && <Chip tone="warn">부담</Chip>}</span>
                  </span>
                </span>
                {sel === p.id ? <Icon name="swap" /> : <CardBadge p={p} />}
              </button>
            </li>
          })}
        </ol>
      </section>

      {bench.length > 0 && (
        <section className="card">
          <h2 className="h2">벤치</h2>
          {bench.map((p) => (
            <PlayerRow key={p.id} p={p} onClick={() => open(p.id)} className={dragCls(p.id)} attrs={src(p)}
              sub={<>{p.id === lineup.pinchHitter?.id && <Chip>대타</Chip>}{!isEligible(s, p) && <Chip tone="danger">출전 정지</Chip>}<TalentChips p={p} /></>} />
          ))}
        </section>
      )}

      {feat.staff
        ? <Mound drag={drag} dropCls={dropCls} dragCls={dragCls} src={src} open={open} />
        : <SimpleMound dropCls={dropCls} dragCls={dragCls} src={src} open={open} />}

      {feat.tactics && <TacticsCard staff={feat.staff} />}

      {pending && (
        <Sheet title="포지션을 바꿀까요?" onClose={() => setPending(null)}>
          <p className="p">{pending.text}</p>
          <button type="button" className="btn-primary" onClick={() => { g.act(pending.apply, 'position_change'); say('옮겼다'); setPending(null) }}>옮기기</button>
          <button type="button" className="btn-text" onClick={() => setPending(null)}>그만두기</button>
        </Sheet>
      )}
      {drag.ghost}
    </>
  )
}

/** Who starts, and who follows. Drop a pitcher on the first row to start him. */
function SimpleMound({ dropCls, dragCls, src, open }: {
  dropCls: (k: string) => string
  dragCls: (id: string) => string
  src: (p: Player) => ReturnType<DragApi['source']>
  open: (id: string) => void
}) {
  const { state: s } = useRun()
  const staff = staffRoles(s)
  const row = (p: Player, starts: boolean) => (
    <PlayerRow p={p} onClick={() => open(p.id)} className={dragCls(p.id)} attrs={src(p)}
      sub={<>{starts && <Chip>선발</Chip>}{!isEligible(s, p) && <Chip tone="danger">출전 정지</Chip>}</>} />
  )
  return (
    <section className="card">
      <h2 className="h2">마운드</h2>
      <div data-drop="mound:ace" className={dropCls('mound:ace')}>{row(staff.ace, true)}</div>
      {[...staff.setup, ...(staff.closer ? [staff.closer] : []), ...staff.pen].map((p) => <div key={p.id} className="row-line">{row(p, false)}</div>)}
      <p className="p faint">맨 위 칸에 놓은 투수가 선발이다. 나머지가 이어 던진다.</p>
    </section>
  )
}

/** 마운드: 선발, 필승조 2, 마무리, 나머지 계투. Drop a pitcher on a slot to give him the role. */
function Mound({ dropCls, dragCls, src, open }: {
  drag: DragApi
  dropCls: (k: string) => string
  dragCls: (id: string) => string
  src: (p: Player) => ReturnType<DragApi['source']>
  open: (id: string) => void
}) {
  const g = useRun()
  const s = g.state
  const staff = staffRoles(s)
  const row = (p: Player, chip?: string) => (
    <PlayerRow p={p} onClick={() => open(p.id)} className={dragCls(p.id)} attrs={src(p)}
      sub={<>{chip && <Chip>{chip}</Chip>}{!isEligible(s, p) && <Chip tone="danger">출전 정지</Chip>}<TalentChips p={p} /></>} />
  )
  const slot = (key: string, label: string, p: Player | null | undefined, empty: string) => (
    <div className={`slot ${dropCls(key)}`} data-drop={key}>
      <span className="slot__label">{label}</span>
      <div className="slot__body">{p ? row(p) : <div className="slot__empty">{empty}</div>}</div>
    </div>
  )
  return (
    <section className="card stack">
      <h2 className="h2">마운드</h2>
      {slot('mound:ace', s.aceId ? '에이스' : '선발', staff.ace, '')}
      {slot('mound:setup:0', '필승조 1', staff.setup[0], '7회 이후 접전에 나갈 투수를 끌어다 놓기')}
      {slot('mound:setup:1', '필승조 2', staff.setup[1], '비어 있음')}
      {slot('mound:closer', '마무리', staff.closer, '9회 1~3점 앞설 때 나갈 투수를 끌어다 놓기')}
      <div className={`stack ${dropCls('mound:pen')}`} data-drop="mound:pen">
        <span className="faint">계투 {staff.pen.length === 0 ? '· 역할을 빼려면 여기로 끌어다 놓기' : ''}</span>
        {staff.pen.map((p) => <div key={p.id}>{row(p)}</div>)}
      </div>
      <p className="p faint">
        필승조는 7회부터 2점 차 이내로 지거나 3점 차 이내로 앞설 때 두 이닝씩 던지고, 그 밖의 상황과 이른 계투는 나머지 투수가 맡는다.
        좋은 계투를 넣으면 비워 둘 때와 거의 같다. 덜 자란 투수를 넣으면 이기기는 조금 어려워진다.
        비워 두면 좋은 계투부터 차례로 나간다. 마무리를 비워 두면 강심장을 발견한 투수가 자동으로 맡는다.
      </p>
    </section>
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
function TacticsCard({ staff }: { staff: boolean }) {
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
      {staff && <>
      <span className="faint">토너먼트 에이스 운용</span>
      <div className="toggle-chips">
        <button type="button" className={`btn-small ${!g.state.saveAce ? 'btn-small--on' : ''}`} aria-pressed={!g.state.saveAce} onClick={() => g.act((st) => { st.saveAce = false }, 'ace')}>매 경기 투입</button>
        <button type="button" className={`btn-small ${g.state.saveAce ? 'btn-small--on' : ''}`} aria-pressed={g.state.saveAce} onClick={() => g.act((st) => { st.saveAce = true }, 'ace')}>4강까지 아끼기</button>
      </div>
      <p className="p faint">예선·본선·가을 대회에서 4강 전까지 두 번째 투수가 선발로 나가고, 에이스는 덜 지친 채 4강과 결승을 맡는다. 두 번째 투수가 에이스와 비슷할 때만 남는 장사다. 차이가 크면 초반에 떨어질 수 있다.</p>
      </>}
    </section>
  )
}

function Spot({ p, pos, onClick, drop, extra = '', attrs }: {
  p: Player; pos: FieldPos | 'P'; onClick: () => void; drop: string; extra?: string; attrs?: ReturnType<DragApi['source']>
}) {
  const { state } = useRun()
  const better = useBetter()(p)
  const c = cardFor(state, p)
  const [x, y] = SPOT[pos]
  return (
    <button type="button" className={`field__spot ${better ? 'field__spot--better' : ''} ${extra}`} style={{ left: `${x}%`, top: `${y}%` }} onClick={onClick}
      data-drop={drop} {...attrs}
      aria-label={`${POSITION_LABEL[pos]} ${p.name} ${c.label}${c.reason ? `, ${c.reason}` : ''}${better ? ', 다른 포지션 잠재력이 더 높음' : ''}`}>
      <span className="faint" style={{ fontSize: 11 }}>{POSITION_SHORT[pos]}</span>
      <b>{p.name} {c.label}</b>
    </button>
  )
}

function EmptySpot({ pos, drop, extra }: { pos: FieldPos; drop: string; extra: string }) {
  const [x, y] = SPOT[pos]
  return (
    <span className={`field__spot ${extra}`} style={{ left: `${x}%`, top: `${y}%` }} data-drop={drop}>
      <span className="faint" style={{ fontSize: 11 }}>{POSITION_SHORT[pos]}</span>
      <b>비어 있음</b>
    </span>
  )
}

type Filter = 'all' | 'lead' | 'pitch' | 'field' | 'convert'
const FILTERS: [Filter, string][] = [['all', '전체'], ['lead', '주연'], ['pitch', '투수'], ['field', '야수'], ['convert', '전향 후보']]

function List() {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const [f, setF] = useState<Filter>('all')
  const better = useBetter()
  const leads = featured(s)
  const memo = (p: Player) => openMemo(s.memos, p.id)
  const show: Record<Filter, (p: Player) => boolean> = {
    all: () => true, lead: (p) => leads.includes(p), pitch: (p) => p.position === 'P', field: (p) => p.position !== 'P', convert: better,
  }
  const players = userSchool(s).players.filter(show[f])
  return (
    <>
      <div className="filters" role="group" aria-label="필터">
        {FILTERS.filter(([k]) => k !== 'convert' || SYSTEMS.observation).map(([k, label]) => (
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
                  {memo(p) && <Chip tone="warn">메모 · {MEMO_LABEL[memo(p)!.tag]}</Chip>}
                  {p.slump !== undefined && <Chip tone="danger">슬럼프</Chip>}
                  {p.adaptation && <Chip tone="warn">적응 중</Chip>}
                  {better(p) && <Chip tone="warn">전향 후보</Chip>}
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
