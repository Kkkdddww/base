// Game store context and hooks (the provider is in game.tsx).

import { createContext, useContext } from 'react'
import type { DecisionType } from '../analytics/index.ts'
import type { GameState, MonthReport } from '../engine/season.ts'
import type { Ask, Choice, Relay } from '../engine/showdown.ts'
import type { LoadResult, Save } from './storage.ts'

/** 승부처 in the month being played: how the last decision went, then the next one to make. */
export interface Scene { relay: Relay | null; ask: Ask | null }

export interface GameApi {
  save: Save | null
  state: GameState | null
  /** Reports produced by the last "이번 달 진행" / skip, oldest first. */
  lastReports: MonthReport[]
  /** Set while a showdown is on the screen; the month is not over until it is null. */
  scene: Scene | null
  /** Decide the showdown on the screen; 'rest' leaves it and the rest of the month to 맡기기. */
  answer: (c: Choice | 'rest') => void
  closeRelay: () => void
  saveFailed: boolean
  load: () => LoadResult
  /** A new run. `first` = straight from the tutorial, carrying on what happened there. */
  start: (first?: boolean) => void
  resume: (save: Save) => void
  quit: () => void
  /** Mutate the state (engine call), autosave, and record the decision type if given. */
  act: (fn: (s: GameState, save: Save) => void, decision?: DecisionType) => void
  /**
   * One month, or until the next tournament month / pending choice when `skip`. `fromMonth` is the
   * month index the button was rendered at: a stale second tap is ignored (turn guard).
   */
  advance: (skip: boolean, fromMonth: number) => void
}

export const GameCtx = createContext<GameApi | null>(null)

export function useGame(): GameApi {
  const v = useContext(GameCtx)
  if (!v) throw new Error('GameProvider missing')
  return v
}

/** Inside a run: state and save exist. */
export function useRun(): GameApi & { state: GameState; save: Save } {
  const g = useGame()
  if (!g.state || !g.save) throw new Error('no run')
  return g as GameApi & { state: GameState; save: Save }
}
