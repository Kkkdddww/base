// Decision balance simulation (밸런스 및 의사결정 개선, 2026-12-17). Not part of the normal run:
// `SIM=1 npx vitest run src/engine/decision.sim.test.ts`. Results are written in CLAUDE.md §18.
import { it } from 'vitest'
import { PLAYING_TIME, POSITION_GROUP } from './constants.ts'
import { talentView } from './discovery.ts'
import { playOf } from './playtime.ts'
import { nextCost, type FacilityId } from './facility.ts'
import { trainingBlock } from './mastery.ts'
import { moraleOf } from './personality.ts'
import { bestOtherPotential, currentOverall, currentPotential, potentialsByPosition, realization } from './player.ts'
import { pickByCurrent, pickByPotential } from './school.ts'
import {
  acceptTransfer, advanceMonth, bestResultText, buildFacility, canTalk, chooseFreshmen, convertPlayer, currentMonth, lineupFor,
  MONTH_INFO, newGame, observePlayer, talkTo, transferOffers, userSchool, type GameState,
} from './season.ts'
import { teamStrength } from './strength.ts'
import type { FieldPos, Player } from './types.ts'

import { MS_RUMORS, RUMORS } from './clues.ts'
import { freshmanRumor, potentialWindow, windowMid } from './freshScout.ts'

declare const process: { env: Record<string, string | undefined> }
const RUN = !!process.env.SIM

interface Policy {
  smart: boolean
  /** Freshman pick: potential order, true future (oracle), or potential + personality clue. */
  pick?: 'current' | 'potential' | 'oracle' | 'clue' | 'range' | 'rangeClue' | 'scout'
  /** Transfer pick: by potential, by current, or a fixed kind when offers carry it. */
  transfer?: 'potential' | 'current' | 'none' | 'gem' | 'trap' | 'ready' | 'clue'
  /** Facilities: 'order' = analysis first, a single id = only that one, 'none'. */
  facility?: 'order' | 'none' | FacilityId
  /** Pin high-potential players as starters in months without games, back to the best lineup before games. */
  toggle?: boolean
  /** Set the recommended focus every month (the old manual chore). */
  focus?: boolean
  /** Conversion judged from every position (old hint) or only what the manager can see (개선 3). */
  convert?: 'all' | 'visible'
}

const expected = (p: Player) => currentOverall(p) + (currentPotential(p) - currentOverall(p)) * realization(p)
const CLUE: Record<string, number> = { hardWorker: 4, genius: 2, competitor: 1, leader: 0, shy: 0, fragile: -3 }
const clueScore = (p: Player) => Math.max(currentPotential(p), bestOtherPotential(p).value) + (CLUE[p.personality ?? ''] ?? 0)

/** Best other position within the player's own group (what the card shows before unlocking). */
function bestVisible(p: Player): { pos: FieldPos | 'P'; value: number } {
  let best: { pos: FieldPos | 'P'; value: number } = { pos: p.position as FieldPos, value: -1 }
  for (const [pos, v] of Object.entries(potentialsByPosition(p)) as [FieldPos | 'P', number][]) {
    if (pos === 'P' || pos === p.position || p.position === 'DH' || POSITION_GROUP[pos] !== POSITION_GROUP[p.position as FieldPos]) continue
    if (v > best.value) best = { pos, value: v }
  }
  return best
}

/** What the manager can read before joining (첫 시즌 개선 1번): window midpoint as a ceiling value. */
const msScore = (p: Player) => {
  const r = freshmanRumor(p)
  return MS_RUMORS.effortHigh.includes(r) ? 6 : MS_RUMORS.effortLow.includes(r) ? -6 : MS_RUMORS.mentalWeak.includes(r) ? -2 : 0
}
const windowValue = (s: GameState, p: Player, previewed: Set<string>) =>
  90 - 10 * windowMid(potentialWindow(p, previewed.has(p.id) ? 9 : s.observation.looks[p.id] ?? 0))

function pickBy(s: GameState, how: Policy['pick'], previewed = new Set<string>()): string[] {
  const c = s.freshmanCandidates!
  const top = (score: (p: Player) => number) => [...c].sort((a, b) => score(b) - score(a) || currentOverall(b) - currentOverall(a)).slice(0, 7).map((p) => p.id)
  if (how === 'range') return top((p) => windowValue(s, p, previewed))
  if (how === 'rangeClue') return top((p) => windowValue(s, p, previewed) + msScore(p) + (CLUE[p.personality ?? ''] ?? 0))
  if (how === 'scout') {
    // Free previews (year 1 only: one sitting is one day) on the widest promising windows, then
    // the month's observation points on the next ones, then read the coach and the personality.
    const promising = () => [...c].filter((p) => !previewed.has(p.id) && !potentialWindow(p, s.observation.looks[p.id] ?? 0).exact)
      .sort((a, b) => windowValue(s, b, previewed) + msScore(b) - windowValue(s, a, previewed) - msScore(a))
    if (currentMonth(s).runYear === 1) for (const p of promising().slice(0, 3)) previewed.add(p.id)
    while (s.observation.points >= 1) {
      const p = promising().find((x) => !s.observation.done.includes(`${x.id}:training`))
      if (!p) break
      observePlayer(s, p.id, 'training')
    }
    return top((p) => windowValue(s, p, previewed) + msScore(p) + (CLUE[p.personality ?? ''] ?? 0))
  }
  if (how === 'current') return pickByCurrent(c)
  if (how === 'oracle') return [...c].sort((a, b) => expected(b) - expected(a)).slice(0, 7).map((p) => p.id)
  if (how === 'clue') return [...c].sort((a, b) => clueScore(b) - clueScore(a)).slice(0, 7).map((p) => p.id)
  return pickByPotential(c)
}

const quiet = (month: number) => !MONTH_INFO[month as keyof typeof MONTH_INFO].tournament && month !== 11

function run(seed: number, pol: Policy) {
  const s = newGame(20261217, seed)
  const first = new Map<string, number>()
  const last = new Map<string, number>()
  const year1: string[] = []
  const transfers: { id: string; kind?: string; at: number }[] = []
  let str3 = 0
  const bucket = [[0, 0], [0, 0], [0, 0]]
  while (!s.finished) {
    const { runYear, month } = currentMonth(s)
    if (s.freshmanCandidates) {
      const ids = pickBy(s, pol.pick ?? (pol.smart ? 'potential' : 'current'))
      if (runYear === 1) year1.push(...ids)
      chooseFreshmen(s, ids)
    }
    const own = userSchool(s).players
    for (const p of own) {
      if (!first.has(p.id)) first.set(p.id, currentOverall(p))
      last.set(p.id, currentOverall(p))
    }
    const offers = transferOffers(s)
    const how = pol.transfer ?? (pol.smart ? 'potential' : 'current')
    if (offers.length && how !== 'none') {
      const kinds = offers as { player: Player; kind?: string }[]
      const rumorScore = (r?: string) => RUMORS.effortHigh.includes(r ?? '') ? 6 : RUMORS.effortLow.includes(r ?? '') ? -6 : 0
      const pick = how === 'clue' ? [...offers].sort((a, b) => clueScore(b.player) + rumorScore(b.rumor) - clueScore(a.player) - rumorScore(a.rumor))[0]
        : how === 'potential' ? [...offers].sort((a, b) => currentPotential(b.player) - currentPotential(a.player))[0]
        : how === 'current' ? [...offers].sort((a, b) => currentOverall(b.player) - currentOverall(a.player))[0]
          : kinds.find((o) => o.kind === how) ?? null
      if (pick) {
        acceptTransfer(s, pick.player.id)
        transfers.push({ id: pick.player.id, kind: (pick as { kind?: string }).kind, at: currentOverall(pick.player) })
      }
    }
    if (pol.smart) {
      for (const p of own) {
        if (pol.focus === false) { p.manualFocus = true; p.focus = [] }
        p.talentFocus = (p.talents ?? []).map((t) => t.id).find((id) => trainingBlock(s.discovery, p, id) === null) ?? null
        if ((month === 3 || month === 12) && p.position !== 'P') {
          const b = pol.convert === 'all' || s.observation.revealed.includes(p.id) ? bestOtherPotential(p) : bestVisible(p)
          if (b.pos !== 'P' && b.value >= currentPotential(p) + 6) convertPlayer(s, p.id, b.pos)
        }
      }
      const fac = pol.facility ?? 'order'
      const order: readonly FacilityId[] = fac === 'order' ? ['analysis', 'weight', 'indoor', 'field', 'rehab'] : fac === 'none' ? [] : [fac]
      for (const id of order) {
        const c = nextCost(s.facilities, id)
        if (c !== null && s.budget >= c) buildFacility(s, id)
      }
      for (const p of own) if (moraleOf(p) <= -2 && canTalk(s, p.id)) talkTo(s, p.id)
      const open = (id: string) => (s.discovery[id]?.leads ?? []).some((l) => !l.closed && l.stage >= 1 && l.stage < 3)
      const order2 = [...own].sort((a, b) => Number(open(b.id)) - Number(open(a.id)) || (s.observation.looks[a.id] ?? 0) - (s.observation.looks[b.id] ?? 0))
      for (const p of order2) {
        if (s.observation.points >= 2 && open(p.id) && !s.observation.done.includes(`${p.id}:analysis`)) observePlayer(s, p.id, 'analysis')
        else if (s.observation.points >= 1 && !s.observation.done.includes(`${p.id}:training`)) observePlayer(s, p.id, 'training')
      }
    }
    if (pol.toggle) {
      if (quiet(month)) {
        // The exploit: prospects "start" while nobody plays.
        const pins: string[] = []
        for (const pos of ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'] as const) {
          const best = own.filter((p) => p.position === pos).sort((a, b) => currentPotential(b) - currentPotential(a))[0]
          if (best) pins.push(best.id)
        }
        s.pinnedStarters = pins
        const ace = lineupFor(s, userSchool(s)).ace
        s.setupIds = own.filter((p) => p.position === 'P' && p !== ace).sort((a, b) => currentPotential(b) - currentPotential(a)).slice(0, 2).map((p) => p.id)
      } else {
        s.pinnedStarters = []
        s.setupIds = []
      }
    }
    if (runYear === 3 && month === 8) str3 = teamStrength(lineupFor(s, userSchool(s))).total
    const before = new Map(userSchool(s).players.map((p) => [p.id, playOf(p)]))
    advanceMonth(s)
    for (const p of userSchool(s).players) {
      const pl = before.get(p.id)
      if (pl === undefined) continue
      const b = pl < 0.25 ? 0 : pl < 0.75 ? 1 : 2
      const g = p.career.monthlyGain.at(-1) ?? 0
      bucket[b][0] += g
      bucket[b][1]++
    }
  }
  for (const p of userSchool(s).players) last.set(p.id, currentOverall(p))
  const gains = [...first].map(([id, v]) => (last.get(id) ?? v) - v)
  const best3 = bestResultText(s, 3) ?? ''
  const all = [...userSchool(s).players, ...s.alumni]
  const y1 = all.filter((p) => year1.includes(p.id))
  let found = 0
  for (const p of all) found += talentView(s.discovery, p).leads.filter((l) => l.stage >= 3).length
  const tGain = transfers.map((t) => {
    const p = all.find((x) => x.id === t.id)
    return p ? (last.get(p.id) ?? currentOverall(p)) - t.at : 0
  })
  return {
    str3,
    nat: best3.includes('본선') || best3.includes('우승') ? 1 : 0,
    champ: best3 === '전국대회 우승' ? 1 : 0,
    gain: gains.reduce((a, b) => a + b, 0) / Math.max(1, gains.length),
    y1final: y1.reduce((a, p) => a + (last.get(p.id) ?? currentOverall(p)), 0) / Math.max(1, y1.length),
    tGain: tGain.reduce((a, b) => a + b, 0) / Math.max(1, tGain.length),
    tFinal: transfers.reduce((a, t) => a + (last.get(t.id) ?? 0), 0) / Math.max(1, transfers.length),
    found,
    gLow: bucket[0][0] / Math.max(1, bucket[0][1]),
    gMid: bucket[1][0] / Math.max(1, bucket[1][1]),
    gHigh: bucket[2][0] / Math.max(1, bucket[2][1]),
    shareLow: bucket[0][1] / (bucket[0][1] + bucket[1][1] + bucket[2][1]),
  }
}

function table(name: string, pol: Policy, n: number, from = 1000) {
  const rs = Array.from({ length: n }, (_, i) => run(from + i, pol))
  const avg = (k: keyof (typeof rs)[0]) => rs.reduce((a, r) => a + r[k], 0) / rs.length
  return `${name.padEnd(22)} n${n} str3 ${avg('str3').toFixed(1)} nat ${(avg('nat') * 100).toFixed(0)}% champ ${(avg('champ') * 100).toFixed(0)}% gain/player ${avg('gain').toFixed(2)} y1final ${avg('y1final').toFixed(1)} transferGain ${avg('tGain').toFixed(1)} transferFinal ${avg('tFinal').toFixed(1)} found ${avg('found').toFixed(1)} monthGain by play low/mid/high ${avg('gLow').toFixed(2)}/${avg('gMid').toFixed(2)}/${avg('gHigh').toFixed(2)} (low share ${(avg('shareLow') * 100).toFixed(0)}%)`
}

const which = (process.env.SIM ?? '').split(',')

it.skipIf(!RUN)('decision balance', () => {
  if (process.env.UNKNOWN) (PLAYING_TIME as { unknown: number }).unknown = Number(process.env.UNKNOWN)
  const out: string[] = []
  const N = Number(process.env.N ?? 40)
  const want = (k: string) => which.includes('all') || which.includes(k)
  if (want('core')) {
    out.push(table('smart', { smart: true }, N))
    out.push(table('naive', { smart: false }, N * 2))
  }
  if (want('toggle')) out.push(table('smart+toggle', { smart: true, toggle: true }, N))
  if (want('pick')) {
    for (const pick of (process.env.PICKS?.split(',') ?? ['potential', 'clue', 'oracle', 'current', 'range', 'rangeClue', 'scout']) as Policy['pick'][]) out.push(table(`pick ${pick}`, { smart: true, pick }, N))
  }
  if (want('transfer')) {
    for (const transfer of ['potential', 'clue', 'current', 'none', 'gem', 'trap', 'ready'] as const) out.push(table(`transfer ${transfer}`, { smart: true, transfer }, N))
  }
  if (want('facility')) {
    for (const facility of ['none', 'analysis', 'weight', 'indoor', 'field', 'rehab', 'order'] as const) out.push(table(`facility ${facility}`, { smart: true, facility }, N))
  }
  if (want('focus')) out.push(table('smart no-focus', { smart: true, focus: false }, N))
  if (want('convert')) out.push(table('smart convert-all (old hint)', { smart: true, convert: 'all' }, N))
  console.log('\n' + out.join('\n'))
}, 3600000)
