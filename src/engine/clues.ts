// Everyday scenes that hint at hidden effort/mental (CLAUDE.md §9).
// Temporary lines until §12-3 is decided. Never name the trait: show behavior only.

import { hiddenSpot } from './card.ts'
import { AWAKEN, POSITION_GROUP, SIGN, TRANSFER } from './constants.ts'
import { mentalTier } from './player.ts'
import { chance, createRng, hashString, pick, type Rng } from './rng.ts'
import type { Month, Player, Position } from './types.ts'

export type SceneKind = 'effortHigh' | 'effortLow' | 'mentalStrong' | 'mentalWeak'

export const SCENES: Record<SceneKind, readonly string[]> = {
  effortHigh: [
    '훈련이 끝나고 혼자 남아 배팅을 했다',
    '새벽에 먼저 나와 운동장을 뛰고 있었다',
    '쉬는 날에도 배트를 들고 나왔다',
    '자기 타격 영상을 몇 번이고 돌려 보고 있었다',
    '선배에게 수비 요령을 물으러 갔다',
  ],
  effortLow: [
    '훈련이 끝나자마자 가장 먼저 짐을 쌌다',
    '스트레칭을 대충 하고 넘어갔다',
    '개인 훈련 시간에 휴대폰을 보고 있었다',
    '지난주와 같은 지적을 또 받았다',
    '러닝 마지막 바퀴를 걸어서 들어왔다',
  ],
  mentalStrong: [
    '중요한 순간에 오히려 웃고 있었다',
    '역전당한 뒤에도 더그아웃에서 목소리를 냈다',
    '삼진을 당하고도 다음 타석을 차분히 기다렸다',
    '관중석이 시끄러울수록 더 집중했다',
    '큰 경기 전날에도 평소처럼 잤다',
  ],
  mentalWeak: [
    '결승 전날 밤 잠을 설쳤다',
    '경기 전 화장실을 몇 번이나 다녀왔다',
    '관중이 많아지자 표정이 굳었다',
    '실책 하나에 고개를 오래 숙이고 있었다',
    '큰 경기 전날 밥을 거의 못 먹었다',
  ],
}

export interface Clue {
  runYear: number
  month: Month
  playerId: string
  text: string
  /** More than an everyday scene: he looked at home in another place, or can't wait to play. */
  sign?: 'spot' | 'hunger'
}

/** A scene tells the truth this often; otherwise it's noise (§9 "단서 하나는 우연일 수 있다"). */
export const SCENE_TRUTH = 0.75
export const SCENES_PER_MONTH = 2
const BIG_GAME_MONTHS: readonly number[] = [6, 7, 10]

function trueKind(p: Player, mental: boolean): SceneKind | null {
  if (mental) {
    const t = mentalTier(p.mental)
    return t === 'strong' ? 'mentalStrong' : t === 'weak' ? 'mentalWeak' : null
  }
  if (p.effort >= 60) return 'effortHigh'
  if (p.effort <= 40) return 'effortLow'
  return null
}

export function monthlyScenes(rng: Rng, players: Player[], runYear: number, month: Month): Clue[] {
  if (players.length === 0) return []
  const out: Clue[] = []
  const used = new Set<string>()
  for (let i = 0; i < SCENES_PER_MONTH; i++) {
    const pool = players.filter((p) => !used.has(p.id))
    if (pool.length === 0) break
    const p = pick(rng, pool)
    used.add(p.id)
    const mental = BIG_GAME_MONTHS.includes(month) ? chance(rng, 0.7) : chance(rng, 0.25)
    const truth = trueKind(p, mental)
    const kind: SceneKind = truth && chance(rng, SCENE_TRUTH)
      ? truth
      : mental ? pick(rng, ['mentalStrong', 'mentalWeak'] as const) : pick(rng, ['effortHigh', 'effortLow'] as const)
    out.push({ runYear, month, playerId: p.id, text: `${p.name}: ${pick(rng, SCENES[kind])}` })
  }
  return out
}

// ── Signs (v2.3): a better position, and 간절함 ──────────────

type SpotGroup = 'P' | 'C' | '1B' | 'IF' | 'OF'
const SPOT_GROUPS: readonly SpotGroup[] = ['P', 'C', '1B', 'IF', 'OF']
const spotGroup = (pos: Position): SpotGroup => (pos === 'P' ? 'P' : pos === 'DH' ? '1B' : POSITION_GROUP[pos] as SpotGroup)

/** Seen in passing in a place that suits him. The place is never named. */
export const SPOT_SCENES: Record<SpotGroup, readonly string[]> = {
  P: ['캐치볼을 하는데 공 끝이 살아서 들어왔다', '장난삼아 마운드에 섰는데 미트가 뒤로 밀렸다'],
  C: ['불펜에서 투수 공을 대신 받아 주는데, 미트 소리가 남달랐다. 2루 송구도 곧게 뻗었다', '앉은 채로 2루까지 한 번에 던졌다'],
  '1B': ['1루에서 송구를 대신 받아 주는데, 빠지는 공이 없었다', '낮게 튀는 송구를 다리 벌려 전부 건져 냈다'],
  IF: ['내야 펑고를 대신 받아 주는데, 첫발이 빠르고 송구가 정확했다', '내야 훈련에 끼더니 공이 글러브에서 한 번도 튀지 않았다'],
  OF: ['외야 뜬공을 끝까지 쫓아가 잡더니, 홈까지 한 번에 던졌다', '머리 위로 넘어가는 공을 돌아보지도 않고 잡았다'],
}

/** 간절함 from outside, in someone steady enough to use it: one chance away from 각성. */
export const HUNGER_SCENES: readonly string[] = [
  '다음 경기가 언제냐고 또 물었다',
  '출전 명단 앞에 한참을 서 있었다',
  '벤치에서도 글러브를 벗지 않았다',
  '경기가 끝나고도 유니폼을 갈아입지 않았다',
  '감독 앞을 지날 때마다 몸을 풀고 있었다',
]

/** The sign that a player belongs somewhere else, or null when he does not. */
export function spotSign(p: Player, runYear: number, month: Month, rng: Rng): Clue | null {
  const to = hiddenSpot(p)
  return to && { runYear, month, playerId: p.id, text: `${p.name}: ${pick(rng, SPOT_SCENES[spotGroup(to)])}`, sign: 'spot' }
}

/**
 * This month's signs, from a roll of their own (the main RNG never sees them). Mostly true, sometimes
 * nothing but a good day. `found` = the manager knows his better position already.
 */
export function monthlySigns(team: readonly Player[], c: { runSeed: number; monthIndex: number; runYear: number; month: Month }, found: (p: Player) => boolean): Clue[] {
  const rng = createRng(hashString(`sign:${c.runSeed}:${c.monthIndex}`))
  const out: Clue[] = []
  if (team.length === 0) return out
  const hidden = team.filter((p) => !found(p) && hiddenSpot(p))
  if (hidden.length > 0 && chance(rng, SIGN.spot)) out.push(spotSign(pick(rng, hidden), c.runYear, c.month, rng)!)
  else if (chance(rng, SIGN.spotNoise)) {
    const p = pick(rng, team)
    const group = pick(rng, SPOT_GROUPS.filter((g) => g !== spotGroup(p.position)))
    out.push({ runYear: c.runYear, month: c.month, playerId: p.id, text: `${p.name}: ${pick(rng, SPOT_SCENES[group])}`, sign: 'spot' })
  }
  const rest = team.filter((p) => p.id !== out[0]?.playerId)
  const hungry = rest.filter((p) => (p.desire ?? 0) >= AWAKEN.desire && p.mental >= AWAKEN.mental)
  const who = hungry.length > 0 && chance(rng, SIGN.hunger) ? pick(rng, hungry) : chance(rng, SIGN.hungerNoise) ? pick(rng, rest) : null
  if (who) out.push({ runYear: c.runYear, month: c.month, playerId: who.id, text: `${who.name}: ${pick(rng, HUNGER_SCENES)}`, sign: 'hunger' })
  return out
}

/** What the former school's coach says about a transfer candidate: behavior, right most of the time. */
export const RUMORS: Record<SceneKind, readonly string[]> = {
  effortHigh: [
    '그 학교 코치 말로는 늘 마지막까지 남아 훈련한다고 한다',
    '쉬는 날에도 혼자 운동장에 나온다는 이야기가 있다',
    '지적받은 것은 다음 날 고쳐 온다고 한다',
  ],
  effortLow: [
    '훈련이 끝나면 제일 먼저 사라진다는 이야기가 있다',
    '개인 훈련은 거의 하지 않는다는 소문이다',
    '같은 지적을 몇 달째 듣고 있다고 한다',
  ],
  mentalStrong: [
    '큰 경기일수록 표정이 편해진다고 한다',
    '실책을 해도 다음 공에 금방 집중한다는 평이다',
  ],
  mentalWeak: [
    '대회만 되면 연습 때 모습이 안 나온다는 이야기가 있다',
    '관중이 많으면 몸이 굳는다는 소문이다',
  ],
}

/** What a freshman candidate's middle-school coach says (첫 시즌 개선 1번), same odds as transfers. */
export const MS_RUMORS: Record<SceneKind, readonly string[]> = {
  effortHigh: [
    '중학교 감독 말로는 훈련장 불을 제일 늦게 끄는 아이라고 한다',
    '중학교 때 쉬는 날에도 혼자 공을 던지러 나왔다고 한다',
    '한 번 짚어 준 것은 다음 날 고쳐 왔다고 한다',
  ],
  effortLow: [
    '중학교 감독 말로는 시킨 것만 한다고 한다',
    '중학교 때 개인 훈련은 거의 안 했다는 이야기가 있다',
    '재능은 있는데 게으르다는 소리를 자주 들었다고 한다',
  ],
  mentalStrong: [
    '중학교 결승에서도 평소처럼 쳤다고 한다',
    '실수해도 금방 털어낸다는 평이다',
  ],
  mentalWeak: [
    '중학교 때 큰 경기만 되면 손이 떨렸다는 이야기가 있다',
    '연습 때와 시합 때가 딴사람 같다는 소리를 들었다고 한다',
  ],
}

/** One rumor about work habits or nerves, chosen by its own seeded roll so it can be wrong (§9). */
export function transferRumor(rng: Rng, p: Player, table: Record<SceneKind, readonly string[]> = RUMORS): string {
  const mental = chance(rng, 0.4)
  const truth = trueKind(p, mental)
  const kind: SceneKind = truth && chance(rng, TRANSFER.rumorTruth)
    ? truth
    : mental ? pick(rng, ['mentalStrong', 'mentalWeak'] as const) : pick(rng, ['effortHigh', 'effortLow'] as const)
  return pick(rng, table[kind])
}
