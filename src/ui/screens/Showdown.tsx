// 승부처 (v2.3 §3.4, §3.7): the scoreboard, what the cards say, one choice, then the 5-step broadcast.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { track } from '../../analytics/index.ts'
import { currentMonth, MONTH_INFO } from '../../engine/season.ts'
import {
  basesText, inningText, MARK, peekKey, TACTIC_LABEL, type Ask, type Choice, type Mark, type Peek, type ShowdownView, type Situation, type Step, type Tactic,
} from '../../engine/showdown.ts'
import { Sheet } from '../components/common.tsx'
import { Icon } from '../components/Icon.tsx'
import { useRun } from '../gameContext.ts'
import { playHighlights } from '../highlights.ts'
import { peekedIn, spendPeek } from '../storage.ts'

export function Scoreboard({ title, opponent, at }: { title: string; opponent: string; at: Situation }) {
  const { us, them } = at
  return (
    <section className={`board ${at.lit ? 'board--lit' : ''}`} role="img" aria-label={`${title}. ${inningText(at)}, ${basesText(at)}. 우리 ${us}, ${opponent} ${them}`}>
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

const Sign = ({ mark, size = 24 }: { mark: Mark; size?: number }) => <span className={`sign sign--${mark}`}><Icon name={mark} size={size} /></span>

/** "구위 D · 제구 D": a line may break between two stats, never inside one. */
const Tags = ({ text }: { text: string }) => text.split(' · ').map((t, i) => <span key={i}>{i > 0 && ' '}<span className="nowrap">{i > 0 && '· '}{t}</span></span>)

/** One at-bat, one decision. 맡기기 is always there and costs nothing. `children` go under it. */
export function ShowdownPanel({ view, peek, onChoose, children }: {
  view: ShowdownView; peek?: Peek | null; onChoose: (c: Choice) => void; children?: ReactNode
}) {
  const [picking, setPicking] = useState<Tactic | null>(null)
  const picks = view.options.find((o) => o.tactic === picking)?.picks
  const odds = (c: Choice) => (peek ? ` ${Math.round(100 * peek.win[peekKey(c)])}%` : '')
  return (
    <>
      <Scoreboard title={view.record ? `${view.title} · ${view.record}` : view.title} opponent={view.opponent} at={view.at} />
      <section className="card duels" aria-label="이번 타석">
        {view.cards.map((c) => (
          <div key={c.role} className="duel">
            <span className="duel__role">{c.role}</span>
            <span>{c.name && <b>{c.name} </b>}<span className="muted"><Tags text={c.tags} /></span></span>
          </div>
        ))}
      </section>
      <div className="callout p">
        <b>힌트 · {view.hint}</b>
        {peek && <span>{peek.weakness}</span>}
      </div>
      <div className="stack">
        <div className={`tactics ${view.options.length % 2 === 0 ? 'tactics--2' : ''}`}>
          {view.options.map(({ tactic, mark, picks: who }) => {
            const win = odds({ tactic, playerId: who?.[0].id })
            return (
              <button key={tactic} type="button" className="tactic" aria-haspopup={who ? 'dialog' : undefined}
                aria-label={`${TACTIC_LABEL[tactic]}, ${MARK[mark].label}${win && `, 승률${win}`}`} onClick={() => (who ? setPicking(tactic) : onChoose({ tactic }))}>
                <Sign mark={mark} />
                <span>{TACTIC_LABEL[tactic]}<small className="muted">{win}</small></span>
              </button>
            )
          })}
        </div>
        <button type="button" className="btn-secondary" onClick={() => onChoose({ tactic: 'auto' })}>맡기기</button>
        <p className="p faint legend">
          {(['good', 'even', 'bad'] as const).map((k, i) => <span key={k}>{i > 0 && '/ '}{MARK[k].label} <Sign mark={k} size={16} /></span>)}
        </p>
        {children}
      </div>
      {picking && picks && (
        <Sheet title={TACTIC_LABEL[picking]} onClose={() => setPicking(null)}>
          <div>
            {picks.map((x) => (
              <button key={x.id} type="button" className="row" onClick={() => onChoose({ tactic: picking, playerId: x.id })}>
                <span className="row__main">
                  <span className="row__name">{x.name}<small className="muted">{odds({ tactic: picking, playerId: x.id })}</small></span>
                  <span className="row__sub"><span><Tags text={x.tags} /></span></span>
                </span>
                <span role="img" aria-label={MARK[x.mark].label}><Sign mark={x.mark} /></span>
              </button>
            ))}
          </div>
          <button type="button" className="btn-secondary" onClick={() => setPicking(null)}>닫기</button>
        </Sheet>
      )}
    </>
  )
}

/** The month's showdowns, one after another: how the last one went, then the next decision. */
export function ShowdownTurn() {
  const g = useRun()
  const { relay, ask } = g.scene!
  useEffect(() => { window.scrollTo(0, 0) }, [relay, ask])
  return (
    <main className="app app--bare stack-lg">
      {relay ? (
        <Broadcast title={relay.view.title} opponent={relay.view.opponent} at={relay.view.at} lines={relay.lines}>
          <button type="button" className="btn-primary" autoFocus onClick={g.closeRelay}>{ask ? '계속' : '결산 보기'}</button>
        </Broadcast>
      ) : ask && <Deciding key={`${ask.view.title}${ask.view.side}`} ask={ask} />}
    </main>
  )
}

function Deciding({ ask }: { ask: Ask }) {
  const g = useRun()
  const { runYear, month } = currentMonth(g.state)
  const here = `${g.save.runId}:${runYear}:${MONTH_INFO[month].tournament}:`
  const moment = `${here}${ask.view.title}:${ask.view.side}`
  const spent = peekedIn()
  // What was opened here stays open after a reload.
  const [peek, setPeek] = useState<Peek | null>(() => (spent === moment ? ask.peek() : null))
  return (
    <ShowdownPanel view={ask.view} peek={peek} onChoose={g.answer}>
      <div className="foot-links">
        {!peek && !spent?.startsWith(here) && (
          <button type="button" className="btn-text" onClick={() => {
            track('ad_button_click', { placement: 'showdown_peek' })
            spendPeek(moment)
            setPeek(ask.peek())
          }}>승률 엿보기 · 광고</button>
        )}
        <button type="button" className="btn-text" onClick={() => g.answer('rest')}>이번 달은 모두 맡기기</button>
      </div>
    </ShowdownPanel>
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
        <button key="skip" type="button" className="btn-text" onClick={() => { track('highlight_skip', { step: shown }); player.current?.skip() }}>스킵</button>
      )}
    </>
  )
}
