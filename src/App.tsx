// Screens (CLAUDE.md §2 v0.1, §10): lobby, then four tabs with full-screen pages on top.

import { useEffect, useMemo, useState } from 'react'
import { Icon, type IconName } from './ui/components/Icon.tsx'
import { GameProvider } from './ui/game.tsx'
import { useGame } from './ui/gameContext.ts'
import { NavCtx, type Nav, type Page, type Tab } from './ui/nav.tsx'
import { DraftCard } from './ui/screens/DraftCard.tsx'
import { Freshmen } from './ui/screens/Freshmen.tsx'
import { Lobby } from './ui/screens/Lobby.tsx'
import { MonthReportPage } from './ui/screens/MonthReport.tsx'
import { Office } from './ui/screens/Office.tsx'
import { PlayerCard } from './ui/screens/PlayerCard.tsx'
import { Records } from './ui/screens/Records.tsx'
import { Roster } from './ui/screens/Roster.tsx'
import { Scout } from './ui/screens/Scout.tsx'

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
  if (!g.save) return <Lobby />
  // Keyed by run: a new run starts with fresh navigation.
  return <RunScreens key={g.save.runId} />
}

function RunScreens() {
  const g = useGame()
  const [tab, setTab] = useState<Tab>('office')
  const [stack, setStack] = useState<Page[]>([])

  const nav = useMemo<Nav>(() => ({
    tab,
    setTab: (t) => { setStack([]); setTab(t) },
    push: (p) => setStack((s) => [...s, p]),
    back: () => setStack((s) => s.slice(0, -1)),
  }), [tab])

  // 월간 결산 opens by itself after months with games or a draft; quiet months stay a card in 감독실.
  const [seen, setSeen] = useState(g.lastReports)
  if (seen !== g.lastReports) {
    setSeen(g.lastReports)
    if (g.lastReports.some((r) => r.games.length > 0 || r.draft.length > 0 || (r.goalsMet?.length ?? 0) > 0)) setStack([{ kind: 'report' }])
  }

  // New screen → start at the top.
  useEffect(() => { window.scrollTo(0, 0) }, [tab, stack.length])

  const page = stack[stack.length - 1]
  return (
    <NavCtx.Provider value={nav}>
      {g.saveFailed && <p className="callout callout--warn p" role="status">기기 저장 공간이 부족해 진행이 저장되지 않았다.</p>}
      {page ? (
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
    </NavCtx.Provider>
  )
}
