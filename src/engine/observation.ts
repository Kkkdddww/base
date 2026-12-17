// Observation (고도화 2단계): how the manager finds talents. Evidence comes from what a player
// actually does, never from a "reveal" roll:
//   - 훈련 관찰 (1 point): watches the player's own area (pitching, or batting and fielding).
//   - 집중 분석 (2 points): every area, and the subtle talents (릴리스, 선구안) best.
//   - 포지션 테스트 (1 point): tries him at another spot. The only way to see 강속구 in a fielder
//     (mound) or 포수 리드 in a non-catcher (behind the plate). Also shows his potential there.
//   - 경기 관찰 (free, automatic): official games. Close late at-bats, walks, strikeouts, innings,
//     games caught — only players who play build this evidence.
// Each monthly look at the same player in a school year counts less (×0.7, ×0.49, …), and every
// manual look also yields one plain fact (other-position potential, growth timing, work habits),
// so looking at a player with no talent is never wasted.

import { SCENES } from './clues.ts'
import { CLUTCH, OBSERVATION, PERSONALITY, POSITION_GROUP, TALENT } from './constants.ts'
import { addEvidence, dated, noteLooked, proveTalent, type DiscoveryBook, type StageChange } from './discovery.ts'
import type { GameEvent } from './game.ts'
import { createRng, deriveSeed, hashString, pick, uniform } from './rng.ts'
import { addExperience, type LevelUp } from './mastery.ts'
import { roleLocked, TALENTS, type TalentArea, type TalentId } from './talent.ts'
import type { FieldPos, Lineup, Month, Player, Position } from './types.ts'

export type ObservationKind = 'training' | 'analysis' | 'positionTest'
export const OBSERVATION_COST: Record<ObservationKind, number> = { training: 1, analysis: 2, positionTest: 1 }
export const OBSERVATION_LABEL: Record<ObservationKind, string> = { training: '훈련 관찰', analysis: '집중 분석', positionTest: '포지션 테스트' }

export interface ObservationState {
  /** Month index these points belong to. */
  monthIndex: number
  points: number
  /** `${playerId}:${kind}` done this month (each kind once per player per month). */
  done: string[]
  /** Manual looks in the current school year, by player id (all kinds) and `${id}:${kind}` (diminishing returns). */
  looks: Record<string, number>
  lookYear: number
  /** Plain facts learned per player (shown on the card), newest last. */
  facts: Record<string, string[]>
  /** Players whose every position potential has been seen (no ad needed). */
  revealed: string[]
}

export function newObservation(monthIndex: number, runYear: number): ObservationState {
  return { monthIndex, points: OBSERVATION.pointsPerMonth, done: [], looks: {}, lookYear: runYear, facts: {}, revealed: [] }
}

/** Start a new month's budget (called by advanceMonth); a new school year resets diminishing returns. */
export function refreshObservation(o: ObservationState, monthIndex: number, runYear: number, bonusPoints = 0): void {
  o.monthIndex = monthIndex
  o.points = OBSERVATION.pointsPerMonth + bonusPoints
  o.done = []
  if (o.lookYear !== runYear) {
    o.looks = {}
    o.lookYear = runYear
  }
}

export interface ObservationContext {
  book: DiscoveryBook
  obs: ObservationState
  runSeed: number
  monthIndex: number
  runYear: number
  month: Month
}

export interface ObservationResult {
  /** What the manager saw, one or two lines. */
  lines: string[]
  changes: StageChange[]
}

export function canObserve(o: ObservationState, playerId: string, kind: ObservationKind): boolean {
  return o.points >= OBSERVATION_COST[kind] && !o.done.includes(`${playerId}:${kind}`)
}

/** How well each look sees each area. */
const AREA_WEIGHT: Record<'training' | 'analysis', (p: Player) => Record<TalentArea, number>> = {
  training: (p) => (p.position === 'P'
    ? { pitch: 1, bat: 0, field: 0, mind: 0.3 }
    : { pitch: 0, bat: 0.8, field: 0.8, mind: 0.3 }),
  analysis: (p) => (p.position === 'P'
    ? { pitch: 1, bat: 0.3, field: 0.3, mind: 0.6 }
    : { pitch: 0.3, bat: 1, field: 1, mind: 0.6 }),
}
/** Subtle talents a careful analysis catches better. */
const ANALYSIS_EXTRA: Partial<Record<TalentId, number>> = { release: 1.4, batEye: 1.4 }

/** What a role-locked talent looks like from outside: it says where to test, never what it is. */
const LOCKED_HINT: Partial<Record<TalentId, string>> = {
  fireball: '송구가 유난히 묵직하다. 마운드에 세워 보면 어떨까',
  catcherLead: '투수들이 유독 이 선수 말을 잘 따른다. 포수 자리에 앉혀 보면 어떨까',
}

function testWeight(id: TalentId, pos: FieldPos | 'P', p: Player): number {
  if (pos === 'P') return id === 'fireball' ? 1.6 : id === 'rubberArm' || id === 'release' ? 0.6 : 0
  if (id === 'catcherLead') return pos === 'C' ? 1.6 : 0
  if (id === 'range') return ['SS', 'CF', '2B'].includes(pos) ? 1.2 : 0.5
  if (id === 'fireball' && p.position !== 'P') return 0
  return 0
}

/**
 * Spend points to look at a player (own, freshman candidate or transfer offer). Mutates the
 * discovery book and the observation state. Throws when the look is not allowed.
 */
export function observe(ctx: ObservationContext, p: Player, kind: ObservationKind, testPos?: FieldPos | 'P'): ObservationResult {
  const o = ctx.obs
  if (!canObserve(o, p.id, kind)) throw new Error('observation not available')
  if (kind === 'positionTest' && (!testPos || testPos === p.position)) throw new Error('choose another position to test')
  o.points -= OBSERVATION_COST[kind]
  o.done.push(`${p.id}:${kind}`)
  // Repeating the same kind of look fades; a different angle (a test, an analysis) is fresh.
  // Also any earlier look at the same player fades a little, so piling every kind of look on one
  // player each month is not the best use of points.
  const key = `${p.id}:${kind}`
  const looks = o.looks[key] ?? 0
  const anyLooks = o.looks[p.id] ?? 0
  o.looks[key] = looks + 1
  o.looks[p.id] = anyLooks + 1
  const fade = OBSERVATION.repeatFade ** looks * OBSERVATION.playerFade ** anyLooks
  const rng = createRng(deriveSeed(ctx.runSeed, hashString(`${p.id}:${kind}:${ctx.monthIndex}`)))
  // 천재형: what he has shows readily.
  const amount = OBSERVATION.amount[kind] * (p.personality === 'genius' ? PERSONALITY.geniusEvidence : 1)
  const note = (text: string) => dated(ctx.runYear, ctx.month, text)
  const lines: string[] = []
  const changes: StageChange[] = []

  // Evidence for each real talent, weighted by how well this look sees it.
  ;(p.talents ?? []).forEach((t, i) => {
    const locked = kind !== 'positionTest' && roleLocked(t.id, p)
    const w = kind === 'positionTest'
      ? testWeight(t.id, testPos!, p)
      : locked ? TALENT.lockedHintWeight : AREA_WEIGHT[kind](p)[TALENTS[t.id].area] * (kind === 'analysis' ? ANALYSIS_EXTRA[t.id] ?? 1 : 1)
    if (w <= 0) return
    const ev = amount * w * fade * uniform(rng, 0.7, 1.3)
    const c = addEvidence(ctx.book, p, i, ev, note(LOOK_NOTE[kind](t.id, testPos)), locked ? LOCKED_HINT[t.id] : undefined, ctx.monthIndex)
    if (c) changes.push(c)
  })
  // A look with nothing to find may still (rarely, once a year) throw up a false lead.
  const area: TalentArea = kind === 'positionTest' ? (testPos === 'P' ? 'pitch' : 'field') : p.position === 'P' ? 'pitch' : pick(rng, ['bat', 'field'] as const)
  const f = noteLooked(ctx.book, p, amount * fade, ctx.runYear, area, note(LOOK_NOTE[kind](null, testPos)))
  if (f) changes.push(f)
  // Said whenever nothing visible changed, talent or not: its absence must not give a hidden talent away.
  if (changes.length === 0) lines.push(`${p.name}: ${OBSERVATION_LABEL[kind]}에서 눈에 띄는 점은 없었다`)

  // One plain fact per look, so a player without talents is still worth watching.
  const fact = plainFact(ctx, p, kind, testPos, rng)
  if (fact) {
    ;(o.facts[p.id] ??= []).push(note(fact))
    if (o.facts[p.id].length > OBSERVATION.maxFacts) o.facts[p.id].shift()
    lines.push(`${p.name}: ${fact}`)
  }
  lines.push(...changes.map((c) => c.text))
  return { lines, changes }
}

const LOOK_NOTE: Record<ObservationKind, (id: TalentId | null, pos?: FieldPos | 'P') => string> = {
  training: (id) => (id && TALENTS[id].area === 'pitch' ? '불펜 투구를 지켜봤다' : id && TALENTS[id].area === 'mind' ? '훈련 중 표정을 지켜봤다' : '훈련을 지켜봤다'),
  analysis: () => '영상을 돌려 보며 자세히 분석했다',
  positionTest: (_id, pos) => (pos === 'P' ? '마운드에 세워 봤다' : pos === 'C' ? '포수 미트를 끼워 봤다' : '다른 자리에 세워 봤다'),
}

function plainFact(ctx: ObservationContext, p: Player, kind: ObservationKind, testPos: FieldPos | 'P' | undefined, rng: ReturnType<typeof createRng>): string | null {
  const o = ctx.obs
  if (kind === 'positionTest' || (kind === 'training' && !o.revealed.includes(p.id))) {
    if (!o.revealed.includes(p.id)) {
      o.revealed.push(p.id)
      return kind === 'positionTest' && testPos ? '여러 자리에 세워 보니 포지션별 그릇이 보인다' : '훈련을 보니 다른 포지션에서의 그릇도 보인다'
    }
    if (kind === 'positionTest') return null
  }
  const known = o.facts[p.id] ?? []
  if (!known.some((f) => f.includes(GROWTH_FACT[p.growthType]))) return GROWTH_FACT[p.growthType]
  // Work habits: a scene that is right most of the time (§9 단서).
  const truth = p.effort >= 60 ? 'effortHigh' : p.effort <= 40 ? 'effortLow' : null
  const kindOf = truth && rng.next() < 0.75 ? truth : pick(rng, ['effortHigh', 'effortLow'] as const)
  return pick(rng, SCENES[kindOf])
}

const GROWTH_FACT: Record<Player['growthType'], string> = {
  early: '또래보다 몸이 일찍 완성된 편이다',
  normal: '성장 속도는 또래와 비슷해 보인다',
  late: '아직 몸이 덜 여물었다. 늦게 필 수도 있다',
}

// ── Game observation (free, automatic) ──────────────────────

interface GameLine {
  clutchPa: number
  clutchHits: number
  bb: number
  k: number
  /** Per game: outs as a pitcher, strikeouts, hits allowed in the first 9 batters faced, batters faced. */
  pitched: { outs: number; k: number; earlyHits: number; earlyFaced: number }[]
  closerIn: number
  gamesBb2: number
}

const HIT = new Set(['1B', 'XBH', 'HR'])

function linesFrom(games: { events: GameEvent[]; ourHalf: 'home' | 'away' }[]): Map<string, GameLine> {
  const out = new Map<string, GameLine>()
  const line = (id: string) => {
    let l = out.get(id)
    if (!l) out.set(id, (l = { clutchPa: 0, clutchHits: 0, bb: 0, k: 0, pitched: [], closerIn: 0, gamesBb2: 0 }))
    return l
  }
  for (const g of games) {
    const bbs = new Map<string, number>()
    const pitch = new Map<string, { outs: number; k: number; earlyHits: number; earlyFaced: number }>()
    for (const e of g.events) {
      if (e.kind === 'closer' && e.half !== g.ourHalf) line(e.pitcher).closerIn++
      if (e.kind !== 'pa') continue
      if (e.half === g.ourHalf) {
        const l = line(e.batter)
        if (e.clutch) {
          l.clutchPa++
          if (HIT.has(e.result)) l.clutchHits++
        }
        if (e.result === 'BB') {
          l.bb++
          bbs.set(e.batter, (bbs.get(e.batter) ?? 0) + 1)
        }
        if (e.result === 'K') l.k++
      } else {
        const pl = pitch.get(e.pitcher) ?? { outs: 0, k: 0, earlyHits: 0, earlyFaced: 0 }
        pitch.set(e.pitcher, pl)
        if (e.result === 'K') pl.k++
        if (e.result === 'K' || e.result === 'OUT') pl.outs++
        if (pl.earlyFaced < TALENT.effect.releaseBatters) {
          pl.earlyFaced++
          if (HIT.has(e.result)) pl.earlyHits++
        }
        if (e.clutch) line(e.pitcher).clutchPa++
      }
    }
    for (const [id, n] of bbs) if (n >= 2) line(id).gamesBb2++
    for (const [id, pl] of pitch) line(id).pitched.push(pl)
  }
  return out
}

/**
 * Evidence from this month's official games for the user's players. `lineup` is how the team took
 * the field (who caught, who played short or center). Proven talents (stage 4) come from here only.
 */
export function gameEvidence(
  ctx: ObservationContext, players: readonly Player[], lineup: Lineup,
  games: { events: GameEvent[]; ourHalf: 'home' | 'away' }[],
): (StageChange | LevelUp)[] {
  if (games.length === 0) return []
  const W = OBSERVATION.game
  const lines = linesFrom(games)
  const out: (StageChange | LevelUp)[] = []
  const note = (text: string) => dated(ctx.runYear, ctx.month, text)
  const fieldPos = new Map(lineup.batters.map((p) => [p.id, p.position]))
  for (const p of players) {
    const l = lines.get(p.id)
    const pos: Position | undefined = fieldPos.get(p.id)
    ;(p.talents ?? []).forEach((t, i) => {
      let ev = 0
      let text = ''
      let proof: string | null = null
      switch (t.id) {
        case 'clutch':
          if (!l?.clutchPa) break
          ev = l.clutchPa * W.clutchPa + l.clutchHits * W.clutchHit
          text = `접전 후반 타석 ${l.clutchPa}번, 안타 ${l.clutchHits}개`
          if (l.clutchHits > 0) proof = '접전 후반에 안타를 쳐 냈다'
          break
        case 'bigHeart':
          if (!l?.clutchPa && !l?.closerIn) break
          ev = (l.clutchPa ?? 0) * W.bigHeartPa + (l.closerIn ?? 0) * W.closerIn
          text = l.closerIn ? `마무리로 ${l.closerIn}번 마운드에 올랐다` : `접전 후반 ${l.clutchPa}번, 표정 하나 바뀌지 않았다`
          if (l.closerIn || l.clutchHits) proof = l.closerIn ? '마무리로 경기를 지켜 냈다' : '접전에서 흔들리지 않았다'
          break
        case 'batEye':
          if (!l?.bb) break
          ev = l.bb * W.walk
          text = `볼넷 ${l.bb}개, 삼진 ${l.k}개`
          if (l.gamesBb2 > 0) proof = '한 경기에 볼넷을 두 개 이상 골라 냈다'
          break
        case 'fireball':
          if (!l?.pitched.length || p.position !== 'P') break
          ev = l.pitched.reduce((a, g) => a + g.k, 0) * W.strikeout
          text = `삼진 ${l.pitched.reduce((a, g) => a + g.k, 0)}개`
          if (l.pitched.some((g) => g.k >= W.fireballProofK)) proof = `한 경기 삼진 ${W.fireballProofK}개 이상`
          break
        case 'release':
          if (!l?.pitched.length) break
          ev = l.pitched.reduce((a, g) => a + (g.earlyFaced - g.earlyHits), 0) * W.earlyOut
          text = `첫 타순을 상대로 피안타 ${l.pitched.reduce((a, g) => a + g.earlyHits, 0)}개`
          if (l.pitched.some((g) => g.earlyFaced >= 9 && g.earlyHits <= 1)) proof = '타순 한 바퀴를 안타 하나 이하로 막았다'
          break
        case 'rubberArm': {
          const starts = l?.pitched.filter((g) => g.outs >= 12).length ?? 0
          if (starts < 2) break
          ev = starts * W.rubberStart
          text = `${starts}경기를 연달아 길게 던졌다`
          proof = '연투에도 공이 떨어지지 않았다'
          break
        }
        case 'catcherLead':
          if (pos !== 'C') break
          ev = games.length * W.gameCaught
          text = `포수로 ${games.length}경기`
          if (games.length >= 2) proof = '포수로 마운드를 이끌어 경기를 잡았다'
          break
        case 'range':
          if (!pos || pos === 'DH' || pos === 'P') break
          ev = games.length * W.gameFielded * (['SS', 'CF', '2B'].includes(pos) ? 1.3 : POSITION_GROUP[pos as FieldPos] === '1B' ? 0.3 : 0.8)
          text = `${games.length}경기 수비`
          if (['SS', 'CF'].includes(pos)) proof = '넓은 범위로 안타성 타구를 걷어 냈다'
          break
      }
      if (ev <= 0) return
      const c = addEvidence(ctx.book, p, i, ev, note(`경기에서 · ${text}`), undefined, ctx.monthIndex)
      if (c) out.push(c)
      if (proof) {
        const pr = proveTalent(ctx.book, p, i, ctx.monthIndex, note(`실전 검증 · ${proof}`))
        if (pr) out.push(pr)
      }
      // 클러치 / 강심장 grow only from close-game experience (mastery.ts).
      if ((t.id === 'clutch' || t.id === 'bigHeart') && l && (l.clutchPa >= OBSERVATION.game.experiencePa || l.closerIn > 0)) {
        const up = addExperience(ctx.book, p, t.id, 1)
        if (up) out.push(up)
      }
    })
  }
  return out
}

/** Close late innings exist only from this inning on (re-exported for UI text). */
export const CLUTCH_FROM = CLUTCH.fromInning
