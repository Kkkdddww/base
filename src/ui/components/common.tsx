// Small shared pieces: top bar, grade badges, stat bars, sheets, player rows.

import { PERSONALITIES } from '../../engine/personality.ts'
import type { HTMLAttributes, ReactNode } from 'react'
import { POSITION_LABEL } from '../../engine/constants.ts'
import type { Grade, Player } from '../../engine/types.ts'
import { gradeNow, gradePot } from '../format.ts'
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

export function GradeBadge({ grade, kind = 'now', size = 'md' }: { grade: Grade; kind?: 'now' | 'pot'; size?: 'sm' | 'md' }) {
  return <span className={`grade grade--${kind} grade--${size}`}>{grade}</span>
}

/** Current grade → potential grade, the core pair of the game. */
export function GradePair({ p }: { p: Player }) {
  return (
    <span className="grade-pair" aria-label={`현재 ${gradeNow(p)}, 잠재력 ${gradePot(p)}`}>
      <GradeBadge grade={gradeNow(p)} size="sm" />
      <span className="grade-pair__arrow" aria-hidden>›</span>
      <GradeBadge grade={gradePot(p)} kind="pot" size="sm" />
    </span>
  )
}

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

export function Chip({ tone = 'primary', children }: { tone?: 'primary' | 'warn' | 'danger' | 'plain'; children: ReactNode }) {
  return <span className={`chip chip--${tone}`}>{children}</span>
}

export function PlayerRow({ p, onClick, right, sub, attrs, className = '' }: {
  p: Player; onClick?: () => void; right?: ReactNode; sub?: ReactNode
  /** Extra attributes, e.g. drag handles (`data-drag-id`, `onPointerDown`). */
  attrs?: HTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, string>
  className?: string
}) {
  return (
    <button type="button" className={`row ${className}`} onClick={onClick} {...attrs}>
      <span className="row__main">
        <span className="row__name">{p.name}</span>
        <span className="row__sub">
          {p.schoolYear}학년 · {POSITION_LABEL[p.position]}{p.personality ? ` · ${PERSONALITIES[p.personality].name}` : ''}
          {sub}
        </span>
      </span>
      {right ?? <GradePair p={p} />}
    </button>
  )
}
