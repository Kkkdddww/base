// Pro draft (CLAUDE.md §8): every 3rd-year in the country ranked by draft score; top 100 picked.

import { monthAt } from './calendar.ts'
import { careerPath } from './career.ts'
import { DRAFT, POSITION_LABEL, SCOUT_INTEREST } from './constants.ts'
import type { DiscoveryBook } from './discovery.ts'
import {
  currentGrade, currentOverall, currentPotential, fieldOverall, gradeIndex, mentalTier, pitcherOverall,
  potentialGrade, realization,
} from './player.ts'
import { uniform, type Rng } from './rng.ts'
import type { School } from './school.ts'
import { TALENTS } from './talent.ts'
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
  /** Run year of the draft (set when stored in the user's history). */
  runYear?: number
  /** Where he goes next (고도화 5단계): pro, college, works team, or leaving baseball. */
  path?: string
  /** The team's best result that year and whether he played in it (user's history only). */
  lastSummer?: string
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
      path: careerPath(drafted, currentGrade(score.G), drafted ? Math.floor(i / DRAFT.teams) + 1 : null),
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

/**
 * The four story lines of the draft card (§10): entry, position path, tournaments, result.
 * `p` is the alumni record (career, transfer); without it the lines use the pick alone.
 * With the manager's discovery book, a talent the manager found replaces the tournament line
 * ("2학년 5월 독특한 릴리스 발견 → 3학년 7월 실전 검증 → 숙련 3단계"). Undiscovered talents never show.
 */
export function draftStory(pick: DraftPick, p?: Player, book?: DiscoveryBook): string[] {
  const entryPos = POSITION_LABEL[p?.entry.position ?? pick.position]
  const entry = p?.transfer
    ? `${p.transfer.from}에서 전학 온 ${entryPos}, 입학 때 ${pick.entryGrade} · 잠재력 ${pick.entryPotential}`
    : `${entryPos} ${pick.entryGrade}로 입학, 잠재력은 ${pick.entryPotential}`
  let path = pick.conversions.length > 0
    ? `${pick.conversions.map((c) => `${POSITION_LABEL[c.from]}에서 ${POSITION_LABEL[c.to]}`).join(', ')}로 전향`
    : `3년 내내 ${POSITION_LABEL[pick.position]}로 뛰었다`
  const goal = p?.goalsDone?.at(-1)
  if (goal) path += ` · "${goal.split(' · ')[1]}" 달성`
  let games = '대회 기록은 많지 않았다'
  if (p) {
    const c = p.career
    const parts: string[] = []
    if (c.highlights > 0) parts.push(`하이라이트 ${c.highlights}번`)
    if (pick.position !== 'P' && c.officialAb >= 20) parts.push(`대회 타율 ${(c.officialH / c.officialAb).toFixed(3).replace(/^0/, '')}`)
    if (c.monthsStarter > 0) parts.push(`주전 ${c.monthsStarter}개월`)
    if (parts.length) games = parts.join(' · ')
  }
  // Third line: a talent the manager found, else his awakening, else the last summer, else the numbers.
  const talent = (p && book ? talentStory(pick, p, book) : null) ?? (p?.awakened
    ? `${schoolMonth(pick, p.awakened.monthIndex)} 각성, 카드가 ${p.awakened.from}에서 ${p.awakened.to}로 바뀌었다`
    : null)
  const summer = pick.lastSummer && p?.career.lastSummer !== undefined
    ? `마지막 여름 ${pick.lastSummer}, ${p.career.lastSummer ? '주전으로 뛰었다' : '벤치에서 지켜봤다'}`
    : null
  if (talent) games = talent
  else if (summer) games = summer
  const result = pick.pick !== null
    ? `${pick.round}라운드 전체 ${pick.pick}순위로 프로 지명, 졸업 ${pick.finalGrade}`
    : `지명받지 못하고 ${pick.path ?? '대학 진학'}, 졸업 ${pick.finalGrade}${pick.shortfall ? ` (${pick.shortfall})` : ''}`
  return [entry, path, games, result]
}

/** "2학년 5월": a run month in the player's own school years (the draft year is his 3rd). */
function schoolMonth(pick: DraftPick, monthIndex: number): string {
  const { runYear, month } = monthAt(monthIndex)
  const sy = 3 - ((pick.runYear ?? runYear) - runYear)
  return sy >= 1 ? `${sy}학년 ${month}월` : `${month}월`
}

/** The card line for the most advanced talent the manager found (stage 3+), or null. */
export function talentStory(pick: DraftPick, p: Player, book: DiscoveryBook): string | null {
  const leads = (book[p.id]?.leads ?? []).filter((l) => l.talent >= 0 && l.stage >= 3 && p.talents?.[l.talent])
  if (leads.length === 0) return null
  const level = (i: number) => p.talents![i].level
  leads.sort((a, b) => b.stage - a.stage || level(b.talent) - level(a.talent) || (a.foundAt ?? 99) - (b.foundAt ?? 99))
  const lead = leads[0]
  const t = p.talents![lead.talent]
  const when = (n: number) => schoolMonth(pick, n)
  const parts = [`${lead.foundAt !== undefined ? `${when(lead.foundAt)} ` : ''}${TALENTS[t.id].name} 발견`]
  if (lead.stage >= 4 && lead.provenAt !== undefined) parts.push(`${when(lead.provenAt)} 실전 검증`)
  if (t.level >= 2) parts.push(`숙련 ${t.level}단계`)
  const line = parts.join(' → ')
  return leads.length > 1 ? `${line} 외 재능 ${leads.length - 1}개` : line
}
