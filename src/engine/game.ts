// Plate-appearance game simulation and highlights (CLAUDE.md §6.2, §6.3).

import {
  ASSIST, CLUTCH, COMPLETE_GAME_MAX_RUNS, ERROR, FATIGUE, MAX_INNINGS, PA, ROLES, STARTER_INNINGS, STEAL, TACTICS,
} from './constants.ts'
import { clamp, mentalTier } from './player.ts'
import type { Rng } from './rng.ts'
import { battingValue, defenseValue } from './strength.ts'
import { personalClutch } from './personality.ts'
import { catcherLeadBonus, clutchFactor, eyeBonus, eyeTire, fireballK, rangeBonus, releaseHitShift } from './talent.ts'
import type { FieldPos, Lineup, Player } from './types.ts'

export type Side = 'home' | 'away'
export type PaResult = 'BB' | 'K' | 'OUT' | 'E' | '1B' | 'XBH' | 'HR'

export interface GameOptions {
  /** Official tournament game: hidden mental matters in close late innings (§6.3). */
  official: boolean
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

/** One plate appearance, exactly the §6.2 formula plus errors on balls in play (§6.3). */
export function plateAppearance(rng: Rng, b: Bat, p: Pit, dfn: number): PaResult {
  const eye = b.eye ?? 0
  const walk = PA.walkBase + (50 - p.control) * PA.walkControl + eye
  const k = Math.max(PA.kMin, PA.kBase + (p.velo - b.contact) * PA.kDiff - eye + (p.kShift ?? 0))
  const x = rng.next()
  if (x < walk) return 'BB'
  if (x < walk + k) return 'K'
  const hit = PA.hitBase + (b.contact - p.breaking) * PA.hitDiff - (dfn - 50) * PA.hitDefense + (p.hitShift ?? 0)
  if (rng.next() >= hit) {
    const err = clamp(ERROR.base + (50 - dfn) * ERROR.perDefense, ERROR.min, ERROR.max)
    return rng.next() < err ? 'E' : 'OUT'
  }
  const hr = Math.max(PA.hrMin, PA.hrBase + (b.power - 50) * PA.hrPower)
  const xbh = Math.max(PA.xbhMin, PA.xbhBase + (b.power - 50) * PA.xbhPower)
  const y = rng.next()
  return y < hr ? 'HR' : y < hr + xbh ? 'XBH' : '1B'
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

export function simulateGame(rng: Rng, home: Lineup, away: Lineup, opts: GameOptions): GameResult {
  const teams: Record<Side, TeamState> = { home: teamState(home), away: teamState(away) }
  const score: Score = { away: 0, home: 0 }
  const events: GameEvent[] = []
  const batting: Record<string, BattingLine> = {}
  const pitching: Record<string, PitchingLine> = {}
  const pitchersUsed: Record<Side, string[]> = { home: [], away: [] }
  const line = (id: string) => (batting[id] ??= { pa: 0, ab: 0, h: 0, hr: 0, rbi: 0, bb: 0, k: 0 })
  const pline = (id: string) => (pitching[id] ??= { outs: 0, runs: 0, k: 0, bb: 0 })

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
      const pitcher = pitcherAt(fld)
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
        const batter = bat.order[slot]
        bat.next++

        const faced = fld.faced[pitcher.id] ?? 0
        fld.faced[pitcher.id] = faced + 1
        const pk = (clutch ? clutchFactor(pitcher, mentalFactor(pitcher), false) * personalClutch(pitcher) : 1) * (pitcher === fld.lineup.ace ? fld.aceFactor : 1)
        const b = batOf(batter, clutch ? clutchFactor(batter, mentalFactor(batter), true) * personalClutch(batter) : 1)
        const p = pitOf(pitcher, pk, catcherLeadBonus(fld.catcher, pitcher), faced)
        // 선구안 wears the starter down.
        if (fld.pitcherIdx === 0) fld.starterLimit -= eyeTire(batter)

        // Steal attempt: runner on 1st, 2nd empty (§6.3 arm).
        const r1 = bases[0]
        if (r1 && !bases[1] && outs < 2) {
          const attempt = bat.running
            ? (r1.bat.speed.cur - TACTICS.running.speedFrom) / TACTICS.running.divisor
            : (r1.bat.speed.cur - STEAL.speedFrom) / STEAL.attemptDivisor
          if (attempt > 0 && rng.next() < attempt) {
            const arm = fld.catcher?.bat.arm.cur ?? 50
            const success = clamp(STEAL.successBase + (r1.bat.speed.cur - arm) * STEAL.successPerPoint, STEAL.successMin, STEAL.successMax)
            if (rng.next() < success) {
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

        // 번트 작전: a weak bat gives himself up to move the runners (nobody out, close game, 3rd empty).
        if (bat.bunters.has(batter.id) && outs === 0 && (bases[0] || bases[1]) && !bases[2]
          && inning >= TACTICS.bunt.fromInning && Math.abs(score.home - score.away) <= TACTICS.bunt.maxRunDiff) {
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

        const res = plateAppearance(rng, b, p, fld.defense)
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
            if (r2) {
              if (rng.next() < r2.bat.speed.cur / PA.extraBaseDivisor) {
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
  return { score, winner, innings: inning, events, batting, pitching, pitchersUsed, winningHit: findWinningHit(events, winner) }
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
