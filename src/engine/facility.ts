// School facilities (고도화 7단계). The school earns a budget every month and from its results, and
// the manager chooses what to build. Effects reach training, recovery and observation; they apply to
// the user's school only (AI schools keep their level through recruiting quality, §7.3).
// Designed to grow: more facilities or a richer budget only add entries here.

import { FACILITY, FATIGUE, GROWTH } from './constants.ts'
import type { Month, Stat } from './types.ts'

export type FacilityId = 'field' | 'indoor' | 'weight' | 'rehab' | 'analysis'
export type Facilities = Record<FacilityId, number>

export const FACILITIES: Record<FacilityId, { name: string; effect: (level: number) => string }> = {
  field: { name: '야구장 정비', effect: (l) => `출전이 적은 선수도 연습 경기를 더 뛴다. 출전 없는 선수 성장 ×${Math.min(GROWTH.starter, GROWTH.bench + FACILITY.field * l).toFixed(2)}` },
  indoor: { name: '실내 연습장', effect: (l) => `12~2월 동계훈련 성장 +${Math.round(FACILITY.indoor * l * 100)}%` },
  weight: { name: '웨이트 트레이닝실', effect: (l) => `파워·구속 성장 +${Math.round(FACILITY.weight * l * 100)}%` },
  rehab: { name: '재활 시설', effect: (l) => `대회 연투 피로가 다음 경기에 ${Math.round((FATIGUE.carry - FACILITY.rehab * l) * 100)}%만 남는다` },
  analysis: { name: '분석실', effect: (l) => `매달 관찰 포인트 +${FACILITY.analysis * l}` },
}
export const FACILITY_IDS = Object.keys(FACILITIES) as FacilityId[]

export const noFacilities = (): Facilities => ({ field: 0, indoor: 0, weight: 0, rehab: 0, analysis: 0 })

/** Cost of the next level, or null at the top. */
export function nextCost(f: Facilities, id: FacilityId): number | null {
  const l = f[id]
  return l >= FACILITY.maxLevel ? null : FACILITY.cost[l]
}

/**
 * Growth multiplier on every stat: a good field raises the floor for players who play little
 * (`play` 0–1, PLAYING_TIME); an indoor hall helps in winter.
 */
export function facilityGrowth(f: Facilities, month: Month, play: number): number {
  let k = 1
  if (f.field > 0) {
    const floor = Math.min(GROWTH.starter, GROWTH.bench + FACILITY.field * f.field)
    k *= (floor + (GROWTH.starter - floor) * play) / (GROWTH.bench + (GROWTH.starter - GROWTH.bench) * play)
  }
  if (f.indoor > 0 && (GROWTH.winterMonths as readonly number[]).includes(month)) k *= 1 + FACILITY.indoor * f.indoor
  return k
}

/** Per-stat extra growth (weight room). */
export function facilityStats(f: Facilities): Partial<Record<Stat, number>> | undefined {
  if (f.weight === 0) return undefined
  const k = 1 + FACILITY.weight * f.weight
  return { power: k, velo: k }
}

/** Share of tournament fatigue carried to the next game. */
export const fatigueCarry = (f: Facilities) => FATIGUE.carry - FACILITY.rehab * f.rehab

export const observationBonus = (f: Facilities) => FACILITY.analysis * f.analysis
