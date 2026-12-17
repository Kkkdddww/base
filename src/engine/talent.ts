// Hidden talents (고도화 1단계). A talent is real data on the player (`Player.talents`) and works in
// games whether or not anyone has noticed it. What the manager knows lives apart, in discovery.ts.
// The UI never reads `Player.talents`: it reads `talentView` (discovery.ts) only.

import { TALENT } from './constants.ts'
import { createRng, hashString, pick, type Rng } from './rng.ts'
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
  fireball: { id: 'fireball', name: '강속구', effect: '실제 경기에서 공이 기록보다 빠르다', area: 'pitch', role: 'P', baseDifficulty: 1 },
  release: { id: 'release', name: '독특한 릴리스', effect: '타자가 공을 늦게 본다. 안타를 덜 맞는다', area: 'pitch', role: 'P', baseDifficulty: 2 },
  rubberArm: { id: 'rubberArm', name: '고무팔', effect: '선발로 한 이닝 더 버틴다', area: 'pitch', role: 'P', baseDifficulty: 2 },
  bigHeart: { id: 'bigHeart', name: '강심장', effect: '접전 후반에 흔들리지 않고 오히려 강해진다', area: 'mind', role: 'any', baseDifficulty: 3 },
  batEye: { id: 'batEye', name: '정교한 선구안', effect: '볼넷이 늘고 삼진이 준다', area: 'bat', role: 'bat', baseDifficulty: 2 },
  range: { id: 'range', name: '광역 수비', effect: '수비 범위가 넓어 팀 수비가 단단해진다', area: 'field', role: 'bat', baseDifficulty: 1 },
  clutch: { id: 'clutch', name: '클러치 능력', effect: '7회 이후 접전 타석에서 더 잘 친다', area: 'bat', role: 'bat', baseDifficulty: 3 },
  catcherLead: { id: 'catcherLead', name: '뛰어난 포수 리드', effect: '포수로 앉으면 투수의 제구와 변화구가 좋아진다', area: 'field', role: 'bat', baseDifficulty: 2 },
}

export const TALENT_IDS = Object.keys(TALENTS) as TalentId[]

const eligible = (role: Position | 'P'): TalentId[] =>
  TALENT_IDS.filter((id) => {
    const r = TALENTS[id].role
    return r === 'any' || (r === 'P' ? role === 'P' : role !== 'P')
  })

/**
 * Talents for a new player. Seeded by the player's id, not the main stream, so adding talents
 * changed no existing roster or result, and "오늘의 신입생" have the same talents for everyone.
 */
export function rollTalents(id: string, role: Position | 'P'): Talent[] {
  const rng = createRng(hashString(`talent:${id}`))
  const x = rng.next()
  const count = x < TALENT.twoChance ? 2 : x < TALENT.twoChance + TALENT.oneChance ? 1 : 0
  const pool = eligible(role)
  const out: Talent[] = []
  for (let i = 0; i < count; i++) {
    const left = pool.filter((t) => !out.some((o) => o.id === t))
    if (left.length === 0) break
    out.push(makeTalent(rng, pick(rng, left)))
  }
  return out
}

function makeTalent(rng: Rng, id: TalentId): Talent {
  const d = TALENTS[id].baseDifficulty + (rng.next() < TALENT.harderChance ? 1 : 0)
  return { id, difficulty: Math.min(3, d) as Talent['difficulty'] }
}

export const hasTalent = (p: Player, id: TalentId): boolean => p.talents?.some((t) => t.id === id) ?? false

// ── Game effects (used by game.ts) ──────────────────────────
// Every function returns the neutral value for a player without talents, and none of them draws
// random numbers, so talentless games are exactly the validated §6 simulation.

export const T = TALENT.effect

/** Pitching stats as they play: 강속구 adds velocity, 독특한 릴리스 adds deception (breaking). */
export function pitchTalentBonus(p: Player): { velo: number; breaking: number } {
  const fire = hasTalent(p, 'fireball')
  return {
    velo: fire ? T.fireballVelo : 0,
    breaking: (fire ? T.fireballBreaking : 0) + (hasTalent(p, 'release') ? T.releaseBreaking : 0),
  }
}

/** 고무팔: extra starter innings. */
export const starterInningsBonus = (p: Player): number => (hasTalent(p, 'rubberArm') ? T.rubberArmInnings : 0)

/** 정교한 선구안: walk rate up and strikeout rate down by this much. */
export const eyeBonus = (p: Player): number => (hasTalent(p, 'batEye') ? T.batEye : 0)

/** 광역 수비: team defense value added by each fielder with it (8 fielders average). */
export const rangeBonus = (fielders: readonly Player[]): number =>
  fielders.filter((p) => hasTalent(p, 'range')).length * T.rangeDefense / 8

/** 뛰어난 포수 리드: pitcher control/breaking bonus while this catcher is behind the plate. */
export const catcherLeadBonus = (catcher: Player | null): number =>
  catcher && catcher.position === 'C' && hasTalent(catcher, 'catcherLead') ? T.catcherLead : 0

/**
 * Close-and-late multiplier on top of hidden mental (§6.3). 강심장 never plays weaker than "strong";
 * 클러치 adds to the batter's swing.
 */
export function clutchFactor(p: Player, mentalFactor: number, batting: boolean): number {
  let f = mentalFactor
  if (hasTalent(p, 'bigHeart')) f = Math.max(f, 1 + T.bigHeart)
  if (batting && hasTalent(p, 'clutch')) f *= 1 + T.clutch
  return f
}
