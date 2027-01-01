// Core data types (CLAUDE.md §4). Plain data only, so saves are JSON.

import type { Goal } from './morale.ts'
import type { PersonalityId } from './personality.ts'
import type { StatLine } from './stats.ts'
import type { Talent, TalentId } from './talent.ts'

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
  /** Training focus (§5). Empty = no direction. */
  focus: Stat[]
  /** Our school: the manager set the focus by hand. Otherwise it follows recommendedFocus each month. */
  manualFocus?: boolean
  /** Snapshot at enrollment, for the draft card ("입학 F → 졸업 A"). */
  entry: { overall: number; potential: number; position: Position }
  /** Set when the player moved to the user's school (§7.4). `monthIndex` = the window month. */
  transfer?: { from: string; monthIndex: number }
  /**
   * Hidden talents (talent.ts). Real data: works in games even when undiscovered. Never shown
   * directly; the UI reads discovery.ts. Missing = none (test fixtures).
   */
  talents?: Talent[]
  /** Talents this player's AI school has recognized in its yearly evaluation (§15.3). */
  aiKnown?: TalentId[]
  /** Specialized training on a discovered talent (mastery.ts). Missing/null = none. */
  talentFocus?: TalentId | null
  /** Catchers: months spent as a battery with each pitcher (포수 리드 synergy). */
  battery?: Record<string, number>
  /** Visible personality (personality.ts). Missing = none (test fixtures). */
  personality?: PersonalityId
  /** −3…+3, user's school only (personality.ts). Missing = 0. */
  morale?: number
  /** This school year's personal goal (morale.ts). */
  goal?: Goal | null
  /** Goals reached, as card lines ("1학년 · 주전 자리 잡기"). */
  goalsDone?: string[]
  /** Official-game records by run year (우리 학교 선수만, stats.ts). */
  stats?: Record<number, StatLine>
  /** 컨디션 this month, 0.90–1.10 (card.ts, our school). Missing = 1. */
  condition?: number
  /** 간절함 0–100 (card.ts, our school). Hidden: never shown as a number. */
  desire?: number
  /** His last 각성: when, and the card before → after. */
  awakened?: { monthIndex: number; from: string; to: string }
  /** 슬럼프 since this month (card.ts). Missing = none. */
  slump?: number
  /** The grade on his card last month: a card that reads differently now blinks. */
  lastGrade?: Grade
  career: Career
}

export interface Career {
  monthsStarter: number
  monthsBench: number
  /** Playing time 0–1 from official games (PLAYING_TIME). Missing = no official month yet. */
  play?: number
  /** This month's official plate appearances and outs pitched (reset after each month). */
  monthPa?: number
  monthOuts?: number
  /** Total stat gain of the growing set, one entry per month (newest last, keep 12). §9 growth graph. */
  monthlyGain: number[]
  /** Draft exposure points E (§8), already capped at 30 when read. */
  exposure: number
  /** Highlight appearances in official games (§8 E, max 6 counted). */
  highlights: number
  /** Official-game batting, for the "대회 타율" clue. */
  officialAb: number
  officialH: number
  /** 3rd-years: started (true) or sat (false) in the last summer's tournaments (고도화 5단계). */
  lastSummer?: boolean
}

/** Policies set before a game (고도화 6단계). Missing = 'swing' + 'normal', the validated §6 game. */
export interface Tactics {
  /** 강공 / 번트 작전 / 도루 적극. */
  offense: 'swing' | 'smallBall' | 'running'
  /** 투수 운용: 선발을 길게 / 보통 / 빨리 바꾼다. */
  pitching: 'long' | 'normal' | 'quick'
}

/** A team as it takes the field for one game (CLAUDE.md §6). */
export interface Lineup {
  /** Batting order 1–9. Each player's `position` is where they field (one of them is 'DH'). */
  batters: Player[]
  /** Designated ace / starting pitcher. */
  ace: Player
  /** Other pitchers, best first (the closer is not among them). */
  bullpen: Player[]
  /** Pitches the 9th and later with a small lead. Missing = no closer (validated §6 behavior). */
  closer?: Player
  /** 필승조: relievers (also in `bullpen`) kept for close late innings, one inning each. Missing/empty = validated §6 bullpen. */
  setup?: Player[]
  /** Bench hitter sent up for a weak bat at the first close-and-late at-bat. */
  pinchHitter?: Player
  /** The ace's tournament fatigue 0–1 going into this game. */
  aceFatigue?: number
  tactics?: Tactics
}
