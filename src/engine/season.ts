// One run: 36 months from year-1 March (CLAUDE.md §7). `advanceMonth` is the only way time passes.
// The state is plain JSON (plus Player objects) so it can be saved as-is, RNG state included (§2).

import { monthAt } from './calendar.ts'
import { isLastSummer } from './career.ts'
import { monthlyScenes, type Clue } from './clues.ts'
import { knownTalents, type DiscoveryBook } from './discovery.ts'
import { aiEvaluate, aiKnows } from './talent.ts'
import { tickTraining, trainingMultipliers } from './mastery.ts'
import {
  gameEvidence, newObservation, observe, refreshObservation, type ObservationKind, type ObservationResult, type ObservationState,
} from './observation.ts'
import { MORALE, RANK_POINTS, STARTING_ROSTER, TRANSFER } from './constants.ts'
import {
  checkStandingGoals, chooseGoal, conversionMorale, failGoal, monthlyMorale, reachGoal, tournamentMorale,
} from './morale.ts'
import { addMorale, moraleGrowth } from './personality.ts'
import { projectedRanks, runDraft, scoutsInStands, type DraftPick } from './draft.ts'
import { applyMonthlyGrowth, changePosition } from './growth.ts'
import { currentOverall, currentPotential } from './player.ts'
import { createRng, deriveSeed, shuffle } from './rng.ts'
import {
  aiFreshmen, assignRoles, autoLineup, recordBattery, createSchools, dailyCandidates, existingMembers, fillPositions, laterCandidates, reputationFromRank,
  pickByCurrent, startersOf, type Region, type School,
} from './school.ts'
import { teamStrength } from './strength.ts'
import {
  finishLeague, makeLeagueGroups, playFall, playLeagueRounds, playNational, playQualifier, userHighlights,
  TOURNAMENT_NAME, type Entry, type LeagueGroup, type TournamentBook, type TournamentId,
} from './tournament.ts'
import type { FieldPos, Lineup, Month, Player, Position, SchoolYear, Tactics } from './types.ts'

export const SAVE_VERSION = 3
export const RUN_MONTHS = 36

export interface GameSummary {
  tournament: TournamentId
  round: string
  opponent: string
  score: string
  won: boolean
}

export interface MonthReport {
  runYear: number
  month: Month
  /** One-line results, newest information first. */
  lines: string[]
  games: GameSummary[]
  highlights: string[]
  clues: Clue[]
  /** The user's 3rd-years in September. */
  draft: DraftPick[]
  /** Talent discoveries from this month's games (stage changes, already worded). */
  discoveries: string[]
  /** Tournaments that ended this month and how far the user got (for the `tournament_end` metric, §14). */
  results: { tournament: TournamentId; result: TournamentResult }[]
}

/**
 * Machine-readable tournament outcome. League: qualified / eliminated. Knockouts: the round the user
 * lost in (`round1`…, `semifinal`, `runner_up`) or `champion`; `absent` when the user wasn't entered.
 */
export type TournamentResult =
  | 'qualified' | 'eliminated' | 'absent' | 'champion' | 'runner_up' | 'semifinal' | 'quarterfinal' | 'round16' | 'round1' | 'round2'

export interface GameState {
  version: number
  /** KST date seed of "오늘의 신입생" (§2). */
  dateSeed: number
  runSeed: number
  rngState: number
  /** Months already played (0 = about to play year-1 March). */
  monthIndex: number
  schools: School[]
  /** Freshman candidates waiting for the user's choice (§4.7). Time can't pass while set. */
  freshmanCandidates: Player[] | null
  /** Reputation 0–1 that shaped the pending/last candidates (§4.7). */
  reputation: number
  /** Open transfer window (§7.4): players of other schools who asked to move. null = no window / used. */
  transferOffers: { playerId: string; schoolId: string }[] | null
  /** User's designated ace (§7.1 June). null = auto. */
  aceId: string | null
  /** Players the user fixed as starters at their position (§7.1 April "주전 확정"). */
  pinnedStarters: string[]
  /** User's closer / pinch hitter. null = suggested from discovered talents (강심장 / 클러치). */
  closerId: string | null
  pinchHitterId: string | null
  /** User's batting order by player id. null = recommended order. */
  battingOrder: string[] | null
  /** Game policies (고도화 6단계). */
  tactics: Tactics
  /** 에이스 아끼기: the next-best pitcher starts knockout rounds before the semifinal. */
  saveAce: boolean
  league: LeagueGroup[] | null
  /** Top 4 of each league group, by group name. */
  leagueQualified: Record<string, string[]>
  /** Region → [champion id, runner-up id] of the June qualifier. */
  qualifierFinalists: Partial<Record<Region, [string, string]>>
  points: Record<string, number>
  lastPoints: Record<string, number>
  /** National rank 1–64 by school id. */
  rank: Record<string, number>
  /** The user's drafted/undrafted 3rd-years, every year. */
  draftHistory: DraftPick[]
  /** The user's players who left after the draft (for cards and records). */
  alumni: Player[]
  clues: Clue[]
  reports: MonthReport[]
  /** Best tournament result per run year, e.g. "전국대회 본선 4강". */
  bestResult: Record<number, string>
  /** What the manager knows about hidden talents, by player id (discovery.ts). Truth stays on the player. */
  discovery: DiscoveryBook
  /** This month's observation points and what has been learned besides talents (observation.ts). */
  observation: ObservationState
  finished: boolean
}

const userOf = (schools: School[]) => schools.find((x) => x.isUser)!
export const userSchool = (s: GameState) => userOf(s.schools)

/** Enroll the chosen candidates (exactly STARTING_ROSTER.freshmenPicks of them). */
export function chooseFreshmen(state: GameState, ids: readonly string[]): void {
  const cands = state.freshmanCandidates
  if (!cands) throw new Error('no freshman choice pending')
  const chosen = cands.filter((p) => ids.includes(p.id))
  if (chosen.length !== STARTING_ROSTER.freshmenPicks || new Set(ids).size !== ids.length) {
    throw new Error(`choose exactly ${STARTING_ROSTER.freshmenPicks} freshmen`)
  }
  userSchool(state).players.push(...chosen)
  state.freshmanCandidates = null
  assignGoals(state)
}

/** A new school year: every player of ours picks a goal (morale.ts). Players who arrive later pick one on arrival. */
function assignGoals(state: GameState, only?: Player): void {
  const team = userSchool(state).players
  const starters = startersOf(autoLineup(team.filter((p) => isEligible(state, p))))
  const { runYear } = currentMonth(state)
  for (const p of only ? [only] : team) p.goal = chooseGoal(p, team, starters, runYear)
}

/** Move one of our players (§4.5). The player's wishes matter (morale.ts). */
export function convertPlayer(state: GameState, playerId: string, to: Position): void {
  const p = userSchool(state).players.find((x) => x.id === playerId)
  if (!p || p.position === to) return
  conversionMorale(p, to)
  changePosition(p, to, currentMonth(state).month)
}

/** Talk with a player (면담): spends observation points, lifts morale. Once a month per player. */
export function canTalk(state: GameState, playerId: string): boolean {
  const o = state.observation
  return o.points >= MORALE.talkCost && !o.done.includes(`${playerId}:talk`) && userSchool(state).players.some((p) => p.id === playerId)
}

export function talkTo(state: GameState, playerId: string): void {
  if (!canTalk(state, playerId)) throw new Error('talk not available')
  const p = userSchool(state).players.find((x) => x.id === playerId)!
  state.observation.points -= MORALE.talkCost
  state.observation.done.push(`${playerId}:talk`)
  addMorale(p, MORALE.talkMorale)
}
export const currentMonth = (s: GameState) => monthAt(s.monthIndex)

// ── Transfers (§7.4, v0.1 simple version) ───────────────────

/**
 * Bench players (1st/2nd-years) of other schools who want to move (§7.4): one high ceiling, the rest
 * decoys that look better now. Same lesson as the freshman choice: the visible number misleads.
 */
function makeTransferOffers(state: GameState): { playerId: string; schoolId: string }[] {
  const rng = createRng(deriveSeed(state.runSeed, 2000 + state.monthIndex))
  const bench: { p: Player; s: School }[] = []
  for (const s of state.schools) {
    if (s.isUser) continue
    const starters = startersOf(autoLineup(s.players))
    for (const p of s.players) if (p.schoolYear <= 2 && !starters.has(p.id)) bench.push({ p, s })
  }
  // The high ceiling comes from the less-developed half of the candidates, so it doesn't also look best now.
  const allGems = bench.filter((x) => currentPotential(x.p) >= TRANSFER.gemPotential)
    .sort((a, b) => currentOverall(a.p) - currentOverall(b.p))
  const gems = shuffle(rng, allGems.slice(0, Math.max(1, Math.ceil(allGems.length / 2))))
  const wantPitcher = rng.next() < TRANSFER.gemPitcherShare
  const gem = gems.find((x) => (x.p.position === 'P') === wantPitcher) ?? gems[0]
  // Decoys: lower ceilings that look better than the gem today (fallback: the most developed).
  const decoyPool = bench.filter((x) => currentPotential(x.p) < TRANSFER.decoyMaxPotential)
    .sort((a, b) => currentOverall(b.p) - currentOverall(a.p))
  const better = gem ? decoyPool.filter((x) => currentOverall(x.p) >= currentOverall(gem.p) + TRANSFER.decoyLead) : []
  const decoys = shuffle(rng, better.length >= TRANSFER.decoys ? better : decoyPool.slice(0, TRANSFER.decoys * 3))
    .slice(0, TRANSFER.decoys)
  return shuffle(rng, [...(gem ? [gem] : []), ...decoys]).map((x) => ({ playerId: x.p.id, schoolId: x.s.id }))
}

/** The open window's offers with their players and schools, for the scout screen. */
export function transferOffers(state: GameState): { player: Player; school: School }[] {
  return (state.transferOffers ?? []).flatMap((o) => {
    const school = state.schools.find((s) => s.id === o.schoolId)
    const player = school?.players.find((p) => p.id === o.playerId)
    return player && school ? [{ player, school }] : []
  })
}

/** Take one offered player; closes the window for this month. */
export function acceptTransfer(state: GameState, playerId: string): Player {
  const offer = transferOffers(state).find((o) => o.player.id === playerId)
  if (!offer) throw new Error('no such transfer offer')
  offer.school.players = offer.school.players.filter((p) => p.id !== playerId)
  offer.player.transfer = { from: offer.school.name, monthIndex: state.monthIndex }
  userSchool(state).players.push(offer.player)
  state.transferOffers = null
  assignGoals(state, offer.player)
  return offer.player
}

/** A transfer sits out official games for TRANSFER.ineligibleMonths months (§7.4). */
export const isEligible = (state: GameState, p: Player) =>
  !p.transfer || state.monthIndex >= p.transfer.monthIndex + TRANSFER.ineligibleMonths

/** Month events and decisions (§7.1), for the office screen and "다음 대회까지 넘기기". */
export const MONTH_INFO: Record<Month, { event: string; decision: string | null; tournament: TournamentId | null }> = {
  3: { event: '신입생 입부', decision: '잠재력 확인, 포지션 배치', tournament: null },
  4: { event: '주말리그 개막', decision: '주전 확정', tournament: 'league' },
  5: { event: '주말리그', decision: null, tournament: 'league' },
  6: { event: '전국대회 예선', decision: '에이스 지정, 3학년의 마지막 여름 기용', tournament: 'qualifier' },
  7: { event: '전국대회 본선', decision: null, tournament: 'national' },
  8: { event: '여름 훈련', decision: '훈련 방향', tournament: null },
  9: { event: '프로 드래프트', decision: null, tournament: null },
  10: { event: '가을 대회', decision: '새 에이스 지정', tournament: 'fall' },
  11: { event: '진로 정리', decision: null, tournament: null },
  12: { event: '시즌 결산', decision: null, tournament: null },
  1: { event: '겨울 훈련', decision: null, tournament: null },
  2: { event: '동계훈련', decision: '포지션 전향, 훈련 방향', tournament: null },
}

/** Growth callback used when aging AI rosters at creation (starter growth, no focus). */
const ageGrow = (p: Player, month: Month) => {
  applyMonthlyGrowth(p, { month, starter: true })
}

// ── New game ────────────────────────────────────────────────

export function newGame(dateSeed: number, runSeed: number): GameState {
  const rng = createRng(deriveSeed(runSeed, 0x1))
  const existing = existingMembers(rng)
  const cands = dailyCandidates(dateSeed)
  // Other weak schools are made stronger than the user's best possible picks (64th at start).
  const best = cands.filter((p) => pickByCurrent(cands).includes(p.id))
  const schools = createSchools(runSeed, [...existing, ...best], ageGrow)
  userOf(schools).players = existing
  // Aging AI rosters used the growth function, which logs careers; start everyone clean.
  // Upperclassmen of AI schools have been through earlier yearly evaluations (years 0, -1).
  for (const s of schools) if (!s.isUser) for (const p of s.players) {
    for (let y = 1; y < p.schoolYear; y++) aiEvaluate(p, s.tier, 1 - y)
  }
  for (const s of schools) for (const p of s.players) {
    p.career.monthsStarter = 0
    p.career.monthsBench = 0
    p.career.monthlyGain = []
  }
  const state: GameState = {
    version: SAVE_VERSION,
    dateSeed,
    runSeed,
    rngState: rng.state(),
    monthIndex: 0,
    schools,
    freshmanCandidates: cands,
    reputation: 0,
    transferOffers: null,
    aceId: null,
    pinnedStarters: [],
    closerId: null,
    pinchHitterId: null,
    battingOrder: null,
    tactics: { offense: 'swing', pitching: 'normal' },
    saveAce: false,
    league: null,
    leagueQualified: {},
    qualifierFinalists: {},
    points: {},
    lastPoints: {},
    rank: {},
    draftHistory: [],
    alumni: [],
    clues: [],
    reports: [],
    bestResult: {},
    discovery: {},
    observation: newObservation(0, 1),
    finished: false,
  }
  updateRanks(state)
  return state
}

// ── Lineups ─────────────────────────────────────────────────

export function lineupFor(state: GameState, s: School): Lineup {
  if (!s.isUser) return { ...assignRoles(autoLineup(s.players), s.players, aiKnows), tactics: schoolTactics(s) }
  const eligible = s.players.filter((p) => isEligible(state, p))
  const l = assignRoles(
    autoLineup(eligible, state.aceId ?? undefined, state.pinnedStarters), eligible,
    (p) => knownTalents(state.discovery, p), state.closerId, state.pinchHitterId,
  )
  l.tactics = state.tactics
  if (state.battingOrder) {
    const pos = new Map(state.battingOrder.map((id, i) => [id, i]))
    if (l.batters.every((p) => pos.has(p.id))) l.batters.sort((a, b) => pos.get(a.id)! - pos.get(b.id)!)
  }
  return l
}

/** AI schools play to their color (고도화 6·7단계): 발야구 runs, 수비 야구 bunts, 투수 왕국 lets its starter go long. */
export function schoolTactics(s: School): Tactics {
  switch (s.color) {
    case 'running': return { offense: 'running', pitching: 'normal' }
    case 'defense': return { offense: 'smallBall', pitching: 'normal' }
    case 'pitching': return { offense: 'swing', pitching: 'long' }
    default: return { offense: 'swing', pitching: 'normal' }
  }
}
/** Deep staffs save their ace for the semifinal and final. */
const AI_SAVES_ACE: readonly string[] = ['elite', 'strong']

// ── Ranking (§7.3) ──────────────────────────────────────────

export function updateRanks(state: GameState): void {
  const score = (s: School) => (state.points[s.id] ?? 0) + RANK_POINTS.carryOver * (state.lastPoints[s.id] ?? 0)
  const strength = new Map(state.schools.map((s) => [s.id, teamStrength(autoLineup(s.players)).total]))
  const sorted = [...state.schools].sort((a, b) => score(b) - score(a) || strength.get(b.id)! - strength.get(a.id)!)
  state.rank = Object.fromEntries(sorted.map((s, i) => [s.id, i + 1]))
}

// ── Advance one month ───────────────────────────────────────

/**
 * Look at a player: one of ours, a freshman candidate or a transfer offer (observation.ts).
 * Spends this month's observation points.
 */
export function observePlayer(state: GameState, playerId: string, kind: ObservationKind, testPos?: FieldPos | 'P'): ObservationResult {
  const p = userSchool(state).players.find((x) => x.id === playerId)
    ?? state.freshmanCandidates?.find((x) => x.id === playerId)
    ?? transferOffers(state).find((o) => o.player.id === playerId)?.player
  if (!p) throw new Error('no such player to observe')
  const { runYear, month } = currentMonth(state)
  return observe({ book: state.discovery, obs: state.observation, runSeed: state.runSeed, monthIndex: state.monthIndex, runYear, month }, p, kind, testPos)
}

/**
 * Play one month. `expectedMonthIndex` guards against a double tap playing two months: the call is
 * refused unless the state is still at that month.
 */
export function advanceMonth(state: GameState, expectedMonthIndex?: number): MonthReport {
  if (expectedMonthIndex !== undefined && expectedMonthIndex !== state.monthIndex) throw new Error('month already played')
  if (state.finished) throw new Error('run finished')
  if (state.freshmanCandidates) throw new Error('choose freshmen first')
  const { runYear, month } = currentMonth(state)
  const rng = createRng(state.rngState)
  const user = userSchool(state)
  const report: MonthReport = { runYear, month, lines: [], games: [], highlights: [], clues: [], draft: [], results: [], discoveries: [] }

  // ① Events.
  if (month === 3) report.lines.push(`${runYear}년차 시작: 신입생 ${user.players.filter((p) => p.schoolYear === 1).length}명이 입부했다`)
  for (const s of state.schools) {
    if (!s.isUser || needsFill(s.players)) fillPositions(s.players, month)
  }

  // ② Games.
  const lineups = new Map(state.schools.map((s) => [s.id, lineupFor(state, s)]))
  const entries = new Map<string, Entry>(state.schools.map((s) => [s.id, {
    school: s, lineup: lineups.get(s.id)!, saveAce: s.isUser ? state.saveAce : AI_SAVES_ACE.includes(s.tier),
  }]))
  const book: TournamentBook = { points: state.points, userGames: [], userHighlights: [] }
  const tournament = MONTH_INFO[month].tournament
  if (tournament) playTournamentMonth(state, rng, book, entries, month, runYear, report)
  report.games = book.userGames.map((g) => ({
    tournament: g.tournament,
    round: g.round,
    opponent: g.opponent,
    score: g.home ? `${g.result.score.home}:${g.result.score.away}` : `${g.result.score.away}:${g.result.score.home}`,
    won: g.won,
  }))
  report.highlights = userHighlights(book).map((h) => h.text)
  if (tournament) updateRanks(state)

  // Watching our official games is free evidence for hidden talents (observation.ts).
  const seen = gameEvidence(
    { book: state.discovery, obs: state.observation, runSeed: state.runSeed, monthIndex: state.monthIndex, runYear, month },
    user.players, lineups.get(user.id)!,
    book.userGames.map((g) => ({ events: g.result.events, ourHalf: g.home ? 'home' : 'away' })),
  )
  report.discoveries = seen.map((c) => c.text)

  // Personal goals reached in this month's games (morale.ts).
  const ourStarters = startersOf(lineups.get(user.id)!)
  if (book.userGames.length > 0) {
    for (const p of user.players) {
      const g = p.goal
      if (g?.state !== 'open') continue
      const done = (g.id === 'starter' && ourStarters.has(p.id)) || (g.id === 'nationals' && month === 7)
      if (done) {
        const line = reachGoal(p)
        if (line) report.lines.push(line)
      }
    }
  }
  // The last summer (고도화 5단계): 3rd-years remember whether they played their last national tournament.
  if (isLastSummer(month) && book.userGames.length > 0) {
    for (const p of user.players) {
      if (p.schoolYear !== 3) continue
      const played = ourStarters.has(p.id)
      if (played && p.career.lastSummer !== true && month === 6) addMorale(p, 1)
      p.career.lastSummer = played || p.career.lastSummer === true
    }
  }
  for (const r of report.results) {
    const good = r.result === 'qualified' || r.result === 'champion' || r.result === 'runner_up' || (r.tournament === 'national' && r.result !== 'absent')
    const bad = r.result === 'eliminated' || r.result === 'round1' || r.result === 'round16'
    tournamentMorale(user.players, good, bad)
  }

  // Scouts in the stands before the draft (§8 clue).
  if (month === 6 || month === 7) {
    const proj = projectedRanks(state.schools)
    const watched = user.players
      .filter((p) => p.schoolYear === 3)
      .map((p) => ({ p, n: scoutsInStands(rng, proj.get(p.id) ?? 999) }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)
    for (const { p, n } of watched.slice(0, 2)) report.lines.push(`관중석에 프로 스카우트 ${n}명, ${p.name} 쪽을 지켜봤다`)
  }

  // ③ Growth for every player in the country.
  for (const s of state.schools) {
    const l = lineups.get(s.id)!
    const starters = startersOf(l)
    if (l.closer) starters.add(l.closer.id)
    for (const p of s.players) {
      applyMonthlyGrowth(p, {
        month, starter: starters.has(p.id),
        statMultipliers: s.isUser ? trainingMultipliers(state.discovery, p) : undefined,
        extra: s.isUser ? moraleGrowth(p) : undefined,
      })
      if (s.isUser) {
        const up = tickTraining(state.discovery, p)
        if (up) report.discoveries.push(up.text)
      }
    }
    recordBattery(l)
  }

  monthlyMorale(user.players, { month, monthIndex: state.monthIndex, starters: ourStarters })
  report.lines.push(...checkStandingGoals(user.players))

  // ④ Clues.
  report.clues = monthlyScenes(rng, user.players, runYear, month)
  state.clues.push(...report.clues)
  if (state.clues.length > 120) state.clues.splice(0, state.clues.length - 120)

  // September: draft, then every 3rd-year leaves (§7.2).
  if (month === 9) {
    const picks = runDraft(rng, state.schools)
    const mine = picks.filter((d) => d.schoolId === user.id)
    report.draft = mine
    const summer = bestResultText(state, runYear) ?? undefined
    state.draftHistory.push(...mine.map((d) => ({ ...d, runYear, lastSummer: summer })))
    // The 3rd-years' last goals settle as they leave.
    for (const d of mine) {
      const p = user.players.find((x) => x.id === d.playerId)
      if (!p) continue
      if (p.goal?.id === 'pro' && d.pick !== null) reachGoal(p)
      else failGoal(p)
    }
    const drafted = mine.filter((d) => d.pick !== null)
    report.lines.push(drafted.length > 0
      ? `프로 드래프트: ${drafted.map((d) => `${d.name} ${d.round}라운드`).join(', ')}`
      : '프로 드래프트: 이번에는 지명된 선수가 없다')
    for (const s of state.schools) {
      if (s.isUser) state.alumni.push(...s.players.filter((p) => p.schoolYear === 3))
      s.players = s.players.filter((p) => p.schoolYear !== 3)
    }
    if (state.aceId && !user.players.some((p) => p.id === state.aceId)) state.aceId = null
    state.pinnedStarters = state.pinnedStarters.filter((id) => user.players.some((p) => p.id === id))
    if (state.closerId && !user.players.some((p) => p.id === state.closerId)) state.closerId = null
    if (state.pinchHitterId && !user.players.some((p) => p.id === state.pinchHitterId)) state.pinchHitterId = null
    state.battingOrder = null
  }
  if (month === 11) {
    const gone = state.draftHistory.filter((d) => d.runYear === runYear && d.pick === null)
    if (gone.length > 0) report.lines.push(`진로 정리: ${gone.map((d) => `${d.name} ${d.path ?? '대학 진학'}`).join(', ')}`)
  }
  if (month === 12) report.lines.push(`시즌 결산: 전국 ${state.rank[user.id]}위`)

  state.monthIndex++
  state.finished = state.monthIndex >= RUN_MONTHS
  // Transfer window opens for the coming January / August (§7.4); closes once that month is played.
  state.transferOffers = null
  if (!state.finished && (TRANSFER.windows as readonly number[]).includes(currentMonth(state).month)) {
    state.transferOffers = makeTransferOffers(state)
    if (state.transferOffers.length > 0) report.lines.push(`전학 창구: 다른 학교 선수 ${state.transferOffers.length}명이 전학을 원한다`)
  }
  // End of February: next school year begins. AI freshmen join now; the user's wait for a choice.
  if (month === 2 && !state.finished) {
    for (const p of user.players) failGoal(p)
    // AI schools evaluate their players before the year turns over (§15.3).
    for (const s of state.schools) if (!s.isUser) for (const p of s.players) aiEvaluate(p, s.tier, runYear)
    for (const s of state.schools) {
      for (const p of s.players) p.schoolYear = Math.min(3, p.schoolYear + 1) as SchoolYear
      if (!s.isUser) s.players.push(...aiFreshmen(rng, s))
    }
    state.reputation = reputationFromRank(state.rank[user.id])
    state.freshmanCandidates = laterCandidates(state.runSeed, runYear + 1, state.reputation)
    state.lastPoints = state.points
    state.points = {}
    state.aceId = null
    state.battingOrder = null
  }
  if (!state.finished) refreshObservation(state.observation, state.monthIndex, currentMonth(state).runYear)
  state.rngState = rng.state()
  state.reports.push(report)
  if (state.reports.length > RUN_MONTHS) state.reports.shift()
  return report
}

function needsFill(players: Player[]): boolean {
  const has = (pos: string) => players.some((p) => p.position === pos)
  return players.filter((p) => p.position === 'P').length < 2 || !(['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'] as const).every(has)
}

function setBest(state: GameState, runYear: number, text: string, rank: number) {
  const prev = state.bestResult[runYear]
  const prevRank = prev ? Number(prev.split('|')[0]) : 0
  if (rank >= prevRank) state.bestResult[runYear] = `${rank}|${text}`
}

/** Best result text of a year ("전국대회 본선 4강"), or null. */
export const bestResultText = (state: GameState, runYear: number) => state.bestResult[runYear]?.split('|')[1] ?? null

function playTournamentMonth(
  state: GameState, rng: ReturnType<typeof createRng>, book: TournamentBook, entries: Map<string, Entry>,
  month: Month, runYear: number, report: MonthReport,
) {
  const user = userSchool(state)
  const regions = [...new Set(state.schools.map((s) => s.region))] as Region[]
  const ROUND_LABEL = ['1회전 탈락', '2회전 탈락', '4강', '준우승']

  if (month === 4) {
    state.league = makeLeagueGroups(state.schools, (id) => state.rank[id])
    playLeagueRounds(rng, book, state.league, entries, 4)
    const g = state.league.find((x) => x.schoolIds.includes(user.id))!
    report.lines.push(`주말리그 ${g.wins[user.id]}승 ${g.losses[user.id]}패 (${g.name})`)
  } else if (month === 5 && state.league) {
    playLeagueRounds(rng, book, state.league, entries, 3)
    const q = finishLeague(book, state.league, entries)
    state.leagueQualified = Object.fromEntries(q)
    const g = state.league.find((x) => x.schoolIds.includes(user.id))!
    const place = q.get(g.name)!.indexOf(user.id)
    const record = `${g.wins[user.id]}승 ${g.losses[user.id]}패`
    report.lines.push(place >= 0 ? `주말리그 ${record}, 조 ${place + 1}위로 예선 진출` : `주말리그 ${record}, 예선 진출 실패`)
    setBest(state, runYear, place >= 0 ? '주말리그 통과' : '주말리그 탈락', place >= 0 ? 2 : 1)
    report.results.push({ tournament: 'league', result: place >= 0 ? 'qualified' : 'eliminated' })
  } else if (month === 6) {
    state.qualifierFinalists = {}
    let result: TournamentResult = 'absent'
    for (const region of regions) {
      const groups = Object.entries(state.leagueQualified).filter(([name]) => name.startsWith(region))
      const [a, b] = groups.sort(([x], [y]) => x.localeCompare(y)).map(([, ids]) => ids.map((id) => entries.get(id)!))
      if (!a || !b) continue
      const res = playQualifier(rng, book, region, a, b)
      state.qualifierFinalists[region] = [res.champion.school.id, res.runnerUp.school.id]
      if (res.reached[user.id] !== undefined) {
        const won = res.champion.school.id === user.id
        const final = won || res.runnerUp.school.id === user.id
        report.lines.push(won ? '전국대회 예선 우승, 본선 진출' : final ? '전국대회 예선 준우승, 본선 진출' : `전국대회 예선 ${ROUND_LABEL[res.reached[user.id]]}`)
        setBest(state, runYear, final ? '전국대회 본선 진출' : '전국대회 예선 진출', final ? 4 : 3)
        result = won ? 'champion' : final ? 'runner_up' : (['round1', 'round2', 'semifinal'] as const)[res.reached[user.id]]
      }
    }
    report.results.push({ tournament: 'qualifier', result })
  } else if (month === 7) {
    const champs = regions.map((r) => entries.get(state.qualifierFinalists[r]![0])!)
    const runners = regions.map((r) => entries.get(state.qualifierFinalists[r]![1])!)
    const res = playNational(rng, book, champs, runners)
    report.lines.push(`전국대회 우승: ${res.champion.school.name}`)
    const reached = res.reached[user.id]
    report.results.push({
      tournament: 'national',
      result: reached === undefined ? 'absent' : res.champion.school.id === user.id ? 'champion' : (['quarterfinal', 'semifinal', 'runner_up'] as const)[reached],
    })
    if (res.reached[user.id] !== undefined) {
      const won = res.champion.school.id === user.id
      const text = won ? '전국대회 우승' : `전국대회 본선 ${['8강', '4강', '준우승'][res.reached[user.id]]}`
      report.lines.unshift(text)
      setBest(state, runYear, text, 5 + res.reached[user.id] + (won ? 1 : 0))
    }
  } else if (month === 10) {
    for (const region of regions) {
      const seeded = state.schools
        .filter((s) => s.region === region)
        .sort((a, b) => state.rank[a.id] - state.rank[b.id])
        .map((s) => entries.get(s.id)!)
      const res = playFall(rng, book, region, seeded)
      if (res.reached[user.id] !== undefined) {
        const won = res.champion.school.id === user.id
        report.lines.push(won ? '가을 대회 우승' : `가을 대회 ${['16강', '8강', '4강', '준우승'][res.reached[user.id]]}`)
        report.results.push({
          tournament: 'fall',
          result: won ? 'champion' : (['round16', 'quarterfinal', 'semifinal', 'runner_up'] as const)[res.reached[user.id]],
        })
      }
    }
  }
  if (book.userGames.length === 0 && MONTH_INFO[month].tournament) {
    report.lines.push(`${TOURNAMENT_NAME[MONTH_INFO[month].tournament!]}: 경기 없음`)
  }
}
