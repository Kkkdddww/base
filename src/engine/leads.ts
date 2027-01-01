// The five leads (주연, v2.3): the same names and cards in every run. Nothing random here.

import { LEADS, type LeadDef, type LeadId } from './constants.ts'
import { currentOverall, currentPotential, emptyCareer } from './player.ts'
import {
  BAT_STATS, FIELD_POSITIONS, PITCH_STATS, type FieldPos, type Player, type SchoolYear, type Stat, type StatValue,
} from './types.ts'

export const LEAD_IDS = Object.keys(LEADS) as LeadId[]
export const leadPlayerId = (id: LeadId) => `lead-${id}`

/** Everywhere but his own spot, unless the definition says otherwise (§4.4 "다른 군" middle). */
const AWAY_APTITUDE = 0.85

const values = <K extends Stat>(keys: readonly K[], spans: Record<K, readonly [number, number]>) =>
  Object.fromEntries(keys.map((k) => [k, { start: spans[k][0], cur: spans[k][0], cap: spans[k][1] }])) as Record<K, StatValue>

/** Fresh copies of the five, in card order. */
export function makeLeads(): Player[] {
  return LEAD_IDS.map((id) => {
    const d: LeadDef = LEADS[id]
    const aptitude = Object.fromEntries(
      FIELD_POSITIONS.map((pos) => [pos, d.aptitude[pos] ?? (pos === d.position ? 1 : AWAY_APTITUDE)]),
    ) as Record<FieldPos, number>
    const p: Player = {
      id: leadPlayerId(id),
      name: d.name,
      schoolYear: d.schoolYear as SchoolYear,
      position: d.position,
      bat: values(BAT_STATS, d.bat),
      pitch: values(PITCH_STATS, d.pitch),
      twoWay: false,
      aptitude,
      mental: d.mental,
      effort: d.effort,
      growthType: 'normal',
      adaptation: null,
      conversions: [],
      focus: [],
      entry: { overall: 0, potential: 0, position: d.position },
      talents: [],
      personality: d.personality,
      desire: d.desire,
      career: emptyCareer(),
    }
    p.entry = { overall: currentOverall(p), potential: currentPotential(p), position: d.position }
    return p
  })
}

/** The lead's definition, or null for everyone else. */
export function leadOf(p: Pick<Player, 'id'>): LeadDef | null {
  const id = LEAD_IDS.find((k) => leadPlayerId(k) === p.id)
  return id ? LEADS[id] : null
}
