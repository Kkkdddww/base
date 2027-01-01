// Plate-appearance game simulation and highlights (CLAUDE.md §6.2, §6.3).

import {
  ASSIST, CLUTCH, COMPLETE_GAME_MAX_RUNS, ERROR, FATIGUE, MAX_INNINGS, PA, ROLES, SHOWDOWN, STARTER_INNINGS, STEAL, TACTICS,
} from './constants.ts'
import { clamp, mentalTier } from './player.ts'
import { createRng, type Rng } from './rng.ts'
import type { Tactic } from './showdown.ts'
import { battingValue, defenseValue } from './strength.ts'
import { personalClutch } from './personality.ts'
import { catcherLeadBonus, clutchFactor, eyeBonus, eyeTire, fireballK, rangeBonus, releaseHitShift } from './talent.ts'
import type { FieldPos, Lineup, Player } from './types.ts'

export type Side = 'home' | 'away'
export type PaResult = 'BB' | 'K' | 'OUT' | 'E' | '1B' | 'XBH' | 'HR'

export interface GameOptions {
  /** Official tournament game: hidden mental matters in close late innings (§6.3). */
  official: boolean
  /** 승부처: what the manager decided, by plate appearance. */
  rulings?: readonly Ruling[]
  /** Sees every plate appearance as it starts (how showdowns are found). Changes nothing. */
  watch?: (m: Moment) => void
  /** From this plate appearance on, chance comes from another stream (승률 엿보기). */
  branch?: { at: number; seed: number }
}

/** One plate appearance as it starts. */
export interface Moment {
  /** Plate appearance of this game, from 0. */
  index: number
  inning: number
  half: Side
  outs: number
  bases: readonly (Player | null)[]
  score: Score
  batter: Player
  /** His place in the order, 0–8, and who follows him. */
  slot: number
  next: Player
  pitcher: Player
  /** He is in his last inning: a starter at his limit, a reliever short of stamina in his second. */
  tired: boolean
  /** Relievers who have not pitched yet, best first. */
  fresh: readonly Player[]
  catcher: Player | null
  fielders: readonly Player[]
  /** A runner went on his own or a sacrifice was on here, so it is not the manager's moment. */
  busy?: boolean
}

/** 승부처: the tactic for one plate appearance. `edge` moves its chance of success; its luck is its own. */
export interface Ruling {
  at: number
  tactic: Tactic
  /** 대타 / 투수 교체. */
  player?: Player
  edge: number
  seed: number
}

/** How a ruled plate appearance went (the 5-step broadcast reads this). */
export interface Play {
  tactic: Tactic
  /** Who batted in the end, and against whom. */
  batter: string
  pitcher: string
  /** 주자 스타트: who ran, and whether he made it. */
  runner?: string
  stole?: boolean
  /** null: the inning ended on the bases. */
  result: PaResult | null
  /** Bunt: runners moved up though the batter was out / the throw got away. */
  sacrificed?: boolean
  wild?: boolean
  doublePlay?: boolean
  runs: number
  inning: number
  half: Side
  /** Bases and score after the steal (if any), then after the plate appearance. */
  afterSteal?: { outs: number; bases: [boolean, boolean, boolean] }
  outs: number
  bases: [boolean, boolean, boolean]
  score: Score
  /** The game ended on it. */
  over: boolean
}

/** Something that happened, for box scores, clues and highlights. */
export type GameEvent =
  | { kind: 'pa'; inning: number; half: Side; batter: string; pitcher: string; result: PaResult; runs: number; rbi: number; scoreAfter: Score; clutch: boolean }
  | { kind: 'caughtStealing'; inning: number; half: Side; catcher: string; runner: string }
  | { kind: 'stolenBase'; inning: number; half: Side; runner: string }
  | { kind: 'assist'; inning: number; half: Side; fielder: string; runner: string }
  | { kind: 'error'; inning: number; half: Side; fielder: string; runs: number }
  | { kind: 'pinchHit'; inning: number; half: Side; batter: string; replaced: string }
  | { kind: 'closer'; inning: number; half: Side; pitcher: string }
  | { kind: 'bunt'; inning: number; half: Side; batter: string; success: boolean }

/** Runs by side. `away` bats first (top), `home` second (bottom). */
export interface Score { away: number; home: number }

export interface BattingLine { pa: number; ab: number; h: number; hr: number; rbi: number; bb: number; k: number }
export interface PitchingLine { outs: number; runs: number; k: number; bb: number }

export interface GameResult {
  score: Score
  winner: Side
  innings: number
  events: GameEvent[]
  batting: Record<string, BattingLine>
  pitching: Record<string, PitchingLine>
  /** Pitcher ids in order of appearance, per side. */
  pitchersUsed: Record<Side, string[]>
  /** Batter id of the 결승타 (go-ahead RBI that held), if any. */
  winningHit: string | null
  /** One per ruling (승부처). */
  plays?: Play[]
}

const other = (s: Side): Side => (s === 'home' ? 'away' : 'home')

/** Innings a starter can go, from stamina (§6.2). */
export function starterInnings(stamina: number): number {
  const s = STARTER_INNINGS
  return clamp(s.base + (stamina - s.staminaFrom) * s.perStamina, s.min, s.max)
}

/** `eye` = 정교한 선구안 walk/strikeout shift (0 without the talent). */
interface Bat { contact: number; power: number; speed: number; eye?: number }
/** `kShift` / `hitShift` = talent effects on strikeout and in-play hit chance (0 without talents). */
interface Pit { velo: number; control: number; breaking: number; kShift?: number; hitShift?: number }

function mentalFactor(p: Player): number {
  const t = mentalTier(p.mental)
  return t === 'strong' ? 1 + CLUTCH.mentalEffect : t === 'weak' ? 1 - CLUTCH.mentalEffect : 1
}

function batOf(p: Player, k: number): Bat {
  return { contact: p.bat.contact.cur * k, power: p.bat.power.cur * k, speed: p.bat.speed.cur * k, eye: eyeBonus(p) }
}
/** Pitching as it plays: the catcher's lead added before the clutch/fatigue factor; talent shifts. */
function pitOf(p: Player, k: number, lead: number, faced: number): Pit {
  return {
    velo: p.pitch.velo.cur * k,
    control: (p.pitch.control.cur + lead) * k,
    breaking: (p.pitch.breaking.cur + lead) * k,
    kShift: fireballK(p),
    hitShift: releaseHitShift(p, faced),
  }
}

/** The §6.2 formula: a walk, a strikeout, and a hit or an error on the ball in play (§6.3). */
function chances(b: Bat, p: Pit, dfn: number) {
  const eye = b.eye ?? 0
  return {
    walk: PA.walkBase + (50 - p.control) * PA.walkControl + eye,
    k: Math.max(PA.kMin, PA.kBase + (p.velo - b.contact) * PA.kDiff - eye + (p.kShift ?? 0)),
    hit: PA.hitBase + (b.contact - p.breaking) * PA.hitDiff - (dfn - 50) * PA.hitDefense + (p.hitShift ?? 0),
    err: clamp(ERROR.base + (50 - dfn) * ERROR.perDefense, ERROR.min, ERROR.max),
  }
}

function hitKind(rng: Rng, b: Bat): PaResult {
  const hr = Math.max(PA.hrMin, PA.hrBase + (b.power - 50) * PA.hrPower)
  const xbh = Math.max(PA.xbhMin, PA.xbhBase + (b.power - 50) * PA.xbhPower)
  const y = rng.next()
  return y < hr ? 'HR' : y < hr + xbh ? 'XBH' : '1B'
}

/** One plate appearance, exactly the §6.2 formula plus errors on balls in play (§6.3). */
export function plateAppearance(rng: Rng, b: Bat, p: Pit, dfn: number): PaResult {
  const c = chances(b, p, dfn)
  const x = rng.next()
  if (x < c.walk) return 'BB'
  if (x < c.walk + c.k) return 'K'
  if (rng.next() >= c.hit) return rng.next() < c.err ? 'E' : 'OUT'
  return hitKind(rng, b)
}

/** The batter's chance to reach base. */
function onBase(b: Bat, p: Pit, dfn: number): number {
  const c = chances(b, p, dfn)
  return c.walk + (1 - c.walk - c.k) * (c.hit + (1 - c.hit) * c.err)
}

const inBounds = (p: number) => clamp(p, SHOWDOWN.min, SHOWDOWN.max)

/**
 * 승부처: the same plate appearance with the batter's chance to reach moved by `edge`. The result
 * already drawn stays unless the move itself turns it, so an edge of 0 is the plain simulation.
 */
function nudge(rng: Rng, res: PaResult, reach: number, edge: number, b: Bat): PaResult {
  const to = inBounds(reach + edge)
  const on = res !== 'K' && res !== 'OUT'
  if (to > reach && !on && rng.next() < (to - reach) / (1 - reach)) return hitKind(rng, b)
  if (to < reach && on && rng.next() < (reach - to) / reach) return rng.next() < 0.4 ? 'K' : 'OUT'
  return res
}

interface TeamState {
  lineup: Lineup
  /** Batting order for this game (a pinch hitter replaces a slot; the shared lineup is not touched). */
  order: Player[]
  next: number // batting order index
  pitcherIdx: number // 0 = ace, then bullpen[0..]; -1 = closer
  starterLimit: number
  defense: number
  catcher: Player | null
  outfielders: Player[]
  /** Ace stat factor from tournament fatigue. */
  aceFactor: number
  /** Batters faced per pitcher this game (독특한 릴리스). */
  faced: Record<string, number>
  /** Pinch hitter still on the bench, and who he may replace. */
  pinch: Player | null
  pinchTargets: Set<string>
  /** 번트 작전: who bunts (the weakest bats); empty without the tactic. */
  bunters: Set<string>
  running: boolean
  /** 필승조 mode only: the reliever now pitching (pitcherIdx 1), his innings so far, and who has pitched. */
  relief: Player | null
  reliefInnings: number
  usedRelief: Set<string>
  /** 승부처: the manager changed pitchers, so the bullpen goes on from there, one arm at a time. */
  manual: boolean
}

function teamState(l: Lineup): TeamState {
  const byPos = (pos: FieldPos) => l.batters.find((p) => p.position === pos) ?? null
  const catcher = byPos('C')
  const fielders = l.batters.filter((p) => p.position !== 'DH' && p.position !== 'P')
  const fatigue = l.aceFatigue ?? 0
  const limit = starterInnings(l.ace.pitch.stamina.cur)
  const byBat = [...l.batters].sort((a, b) => battingValue(a) - battingValue(b))
  const bottom = byBat.slice(0, ROLES.pinchBottom)
  const t = l.tactics
  const shift = t ? TACTICS.starterShift[t.pitching] : 0
  const tired = fatigue > 0 ? Math.max(FATIGUE.minInnings, limit - fatigue * FATIGUE.inningsLost) : limit
  const starterLimit = shift > 0 ? Math.min(TACTICS.starterMaxLong, tired + shift)
    : shift < 0 ? Math.max(Math.min(tired, TACTICS.starterMinQuick), tired + shift) : tired
  return {
    lineup: l,
    order: [...l.batters],
    next: 0,
    pitcherIdx: 0,
    starterLimit,
    defense: defenseValue(l.batters) + rangeBonus(fielders),
    catcher,
    aceFactor: 1 - FATIGUE.statLoss * fatigue,
    faced: {},
    pinch: l.pinchHitter ?? null,
    pinchTargets: new Set(bottom.map((p) => p.id)),
    bunters: new Set(t?.offense === 'smallBall' ? byBat.slice(0, TACTICS.bunt.bottomBats).map((p) => p.id) : []),
    running: t?.offense === 'running',
    relief: null,
    reliefInnings: 0,
    usedRelief: new Set(),
    manual: false,
    outfielders: (['LF', 'CF', 'RF'] as const).map(byPos).filter((p): p is Player => p !== null),
  }
}

const pitcherAt = (t: TeamState): Player =>
  t.pitcherIdx === -1 ? t.lineup.closer! :
  t.relief && t.pitcherIdx === 1 ? t.relief :
  t.pitcherIdx === 0 ? t.lineup.ace : t.lineup.bullpen[Math.min(t.pitcherIdx - 1, t.lineup.bullpen.length - 1)] ?? t.lineup.ace

/**
 * Bullpen: after the starter, each reliever pitches 2 innings. A closer, if named, takes the 9th
 * and later with a lead of 1–3 (unless the starter is finishing a complete game). Returns true
 * when the closer just came in.
 */
function choosePitcher(t: TeamState, inning: number, runsAllowed: number, lead: number): boolean {
  if (t.pitcherIdx === -1) return false
  if (t.manual) return chooseAfterChange(t, inning, lead)
  if (t.lineup.setup?.length) return chooseWithSetup(t, inning, runsAllowed, lead)
  const leading = lead > 0
  const save = t.lineup.closer && inning >= 9 && lead >= 1 && lead <= ROLES.saveLead
  if (t.pitcherIdx === 0) {
    const limit = Math.floor(t.starterLimit)
    const finishing = inning === 9 && limit >= STARTER_INNINGS.max && leading && runsAllowed <= COMPLETE_GAME_MAX_RUNS
    if (inning <= limit || finishing) return false
    if (save) {
      t.pitcherIdx = -1
      return true
    }
    t.pitcherIdx = 1
    return false
  }
  if (save) {
    t.pitcherIdx = -1
    return true
  }
  if (t.lineup.bullpen.length === 0) return false
  const relieverInning = inning - Math.floor(t.starterLimit) - 1 // 0-based
  t.pitcherIdx = 1 + Math.min(Math.floor(relieverInning / 2), t.lineup.bullpen.length - 1)
  return false
}

/**
 * 필승조 mode: the starter and closer as above; in the 7th and later, a close game (lead −1…+3)
 * goes to the 필승조 (2 innings each); otherwise the other relievers, 2 innings each. Every arm
 * pitches once per game; when all have pitched, the last one stays in.
 */
function chooseWithSetup(t: TeamState, inning: number, runsAllowed: number, lead: number): boolean {
  const save = t.lineup.closer && inning >= 9 && lead >= 1 && lead <= ROLES.saveLead
  if (t.pitcherIdx === 0) {
    const limit = Math.floor(t.starterLimit)
    const finishing = inning === 9 && limit >= STARTER_INNINGS.max && lead > 0 && runsAllowed <= COMPLETE_GAME_MAX_RUNS
    if (inning <= limit || finishing) return false
  }
  if (save) {
    t.pitcherIdx = -1
    return true
  }
  const setup = t.lineup.setup!
  const setupIds = new Set(setup.map((p) => p.id))
  const close = inning >= ROLES.setupFromInning && lead >= ROLES.setupMinLead && lead <= ROLES.setupMaxLead
  const now = t.pitcherIdx === 1 ? t.relief : null
  const fresh = now && t.reliefInnings < ROLES.setupInnings
  const bring = (p: Player) => {
    t.pitcherIdx = 1
    t.relief = p
    t.reliefInnings = 1
    t.usedRelief.add(p.id)
  }
  const nextSetup = setup.find((p) => !t.usedRelief.has(p.id))
  const others = t.lineup.bullpen.filter((p) => !setupIds.has(p.id))
  const nextOther = others.find((p) => !t.usedRelief.has(p.id))
  if (close) {
    // Close and late: a 필승조 arm keeps going for his innings, else the next one comes in.
    if (fresh && setupIds.has(now.id)) t.reliefInnings++
    else if (nextSetup) bring(nextSetup)
    else if (fresh) t.reliefInnings++
    else if (nextOther) bring(nextOther)
    else if (now) t.reliefInnings++
    return false
  }
  // Otherwise the other relievers, two innings each; 필승조 only when nobody else is left.
  if (fresh && !setupIds.has(now.id)) t.reliefInnings++
  else if (nextOther) bring(nextOther)
  else if (fresh) t.reliefInnings++
  else if (nextSetup) bring(nextSetup)
  else if (now) t.reliefInnings++
  else if (t.lineup.bullpen.length > 0) bring(t.lineup.bullpen.at(-1)!)
  return false
}

/** 승부처 `투수 교체`: he comes in right now. */
function bringIn(t: TeamState, p: Player): void {
  for (const x of t.lineup.bullpen.slice(0, Math.max(0, t.pitcherIdx))) t.usedRelief.add(x.id)
  t.manual = true
  t.pitcherIdx = 1
  t.relief = p
  t.reliefInnings = 1
  t.usedRelief.add(p.id)
}

/** After a manual change: two innings each, then the next arm who has not pitched; the closer as ever. */
function chooseAfterChange(t: TeamState, inning: number, lead: number): boolean {
  if (t.lineup.closer && inning >= 9 && lead >= 1 && lead <= ROLES.saveLead) {
    t.pitcherIdx = -1
    return true
  }
  const next = t.reliefInnings < ROLES.setupInnings ? undefined : t.lineup.bullpen.find((p) => !t.usedRelief.has(p.id))
  if (next) bringIn(t, next)
  else t.reliefInnings++
  return false
}

/** His last inning: a starter at his limit, a reliever short of stamina in his second. */
function isTired(t: TeamState, inning: number): boolean {
  if (t.pitcherIdx === 0) return inning >= Math.floor(t.starterLimit)
  if (t.pitcherIdx === -1 || pitcherAt(t).pitch.stamina.cur >= SHOWDOWN.signal.weak) return false
  return t.relief ? t.reliefInnings >= ROLES.setupInnings : (inning - Math.floor(t.starterLimit)) % 2 === 0
}

const stealChance = (runner: Player, catcher: Player | null) =>
  clamp(STEAL.successBase + (runner.bat.speed.cur - (catcher?.bat.arm.cur ?? 50)) * STEAL.successPerPoint, STEAL.successMin, STEAL.successMax)

const taken = (bases: readonly (Player | null)[]): [boolean, boolean, boolean] => [!!bases[0], !!bases[1], !!bases[2]]

export function simulateGame(rng: Rng, home: Lineup, away: Lineup, opts: GameOptions): GameResult {
  const teams: Record<Side, TeamState> = { home: teamState(home), away: teamState(away) }
  const score: Score = { away: 0, home: 0 }
  const events: GameEvent[] = []
  const batting: Record<string, BattingLine> = {}
  const pitching: Record<string, PitchingLine> = {}
  const pitchersUsed: Record<Side, string[]> = { home: [], away: [] }
  const line = (id: string) => (batting[id] ??= { pa: 0, ab: 0, h: 0, hr: 0, rbi: 0, bb: 0, k: 0 })
  const pline = (id: string) => (pitching[id] ??= { outs: 0, runs: 0, k: 0, bb: 0 })
  const plays: Play[] = []
  /** The plate appearance the last ruling was settled on. */
  let settled = -1
  /** 고의 4구: the ruling is settled on the batter after the walk. */
  let held: Ruling | null = null
  let plate = -1

  let inning = 0
  for (;;) {
    inning++
    for (const half of ['away', 'home'] as const) {
      // Bottom of the 9th or later is skipped if home already leads.
      if (half === 'home' && inning >= 9 && score.home > score.away) break
      const bat = teams[half]
      const fieldSide = other(half)
      const fld = teams[fieldSide]
      if (choosePitcher(fld, inning, score[half], score[fieldSide] - score[half])) {
        events.push({ kind: 'closer', inning, half, pitcher: fld.lineup.closer!.id })
      }
      let pitcher = pitcherAt(fld)
      if (pitchersUsed[fieldSide].at(-1) !== pitcher.id) pitchersUsed[fieldSide].push(pitcher.id)

      let outs = 0
      const bases: (Player | null)[] = [null, null, null]
      while (outs < 3) {
        const clutch = opts.official && inning >= CLUTCH.fromInning && Math.abs(score.home - score.away) <= CLUTCH.maxRunDiff
        const slot = bat.next % bat.order.length
        // Pinch hitter: first close-and-late at-bat of one of the weakest bats (official games only).
        if (clutch && bat.pinch && bat.pinchTargets.has(bat.order[slot].id)) {
          events.push({ kind: 'pinchHit', inning, half, batter: bat.pinch.id, replaced: bat.order[slot].id })
          bat.order[slot] = bat.pinch
          bat.pinch = null
        }
        let batter = bat.order[slot]
        bat.next++

        plate++
        if (opts.branch?.at === plate) rng = createRng(opts.branch.seed)
        let moment: Moment | null = null
        if (opts.watch) {
          moment = {
            index: plate, inning, half, outs, bases: [...bases], score: { ...score }, batter, slot, next: bat.order[bat.next % bat.order.length], pitcher,
            tired: isTired(fld, inning),
            fresh: fld.lineup.bullpen.filter((x) => !pitchersUsed[fieldSide].includes(x.id)),
            catcher: fld.catcher, fielders: fld.lineup.batters,
          }
          opts.watch(moment)
        }
        const now = opts.rulings?.find((r) => r.at === plate) ?? null
        if (now?.tactic === 'pinch' && now.player) {
          events.push({ kind: 'pinchHit', inning, half, batter: now.player.id, replaced: batter.id })
          batter = bat.order[slot] = now.player
        }
        if (now?.tactic === 'change' && now.player) {
          bringIn(fld, now.player)
          pitcher = now.player
          pitchersUsed[fieldSide].push(pitcher.id)
        }
        if (now?.tactic === 'walk') {
          // 1st is open, so nobody is forced in. The next batter settles it.
          line(batter.id).pa++
          line(batter.id).bb++
          pline(pitcher.id).bb++
          bases[0] = batter
          events.push({ kind: 'pa', inning, half, batter: batter.id, pitcher: pitcher.id, result: 'BB', runs: 0, rbi: 0, scoreAfter: { ...score }, clutch })
          held = now
          continue
        }
        const ruling = now ?? held
        const luck = createRng(ruling?.seed ?? 0)
        held = null
        const play = ruling && { tactic: ruling.tactic, batter: batter.id, pitcher: pitcher.id, inning, half }
        if (ruling) settled = plate

        const faced = fld.faced[pitcher.id] ?? 0
        fld.faced[pitcher.id] = faced + 1
        const pk = (clutch ? clutchFactor(pitcher, mentalFactor(pitcher), false) * personalClutch(pitcher) : 1) * (pitcher === fld.lineup.ace ? fld.aceFactor : 1)
        const b = batOf(batter, clutch ? clutchFactor(batter, mentalFactor(batter), true) * personalClutch(batter) : 1)
        const p = pitOf(pitcher, pk, catcherLeadBonus(fld.catcher, pitcher), faced)
        // 선구안 wears the starter down.
        if (fld.pitcherIdx === 0) fld.starterLimit -= eyeTire(batter)

        // Steal attempt: runner on 1st, 2nd empty (§6.3 arm).
        const r1 = bases[0]
        if (r1 && !bases[1] && outs < 2 && ruling?.tactic !== 'walk') {
          const attempt = bat.running
            ? (r1.bat.speed.cur - TACTICS.running.speedFrom) / TACTICS.running.divisor
            : (r1.bat.speed.cur - STEAL.speedFrom) / STEAL.attemptDivisor
          if (attempt > 0 && rng.next() < attempt) {
            if (moment) moment.busy = true
            if (rng.next() < stealChance(r1, fld.catcher)) {
              bases[1] = r1
              bases[0] = null
              events.push({ kind: 'stolenBase', inning, half, runner: r1.id })
            } else {
              bases[0] = null
              outs++
              pline(pitcher.id).outs++
              events.push({ kind: 'caughtStealing', inning, half, catcher: fld.catcher?.id ?? '', runner: r1.id })
              if (outs >= 3) {
                bat.next-- // the batter comes back next inning
                break
              }
            }
          }
        }

        // 승부처 `주자 스타트`: the lead runner goes; if he makes it, the batter gets his plain at-bat.
        let run: Pick<Play, 'runner' | 'stole' | 'afterSteal'> = {}
        if (ruling?.tactic === 'steal') {
          const from = bases[1] && !bases[2] ? 1 : 0
          const runner = bases[from]
          if (runner) {
            const stole = luck.next() < inBounds(stealChance(runner, fld.catcher) + ruling.edge)
            bases[from] = null
            if (stole) {
              bases[from + 1] = runner
              events.push({ kind: 'stolenBase', inning, half, runner: runner.id })
            } else {
              outs++
              pline(pitcher.id).outs++
              events.push({ kind: 'caughtStealing', inning, half, catcher: fld.catcher?.id ?? '', runner: runner.id })
            }
            run = { runner: runner.id, stole, afterSteal: { outs, bases: taken(bases) } }
            if (outs >= 3) {
              bat.next--
              plays.push({ ...play!, ...run, result: null, runs: 0, outs, bases: taken(bases), score: { ...score }, over: false })
              break
            }
          }
        }

        // 번트 작전: a weak bat gives himself up to move the runners (nobody out, close game, 3rd empty).
        if (!ruling && bat.bunters.has(batter.id) && outs === 0 && (bases[0] || bases[1]) && !bases[2]
          && inning >= TACTICS.bunt.fromInning && Math.abs(score.home - score.away) <= TACTICS.bunt.maxRunDiff) {
          if (moment) moment.busy = true
          const success = rng.next() < TACTICS.bunt.success
          // A good bunt by a quick runner is sometimes beaten out for a hit.
          const safe = success && rng.next() < batter.bat.speed.cur * TACTICS.bunt.beatOutPerSpeed
          line(batter.id).pa++
          if (!safe) {
            pline(pitcher.id).outs++
            outs++
          }
          if (success) {
            bases[2] = bases[1]
            bases[1] = bases[0]
          } else if (bases[1]) {
            bases[1] = bases[0] // lead runner thrown out at 3rd
          }
          bases[0] = success && !safe ? null : batter
          events.push({ kind: 'bunt', inning, half, batter: batter.id, success })
          continue
        }

        const reach = ruling ? onBase(b, p, fld.defense) : 0
        const bunting = ruling?.tactic === 'bunt'
        let res = bunting ? (luck.next() < inBounds(reach + ruling.edge) ? '1B' : 'OUT') : plateAppearance(rng, b, p, fld.defense)
        // The steal and the bunt have used their edge up; the field's edge works against the batter.
        if (ruling && !bunting && ruling.tactic !== 'steal') res = nudge(luck, res, reach, ruling.tactic === 'swing' || ruling.tactic === 'pinch' ? ruling.edge : -ruling.edge, b)
        let bunted: Pick<Play, 'sacrificed' | 'wild'> = {}
        let doublePlay = false
        const L = line(batter.id)
        const PL = pline(pitcher.id)
        L.pa++
        let runs = 0
        let rbi = 0
        const score1 = (n: number) => { runs += n }

        switch (res) {
          case 'BB': {
            L.bb++
            PL.bb++
            if (bases[0]) {
              if (bases[1]) {
                if (bases[2]) score1(1)
                bases[2] = bases[1]
              }
              bases[1] = bases[0]
            }
            bases[0] = batter
            rbi = runs
            break
          }
          case 'K':
            L.ab++
            L.k++
            PL.k++
            PL.outs++
            outs++
            break
          case 'OUT':
            L.ab++
            PL.outs++
            outs++
            if (bunting && outs < 3 && luck.next() < (bases[2] ? SHOWDOWN.squeeze : SHOWDOWN.sacrifice)) {
              // 희생 번트: everyone moves up.
              if (bases[2]) score1(1)
              bases[2] = bases[1]
              bases[1] = bases[0]
              bases[0] = null
              rbi = runs
              bunted = { sacrificed: true }
            }
            if (ruling?.tactic === 'infieldIn' && outs < 3 && luck.next() < SHOWDOWN.doublePlay) {
              const at = bases[2] ? 2 : bases[1] ? 1 : 0
              if (bases[at]) {
                bases[at] = null
                PL.outs++
                outs++
                doublePlay = true
              }
            }
            break
          case 'E': {
            L.ab++
            if (bases[2]) score1(1)
            bases[2] = bases[1]
            bases[1] = bases[0]
            bases[0] = batter
            const fielder = pickFielder(rng, fld)
            events.push({ kind: 'error', inning, half, fielder: fielder?.id ?? '', runs })
            break
          }
          case '1B': {
            L.ab++
            L.h++
            if (bases[2]) score1(1)
            const r2 = bases[1]
            const r1b = bases[0]
            bases[2] = null
            bases[1] = null
            if (bunting) {
              // Beaten out: one base each, and one more if the throw gets away.
              const wild = luck.next() < SHOWDOWN.wildThrow
              bunted = { wild }
              if (r2 && wild) score1(1)
              bases[2] = wild ? r1b : r2
              bases[1] = wild ? batter : r1b
              bases[0] = wild ? null : batter
              rbi = runs
              break
            }
            if (r2) {
              // With the infield in, a ball through scores him every time.
              if (rng.next() < (ruling?.tactic === 'infieldIn' ? 1 : r2.bat.speed.cur / PA.extraBaseDivisor)) {
                // Trying to score from 2nd: an outfielder may throw him out (§6.3 보살).
                const of = fld.outfielders.length ? fld.outfielders[Math.floor(rng.next() * fld.outfielders.length)] : null
                const out = of ? clamp(ASSIST.base + (of.bat.arm.cur - r2.bat.speed.cur) * ASSIST.perPoint, 0, ASSIST.max) : 0
                if (of && rng.next() < out) {
                  outs++
                  PL.outs++
                  events.push({ kind: 'assist', inning, half, fielder: of.id, runner: r2.id })
                } else {
                  score1(1)
                }
              } else {
                bases[2] = r2
              }
            }
            bases[1] = r1b
            bases[0] = batter
            rbi = runs
            break
          }
          case 'XBH': {
            L.ab++
            L.h++
            if (bases[2]) score1(1)
            if (bases[1]) score1(1)
            bases[2] = bases[0]
            bases[1] = batter
            bases[0] = null
            rbi = runs
            break
          }
          case 'HR': {
            L.ab++
            L.h++
            L.hr++
            score1(1 + bases.filter(Boolean).length)
            bases[0] = bases[1] = bases[2] = null
            rbi = runs
            break
          }
        }
        L.rbi += rbi
        PL.runs += runs
        score[half] += runs
        events.push({ kind: 'pa', inning, half, batter: batter.id, pitcher: pitcher.id, result: res, runs, rbi, scoreAfter: { ...score }, clutch })
        if (play) {
          plays.push({ ...play, ...run, ...bunted, ...(doublePlay ? { doublePlay } : {}), result: res, runs, outs, bases: taken(bases), score: { ...score }, over: false })
        }

        // Walk-off.
        if (half === 'home' && inning >= 9 && score.home > score.away) break
      }
    }
    if (inning >= 9 && score.home !== score.away) break
    if (inning >= MAX_INNINGS) {
      // Practically never happens; settle it so the loop always ends.
      if (rng.next() < 0.5) score.home++
      else score.away++
      break
    }
  }

  const winner: Side = score.home > score.away ? 'home' : 'away'
  if (settled === plate && plays.length) plays[plays.length - 1].over = true
  return {
    score, winner, innings: inning, events, batting, pitching, pitchersUsed, winningHit: findWinningHit(events, winner),
    ...(plays.length ? { plays } : {}),
  }
}

function pickFielder(rng: Rng, t: TeamState): Player | null {
  const fielders = t.lineup.batters.filter((p) => p.position !== 'DH')
  return fielders.length ? fielders[Math.floor(rng.next() * fielders.length)] : null
}

/** The RBI plate appearance that gave the winner the lead for the last time. */
export function findWinningHit(events: readonly GameEvent[], winner: Side): string | null {
  const loser = other(winner)
  let candidate: string | null = null
  let leading = false
  for (const e of events) {
    if (e.kind !== 'pa') continue
    const lead = e.scoreAfter[winner] > e.scoreAfter[loser]
    if (lead && !leading) candidate = e.half === winner && e.rbi > 0 ? e.batter : null
    leading = lead
  }
  return candidate
}

// ── Highlights (§6.3) ───────────────────────────────────────

export interface Highlight {
  /** Larger = shown first. */
  priority: number
  playerId: string
  text: string
}

export const HIGHLIGHT_PRIORITY = { winningHit: 5, homeRun: 4, armPlay: 3, error: 2, completeGame: 1 } as const
/** Freshmen and converted players are favored (§6.3). */
export const HIGHLIGHT_FEATURED_BONUS = 0.5

/**
 * Highlight candidates for one side of a finished game. `players` resolves ids to players
 * (for names and the freshman/converted bonus). `context` prefixes the text, e.g. "결승".
 */
export function highlightCandidates(
  g: GameResult,
  side: Side,
  players: ReadonlyMap<string, Player>,
  context = '',
): Highlight[] {
  const out: Highlight[] = []
  const name = (id: string) => players.get(id)?.name ?? '선수'
  const bonus = (id: string) => {
    const p = players.get(id)
    return p && (p.schoolYear === 1 || p.conversions.length > 0) ? HIGHLIGHT_FEATURED_BONUS : 0
  }
  const tag = (p: Player | undefined) => {
    if (!p) return ''
    if (p.conversions.length > 0) return '전향한 '
    if (p.schoolYear === 1) return '1학년 '
    return ''
  }
  const pre = context ? `${context} ` : ''
  const add = (base: number, id: string, text: string, inning: number) =>
    out.push({ priority: base + bonus(id) + inning / 100, playerId: id, text })

  if (g.winner === side && g.winningHit) {
    const e = [...g.events].reverse().find((x) => x.kind === 'pa' && x.batter === g.winningHit && x.rbi > 0)
    const inning = e?.inning ?? 9
    add(HIGHLIGHT_PRIORITY.winningHit, g.winningHit, `${tag(players.get(g.winningHit))}${name(g.winningHit)}, ${pre}${inning}회 결승타`, inning)
  }
  for (const e of g.events) {
    if (e.kind === 'pa' && e.half === side && e.result === 'HR') {
      const what = e.runs === 4 ? '만루 홈런' : e.runs > 1 ? `${e.runs}점 홈런` : '솔로 홈런'
      add(HIGHLIGHT_PRIORITY.homeRun, e.batter, `${tag(players.get(e.batter))}${name(e.batter)}, ${pre}${e.inning}회 ${what}`, e.inning)
    }
    const defending = e.half !== side
    if (defending && e.inning >= CLUTCH.fromInning && e.kind === 'caughtStealing' && e.catcher) {
      add(HIGHLIGHT_PRIORITY.armPlay, e.catcher, `${tag(players.get(e.catcher))}포수 ${name(e.catcher)}, ${pre}${e.inning}회 도루 저지`, e.inning)
    }
    if (defending && e.inning >= CLUTCH.fromInning && e.kind === 'assist') {
      add(HIGHLIGHT_PRIORITY.armPlay, e.fielder, `${tag(players.get(e.fielder))}${name(e.fielder)}, ${pre}${e.inning}회 홈 보살`, e.inning)
    }
    // Opponent's error that gave us runs.
    if (e.kind === 'error' && e.half === side && e.runs > 0) {
      out.push({ priority: HIGHLIGHT_PRIORITY.error + e.inning / 100, playerId: '', text: `${pre}${e.inning}회 상대 실책으로 득점` })
    }
  }
  const used = g.pitchersUsed[side]
  if (used.length === 1) {
    add(HIGHLIGHT_PRIORITY.completeGame, used[0], `${tag(players.get(used[0]))}${name(used[0])}, ${pre}완투`, 9)
  }
  return out
}

/** Pick the top `n`, at most one line per player so three lines tell three stories. */
export function pickHighlights(cands: readonly Highlight[], n = 3): Highlight[] {
  const sorted = [...cands].sort((a, b) => b.priority - a.priority)
  const seen = new Set<string>()
  const out: Highlight[] = []
  for (const h of sorted) {
    if (h.playerId && seen.has(h.playerId)) continue
    if (h.playerId) seen.add(h.playerId)
    out.push(h)
    if (out.length === n) break
  }
  return out
}
