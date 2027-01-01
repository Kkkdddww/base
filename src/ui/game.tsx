// Game store provider: one GameState (the engine mutates it in place), autosave after every change
// with the canonical copy becoming the live state, and the §14 events that follow from actions.

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { reportEvents, tracker, track, type DecisionType } from '../analytics/index.ts'
import { monthAt } from '../engine/calendar.ts'
import { kstDateSeed } from '../engine/rng.ts'
import {
  advanceMonth, afterTutorial, MONTH_INFO, newGame, SAVE_VERSION, userSchool, type GameState, type MonthReport,
} from '../engine/season.ts'
import { dateLabel } from './format.ts'
import { GameCtx, type GameApi } from './gameContext.ts'
import { addHall, canonical, readSave, writeSave, type Save } from './storage.ts'

/** Ignore "이번 달 진행" taps this soon after a month was played (double-tap guard). */
const ADVANCE_COOLDOWN_MS = 600

function randomSeed(): number {
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return a[0]
}

export function GameProvider({ children }: { children: ReactNode }) {
  // The ref is the live save for handlers (several months in one click); `save` is what renders.
  const live = useRef<Save | null>(null)
  const [save, setSave] = useState<Save | null>(null)
  const [lastReports, setLastReports] = useState<MonthReport[]>([])
  const [saveFailed, setSaveFailed] = useState(false)
  /** When the last month was played: taps within ADVANCE_COOLDOWN_MS after it are ignored. */
  const lastAdvance = useRef(0)

  const persist = useCallback(() => {
    if (!live.current) return
    const { json, save: copy } = canonical(live.current)
    live.current = copy
    setSaveFailed(!writeSave(json))
    setSave(copy)
  }, [])

  const load = useCallback(() => readSave(), [])

  const start = useCallback((first = false) => {
    const dateSeed = kstDateSeed(new Date())
    const runId = tracker.newRun()
    const state = newGame(dateSeed, randomSeed())
    if (first) afterTutorial(state)
    live.current = { version: SAVE_VERSION, runId, unlocked: [], ...(first ? { first } : {}), state }
    setLastReports([])
    track('run_start', { seed_date: dateSeed })
    persist()
  }, [persist])

  const resume = useCallback((s: Save) => {
    live.current = s
    tracker.setRun(s.runId)
    setLastReports(s.state.reports.slice(-1))
    setSave(s)
  }, [])

  const quit = useCallback(() => {
    live.current = null
    tracker.setRun(null)
    setLastReports([])
    setSave(null)
  }, [])

  const act = useCallback((fn: (s: GameState, save: Save) => void, decision?: DecisionType) => {
    if (!live.current) return
    fn(live.current.state, live.current)
    if (decision) track('decision', { type: decision })
    persist()
  }, [persist])

  const advance = useCallback((skip: boolean, fromMonth: number) => {
    // Turn guard: a second tap rendered from the same month does nothing (no double month).
    if (!live.current || live.current.state.finished || live.current.state.freshmanCandidates) return
    if (live.current.state.monthIndex !== fromMonth) return
    // A double tap re-renders between the taps, so the month check alone can't catch it.
    const now = Date.now()
    if (now - lastAdvance.current < ADVANCE_COOLDOWN_MS) return
    lastAdvance.current = now
    const out: MonthReport[] = []
    for (let i = 0; i < 12; i++) {
      const s = live.current!.state
      const { runYear, month } = monthAt(s.monthIndex)
      const report = advanceMonth(s, s.monthIndex)
      out.push(report)
      track('month_advance', { year: runYear, month, skipped: i > 0 })
      for (const e of reportEvents(s, report)) track(e.name, e.props as never)
      if (s.finished) {
        recordHall(s)
        break
      }
      persist() // saved before the next month is played (§2)
      const next = monthAt(live.current!.state.monthIndex).month
      const st = live.current!.state
      // A skip stops for anything worth a look: a tournament, a choice, the draft, a card that turned gold.
      if (!skip || st.freshmanCandidates || st.transferOffers || MONTH_INFO[next].tournament || report.draft.length > 0 || report.awakenings?.length) break
    }
    setLastReports(out)
    persist()
  }, [persist])

  const api = useMemo<GameApi>(() => ({
    save, state: save?.state ?? null, lastReports, saveFailed, load, start, resume, quit, act, advance,
  }), [save, lastReports, saveFailed, load, start, resume, quit, act, advance])

  return <GameCtx.Provider value={api}>{children}</GameCtx.Provider>
}

function recordHall(s: GameState) {
  const user = userSchool(s)
  const results = Object.values(s.bestResult).map((b) => b.split('|'))
  const best = [...results].sort((a, b) => +b[0] - +a[0])[0]?.[1] ?? '주말리그 탈락'
  const drafted = s.draftHistory.filter((d) => d.pick !== null)
  addHall({
    dateLabel: dateLabel(s.dateSeed),
    finishedAt: new Date().toISOString(),
    finalRank: s.rank[user.id] ?? 64,
    best,
    champion: results.some((r) => r[1] === '전국대회 우승'),
    drafted: drafted.length,
    bestRound: drafted.length ? Math.min(...drafted.map((d) => d.round!)) : null,
  })
}
