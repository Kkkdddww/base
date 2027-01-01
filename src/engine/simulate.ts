// 밸런스 자동 검증 (v2.3 §4.5): whole runs without a screen, from the browser console (main.tsx).
//   await simulateSeason({ seed: 1, policy: 'smart' })   one 3-year run
//   await simulateTable({ runs: 100 })                   every policy next to its target, about 2 minutes
// A policy knows only what the screens show. To miss a target is to change constants.ts, not this file.

import { TEST_POSITIONS, type TestPos } from './card.ts'
import { HUNGER_SCENES, RUMORS, SPOT_SCENES, type Clue } from './clues.ts'
import { CARD, EYE, PITCHER_WEIGHTS, POSITION_GROUP, POSITION_WEIGHTS, STARTING_ROSTER } from './constants.ts'
import { pickByRange, potentialWindow, windowMid } from './freshScout.ts'
import { hitRate, type MemoTag, type Slot } from './memo.ts'
import { createRng, pick, shuffle, type Rng } from './rng.ts'
import {
  acceptTransfer, advanceMonth, afterTutorial, chooseFreshmen, convertPlayer, currentMonth, lineupFor, memoChoices, memoSlot, newGame,
  pinMemo, spotKnown, testPosition, testSlot, transferOffers, userSchool, type GameState,
} from './season.ts'
import { seasonGoals } from './seasonGoal.ts'
import { peekKey, type Ask, type Choice } from './showdown.ts'
import { teamStrength } from './strength.ts'
import { BAT_STATS, PITCH_STATS, type Player } from './types.ts'

/** auto: 맡기기 everywhere. smart: reads the hints and the scenes. random: presses anything. */
export type Policy = 'auto' | 'smart' | 'random'
export interface SimOptions {
  seed?: number
  policy?: Policy
  /** Every ad there is, as often as allowed. */
  ads?: boolean
  /** Stop after this many of the three years. */
  years?: 1 | 2 | 3
}

type Years = [number, number, number]
export interface SimResult {
  seed: number
  policy: Policy
  ads: boolean
  /** By year: 주말리그 승, 승부처, 각성, 8월 팀 전력, 전국 순위. */
  wins: Years
  showdowns: Years
  awakenings: Years
  /** "1년차 5월 백도현 C+ → B" */
  awakened: string[]
  strength: Years
  rank: Years
  /** By year: 예선 4강. 본선: 0 없음, 1 8강, 2 4강, 3 준우승, 4 우승. All of the year's goals met. */
  qualifierSemi: [boolean, boolean, boolean]
  national: Years
  goals: [boolean, boolean, boolean]
  /** 포지션 테스트 that rose, and the guesses pinned after the tutorial. */
  finds: number
  memos: { hit: number; of: number }
  tutorialHit: boolean
}

interface Ctx { s: GameState; rng: Rng; ads: boolean; /** Ceilings 감독의 눈 has opened. */ open: Set<string>; out: SimResult }

const can = (slot: Slot, ads: boolean) => slot === 'free' || (slot === 'ad' && ads)
const NATIONAL: Record<string, number> = { quarterfinal: 1, semifinal: 2, runner_up: 3, champion: 4 }
const monthIndexOf = (c: Clue) => (c.runYear - 1) * 12 + ((c.month + 9) % 12)

export function simulateSeason({ seed = 1, policy = 'smart', ads = false, years = 3 }: SimOptions = {}): SimResult {
  const s = newGame(20270101 + (seed % 365), seed * 7919)
  afterTutorial(s)
  const zero = (): Years => [0, 0, 0]
  const out: SimResult = {
    seed, policy, ads, wins: zero(), showdowns: zero(), awakenings: zero(), awakened: [], strength: zero(), rank: zero(),
    qualifierSemi: [false, false, false], national: zero(), goals: [false, false, false], finds: 0, memos: { hit: 0, of: 0 }, tutorialHit: false,
  }
  const c: Ctx = { s, rng: createRng(seed * 31 + 5), ads, open: new Set(), out }
  while (!s.finished && s.monthIndex < years * 12) {
    const { runYear, month } = currentMonth(s)
    const y = runYear - 1
    if (s.freshmanCandidates) chooseFreshmen(s, freshmen(c, policy))
    if (policy === 'smart') manage(c)
    if (policy === 'random') press(c)
    if (month === 8) out.strength[y] = teamStrength(lineupFor(s, userSchool(s))).total
    const r = advanceMonth(s, s.monthIndex, { decide: decider(c, policy), relays: [] })
    out.showdowns[y] += r.games.reduce((a, g) => a + (g.showdowns?.length ?? 0), 0)
    for (const a of r.awakenings ?? []) {
      out.awakenings[y]++
      const p = userSchool(s).players.find((x) => x.id === a.playerId)
      out.awakened.push(`${runYear}년차 ${(month % 12) + 1}월 ${p?.name} ${a.from} → ${a.to}`)
    }
    if (month === 5) out.wins[y] = s.league!.find((g) => g.schoolIds.includes('user'))!.wins.user
    for (const x of r.results) {
      if (x.tournament === 'qualifier') out.qualifierSemi[y] = x.result !== 'absent' && x.result !== 'round1'
      if (x.tournament === 'national') out.national[y] = NATIONAL[x.result] ?? 0
    }
    if (month === 2) out.rank[y] = s.rank.user
    out.goals[y] = seasonGoals(s, runYear).every((g) => g.done)
  }
  out.tutorialHit = s.memos[0]?.state === 'hit'
  out.memos = hitRate(s.memos.slice(1))
  return out
}

// ── Next to the targets ─────────────────────────────────────

const avg = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
const rate = (xs: readonly SimResult[], f: (r: SimResult) => boolean) => 100 * avg(xs.map((r) => Number(f(r))))
type Read = (xs: readonly SimResult[]) => string
const share = (f: (r: SimResult) => boolean): Read => (xs) => `${rate(xs, f).toFixed(0)}%`
const mean = (...f: ((r: SimResult) => number)[]): Read => (xs) => f.map((g) => avg(xs.map(g)).toFixed(1)).join(' / ')
const byYear = (f: (r: SimResult) => Years) => mean((r) => f(r)[0], (r) => f(r)[1], (r) => f(r)[2])
const YEAR_3_TITLE = (r: SimResult) => r.national[2] === NATIONAL.champion

/** What v2.3 asks for (§4.4, §4.5), and how the runs answer. */
const ROWS: [what: string, target: string, read: Read][] = [
  ['첫 메모 적중 (튜토리얼)', '100%', share((r) => r.tutorialHit)],
  ['1년차 첫 승', '95% 이상', share((r) => r.wins[0] >= 1)],
  ['1년차 주말리그 3승', '60%', share((r) => r.wins[0] >= 3)],
  ['1년차 예선 4강', '30%', share((r) => r.qualifierSemi[0])],
  ['1년차 각성', '0.8~1.2명', mean((r) => r.awakenings[0])],
  ['시즌당 승부처 (1/2/3년차)', '8~12회', byYear((r) => r.showdowns)],
  ['직감 적중률', '무작위 30~45%, 정보 55~70%', (xs) => `${(100 * avg(xs.map((r) => r.memos.hit)) / (avg(xs.map((r) => r.memos.of)) || 1)).toFixed(0)}%`],
  ['2년차 본선', '45%', share((r) => r.national[1] >= 1)],
  ['3년차 8강', '50%', share((r) => r.national[2] >= 1)],
  ['3년차 4강', '25%', share((r) => r.national[2] >= 2)],
  ['3년차 우승', '12~18% (smart)', share(YEAR_3_TITLE)],
  ['3년 안에 한 번 우승', '', share((r) => r.national.includes(NATIONAL.champion))],
  ['올해 목표 모두 달성 (1/2/3년차)', '', (xs) => [0, 1, 2].map((y) => share((r) => r.goals[y])(xs)).join(' / ')],
  ['8월 팀 전력 (1/2/3년차)', '', byYear((r) => r.strength)],
]

/** Every policy next to its targets, for console.table. */
export function tableOf(results: readonly SimResult[]): Record<string, Record<string, string>> {
  const columns = new Map<string, SimResult[]>()
  for (const r of results) {
    const k = r.policy + (r.ads ? '+광고' : '')
    columns.set(k, [...columns.get(k) ?? [], r])
  }
  const title = (k: string) => rate(columns.get(k) ?? [], YEAR_3_TITLE)
  const gap = (a: string, b: string) => (columns.has(a) && columns.has(b) ? { [b]: `${Math.abs(title(a) - title(b)).toFixed(1)}%p` } : null)
  return {
    판: { 기준: '', ...Object.fromEntries([...columns].map(([k, xs]) => [k, String(xs.length)])) },
    ...Object.fromEntries(ROWS.map(([what, 기준, read]) => [what, { 기준, ...Object.fromEntries([...columns].map(([k, xs]) => [k, read(xs)])) }])),
    '우승률 차이: auto와 smart': { 기준: '5%p 이하', ...gap('auto', 'smart') },
    '우승률 차이: 광고': { 기준: '5%p 이하', ...gap('auto', 'auto+광고'), ...gap('smart', 'smart+광고') },
  }
}

/** Runs every policy and prints the table. The page stays usable in between. */
export async function simulateTable({ runs = 100, from = 1, ads = false }: { runs?: number; from?: number; ads?: boolean } = {}) {
  const results: SimResult[] = []
  for (let seed = from; seed < from + runs; seed++) {
    for (const policy of ['auto', 'smart', 'random'] as const) {
      for (const withAds of ads ? [false, true] : [false]) {
        results.push(simulateSeason({ seed, policy, ads: withAds }))
        await new Promise((next) => { setTimeout(next) })
      }
    }
    if ((seed - from + 1) % 10 === 0) console.log(`${seed - from + 1}/${runs}판`)
  }
  const table = tableOf(results)
  console.table(table)
  return table
}

// ── What each of them does ──────────────────────────────────

function freshmen({ s, rng, ads, open }: Ctx, policy: Policy): string[] {
  const all = s.freshmanCandidates!
  const n = STARTING_ROSTER.freshmenPicks
  if (policy === 'random') return shuffle(rng, [...all]).slice(0, n).map((p) => p.id)
  const best = (k: number) => pickByRange(all, k, (p) => potentialWindow(p, open.has(p.id) ? 99 : 0))
  // 감독의 눈 on those around the last place. A run is a day's play: three free looks.
  if (policy === 'smart') {
    for (const id of best(all.length).slice(n - 2)) if (open.size < (ads ? EYE.maxPerDay : EYE.freePerDay)) open.add(id)
  }
  return best(n)
}

/** The best mark on the screen; nothing fits = 맡기기. An ad shows the real chances once a tournament. */
function decider({ s, rng, ads }: Ctx, policy: Policy): (ask: Ask) => Choice {
  let peeked = false
  return ({ view, peek }) => {
    const all: (Choice & { mark: string })[] = view.options.flatMap((o) => (o.picks
      ? o.picks.map((x) => ({ tactic: o.tactic, playerId: x.id, mark: x.mark })) : [{ tactic: o.tactic, mark: o.mark }]))
    if (policy === 'random') return pick(rng, all)
    if (policy === 'auto') return { tactic: 'auto' }
    if (ads && !peeked && ![5, 2].includes(currentMonth(s).month)) {
      peeked = true
      const { win } = peek()
      return all.reduce((a, b) => ((win[peekKey(b)] ?? 0) > (win[peekKey(a)] ?? 0) ? b : a))
    }
    return all.find((x) => x.mark === 'good') ?? { tactic: 'auto' }
  }
}

function press({ s, rng, ads, out }: Ctx): void {
  const team = userSchool(s).players
  const offers = transferOffers(s)
  if (offers.length > 0 && rng.next() < 0.5) acceptTransfer(s, pick(rng, offers).player.id)
  while (can(memoSlot(s), ads)) {
    const open = team.filter((p) => memoChoices(s, p).length > 0)
    if (open.length === 0) break
    const p = pick(rng, open)
    pinMemo(s, p.id, pick(rng, memoChoices(s, p)))
  }
  const unknown = (p: Player) => TEST_POSITIONS.filter((x) => !spotKnown(s, p, x))
  while (can(testSlot(s), ads)) {
    const open = team.filter((p) => unknown(p).length > 0)
    if (open.length === 0) break
    const p = pick(rng, open)
    test(s, p, pick(rng, unknown(p)), out)
  }
}

/** One test; a find moves him there at once. */
function test(s: GameState, p: Player, pos: TestPos, out: SimResult): void {
  if (testPosition(s, p.id, pos).result !== 'rise') return
  out.finds++
  if (pos !== 'P' && p.position !== 'P') convertPlayer(s, p.id, pos)
}

/** What a person adds up from the bars: the position's weights, without the hidden aptitude. */
const fromBars = (p: Player, pos: TestPos) => (pos === 'P'
  ? PITCH_STATS.reduce((a, k) => a + PITCHER_WEIGHTS[k] * p.pitch[k].cur, 0)
  : BAT_STATS.reduce((a, k) => a + POSITION_WEIGHTS[pos][k] * p.bat[k].cur, 0))
const groupOf = (pos: TestPos) => (pos === 'P' ? 'P' : POSITION_GROUP[pos])
/** DH is a spot in the lineup, never anyone's position. */
const own = (p: Player) => p.position as TestPos

function manage({ s, ads, out }: Ctx): void {
  const { month } = currentMonth(s)
  const team = userSchool(s).players
  const mine = (id: string) => team.find((p) => p.id === id)
  const offers = transferOffers(s)
  if (offers.length > 0) {
    // The range of his ceiling, less for a coach who does not speak well of him.
    const bad = (t?: string) => (t && [...RUMORS.effortLow, ...RUMORS.mentalWeak].some((x) => t.endsWith(x)) ? 1 : 0)
    acceptTransfer(s, [...offers].sort((a, b) =>
      windowMid(potentialWindow(a.player)) + bad(a.rumor) - windowMid(potentialWindow(b.player)) - bad(b.rumor))[0].player.id)
  }
  // Last months' scenes: who seems at home elsewhere, and who wants it.
  const recent = s.clues.filter((c) => monthIndexOf(c) >= s.monthIndex - 2).reverse()
  const found = (p: Player) => s.tests.some((t) => t.playerId === p.id && t.result === 'rise')
  const signs = recent.filter((c) => c.sign === 'spot').flatMap((c) => {
    const p = mine(c.playerId)
    const group = Object.entries(SPOT_SCENES).find(([, xs]) => xs.some((x) => c.text.endsWith(x)))?.[0]
    if (!p || !group || found(p) || groupOf(own(p)) === group) return []
    const pos = TEST_POSITIONS.filter((x) => groupOf(x) === group && !spotKnown(s, p, x)).sort((a, b) => fromBars(p, b) - fromBars(p, a))[0]
    return pos ? [{ p, pos }] : []
  })
  const hungry = recent.filter((c) => c.sign === 'hunger' && HUNGER_SCENES.some((x) => c.text.endsWith(x)))
    .flatMap((c) => mine(c.playerId) ?? []).filter((p) => p.awakened?.monthIndex === undefined || p.awakened.monthIndex < s.monthIndex - 2)
  for (const p of hungry) if (p.position !== 'P' && !s.pinnedStarters.includes(p.id)) s.pinnedStarters.push(p.id)
  // The one who carries the 4th spot badly moves up a place.
  const l = lineupFor(s, userSchool(s))
  const fourth = l.batters[CARD.cleanupSlot]
  if (fourth?.slump !== undefined) {
    const ids = l.batters.map((p) => p.id)
    ;[ids[2], ids[3]] = [ids[3], ids[2]]
    s.battingOrder = ids
  }

  const pin = (p: Player | undefined, tag: MemoTag) => {
    if (!p || !can(memoSlot(s), ads) || !memoChoices(s, p).includes(tag)) return
    pinMemo(s, p.id, tag)
  }
  const plays = (p: Player) => {
    const line = p.stats?.[currentMonth(s).runYear]
    return (line ? line.g + line.app : 0) >= 3 || ([3, 4, 5, 6, 9, 10].includes(month) && (l.ace.id === p.id || l.batters.includes(p)))
  }
  pin(team.find((p) => p.slump !== undefined), 'recover')
  pin(hungry.find(plays), 'awaken')
  pin(signs[0]?.p, 'talent')
  pin(l.ace, 'killer')
  pin([...l.batters].sort((a, b) => b.bat.contact.cur - a.bat.contact.cur)[0], 'killer')

  // The scene says where to look; without one, the bars do.
  while (can(testSlot(s), ads)) {
    const to = signs.find(({ p, pos }) => !found(p) && !spotKnown(s, p, pos)) ?? team.filter((p) => p.position !== 'P' && !found(p) && s.tests.filter((t) => t.playerId === p.id).length < 2)
      .flatMap((p) => TEST_POSITIONS.filter((x) => x !== 'P' && !spotKnown(s, p, x)).map((pos) => ({ p, pos })))
      .sort((a, b) => fromBars(b.p, b.pos) - fromBars(b.p, own(b.p)) - fromBars(a.p, a.pos) + fromBars(a.p, own(a.p)))[0]
    if (!to) break
    test(s, to.p, to.pos, out)
  }
}
