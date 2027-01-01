// Cards that move (v2.3): the grade on a card is "지금 이 순간의 등급". Condition, nerves, pressure and a
// slump shake it within one grade of the real one; another position can read better; hidden 간절함 ends
// in an awakening. Our school only, and every roll is seeded by run, month and player, so the main RNG
// and the game results never shift.

import { AWAKEN, CARD, CURRENT_GRADE_MIN, DESIRE, GRADES, SLUMP, TEST } from './constants.ts'
import { leadOf } from './leads.ts'
import { PERSONALITIES } from './personality.ts'
import { clamp, currentGrade, currentOverall, gradeIndex, mentalTier, overallAt } from './player.ts'
import { createRng, hashString, uniform } from './rng.ts'
import type { StatLine } from './stats.ts'
import { BAT_STATS, FIELD_POSITIONS, PITCH_STATS, type FieldPos, type Grade, type Month, type Player, type StatValue } from './types.ts'

/** 특성 in brackets: a lead's own, otherwise the personality. */
export const traitOf = (p: Player): string | null =>
  leadOf(p)?.trait ?? (p.personality ? PERSONALITIES[p.personality].name : null)

// ── The shown grade ─────────────────────────────────────────

const STEP = 10 / 3
/** A grade with thirds: 57.9 → "C+", 54 → "C", 71 → "A−". S and F have none. */
export function gradeLabel(value: number): string {
  const g = currentGrade(value)
  if (g === 'S' || g === 'F') return g
  const up = value - CURRENT_GRADE_MIN[g]
  return up < STEP ? `${g}−` : up >= 2 * STEP ? `${g}+` : g
}

export interface CardContext {
  month: Month
  /** He bats 4th right now. */
  cleanup: boolean
}

const burdened = (p: Player) => leadOf(p)?.trait === '부담'

/** 부담치 −0.08…+0.08: the 4번 타자 in game months, everyone in the knockout months. */
export function pressureOf(p: Player, c: CardContext): number {
  const inGames = (CARD.gameMonths as readonly number[]).includes(c.month)
  const big = (CARD.bigMonths as readonly number[]).includes(c.month)
  if (c.cleanup && inGames && burdened(p)) return -CARD.pressure
  if (!big && !(c.cleanup && inGames)) return 0
  return clamp((p.mental - 50) * CARD.pressurePerMental, -CARD.pressure, CARD.pressure)
}

export const conditionOf = (p: Player) => p.condition ?? 1
const mentalFactor = (p: Player) => CARD.mentalBase + CARD.mentalSpan * (p.mental / 100)

/**
 * Shown value for a real one: the three factors, then back inside one grade of the real grade. In a
 * slump it stands exactly one grade lower.
 */
export function shownValue(p: Player, real: number, c: CardContext): number {
  const i = gradeIndex(currentGrade(real))
  const min = (at: number) => CURRENT_GRADE_MIN[GRADES[at]]
  const top = p.slump !== undefined && i < GRADES.length - 1 ? min(i) - 0.01 : i >= 2 ? min(i - 2) - 0.01 : 100
  return clamp(real * conditionOf(p) * mentalFactor(p) * (1 + pressureOf(p, c)), Math.max(0, min(Math.min(GRADES.length - 1, i + 1))), top)
}

export type ShakeReason = '컨디션 ↑' | '컨디션 ↓' | '부담' | '슬럼프'
export interface ShownCard {
  value: number
  grade: Grade
  label: string
  /** Why the card sits away from its usual grade this month. null = nothing to say. */
  reason: ShakeReason | null
}

export function shownCard(p: Player, c: CardContext, real = currentOverall(p)): ShownCard {
  const value = shownValue(p, real, c)
  const cond = conditionOf(p) - 1
  const press = pressureOf(p, c)
  // 부담 is named first: unlike a bad day, the manager can do something about it (the batting order).
  const reason: ShakeReason | null = p.slump !== undefined ? '슬럼프' : press <= -CARD.noteFrom && press + cond < 0 ? '부담'
    : cond <= -CARD.noteFrom ? '컨디션 ↓' : cond >= CARD.noteFrom ? '컨디션 ↑' : null
  return { value, grade: currentGrade(value), label: gradeLabel(value), reason }
}

// ── 포지션 테스트 ────────────────────────────────────────────

export type TestPos = FieldPos | 'P'
export const TEST_POSITIONS: readonly TestPos[] = ['P', ...FIELD_POSITIONS]
export type TestResult = 'rise' | 'same' | 'fall'

/** What one look at another position says, condition aside: 상승 is a better letter and a real gap. */
export function testResult(p: Player, pos: TestPos): TestResult {
  const now = currentOverall(p)
  const there = overallAt(p, pos)
  const up = gradeIndex(currentGrade(now)) - gradeIndex(currentGrade(there))
  return up > 0 && there - now >= TEST.rise ? 'rise' : up < 0 ? 'fall' : 'same'
}

/** Where he would read best, if that is a 상승. */
export function hiddenSpot(p: Player): TestPos | null {
  const best = TEST_POSITIONS.filter((x) => x !== p.position).reduce((a, b) => (overallAt(p, b) > overallAt(p, a) ? b : a))
  return testResult(p, best) === 'rise' ? best : null
}

// ── 컨디션 · 간절함 · 슬럼프 ──────────────────────────────────

const rollFor = (what: string, runSeed: number, p: Player, n: number) => createRng(hashString(`${what}:${runSeed}:${n}:${p.id}`))

/** This month's condition, 0.90–1.10. A moody player (유건) lands near either end. */
export function rollCondition(runSeed: number, monthIndex: number, p: Player): number {
  let x = rollFor('cond', runSeed, p, monthIndex).next()
  if (leadOf(p)?.moody) x = x < 0.5 ? x / 2 : 1 - (1 - x) / 2
  return CARD.condMin + (CARD.condMax - CARD.condMin) * x
}

/** 간절함 on arrival: 30–60, more on the bench and for a 3rd-year. The leads bring their own. */
export function rollDesire(runSeed: number, p: Player, bench: boolean): number {
  const base = uniform(rollFor('desire', runSeed, p, 0), ...DESIRE.start)
  return Math.min(100, base + (bench ? DESIRE.startBench : 0) + (p.schoolYear === 3 ? DESIRE.startSenior : 0))
}

export interface MonthPlayed {
  /** Our official games this month and how many we won. */
  games: number
  won: number
  /** Ids of our players who got into a game. */
  appeared: ReadonlySet<string>
  /** Ids whose games this month end in a slump. */
  cold?: ReadonlySet<string>
}

/** His games of the month, in order: two hitless in a row, or two beatings on the mound. */
export function wentCold(lines: readonly StatLine[]): boolean {
  const hitless = lines.filter((l) => l.pa >= SLUMP.pa).map((l) => l.h === 0)
  const beaten = lines.filter((l) => l.r >= SLUMP.runs).length
  return beaten >= SLUMP.games || hitless.some((_, i) => i + SLUMP.games <= hitless.length && hitless.slice(i, i + SLUMP.games).every(Boolean))
}

/** Sitting out a month of games, or playing in one the team did not win, makes him want it more. */
export function updateDesire(p: Player, m: MonthPlayed): void {
  if (m.games === 0) return
  const up = !m.appeared.has(p.id) ? DESIRE.bench : m.won * 2 <= m.games ? DESIRE.crisis : 0
  p.desire = Math.min(100, (p.desire ?? 0) + up)
}

/**
 * Whether a slump ends as the month opens: a month of it usually, two at most. Nerves decide, except
 * for the [부담] lead: batting 4th keeps him in it, and moving him ends it.
 */
function recovers(p: Player, c: { runSeed: number; monthIndex: number; cleanupId?: string }): boolean {
  if (c.monthIndex - p.slump! >= SLUMP.months) return true
  return burdened(p) ? p.id !== c.cleanupId : rollFor('slump', c.runSeed, p, c.monthIndex).next() < SLUMP.recover[mentalTier(p.mental)]
}

// ── 각성 ────────────────────────────────────────────────────

export interface Awakening { playerId: string; from: string; to: string }

/** Every hidden condition met, whatever room is left. `runYear` = the school year just played in. */
export function readyToAwaken(p: Player, runYear: number): boolean {
  const line = p.stats?.[runYear]
  const months = p.career.monthlyGain.slice(-AWAKEN.months)
  return (p.desire ?? 0) >= AWAKEN.desire
    && p.mental >= AWAKEN.mental
    && (line ? line.g + line.app : 0) >= AWAKEN.games
    && months.length === AWAKEN.months && months.every((x) => x >= AWAKEN.growth)
}

/**
 * Lift every stat of his position by the same amount, up to the ceilings: the roll, or a little more
 * (still inside the range) when that is what it takes to turn the card's grade. false = no room to rise.
 */
function lift(p: Player, roll: number, ctx: CardContext): boolean {
  const set: StatValue[] = p.position === 'P' ? PITCH_STATS.map((k) => p.pitch[k]) : BAT_STATS.map((k) => p.bat[k])
  const before = set.map((s) => s.cur)
  const apply = (by: number) => set.forEach((s, i) => { s.cur = Math.min(s.cap, before[i] + by) })
  const from = currentOverall(p)
  const grade = shownCard(p, ctx).grade
  let by = roll
  apply(by)
  while (shownCard(p, ctx).grade === grade && by < AWAKEN.gain[1]) apply(by = Math.min(AWAKEN.gain[1], by + 0.5))
  if (shownCard(p, ctx).grade === grade) apply(roll)
  if (currentOverall(p) - from >= AWAKEN.minRise) return true
  apply(0)
  return false
}

export interface Opening {
  awakenings: Awakening[]
  /** Who falls into a slump this month, and whose slump is over. */
  slump: string | null
  recovered: string[]
}

/**
 * The start of a month for our players: 간절함 from the month just played, this month's conditions,
 * slumps that end, at most one that begins, then the awakenings: everyone ready whom the manager has
 * pinned [각성 임박] on, or else the hungriest one. He is never in bad shape that month.
 */
export function openMonth(team: readonly Player[], c: {
  runSeed: number; monthIndex: number; month: Month; playedYear: number; played: MonthPlayed
  cleanupId?: string
  /** Players the manager expects to awaken. */
  expected?: ReadonlySet<string>
}): Opening {
  const out: Opening = { awakenings: [], slump: null, recovered: [] }
  const carries = (p: Player) => burdened(p) && p.id === c.cleanupId
  // Cold bats only turn into a slump for those without strong nerves; the heaviest load goes first.
  const cold = team.filter((p) => p.slump === undefined && c.played.cold?.has(p.id) && mentalTier(p.mental) !== 'strong')
    .sort((a, b) => Number(carries(b)) - Number(carries(a)) || a.mental - b.mental)[0]
  for (const p of team) {
    updateDesire(p, c.played)
    p.condition = rollCondition(c.runSeed, c.monthIndex, p)
    if (p.slump !== undefined && recovers(p, c)) {
      delete p.slump
      out.recovered.push(p.id)
    }
  }
  if (cold) {
    cold.slump = c.monthIndex
    out.slump = cold.id
  }
  const expected = (p: Player) => c.expected?.has(p.id) ?? false
  const ready = team.filter((p) => readyToAwaken(p, c.playedYear)).sort((a, b) => Number(expected(b)) - Number(expected(a)) || b.desire! - a.desire!)
  for (const p of ready) {
    if (out.awakenings.length > 0 && !expected(p)) break
    const { condition, slump } = p
    const ctx = { month: c.month, cleanup: p.id === c.cleanupId }
    p.condition = Math.max(1, condition!)
    const from = shownCard(p, ctx).label
    delete p.slump
    if (!lift(p, uniform(rollFor('awaken', c.runSeed, p, c.monthIndex), ...AWAKEN.gain), ctx)) {
      p.condition = condition
      if (slump !== undefined) p.slump = slump
      continue
    }
    p.desire = (p.desire ?? 0) - AWAKEN.cost
    const to = shownCard(p, ctx).label
    p.awakened = { monthIndex: c.monthIndex, from, to }
    out.awakenings.push({ playerId: p.id, from, to })
  }
  return out
}
