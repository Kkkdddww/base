// Every tunable number in the engine lives here (CLAUDE.md §3).
// Section numbers refer to CLAUDE.md. Change a value → the matching test should catch it.

import type { BatStat, FieldPos, GrowthType, PitchStat, PosGroup } from './types.ts'

// ── §4.2 Grades ──────────────────────────────────────────────
export const GRADES = ['S', 'A', 'B', 'C', 'D', 'E', 'F'] as const
/** Current grade lower bounds: S ≥80, A ≥70 … E ≥30, F below. */
export const CURRENT_GRADE_MIN = { S: 80, A: 70, B: 60, C: 50, D: 40, E: 30, F: -Infinity } as const
/** Potential grade = representative value ±5 (S ≥85, A ≥75 …). */
export const POTENTIAL_GRADE_MIN = { S: 85, A: 75, B: 65, C: 55, D: 45, E: 35, F: -Infinity } as const
export const POTENTIAL_GRADE_VALUE = { S: 90, A: 80, B: 70, C: 60, D: 50, E: 40, F: 30 } as const

// ── §4.3 Position weights (sum 1.0) ─────────────────────────
export type BatWeights = Record<BatStat, number>
export const POSITION_WEIGHTS: Record<FieldPos | 'DH', BatWeights> = {
  C: { contact: 0.15, power: 0.15, defense: 0.30, speed: 0.05, arm: 0.35 },
  SS: { contact: 0.15, power: 0.10, defense: 0.35, speed: 0.15, arm: 0.25 },
  '2B': { contact: 0.20, power: 0.10, defense: 0.35, speed: 0.20, arm: 0.15 },
  '3B': { contact: 0.15, power: 0.25, defense: 0.30, speed: 0.05, arm: 0.25 },
  '1B': { contact: 0.35, power: 0.45, defense: 0.15, speed: 0.05, arm: 0.00 },
  CF: { contact: 0.20, power: 0.15, defense: 0.25, speed: 0.25, arm: 0.15 },
  LF: { contact: 0.25, power: 0.30, defense: 0.15, speed: 0.15, arm: 0.15 },
  RF: { contact: 0.25, power: 0.30, defense: 0.15, speed: 0.15, arm: 0.15 },
  DH: { contact: 0.50, power: 0.50, defense: 0.00, speed: 0.00, arm: 0.00 },
}
export const PITCHER_WEIGHTS: Record<PitchStat, number> = {
  velo: 0.30, control: 0.30, breaking: 0.25, stamina: 0.15,
}

// ── §4.4 Aptitude ───────────────────────────────────────────
export const POSITION_GROUP: Record<FieldPos, PosGroup> = {
  C: 'C', '1B': '1B', '2B': 'IF', '3B': 'IF', SS: 'IF', LF: 'OF', CF: 'OF', RF: 'OF',
}
export const APTITUDE = {
  own: [1.0, 1.15],
  sameGroup: [0.85, 1.10],
  otherGroup: [0.75, 1.05],
  misplacedChance: 0.15,
  misplacedOwn: [0.72, 0.82],
  misplacedHidden: [1.12, 1.22],
  misplacedArmCapBonus: [10, 15],
  misplacedDefenseCapBonus: [5, 10],
} as const

// ── §4.5 Position change ────────────────────────────────────
export const ADAPTATION = {
  sameGroupMonths: 2,
  otherGroupMonths: 3,
  batterToPitcherMonths: 4,
  winterReduction: 1, // starting in Dec–Feb
  minMonths: 1,
  startFactor: 0.85, // effective aptitude = apt × (0.85 + 0.15 × progress)
  unwantedMentalPenalty: 5,
} as const

// ── §4.6 Growth type & realization ──────────────────────────
export const GROWTH_TYPE_SHARE: Record<GrowthType, number> = { early: 0.25, normal: 0.5, late: 0.25 }
export const REALIZATION = { base: 0.40, effort: 0.0045, mental: 0.0015, min: 0.40, max: 0.95 } as const
export const HIDDEN_STAT = { mean: 50, sd: 15 } as const
export const MENTAL_TIER = { strongMin: 65, weakBelow: 35 } as const

// ── Player generation (§4.7) ────────────────────────────────
/** Per-stat cap spread around the player's potential value. */
export const CAP_STAT_SD = 8
/** Off-role set (pitching stats for a fielder, batting stats for a pitcher): this much lower. */
export const OFF_ROLE_CAP_DROP = [5, 25] as const
/** Start value spread around the player's current value (fraction of start). */
export const START_STAT_SPREAD = 0.12

export type PotentialDistribution = Record<'S' | 'A' | 'B' | 'C' | 'D', number>
export const FRESHMAN_POTENTIAL: PotentialDistribution = { S: 0.02, A: 0.10, B: 0.25, C: 0.35, D: 0.28 }
export const ELITE_FRESHMAN_POTENTIAL: PotentialDistribution = { S: 0.06, A: 0.20, B: 0.35, C: 0.30, D: 0.09 }
export const FRESHMAN_CURRENT = [18, 35] as const

// ── §5 Growth ───────────────────────────────────────────────
export const GROWTH = {
  rate: 0.08,
  focus: 1.5,
  nonFocus: 0.75,
  typeByYear: { early: [1.4, 1.0, 0.6], normal: [1.0, 1.0, 1.0], late: [0.6, 1.0, 1.4] } as Record<GrowthType, readonly [number, number, number]>,
  winter: 1.3,
  winterMonths: [12, 1, 2],
  tournament: 0.8,
  tournamentMonths: [6, 7, 10],
  starter: 1.0,
  bench: 0.8,
  twoWay: 0.7,
  cleanup: 1.1,
} as const

// ── §6.1 Team strength ──────────────────────────────────────
/** Measured in the engine: each component +10 → share of the all +10 win logit (150k games). */
export const STRENGTH_WEIGHTS = { batting: 0.48, starter: 0.23, bullpen: 0.14, defense: 0.15 } as const
export const BATTING_WEIGHTS = { contact: 0.45, power: 0.40, speed: 0.15 } as const
export const BULLPEN_SIZE = 2

// ── §6.2 Plate appearance model ─────────────────────────────
export const PA = {
  walkBase: 0.10, walkControl: 0.0008,
  kBase: 0.18, kDiff: 0.0015, kMin: 0.05,
  hitBase: 0.33, hitDiff: 0.0018, hitDefense: 0.0008,
  hrBase: 0.05, hrPower: 0.0012, hrMin: 0.005,
  xbhBase: 0.20, xbhPower: 0.0015, xbhMin: 0.05,
  /** Runner on 2nd scores on a single with probability speed / this. */
  extraBaseDivisor: 150,
} as const

/** Starter innings = clamp(5 + (stamina − 30) × 3 / 60, 5, 8). */
export const STARTER_INNINGS = { base: 5, staminaFrom: 30, perStamina: 3 / 60, min: 5, max: 8 } as const
/** Starter stays for the 9th (complete game) if he reached his limit, leads, and allowed at most this many runs. */
export const COMPLETE_GAME_MAX_RUNS = 2
export const MAX_INNINGS = 30

// ── §6.3 Arm, errors, mental ────────────────────────────────
export const STEAL = {
  /** Attempt chance per PA with a runner on 1st and 2nd empty: (speed − 55) / 200. */
  speedFrom: 55, attemptDivisor: 200,
  successBase: 0.70, successPerPoint: 0.005, successMin: 0.4, successMax: 0.95,
} as const
export const ASSIST = { base: 0.08, perPoint: 0.004, max: 0.3 } as const
export const ERROR = { base: 0.02, perDefense: 0.0006, min: 0.005, max: 0.06 } as const
export const CLUTCH = { fromInning: 7, maxRunDiff: 2, mentalEffect: 0.10 } as const
