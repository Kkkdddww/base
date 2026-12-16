// Hand-built players for tests. Not used by the game itself.

import { emptyCareer } from './player.ts'
import { BAT_STATS, FIELD_POSITIONS, PITCH_STATS, type BatStat, type FieldPos, type PitchStat, type Player, type StatValue } from './types.ts'

const sv = (v: number): StatValue => ({ start: v, cur: v, cap: v })

export interface FixtureOptions {
  position?: Player['position']
  /** Same value for start/cur/cap of every stat unless overridden. */
  all?: number
  bat?: Partial<Record<BatStat, Partial<StatValue> | number>>
  pitch?: Partial<Record<PitchStat, Partial<StatValue> | number>>
  aptitude?: Partial<Record<FieldPos, number>>
  mental?: number
  effort?: number
}

export function makePlayer(o: FixtureOptions = {}): Player {
  const all = o.all ?? 50
  const build = <K extends string>(keys: readonly K[], over?: Partial<Record<K, Partial<StatValue> | number>>) => {
    const out = {} as Record<K, StatValue>
    for (const k of keys) {
      const x = over?.[k] as Partial<StatValue> | number | undefined
      out[k] = typeof x === 'number' ? sv(x) : { ...sv(all), ...(x ?? {}) }
    }
    return out
  }
  const aptitude = {} as Record<FieldPos, number>
  for (const p of FIELD_POSITIONS) aptitude[p] = o.aptitude?.[p] ?? 1
  return {
    id: 'fixture',
    name: '테스트',
    schoolYear: 1,
    position: o.position ?? 'SS',
    bat: build(BAT_STATS, o.bat),
    pitch: build(PITCH_STATS, o.pitch),
    twoWay: false,
    aptitude,
    mental: o.mental ?? 50,
    effort: o.effort ?? 50,
    growthType: 'normal',
    adaptation: null,
    conversions: [],
    focus: [],
    entry: { overall: all, potential: all, position: o.position ?? 'SS' },
    career: emptyCareer(),
  }
}

export interface LineupFixture {
  /** contact/power/speed of all 9 batters. */
  bat?: number
  /** defense (and arm) of all fielders. */
  def?: number
  /** All pitching stats of the ace. */
  sp?: number
  /** All pitching stats of the relievers. */
  bp?: number
  /** Default for anything not given. */
  all?: number
}

const LINEUP_POSITIONS = ['CF', 'SS', 'RF', '1B', 'DH', '3B', 'LF', 'C', '2B'] as const

/** A team where each component can be set separately (for §6 calibration tests). */
export function makeLineup(o: LineupFixture = {}, idPrefix = 't'): import('./types.ts').Lineup {
  const all = o.all ?? 50
  const bat = o.bat ?? all
  const def = o.def ?? all
  const batters = LINEUP_POSITIONS.map((pos, i) => {
    const p = makePlayer({ position: pos, all, bat: { contact: bat, power: bat, speed: bat, defense: def, arm: def } })
    p.id = `${idPrefix}b${i}`
    return p
  })
  const pitcher = (v: number, id: string) => {
    const p = makePlayer({ position: 'P', all, pitch: { velo: v, control: v, breaking: v, stamina: v } })
    p.id = id
    return p
  }
  const bp = o.bp ?? all
  return { batters, ace: pitcher(o.sp ?? all, `${idPrefix}sp`), bullpen: [pitcher(bp, `${idPrefix}rp1`), pitcher(bp, `${idPrefix}rp2`), pitcher(bp, `${idPrefix}rp3`)] }
}
