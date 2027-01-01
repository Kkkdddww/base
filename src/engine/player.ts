// Player: grades, position overall/potential, aptitude, realization, generation (CLAUDE.md §4).

import {
  ADAPTATION, APTITUDE, CAP_STAT_SD, CURRENT_GRADE_MIN, GRADES, GROWTH_TYPE_SHARE, HIDDEN_STAT,
  MENTAL_TIER, OFF_ROLE_CAP_DROP, PITCHER_WEIGHTS, POSITION_GROUP, POSITION_WEIGHTS,
  LEADS, POTENTIAL_GRADE_MIN, POTENTIAL_GRADE_VALUE, REALIZATION, START_STAT_SPREAD,
  type PotentialDistribution,
} from './constants.ts'
import { chance, createRng, hashString, normal, pick, uniform, type Rng } from './rng.ts'
import { rollPersonality } from './personality.ts'
import { rollTalents } from './talent.ts'
import {
  BAT_STATS, FIELD_POSITIONS, PITCH_STATS,
  type BatStat, type Career, type FieldPos, type Grade, type GrowthType, type PitchStat, type Player,
  type Position, type SchoolYear, type StatValue,
} from './types.ts'

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

// ── Grades (§4.2) ───────────────────────────────────────────

export function currentGrade(value: number): Grade {
  for (const g of GRADES) if (value >= CURRENT_GRADE_MIN[g]) return g
  return 'F'
}

export function potentialGrade(cap: number): Grade {
  for (const g of GRADES) if (cap >= POTENTIAL_GRADE_MIN[g]) return g
  return 'F'
}

/** S=0 … F=6. Larger = worse. */
export const gradeIndex = (g: Grade) => GRADES.indexOf(g)

// ── Overall (§4.3) ──────────────────────────────────────────

export type Which = 'cur' | 'cap'

/** Aptitude in effect at `pos`, including adaptation after a position change (§4.5). */
export function effectiveAptitude(p: Player, pos: FieldPos): number {
  const apt = p.aptitude[pos]
  const a = p.adaptation
  if (a && a.to === pos && a.elapsed < a.months) {
    return apt * (ADAPTATION.startFactor + (1 - ADAPTATION.startFactor) * (a.elapsed / a.months))
  }
  return apt
}

/**
 * Batting-side overall at a position. With which='cap' this is the position potential.
 * Potential always uses full aptitude (adaptation is temporary); current uses effective aptitude.
 */
export function fieldOverall(p: Player, pos: FieldPos | 'DH', which: Which = 'cur'): number {
  const w = POSITION_WEIGHTS[pos]
  const v = (s: BatStat) => p.bat[s][which]
  const base = w.contact * v('contact') + w.power * v('power') + w.speed * v('speed')
  if (pos === 'DH') return clamp(base, 0, 100)
  const apt = which === 'cap' ? p.aptitude[pos] : effectiveAptitude(p, pos)
  return clamp(base + (w.defense * v('defense') + w.arm * v('arm')) * apt, 0, 100)
}

export function pitcherOverall(p: Player, which: Which = 'cur'): number {
  let sum = 0
  for (const s of PITCH_STATS) sum += PITCHER_WEIGHTS[s] * p.pitch[s][which]
  return clamp(sum, 0, 100)
}

/** Overall at an assigned position ('P' → pitcher overall). */
export function overallAt(p: Player, pos: Position, which: Which = 'cur'): number {
  return pos === 'P' ? pitcherOverall(p, which) : fieldOverall(p, pos, which)
}

/** The player's overall at their current position — the number behind "현재 등급". */
export const currentOverall = (p: Player) => overallAt(p, p.position, 'cur')
/** Ceiling at their current position — the number behind "최대 잠재력". */
export const currentPotential = (p: Player) => overallAt(p, p.position, 'cap')

/** Potential at every field position plus pitcher, for the player card (§10). */
export function potentialsByPosition(p: Player): Record<FieldPos | 'P', number> {
  const out = {} as Record<FieldPos | 'P', number>
  for (const pos of FIELD_POSITIONS) out[pos] = fieldOverall(p, pos, 'cap')
  out.P = pitcherOverall(p, 'cap')
  return out
}

/** Best potential among positions other than the current one (for the orange "convert?" hint). */
export function bestOtherPotential(p: Player): { pos: FieldPos | 'P'; value: number } {
  let best: { pos: FieldPos | 'P'; value: number } = { pos: 'P', value: -1 }
  for (const [pos, value] of Object.entries(potentialsByPosition(p)) as [FieldPos | 'P', number][]) {
    if (pos !== p.position && value > best.value) best = { pos, value }
  }
  return best
}

// ── Hidden factors (§4.6) ───────────────────────────────────

export function realization(p: Pick<Player, 'effort' | 'mental'>): number {
  const r = REALIZATION.base + REALIZATION.effort * p.effort + REALIZATION.mental * p.mental
  return clamp(r, REALIZATION.min, REALIZATION.max)
}

export type MentalTier = 'strong' | 'normal' | 'weak'
export function mentalTier(mental: number): MentalTier {
  if (mental >= MENTAL_TIER.strongMin) return 'strong'
  if (mental < MENTAL_TIER.weakBelow) return 'weak'
  return 'normal'
}

// ── Generation (§4.4, §4.7) ─────────────────────────────────

export type PotentialLetter = keyof PotentialDistribution

export function rollPotentialGrade(rng: Rng, dist: PotentialDistribution): PotentialLetter {
  let x = rng.next()
  for (const g of ['S', 'A', 'B', 'C', 'D'] as const) {
    x -= dist[g]
    if (x < 0) return g
  }
  return 'D'
}

/** A uniform value inside a potential grade's band (S: 85–95). */
export function potentialValueInBand(rng: Rng, g: PotentialLetter): number {
  const center = POTENTIAL_GRADE_VALUE[g]
  return uniform(rng, center - 5, center + 4.99)
}

export interface GenerateOptions {
  schoolYear: SchoolYear
  /** Role the player arrives with: a field position or 'P'. */
  role: FieldPos | 'P'
  /** Target ceiling at `role` (e.g. potentialValueInBand(...)). */
  potential: number
  /** Target overall at `role` right now. */
  current: number
  /**
   * Force the "misplaced" pattern (§4.4): true = always, false = never,
   * undefined = 15% chance. Only applies to fielders.
   */
  misplaced?: boolean
  /** Stat whose cap gets +5 (school color, §7.3). */
  schoolColorStat?: BatStat | PitchStat
  name?: string
}

function rollGrowthType(rng: Rng): GrowthType {
  const x = rng.next()
  if (x < GROWTH_TYPE_SHARE.early) return 'early'
  if (x < GROWTH_TYPE_SHARE.early + GROWTH_TYPE_SHARE.normal) return 'normal'
  return 'late'
}

function rollAptitude(rng: Rng, own: FieldPos | null): Record<FieldPos, number> {
  const apt = {} as Record<FieldPos, number>
  for (const pos of FIELD_POSITIONS) {
    let range: readonly [number, number]
    if (own === null) range = APTITUDE.otherGroup
    else if (pos === own) range = APTITUDE.own
    else if (POSITION_GROUP[pos] === POSITION_GROUP[own]) range = APTITUDE.sameGroup
    else range = APTITUDE.otherGroup
    apt[pos] = uniform(rng, range[0], range[1])
  }
  return apt
}

function rollCaps<K extends string>(rng: Rng, keys: readonly K[], center: number): Record<K, number> {
  const out = {} as Record<K, number>
  for (const k of keys) out[k] = clamp(normal(rng, center, CAP_STAT_SD), 15, 100)
  return out
}

/**
 * Scale a set of caps so the weighted overall hits `target` exactly.
 * Overall is linear in the stats, so one multiplier does it (then clamp to 100).
 */
function scaleTo<K extends string>(values: Record<K, number>, overallOf: (v: Record<K, number>) => number, target: number) {
  for (let i = 0; i < 4; i++) {
    const now = overallOf(values)
    if (now <= 0) break
    const k = target / now
    for (const key of Object.keys(values) as K[]) values[key] = clamp(values[key] * k, 1, 100)
  }
}

function toStatValues<K extends string>(rng: Rng, caps: Record<K, number>, ratio: number): Record<K, StatValue> {
  const out = {} as Record<K, StatValue>
  for (const k of Object.keys(caps) as K[]) {
    const cap = caps[k]
    const start = clamp(cap * ratio * (1 + uniform(rng, -START_STAT_SPREAD, START_STAT_SPREAD)), 1, cap)
    out[k] = { start, cur: start, cap }
  }
  return out
}

const weightedBat = (pos: FieldPos | 'DH', apt: number) => (v: Record<BatStat, number>) => {
  const w = POSITION_WEIGHTS[pos]
  return w.contact * v.contact + w.power * v.power + w.speed * v.speed + (w.defense * v.defense + w.arm * v.arm) * apt
}
const weightedPitch = (v: Record<PitchStat, number>) =>
  PITCH_STATS.reduce((s, k) => s + PITCHER_WEIGHTS[k] * v[k], 0)

export function generatePlayer(rng: Rng, opts: GenerateOptions): Player {
  const { role, potential, current } = opts
  const isPitcher = role === 'P'
  const own = isPitcher ? null : role
  const aptitude = rollAptitude(rng, own)

  // Misplaced fielder: weak at the current spot, strong somewhere in another group (not 1B).
  const misplaced = own !== null && (opts.misplaced ?? chance(rng, APTITUDE.misplacedChance))
  let hidden: FieldPos | null = null
  if (misplaced && own) {
    aptitude[own] = uniform(rng, ...APTITUDE.misplacedOwn)
    hidden = pick(rng, FIELD_POSITIONS.filter((p) => p !== '1B' && POSITION_GROUP[p] !== POSITION_GROUP[own]))
    aptitude[hidden] = uniform(rng, ...APTITUDE.misplacedHidden)
  }

  // Caps: role set hits `potential` exactly; the off-role set sits lower.
  const offCenter = potential - uniform(rng, ...OFF_ROLE_CAP_DROP)
  const batCaps = rollCaps(rng, BAT_STATS, isPitcher ? offCenter : potential)
  const pitchCaps = rollCaps(rng, PITCH_STATS, isPitcher ? potential : offCenter)
  if (opts.schoolColorStat) {
    const s = opts.schoolColorStat
    if (s in batCaps) batCaps[s as BatStat] += 5
    else pitchCaps[s as PitchStat] += 5
  }
  if (isPitcher) {
    scaleTo(pitchCaps, weightedPitch, potential)
  } else {
    scaleTo(batCaps, weightedBat(own!, aptitude[own!]), potential)
  }
  // Misplaced: boost arm/defense (the hint), then re-scale so only the hidden position gains (§4.4).
  if (hidden) {
    batCaps.arm = clamp(batCaps.arm + uniform(rng, ...APTITUDE.misplacedArmCapBonus), 1, 100)
    batCaps.defense = clamp(batCaps.defense + uniform(rng, ...APTITUDE.misplacedDefenseCapBonus), 1, 100)
    // Pull the current-position potential back to target: the bonus must show up elsewhere, not here.
    scaleTo(batCaps, weightedBat(own!, aptitude[own!]), potential)
  }
  // Velocity tracks arm strength for fielders (a strong-armed outfielder can become a pitcher, §4.5).
  if (!isPitcher) pitchCaps.velo = clamp((pitchCaps.velo + batCaps.arm) / 2, 1, 100)

  const ratio = clamp(current / Math.max(potential, 1), 0.05, 1)
  const bat = toStatValues(rng, batCaps, ratio)
  const pitch = toStatValues(rng, pitchCaps, ratio)
  // Pin current overall at the role exactly to `current` by scaling start values.
  const pinStart = <K extends string>(set: Record<K, StatValue>, overallOf: (v: Record<K, number>) => number) => {
    const starts = {} as Record<K, number>
    for (const k of Object.keys(set) as K[]) starts[k] = set[k].start
    scaleTo(starts, overallOf, current)
    for (const k of Object.keys(set) as K[]) {
      const v = Math.min(starts[k], set[k].cap)
      set[k] = { start: v, cur: v, cap: set[k].cap }
    }
  }
  if (isPitcher) pinStart(pitch, weightedPitch)
  else pinStart(bat, weightedBat(own!, aptitude[own!]))

  const id = `p${(rng.next() * 2 ** 32 >>> 0).toString(36)}${(rng.next() * 2 ** 32 >>> 0).toString(36)}`
  const p: Player = {
    id,
    name: opts.name ?? randomName(rng),
    schoolYear: opts.schoolYear,
    position: role,
    bat,
    pitch,
    twoWay: false,
    aptitude,
    mental: clamp(Math.round(normal(rng, HIDDEN_STAT.mean, HIDDEN_STAT.sd)), 0, 100),
    effort: clamp(Math.round(normal(rng, HIDDEN_STAT.mean, HIDDEN_STAT.sd)), 0, 100),
    growthType: rollGrowthType(rng),
    adaptation: null,
    conversions: [],
    focus: [],
    entry: { overall: current, potential, position: role },
    talents: rollTalents(id, role),
    career: emptyCareer(),
  }
  p.personality = rollPersonality(id, p.mental, p.effort, potential)
  return p
}

export function emptyCareer(): Career {
  return { monthsStarter: 0, monthsBench: 0, monthlyGain: [], exposure: 0, highlights: 0, officialAb: 0, officialH: 0 }
}

// ── Names ───────────────────────────────────────────────────
// Random fictional names. Never reproduce a character name from the source drama (CLAUDE.md §1).

const FAMILY = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '류', '홍', '전', '고', '문', '양', '손', '배', '백', '허', '남', '노']
const GIVEN_A = ['민', '서', '도', '하', '지', '준', '현', '태', '우', '건', '시', '은', '재', '유', '승', '성', '동', '한', '주', '규', '진', '영', '선', '찬', '호']
const GIVEN_B = ['준', '우', '호', '진', '현', '혁', '민', '빈', '율', '원', '석', '훈', '수', '찬', '결', '안', '겸', '온', '후', '한', '규', '범', '철', '윤', '환']
/** Names the generator must never draw, kept as hashes so the names themselves are not in the code. */
const BLOCKED_NAMES = new Set([618197431, 658639861])
/** Well-known real ballplayers the three lists could spell (v2.3: no real person's name on a screen), hashed the same way. */
export const REAL_NAMES: ReadonlySet<number> = new Set(`
  4d8mb 9lux2 nvwy3 tulr7 v28zk 1cd10h 1yf4kv 1ygw93 23mf4a 26zfp8 2kjzhv 32t2lk 3a5g0n 3vuo7f 44fr9w 45l8r7 48ecdt 497rr0 4f5g2r
  4g1b4p 4ueta0 50hdbz 5fmwjr 5l0etb 5mveym 5vna5k 6b6kbw 6crv6b 6nb9j1 6qf7dc 6xukiv 79lamf 7kzpog 7qrszw 7uscu3 86c2u5 8i3g67
  92eg0i 97fica 9dtomq 9lt5hv 9nfo4b 9v6vby 9wb0cz a2czlb a6ge3c aa96rm aesd3m amrjdz avaju0 azj4ji b06ve2 bgi8zz bim2o9 bnr2oy
  c2iz4j c4vpz3 cac2sj cv4aji d5wdq7 d8x3b3 dasq9v ddee10 de3a0c deuucg dgnlr3 di8547 e6m8b7 ea55df eu12yu euz7hw f2by0z fbshop
  fvzvm1 fybsco g5rarm ghs000 gkv1tj gv3fv3 gwk87o h17q2f hec628 hg64tr hudxak i32sje i88bey ig87lf ippjbv j3519n jmn1tt kg0pmp
  kkpq2r ksix9c kta1t1 ktm9cr l1nrny lmrps3 lpottv m1ze5r m2jfjw m57c5z miz2gy mn5k3l mu80so mxg0si n1ccfn oj7dgf ozodqq p2o3kj
  p3mcbj p6z0em p82z2z p973cz pgq2os pn6rs2 pwp498 qd6v9r qn8ox8 qvkvy7 ra1hej rgk9ex roz20f rw2xtn s1i8yd sffw77 sy2ywr sz1fss
  ti1hzn tpx22b tt0310 udkq82 unbaiv usjokn usnwdf uv7l9z uzkw5e v3tei1 v5g1f3 v8w52q vfof9k vqygnv vu3ntn vva63u vwiync w05yjj
  wxi7c3 xfrtq7 xxjk02 xxkuib yg60z4 zes4fz zij69j zjxgie zoohvo 105iwg4 10cur0z 10ln7wb 119holw 11e4ou4 11hxorf 11vukmz 12meret
  12z29w4 137ydfa 13axzut 1431xkj 159qn6f 15xnqcc 15yq6zv 160h1np 162xcog 16bhij9 16fxscr 16i9gym 16q8tpr 16qs6qn 16tcffm 1703zl7
  174nijk 17fxf57 17sifyc 17xvbuc 17xvvyo 184reua 189rwxw 191a0oo 1971fgj 19n11xg 19q7fxj 1aa5m6f 1b7i742 1bf41zy 1bm7cen 1bp4x0q
  1bu9zq3 1c09v94 1cyc942 1da3eox 1deuuxu 1diqphg 1e2kbjz 1eeyca3 1ef6tpq 1ezjk7h 1f093bv 1fcrq3m 1fip3b3 1fwas0o 1fxa90w 1g6fmmy
  1gccvly 1gfvkmf 1gmvgqu 1goca1a 1hey44q 1hgy3ob 1hjv9d3 1ht42nv 1hwxavs 1idiqlf 1ihq7wu 1iylrk7 1iypk97 1janygb 1jn8daa 1jrgrh8
  1jtftg4 1jw9tj4 1k10ogo 1k55fdk 1k7nc0b 1k8xknb 1kc6mm0 1kkys38 1kwjrz2 1l7lrhf 1ld01j2 1lo48gy 1lpzqz3 1mjfcpr 1mkto8m 1mn5fxf
  1mqgn26 1mrnesq 1nmdb1z 1nnp7bv 1ns0smw 1oae6vu 1oi6k3r 1ow9z6r 1oyxs27 1pb47x6 1py3tel 1q7zcxn 1qie2xq 1qr1jo4 1qup7o7 1r5geya
  1r9uhgj 1rbc8yp 1rnvr5h 1s5peoi 1s90zai 1sg83t0 1t1us4q 1t4ad5b 1t8frlt 1teff2f 1tgnt2v 1tm3u94 1tus8b0 1tuydbi 1tv6446 1u4yguz
  1u76sxv 1uqwfrm 1ury0rn 1uugf4y 1uxpnz6 1v4i0ay 1v5ykiw 1vxel3q 1wi49ff 1xcp208 1xdt1xm 1xe4wbr 1xkvh1q 1xlmw53 1xwoieo 1y5psuf
  1y842mt
`.trim().split(/\s+/).map((x) => parseInt(x, 36)))
const LEAD_NAMES = new Set<string>(Object.values(LEADS).map((l) => l.name))

export function randomName(rng: Rng): string {
  for (;;) {
    const name = pick(rng, FAMILY) + pick(rng, GIVEN_A) + pick(rng, GIVEN_B)
    if (BLOCKED_NAMES.has(hashString(name)) || LEAD_NAMES.has(name) || name[1] === name[2]) continue
    // A real player's name is drawn again from a seed of its own, so nobody else's roll moves.
    return REAL_NAMES.has(hashString(name)) ? randomName(createRng(hashString(name))) : name
  }
}

