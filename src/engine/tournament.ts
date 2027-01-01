// Tournaments of one season (CLAUDE.md §7.3) and their side effects:
// rank points, draft exposure (§8), official batting lines and highlight counts.

import { addGame, type TeamTotals } from './stats.ts'
import { EXPOSURE, FATIGUE, RANK_POINTS } from './constants.ts'
import { highlightCandidates, pickHighlights, simulateGame, type GameEvent, type GameResult, type Highlight } from './game.ts'
import type { Rng } from './rng.ts'
import { playShowdowns, type Dugout, type ShowdownNote } from './showdown.ts'
import { fatigueGain } from './talent.ts'
import type { Region, School } from './school.ts'
import type { Lineup, Month, Player } from './types.ts'

export type TournamentId = 'league' | 'qualifier' | 'national' | 'fall'
export const TOURNAMENT_NAME: Record<TournamentId, string> = {
  league: '주말리그', qualifier: '전국대회 예선', national: '전국대회 본선', fall: '가을 대회',
}

export interface Entry {
  school: School
  lineup: Lineup
  /** Starters' fatigue within a knockout tournament, by pitcher id. Weekend league games start fresh. */
  fatigue?: Record<string, number>
  /** 에이스 아끼기 (고도화 6단계): knockout rounds before the semifinal start the next-best pitcher. */
  saveAce?: boolean
  /** Share of fatigue carried to the next knockout game (재활 시설). Default FATIGUE.carry. */
  fatigueCarry?: number
  /** Our school only: who can come off the bench (승부처 대타). */
  bench?: readonly Player[]
}

export interface UserGame {
  tournament: TournamentId
  round: string
  opponent: string
  home: boolean
  result: GameResult
  won: boolean
  /** 승부처 of this game, in order. */
  showdowns?: ShowdownNote[]
}

/** Mutable per-run bookkeeping the tournaments write into. */
export interface TournamentBook {
  /** Rank points this season, by school id. */
  points: Record<string, number>
  /** Games the user's school played this month (for the month report). */
  userGames: UserGame[]
  /** Highlight candidates of the user's games in the current tournament. */
  userHighlights: Highlight[]
  /** Every official game this month, both sides (월간 결산 전국 평균). */
  league?: TeamTotals
  /** Official games per school this month (playing time, PLAYING_TIME). */
  games?: Record<string, number>
  /** Who decides our showdowns. Missing = nobody: every game is the plain simulation. */
  showdowns?: { dugout: Dugout; seed: string; month: Month }
}

// ── Single game with bookkeeping ────────────────────────────

/** Is this player inside the §8 exposure window (2nd-year fall … 3rd-year July)? */
function inExposureWindow(p: Player, t: TournamentId): boolean {
  return t === 'fall' ? p.schoolYear === 2 : p.schoolYear === 3
}

function isHighlightEvent(e: GameEvent, playerId: string): boolean {
  if (e.kind === 'pa') return e.batter === playerId && e.result === 'HR'
  if (e.kind === 'caughtStealing') return e.catcher === playerId && e.inning >= 7
  if (e.kind === 'assist') return e.fielder === playerId && e.inning >= 7
  return false
}

export function playMatch(
  rng: Rng, book: TournamentBook, t: TournamentId, round: string, home: Entry, away: Entry, early = false, record?: string,
): { winner: Entry; loser: Entry; result: GameResult } {
  const tired = t !== 'league'
  // Saving the ace: the next-best pitcher starts the early knockout rounds, the ace waits in the pen.
  const starting = (e: Entry): Lineup => {
    const l = e.lineup
    if (!(tired && early && e.saveAce && l.bullpen.length > 0)) return l
    return { ...l, ace: l.bullpen[0], bullpen: [l.ace, ...l.bullpen.slice(1)] }
  }
  const lineups = new Map<Entry, Lineup>([[home, starting(home)], [away, starting(away)]])
  const withFatigue = (e: Entry): Lineup => {
    const l = lineups.get(e)!
    const f = tired ? e.fatigue?.[l.ace.id] ?? 0 : 0
    return f > 0 ? { ...l, aceFatigue: f } : l
  }
  const user = home.school.isUser ? home : away.school.isUser ? away : null
  const opp = user === home ? away : home
  const { result, notes } = user && book.showdowns
    ? playShowdowns(rng, withFatigue(home), withFatigue(away), {
        us: user === home ? 'home' : 'away', title: round, opponent: opp.school.name, record, month: book.showdowns.month,
        big: tired && !early, bench: user.bench ?? [], seed: `${book.showdowns.seed}:${book.userGames.length}`,
      }, book.showdowns.dugout)
    : { result: simulateGame(rng, withFatigue(home), withFatigue(away), { official: true }), notes: [] }
  // A pinch hitter off the bench played too.
  const batters = (e: Entry) => [...e.lineup.batters, ...(e.bench ?? []).filter((p) => result.batting[p.id])]
  if (tired) {
    // Back-to-back knockout games: fatigue carries over; 고무팔 takes less of it.
    for (const e of [home, away]) {
      const f = (e.fatigue ??= {})
      for (const id of Object.keys(f)) f[id] *= e.fatigueCarry ?? FATIGUE.carry
      const ace = lineups.get(e)!.ace
      const outs = result.pitching[ace.id]?.outs ?? 0
      f[ace.id] = Math.min(1, (f[ace.id] ?? 0) + (outs / 27) * FATIGUE.perGame * fatigueGain(ace))
    }
  }
  const winner = result.winner === 'home' ? home : away
  const loser = winner === home ? away : home

  // Official batting lines and highlight counts for every player in the game.
  for (const entry of [home, away]) {
    countAppearances(book, entry.school.id, { ...entry.lineup, batters: batters(entry) }, result)
    for (const p of batters(entry)) {
      const line = result.batting[p.id]
      if (line) {
        p.career.officialAb += line.ab
        p.career.officialH += line.h
      }
    }
    for (const p of [...batters(entry), entry.lineup.ace, ...entry.lineup.bullpen]) {
      if (!inExposureWindow(p, t)) continue
      const starred = result.winningHit === p.id || result.events.some((e) => isHighlightEvent(e, p.id))
      if (starred) p.career.highlights++
    }
  }

  if (book.league) {
    addGame(book.league, result, 'home')
    addGame(book.league, result, 'away')
  }
  if (user) {
    const side = user === home ? 'home' : 'away'
    const players = new Map<string, Player>()
    for (const p of [...batters(user), user.lineup.ace, ...user.lineup.bullpen]) players.set(p.id, p)
    book.userGames.push({
      tournament: t, round, opponent: opp.school.name, home: user === home, result, won: winner === user, ...(notes.length ? { showdowns: notes } : {}),
    })
    book.userHighlights.push(...highlightCandidates(result, side, players, round))
  }
  return { winner, loser, result }
}

/** Playing time: this game's plate appearances and outs for everyone who played (all schools). */
export function countAppearances(book: Pick<TournamentBook, 'games'>, schoolId: string, l: Lineup, result: GameResult): void {
  if (book.games) book.games[schoolId] = (book.games[schoolId] ?? 0) + 1
  const roster = [...l.batters, l.ace, ...l.bullpen, ...(l.closer ? [l.closer] : []), ...(l.pinchHitter ? [l.pinchHitter] : [])]
  for (const p of new Set(roster)) {
    const pa = result.batting[p.id]?.pa ?? 0
    const outs = result.pitching[p.id]?.outs ?? 0
    if (pa) p.career.monthPa = (p.career.monthPa ?? 0) + pa
    if (outs) p.career.monthOuts = (p.career.monthOuts ?? 0) + outs
  }
}

const addPoints = (book: TournamentBook, s: School, n: number) => {
  book.points[s.id] = (book.points[s.id] ?? 0) + n
}

/** Give §8 exposure to everyone who started for `e` in tournament `t`. */
function expose(e: Entry, t: TournamentId, n: number) {
  for (const p of [...e.lineup.batters, e.lineup.ace, ...e.lineup.bullpen.slice(0, 2)]) {
    if (inExposureWindow(p, t)) p.career.exposure += n
  }
}

/** Exposure E for the draft (§8): tournament points plus capped highlight count, max 30. */
export function exposureScore(p: Player): number {
  const h = Math.min(EXPOSURE.highlightMax, p.career.highlights) * EXPOSURE.highlightEach
  return Math.min(30, p.career.exposure + h)
}

// ── Weekend league (Apr–May) ────────────────────────────────

export interface LeagueGroup {
  region: Region
  name: string
  schoolIds: string[]
  wins: Record<string, number>
  losses: Record<string, number>
  /** Run differential, first tiebreaker after wins. */
  diff: Record<string, number>
  roundsPlayed: number
}

/** Two groups of 8 per region, snake-seeded by current national rank. */
export function makeLeagueGroups(schools: School[], rankOf: (id: string) => number): LeagueGroup[] {
  const out: LeagueGroup[] = []
  const regions = [...new Set(schools.map((s) => s.region))]
  for (const region of regions) {
    const list = schools.filter((s) => s.region === region).sort((a, b) => rankOf(a.id) - rankOf(b.id))
    const a: string[] = []
    const b: string[] = []
    list.forEach((s, i) => ((i % 4 === 0 || i % 4 === 3) ? a : b).push(s.id))
    for (const [name, ids] of [['A', a], ['B', b]] as const) {
      const zero = () => Object.fromEntries(ids.map((id) => [id, 0]))
      out.push({ region, name: `${region} ${name}조`, schoolIds: ids, wins: zero(), losses: zero(), diff: zero(), roundsPlayed: 0 })
    }
  }
  return out
}

/** Circle-method pairings for round `r` (0-based) of an 8-team round robin. */
export function roundRobinPairs(n: number, r: number): [number, number][] {
  const idx = Array.from({ length: n }, (_, i) => i)
  const rest = idx.slice(1)
  const rot = [...rest.slice(rest.length - (r % rest.length)), ...rest.slice(0, rest.length - (r % rest.length))]
  const order = [0, ...rot]
  const pairs: [number, number][] = []
  for (let i = 0; i < n / 2; i++) pairs.push([order[i], order[n - 1 - i]])
  return pairs
}

/**
 * Order the seven rounds are played in (첫 시즌 보완 1번): closely ranked schools meet first, so the
 * bottom seed opens against the next-weakest and meets the top seed last. Still a full round robin.
 */
export const LEAGUE_ROUND_ORDER = [4, 5, 2, 1, 6, 3, 0] as const

export function playLeagueRounds(rng: Rng, book: TournamentBook, groups: LeagueGroup[], entries: Map<string, Entry>, rounds: number) {
  for (const g of groups) {
    for (let k = 0; k < rounds && g.roundsPlayed < 7; k++, g.roundsPlayed++) {
      for (const [i, j] of roundRobinPairs(8, LEAGUE_ROUND_ORDER[g.roundsPlayed])) {
        const home = entries.get(g.schoolIds[(g.roundsPlayed % 2) ? i : j])!
        const away = entries.get(g.schoolIds[(g.roundsPlayed % 2) ? j : i])!
        const us = home.school.isUser ? home : away
        const { winner, loser, result } = playMatch(
          rng, book, 'league', `주말리그 ${g.roundsPlayed + 1}차전`, home, away, false, `${g.wins[us.school.id]}승 ${g.losses[us.school.id]}패`,
        )
        g.wins[winner.school.id]++
        g.losses[loser.school.id]++
        const margin = Math.abs(result.score.home - result.score.away)
        g.diff[winner.school.id] += margin
        g.diff[loser.school.id] -= margin
        addPoints(book, winner.school, RANK_POINTS.leagueWin)
      }
    }
  }
}

/** Final standings of a group, best first. */
export function standings(g: LeagueGroup): string[] {
  return [...g.schoolIds].sort((a, b) => g.wins[b] - g.wins[a] || g.diff[b] - g.diff[a] || a.localeCompare(b))
}

/** After round 7: group winners get points/exposure; returns top 4 of each group. */
export function finishLeague(book: TournamentBook, groups: LeagueGroup[], entries: Map<string, Entry>): Map<string, string[]> {
  const qualified = new Map<string, string[]>()
  for (const g of groups) {
    const s = standings(g)
    const first = entries.get(s[0])!
    addPoints(book, first.school, RANK_POINTS.leagueGroupWin)
    expose(first, 'league', EXPOSURE.leagueGroupWin)
    qualified.set(g.name, s.slice(0, 4))
  }
  return qualified
}

// ── Knockouts ───────────────────────────────────────────────

export interface KnockoutResult {
  champion: Entry
  runnerUp: Entry
  /** Wins per school id. */
  wins: Record<string, number>
  /** Round each school went out in (0 = first round), champion = number of rounds. */
  reached: Record<string, number>
}

const ROUND_NAMES: Record<number, string[]> = {
  3: ['8강', '4강', '결승'],
  4: ['16강', '8강', '4강', '결승'],
}

/** Single elimination over a bracket given in seeded order (adjacent pairs meet). Higher seed hosts. */
export function knockout(rng: Rng, book: TournamentBook, t: TournamentId, bracket: Entry[], label: string): KnockoutResult {
  const rounds = Math.log2(bracket.length)
  const names = ROUND_NAMES[rounds] ?? []
  const wins: Record<string, number> = {}
  const reached: Record<string, number> = {}
  for (const e of bracket) {
    wins[e.school.id] = 0
    reached[e.school.id] = 0
  }
  let alive = bracket
  let runnerUp = bracket[1]
  for (let r = 0; r < rounds; r++) {
    const next: Entry[] = []
    for (let i = 0; i < alive.length; i += 2) {
      const { winner, loser } = playMatch(rng, book, t, `${label} ${names[r] ?? `${r + 1}회전`}`, alive[i], alive[i + 1], r < rounds - 2)
      wins[winner.school.id]++
      reached[winner.school.id] = r + 1
      next.push(winner)
      if (r === rounds - 1) runnerUp = loser
    }
    alive = next
  }
  return { champion: alive[0], runnerUp, wins, reached }
}

/** Regional qualifier (Jun): A1–B4, B2–A3, B1–A4, A2–B3. Both finalists go to nationals. */
export function playQualifier(rng: Rng, book: TournamentBook, region: Region, groupA: Entry[], groupB: Entry[]): KnockoutResult {
  const bracket = [groupA[0], groupB[3], groupB[1], groupA[2], groupB[0], groupA[3], groupA[1], groupB[2]]
  for (const e of bracket) {
    addPoints(book, e.school, RANK_POINTS.qualifierEntry)
    expose(e, 'qualifier', EXPOSURE.qualifierEntry)
  }
  const res = knockout(rng, book, 'qualifier', bracket, `${region} 예선`)
  for (const [id, w] of Object.entries(res.wins)) {
    const e = bracket.find((x) => x.school.id === id)!
    addPoints(book, e.school, w * RANK_POINTS.qualifierWin)
  }
  return res
}

/** Nationals (Jul): 8 teams, region champions meet another region's runner-up first. */
export function playNational(rng: Rng, book: TournamentBook, champs: Entry[], runnersUp: Entry[]): KnockoutResult {
  const bracket = [champs[0], runnersUp[1], champs[2], runnersUp[3], champs[1], runnersUp[0], champs[3], runnersUp[2]]
  for (const e of bracket) {
    addPoints(book, e.school, RANK_POINTS.nationalEntry)
    expose(e, 'national', EXPOSURE.nationalEntry)
  }
  const res = knockout(rng, book, 'national', bracket, '본선')
  for (const e of bracket) {
    const w = res.wins[e.school.id]
    addPoints(book, e.school, w * RANK_POINTS.nationalWin)
    expose(e, 'national', w * EXPOSURE.nationalWin)
  }
  addPoints(book, res.champion.school, RANK_POINTS.nationalChampion)
  expose(res.champion, 'national', EXPOSURE.nationalChampion)
  return res
}

/** Fall (Oct): 16 teams per region, seeded by national rank (1v16, 8v9, …). 1st/2nd-years only. */
export function playFall(rng: Rng, book: TournamentBook, region: Region, seeded: Entry[]): KnockoutResult {
  const order = [1, 16, 8, 9, 5, 12, 4, 13, 6, 11, 3, 14, 7, 10, 2, 15]
  const bracket = order.map((s) => seeded[s - 1])
  const res = knockout(rng, book, 'fall', bracket, `${region} 가을`)
  for (const e of bracket) addPoints(book, e.school, res.wins[e.school.id] * RANK_POINTS.fallWin)
  addPoints(book, res.champion.school, RANK_POINTS.fallChampion)
  expose(res.champion, 'fall', EXPOSURE.fallChampion)
  return res
}

/** The user's best three lines for a tournament (§6.3). */
export function userHighlights(book: TournamentBook): Highlight[] {
  return pickHighlights(book.userHighlights, 3)
}
