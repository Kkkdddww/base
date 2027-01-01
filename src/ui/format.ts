// Small display helpers. Hidden values (mental, effort, aptitude, r) never pass through here.

import { monthAt } from '../engine/calendar.ts'
import type { ShownCard } from '../engine/card.ts'
import { hitRate, type Memo, type MemoTag, type Verdict } from '../engine/memo.ts'
import { POSITION_GROUP, SYSTEMS } from '../engine/constants.ts'
import { currentGrade, currentOverall, currentPotential, gradeIndex, overallAt, potentialGrade, potentialsByPosition } from '../engine/player.ts'
import { cardAt, cardOf, cleanupId, spotKnown, type GameState } from '../engine/season.ts'
import type { FieldPos, Grade, Player, Position } from '../engine/types.ts'
import { isOwn } from './players.ts'

export const gradeNow = (p: Player): Grade => currentGrade(currentOverall(p))
export const gradePot = (p: Player): Grade => potentialGrade(currentPotential(p))

/** The 4번 타자 of a rendered state: a state object never changes once it is on screen (game.tsx). */
const cleanups = new WeakMap<GameState, { id: string | undefined }>()

/** How a card reads right now: this month's grade for our players, the plain grade for everyone else. */
export function cardFor(s: GameState, p: Player): ShownCard {
  if (!isOwn(s, p.id)) {
    const value = currentOverall(p)
    return { value, grade: currentGrade(value), label: currentGrade(value), reason: null }
  }
  let c = cleanups.get(s)
  if (!c) cleanups.set(s, c = { id: cleanupId(s) })
  return cardOf(s, p, c.id)
}

export { traitOf } from '../engine/card.ts'

export const ALL_POSITIONS: readonly (FieldPos | 'P')[] = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']

/** Positions shown without unlocking: the player's own group (pitchers: only P). */
export function openPositions(p: Player): Set<FieldPos | 'P'> {
  if (p.position === 'P') return new Set(['P'])
  const own = p.position === 'DH' ? null : POSITION_GROUP[p.position as FieldPos]
  return new Set(ALL_POSITIONS.filter((x) => x !== 'P' && (own === null || POSITION_GROUP[x as FieldPos] === own)))
}

/** Whether the manager has seen this player's other-group potentials (observation or the ad button). */
export const seesAll = (st: { observation: { revealed: string[] } }, save: { unlocked: string[] }, id: string) =>
  save.unlocked.includes(id) || st.observation.revealed.includes(id)

/** A position on the player card: his grade there, or null while the manager has not seen him there. */
export function positionGrade(s: GameState, save: { unlocked: string[] }, p: Player, pos: FieldPos | 'P'): string | null {
  if (SYSTEMS.observation) {
    return pos === p.position || openPositions(p).has(pos) || seesAll(s, save, p.id) ? potentialGrade(potentialsByPosition(p)[pos]) : null
  }
  if (pos === p.position) return cardFor(s, p).label
  const own = isOwn(s, p.id)
  if (!save.unlocked.includes(p.id) && !(own && spotKnown(s, p, pos))) return null
  return own ? cardAt(s, p, pos).label : currentGrade(overallAt(p, pos))
}

/** His card reads another grade than it did last month. */
export const moved = (s: GameState, p: Player) => p.lastGrade !== undefined && isOwn(s, p.id) && cardFor(s, p).grade !== p.lastGrade

/** "3/4 (75%)" */
export function rateText(memos: readonly Memo[], monthIndex?: number): string {
  const { hit, of } = hitRate(memos, monthIndex)
  return `${hit}/${of} (${percent(hit, of)}%)`
}
export const percent = (n: number, of: number) => (of ? Math.round((100 * n) / of) : 0)

/** "1년차 5월" from a run month. */
export function monthLabel(monthIndex: number): string {
  const { runYear, month } = monthAt(monthIndex)
  return `${runYear}년차 ${month}월`
}

/** What came true, in the words of the shared card. */
export const HIT_LINE: Record<MemoTag, string> = {
  awaken: '그가 터졌다', slump: '그가 흔들렸다', talent: '다른 자리가 그의 자리였다',
  killer: '그가 해냈다', pivot: '그가 팀을 이끌었다', recover: '그가 돌아왔다',
}

/** "[각성 임박] → 백도현, 투수 B−로 각성" */
export const hitText = (v: Verdict, label: string, name: string) => `[${label}] → ${name}, ${v.text}`

/**
 * The best position the manager can see whose potential grade beats the current one, if any.
 * One rule for every hint (lineup orange mark, 전향 후보 filter, 감독실): locked positions never count.
 */
export function betterPosition(p: Player, seeAll: boolean): { pos: FieldPos | 'P'; grade: Grade } | null {
  const mine = gradeIndex(gradePot(p))
  const open = openPositions(p)
  let best: { pos: FieldPos | 'P'; grade: Grade } | null = null
  for (const [pos, v] of Object.entries(potentialsByPosition(p)) as [FieldPos | 'P', number][]) {
    if (pos === p.position || (!seeAll && !open.has(pos))) continue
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

/** 이/가 by the last syllable's final consonant. */
export function subjParticle(word: string): string {
  const c = word.charCodeAt(word.length - 1)
  if (c < 0xac00 || c > 0xd7a3) return '이(가)'
  return (c - 0xac00) % 28 === 0 ? '가' : '이'
}
