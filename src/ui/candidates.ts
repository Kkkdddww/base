// Freshman candidates before joining (첫 시즌 개선 1번): what this manager knows of their ceiling.

import { potentialWindow, type PotentialWindow } from '../engine/freshScout.ts'
import type { GameState } from '../engine/season.ts'
import type { Player } from '../engine/types.ts'
import type { Save } from './storage.ts'

export const isCandidate = (s: GameState, id: string) => !!s.freshmanCandidates?.some((p) => p.id === id)

/** One manual look narrows the window by one grade; a preview shows the grade. */
export function candidateWindow(s: GameState, save: Save, p: Player): PotentialWindow {
  return potentialWindow(p, save.previewed?.includes(p.id) ? 99 : s.observation.looks[p.id] ?? 0)
}
