// Hand-built players for tests. Not used by the game itself.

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
  }
}
