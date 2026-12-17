// Official-game records (선수 기록, 월간 결산): counted from the game events, never from the RNG,
// so keeping them changes no result.

import type { GameEvent, GameResult, Side } from './game.ts'

/** One player's counting stats (batting and pitching together; a two-way player has both). */
export interface StatLine {
  /** Games batted in. */
  g: number
  pa: number
  ab: number
  h: number
  /** Extra-base hits short of a home run (the sim's 2루타 이상). */
  xbh: number
  hr: number
  rbi: number
  bb: number
  k: number
  sb: number
  /** Games pitched / started. */
  app: number
  gs: number
  outs: number
  /** Hits, runs, earned runs (not on errors), strikeouts and walks allowed. */
  ha: number
  r: number
  er: number
  pk: number
  pbb: number
  w: number
  l: number
  sv: number
}

export const emptyLine = (): StatLine => ({
  g: 0, pa: 0, ab: 0, h: 0, xbh: 0, hr: 0, rbi: 0, bb: 0, k: 0, sb: 0,
  app: 0, gs: 0, outs: 0, ha: 0, r: 0, er: 0, pk: 0, pbb: 0, w: 0, l: 0, sv: 0,
})

export function addLine(to: StatLine, from: StatLine): StatLine {
  for (const k of Object.keys(from) as (keyof StatLine)[]) to[k] += from[k]
  return to
}

const other = (s: Side): Side => (s === 'home' ? 'away' : 'home')
const isHit = (r: string) => r === '1B' || r === 'XBH' || r === 'HR'

/** Every player's line of one side of one game, by player id. */
export function gameLines(g: GameResult, side: Side): Record<string, StatLine> {
  const out: Record<string, StatLine> = {}
  const L = (id: string) => (out[id] ??= emptyLine())
  const opp = other(side)
  for (const e of g.events) {
    if (e.kind === 'stolenBase' && e.half === side) L(e.runner).sb++
    if (e.kind !== 'pa') continue
    if (e.half === side) {
      const b = L(e.batter)
      b.pa++
      if (e.result !== 'BB') b.ab++
      if (isHit(e.result)) b.h++
      if (e.result === 'XBH') b.xbh++
      if (e.result === 'HR') b.hr++
      if (e.result === 'BB') b.bb++
      if (e.result === 'K') b.k++
      b.rbi += e.rbi
    } else {
      const p = L(e.pitcher)
      if (isHit(e.result)) p.ha++
      if (e.result === 'BB') p.pbb++
      if (e.result === 'K') p.pk++
      p.r += e.runs
      if (e.result !== 'E') p.er += e.runs
    }
  }
  for (const id of Object.keys(out)) if (out[id].pa > 0) out[id].g = 1
  const used = g.pitchersUsed[side]
  used.forEach((id, i) => {
    const p = L(id)
    p.app = 1
    if (i === 0) p.gs = 1
    p.outs = g.pitching[id]?.outs ?? 0
  })
  const dec = decisions(g)
  if (dec.win && dec.side === side) L(dec.win).w = 1
  if (dec.save && dec.side === side) L(dec.save).sv = 1
  if (dec.loss && dec.side === opp) L(dec.loss).l = 1
  return out
}

/**
 * Pitchers of record: the winner's pitcher when it took the lead for good gets the win, the
 * loser's pitcher who gave up that lead the loss, and a different last pitcher of the winner
 * protecting a lead of 3 or less the save.
 */
export function decisions(g: GameResult): { side: Side; win: string | null; loss: string | null; save: string | null } {
  const winner = g.winner
  const loser = other(winner)
  const pitching: Record<Side, string | null> = { home: g.pitchersUsed.home[0] ?? null, away: g.pitchersUsed.away[0] ?? null }
  let leading = false
  let win: string | null = null
  let loss: string | null = null
  for (const e of g.events as GameEvent[]) {
    if (e.kind !== 'pa') continue
    pitching[other(e.half)] = e.pitcher
    const lead = e.scoreAfter[winner] > e.scoreAfter[loser]
    if (lead && !leading) {
      win = pitching[winner]
      loss = e.pitcher
    }
    leading = lead
  }
  const last = g.pitchersUsed[winner].at(-1) ?? null
  const margin = g.score[winner] - g.score[loser]
  const save = last && last !== win && margin <= 3 ? last : null
  return { side: winner, win, loss, save }
}

/** A team's totals for the month report (one side of some games). */
export interface TeamTotals {
  games: number
  wins: number
  pa: number
  ab: number
  h: number
  xbh: number
  hr: number
  bb: number
  k: number
  runs: number
  runsAllowed: number
  outs: number
  earnedAllowed: number
  errors: number
}

export const emptyTotals = (): TeamTotals => ({
  games: 0, wins: 0, pa: 0, ab: 0, h: 0, xbh: 0, hr: 0, bb: 0, k: 0, runs: 0, runsAllowed: 0, outs: 0, earnedAllowed: 0, errors: 0,
})

/** Add one game, seen from `side`, to the totals. */
export function addGame(t: TeamTotals, g: GameResult, side: Side): void {
  const opp = other(side)
  t.games++
  if (g.winner === side) t.wins++
  t.runs += g.score[side]
  t.runsAllowed += g.score[opp]
  for (const e of g.events) {
    if (e.kind === 'error' && e.half === opp) t.errors++
    if (e.kind !== 'pa') continue
    if (e.half === side) {
      t.pa++
      if (e.result !== 'BB') t.ab++
      if (isHit(e.result)) t.h++
      if (e.result === 'XBH') t.xbh++
      if (e.result === 'HR') t.hr++
      if (e.result === 'BB') t.bb++
      if (e.result === 'K') t.k++
    } else if (e.result !== 'E') {
      t.earnedAllowed += e.runs
    }
  }
  for (const id of g.pitchersUsed[side]) t.outs += g.pitching[id]?.outs ?? 0
}

// ── Rates (shown, never used by the engine) ─────────────────

const div = (a: number, b: number) => (b > 0 ? a / b : 0)

/** 타율·출루율·장타율 (the sim's 2루타 이상 count as doubles). */
export function battingRates(x: { pa: number; ab: number; h: number; xbh: number; hr: number; bb: number }) {
  const avg = div(x.h, x.ab)
  const obp = div(x.h + x.bb, x.pa)
  const slg = div(x.h + x.xbh + 3 * x.hr, x.ab)
  return { avg, obp, slg, ops: obp + slg }
}

/** 평균자책점: earned runs per 9 innings. */
export const era = (er: number, outs: number) => (outs > 0 ? (er * 27) / outs : 0)

/** .312 style. */
export const rate3 = (v: number) => (v >= 1 ? v.toFixed(3) : v.toFixed(3).slice(1))
/** 3⅓ style innings. */
export function innings(outs: number): string {
  const whole = Math.floor(outs / 3)
  const rest = outs % 3
  return rest === 0 ? `${whole}` : `${whole} ${rest}/3`
}
