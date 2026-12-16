// Pro draft (CLAUDE.md §8): every 3rd-year in the country ranked by draft score; top 100 picked.

import { DRAFT, SCOUT_INTEREST } from './constants.ts'
import {
  currentGrade, currentOverall, currentPotential, fieldOverall, gradeIndex, mentalTier, pitcherOverall,
  potentialGrade, realization,
} from './player.ts'
import { uniform, type Rng } from './rng.ts'
import type { School } from './school.ts'
import { exposureScore } from './tournament.ts'
import type { Grade, Player, Position } from './types.ts'

export interface DraftScore {
  G: number
  H: number
  E: number
  bonus: number
  total: number
}

/** Graduation ability: current position overall; two-way players count their better side. */
export function graduationAbility(p: Player): number {
  const at = currentOverall(p)
  if (!p.twoWay) return at
  const other = p.position === 'P' ? Math.max(...(['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'] as const).map((x) => fieldOverall(p, x))) : pitcherOverall(p)
  return Math.max(at, other)
}

export function draftScore(p: Player, cleanupSeason = false): DraftScore {
  const G = graduationAbility(p)
  const H = Math.min(DRAFT.hMax, Math.max(0, currentPotential(p) - G))
  const E = exposureScore(p)
  let bonus = 0
  if (p.position === 'P' && p.pitch.velo.cur >= DRAFT.veloMin) bonus += DRAFT.bonusVelo
  if (p.position !== 'P' && p.bat.arm.cur >= DRAFT.armMin) bonus += DRAFT.bonusArm
  if (cleanupSeason) bonus += DRAFT.bonusCleanup
  if (p.twoWay && pitcherOverall(p) >= DRAFT.twoWayMin && currentOverall(p) >= DRAFT.twoWayMin) bonus += DRAFT.bonusTwoWay
  return { G, H, E, bonus, total: DRAFT.wG * G + DRAFT.wH * H + DRAFT.wE * E + bonus }
}

export interface DraftPick {
  playerId: string
  name: string
  schoolId: string
  schoolName: string
  position: Position
  /** 1-based overall pick, null = undrafted. */
  pick: number | null
  round: number | null
  score: DraftScore
  /** National rank among all 3rd-years by draft score. */
  rank: number
  entryGrade: Grade
  entryPotential: Grade
  finalGrade: Grade
  conversions: { from: Position; to: Position }[]
  /** Why the player fell short of their potential, if they did (§8 card). */
  shortfall: string | null
}

/** Rank every 3rd-year; ties broken by seeded jitter. */
export function runDraft(rng: Rng, schools: School[]): DraftPick[] {
  const rows: { p: Player; s: School; score: DraftScore; jitter: number }[] = []
  for (const s of schools) {
    for (const p of s.players) if (p.schoolYear === 3) rows.push({ p, s, score: draftScore(p), jitter: uniform(rng, 0, 1e-6) })
  }
  rows.sort((a, b) => b.score.total + b.jitter - (a.score.total + a.jitter))
  const slots = DRAFT.teams * DRAFT.rounds
  return rows.map(({ p, s, score }, i) => {
    const drafted = i < slots
    return {
      playerId: p.id,
      name: p.name,
      schoolId: s.id,
      schoolName: s.name,
      position: p.position,
      pick: drafted ? i + 1 : null,
      round: drafted ? Math.floor(i / DRAFT.teams) + 1 : null,
      score,
      rank: i + 1,
      entryGrade: currentGrade(p.entry.overall),
      entryPotential: potentialGrade(p.entry.potential),
      finalGrade: currentGrade(score.G),
      conversions: [...p.conversions],
      shortfall: shortfallReason(p),
    }
  })
}

/**
 * A short reason when the player finished 2+ grades below the potential they arrived with (§8, §9).
 * Reads hidden values, but only to explain an outcome after the fact.
 */
export function shortfallReason(p: Player): string | null {
  const gap = gradeIndex(currentGrade(currentOverall(p))) - gradeIndex(potentialGrade(currentPotential(p)))
  if (gap < 2) return null
  const c = p.career
  if (c.monthsBench > c.monthsStarter) return '출전 기회 부족'
  if (p.conversions.length >= 2) return '잦은 포지션 변경'
  if (p.effort < 40) return '노력 부족으로 정체'
  if (mentalTier(p.mental) === 'weak') return '큰 경기 부담'
  if (realization(p) < 0.65) return '성장이 늦었다'
  return null
}

/** "관중석 프로 스카우트 수" for a projected rank (§8 clue). */
export function scoutsInStands(rng: Rng, projectedRank: number): number {
  for (const band of SCOUT_INTEREST) {
    if (projectedRank <= band.maxRank) return Math.round(uniform(rng, band.scouts[0], band.scouts[1]))
  }
  return 0
}

/** Projected national rank of each 3rd-year right now (used before September). */
export function projectedRanks(schools: School[]): Map<string, number> {
  const rows: { id: string; total: number }[] = []
  for (const s of schools) for (const p of s.players) if (p.schoolYear === 3) rows.push({ id: p.id, total: draftScore(p).total })
  rows.sort((a, b) => b.total - a.total)
  return new Map(rows.map((r, i) => [r.id, i + 1]))
}
