// Small shared pieces: top bar, grade badges, stat bars, sheets, player rows, the card that turns over.

import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import { track } from '../../analytics/index.ts'
import { EYE, MEMO, POSITION_LABEL } from '../../engine/constants.ts'
import { windowLabel, type PotentialWindow } from '../../engine/freshScout.ts'
import { leadOf } from '../../engine/leads.ts'
import { MEMO_LABEL, type Verdict } from '../../engine/memo.ts'
import { currentMonth, userSchool } from '../../engine/season.ts'
import type { Grade, Player } from '../../engine/types.ts'
import { ceilingOf } from '../candidates.ts'
import { cardFor, HIT_LINE, hitText, rateText, traitOf } from '../format.ts'
import { useRun } from '../gameContext.ts'
import { drawCard, shareOrDownload, type CardImage } from '../shareImage.ts'
import { Icon } from './Icon.tsx'

export function TopBar({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <header className="topbar">
      {onBack ? (
        <button type="button" className="icon-btn" onClick={onBack} aria-label="뒤로">
          <Icon name="back" />
        </button>
      ) : <span className="icon-btn-space" />}
      <h1 className="topbar__title">{title}</h1>
      <span className="topbar__right">{right}</span>
    </header>
  )
}

/** The player's initial: blue for a lead, gold once his card has turned. */
export function Avatar({ p, size = 40 }: { p: Pick<Player, 'id' | 'name' | 'awakened'>; size?: number }) {
  const kind = p.awakened ? 'gold' : leadOf(p) ? 'lead' : 'plain'
  return <span className={`avatar avatar--${kind}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} aria-hidden>{p.name[0]}</span>
}

export function GradeBadge({ grade, kind = 'now', size = 'md' }: { grade: Grade; kind?: 'now' | 'pot'; size?: 'sm' | 'md' }) {
  return <span className={`grade grade--${kind} grade--${size}`}>{grade}</span>
}

/** This month's grade, with an arrow while the card shakes (the reason is on the player card). */
export function CardBadge({ p }: { p: Player }) {
  const { state } = useRun()
  const c = cardFor(state, p)
  return (
    <span className={`grade grade--now grade--sm grade--card ${p.awakened ? 'grade--gold' : ''}`} role="img" aria-label={`지금 ${c.label}${c.reason ? `, ${c.reason}` : ''}`}>
      {c.label}{c.reason && <small className="grade__move">{c.reason.endsWith('↑') ? '↑' : '↓'}</small>}
    </span>
  )
}

export function RangeBadge({ w }: { w: PotentialWindow }) {
  return <span className={`grade grade--pot grade--sm ${w.exact ? '' : 'grade--range'}`}>{windowLabel(w)}</span>
}

/** Current grade → ceiling (a range until 감독의 눈 opens it), the core pair of the game. */
export function GradePair({ p }: { p: Player }) {
  const { state, save } = useRun()
  const w = ceilingOf(state, save, p)
  return (
    <span className="grade-pair">
      <CardBadge p={p} />
      <span className="grade-pair__arrow" aria-hidden>›</span>
      <span aria-label={`잠재력 ${windowLabel(w)}`} role="img"><RangeBadge w={w} /></span>
    </span>
  )
}

/** `cap` 0 = the end of the bar is not known yet. */
export function StatBar({ label, cur, cap, grade }: { label: string; cur: number; cap: number; grade: Grade }) {
  return (
    <div className="statbar">
      <span className="statbar__label">{label}</span>
      <span className="statbar__track" aria-hidden>
        <span className="statbar__cap" style={{ width: `${Math.min(100, cap)}%` }} />
        <span className="statbar__cur" style={{ width: `${Math.min(100, cur)}%` }} />
      </span>
      <span className="statbar__grade">{grade}</span>
    </div>
  )
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">{title}</h2>
        {children}
      </div>
    </div>
  )
}

export interface CardFace { label: string; grade: string }

/** One big card. `turned` shows the back, turning over once (0.6s) as it gets there. */
export function FlipCard({ name, front, back, gold = false, turned = true }: {
  name: string; front: CardFace; back?: CardFace; gold?: boolean; turned?: boolean
}) {
  const face = (f: CardFace, side: 'front' | 'back') => (
    <span className={`flip__face flip__face--${side} ${side === 'back' && gold ? 'flip__face--gold' : ''}`}>
      <span className="flip__label">{f.label}</span>
      <span className="flip__grade">{f.grade}</span>
      <span className="flip__name">{name}</span>
    </span>
  )
  return (
    <div className="flip" aria-hidden>
      <div className={`flip__card ${turned ? 'flip__card--turned' : ''}`}>{face(front, 'front')}{back && face(back, 'back')}</div>
    </div>
  )
}

/** 눈 게이지: three eyes on the top line; full ones open one free 감독의 눈. */
export function EyeGauge({ n }: { n: number }) {
  return (
    <span className="eyes" role="img" aria-label={`눈 게이지 ${n}/${EYE.gaugeFull}`}>
      {Array.from({ length: EYE.gaugeFull }, (_, i) => <span key={i} className={i < n ? 'eyes__on' : ''}><Icon name="eye" size={18} /></span>)}
    </span>
  )
}

/** A full-screen moment: the card turns over once (0.6s), then one line and one button. */
export function Moment({ p, front, back, gold = false, headline, action, onClose, share, children }: {
  p: Pick<Player, 'id' | 'name'>; front: CardFace; back: CardFace; gold?: boolean
  headline: string; action: string; onClose: () => void
  /** What the saved card says below its two grades. */
  share?: { type: 'memo_hit' | 'talent_find'; story: string[] }
  children?: ReactNode
}) {
  const { state: s } = useRun()
  const btn = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { btn.current?.focus({ preventScroll: true }) }, [])
  const save = async (x: NonNullable<typeof share>) => {
    track('share_click', { type: x.type })
    setBusy(true)
    const { runYear, month } = currentMonth(s)
    const card: CardImage = {
      top: `${runYear}년차 ${month}월 · ${userSchool(s).name}`, name: p.name, headline,
      boxes: [[front.label, front.grade], [back.label, back.grade]], story: x.story,
    }
    try {
      await shareOrDownload(await drawCard(card), `card-${p.name}.png`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="moment" role="dialog" aria-modal="true" aria-label={`${p.name}. ${headline} ${front.grade}에서 ${back.grade}로`}>
      <FlipCard name={p.name} front={front} back={back} gold={gold} />
      <p className="moment__headline">{headline}</p>
      {children}
      <div className="moment__foot">
        {share && <button type="button" className="btn-text" disabled={busy} onClick={() => save(share)}>공유 카드 저장</button>}
        <button ref={btn} type="button" className="btn-primary" onClick={onClose}>{action}</button>
      </div>
    </div>
  )
}

/** Under "직감 적중!": the guess, the rate so far, what it brought. */
export function HitLines({ v, name }: { v: Verdict; name: string }) {
  const { state: s } = useRun()
  return (
    <>
      <p className="p" style={{ textAlign: 'center' }}>{hitText(v, MEMO_LABEL[v.tag], name)}<br /><span className="muted">적중률 {rateText(s.memos)}</span></p>
      <div className="rewards">
        <span>명예점수 +{MEMO.honor[v.tag]}</span>
        <span><EyeGauge n={s.eye} /> 눈 게이지 +{MEMO.eye}</span>
      </div>
      {s.eye >= EYE.gaugeFull && <p className="p muted">게이지가 찼다. 감독의 눈 1회 무료.</p>}
    </>
  )
}

/** A right guess on a card of its own: how he read when it was pinned, and now. */
export function HitMoment({ v, p, gold = v.tag !== 'slump', onClose, children }: {
  v: Verdict; p: Player; gold?: boolean; onClose: () => void; children?: ReactNode
}) {
  const { state: s } = useRun()
  return (
    <Moment p={p} front={{ label: POSITION_LABEL[p.position], grade: v.from }} back={{ label: MEMO_LABEL[v.tag], grade: v.to }} gold={gold}
      headline="직감 적중!" action="계속" onClose={onClose}
      share={{ type: 'memo_hit', story: [`내 눈이 맞았다. ${MEMO_LABEL[v.tag]} → ${HIT_LINE[v.tag]}.`, `적중률 ${rateText(s.memos)}`] }}>
      <HitLines v={v} name={p.name} />
      {children}
    </Moment>
  )
}

export function Chip({ tone = 'primary', children }: { tone?: 'primary' | 'warn' | 'danger' | 'plain'; children: ReactNode }) {
  return <span className={`chip chip--${tone}`}>{children}</span>
}

export function PlayerRow({ p, onClick, right, sub, attrs, className = '' }: {
  p: Player; onClick?: () => void; right?: ReactNode; sub?: ReactNode
  /** Extra attributes, e.g. drag handles (`data-drag-id`, `onPointerDown`). */
  attrs?: HTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, string>
  className?: string
}) {
  const trait = traitOf(p)
  return (
    <button type="button" className={`row row--player ${className}`} onClick={onClick} {...attrs}>
      <span className="row__who">
        <Avatar p={p} />
        <span className="row__main">
          <span className="row__name">{p.name}</span>
          <span className="row__sub">{p.schoolYear}학년 {POSITION_LABEL[p.position]}{trait ? ` · ${trait}` : ''}</span>
        </span>
      </span>
      {right ?? <GradePair p={p} />}
      <span className="row__chips">{sub}</span>
    </button>
  )
}
