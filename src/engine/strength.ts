// Team strength (CLAUDE.md §6.1). All stats = X → strength X.

import { BATTING_WEIGHTS, BULLPEN_SIZE, STRENGTH_WEIGHTS } from './constants.ts'
import { effectiveAptitude, pitcherOverall } from './player.ts'
import type { Lineup, Player } from './types.ts'

export function battingValue(p: Player): number {
  return BATTING_WEIGHTS.contact * p.bat.contact.cur + BATTING_WEIGHTS.power * p.bat.power.cur + BATTING_WEIGHTS.speed * p.bat.speed.cur
}

/** Average defense × effective aptitude of the 8 fielders (everyone but the DH). */
export function defenseValue(batters: readonly Player[]): number {
  const fielders = batters.filter((p) => p.position !== 'DH' && p.position !== 'P')
  if (fielders.length === 0) return 0
  let sum = 0
  for (const p of fielders) sum += p.bat.defense.cur * effectiveAptitude(p, p.position as Exclude<Player['position'], 'DH' | 'P'>)
  return sum / fielders.length
}

export function bullpenValue(bullpen: readonly Player[], ace?: Player): number {
  const pool = bullpen.filter((p) => p !== ace).map((p) => pitcherOverall(p)).sort((a, b) => b - a).slice(0, BULLPEN_SIZE)
  if (pool.length === 0) return ace ? pitcherOverall(ace) * 0.5 : 0
  return pool.reduce((s, x) => s + x, 0) / pool.length
}

export interface StrengthBreakdown {
  total: number
  batting: number
  starter: number
  bullpen: number
  defense: number
}

export function teamStrength(l: Lineup): StrengthBreakdown {
  const batting = l.batters.reduce((s, p) => s + battingValue(p), 0) / Math.max(1, l.batters.length)
  const starter = pitcherOverall(l.ace)
  const bullpen = bullpenValue(l.bullpen, l.ace)
  const defense = defenseValue(l.batters)
  const w = STRENGTH_WEIGHTS
  return {
    total: w.batting * batting + w.starter * starter + w.bullpen * bullpen + w.defense * defense,
    batting, starter, bullpen, defense,
  }
}
