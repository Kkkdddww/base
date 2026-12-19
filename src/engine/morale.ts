// Morale and personal goals (고도화 4단계). The user's school only: AI players keep morale 0 and no
// goals, so AI strength and the validated tables don't move. Goal choices use seeded rolls of
// their own (player id + year), never the main RNG.

import { isLastSummer } from './career.ts'
import { MORALE, POSITION_GROUP } from './constants.ts'
import { addMorale, is, moraleOf } from './personality.ts'
import { bestOtherPotential, currentOverall, currentPotential } from './player.ts'
import { createRng, hashString } from './rng.ts'
import type { Month, Player, Position, SchoolYear } from './types.ts'

export type GoalId = 'starter' | 'nationals' | 'pro' | 'convert' | 'surpass'
/** Convert targets: where the player would like to try. */
export type ConvertGroup = 'C' | 'IF' | 'OF' | 'P'

export interface Goal {
  id: GoalId
  /** Run year the goal was set in (it runs until the end of that school year, or the draft for 3rd-years). */
  runYear: number
  /** 선배 뛰어넘기: the upperclassman's id. 전향: the position group. */
  target?: string
  /** Name for the card (선배 이름). */
  targetName?: string
  state: 'open' | 'done' | 'failed'
}

const GROUP_LABEL: Record<ConvertGroup, string> = { C: '포수', IF: '내야수', OF: '외야수', P: '투수' }

export function goalText(g: Goal): string {
  switch (g.id) {
    case 'starter': return '주전 자리 잡기'
    case 'nationals': return '전국대회 나가기'
    case 'pro': return '프로 지명받기'
    case 'convert': return `${GROUP_LABEL[g.target as ConvertGroup] ?? '다른 포지션'}로 뛰어 보기`
    case 'surpass': return `${g.targetName ?? '선배'} 선배 넘어서기`
  }
}

export const groupOf = (pos: Position): ConvertGroup | 'DH' =>
  pos === 'P' ? 'P' : pos === 'DH' ? 'DH' : POSITION_GROUP[pos] === '1B' ? 'IF' : (POSITION_GROUP[pos] as ConvertGroup)

const GOAL_WEIGHTS: Record<string, Partial<Record<GoalId, number>>> = {
  hardWorker: { starter: 3, surpass: 3, nationals: 1, convert: 1 },
  competitor: { starter: 4, surpass: 3, nationals: 2 },
  leader: { nationals: 5, starter: 2 },
  shy: { convert: 3, starter: 2, nationals: 1 },
  genius: { surpass: 2, starter: 2, convert: 2 },
  fragile: { starter: 3, nationals: 2 },
  none: { starter: 2, nationals: 2 },
}

/**
 * This year's goal. 3rd-years think about the end: a high ceiling wants the draft, the rest want
 * one national tournament before they leave (고도화 5단계 "마지막 여름"). Others choose by personality.
 * `starters` = ids in the current best lineup (a starter doesn't pick "주전 자리").
 */
export function chooseGoal(p: Player, team: readonly Player[], starters: ReadonlySet<string>, runYear: number): Goal {
  const rng = createRng(hashString(`goal:${p.id}:${runYear}`))
  if (p.schoolYear === 3) return { id: currentPotential(p) >= 65 ? 'pro' : 'nationals', runYear, state: 'open' }
  const w = { ...GOAL_WEIGHTS[p.personality ?? 'none'] }
  if (starters.has(p.id)) delete w.starter
  // An upperclassman at the same spot who is better today.
  const mine = groupOf(p.position)
  const senior = team
    .filter((q) => q.schoolYear > p.schoolYear && groupOf(q.position) === mine && currentOverall(q) > currentOverall(p))
    .sort((a, b) => currentOverall(a) - currentOverall(b))[0]
  if (!senior) delete w.surpass
  const keys = (Object.keys(w) as GoalId[]).filter((k) => (w[k] ?? 0) > 0)
  if (keys.length === 0) return { id: 'nationals', runYear, state: 'open' }
  const total = keys.reduce((a, k) => a + w[k]!, 0)
  let x = rng.next() * total
  let id = keys[keys.length - 1]
  for (const k of keys) {
    x -= w[k]!
    if (x < 0) {
      id = k
      break
    }
  }
  if (id === 'surpass') return { id, runYear, target: senior!.id, targetName: senior!.name, state: 'open' }
  if (id === 'convert') {
    // Usually toward where his ceiling is higher (a clue that leans true, §9), sometimes a whim.
    const best = groupOf(bestOtherPotential(p).pos)
    const others = (['C', 'IF', 'OF', 'P'] as const).filter((g) => g !== mine)
    const target = best !== mine && best !== 'DH' && rng.next() < 0.6 ? best : others[Math.floor(rng.next() * others.length)]
    return { id, runYear, target, state: 'open' }
  }
  return { id, runYear, state: 'open' }
}

const schoolYearLabel = (y: SchoolYear) => `${y}학년`

/** Mark the goal reached: morale and effort up (effort raises realization, §4.6). Returns the line. */
export function reachGoal(p: Player): string | null {
  const g = p.goal
  if (!g || g.state !== 'open') return null
  g.state = 'done'
  addMorale(p, MORALE.goalMorale)
  p.effort = Math.min(100, p.effort + MORALE.goalEffort)
  ;(p.goalsDone ??= []).push(`${schoolYearLabel(p.schoolYear)} · ${goalText(g)}`)
  return `${p.name}: 목표였던 "${goalText(g)}"를 이뤘다`
}

export function failGoal(p: Player): string | null {
  const g = p.goal
  if (!g || g.state !== 'open') return null
  g.state = 'failed'
  addMorale(p, MORALE.goalFailMorale)
  return `${p.name}: "${goalText(g)}"는 이루지 못했다`
}

/** Goals that can be checked any month from the roster alone (전향, 선배 뛰어넘기). */
export function checkStandingGoals(team: readonly Player[]): string[] {
  const out: string[] = []
  for (const p of team) {
    const g = p.goal
    if (!g || g.state !== 'open') continue
    if (g.id === 'convert' && groupOf(p.position) === g.target && !p.adaptation) {
      const line = reachGoal(p)
      if (line) out.push(line)
    }
    if (g.id === 'surpass') {
      const senior = team.find((q) => q.id === g.target)
      // The senior left (graduated): the chance is gone, no blame.
      if (!senior) g.state = 'failed'
      else if (currentOverall(p) > currentOverall(senior)) {
        const line = reachGoal(p)
        if (line) out.push(line)
      }
    }
  }
  return out
}

export interface MoraleMonth {
  month: Month
  monthIndex: number
  /** Ids starting this month. */
  starters: ReadonlySet<string>
}

/**
 * One month of morale after the games (call after growth, so `monthsBench` counts this month).
 * Benched players sour by personality; starters recover; a good mood fades; a leader keeps the floor.
 */
export function monthlyMorale(team: readonly Player[], m: MoraleMonth): void {
  for (const p of team) {
    const before = moraleOf(p)
    if (m.starters.has(p.id)) {
      if (before < 0) addMorale(p, 1)
    } else if (p.schoolYear === 3 && isLastSummer(m.month)) {
      // A 3rd-year's last summer on the bench.
      addMorale(p, -1)
    } else if (is(p, 'competitor')) {
      if (p.career.monthsBench % MORALE.benchEvery.competitor === 0) addMorale(p, -1)
    } else if (!is(p, 'hardWorker') && !is(p, 'shy') && p.career.monthsBench % MORALE.benchEvery.other === 0) {
      addMorale(p, -1)
    }
    if (before > 0 && moraleOf(p) === before && m.monthIndex % 3 === 0) addMorale(p, -1)
  }
  const leader = team.some((p) => is(p, 'leader') && p.schoolYear >= 2 && m.starters.has(p.id))
  if (leader) for (const p of team) if (moraleOf(p) < -1) p.morale = -1
}

/** A tournament ended: deep runs lift everyone; an early exit shakes the fragile. */
export function tournamentMorale(team: readonly Player[], good: boolean, bad: boolean): void {
  for (const p of team) {
    if (good) addMorale(p, 1)
    else if (bad && is(p, 'fragile')) addMorale(p, -2)
  }
}

/**
 * Position change chosen by the manager. A wished move lifts him now (the goal pays off later too);
 * an unwished one stings by personality, more for a move out of his group; a second change while
 * still adapting stings everyone (so positions can't be shuffled freely).
 */
export function conversionMorale(p: Player, to: Position): void {
  const C = MORALE.conversion
  const g = p.goal
  if (g?.id === 'convert' && g.target === groupOf(to) && g.state === 'open') {
    addMorale(p, C.wished)
    return
  }
  let d = p.adaptation ? C.again : 0
  const otherGroup = p.position === 'DH' || to === 'DH' ? false : groupOf(p.position) !== groupOf(to)
  if (is(p, 'shy')) d += C.shy
  if (is(p, 'fragile') && otherGroup) d += C.fragile
  if (is(p, 'competitor') && otherGroup) d += C.competitor
  if (d) addMorale(p, d)
}

/** Players unhappy enough to ask for a talk (감독실 "챙겨야 할 선수", 불만 badge). */
export const wantsTalk = (p: Player) => moraleOf(p) <= MORALE.complainAt
