// Personality (고도화 4단계). A visible label drawn once, at generation, from the hidden mental and
// effort with a seeded roll of its own: a clue that leans the right way, never the answer (§9).
// No new hidden numbers: everything here reads mental, effort and potential.

import { MORALE, PERSONALITY, SYSTEMS } from './constants.ts'
import { createRng, hashString } from './rng.ts'
import type { Player } from './types.ts'

export type PersonalityId = 'hardWorker' | 'competitor' | 'leader' | 'shy' | 'genius' | 'fragile'

export interface PersonalityDef {
  name: string
  /** What the manager sees on the card. Says how the player acts, not what his hidden values are. */
  text: string
}

export const PERSONALITIES: Record<PersonalityId, PersonalityDef> = {
  hardWorker: { name: '노력형', text: '벤치에 있어도 꺾이지 않는다' },
  competitor: { name: '승부욕', text: '벤치에 오래 두면 속을 끓인다. 접전에서 한 번 더 집중한다' },
  leader: { name: '리더형', text: '2학년 이상 주전으로 뛰면 팀 분위기가 무너지지 않는다' },
  shy: { name: '내성적', text: '벤치는 견디지만 원치 않는 전향에는 움츠러든다' },
  genius: { name: '천재형', text: '가진 것이 쉽게 드러난다' },
  fragile: { name: '유리멘탈', text: '대회에서 지면 크게 흔들린다' },
}

export const PERSONALITY_IDS = Object.keys(PERSONALITIES) as PersonalityId[]

/**
 * Seeded by the player id (not the main RNG), so adding personalities left every existing roster
 * and result unchanged. `potential` is the potential the player was generated with.
 */
export function rollPersonality(id: string, mental: number, effort: number, potential: number): PersonalityId {
  const W = PERSONALITY.weight
  const pos = (x: number) => Math.max(0, x)
  const w: Record<PersonalityId, number> = {
    hardWorker: pos(effort - W.hardWorker.effortFrom) * W.hardWorker.perPoint,
    competitor: pos(mental - W.competitor.mentalFrom) * W.competitor.perPoint + W.competitor.flat,
    leader: pos(mental - W.leader.mentalFrom) * W.leader.perPoint,
    shy: pos(W.shy.mentalBelow - mental) * W.shy.perPoint,
    genius: pos(potential - W.genius.potentialFrom) * W.genius.perPoint + pos(W.genius.lowEffortBelow - effort) * W.genius.lowEffortPerPoint,
    fragile: pos(W.fragile.mentalBelow - mental) * W.fragile.perPoint,
  }
  const total = PERSONALITY_IDS.reduce((a, k) => a + w[k] + PERSONALITY.base, 0)
  let x = createRng(hashString(`personality:${id}`)).next() * total
  for (const k of PERSONALITY_IDS) {
    x -= w[k] + PERSONALITY.base
    if (x < 0) return k
  }
  return 'competitor'
}

export const is = (p: Player, id: PersonalityId) => p.personality === id

// ── Morale ──────────────────────────────────────────────────

export const moraleOf = (p: Player) => p.morale ?? 0

export function addMorale(p: Player, n: number): void {
  if (!SYSTEMS.morale) return // v2.3: 간절함 (card.ts) took its place
  p.morale = Math.max(MORALE.min, Math.min(MORALE.max, moraleOf(p) + n))
}

export function moraleLabel(m: number): string {
  return m >= 2 ? '높음' : m === 1 ? '좋음' : m === 0 ? '보통' : m === -1 ? '낮음' : '바닥'
}

/** Growth multiplier from morale (only the user's players ever move off 0). */
export const moraleGrowth = (p: Player) => 1 + MORALE.growthPerStep * moraleOf(p)

/** Official close-and-late play: morale, and 승부욕. Exactly 1 for a player with neither. */
export function personalClutch(p: Player): number {
  const m = moraleOf(p)
  const k = m === 0 ? 1 : 1 + MORALE.clutchPerStep * m
  return is(p, 'competitor') ? k * (1 + PERSONALITY.competitorClutch) : k
}
