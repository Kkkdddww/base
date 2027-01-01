// What this manager knows of a player's ceiling (v2.3): a range of grades until 감독의 눈 opens it.

import { potentialWindow, type PotentialWindow } from '../engine/freshScout.ts'
import type { GameState } from '../engine/season.ts'
import type { Player } from '../engine/types.ts'
import type { Save } from './storage.ts'

export const isCandidate = (s: GameState, id: string) => !!s.freshmanCandidates?.some((p) => p.id === id)

/** Exact after 감독의 눈, and for graduates. Each look (관찰, when that system is on) drops one wrong end. */
export function ceilingOf(s: GameState, save: Save, p: Player): PotentialWindow {
  const open = save.previewed?.includes(p.id) || s.alumni.some((x) => x.id === p.id)
  return potentialWindow(p, open ? 99 : s.observation.looks[p.id] ?? 0)
}
