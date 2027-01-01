// Every tunable number in the engine lives here (CLAUDE.md §3).
// Section numbers refer to CLAUDE.md. Change a value → the matching test should catch it.

import type { PersonalityId } from './personality.ts'
import type { BatStat, FieldPos, GrowthType, PitchStat, PosGroup } from './types.ts'

// ── v2.3: systems taken off the screen (the code stays) ─────
/**
 * true brings a system back, engine and screen together. Tests of the old systems switch theirs on
 * in their own file. Hidden talents keep working in games either way; only the screens about them go.
 */
export const SYSTEMS = {
  /** 관찰 포인트·관찰 3종·특화 훈련·재능 발견 → 포지션 테스트, 감독 메모. */
  observation: false,
  /** 작전 · 필승조·마무리·대타 지정 · 에이스 아끼기 → 승부처. */
  tactics: false,
  /** 사기 · 개인 목표 · 면담 → 간절함. */
  morale: false,
  /** 훈련 방향 화면 (추천 훈련은 늘 자동). */
  training: false,
  /** 학교 시설과 지원금. */
  facility: false,
  /** 라이벌 전적과 11월 정기전. */
  rival: false,
}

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
/**
 * The user's freshman candidates (§4.7): richer in ceilings than other schools' freshmen, but the
 * high ceilings come with low current values, so picking by visible numbers misses them.
 */
export const CANDIDATE_POTENTIAL: PotentialDistribution = { S: 0.06, A: 0.20, B: 0.30, C: 0.26, D: 0.18 }
export const CANDIDATE_CURRENT: Record<'S' | 'A' | 'B' | 'C' | 'D', readonly [number, number]> = {
  S: [18, 28], A: [18, 29], B: [22, 32], C: [26, 36], D: [28, 38],
}
/**
 * Reputation (§4.7): last season's national rank lifts next year's candidates. 0 at rank ≥ fromRank,
 * 1 at rank ≤ fullRank, linear between. Potential mix moves toward `top`; current ranges shift up.
 */
export const REPUTATION = {
  fromRank: 64,
  fullRank: 24,
  top: { S: 0.14, A: 0.30, B: 0.30, C: 0.18, D: 0.08 } as PotentialDistribution,
  currentBonus: 8,
} as const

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

/**
 * Playing time (밸런스 개선 1): growth and morale follow official appearances, not the lineup on paper.
 * Share this month = PA / (team games × batPaPerGame) for hitters, outs / (team games × pitchOutsPerGame)
 * for pitchers, 0–1. It blends into the kept value with weight games / (games + memoryGames), so one
 * appearance moves little; months without games keep the last value. Growth = bench + (1 − bench) × play.
 */
export const PLAYING_TIME = {
  batPaPerGame: 3.5,
  pitchOutsPerGame: 6,
  memoryGames: 2,
  /** Before a player's first official month (freshmen, year 1 March). */
  unknown: 1,
  /** At or above this a player counts as a regular (morale, 주전 개월, goals). */
  regular: 0.5,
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

// ── §4.7 Starting roster ────────────────────────────────────
export const STARTING_ROSTER = {
  /** [schoolYear, role-group, count] for the 12 existing members. */
  existing: [
    [3, 'P', 2], [3, 'C', 1], [3, 'IF', 2], [3, 'OF', 1],
    [2, 'P', 2], [2, 'IF', 2], [2, 'OF', 2],
  ] as const,
  currentMean: { 3: 34, 2: 30 } as Record<2 | 3, number>,
  currentSd: 3,
  capMean: 50,
  capSd: 6,
  /** At most one existing member with potential B or better. */
  maxGoodPotential: 1,
  /** "오늘의 신입생" candidates; the user picks `freshmenPicks` of them (§4.7). */
  freshmenCandidates: 12,
  freshmenPicks: 7,
  candidatePitchers: 3,
  candidateCatchers: 2,
  /** Guarantee one "current F, potential A" freshman (§12-1 default). */
  guaranteeGem: true,
} as const

// ── §7.3 Schools ────────────────────────────────────────────
export const REGIONS = ['서울', '경기·인천', '영남', '호남·충청'] as const
export const SCHOOLS_PER_REGION = 16
export type Tier = 'elite' | 'strong' | 'mid' | 'weak'
export const TIER_COUNTS: Record<Tier, number> = { elite: 8, strong: 16, mid: 24, weak: 16 }
/** Team strength at creation: N(mean, sd). */
export const TIER_STRENGTH: Record<Tier, { mean: number; sd: number }> = {
  // Measured in August (3 years, 6 seeds): elite ~61.5, strong ~53.4, mid ~46.5, weak ~41. Tuned for v0.1 (§12-7).
  elite: { mean: 58, sd: 3 }, strong: { mean: 51, sd: 3 }, mid: { mean: 44, sd: 3 }, weak: { mean: 38, sd: 2 },
}
/** Other weak schools are at least this much stronger than the user's school at start (64th). */
export const USER_START_MARGIN = 3
export const SCHOOL_COLORS = {
  pitching: 'velo', hitting: 'power', running: 'speed', defense: 'defense',
} as const
export const SCHOOL_ROSTER = {
  perYear: [6, 8],
  /** Pitchers per class. */
  pitchersPerYear: 2,
} as const

// ── §7.3 Tournament points → national rank ──────────────────
export const RANK_POINTS = {
  leagueWin: 1, leagueGroupWin: 2,
  qualifierEntry: 3, qualifierWin: 2,
  nationalEntry: 8, nationalWin: 4, nationalChampion: 6,
  fallWin: 2, fallChampion: 4,
  /** Last season's points count this much. */
  carryOver: 0.5,
} as const

// ── §8 Draft ────────────────────────────────────────────────
export const DRAFT = {
  teams: 10, rounds: 10,
  wG: 0.6, wH: 0.2, wE: 0.2,
  hMax: 30, eMax: 30,
  bonusVelo: 3, veloMin: 75,
  bonusCleanup: 2,
  bonusArm: 2, armMin: 75,
  bonusTwoWay: 3, twoWayMin: 60,
} as const
export const EXPOSURE = {
  leagueGroupWin: 2, qualifierEntry: 2, nationalEntry: 6, nationalWin: 2, nationalChampion: 4,
  fallChampion: 4, highlightEach: 1, highlightMax: 6,
} as const
/** Pro scouts in the stands by projected draft rank (§8 clue). */
export const SCOUT_INTEREST = [
  { maxRank: 10, scouts: [6, 10] }, { maxRank: 30, scouts: [3, 5] }, { maxRank: 100, scouts: [1, 2] },
] as const

// ── §7.4 Transfers (v0.1 simple version) ────────────────────
/** Every ceiling (v2.3; freshmen first, 첫 시즌 개선 1번): a range until 감독의 눈 opens it (EYE). */
export const FRESH_SCOUT = {
  /** The ceiling shows as this many grades with the true one inside (3 = e.g. "C~A"). */
  windowGrades: 3,
} as const

/**
 * January and August windows. At the end of the month before, bench players (1st/2nd-years) of other
 * schools ask to move; the user may take one per window. One has a high ceiling (≥ gemPotential,
 * a pitcher with `gemPitcherShare`, from the less-developed half), the others are decoys: at least
 * `decoyLead` better now, ceiling below decoyMaxPotential.
 * A transfer cannot play official games for `ineligibleMonths` months (the window month counts).
 */
export const TRANSFER = {
  windows: [1, 8],
  /** Offers per window: one 진짜 원석, one 함정 원석, one 즉시 전력 (the kind is never shown). */
  size: 3,
  gemPotential: 78,
  /** Fallback ceiling when a window has no high ceiling of the needed kind. */
  gemPotentialFallback: 72,
  gemPitcherShare: 0.5,
  /** 진짜 원석 works: effort at least this, mental not weak. */
  gemEffortMin: 55,
  /** 함정 원석: effort at most this, or mental below trapMentalBelow. */
  trapEffortMax: 40,
  trapMentalBelow: 35,
  /** Weak nerves alone barely slow growth, so a weak-mental trap also works only so-so. */
  trapWeakMentalEffortMax: 50,
  /** 즉시 전력: a lower ceiling (below this) that looks this much better now than both high ceilings. */
  decoyMaxPotential: 65,
  decoyLead: 3,
  /** The former coach's word is right this often (same as everyday scenes, §9). */
  rumorTruth: 0.75,
  ineligibleMonths: 3,
} as const

// ── Display labels (shared by the engine's report lines and the UI) ──
export const POSITION_LABEL = {
  P: '투수', C: '포수', '1B': '1루수', '2B': '2루수', '3B': '3루수', SS: '유격수', LF: '좌익수', CF: '중견수', RF: '우익수', DH: '지명타자',
} as const
export const POSITION_SHORT = {
  P: '투', C: '포', '1B': '1루', '2B': '2루', '3B': '3루', SS: '유격', LF: '좌익', CF: '중견', RF: '우익', DH: '지타',
} as const
export const STAT_LABEL = {
  contact: '컨택', power: '파워', defense: '수비', speed: '주루', arm: '어깨',
  velo: '구속', control: '제구', breaking: '변화구', stamina: '체력',
} as const

// ── 고도화 1단계: hidden talents (talent.ts) ─────────────────
export const TALENT = {
  /** Share of players born with exactly one / two talents. The rest have none. */
  oneChance: 0.2,
  twoChance: 0.03,
  /** Chance a talent is one step harder to notice than its base difficulty. */
  harderChance: 0.3,
  /** Effect multiplier at mastery 1 / 2 / 3. */
  levelMult: [1, 1.4, 1.8],
  /** Relative birth weight by role (P = pitchers, bat = everyone else; catchers double 포수 리드). */
  birthWeight: {
    fireball: { P: 1.4, bat: 0.3 },
    release: { P: 1, bat: 0 },
    rubberArm: { P: 1, bat: 0 },
    bigHeart: { P: 0.7, bat: 0.5 },
    batEye: { P: 0, bat: 1 },
    range: { P: 0, bat: 1 },
    clutch: { P: 0, bat: 1 },
    catcherLead: { P: 0, bat: 0.6 },
  },
  /** Evidence a role-locked talent shows outside its role: enough for an anomaly hint, no further. */
  lockedHintWeight: 0.35,
  effect: {
    /** 강속구: strikeout chance added at or above the velocity threshold, and the little below it. */
    fireballThreshold: 62,
    fireballK: 0.06,
    fireballKBelow: 0.01,
    /** 독특한 릴리스: in-play hit chance drop for the first 9 batters a pitcher faces in a game. */
    releaseBatters: 9,
    releaseHit: 0.07,
    /** 고무팔: share of tournament fatigue removed per mastery multiplier (Lv1 half, Lv3 ~0.1 left). */
    rubberArmCut: 0.5,
    batEye: 0.03,
    /** 선구안: innings off the opposing starter's limit per plate appearance. */
    batEyeTire: 0.05,
    rangeDefense: 10,
    rangeByPosition: { SS: 1.5, CF: 1.5, '2B': 1.2, C: 0.8, '3B': 0.8, LF: 0.7, RF: 0.7, '1B': 0.4 },
    /** 포수 리드: control/breaking added, × synergy (half at first, full after 6 months together) × need. */
    catcherLead: 5,
    leadSynergyBase: 0.5,
    leadSynergyMonths: 6,
    leadControlRef: 55,
    leadControlScale: 40,
    leadNeedMin: 0.6,
    leadNeedMax: 1.5,
    bigHeart: 0.15,
    clutch: 0.2,
  },
} as const

/** Discovery stages (discovery.ts). Evidence units: one observation that fits a talent ≈ 1. */
export const DISCOVERY = {
  /** Evidence to confirm a talent = this × difficulty (1–3). */
  needPerDifficulty: 2.5,
  /** Stage 1 (이상 징후) and 2 (재능 추정) as shares of the evidence needed. */
  anomalyAt: 0.2,
  suspectAt: 0.55,
  /** Chance that a player with nothing left to find shows one false lead in a school year. */
  falseLeadChance: 0.15,
  /** More looking settles a false lead. */
  falseLeadCloses: 3,
  /** Units of looking with nothing open before the card says "특별한 점은 아직 보이지 않는다". */
  nothingSeenAfter: 6,
  maxNotes: 4,
} as const

/** Tournament pitching fatigue (knockout rounds back to back). Weekend league rounds start fresh. */
export const FATIGUE = {
  /** Share of fatigue still there at the next game. */
  carry: 0.5,
  /** Fatigue from a full 9-inning start (scaled by outs / 27, × 고무팔 gain). */
  perGame: 1,
  /** Starter innings lost at fatigue 1, and the floor. */
  inningsLost: 3,
  minInnings: 3,
  /** Pitching stats × (1 − this × fatigue). */
  statLoss: 0.08,
} as const

/** Late-game roles (closer, pinch hitter). */
export const ROLES = {
  /** Closer comes in for the 9th (or later) with a lead of 1 to this many runs. */
  saveLead: 3,
  /** A pinch hitter replaces one of the bottom-N hitters at the first close-and-late at-bat. */
  pinchBottom: 3,
  /** 필승조: from this inning on, when the lead is within [setupMinLead, setupMaxLead], up to setupInnings each. */
  setupFromInning: 7,
  setupInnings: 2,
  setupMinLead: -2,
  setupMaxLead: 3,
  setupSize: 2,
} as const

/** Observation economy (observation.ts). */
export const OBSERVATION = {
  /** Base points a month, no carry-over (analysis room +1 comes with facilities, step 7). */
  pointsPerMonth: 3,
  /** Evidence per look before area weights. */
  amount: { training: 1, analysis: 1.8, positionTest: 1.2 },
  /** Each further look of the same kind at the same player in a school year counts this much of the last. */
  repeatFade: 0.7,
  /** And each earlier look of any kind at that player this school year, this much. */
  playerFade: 0.85,
  maxFacts: 4,
  /** Free evidence from official games. */
  game: {
    clutchPa: 0.5, clutchHit: 0.6,
    bigHeartPa: 0.35, closerIn: 0.8,
    walk: 0.3,
    strikeout: 0.2, fireballProofK: 6,
    earlyOut: 0.06,
    rubberStart: 1,
    gameCaught: 0.5,
    gameFielded: 0.3,
    /** Close late at-bats in a month that count as a month of 클러치/강심장 experience. */
    experiencePa: 2,
  },
} as const

/** AI schools' yearly player evaluation at the end of February (§15.3). */
export const AI_SCOUTING = {
  /** Chance per unrecognized talent per evaluation, by school tier. */
  base: { elite: 0.6, strong: 0.5, mid: 0.4, weak: 0.3 },
  /** × by talent difficulty 1 / 2 / 3. */
  difficulty: [1, 0.8, 0.6],
  /** × for a talent that can't show in the player's role (강속구 off the mound, 포수 리드 out of the mask). */
  roleLocked: 0.3,
} as const

/** Talent mastery (mastery.ts): months of specialized training / close-game experience per level. */
export const MASTERY = {
  monthsPerLevel: 4,
  /** Specialized training growth multipliers: drilled stat / related stats / everything else. */
  drilled: 1.5,
  related: 1.0,
  unrelated: 0.85,
} as const

/**
 * Personality, morale and personal goals (고도화 4단계, personality.ts). Personality is a visible
 * label drawn from the hidden mental/effort with a seeded roll: a clue, never the answer (§9).
 */
export const PERSONALITY = {
  /** Base weight of every personality, then + per point beyond the threshold. */
  base: 3,
  weight: {
    hardWorker: { effortFrom: 50, perPoint: 1 },
    competitor: { mentalFrom: 45, perPoint: 0.6, flat: 6 },
    leader: { mentalFrom: 55, perPoint: 1 },
    shy: { mentalBelow: 55, perPoint: 0.7 },
    genius: { potentialFrom: 62, perPoint: 1.2, lowEffortBelow: 50, lowEffortPerPoint: 0.3 },
    fragile: { mentalBelow: 42, perPoint: 1.2 },
  },
  /** 승부욕: official close-and-late at-bats. */
  competitorClutch: 0.05,
  /** 천재형: observation evidence multiplier (talents show readily). */
  geniusEvidence: 1.25,
} as const

/** Morale −3…+3 (user's school only; AI players stay at 0). */
export const MORALE = {
  min: -3,
  max: 3,
  /** Growth × (1 + growthPerStep × morale). */
  growthPerStep: 0.04,
  /** Official close-and-late play × (1 + clutchPerStep × morale). */
  clutchPerStep: 0.03,
  /** Goal achieved: morale and effort (effort raises realization, §4.6). */
  goalMorale: 2,
  goalEffort: 3,
  goalFailMorale: -1,
  /** Talk (면담): observation points spent, morale gained. */
  talkCost: 1,
  talkMorale: 1,
  /** Players at or below this morale ask for a talk (감독실 "챙겨야 할 선수", 불만 badge). */
  complainAt: -2,
  /** Bench morale −1 every N bench months (첫 시즌 보완 3번: was 1 for 승부욕·3학년, 2 for others). */
  benchEvery: { competitor: 2, other: 3 },
  /** Position change (§4.5): a wish fulfilled, or how an unwished move lands by personality. */
  conversion: { wished: 1, shy: -1, fragile: -1, competitor: -1, again: -1 },
} as const

/** Graduation and career paths (고도화 5단계, career.ts). */
export const CAREER = {
  /** Undrafted: final grade index (S=0 … F=6) at or better than this goes to a college team. */
  collegeGradeMax: 3,
  /** … at or better than this tries out for a works team; worse leaves baseball for school. */
  worksGradeMax: 4,
  /** Months of the last summer (§7.2: 3rd-years' last national tournament). */
  lastSummer: [6, 7],
} as const

/**
 * Game tactics (고도화 6단계). The manager doesn't play the game (§1); he sets a policy before it.
 * The defaults ('swing' + 'normal') are exactly the validated §6 simulation.
 */
export const TACTICS = {
  /** 도루 적극: attempt chance (speed − speedFrom) / divisor instead of §6.3's (speed − 55) / 200. */
  running: { speedFrom: 40, divisor: 100 },
  /** 번트 작전: from this inning, within this many runs, nobody out, runner on 1st/2nd (3rd empty), the weakest bats sacrifice. */
  bunt: { fromInning: 7, maxRunDiff: 1, bottomBats: 4, success: 0.8, beatOutPerSpeed: 1 / 400 },
  /** 투수 운용: starter's innings limit shift. */
  starterShift: { long: 1, normal: 0, quick: -1.5 },
  starterMaxLong: 9,
  starterMinQuick: 4,
} as const

/**
 * 승부처 (v2.3 §3.4, showdown.ts): one close, late plate appearance the manager decides. `edge` is added
 * to the chance of the validated plate appearance; everything else about a game is unchanged.
 */
export const SHOWDOWN = {
  fromInning: 6,
  maxRunDiff: 2,
  /** Each plate appearance that qualifies counts with this chance; the tensest one left is the showdown. */
  chance: 0.7,
  /** What makes one tenser than another, in runs of difference: each inning, a runner in scoring position, a game that can end right here. */
  tension: { inning: 0.5, scoring: 1.5, ending: 1.5 },
  /** Per game. Semifinals and finals: one at bat and one in the field. */
  perGame: 1,
  perBigGame: 2,
  /** The hint fits the tactic / goes against it / 맡기기 when something fits. */
  edge: { good: 0.12, even: 0, bad: -0.1, auto: 0.06 },
  desireFrom: 80,
  desire: 0.1,
  /** The pinch hitter has studied this pitcher. */
  scouted: 0.08,
  /** 남기훈 off the bench; 백도현 on the mound from the 9th. */
  oneChance: 0.12,
  lastStand: 0.05,
  lastStandFrom: 9,
  min: 0.02,
  max: 0.98,
  /** A bunt that is not beaten out still moves the runners this often (nobody or one out), a runner on 3rd less often; a safe one is thrown away this often. */
  sacrifice: 0.8,
  squeeze: 0.3,
  wildThrow: 0.35,
  /** 내야 앞 당기기: a ball in play caught also takes a runner this often. */
  doublePlay: 0.35,
  /** What the cards have to show for a tactic to fit (B 이상, D 이하, E 이하), and how much better one player must be than another. */
  signal: { strong: 60, weak: 50, slow: 40, gap: 6 },
  /** A bench bat has studied the pitcher with chance (노력 − from) × per. */
  study: { from: 50, per: 1 / 100 },
  /** Cards to choose from for 대타 and 투수 교체. */
  picks: 3,
  /** 승률 엿보기: games played out per option. */
  peekGames: 240,
} as const

/** School facilities (고도화 7단계, facility.ts). Built with the school's budget; user's school only. */
export const FACILITY = {
  maxLevel: 2,
  /** Cost of level 1 and level 2. */
  cost: [12, 24],
  /** Budget income: every month, plus every national-rank point the team earns. */
  monthlyIncome: 2,
  perRankPoint: 1,
  /** Per level. */
  field: 0.1, // bench growth ×0.8 → 0.9 → 1.0
  indoor: 0.15, // winter months ×(1 + 0.15 per level) on top of ×1.3
  weight: 0.12, // power and velocity growth ×(1 + 0.12 per level)
  rehab: 0.1, // tournament fatigue carried to the next game 0.5 → 0.4 → 0.3
  analysis: 1, // observation points +1 per level
} as const

/** Regional rival and school styles (고도화 7단계). */
export const RIVALRY = {
  /** The rival's recruiting quality rises this much when we finish a season above it. */
  qualityBump: 0.02,
  /** One school per region finds talent well (발굴형): AI talent recognition + this. */
  scoutingBonus: 0.3,
} as const

export const SCHOOL_COLOR_LABEL = { pitching: '투수 왕국', hitting: '타격 학교', running: '발야구', defense: '수비 야구' } as const

// ── v2.3: cards that move (card.ts, leads.ts) ───────────────
/** 표시 능력 = 현재 × 컨디션 × 멘탈계수 × 부담계수, shown within one grade of the real one. */
export const CARD = {
  condMin: 0.9,
  condMax: 1.1,
  /** 멘탈계수 = mentalBase + mentalSpan × 멘탈/100 (50 → 1.00). */
  mentalBase: 0.88,
  mentalSpan: 0.24,
  /** 부담치 stays within ± this. [부담] takes all of it while he bats 4th. */
  pressure: 0.08,
  /** Everyone else under pressure: per mental point away from 50. */
  pressurePerMental: 0.002,
  /** A factor this far from 1 is worth a note on the card ("컨디션 ↓", "부담"). */
  noteFrom: 0.04,
  cleanupSlot: 3,
  /** Official games (the 4번 타자 feels them) and the knockout months (everyone does). */
  gameMonths: [4, 5, 6, 7, 10],
  bigMonths: [6, 7, 10],
} as const

/** 간절함 (hidden, 0–100): grows on the bench and in hard months, spent by 각성. */
export const DESIRE = {
  start: [30, 60],
  startBench: 20,
  startSenior: 10,
  /** A month with official games he sat out / one he played in where the team won half or less. */
  bench: 2,
  crisis: 3,
} as const

/** 각성 (checked at the start of every month; our school only). */
export const AWAKEN = {
  desire: 80,
  /** Official games played this school year. */
  games: 3,
  mental: 60,
  /** Months in a row with at least `growth` (sum of his stats). */
  months: 2,
  growth: 2,
  /** Added to every stat of his position, never past the ceiling. More within the range if that turns the grade. */
  gain: [6, 10],
  /** Too close to his ceiling to rise this much overall: no awakening (간절함 stays). */
  minRise: 3,
  cost: 30,
} as const

/** 감독의 눈: opens one player's ceiling. Free uses, then ads, per device and KST day. */
export const EYE = { freePerDay: 3, maxPerDay: 5, gaugeFull: 3 } as const

/** 포지션 테스트: one position of one player a month, and one more with an ad. */
export const TEST = {
  free: 1,
  ad: 1,
  /** A better letter is 상승 only from this many points up, so a find is never a hair's breadth. 2~3 of our 20 hide one. */
  rise: 5,
} as const

/** 감독 메모: a guess pinned on a player, judged the moment it happens. */
export const MEMO = {
  free: 1,
  ad: 1,
  /** 각성 임박, 슬럼프 조짐, 숨은 재능: this month and the next. */
  months: 2,
  /** 슬럼프 조짐: times his card stands below his real grade (a month opens, a game he plays). */
  downs: 3,
  /** 상성 킬러: his next two games. A multi-hit game, or 6 innings with 2 runs or fewer. */
  games: 2,
  hits: 2,
  outs: 18,
  runs: 2,
  /** 구심점: showdowns in games he plays and we win. */
  wins: 2,
  honor: { awaken: 30, slump: 30, talent: 40, killer: 30, pivot: 30, recover: 30 },
  eye: 1,
  /** 회복: 간절함 he gains when the manager saw it coming. */
  desire: 5,
} as const

/** 슬럼프 (our school): two hitless games in a row, or two games of `runs` or more allowed. */
export const SLUMP = {
  games: 2,
  /** A hitless game counts from this many plate appearances. */
  pa: 3,
  runs: 5,
  /** That month: the card stands one grade lower and he grows this much. */
  growth: 0.8,
  /** It ends after a month with this chance, by nerve, and after two months for sure. */
  recover: { strong: 0.8, normal: 0.6, weak: 0.4 },
  months: 2,
} as const

/** Scenes that give away more than usual, at most one of each a month (clues.ts). */
export const SIGN = {
  /** Someone who hides a better position is seen at home there / anyone is, by chance. */
  spot: 0.5,
  spotNoise: 0.08,
  /** Someone hungry and steady enough to awaken shows it / anyone does, by chance. */
  hunger: 0.7,
  hungerNoise: 0.05,
} as const

/** 명예점수 for meeting all of a year's goals (seasonGoal.ts). Year 3 ends in the draft and the hall of fame. */
export const SEASON_REWARD: Record<number, number> = { 1: 200, 2: 400 }

/** What the 3-minute tutorial leaves in the first run: 명예점수, 눈 게이지, and 백도현 one push closer to 각성. */
export const TUTORIAL = { honor: 50, eye: 1, desire: 10 } as const

type Span = readonly [start: number, cap: number]
export interface LeadDef {
  name: string
  schoolYear: 1 | 2 | 3
  position: FieldPos | 'P'
  /** Shown on the card in brackets. */
  trait: string
  /** One line under the name. */
  line: string
  personality: PersonalityId
  captain?: boolean
  /** Pitchers' card label (우완 / 좌완). Flavor only. */
  hand: '우완' | '좌완'
  /** 컨디션 기복: his condition leans to either end. */
  moody?: boolean
  mental: number
  effort: number
  desire: number
  bat: Record<BatStat, Span>
  pitch: Record<PitchStat, Span>
  /** Hidden position aptitudes where they differ from own 1.0 / elsewhere 0.85. */
  aptitude: Partial<Record<FieldPos, number>>
}
/**
 * 주연 5명: the same five in every run. Start values are set so the cards read as designed at
 * condition 1.00: 백도현 C+ · 유건 B (천장 S) · 남기훈 E+ · 송태오 외야 C / 포수 A · 임서율 A−.
 */
export const LEADS = {
  baek: {
    name: '백도현', schoolYear: 3, position: 'P', trait: '끈기', line: '3년째 이 마운드를 지켜 온 주장', personality: 'hardWorker', captain: true, hand: '우완',
    mental: 82, effort: 75, desire: 70,
    pitch: { velo: [48, 66], control: [58, 76], breaking: [52, 70], stamina: [60, 76] },
    bat: { contact: [30, 50], power: [32, 50], defense: [40, 52], speed: [34, 42], arm: [50, 62] },
    aptitude: {},
  },
  yu: {
    name: '유건', schoolYear: 1, position: 'P', trait: '미개화', line: '야구를 시작한 지 얼마 안 됐다. 공은 날마다 다르다', personality: 'genius', hand: '좌완', moody: true,
    mental: 63, effort: 90, desire: 45,
    pitch: { velo: [72, 94], control: [56, 86], breaking: [60, 88], stamina: [62, 84] },
    bat: { contact: [24, 42], power: [26, 44], defense: [30, 44], speed: [40, 50], arm: [66, 84] },
    aptitude: {},
  },
  nam: {
    name: '남기훈', schoolYear: 2, position: 'CF', trait: '만년 벤치', line: '벤치에서 번트와 주루만 팠다', personality: 'hardWorker', hand: '우완',
    mental: 60, effort: 80, desire: 92,
    bat: { contact: [20, 40], power: [16, 30], defense: [40, 54], speed: [70, 80], arm: [30, 42] },
    pitch: { velo: [26, 36], control: [26, 36], breaking: [22, 32], stamina: [34, 46] },
    aptitude: {},
  },
  song: {
    name: '송태오', schoolYear: 2, position: 'RF', trait: '구심점', line: '어깨가 팀에서 제일 좋다. 다들 잘 따른다', personality: 'leader', hand: '우완',
    mental: 75, effort: 65, desire: 55,
    bat: { contact: [44, 58], power: [42, 56], defense: [78, 86], speed: [44, 52], arm: [80, 88] },
    pitch: { velo: [44, 58], control: [28, 40], breaking: [24, 36], stamina: [36, 48] },
    aptitude: { RF: 0.916, LF: 0.9, CF: 0.85, C: 1.084, SS: 0.78, '2B': 0.78, '3B': 0.78, '1B': 0.8 },
  },
  im: {
    name: '임서율', schoolYear: 2, position: '1B', trait: '부담', line: '4번 자리에 서면 방망이가 무거워진다', personality: 'fragile', hand: '우완',
    mental: 45, effort: 60, desire: 50,
    bat: { contact: [75, 84], power: [76, 88], defense: [64, 72], speed: [48, 54], arm: [46, 54] },
    pitch: { velo: [34, 44], control: [30, 40], breaking: [26, 36], stamina: [36, 46] },
    aptitude: {},
  },
} as const satisfies Record<string, LeadDef>
export type LeadId = keyof typeof LEADS

/**
 * The other 8 members beside the leads (v2.3): 3학년 포수·내야 2·좌익, 2학년 투수·내야 1·중견수·우익.
 * 임서율 holds 1루. The 중견수 is in 남기훈's year and a grade above his card: unless the manager picks
 * 남기훈, he sits until they both leave.
 */
export const SUPPORT = {
  /** Mean overall today and mean ceiling, by school year. */
  current: { 3: 28, 2: 30 } as Record<2 | 3, number>,
  cap: { 3: 50, 2: 60 } as Record<2 | 3, number>,
  centerField: 43,
  centerFieldCapMin: 50,
} as const

/** Other schools start with last season's points from their strength, so ours opens 64th ("지난해 성적"). */
export const LAST_SEASON = { strengthFrom: 38, min: 1 } as const
