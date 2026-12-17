// Talent mastery and specialized training (고도화 3단계). After a talent is discovered the manager
// can build it: a specialized training path speeds the talent's stat (×1.5, the rest ×0.75, like
// a training focus) and, month by month, raises the talent's level, which multiplies its game
// effect. Ceilings never move (§5 cap holds): mastery changes the talent, not the stats' limits.
//
//   Lv1 → Lv2: discovered (stage 3+) and MASTERY.monthsPerLevel months of its training.
//   Lv2 → Lv3: proven in an official game (stage 4) and as many months again.
// 클러치 and 강심장 have no drill: they grow only from close late at-bats / closer outings in
// official games. 포수 리드 trains only while he actually catches.

import { MASTERY } from './constants.ts'
import { knownTalents, type DiscoveryBook } from './discovery.ts'
import { TALENTS, type Talent, type TalentId } from './talent.ts'
import { BAT_STATS, PITCH_STATS, type Player, type Stat } from './types.ts'

/** The stat each drill works on; null = no drill, experience only. */
export const TRAINING_STAT: Record<TalentId, Stat | null> = {
  fireball: 'velo',
  release: 'breaking',
  rubberArm: 'stamina',
  batEye: 'contact',
  range: 'defense',
  catcherLead: 'arm',
  clutch: null,
  bigHeart: null,
}

export const TRAINING_NAME: Record<TalentId, string> = {
  fireball: '구속 특화 훈련',
  release: '투구 폼 특화 훈련',
  rubberArm: '체력 특화 훈련',
  batEye: '타격 판단 훈련',
  range: '수비 범위 훈련',
  catcherLead: '포수 전용 훈련',
  clutch: '실전 접전 경험',
  bigHeart: '실전 접전 경험',
}

/** Why a talent can't be drilled right now, or null when it can. */
export function trainingBlock(book: DiscoveryBook, p: Player, id: TalentId): string | null {
  if (!knownTalents(book, p).includes(id)) return '아직 발견하지 못한 재능이다'
  if (TRAINING_STAT[id] === null) return '훈련으로는 키울 수 없다. 공식전 접전 경험으로만 자란다'
  if (id === 'catcherLead' && p.position !== 'C') return '포수로 뛰어야 훈련할 수 있다'
  if (id === 'fireball' && p.position !== 'P') return '투수로 뛰어야 훈련할 수 있다'
  if (levelOf(p, id) >= 3) return '이미 끝까지 키웠다'
  return null
}

export const levelOf = (p: Player, id: TalentId): number => p.talents?.find((t) => t.id === id)?.level ?? 0

/** Stats close to each drill: they keep normal speed (×1.0) instead of the small unrelated cost. */
export const RELATED_STATS: Record<TalentId, readonly Stat[]> = {
  fireball: ['stamina'],
  release: ['control'],
  rubberArm: ['velo'],
  batEye: ['power'],
  range: ['speed'],
  catcherLead: ['defense'],
  clutch: [],
  bigHeart: [],
}

/**
 * Growth multipliers this month while specialized training is on (§15.5): the drilled stat ×1.5,
 * related stats ×1.0, everything else ×0.85. It takes the place of the training focus (never
 * stacked with it). Undefined = no drill this month, the player's own focus applies.
 */
export function trainingMultipliers(book: DiscoveryBook, p: Player): Partial<Record<Stat, number>> | undefined {
  const id = p.talentFocus
  if (!id || trainingBlock(book, p, id)) return undefined
  const out: Partial<Record<Stat, number>> = {}
  for (const k of [...BAT_STATS, ...PITCH_STATS]) out[k] = MASTERY.unrelated
  for (const k of RELATED_STATS[id]) out[k] = MASTERY.related
  out[TRAINING_STAT[id]!] = MASTERY.drilled
  return out
}

export interface LevelUp { playerId: string; talent: TalentId; level: number; text: string }

/**
 * One month of mastery for the user's player after growth: a drilled talent moves a month toward
 * its next level. Returns the level-up, if any.
 */
export function tickTraining(book: DiscoveryBook, p: Player): LevelUp | null {
  const id = p.talentFocus
  if (!id || trainingBlock(book, p, id)) return null
  return addMastery(book, p, id, 1)
}

/** Close-game experience for 클러치 / 강심장 (from official games). */
export function addExperience(book: DiscoveryBook, p: Player, id: 'clutch' | 'bigHeart', months: number): LevelUp | null {
  if (!knownTalents(book, p).includes(id)) return null
  return addMastery(book, p, id, months)
}

function addMastery(book: DiscoveryBook, p: Player, id: TalentId, months: number): LevelUp | null {
  const t = p.talents!.find((x) => x.id === id) as Talent
  if (t.level >= 3) return null
  t.train += months
  const proven = (book[p.id]?.leads ?? []).some((l) => l.talent >= 0 && p.talents![l.talent].id === id && l.stage >= 4)
  if (t.train < MASTERY.monthsPerLevel || (t.level === 2 && !proven)) return null
  t.level = (t.level + 1) as Talent['level']
  t.train = 0
  return { playerId: p.id, talent: id, level: t.level, text: `${p.name}: ${TALENTS[id].name} ${t.level}단계로 성장` }
}

/** For the card: months done toward the next level and what still blocks it. */
export function masteryProgress(book: DiscoveryBook, p: Player, id: TalentId): { level: number; months: number; need: number; waitingProof: boolean } {
  const t = p.talents?.find((x) => x.id === id)
  const proven = (book[p.id]?.leads ?? []).some((l) => l.talent >= 0 && p.talents![l.talent].id === id && l.stage >= 4)
  return { level: t?.level ?? 0, months: Math.min(t?.train ?? 0, MASTERY.monthsPerLevel), need: MASTERY.monthsPerLevel, waitingProof: t?.level === 2 && !proven }
}
