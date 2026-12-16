// Small display helpers. Hidden values (mental, effort, aptitude, r) never pass through here.

import { POSITION_GROUP } from '../engine/constants.ts'
import { currentGrade, currentOverall, currentPotential, gradeIndex, potentialGrade, potentialsByPosition } from '../engine/player.ts'
import type { FieldPos, Grade, Player, Position } from '../engine/types.ts'

export const gradeNow = (p: Player): Grade => currentGrade(currentOverall(p))
export const gradePot = (p: Player): Grade => potentialGrade(currentPotential(p))

export const ALL_POSITIONS: readonly (FieldPos | 'P')[] = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']

/** Positions shown without unlocking: the player's own group (pitchers: only P). */
export function openPositions(p: Player): Set<FieldPos | 'P'> {
  if (p.position === 'P') return new Set(['P'])
  const own = p.position === 'DH' ? null : POSITION_GROUP[p.position as FieldPos]
  return new Set(ALL_POSITIONS.filter((x) => x !== 'P' && (own === null || POSITION_GROUP[x as FieldPos] === own)))
}

/** The best position whose potential grade beats the current one, if any (lineup orange mark §10). */
export function betterPosition(p: Player): { pos: FieldPos | 'P'; grade: Grade } | null {
  const mine = gradeIndex(gradePot(p))
  let best: { pos: FieldPos | 'P'; grade: Grade } | null = null
  for (const [pos, v] of Object.entries(potentialsByPosition(p)) as [FieldPos | 'P', number][]) {
    if (pos === p.position) continue
    const g = potentialGrade(v)
    if (gradeIndex(g) < mine && (!best || gradeIndex(g) < gradeIndex(best.grade))) best = { pos, grade: g }
  }
  return best
}

export const isPitcher = (p: { position: Position }) => p.position === 'P'

/** "12/16" from a KST date seed 20261216. */
export const dateLabel = (seed: number) => `${Math.floor(seed / 100) % 100}/${seed % 100}`

/** 을/를 by the last syllable's final consonant. */
export function objParticle(word: string): string {
  const c = word.charCodeAt(word.length - 1)
  if (c < 0xac00 || c > 0xd7a3) return '을(를)'
  return (c - 0xac00) % 28 === 0 ? '를' : '을'
}
