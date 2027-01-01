// Schools, rosters and auto lineups (CLAUDE.md §4.7, §7.3).

import { hiddenSpot } from './card.ts'
import {
  CANDIDATE_CURRENT, CANDIDATE_POTENTIAL, REPUTATION, FRESHMAN_CURRENT, FRESHMAN_POTENTIAL, ELITE_FRESHMAN_POTENTIAL, REGIONS, SCHOOL_COLORS, SCHOOL_ROSTER,
  STARTING_ROSTER, SUPPORT, TIER_COUNTS, TIER_STRENGTH, USER_START_MARGIN, type PotentialDistribution, type Tier,
} from './constants.ts'
import { changePosition } from './growth.ts'
import {
  bestOtherPotential, clamp, currentOverall, currentPotential, fieldOverall, generatePlayer, gradeIndex,
  pitcherOverall, potentialGrade, potentialValueInBand, rollPotentialGrade, type PotentialLetter,
} from './player.ts'
import { createRng, deriveSeed, int, normal, pick, shuffle, uniform, type Rng } from './rng.ts'
import { battingValue, teamStrength } from './strength.ts'
import { FIELD_POSITIONS, type FieldPos, type Lineup, type Month, type Player, type SchoolYear, type StatValue } from './types.ts'

export type Region = (typeof REGIONS)[number]
export type SchoolColor = keyof typeof SCHOOL_COLORS

export interface School {
  id: string
  name: string
  region: Region
  tier: Tier
  color: SchoolColor
  isUser: boolean
  /**
   * Recruiting quality: every freshman's stats are multiplied by this (§7.3 "명문은 꾸준하다").
   * Set once when the school is created so it keeps its level year after year. 1 for the user.
   */
  quality: number
  /** 발굴형 (고도화 7단계): finds its players' talents better than others. */
  scouting?: boolean
  players: Player[]
}

const INFIELD: readonly FieldPos[] = ['1B', '2B', '3B', 'SS']
const OUTFIELD: readonly FieldPos[] = ['LF', 'CF', 'RF']

/** Placeholder names until §12-2 is decided. Deliberately not real school names. */
export function placeholderSchoolName(region: Region, n: number): string {
  const short = region === '경기·인천' ? '경인' : region === '호남·충청' ? '호충' : region
  return `${short}${n}고`
}
export const USER_SCHOOL_NAME = '우리 고교'

// ── Generation ──────────────────────────────────────────────

export interface FreshmanOptions {
  role: FieldPos | 'P'
  dist?: Parameters<typeof rollPotentialGrade>[1]
  grade?: PotentialLetter
  current?: number
  misplaced?: boolean
  schoolYear?: SchoolYear
  color?: SchoolColor
}

export function makeFreshman(rng: Rng, o: FreshmanOptions): Player {
  const g = o.grade ?? rollPotentialGrade(rng, o.dist ?? FRESHMAN_POTENTIAL)
  return generatePlayer(rng, {
    schoolYear: o.schoolYear ?? 1,
    role: o.role,
    potential: potentialValueInBand(rng, g),
    current: o.current ?? uniform(rng, ...FRESHMAN_CURRENT),
    misplaced: o.misplaced,
    schoolColorStat: o.color ? SCHOOL_COLORS[o.color] : undefined,
  })
}

/** Roles for one class: pitchers, then a spread of fielders. */
function classRoles(rng: Rng, size: number, pitchers: number): (FieldPos | 'P')[] {
  const roles: (FieldPos | 'P')[] = Array.from({ length: pitchers }, () => 'P' as const)
  const pool: FieldPos[] = ['C', 'SS', 'CF', '2B', '3B', 'RF', 'LF', '1B']
  let i = int(rng, 0, pool.length - 1)
  while (roles.length < size) roles.push(pool[i++ % pool.length])
  return roles
}

/**
 * "오늘의 신입생" candidates (§4.7): the same 12 for everyone on a KST date; the user picks 7.
 * 3 pitchers, 2 catchers, 7 fielders; optionally guarantees one "current F, potential A".
 */
export function dailyCandidates(dateSeed: number): Player[] {
  return candidates(createRng(deriveSeed(dateSeed, 0xf7e5)))
}

/** Reputation 0–1 from last season's national rank (§4.7). */
export function reputationFromRank(rank: number): number {
  const R = REPUTATION
  return clamp((R.fromRank - rank) / (R.fromRank - R.fullRank), 0, 1)
}

/** Candidates for years 2 and 3 of a run (seeded by run + year), lifted by reputation 0–1. */
export function laterCandidates(runSeed: number, runYear: number, reputation = 0): Player[] {
  return candidates(createRng(deriveSeed(runSeed, 1000 + runYear)), reputation)
}

function candidates(rng: Rng, reputation = 0): Player[] {
  const dist = Object.fromEntries((['S', 'A', 'B', 'C', 'D'] as const).map((g) =>
    [g, CANDIDATE_POTENTIAL[g] + (REPUTATION.top[g] - CANDIDATE_POTENTIAL[g]) * reputation])) as PotentialDistribution
  const bonus = REPUTATION.currentBonus * reputation
  const S = STARTING_ROSTER
  const roles: (FieldPos | 'P')[] = [
    ...Array.from({ length: S.candidatePitchers }, () => 'P' as const),
    ...Array.from({ length: S.candidateCatchers }, () => 'C' as const),
  ]
  while (roles.length < S.freshmenCandidates) roles.push(pick(rng, FIELD_POSITIONS.filter((p) => p !== 'C')))
  const players = roles.map((role) => {
    const grade = rollPotentialGrade(rng, dist)
    const [lo, hi] = CANDIDATE_CURRENT[grade]
    return makeFreshman(rng, { role, grade, current: uniform(rng, lo + bonus, hi + bonus) })
  })
  if (S.guaranteeGem && !players.some(isGem)) {
    const idx = players.findIndex((p, i) => i >= S.candidatePitchers + S.candidateCatchers && !isGem(p))
    players[idx] = makeFreshman(rng, { role: players[idx].position as FieldPos, grade: 'A', current: uniform(rng, 18, 29.5) })
  }
  return players
}

export const isGem = (p: Player) => currentOverall(p) < 30 && gradeIndex(potentialGrade(currentPotential(p))) <= gradeIndex('A')

/** One existing member: a low ceiling (at most one ≥65 per `good` counter) and a modest current overall. */
function member(
  rng: Rng, year: 2 | 3, role: FieldPos | 'P', good: { n: number },
  mean: number = STARTING_ROSTER.currentMean[year], capMean: number = STARTING_ROSTER.capMean, capMin = 38,
): Player {
  const S = STARTING_ROSTER
  let cap = clamp(normal(rng, capMean, S.capSd), capMin, 70)
  if (cap >= 65) {
    if (good.n >= S.maxGoodPotential) cap = uniform(rng, 50, 64)
    else good.n++
  }
  const current = clamp(normal(rng, mean, S.currentSd), 22, cap - 5)
  return generatePlayer(rng, { schoolYear: year, role, potential: cap, current, misplaced: false })
}

/** Conversion tutorial (§4.7): reroll one 2nd-year fielder until another position is 2 grades better. */
function misplaceOne(rng: Rng, out: Player[], fits: (p: Player) => boolean = () => true): void {
  const idx = out.findIndex((p) => p.schoolYear === 2 && p.position !== 'P')
  for (let tries = 0; tries < 200; tries++) {
    const p = out[idx]
    const cand = generatePlayer(rng, {
      schoolYear: 2, role: p.position as FieldPos, potential: currentPotential(p), current: currentOverall(p), misplaced: true,
    })
    if (gradeIndex(potentialGrade(currentPotential(cand))) - gradeIndex(potentialGrade(bestOtherPotential(cand).value)) >= 2 && fits(cand)) {
      out[idx] = cand
      break
    }
  }
}

/** The 8 members beside the leads (v2.3, SUPPORT). One 2nd-year infielder hides a better position, today. */
export function supportMembers(rng: Rng): Player[] {
  const good = { n: 0 }
  const [a, b, c] = shuffle(rng, ['2B', '3B', 'SS'] as const)
  const of = (year: 2 | 3, role: FieldPos | 'P') => member(rng, year, role, good, SUPPORT.current[year], SUPPORT.cap[year])
  const out = [
    of(3, 'C'), of(3, a), of(3, b), of(3, 'LF'),
    of(2, 'P'), of(2, c), member(rng, 2, 'CF', good, SUPPORT.centerField, SUPPORT.cap[2], SUPPORT.centerFieldCapMin), of(2, 'RF'),
  ]
  misplaceOne(rng, out, (p) => hiddenSpot(p) !== null)
  return out
}

/**
 * The 12 existing members before v2.3 (§4.7). Since the leads took their place they only set the floor
 * the weak schools are made above, so the other 63 schools stay exactly as they were measured.
 */
export function existingMembers(rng: Rng): Player[] {
  const S = STARTING_ROSTER
  const out: Player[] = []
  const good = { n: 0 }
  // Distinct positions so the 12 existing members cover all 8 spots (§4.7 table: 4 IF, 3 OF).
  const infield = shuffle(rng, INFIELD)
  const outfield = shuffle(rng, OUTFIELD)
  for (const [year, group, count] of S.existing) {
    for (let i = 0; i < count; i++) {
      const role: FieldPos | 'P' = group === 'P' ? 'P' : group === 'C' ? 'C' : group === 'IF' ? infield.pop() ?? pick(rng, INFIELD) : outfield.pop() ?? pick(rng, OUTFIELD)
      out.push(member(rng, year, role, good))
    }
  }
  misplaceOne(rng, out)
  return out
}

/** Multiply every stat (start, cur, cap) by k, capped at 100. */
export function scalePlayer(p: Player, k: number): void {
  const scale = (s: StatValue) => {
    s.cap = clamp(s.cap * k, 1, 100)
    s.start = clamp(s.start * k, 1, s.cap)
    s.cur = clamp(s.cur * k, 1, s.cap)
  }
  for (const s of Object.values(p.bat)) scale(s)
  for (const s of Object.values(p.pitch)) scale(s)
  p.entry = { ...p.entry, overall: p.entry.overall * k, potential: p.entry.potential * k }
}

/** Grow a freshly generated player through `months` months so 2nd/3rd-years look like they've trained. */
function ageUp(p: Player, months: number, grow: (p: Player, m: Month, year: SchoolYear) => void) {
  const finalYear = p.schoolYear
  for (let n = 0; n < months; n++) {
    const year = (Math.floor(n / 12) + 1) as SchoolYear
    const month = (((n + 2) % 12) + 1) as Month
    p.schoolYear = year
    grow(p, month, year)
  }
  p.schoolYear = finalYear
}

/** An AI school's roster: 3 classes of 6–8, aged so older classes have grown. */
export function aiRoster(rng: Rng, tier: Tier, color: SchoolColor, grow: (p: Player, m: Month, y: SchoolYear) => void): Player[] {
  const out: Player[] = []
  for (const year of [1, 2, 3] as const) {
    const size = int(rng, ...SCHOOL_ROSTER.perYear)
    for (const role of classRoles(rng, size, SCHOOL_ROSTER.pitchersPerYear)) {
      const p = makeFreshman(rng, { role, dist: tier === 'elite' ? ELITE_FRESHMAN_POTENTIAL : FRESHMAN_POTENTIAL, color, schoolYear: year })
      ageUp(p, (year - 1) * 12, grow)
      p.schoolYear = year
      out.push(p)
    }
  }
  return out
}

/** Freshmen for an AI school this year, at its recruiting quality. */
export function aiFreshmen(rng: Rng, s: School): Player[] {
  const size = int(rng, ...SCHOOL_ROSTER.perYear)
  return classRoles(rng, size, SCHOOL_ROSTER.pitchersPerYear).map((role) => {
    const p = makeFreshman(rng, { role, dist: s.tier === 'elite' ? ELITE_FRESHMAN_POTENTIAL : FRESHMAN_POTENTIAL, color: s.color })
    scalePlayer(p, s.quality)
    return p
  })
}

/**
 * All 64 schools. The user's school is one of the 16 weak ones, in a region picked by the seed,
 * and every other school is made at least USER_START_MARGIN stronger (64th at start).
 */
export function createSchools(
  runSeed: number,
  userPlayers: Player[],
  grow: (p: Player, m: Month, y: SchoolYear) => void,
): School[] {
  const rng = createRng(deriveSeed(runSeed, 0x5c4))
  const tiers: Tier[] = []
  for (const t of ['elite', 'strong', 'mid', 'weak'] as const) for (let i = 0; i < TIER_COUNTS[t]; i++) tiers.push(t)
  // Deal tiers evenly to regions: shuffle within tier, then round-robin.
  const byRegion: Tier[][] = REGIONS.map(() => [])
  let r = int(rng, 0, 3)
  for (const t of tiers) byRegion[r++ % 4].push(t)
  const userRegion = int(rng, 0, 3)

  const user: School = {
    id: 'user', name: USER_SCHOOL_NAME, region: REGIONS[userRegion], tier: 'weak',
    color: pick(rng, Object.keys(SCHOOL_COLORS) as SchoolColor[]), isUser: true, quality: 1, players: userPlayers,
  }
  const userStrength = teamStrength(autoLineup(user.players)).total
  const schools: School[] = [user]
  REGIONS.forEach((region, ri) => {
    const list = byRegion[ri]
    if (ri === userRegion) list.splice(list.indexOf('weak'), 1) // the user takes one weak slot
    list.forEach((tier, i) => {
      const color = pick(rng, Object.keys(SCHOOL_COLORS) as SchoolColor[])
      const players = aiRoster(rng, tier, color, grow)
      fillPositions(players, 3)
      const T = TIER_STRENGTH[tier]
      let target = normal(rng, T.mean, T.sd)
      if (tier === 'weak') target = Math.max(target, userStrength + USER_START_MARGIN)
      const now = teamStrength(autoLineup(players)).total
      const k = target / now
      for (const p of players) scalePlayer(p, k)
      schools.push({
        id: `s${ri}-${i}`, name: placeholderSchoolName(region, i + 1), region, tier, color, isUser: false, quality: k, players,
      })
    })
  })
  return schools
}

// ── Lineups (§2 "추천 타순", §4.7 auto-fill) ────────────────

const FILL_ORDER: readonly FieldPos[] = ['C', 'SS', 'CF', '2B', '3B', 'RF', 'LF', '1B']

/**
 * Make sure every field position has a player and there are at least 2 pitchers, moving
 * the best-suited remaining players (with normal adaptation). Used for AI schools every
 * month and for the user's school when a position empties (§4.7 last rule).
 */
export function fillPositions(players: Player[], month: Month): void {
  const pitchers = players.filter((p) => p.position === 'P')
  if (pitchers.length < 2) {
    const cands = players.filter((p) => p.position !== 'P').sort((a, b) => pitcherOverall(b) - pitcherOverall(a))
    for (const p of cands.slice(0, 2 - pitchers.length)) changePosition(p, 'P', month)
  }
  for (const pos of FILL_ORDER) {
    if (players.some((p) => p.position === pos)) continue
    const spare = spareFielders(players)
    const pool = spare.length > 0 ? spare : players.filter((p) => p.position !== 'P' && p.position !== 'C')
    const best = pool.sort((a, b) => fieldOverall(b, pos, 'cap') - fieldOverall(a, pos, 'cap'))[0]
    if (best) changePosition(best, pos, month)
  }
}

/** Fielders not needed at their position (a second player at the same spot, or DH). */
function spareFielders(players: Player[]): Player[] {
  const out: Player[] = []
  for (const pos of [...FIELD_POSITIONS, 'DH'] as const) {
    const at = players.filter((p) => p.position === pos).sort((a, b) => currentOverall(b) - currentOverall(a))
    out.push(...(pos === 'DH' ? at : at.slice(1)))
  }
  return out
}

/**
 * Best available lineup: the strongest player at each of the 8 positions, the best remaining
 * hitter at DH, the best pitcher as ace (unless `aceId` is given), and a recommended order (§2).
 */
export function autoLineup(players: Player[], aceId?: string, pinned: readonly string[] = [], dhId?: string | null): Lineup {
  const used = new Set<string>()
  // The user's DH sits out the field, unless nobody else can play his position.
  const dhPick = players.find((p) => p.id === dhId && p.position !== 'P')
  if (dhPick && players.some((p) => p !== dhPick && p.position === dhPick.position)) used.add(dhPick.id)
  const fielders: Player[] = []
  const isPinned = (p: Player) => pinned.includes(p.id)
  for (const pos of FIELD_POSITIONS) {
    // A starter the user pinned (§7.1 "주전 확정") wins the spot; otherwise the best current overall.
    const best = players
      .filter((p) => p.position === pos && !used.has(p.id))
      .sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)) || currentOverall(b) - currentOverall(a))[0]
    if (best) {
      used.add(best.id)
      fielders.push(best)
    }
  }
  const dhPool = players.filter((p) => p.position !== 'P' && !used.has(p.id))
  const dh = dhPick && !fielders.includes(dhPick) ? dhPick : dhPool.sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)) || battingValue(b) - battingValue(a))[0]
  // A DH is a role for this game, not a position change: wrap the player so `position` reads 'DH'.
  const batters = dh ? [...fielders, asDH(dh)] : fielders
  const pitchers = players.filter((p) => p.position === 'P').sort((a, b) => pitcherOverall(b) - pitcherOverall(a))
  const ace = pitchers.find((p) => p.id === aceId) ?? pitchers[0] ?? players[0]
  return { batters: recommendedOrder(batters), ace, bullpen: pitchers.filter((p) => p !== ace) }
}

/** A view of `p` that bats as DH; stats are shared with the original object. */
export function asDH(p: Player): Player {
  return Object.create(p, { position: { value: 'DH', enumerable: true } }) as Player
}

/** Recommended order: fast high-contact leadoff, best hitters 3–4–5, then by batting value. */
export function recommendedOrder(batters: Player[]): Player[] {
  const byValue = [...batters].sort((a, b) => battingValue(b) - battingValue(a))
  const top5 = byValue.slice(0, 5)
  const leadoff = [...top5].sort((a, b) => b.bat.speed.cur + b.bat.contact.cur - (a.bat.speed.cur + a.bat.contact.cur))[0]
  const rest = byValue.filter((p) => p !== leadoff)
  // rest[0..2] → 3,4,5; rest[3] → 2; rest[4..] → 6..9
  const order = [leadoff, rest[3], rest[0], rest[1], rest[2], ...rest.slice(4)].filter(Boolean) as Player[]
  return order
}

/** Players starting this month (9 batters + ace + top 2 relievers): growth ×1.0, others ×0.8 (§5). */
export function startersOf(l: Lineup): Set<string> {
  const ids = new Set(l.batters.map((p) => p.id))
  ids.add(l.ace.id)
  for (const p of l.setup?.length ? l.setup : l.bullpen.slice(0, 2)) ids.add(p.id)
  return ids
}

// ── Choosing freshmen ───────────────────────────────────────

/** What a player who trusts only the visible numbers does: the 7 best current overalls. */
export function pickByCurrent(cands: Player[], n: number = STARTING_ROSTER.freshmenPicks): string[] {
  return [...cands].sort((a, b) => currentOverall(b) - currentOverall(a)).slice(0, n).map((p) => p.id)
}

/** What a manager with the eye does: the 7 best ceilings at any position. */
export function pickByPotential(cands: Player[], n: number = STARTING_ROSTER.freshmenPicks): string[] {
  const best = (p: Player) => Math.max(currentPotential(p), bestOtherPotential(p).value)
  return [...cands].sort((a, b) => best(b) - best(a)).slice(0, n).map((p) => p.id)
}

// ── Late-game roles (재능 설계 2판) ─────────────────────────

/**
 * Name a closer and a pinch hitter from what the team knows about its players' talents
 * (`known`): a 강심장 reliever closes, a 클러치 bench bat pinch-hits. Explicit ids (the user's
 * choice) win when they are eligible. The closer leaves the regular bullpen.
 */
export function assignRoles(
  l: Lineup, players: readonly Player[], known: (p: Player) => readonly string[],
  closerId: string | null = null, pinchId: string | null = null,
): Lineup {
  const relievers = l.bullpen
  const closer = relievers.find((p) => p.id === closerId)
    ?? (closerId === null ? relievers.filter((p) => known(p).includes('bigHeart')).sort((a, b) => pitcherOverall(b) - pitcherOverall(a))[0] : undefined)
  const inLineup = new Set(l.batters.map((p) => p.id))
  const bench = players.filter((p) => p.position !== 'P' && !inLineup.has(p.id))
  const pinch = bench.find((p) => p.id === pinchId)
    ?? (pinchId === null ? bench.filter((p) => known(p).includes('clutch')).sort((a, b) => battingValue(b) - battingValue(a))[0] : undefined)
  return {
    ...l,
    bullpen: closer ? relievers.filter((p) => p !== closer) : relievers,
    ...(closer ? { closer } : {}),
    ...(pinch ? { pinchHitter: pinch } : {}),
  }
}

/** Catchers remember the pitchers they caught this month (포수 리드 synergy). */
export function recordBattery(l: Lineup): void {
  const c = l.batters.find((p) => p.position === 'C')
  if (!c) return
  const b = (c.battery ??= {})
  for (const p of [l.ace, l.closer, ...(l.setup?.length ? l.setup : l.bullpen.slice(0, 2))]) if (p) b[p.id] = (b[p.id] ?? 0) + 1
  const ids = Object.keys(b)
  if (ids.length > 12) for (const id of ids.sort((x, y) => b[x] - b[y]).slice(0, ids.length - 12)) delete b[id]
}
