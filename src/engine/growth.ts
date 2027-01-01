// Monthly growth and position changes (CLAUDE.md §5, §4.5).
// Functions here mutate the player in place: the season loop owns the state.

import { ADAPTATION, BATTING_WEIGHTS, GROWTH, PITCHER_WEIGHTS, POSITION_GROUP, STRENGTH_WEIGHTS } from './constants.ts'
import { realization } from './player.ts'
import {
  BAT_STATS, PITCH_STATS,
  type BatStat, type FieldPos, type Month, type PitchStat, type Player, type Position, type Stat, type StatValue,
} from './types.ts'

export interface GrowthContext {
  month: Month
  /** Counted as a regular this month (주전 개월). Sets growth when `play` is missing. */
  starter: boolean
  /** Playing time 0–1 (PLAYING_TIME): growth = bench + (starter − bench) × play. Overrides `starter` for growth. */
  play?: number
  /** Training focus override (§5). Defaults to the player's own `focus`. Empty = all ×1.0. */
  focus?: readonly Stat[]
  /** Spent the season as cleanup hitter (§6.4). Not used in v0.1. */
  cleanup?: boolean
  /**
   * Per-stat multipliers that replace the training focus this month (specialized talent training,
   * §15.5). Stats not listed use 1.0. Multiplies the monthly step only: targets and caps stay.
   */
  statMultipliers?: Partial<Record<Stat, number>>
  /** Extra multiplier on every stat (morale, facilities). Default 1. */
  extra?: number
  /** Extra per-stat multipliers on top of training (weight room). */
  statExtra?: Partial<Record<Stat, number>>
}

const has = (list: readonly number[], m: number) => list.includes(m)

/** Every multiplier except the per-stat training focus. */
export function baseModifier(p: Player, ctx: GrowthContext): number {
  let k = GROWTH.typeByYear[p.growthType][p.schoolYear - 1]
  if (has(GROWTH.winterMonths, ctx.month)) k *= GROWTH.winter
  if (has(GROWTH.tournamentMonths, ctx.month)) k *= GROWTH.tournament
  const play = ctx.play ?? (ctx.starter ? 1 : 0)
  k *= GROWTH.bench + (GROWTH.starter - GROWTH.bench) * play
  if (p.twoWay) k *= GROWTH.twoWay
  if (ctx.cleanup) k *= GROWTH.cleanup
  if (ctx.extra !== undefined) k *= ctx.extra
  return k
}

export function focusModifier(stat: Stat, focus: readonly Stat[] | undefined): number {
  if (!focus || focus.length === 0) return 1
  return focus.includes(stat) ? GROWTH.focus : GROWTH.nonFocus
}

/** target = start + (cap − start) × r; one month moves 8% × modifier of the way (§5). */
export function grownValue(s: StatValue, r: number, modifier: number): number {
  const target = s.start + (s.cap - s.start) * r
  const next = s.cur + (target - s.cur) * GROWTH.rate * modifier
  return Math.min(next, s.cap)
}

/** Which stat sets grow: pitchers → pitching, fielders/DH → batting, two-way → both. */
export function growingSets(p: Player): { bat: boolean; pitch: boolean } {
  if (p.twoWay) return { bat: true, pitch: true }
  return p.position === 'P' ? { bat: false, pitch: true } : { bat: true, pitch: false }
}

/** Apply one month of growth, then advance any adaptation. Returns per-stat gains (for the §9 growth graph). */
export function applyMonthlyGrowth(p: Player, ctx: GrowthContext): Partial<Record<Stat, number>> {
  const r = realization(p)
  const base = baseModifier(p, ctx)
  const gains: Partial<Record<Stat, number>> = {}
  const sets = growingSets(p)
  const grow = <K extends Stat>(keys: readonly K[], values: Record<K, StatValue>) => {
    for (const k of keys) {
      const s = values[k]
      const perStat = (ctx.statMultipliers ? ctx.statMultipliers[k] ?? 1 : focusModifier(k, ctx.focus ?? p.focus)) * (ctx.statExtra?.[k] ?? 1)
      // 각성 can lift a stat past its usual target: it holds there instead of sliding back.
      const grown = grownValue(s, r, base * perStat)
      const next = p.awakened ? Math.max(s.cur, grown) : grown
      gains[k] = next - s.cur
      s.cur = next
    }
  }
  if (sets.bat) grow<BatStat>(BAT_STATS, p.bat)
  if (sets.pitch) grow<PitchStat>(PITCH_STATS, p.pitch)
  tickAdaptation(p)
  const c = p.career
  if (ctx.starter) c.monthsStarter++
  else c.monthsBench++
  c.monthlyGain.push(Object.values(gains).reduce((a, b) => a + (b ?? 0), 0))
  if (c.monthlyGain.length > 12) c.monthlyGain.shift()
  return gains
}

export function tickAdaptation(p: Player): void {
  const a = p.adaptation
  if (!a) return
  a.elapsed += 1
  if (a.elapsed >= a.months) p.adaptation = null
}

// ── Position change (§4.5) ──────────────────────────────────

/** Months of adaptation for moving from → to, starting in `month`. 0 = none. */
export function adaptationMonths(from: Position, to: Position, month: Month): number {
  if (from === to || to === 'DH') return 0
  let months: number
  if (to === 'P') months = from === 'P' ? 0 : ADAPTATION.batterToPitcherMonths
  else if (from === 'P' || from === 'DH') months = ADAPTATION.otherGroupMonths
  else months = POSITION_GROUP[from] === POSITION_GROUP[to as FieldPos] ? ADAPTATION.sameGroupMonths : ADAPTATION.otherGroupMonths
  if (months === 0) return 0
  if (has(GROWTH.winterMonths, month)) months -= ADAPTATION.winterReduction
  return Math.max(ADAPTATION.minMonths, months)
}

/**
 * Move a player. Changing again during adaptation restarts the count at the new position.
 * Pitching aptitude is not modelled, so the effective-aptitude ramp only affects field positions;
 * for → 'P' the adaptation still blocks the "적응 중" state shown on the card.
 */
export function changePosition(p: Player, to: Position, month: Month): void {
  if (p.position === to) return
  const months = adaptationMonths(p.position, to, month)
  p.conversions.push({ from: p.position, to })
  p.position = to
  p.adaptation = months > 0 ? { to, months, elapsed: 0 } : null
}

/** Each stat's weight in team strength for this player's role (§6.1): what the "추천 훈련" button trains. */
function strengthWeight(p: Player, stat: Stat): number {
  if (p.position === 'P') return (PITCHER_WEIGHTS as Record<string, number>)[stat] ?? 0
  const W = STRENGTH_WEIGHTS
  const bat = (BATTING_WEIGHTS as Record<string, number>)[stat]
  if (bat !== undefined) return (W.batting * bat) / 9
  return stat === 'defense' && p.position !== 'DH' ? W.defense / 8 : 0
}

/**
 * Recommended training direction (§5): the two stats with the most team strength left to gain,
 * (growth target − current) × strength weight. Focus only speeds growth; the target is unchanged.
 */
export function recommendedFocus(p: Player, count = 2): Stat[] {
  const r = realization(p)
  const stats: readonly Stat[] = p.position === 'P' ? PITCH_STATS : BAT_STATS
  const value = (s: StatValue) => s.start + (s.cap - s.start) * r - s.cur
  const sets = p.position === 'P' ? p.pitch : p.bat
  return [...stats]
    .map((k) => ({ k, gain: strengthWeight(p, k) * value((sets as Record<string, StatValue>)[k]) }))
    .filter((x) => x.gain > 0)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, count)
    .map((x) => x.k)
}
