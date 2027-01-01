// 승부처 (v2.3 §3.4, §3.7): the scoreboard, what the cards say, one choice, then the 5-step broadcast.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { track } from '../../analytics/index.ts'
import { basesText, inningText, MARK, TACTIC_LABEL, type ShowdownView, type Situation, type Step, type Tactic } from '../../engine/showdown.ts'
import { playHighlights } from '../highlights.ts'

export function Scoreboard({ title, opponent, at }: { title: string; opponent: string; at: Situation }) {
  const { us, them } = at
  return (
    <section className="board" role="img" aria-label={`${title}. ${inningText(at)}, ${basesText(at)}. 우리 ${us}, ${opponent} ${them}`}>
      <div className="board__top"><span>{title}</span><span>{inningText(at)}</span></div>
      <div className="board__score">
        <span className="board__team">우리</span>
        <span className="board__num"><span key={`u${us}`}>{us}</span> : <span key={`t${them}`}>{them}</span></span>
        <span className="board__team">{opponent}</span>
      </div>
      <div className="board__bases">
        <svg width="44" height="30" viewBox="0 0 44 30" aria-hidden>
          {[[30, 17], [17, 4], [4, 17]].map(([x, y], i) => (
            <rect key={i} x={x} y={y} width="9" height="9" transform={`rotate(45 ${x + 4.5} ${y + 4.5})`} className={at.bases[i] && !at.over ? 'on' : ''} />
          ))}
        </svg>
        {basesText(at)}
      </div>
    </section>
  )
}

/** One at-bat, one decision. 맡기기 is always there and costs nothing. */
export function ShowdownPanel({ view, onChoose }: { view: ShowdownView; onChoose: (t: Tactic | 'auto') => void }) {
  return (
    <>
      <Scoreboard title={view.title} opponent={view.opponent} at={view.at} />
      <section className="card duels" aria-label="이번 타석">
        {view.cards.map((c) => (
          <div key={c.role} className="duel">
            <span className="duel__role">{c.role}</span>
            <span>{c.name && <b>{c.name} </b>}<span className="muted">{c.tags}</span></span>
          </div>
        ))}
      </section>
      <p className="callout p"><b>힌트 · {view.hint}</b></p>
      <div className="stack">
        <div className="tactics">
          {view.options.map(({ tactic, mark }) => (
            <button key={tactic} type="button" className="tactic" aria-label={`${TACTIC_LABEL[tactic]}, ${MARK[mark].label}`} onClick={() => onChoose(tactic)}>
              <span className={`tactic__mark tactic__mark--${mark}`} aria-hidden>{MARK[mark].sign}</span>
              {TACTIC_LABEL[tactic]}
            </button>
          ))}
        </div>
        <button type="button" className="btn-secondary" onClick={() => onChoose('auto')}>맡기기</button>
        <p className="p faint" style={{ textAlign: 'center' }}>유리 ◎ / 보통 ○ / 불리 △</p>
      </div>
    </>
  )
}

/** Five lines, 0.35 s apart; the scoreboard follows them. `children` come in once it is over. */
export function Broadcast({ title, opponent, at, lines, children }: {
  title: string; opponent: string; at: Situation; lines: readonly Step[]; children: ReactNode
}) {
  const [shown, setShown] = useState(1)
  const [over, setOver] = useState(false)
  const player = useRef<ReturnType<typeof playHighlights> | null>(null)
  useEffect(() => {
    player.current = playHighlights(lines, { interval: 350, skippable: true, onStep: setShown, onDone: () => setOver(true) })
    return () => player.current?.stop()
  }, [lines])
  return (
    <>
      <Scoreboard title={title} opponent={opponent} at={lines.slice(0, shown).findLast((x) => x.at)?.at ?? at} />
      <ol className="relay" aria-live="polite">
        {lines.slice(0, shown).map((x, i) => <li key={x.label} className={i === shown - 1 ? 'relay__now' : ''}>{x.text}</li>)}
      </ol>
      {over ? children : (
        <button type="button" className="btn-text" onClick={() => { track('highlight_skip', { step: shown }); player.current?.skip() }}>스킵</button>
      )}
    </>
  )
}
