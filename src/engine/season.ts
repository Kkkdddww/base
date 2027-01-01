// One run: 36 months from year-1 March (CLAUDE.md §7). `advanceMonth` is the only way time passes.
// The state is plain JSON (plus Player objects) so it can be saved as-is, RNG state included (§2).

import { isRegular, playOf, settlePlayingTime } from './playtime.ts'
import { addGame, addLine, emptyLine, emptyTotals, gameLines, type StatLine, type TeamTotals } from './stats.ts'
import type { TalentId } from './talent.ts'
import { monthAt } from './calendar.ts'
import { isLastSummer } from './career.ts'
import { checkSeasonGoals, type GoalMet } from './seasonGoal.ts'
import { monthlyScenes, monthlySigns, spotSign, transferRumor as rumorFor, type Clue } from './clues.ts'
import { knownTalents, type DiscoveryBook } from './discovery.ts'
import { aiEvaluate, aiKnows } from './talent.ts'
import { tickTraining, trainingMultipliers } from './mastery.ts'
import {
  gameEvidence, newObservation, observe, refreshObservation, type ObservationKind, type ObservationResult, type ObservationState,
} from './observation.ts'
import {
  CARD, FACILITY, LAST_SEASON, MEMO, MORALE, RANK_POINTS, RIVALRY, SLUMP, STARTING_ROSTER, SYSTEMS, TEST, TRANSFER, TUTORIAL, type LeadId,
} from './constants.ts'
import {
  openMonth, rollCondition, rollDesire, shownCard, testResult, wentCold, type Awakening, type ShownCard, type TestPos, type TestResult,
} from './card.ts'
import { leadOf, leadPlayerId, makeLeads } from './leads.ts'
import {
  dropLeavers, judgeGames, judgeOpening, judgeTest, memoTags, openMemo, slotOf, standsLow,
  type Memo, type MemoTag, type OurGame, type Slot, type Verdict,
} from './memo.ts'
import {
  facilityGrowth, facilityStats, fatigueCarry, nextCost, noFacilities, observationBonus, type Facilities, type FacilityId,
} from './facility.ts'
import { simulateGame } from './game.ts'
import type { Dugout, ShowdownNote } from './showdown.ts'
import {
  checkStandingGoals, chooseGoal, conversionMorale, failGoal, monthlyMorale, reachGoal, tournamentMorale,
} from './morale.ts'
import { addMorale, moraleGrowth } from './personality.ts'
import { projectedRanks, runDraft, scoutsInStands, type DraftPick } from './draft.ts'
import { applyMonthlyGrowth, changePosition, recommendedFocus } from './growth.ts'
import { bestOtherPotential, currentOverall, currentPotential, gradeIndex, overallAt, pitcherOverall, potentialGrade } from './player.ts'
import { createRng, deriveSeed, hashString, shuffle } from './rng.ts'
import {
  aiFreshmen, assignRoles, autoLineup, recordBattery, createSchools, dailyCandidates, existingMembers, fillPositions, laterCandidates, reputationFromRank,
  pickByCurrent, startersOf, supportMembers, type Region, type School,
} from './school.ts'
import { teamStrength } from './strength.ts'
import {
  countAppearances, finishLeague, makeLeagueGroups, playFall, playLeagueRounds, playNational, playQualifier, userHighlights,
  TOURNAMENT_NAME, type Entry, type LeagueGroup, type TournamentBook, type TournamentId,
} from './tournament.ts'
import type { FieldPos, Lineup, Month, Player, Position, SchoolYear, Stat, Tactics } from './types.ts'

export const SAVE_VERSION = 6
export const RUN_MONTHS = 36

export interface GameSummary {
  tournament: TournamentId | 'rivalry'
  round: string
  opponent: string
  score: string
  won: boolean
  /** 승부처: what was decided in it, and how it went. */
  showdowns?: ShowdownNote[]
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
  /** 월간 결산 numbers (missing in reports made before it existed). */
  summary?: MonthSummary
  /** Season goals met this month, or by an 각성 as the next one opened (seasonGoal.ts). */
  goalsMet?: GoalMet[]
  /** 각성 at the start of the month that follows (card.ts). */
  awakenings?: Awakening[]
  /** 슬럼프 that begins there. */
  slump?: string | null
  /** 감독 메모 judged this month or as the next one opened (memo.ts). */
  memos?: Verdict[]
}

/** One 포지션 테스트 and what it said. */
export interface PositionTest {
  playerId: string
  pos: TestPos
  result: TestResult
  monthIndex: number
}

/** What the month report screen shows besides the lines (월간 결산). */
export interface MonthSummary {
  rankBefore: number
  rankAfter: number
  /** Where our team strength ranks nationally right now (the "expected" rank). */
  strengthRank: number
  /** Our official games this month (rivalry included); null = no games. */
  team: TeamTotals | null
  /** Every official game in the country this month, summed over teams; divide by games. */
  national: TeamTotals | null
  /** Our players' lines this month (only those who played). */
  lines: { id: string; line: StatLine }[]
  /** Growth this month, biggest first (top 6): total gain, the two biggest stats, how he trained. */
  growth: { id: string; gain: number; top: [Stat, number][]; focus: Stat[]; drill: TalentId | null }[]
  /** Our team strength before and after this month. */
  strengthBefore?: number
  strengthAfter?: number
}

/**
 * Machine-readable tournament outcome. League: qualified / eliminated. Knockouts: the round the user
 * lost in (`round1`…, `semifinal`, `runner_up`) or `champion`; `absent` when the user wasn't entered.
 */
export type TournamentResult =
  | 'qualified' | 'eliminated' | 'absent' | 'champion' | 'runner_up' | 'semifinal' | 'quarterfinal' | 'round16' | 'round1'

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
  transferOffers: TransferOffer[] | null
  /** User's designated ace (§7.1 June). null = auto. */
  aceId: string | null
  /** Players the user fixed as starters at their position (§7.1 April "주전 확정"). */
  pinnedStarters: string[]
  /** User's closer / pinch hitter. null = suggested from discovered talents (강심장 / 클러치). */
  closerId: string | null
  pinchHitterId: string | null
  /** User's batting order by player id. null = recommended order. */
  battingOrder: string[] | null
  /** User's designated hitter. null = best remaining hitter. */
  dhId: string | null
  /** User's 필승조 (up to ROLES.setupSize relievers, in order). Empty = validated bullpen. */
  setupIds: string[]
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
  /** The conversion tutorial player (§4.7), for the first month's to-do card. */
  tutorialId?: string | null
  reports: MonthReport[]
  /** Best tournament result per run year, e.g. "전국대회 본선 4강". */
  bestResult: Record<number, string>
  /** Season goals met: `${runYear}:${id}` → month (seasonGoal.ts). */
  seasonGoalsDone?: Record<string, number>
  /** Our team strength at the end of last month (for the month report's growth line). */
  lastStrength?: number
  /** 명예점수 of this run. */
  honor: number
  /** 눈 게이지, 0 to EYE.gaugeFull. */
  eye: number
  /** 감독 메모, oldest first (memo.ts). */
  memos: Memo[]
  /** 포지션 테스트, oldest first. */
  tests: PositionTest[]
  /** What the manager knows about hidden talents, by player id (discovery.ts). Truth stays on the player. */
  discovery: DiscoveryBook
  /** This month's observation points and what has been learned besides talents (observation.ts). */
  observation: ObservationState
  /** School facilities and the budget to build them (고도화 7단계). */
  facilities: Facilities
  budget: number
  /** Regional rival (고도화 7단계) and our record against it, every game counted. */
  rivalId: string
  rivalRecord: { w: number; l: number }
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
  for (const p of chosen) joinTeam(state, p)
  assignGoals(state)
}

/** A player's first card with us: 간절함 and, after the first month of a run, this month's condition. */
function joinTeam(state: GameState, p: Player): void {
  const l = lineupFor(state, userSchool(state))
  p.desire = rollDesire(state.runSeed, p, !startersOf(l).has(p.id))
  if (state.monthIndex > 0) p.condition = rollCondition(state.runSeed, state.monthIndex, p)
}

/** A new school year: every player of ours picks a goal (morale.ts). Players who arrive later pick one on arrival. */
function assignGoals(state: GameState, only?: Player): void {
  if (!SYSTEMS.morale) return
  const team = userSchool(state).players
  const starters = startersOf(autoLineup(team.filter((p) => isEligible(state, p))))
  const { runYear } = currentMonth(state)
  for (const p of only ? [only] : team) p.goal = chooseGoal(p, team, starters, runYear)
}

/** Move one of our players (§4.5). The player's wishes matter (morale.ts). */
export function convertPlayer(state: GameState, playerId: string, to: Position): void {
  const p = userSchool(state).players.find((x) => x.id === playerId)
  if (!p || p.position === to) return
  if (SYSTEMS.morale) conversionMorale(p, to)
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
export type TransferKind = 'gem' | 'trap' | 'ready'
export interface TransferOffer { playerId: string; schoolId: string; kind?: TransferKind; rumor?: string }

function makeTransferOffers(state: GameState): TransferOffer[] {
  const rng = createRng(deriveSeed(state.runSeed, 2000 + state.monthIndex))
  const bench: { p: Player; s: School }[] = []
  for (const s of state.schools) {
    if (s.isUser) continue
    const starters = startersOf(autoLineup(s.players))
    for (const p of s.players) if (p.schoolYear <= 2 && !starters.has(p.id)) bench.push({ p, s })
  }
  const works = (p: Player) => p.effort >= TRANSFER.gemEffortMin && p.mental >= TRANSFER.trapMentalBelow
  const stalls = (p: Player) => p.effort <= TRANSFER.trapEffortMax
    || (p.mental < TRANSFER.trapMentalBelow && p.effort <= TRANSFER.trapWeakMentalEffortMax)
  const readyPool = bench.filter((x) => currentPotential(x.p) < TRANSFER.decoyMaxPotential)
    .sort((a, b) => currentOverall(b.p) - currentOverall(a.p))
  const readyTop = readyPool.length ? currentOverall(readyPool[0].p) : 100
  // High ceilings come from the less-developed half, so they don't also look best now.
  const ceilings = (min: number, half: boolean) => {
    const all = bench.filter((x) => currentPotential(x.p) >= min).sort((a, b) => currentOverall(a.p) - currentOverall(b.p))
    return half ? all.slice(0, Math.max(1, Math.ceil(all.length / 2))) : all
  }
  const findIn = (test: (p: Player) => boolean) => {
    // First try ceilings that look worse today than the best 즉시 전력, so the visible number misleads.
    const tiers = [[TRANSFER.gemPotential, true, true], [TRANSFER.gemPotential, true, false], [TRANSFER.gemPotential, false, false], [TRANSFER.gemPotentialFallback, false, false]] as const
    for (const [min, half, behind] of tiers) {
      const pool = shuffle(rng, ceilings(min, half).filter((x) => test(x.p) && (!behind || currentOverall(x.p) <= readyTop - TRANSFER.decoyLead)))
      if (pool.length) return pool
    }
    return []
  }
  const gems = findIn(works)
  const wantPitcher = rng.next() < TRANSFER.gemPitcherShare
  const gem = gems.find((x) => (x.p.position === 'P') === wantPitcher) ?? gems[0]
  const trap = findIn(stalls).find((x) => x !== gem)
  // 즉시 전력: a lower ceiling that looks better than both high ceilings today (fallback: the most developed).
  const highNow = Math.max(...[gem, trap].filter(Boolean).map((x) => currentOverall(x!.p)), 0)
  const better = readyPool.filter((x) => currentOverall(x.p) >= highNow + TRANSFER.decoyLead)
  const ready = shuffle(rng, better.length ? better : readyPool.slice(0, 3))[0]
  const picked: { x: { p: Player; s: School }; kind: TransferKind }[] = []
  if (gem) picked.push({ x: gem, kind: 'gem' })
  if (trap) picked.push({ x: trap, kind: 'trap' })
  if (ready) picked.push({ x: ready, kind: 'ready' })
  return shuffle(rng, picked).map(({ x, kind }) => ({ playerId: x.p.id, schoolId: x.s.id, kind, rumor: rumorFor(createRng(hashString(`rumor:${state.runSeed}:${state.monthIndex}:${x.p.id}`)), x.p) }))
}

/** The open window's offers with their players and schools, for the scout screen. */
export function transferOffers(state: GameState): { player: Player; school: School; kind?: TransferKind; rumor?: string }[] {
  return (state.transferOffers ?? []).flatMap((o) => {
    const school = state.schools.find((s) => s.id === o.schoolId)
    const player = school?.players.find((p) => p.id === o.playerId)
    return player && school ? [{ player, school, kind: o.kind, rumor: o.rumor }] : []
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
  joinTeam(state, offer.player)
  assignGoals(state, offer.player)
  return offer.player
}

/** A transfer sits out official games for TRANSFER.ineligibleMonths months (§7.4). */
export const isEligible = (state: GameState, p: Player) =>
  !p.transfer || state.monthIndex >= p.transfer.monthIndex + TRANSFER.ineligibleMonths

/** Month events and decisions (§7.1), for the office screen and "다음 대회까지 넘기기". */
export const MONTH_INFO: Record<Month, { event: string; decision: string | null; tournament: TournamentId | null }> = {
  3: { event: '신입생 입부', decision: '신입생 선택', tournament: null },
  4: { event: '주말리그 개막', decision: '주전 확정', tournament: 'league' },
  5: { event: '주말리그', decision: null, tournament: 'league' },
  6: { event: '전국대회 예선', decision: '에이스 지정, 3학년의 마지막 여름 기용', tournament: 'qualifier' },
  7: { event: '전국대회 본선', decision: null, tournament: 'national' },
  8: { event: '여름 훈련', decision: null, tournament: null },
  9: { event: '프로 드래프트', decision: null, tournament: null },
  10: { event: '가을 대회', decision: '새 에이스 지정', tournament: 'fall' },
  11: { event: '진로 정리', decision: null, tournament: null },
  12: { event: '시즌 결산', decision: null, tournament: null },
  1: { event: '겨울 훈련', decision: null, tournament: null },
  2: { event: '동계훈련', decision: '포지션 전향', tournament: null },
}

/** Whether our school is in this month's tournament (June needs the league, July the qualifier). */
export function playsThisMonth(state: GameState): boolean {
  const { month } = currentMonth(state)
  const id = userSchool(state).id
  if (month === 6) return Object.values(state.leagueQualified).some((ids) => ids.includes(id))
  if (month === 7) return Object.values(state.qualifierFinalists).some((pair) => pair?.includes(id))
  return MONTH_INFO[month].tournament !== null
}

/** Growth callback used when aging AI rosters at creation (starter growth, no focus). */
const ageGrow = (p: Player, month: Month) => {
  applyMonthlyGrowth(p, { month, starter: true })
}

// ── New game ────────────────────────────────────────────────

/**
 * The conversion tutorial player (§4.7) gets a March scene that points at the better group in
 * behavior only. His other-group potentials stay locked until the manager looks (observation or ad).
 */
function tutorialHint(existing: Player[], runSeed: number): Clue[] {
  const gap = (p: Player) => gradeIndex(potentialGrade(currentPotential(p))) - gradeIndex(potentialGrade(bestOtherPotential(p).value))
  const p = existing.find((x) => x.schoolYear === 2 && x.position !== 'P' && gap(x) >= 2)
  const sign = p && spotSign(p, 1, 3, createRng(hashString(`sign:${runSeed}`)))
  return sign ? [sign] : []
}

export function newGame(dateSeed: number, runSeed: number): GameState {
  const rng = createRng(deriveSeed(runSeed, 0x1))
  const existing = existingMembers(rng)
  const cands = dailyCandidates(dateSeed)
  // Other weak schools are made stronger than the user's best possible picks (64th at start).
  const best = cands.filter((p) => pickByCurrent(cands).includes(p.id))
  const schools = createSchools(runSeed, [...existing, ...best], ageGrow)
  // v2.3: our 20 = the five leads + 8 members + 7 freshmen (from a seed of their own).
  const members = supportMembers(createRng(deriveSeed(runSeed, 0x20)))
  userOf(schools).players = [...makeLeads(), ...members]
  const hint = tutorialHint(members, runSeed)
  const rivalId = pickRival(schools)
  markScoutingSchools(schools, runSeed, rivalId)
  // Aging AI rosters used the growth function, which logs careers; start everyone clean.
  // Upperclassmen of AI schools have been through earlier yearly evaluations (years 0, -1).
  for (const s of schools) if (!s.isUser) for (const p of s.players) {
    for (let y = 1; y < p.schoolYear; y++) aiEvaluate(p, s.tier, 1 - y, s.scouting ? RIVALRY.scoutingBonus : 0)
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
    dhId: null,
    setupIds: [],
    tactics: { offense: 'swing', pitching: 'normal' },
    saveAce: false,
    league: null,
    leagueQualified: {},
    qualifierFinalists: {},
    points: {},
    lastPoints: lastSeasonPoints(schools),
    rank: {},
    draftHistory: [],
    alumni: [],
    clues: hint,
    tutorialId: hint[0]?.playerId ?? null,
    reports: [],
    bestResult: {},
    honor: 0,
    eye: 0,
    memos: [],
    tests: [],
    discovery: {},
    observation: newObservation(0, 1),
    facilities: noFacilities(),
    budget: 0,
    rivalId,
    rivalRecord: { w: 0, l: 0 },
    finished: false,
  }
  updateRanks(state)
  for (const p of members) joinTeam(state, p)
  return state
}

/** The first run picks up where the tutorial ended: 송태오 is our catcher (March was his adaptation), 백도현 wears the first memo. */
export function afterTutorial(state: GameState): void {
  const lead = (id: LeadId) => userSchool(state).players.find((p) => p.id === leadPlayerId(id))!
  const baek = lead('baek')
  convertPlayer(state, leadPlayerId('song'), 'C')
  lead('song').adaptation = null
  baek.desire = (baek.desire ?? 0) + TUTORIAL.desire
  state.honor += TUTORIAL.honor
  state.eye += TUTORIAL.eye
  state.memos.push({ playerId: baek.id, tag: 'awaken', monthIndex: state.monthIndex, at: cardOf(state, baek).label, state: 'open' })
  state.tests.push({ playerId: leadPlayerId('song'), pos: 'C', result: 'rise', monthIndex: -1 })
}

// ── 감독 메모 · 포지션 테스트 (v2.3) ─────────────────────────

const usedNow = (state: GameState, xs: readonly { monthIndex: number }[]) => xs.filter((x) => x.monthIndex === state.monthIndex).length

/** What is left of this month's tests. A right [숨은 재능] guess gives one more. */
export function testSlot(state: GameState): Slot {
  const extra = state.memos.filter((m) => m.tag === 'talent' && m.state === 'hit' && m.judged === state.monthIndex).length
  return slotOf(usedNow(state, state.tests), TEST.free + extra, TEST.ad)
}
export const memoSlot = (state: GameState): Slot => slotOf(usedNow(state, state.memos), MEMO.free, MEMO.ad)

/** Whether the manager has seen him there: his own position, one he came from, or a tested one. */
export const spotKnown = (state: GameState, p: Player, pos: TestPos) =>
  p.position === pos || p.conversions.some((c) => c.from === pos) || state.tests.some((t) => t.playerId === p.id && t.pos === pos)

/** How his card reads in another place this month. */
export const cardAt = (state: GameState, p: Player, pos: TestPos): ShownCard =>
  shownCard(p, { month: currentMonth(state).month, cleanup: false }, overallAt(p, pos))

/** Stand one of ours in another position for a day: how it compares, and the guess it settles. */
export function testPosition(state: GameState, playerId: string, pos: TestPos): { result: TestResult; verdict: Verdict | null } {
  const p = userSchool(state).players.find((x) => x.id === playerId)
  if (!p || spotKnown(state, p, pos) || !testSlot(state)) throw new Error('test not available')
  const result = testResult(p, pos)
  state.tests.push({ playerId, pos, result, monthIndex: state.monthIndex })
  return { result, verdict: result === 'rise' ? judgeTest(state, p, pos, cardAt(state, p, pos).label) : null }
}

/** The tags that can go on his card now (none while one is open). */
export function memoChoices(state: GameState, p: Player): MemoTag[] {
  if (openMemo(state.memos, p.id)) return []
  const l = lineupFor(state, userSchool(state))
  return memoTags(p, {
    monthIndex: state.monthIndex,
    games: playsThisMonth(state) && isEligible(state, p),
    starts: l.ace.id === p.id || l.batters.some((x) => x.id === p.id),
    low: standsLow(p, cardOf(state, p, l.batters[CARD.cleanupSlot]?.id)),
    tested: state.tests.filter((t) => t.playerId === p.id).length,
  })
}

export function pinMemo(state: GameState, playerId: string, tag: MemoTag): void {
  const p = userSchool(state).players.find((x) => x.id === playerId)
  if (!p || !memoSlot(state) || !memoChoices(state, p).includes(tag)) throw new Error('memo not available')
  state.memos.push({ playerId, tag, monthIndex: state.monthIndex, at: cardOf(state, p).label, state: 'open' })
}

/** Last season's points, so the run opens with us 64th ("지난해 성적") whoever is on the team now. */
function lastSeasonPoints(schools: School[]): Record<string, number> {
  return Object.fromEntries(schools.filter((s) => !s.isUser).map((s) =>
    [s.id, Math.max(LAST_SEASON.min, Math.round(teamStrength(autoLineup(s.players)).total - LAST_SEASON.strengthFrom))]))
}

// ── Lineups ─────────────────────────────────────────────────

/** Our recommended order bats the [부담] lead 4th; the manager can move him out of it. */
function seatCleanup(batters: Player[]): void {
  const at = batters.findIndex((p) => leadOf(p)?.trait === '부담')
  const four = CARD.cleanupSlot
  if (at >= 0 && at !== four && batters[four]) [batters[at], batters[four]] = [batters[four], batters[at]]
}

/** Who bats 4th for us right now. */
export const cleanupId = (state: GameState): string | undefined => lineupFor(state, userSchool(state)).batters[CARD.cleanupSlot]?.id

/** The card of one of our players as it looks this month (card.ts). */
export function cardOf(state: GameState, p: Player, cleanup = cleanupId(state)): ShownCard {
  return shownCard(p, { month: currentMonth(state).month, cleanup: p.id === cleanup })
}

export function lineupFor(state: GameState, s: School): Lineup {
  if (!s.isUser) {
    const l = assignRoles(autoLineup(s.players), s.players, aiKnows)
    return { ...l, tactics: schoolTactics(s, l) }
  }
  const eligible = s.players.filter((p) => isEligible(state, p))
  const l = assignRoles(
    autoLineup(eligible, state.aceId ?? undefined, state.pinnedStarters, state.dhId), eligible,
    (p) => knownTalents(state.discovery, p), state.closerId, state.pinchHitterId,
  )
  l.tactics = state.tactics
  const setup = state.setupIds.map((id) => l.bullpen.find((p) => p.id === id)).filter((p): p is Player => !!p)
  if (setup.length) l.setup = setup
  const pos = new Map((state.battingOrder ?? []).map((id, i) => [id, i]))
  if (l.batters.every((p) => pos.has(p.id))) l.batters.sort((a, b) => pos.get(a.id)! - pos.get(b.id)!)
  else seatCleanup(l.batters)
  return l
}

/** Ours who can play but are not in the lineup. */
function benchOf(state: GameState, l: Lineup): Player[] {
  const on = new Set([...l.batters, l.ace, ...l.bullpen, ...(l.closer ? [l.closer] : []), ...(l.pinchHitter ? [l.pinchHitter] : [])].map((p) => p.id))
  return userSchool(state).players.filter((p) => isEligible(state, p) && !on.has(p.id))
}

/** The rival: the strongest 강호 of our region (a school a step above, never a 명문). */
function pickRival(schools: School[]): string {
  const user = userOf(schools)
  const local = schools.filter((s) => !s.isUser && s.region === user.region)
  const pool = local.filter((s) => s.tier === 'strong')
  const strength = (s: School) => teamStrength(autoLineup(s.players)).total
  return [...(pool.length ? pool : local)].sort((a, b) => strength(b) - strength(a))[0].id
}

/** One 발굴형 school per region, by a seeded pick (not the main RNG). */
function markScoutingSchools(schools: School[], runSeed: number, rivalId: string): void {
  for (const region of new Set(schools.map((s) => s.region))) {
    const pool = schools.filter((s) => s.region === region && !s.isUser && s.id !== rivalId)
    pool[hashString(`scouting:${runSeed}:${region}`) % pool.length].scouting = true
  }
}

/** Build the next level of a facility with the budget. */
export function buildFacility(state: GameState, id: FacilityId): void {
  const cost = nextCost(state.facilities, id)
  if (cost === null || state.budget < cost) throw new Error('cannot build')
  state.budget -= cost
  state.facilities[id]++
  // The analysis room helps this month already.
  if (id === 'analysis') state.observation.points += FACILITY.analysis
}

/**
 * AI schools play to their color (고도화 6·7단계) when their players suit it: 발야구 runs if the
 * lineup is quick, 수비 야구 bunts, 투수 왕국 lets a clearly better ace go long. AI schools never
 * save the ace (measured: it only cost the strong schools early rounds).
 */
export function schoolTactics(s: School, l: Lineup): Tactics {
  const speed = l.batters.reduce((a, p) => a + p.bat.speed.cur, 0) / Math.max(1, l.batters.length)
  const pen = l.bullpen.slice(0, 2)
  const penAvg = pen.reduce((a, p) => a + pitcherOverall(p), 0) / Math.max(1, pen.length)
  switch (s.color) {
    case 'running': return { offense: speed >= AI_TACTICS.runningSpeed ? 'running' : 'swing', pitching: 'normal' }
    case 'defense': return { offense: 'smallBall', pitching: 'normal' }
    case 'pitching': return { offense: 'swing', pitching: pitcherOverall(l.ace) >= penAvg + AI_TACTICS.longLead ? 'long' : 'normal' }
    default: return { offense: 'swing', pitching: 'normal' }
  }
}
const AI_TACTICS = { runningSpeed: 55, longLead: 5 } as const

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
 * refused unless the state is still at that month. `dugout` decides our showdowns; without one, every
 * game is the plain simulation.
 */
export function advanceMonth(state: GameState, expectedMonthIndex?: number, dugout?: Dugout): MonthReport {
  if (expectedMonthIndex !== undefined && expectedMonthIndex !== state.monthIndex) throw new Error('month already played')
  if (state.finished) throw new Error('run finished')
  if (state.freshmanCandidates) throw new Error('choose freshmen first')
  const { runYear, month } = currentMonth(state)
  const rng = createRng(state.rngState)
  const user = userSchool(state)
  const report: MonthReport = { runYear, month, lines: [], games: [], highlights: [], clues: [], draft: [], results: [], discoveries: [] }
  // What the cards said when the button was pressed.
  const cleanup = cleanupId(state)
  for (const p of user.players) p.lastGrade = cardOf(state, p, cleanup).grade

  // ① Events.
  if (month === 3) report.lines.push(`${runYear}년차 시작: 신입생 ${STARTING_ROSTER.freshmenPicks}명이 입부했다`)
  for (const s of state.schools) {
    if (!s.isUser || needsFill(s.players)) fillPositions(s.players, month)
  }

  // ② Games.
  const lineups = new Map(state.schools.map((s) => [s.id, lineupFor(state, s)]))
  const entries = new Map<string, Entry>(state.schools.map((s) => [s.id, {
    school: s, lineup: lineups.get(s.id)!, saveAce: s.isUser && state.saveAce,
    ...(s.isUser ? { fatigueCarry: fatigueCarry(state.facilities), bench: benchOf(state, lineups.get(s.id)!) } : {}),
  }]))
  const pointsBefore = state.points[user.id] ?? 0
  const book: TournamentBook = {
    points: state.points, userGames: [], userHighlights: [], league: emptyTotals(), games: {},
    ...(dugout ? { showdowns: { dugout, seed: `${state.runSeed}:${state.monthIndex}`, month } } : {}),
  }
  const rankBefore = state.rank[user.id] ?? 64
  const tournament = MONTH_INFO[month].tournament
  if (tournament) playTournamentMonth(state, rng, book, entries, month, runYear, report)
  report.games = book.userGames.map((g) => ({
    tournament: g.tournament,
    round: g.round,
    opponent: g.opponent,
    score: g.home ? `${g.result.score.home}:${g.result.score.away}` : `${g.result.score.away}:${g.result.score.home}`,
    won: g.won,
    ...(g.showdowns ? { showdowns: g.showdowns } : {}),
  }))
  report.highlights = userHighlights(book).map((h) => h.text)
  if (tournament) updateRanks(state)
  // Budget: a little every month, more for results (고도화 7단계).
  state.budget += FACILITY.monthlyIncome + FACILITY.perRankPoint * ((state.points[user.id] ?? 0) - pointsBefore)
  // Rival games (official ones this month, and the November 정기전).
  const rival = SYSTEMS.rival ? state.schools.find((x) => x.id === state.rivalId) : undefined
  const played = [...book.userGames]
  if (rival) {
    const vsRival = book.userGames.filter((g) => g.opponent === rival.name)
    if (month === 11) {
      const r = simulateGame(createRng(deriveSeed(state.runSeed, 3000 + state.monthIndex)), lineups.get(user.id)!, lineups.get(rival.id)!, { official: true })
      vsRival.push({ tournament: 'league', round: '정기전', opponent: rival.name, home: true, result: r, won: r.winner === 'home' })
      played.push(vsRival.at(-1)!)
      countAppearances(book, user.id, lineups.get(user.id)!, r)
      countAppearances(book, rival.id, lineups.get(rival.id)!, r)
      report.games.push({ tournament: 'rivalry', round: '라이벌 정기전', opponent: rival.name, score: `${r.score.home}:${r.score.away}`, won: r.winner === 'home' })
    }
    for (const g of vsRival) {
      if (g.won) state.rivalRecord.w++
      else state.rivalRecord.l++
    }
    if (vsRival.some((g) => g.won)) {
      for (const p of user.players) addMorale(p, 1)
      report.lines.push(`라이벌 ${rival.name}를 꺾었다 (통산 ${state.rivalRecord.w}승 ${state.rivalRecord.l}패)`)
    } else if (vsRival.length > 0) {
      tournamentMorale(user.players, false, true)
      report.lines.push(`라이벌 ${rival.name}에게 졌다 (통산 ${state.rivalRecord.w}승 ${state.rivalRecord.l}패)`)
    }
  }

  // Playing time from the official games just played (months without games keep the last value).
  for (const x of state.schools) settlePlayingTime(x.players, book.games![x.id] ?? 0)
  const playedThisMonth = (book.games![user.id] ?? 0) > 0

  // Records (선수 기록): this month's lines, added to each player's year.
  const team = emptyTotals()
  const monthLines: Record<string, StatLine> = {}
  const ourGames: OurGame[] = []
  for (const g of played) {
    const side = g.home ? 'home' : 'away'
    addGame(team, g.result, side)
    const lines = gameLines(g.result, side)
    ourGames.push({ lines, won: g.won, showdowns: g.showdowns?.length ?? 0 })
    for (const [id, l] of Object.entries(lines)) addLine(monthLines[id] ??= emptyLine(), l)
  }
  for (const p of user.players) {
    const l = monthLines[p.id]
    if (l) addLine((p.stats ??= {})[runYear] ??= emptyLine(), l)
  }

  const verdicts = judgeGames(state, user.players, ourGames, (p) => cardOf(state, p, cleanup))

  // Watching our official games is free evidence for hidden talents (observation.ts).
  const seen = gameEvidence(
    { book: state.discovery, obs: state.observation, runSeed: state.runSeed, monthIndex: state.monthIndex, runYear, month },
    user.players, lineups.get(user.id)!,
    book.userGames.map((g) => ({ events: g.result.events, ourHalf: g.home ? 'home' : 'away' })),
  )
  report.discoveries = seen.map((c) => c.text)

  // Personal goals reached in this month's games (morale.ts).
  const ourStarters = new Set(user.players.filter(isRegular).map((p) => p.id))
  if (playedThisMonth) {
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
  if (isLastSummer(month) && playedThisMonth) {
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
  const growth: MonthSummary['growth'] = []
  for (const s of state.schools) {
    const l = lineups.get(s.id)!
    for (const p of s.players) {
      const play = playOf(p)
      // 개선 4: the recommended focus is applied by default; the manager can take it over per player.
      if (s.isUser && !p.manualFocus) p.focus = recommendedFocus(p)
      const gains = applyMonthlyGrowth(p, {
        month, starter: isRegular(p), play,
        statMultipliers: s.isUser ? trainingMultipliers(state.discovery, p) : undefined,
        extra: s.isUser ? moraleGrowth(p) * facilityGrowth(state.facilities, month, play) * (p.slump === undefined ? 1 : SLUMP.growth) : undefined,
        statExtra: s.isUser ? facilityStats(state.facilities) : undefined,
      })
      if (s.isUser) {
        const up = tickTraining(state.discovery, p)
        if (up) report.discoveries.push(up.text)
        const list = Object.entries(gains) as [Stat, number][]
        growth.push({
          id: p.id,
          gain: list.reduce((a, [, v]) => a + v, 0),
          top: list.sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => [k, Math.round(v * 10) / 10]),
          focus: [...p.focus],
          drill: p.talents?.find((t) => t.train)?.id ?? null,
        })
      }
    }
    recordBattery(l)
  }

  const strength = (x: School) => teamStrength(lineups.get(x.id)!).total
  const ours = strength(user)
  report.summary = {
    rankBefore,
    rankAfter: state.rank[user.id] ?? rankBefore,
    strengthRank: 1 + state.schools.filter((x) => x !== user && strength(x) > ours).length,
    team: played.length > 0 ? team : null,
    national: tournament && book.league!.games > 0 ? book.league! : null,
    lines: Object.entries(monthLines).filter(([id]) => user.players.some((p) => p.id === id)).map(([id, line]) => ({ id, line })),
    growth: growth.sort((a, b) => b.gain - a.gain).slice(0, 6).map((x) => ({ ...x, gain: Math.round(x.gain * 10) / 10 })),
    strengthBefore: state.lastStrength ?? ours,
    strengthAfter: ours,
  }
  state.lastStrength = ours
  report.goalsMet = checkSeasonGoals(state, runYear)

  if (SYSTEMS.morale) {
    monthlyMorale(user.players, { month, monthIndex: state.monthIndex, starters: ourStarters })
    report.lines.push(...checkStandingGoals(user.players))
  }

  // ④ Clues.
  const found = (p: Player) => state.tests.some((t) => t.playerId === p.id && t.result === 'rise')
  report.clues = [...monthlySigns(user.players, { runSeed: state.runSeed, monthIndex: state.monthIndex, runYear, month }, found), ...monthlyScenes(rng, user.players, runYear, month)]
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
    if (state.dhId && !user.players.some((p) => p.id === state.dhId)) state.dhId = null
    state.setupIds = state.setupIds.filter((id) => user.players.some((p) => p.id === id))
    state.battingOrder = null
    state.memos = dropLeavers(state.memos, user.players)
  }
  if (month === 11) {
    const gone = state.draftHistory.filter((d) => d.runYear === runYear && d.pick === null)
    if (gone.length > 0) report.lines.push(`진로 정리: ${gone.map((d) => `${d.name} ${d.path ?? '대학 진학'}`).join(', ')}`)
  }
  if (month === 12 && rival && state.rank[user.id] < state.rank[rival.id]) {
    rival.quality += RIVALRY.qualityBump
    report.lines.push(`라이벌 ${rival.name}보다 높은 순위로 마쳤다. ${rival.name}가 이를 갈며 선수 모집에 나섰다`)
  }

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
    for (const s of state.schools) if (!s.isUser) for (const p of s.players) aiEvaluate(p, s.tier, runYear, s.scouting ? RIVALRY.scoutingBonus : 0)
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
  // The coming month's cards (v2.3): 간절함, conditions, awakenings.
  if (!state.finished) {
    const next = { month: currentMonth(state).month, cleanupId: cleanupId(state) }
    const opening = openMonth(user.players, {
      ...next, runSeed: state.runSeed, monthIndex: state.monthIndex, playedYear: runYear,
      expected: new Set(state.memos.filter((m) => m.state === 'open' && m.tag === 'awaken').map((m) => m.playerId)),
      played: {
        games: played.length, won: played.filter((g) => g.won).length, appeared: new Set(Object.keys(monthLines)),
        cold: new Set(user.players.filter((p) => wentCold(ourGames.flatMap((g) => g.lines[p.id] ?? []))).map((p) => p.id)),
      },
    })
    report.awakenings = opening.awakenings
    report.goalsMet.push(...checkSeasonGoals(state, currentMonth(state).runYear))
    report.slump = opening.slump
    verdicts.push(...judgeOpening(state, user.players, opening, runYear, (p) => cardOf(state, p, next.cleanupId)))
  }
  report.memos = verdicts
  if (!state.finished) refreshObservation(state.observation, state.monthIndex, currentMonth(state).runYear, observationBonus(state.facilities))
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
        report.lines.push(won ? '전국대회 예선 우승, 본선 진출' : final ? '전국대회 예선 준우승, 본선 진출' : res.reached[user.id] === 1 ? '전국대회 예선 4강' : '전국대회 예선 1회전 탈락')
        setBest(state, runYear, final ? '전국대회 본선 진출' : '전국대회 예선 진출', final ? 4 : 3)
        result = won ? 'champion' : final ? 'runner_up' : (['round1', 'semifinal'] as const)[res.reached[user.id]]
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
