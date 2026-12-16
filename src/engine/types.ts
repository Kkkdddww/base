// Core data types (CLAUDE.md §4). Plain data only, so saves are JSON.

export type BatStat = 'contact' | 'power' | 'defense' | 'speed' | 'arm'
export type PitchStat = 'velo' | 'control' | 'breaking' | 'stamina'
export type Stat = BatStat | PitchStat

export const BAT_STATS: readonly BatStat[] = ['contact', 'power', 'defense', 'speed', 'arm']
export const PITCH_STATS: readonly PitchStat[] = ['velo', 'control', 'breaking', 'stamina']

export type FieldPos = 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF'
/** A player's assigned position. 'P' = pitcher. */
export type Position = FieldPos | 'DH' | 'P'
export type PosGroup = 'C' | 'IF' | '1B' | 'OF'

export const FIELD_POSITIONS: readonly FieldPos[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F'
export type GrowthType = 'early' | 'normal' | 'late'
export type SchoolYear = 1 | 2 | 3
/** Calendar month 1–12. The school year starts in March. */
export type Month = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12

export interface StatValue {
  /** Value when the player entered school. */
  start: number
  /** Current value. */
  cur: number
  /** Ceiling for this stat. */
  cap: number
}

export interface Adaptation {
  to: Position
  /** Total months needed. */
  months: number
  /** Months completed so far. */
  elapsed: number
}

export interface Player {
  id: string
  name: string
  schoolYear: SchoolYear
  position: Position
  /** Every player has both sets; only the active role's set grows (both for two-way, §5). */
  bat: Record<BatStat, StatValue>
  pitch: Record<PitchStat, StatValue>
  twoWay: boolean
  /** Hidden, 0.75–1.22 (§4.4). Never shown as a number. */
  aptitude: Record<FieldPos, number>
  /** Hidden 0–100. Never shown as a number. */
  mental: number
  /** Hidden 0–100. Never shown as a number. */
  effort: number
  growthType: GrowthType
  adaptation: Adaptation | null
  /** Every position change, oldest first (draft card "전향 기록", highlight weighting). */
  conversions: { from: Position; to: Position }[]
}

/** A team as it takes the field for one game (CLAUDE.md §6). */
export interface Lineup {
  /** Batting order 1–9. Each player's `position` is where they field (one of them is 'DH'). */
  batters: Player[]
  /** Designated ace / starting pitcher. */
  ace: Player
  /** Other pitchers, best first. */
  bullpen: Player[]
}
