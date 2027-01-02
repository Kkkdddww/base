// Screens (CLAUDE.md §2 v0.1, §10): lobby, then four tabs with full-screen pages on top.

import { useEffect, useMemo, useState } from 'react'
import type { Awakening } from './engine/card.ts'
import { POSITION_LABEL } from './engine/constants.ts'
import type { Verdict } from './engine/memo.ts'
import { playOf } from './engine/playtime.ts'
import type { MonthReport } from './engine/season.ts'
import type { GoalMet } from './engine/seasonGoal.ts'
import { HitMoment, Moment } from './ui/components/common.tsx'
import { Icon, type IconName } from './ui/components/Icon.tsx'
import { GameProvider } from './ui/game.tsx'
import { useGame } from './ui/gameContext.ts'
import { NavCtx, type Nav, type Page, type Tab } from './ui/nav.tsx'
import { findPlayer } from './ui/players.ts'
import { worthOpening } from './ui/report.ts'
import { DraftCard } from './ui/screens/DraftCard.tsx'
import { Freshmen } from './ui/screens/Freshmen.tsx'
import { Lobby } from './ui/screens/Lobby.tsx'
import { MonthReportPage } from './ui/screens/MonthReport.tsx'
import { Office } from './ui/screens/Office.tsx'
import { PlayerCard } from './ui/screens/PlayerCard.tsx'
import { Records } from './ui/screens/Records.tsx'
import { Roster } from './ui/screens/Roster.tsx'
import { Scout } from './ui/screens/Scout.tsx'
import { ShowdownTurn } from './ui/screens/Showdown.tsx'
import { Tutorial } from './ui/screens/Tutorial.tsx'
import { tutorialDone } from './ui/storage.ts'

export default function App() {
  return (
    <GameProvider>
      <Screens />
    </GameProvider>
  )
}

const TABS: [Tab, string, IconName][] = [
  ['office', '감독실', 'office'],
  ['roster', '선수단', 'team'],
  ['scout', '스카우트', 'scout'],
  ['records', '기록', 'records'],
]

function Screens() {
  const g = useGame()
  // A first visit opens on the tutorial; a device with a save or an older game sees the lobby first.
  const [tutorial, setTutorial] = useState(() => !tutorialDone() && g.load().kind === 'none')
  if (!g.save) return tutorial ? <Tutorial onDone={() => setTutorial(false)} /> : <Lobby onFirst={() => setTutorial(true)} />
  // Keyed by run: a new run starts with fresh navigation.
  return <RunScreens key={g.save.runId} />
}

function RunScreens() {
  const g = useGame()
  const [tab, setTab] = useState<Tab>('office')
  // Out of the tutorial, the freshmen come first: picking them leads straight to April.
  const [stack, setStack] = useState<Page[]>(() => (g.save?.first && g.state?.monthIndex === 0 && g.state.freshmanCandidates ? [{ kind: 'freshmen' }] : []))

  const nav = useMemo<Nav>(() => ({
    tab,
    setTab: (t) => { setStack([]); setTab(t) },
    push: (p) => setStack((s) => [...s, p]),
    back: () => setStack((s) => s.slice(0, -1)),
  }), [tab])

  // 월간 결산 opens by itself after months with games or a draft; quiet months stay a card in 감독실.
  // 각성 and 직감 적중 belong to the month that starts now: they turn over once the report is closed.
  const [seen, setSeen] = useState(g.lastReports)
  const [cards, setCards] = useState<Turning[]>([])
  if (seen !== g.lastReports) {
    setSeen(g.lastReports)
    setCards(g.lastReports.flatMap(turningCards))
    if (worthOpening(g.lastReports)) setStack([{ kind: 'report' }])
  }

  // New screen → start at the top.
  useEffect(() => { window.scrollTo(0, 0) }, [tab, stack.length])

  const page = stack[stack.length - 1]
  return (
    <NavCtx.Provider value={nav}>
      {g.saveFailed && <p className="callout callout--warn p" role="status">기기에 저장하지 못했다. 창을 닫으면 진행한 내용이 사라질 수 있다.</p>}
      {g.scene ? <ShowdownTurn /> : page ? (
        page.kind === 'player' ? <PlayerCard key={page.id} id={page.id} />
          : page.kind === 'draft' ? <DraftCard playerId={page.playerId} />
            : page.kind === 'report' ? <MonthReportPage />
              : <Freshmen />
      ) : (
        <>
          {tab === 'office' && <Office />}
          {tab === 'roster' && <Roster />}
          {tab === 'scout' && <Scout />}
          {tab === 'records' && <Records />}
          <nav className="tabbar" aria-label="메뉴">
            {TABS.map(([t, label, icon]) => (
              <button key={t} type="button" className={`tabbar__item ${tab === t ? 'tabbar__item--on' : ''}`} aria-current={tab === t ? 'page' : undefined} onClick={() => nav.setTab(t)}>
                <Icon name={icon} />
                {label}
              </button>
            ))}
          </nav>
        </>
      )}
      {!page && !g.scene && cards.length > 0 && (
        <Turn key={`${cards[0].playerId}${cards[0].v?.tag ?? ''}`} card={cards[0]} onClose={() => setCards((xs) => xs.slice(1))} />
      )}
    </NavCtx.Provider>
  )
}

/** A card that turns over: an awakening, a right guess, or both at once, and the year's goal it met. */
interface Turning { playerId: string; a?: Awakening; v?: Verdict; goal?: GoalMet }

function turningCards(r: MonthReport): Turning[] {
  const hits = (r.memos ?? []).filter((v) => v.hit)
  const woke = r.awakenings ?? []
  const both = (a: Awakening) => hits.find((v) => v.tag === 'awaken' && v.playerId === a.playerId)
  const goal = r.goalsMet?.find((x) => x.id === 'awaken')
  return [
    ...woke.map((a, i) => ({ playerId: a.playerId, a, v: both(a), goal: i === woke.length - 1 ? goal : undefined })),
    ...hits.filter((v) => !woke.some((a) => both(a) === v)).map((v) => ({ playerId: v.playerId, v })),
  ]
}

function Turn({ card: { playerId, a, v, goal }, onClose }: { card: Turning; onClose: () => void }) {
  const { state } = useGame()
  const p = state && findPlayer(state, playerId)
  if (!p) return null
  const met = goal && <p className="goal-met">올해 목표 달성 · {goal.text}{goal.honor && <span>명예 +{goal.honor}</span>}</p>
  if (v) return <HitMoment v={a ? { ...v, from: a.from } : v} p={p} onClose={onClose}>{met}</HitMoment>
  if (!a) return null
  // 각성 alone: why, in one line, without naming a hidden number.
  const label = POSITION_LABEL[p.position]
  return (
    <Moment p={p} front={{ label, grade: a.from }} back={{ label: `각성 · ${label}`, grade: a.to }} gold
      headline="각성 — 카드가 금색으로 바뀌었다." action="계속" onClose={onClose}>
      <p className="p muted">{a.from} → {a.to} · {playOf(p) < 0.5 ? '기다린 시간이 카드를 바꿨다.' : '버틴 시간이 카드를 바꿨다.'}</p>
      {met}
    </Moment>
  )
}
