// Game store provider: one GameState (the engine mutates it in place), autosave after every change
// with the canonical copy becoming the live state, and the §14 events that follow from actions.

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { reportEvents, tracker, track, type DecisionType } from '../analytics/index.ts'
import { monthAt } from '../engine/calendar.ts'
import { kstDateSeed } from '../engine/rng.ts'
import {
  advanceMonth, afterTutorial, MONTH_INFO, newGame, SAVE_VERSION, userSchool, type GameState, type MonthReport,
} from '../engine/season.ts'
import type { Ask, Choice, Relay } from '../engine/showdown.ts'
import { dateLabel } from './format.ts'
import { GameCtx, type GameApi, type Scene } from './gameContext.ts'
import { addHall, canonical, readSave, readTurn, writeSave, writeTurn, type Save } from './storage.ts'

/** Ignore "이번 달 진행" taps this soon after a month was played (double-tap guard). */
const ADVANCE_COOLDOWN_MS = 600

/** One tap on "이번 달 진행": the months done so far, and the answers given in the one being played. */
interface Turn { skip: boolean; reports: MonthReport[]; choices: Choice[]; rest: boolean }

/** Leaves the engine at a showdown that has no answer yet; the month is then played again with one more. */
class Waiting extends Error {
  readonly ask: Ask
  constructor(ask: Ask) {
    super('showdown')
    this.ask = ask
  }
}
const wait = (ask: Ask): never => { throw new Waiting(ask) }
const trackShown = ({ view: { at } }: Ask) => track('showdown_shown', { inning: at.inning, scoreDiff: at.us - at.them })

function randomSeed(): number {
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return a[0]
}

export function GameProvider({ children }: { children: ReactNode }) {
  // The ref is the live save for handlers (several months in one click); `save` is what renders.
  const live = useRef<Save | null>(null)
  /** What is stored right now. */
  const stored = useRef('')
  const turn = useRef<Turn | null>(null)
  const [save, setSave] = useState<Save | null>(null)
  const [lastReports, setLastReports] = useState<MonthReport[]>([])
  const [scene, setScene] = useState<Scene | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  /** When the last month was played: taps within ADVANCE_COOLDOWN_MS after it are ignored. */
  const lastAdvance = useRef(0)

  const persist = useCallback(() => {
    if (!live.current) return
    const { json, save: copy } = canonical(live.current)
    live.current = copy
    stored.current = json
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
    setScene(null)
    writeTurn(null)
    track('run_start', { seed_date: dateSeed })
    persist()
  }, [persist])

  const quit = useCallback(() => {
    live.current = null
    tracker.setRun(null)
    setLastReports([])
    setScene(null)
    setSave(null)
  }, [])

  const act = useCallback((fn: (s: GameState, save: Save) => void, decision?: DecisionType) => {
    if (!live.current) return
    fn(live.current.state, live.current)
    if (decision) track('decision', { type: decision })
    persist()
  }, [persist])

  /** Play on until the tap is used up, or until a showdown needs an answer. Returns how the last answer went. */
  const play = useCallback((reloaded = false): Relay | null => {
    const t = turn.current!
    let over: Scene | null = null
    for (;;) {
      const { runYear, month } = monthAt(live.current!.state.monthIndex)
      // A tournament month runs on a copy, from the top with every answer: same answers, same month.
      const now = MONTH_INFO[month].tournament ? (JSON.parse(stored.current) as Save) : live.current!
      const s = now.state
      const relays: Relay[] = []
      let report: MonthReport
      try {
        report = advanceMonth(s, s.monthIndex, { relays, decide: (ask) => t.choices[relays.length] ?? (t.rest ? { tactic: 'auto' } : wait(ask)) })
      } catch (e) {
        if (!(e instanceof Waiting)) throw e
        writeTurn({ runId: now.runId, monthIndex: s.monthIndex, skip: t.skip, choices: t.choices })
        const relay = relays.at(-1) ?? null
        if (!relay && !reloaded) trackShown(e.ask)
        setScene({ relay, ask: e.ask })
        return relay
      }
      live.current = now
      if (t.choices.length > 0 && !t.rest) over = { relay: relays[t.choices.length - 1], ask: null }
      t.choices = []
      t.rest = false
      t.reports.push(report)
      track('month_advance', { year: runYear, month, skipped: t.reports.length > 1 })
      for (const e of reportEvents(s, report)) track(e.name, e.props as never)
      if (s.finished) recordHall(s)
      persist() // saved before the next month is played (§2)
      writeTurn(null)
      const st = live.current!.state
      // A skip stops for anything worth a look: a tournament, a choice, the draft, a card that turned gold, a right guess.
      if (!t.skip || s.finished || t.reports.length >= 12 || st.freshmanCandidates || st.transferOffers
        || MONTH_INFO[monthAt(st.monthIndex).month].tournament || report.draft.length > 0 || report.awakenings?.length
        || report.memos?.some((v) => v.hit)) break
    }
    turn.current = null
    setScene(over)
    setLastReports(t.reports)
    return over?.relay ?? null
  }, [persist])

  const resume = useCallback((s: Save) => {
    live.current = s
    stored.current = JSON.stringify(s)
    tracker.setRun(s.runId)
    setLastReports(s.state.reports.slice(-1))
    setSave(s)
    const open = readTurn(s)
    if (!open) return
    turn.current = { skip: open.skip, reports: [], choices: open.choices, rest: false }
    play(true)
  }, [play])

  const answer = useCallback((c: Choice | 'rest') => {
    const t = turn.current
    if (!t) return
    if (c === 'rest') t.rest = true
    else t.choices.push(c)
    const note = play()?.note
    track('showdown_choice', { action: c === 'rest' ? c : c.tactic, hintMatch: note?.mark === 'good', delta: note?.edge ?? 0 })
  }, [play])

  const closeRelay = useCallback(() => {
    const ask = scene?.ask
    if (ask) trackShown(ask)
    setScene(ask ? { relay: null, ask } : null)
  }, [scene])

  const advance = useCallback((skip: boolean, fromMonth: number) => {
    // Turn guard: a second tap rendered from the same month does nothing (no double month).
    if (!live.current || live.current.state.finished || live.current.state.freshmanCandidates || turn.current) return
    if (live.current.state.monthIndex !== fromMonth) return
    // A double tap re-renders between the taps, so the month check alone can't catch it.
    const now = Date.now()
    if (now - lastAdvance.current < ADVANCE_COOLDOWN_MS) return
    lastAdvance.current = now
    turn.current = { skip, reports: [], choices: [], rest: false }
    play()
  }, [play])

  const api = useMemo<GameApi>(() => ({
    save, state: save?.state ?? null, lastReports, scene, answer, closeRelay, saveFailed, load, start, resume, quit, act, advance,
  }), [save, lastReports, scene, answer, closeRelay, saveFailed, load, start, resume, quit, act, advance])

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
