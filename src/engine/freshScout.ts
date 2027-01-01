// Freshman candidates before they join (첫 시즌 개선 1번): the ceiling shows as a window of grades
// with the true grade somewhere inside, plus a middle-school coach's line that is right 3 times in 4.
// Seeds come from the player id only, so today's candidates look the same to everyone.

import { FRESH_SCOUT, GRADES } from './constants.ts'
import { MS_RUMORS, transferRumor } from './clues.ts'
import { currentOverall, currentPotential, gradeIndex, potentialGrade } from './player.ts'
import { createRng, hashString } from './rng.ts'
import type { Grade, Player } from './types.ts'

export interface PotentialWindow {
  /** Best grade in the window (S side). */
  hi: Grade
  /** Worst grade in the window. */
  lo: Grade
  exact: boolean
}

/**
 * The window after `narrow` steps (one manual look = one step, a preview = all the way).
 * Each step drops one wrong end, so `windowGrades - 1` steps leave only the true grade.
 */
export function potentialWindow(p: Player, narrow = 0): PotentialWindow {
  const t = gradeIndex(potentialGrade(currentPotential(p)))
  const w = FRESH_SCOUT.windowGrades
  const rng = createRng(hashString(`window:${p.id}`))
  // Index 0 is S. Place the truth at a random slot, then slide the window inside S..F.
  let top = t - Math.floor(rng.next() * w)
  top = Math.max(0, Math.min(GRADES.length - w, top))
  let bottom = top + w - 1
  for (let i = 0; i < Math.min(narrow, w - 1); i++) {
    const canTop = top !== t
    const canBottom = bottom !== t
    const dropTop = canTop && (!canBottom || rng.next() < 0.5)
    if (dropTop) top++
    else bottom--
  }
  return { hi: GRADES[top], lo: GRADES[bottom], exact: top === bottom }
}

export const windowLabel = (w: PotentialWindow) => (w.exact ? w.hi : `${w.lo}~${w.hi}`)

/** Midpoint grade index of a window (for the "read the range only" policy in the sims). */
export const windowMid = (w: PotentialWindow) => (gradeIndex(w.hi) + gradeIndex(w.lo)) / 2

/** 맡기기: the best ceilings as the screen shows them (`seen`), then whoever plays best today. */
export function pickByRange(cands: readonly Player[], n: number, seen: (p: Player) => PotentialWindow = (p) => potentialWindow(p)): string[] {
  return [...cands].sort((a, b) => windowMid(seen(a)) - windowMid(seen(b)) || currentOverall(b) - currentOverall(a)).slice(0, n).map((p) => p.id)
}

/** The middle-school coach's line about work habits or nerves. */
export const freshmanRumor = (p: Player) => transferRumor(createRng(hashString(`ms:${p.id}`)), p, MS_RUMORS)
