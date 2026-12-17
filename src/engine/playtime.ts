// Playing time (밸런스 개선 1): who actually plays official games. Growth and morale follow this, not
// the lineup on paper, so moving prospects into the lineup in months without games earns nothing.

import { PLAYING_TIME } from './constants.ts'
import { growingSets } from './growth.ts'
import type { Player } from './types.ts'

/** This month's share 0–1 from the counted plate appearances / outs and the team's games. */
export function monthShare(p: Player, games: number): number {
  const bat = (p.career.monthPa ?? 0) / (games * PLAYING_TIME.batPaPerGame)
  const pitch = (p.career.monthOuts ?? 0) / (games * PLAYING_TIME.pitchOutsPerGame)
  const sets = growingSets(p)
  const v = sets.bat && sets.pitch ? Math.max(bat, pitch) : sets.pitch ? pitch : bat
  return Math.max(0, Math.min(1, v))
}

/**
 * End of the month: blend this month's share into the kept playing time (weight games / (games +
 * memoryGames)); with no games the last value stays. Clears the month counters.
 */
export function settlePlayingTime(players: readonly Player[], games: number): void {
  for (const p of players) {
    const c = p.career
    if (games > 0) {
      const share = monthShare(p, games)
      const w = games / (games + PLAYING_TIME.memoryGames)
      c.play = c.play === undefined ? share : c.play * (1 - w) + share * w
    }
    delete c.monthPa
    delete c.monthOuts
  }
}

export const playOf = (p: Player): number => p.career.play ?? PLAYING_TIME.unknown
export const isRegular = (p: Player): boolean => playOf(p) >= PLAYING_TIME.regular
