// Hidden talents (고도화 1단계). A talent is real data on the player (`Player.talents`) and works in
// games whether or not anyone has noticed it. What the manager knows lives apart, in discovery.ts.
// The UI never reads `Player.talents`: it reads `talentView` (discovery.ts) only.

import { AI_SCOUTING, TALENT } from './constants.ts'
import { createRng, hashString, type Rng } from './rng.ts'
import type { Player, Position } from './types.ts'

export type TalentId =
  | 'fireball' | 'release' | 'rubberArm' | 'bigHeart'
  | 'batEye' | 'range' | 'clutch' | 'catcherLead'

/** Where a talent shows itself (used by observation, 2단계). */
export type TalentArea = 'pitch' | 'bat' | 'field' | 'mind'

export interface Talent {
  id: TalentId
  /** 1 easy … 3 hard to notice. Multiplies the evidence needed. */
  difficulty: 1 | 2 | 3
  /** Mastery 1–3 (3단계). 1 = as born, works undiscovered. 2–3 only through the user's specialized training. */
  level: 1 | 2 | 3
  /** Months of specialized training (or close-game experience) toward the next level. */
  train: number
}

export interface TalentDef {
  id: TalentId
  name: string
  /** One line for the card once discovered. */
  effect: string
  area: TalentArea
  /** Who can be born with it. */
  role: 'P' | 'bat' | 'any'
  baseDifficulty: 1 | 2 | 3
}

export const TALENTS: Record<TalentId, TalentDef> = {
  fireball: { id: 'fireball', name: '강속구', effect: '구속이 문턱(62)을 넘으면 삼진이 크게 는다. 야수라면 투수로 던질 때만 드러난다', area: 'pitch', role: 'any', baseDifficulty: 1 },
  release: { id: 'release', name: '독특한 릴리스', effect: '타순이 처음 한 바퀴 도는 동안 안타를 거의 맞지 않는다. 두 바퀴째부터는 평범하다', area: 'pitch', role: 'P', baseDifficulty: 2 },
  rubberArm: { id: 'rubberArm', name: '고무팔', effect: '대회에서 연달아 던져도 덜 지친다', area: 'pitch', role: 'P', baseDifficulty: 2 },
  bigHeart: { id: 'bigHeart', name: '강심장', effect: '접전 후반에 흔들리지 않고 오히려 강해진다. 마무리 투수로 제격이다', area: 'mind', role: 'any', baseDifficulty: 3 },
  batEye: { id: 'batEye', name: '정교한 선구안', effect: '볼넷이 늘고 삼진이 준다. 공을 오래 봐서 상대 선발을 빨리 지치게 한다', area: 'bat', role: 'bat', baseDifficulty: 2 },
  range: { id: 'range', name: '광역 수비', effect: '수비 범위가 넓다. 유격수·중견수에서 가장 빛나고 1루에서는 거의 티가 안 난다', area: 'field', role: 'bat', baseDifficulty: 1 },
  clutch: { id: 'clutch', name: '클러치 능력', effect: '7회 이후 접전 타석에서 훨씬 잘 친다. 대타로도 쓸 수 있다', area: 'bat', role: 'bat', baseDifficulty: 3 },
  catcherLead: { id: 'catcherLead', name: '뛰어난 포수 리드', effect: '포수로 앉으면 투수를 이끈다. 오래 호흡을 맞춘 투수, 제구가 약한 투수일수록 효과가 크다', area: 'field', role: 'bat', baseDifficulty: 2 },
}

export const TALENT_IDS = Object.keys(TALENTS) as TalentId[]

/** Birth weight of each talent by role (P0: tuned by simulation so no talent floods the pool). */
const weightFor = (id: TalentId, role: Position | 'P'): number => {
  const w = TALENT.birthWeight[id]
  return role === 'P' ? w.P : role === 'C' && id === 'catcherLead' ? w.bat * 2 : w.bat
}

/**
 * Talents for a new player. Seeded by the player's id, not the main stream, so adding talents
 * changed no existing roster or result, and "오늘의 신입생" have the same talents for everyone.
 */
export function rollTalents(id: string, role: Position | 'P'): Talent[] {
  const rng = createRng(hashString(`talent:${id}`))
  const x = rng.next()
  const count = x < TALENT.twoChance ? 2 : x < TALENT.twoChance + TALENT.oneChance ? 1 : 0
  const out: Talent[] = []
  for (let i = 0; i < count; i++) {
    const left = TALENT_IDS.filter((t) => weightFor(t, role) > 0 && !out.some((o) => o.id === t))
    if (left.length === 0) break
    let r = rng.next() * left.reduce((a, t) => a + weightFor(t, role), 0)
    const chosen = left.find((t) => (r -= weightFor(t, role)) < 0) ?? left[left.length - 1]
    out.push(makeTalent(rng, chosen))
  }
  return out
}

function makeTalent(rng: Rng, id: TalentId): Talent {
  const d = TALENTS[id].baseDifficulty + (rng.next() < TALENT.harderChance ? 1 : 0)
  return { id, difficulty: Math.min(3, d) as Talent['difficulty'], level: 1, train: 0 }
}

export const hasTalent = (p: Player, id: TalentId): boolean => p.talents?.some((t) => t.id === id) ?? false

export const talentOf = (p: Player, id: TalentId): Talent | undefined => p.talents?.find((t) => t.id === id)

/** Effect multiplier from mastery (0 when the player lacks the talent). */
export function mult(p: Player, id: TalentId): number {
  const t = talentOf(p, id)
  return t ? TALENT.levelMult[(t.level ?? 1) - 1] : 0
}

// ── Game effects (used by game.ts) ──────────────────────────
// Talents are conditional: each one pays off only in a situation the manager can arrange (a velocity
// threshold, the first time through the order, a position, a battery, a close late at-bat, a role).
// Every function is neutral for a player without the talent and draws no random numbers, so
// talentless games are exactly the validated §6 simulation.

export const T = TALENT.effect

/**
 * Extra strikeout chance for a pitcher. 강속구 pays off only once the real velocity reaches the
 * threshold (the training goal); below it there is just a little extra life on the ball.
 */
export function fireballK(p: Player): number {
  const m = mult(p, 'fireball')
  if (m === 0) return 0
  return p.pitch.velo.cur >= T.fireballThreshold ? T.fireballK * m : T.fireballKBelow * m
}

/** 독특한 릴리스: in-play hit chance drop while `faced` (batters this pitcher has faced) < 9. */
export function releaseHitShift(p: Player, faced: number): number {
  return faced < T.releaseBatters ? -T.releaseHit * mult(p, 'release') : 0
}

/** 고무팔: share of tournament fatigue this pitcher takes on (1 = normal). */
export const fatigueGain = (p: Player): number => Math.max(0, 1 - T.rubberArmCut * mult(p, 'rubberArm'))

/** 정교한 선구안: walk rate up and strikeout rate down by this much. */
export const eyeBonus = (p: Player): number => T.batEye * mult(p, 'batEye')
/** 정교한 선구안: innings taken off the opposing starter's limit per plate appearance. */
export const eyeTire = (p: Player): number => T.batEyeTire * mult(p, 'batEye')

/** 광역 수비: team defense added, by position (8 fielders average). */
export function rangeBonus(fielders: readonly Player[]): number {
  let sum = 0
  for (const p of fielders) {
    const m = mult(p, 'range')
    if (m > 0) sum += T.rangeDefense * m * (T.rangeByPosition[p.position as keyof typeof T.rangeByPosition] ?? 0)
  }
  return sum / 8
}

/**
 * 뛰어난 포수 리드: control/breaking added to `pitcher` while this catcher is behind the plate.
 * Grows with months the two have been a battery (`catcher.battery`) and helps wild pitchers most.
 */
export function catcherLeadBonus(catcher: Player | null, pitcher: Player): number {
  if (!catcher || catcher.position !== 'C') return 0
  const m = mult(catcher, 'catcherLead')
  if (m === 0) return 0
  const months = catcher.battery?.[pitcher.id] ?? 0
  const synergy = T.leadSynergyBase + (1 - T.leadSynergyBase) * Math.min(1, months / T.leadSynergyMonths)
  const need = Math.min(T.leadNeedMax, Math.max(T.leadNeedMin, 1 + (T.leadControlRef - pitcher.pitch.control.cur) / T.leadControlScale))
  return T.catcherLead * m * synergy * need
}

/**
 * Close-and-late multiplier on top of hidden mental (§6.3). 강심장 never plays weaker than "strong";
 * 클러치 adds to the batter's swing.
 */
export function clutchFactor(p: Player, mentalFactor: number, batting: boolean): number {
  let f = mentalFactor
  const heart = mult(p, 'bigHeart')
  if (heart > 0) f = Math.max(f, 1 + T.bigHeart * heart)
  const cl = mult(p, 'clutch')
  if (batting && cl > 0) f *= 1 + T.clutch * cl
  return f
}

// ── Who knows what (§15.3: AI schools use talents too) ───────

/** What an AI school knows about its player: what its yearly evaluations have recognized. */
export const aiKnows = (p: Player): TalentId[] => p.aiKnown ?? []

/** Talents that can't show in the player's current role. */
export const roleLocked = (id: TalentId, p: Player): boolean =>
  (id === 'fireball' && p.position !== 'P') || (id === 'catcherLead' && p.position !== 'C')

/**
 * An AI school's yearly evaluation of one player (end of February). Each unrecognized talent is
 * noticed with a chance by school tier and difficulty, lower when the role hides it. Seeded by
 * player, talent and year, so it does not touch the main random stream. Once known, always known.
 */
export function aiEvaluate(p: Player, tier: keyof typeof AI_SCOUTING.base, year: number, bonus = 0): void {
  for (const t of p.talents ?? []) {
    if (p.aiKnown?.includes(t.id)) continue
    const chance = (AI_SCOUTING.base[tier] + bonus) * AI_SCOUTING.difficulty[t.difficulty - 1] * (roleLocked(t.id, p) ? AI_SCOUTING.roleLocked : 1)
    if (createRng(hashString(`ai:${p.id}:${t.id}:${year}`)).next() < chance) (p.aiKnown ??= []).push(t.id)
  }
}
