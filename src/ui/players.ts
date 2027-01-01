// Lookups across the run for the screens.

import { leadOf } from '../engine/leads.ts'
import { transferOffers, userSchool, type GameState } from '../engine/season.ts'
import type { Player } from '../engine/types.ts'

/** Any player the user can open: own roster, alumni, pending candidates, transfer offers. */
export function findPlayer(s: GameState, id: string): Player | undefined {
  return userSchool(s).players.find((p) => p.id === id)
    ?? s.alumni.find((p) => p.id === id)
    ?? s.freshmanCandidates?.find((p) => p.id === id)
    ?? transferOffers(s).find((o) => o.player.id === id)?.player
}

export function isOwn(s: GameState, id: string): boolean {
  return userSchool(s).players.some((p) => p.id === id)
}

/** 주연: the leads still on the team, then the players whose card turned gold, newest first. */
export function featured(s: GameState): Player[] {
  const team = userSchool(s).players
  const risen = team.filter((p) => p.awakened && !leadOf(p)).sort((a, b) => b.awakened!.monthIndex - a.awakened!.monthIndex)
  return [...team.filter(leadOf), ...risen].slice(0, 10)
}
