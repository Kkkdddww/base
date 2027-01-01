// localStorage persistence (CLAUDE.md §2 공통 구현 규칙). The RNG state lives inside GameState,
// so a reload replays exactly the same months.

import { SAVE_VERSION, type GameState } from '../engine/season.ts'

export interface Save {
  version: number
  runId: string
  /** Player ids whose other-group position potentials were opened (§10 "광고 보고 열기"). */
  unlocked: string[]
  /** Players whose exact ceiling 감독의 눈 opened. */
  previewed?: string[]
  /** This run began with the tutorial: choosing the freshmen moves straight on to April. */
  first?: boolean
  state: GameState
}

export interface HallEntry {
  /** "12/16 신입생" */
  dateLabel: string
  finishedAt: string
  finalRank: number
  best: string
  champion: boolean
  drafted: number
  bestRound: number | null
}

const SAVE_KEY = 'bm.save'
const PREVIEW_KEY = 'bm.preview'
const TUTORIAL_KEY = 'bm.tutorialDone'
const HALL_KEY = 'bm.hall'

/** Round non-integers to 4 decimals: halves the save (it is ~1.8 MB raw). */
const round = (_k: string, v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1e4) / 1e4 : v)

/**
 * Serialize and return the canonical copy. The game continues from the parsed copy, so playing on
 * and reloading the save are the same game (no rerolling by refresh).
 */
export function canonical(save: Save): { json: string; save: Save } {
  const json = JSON.stringify(save, round)
  return { json, save: JSON.parse(json) as Save }
}

export function writeSave(json: string): boolean {
  try {
    localStorage.setItem(SAVE_KEY, json)
    return true
  } catch {
    return false
  }
}

export type LoadResult = { kind: 'none' } | { kind: 'old' } | { kind: 'ok'; save: Save }

export function readSave(): LoadResult {
  let raw: string | null = null
  try { raw = localStorage.getItem(SAVE_KEY) } catch { return { kind: 'none' } }
  if (!raw) return { kind: 'none' }
  try {
    const save = JSON.parse(raw) as Save
    if (save.version !== SAVE_VERSION || !save.state) return { kind: 'old' }
    save.unlocked ??= []
    return { kind: 'ok', save }
  } catch {
    return { kind: 'old' }
  }
}

export function clearSave(): void {
  try { localStorage.removeItem(SAVE_KEY) } catch { /* ignore */ }
}

export function readHall(): HallEntry[] {
  try {
    return JSON.parse(localStorage.getItem(HALL_KEY) ?? '[]') as HallEntry[]
  } catch {
    return []
  }
}

export function addHall(e: HallEntry): void {
  const list = [e, ...readHall()].slice(0, 20)
  try { localStorage.setItem(HALL_KEY, JSON.stringify(list)) } catch { /* ignore */ }
}

/** The tutorial runs once per device. */
export function tutorialDone(): boolean {
  try { return localStorage.getItem(TUTORIAL_KEY) === '1' } catch { return false }
}

export function finishTutorial(): void {
  try { localStorage.setItem(TUTORIAL_KEY, '1') } catch { /* ignore */ }
}

/** 감독의 눈 uses today (KST) on this device, free and ad. */
export function previewsUsed(day: number): number {
  try {
    const v = JSON.parse(localStorage.getItem(PREVIEW_KEY) ?? 'null') as { day: number; n: number } | null
    return v && v.day === day ? v.n : 0
  } catch {
    return 0
  }
}

export function spendPreview(day: number): void {
  try { localStorage.setItem(PREVIEW_KEY, JSON.stringify({ day, n: previewsUsed(day) + 1 })) } catch { /* ignore */ }
}
