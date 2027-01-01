// 승부처 (v2.3 §3.4): one close, late at-bat the manager decides. First what the screens show (the
// tutorial's scripted at-bat uses the same shapes), then the real ones: finding the moment in a game of
// ours, reading the cards into marks and a hint, and telling how it went in five lines.

import { shownCard, traitOf } from './card.ts'
import { CARD, POSITION_LABEL, SHOWDOWN } from './constants.ts'
import { simulateGame, type GameOptions, type GameResult, type Moment, type Play, type Ruling, type Side } from './game.ts'
import { leadPlayerId } from './leads.ts'
import { currentGrade, pitcherOverall } from './player.ts'
import { createRng, hashString, type Rng } from './rng.ts'
import { battingValue } from './strength.ts'
import type { Lineup, Month, Player } from './types.ts'

export type AttackTactic = 'swing' | 'bunt' | 'steal' | 'pinch'
export type DefenseTactic = 'pitch' | 'infieldIn' | 'walk' | 'change'
export type Tactic = AttackTactic | DefenseTactic
export const TACTIC_LABEL: Record<Tactic, string> = {
  swing: '강공', bunt: '번트', steal: '주자 스타트', pinch: '대타',
  pitch: '정면 승부', infieldIn: '내야 앞 당기기', walk: '고의 4구', change: '투수 교체',
}

/** How a tactic fits what the cards show. Never a percentage (only 승률 엿보기 shows one). */
export type Mark = 'good' | 'even' | 'bad'
export const MARK: Record<Mark, { sign: string; label: string }> = {
  good: { sign: '◎', label: '유리' }, even: { sign: '○', label: '보통' }, bad: { sign: '△', label: '불리' },
}

export interface Situation {
  inning: number
  /** Who bats: 'away' = 초, 'home' = 말. */
  half: Side
  outs: number
  /** Runners on 1st, 2nd, 3rd. */
  bases: readonly [boolean, boolean, boolean]
  us: number
  them: number
  /** The game ended here. */
  over?: boolean
  /** 끝내기: the scoreboard lights up. */
  lit?: boolean
}

const INNING_HALF: Record<Side, string> = { away: '초', home: '말' }

/** "2사 2루", "1사 1·3루", "2사 만루", "2사 주자 없음"; "이닝 종료" and "경기 종료" once it is over. */
export function basesText(s: Pick<Situation, 'outs' | 'bases' | 'over'>): string {
  if (s.over) return '경기 종료'
  if (s.outs >= 3) return '이닝 종료'
  const on = s.bases.flatMap((b, i) => (b ? [i + 1] : []))
  const outs = s.outs === 0 ? '무사' : `${s.outs}사`
  return `${outs} ${on.length === 0 ? '주자 없음' : on.length === 3 ? '만루' : `${on.join('·')}루`}`
}

export const inningText = (s: Pick<Situation, 'inning' | 'half'>) => `${s.inning}회${INNING_HALF[s.half]}`
/** "9회말 · 2사 2루 · 0 : 1" */
export const situationText = (s: Situation) => `${inningText(s)} · ${basesText(s)} · ${s.us} : ${s.them}`

/** One line on the showdown screen: who, and what his card says right now. */
export interface ShowdownCard { role: string; name?: string; tags: string }

/** A bench bat or a reliever to choose from. */
export interface PickCard { id: string; name: string; tags: string; mark: Mark }

export interface ShowdownView {
  side: 'attack' | 'defense'
  /** "주말리그 3차전", and who we play. */
  title: string
  opponent: string
  /** Our record so far ("2승 1패"). */
  record?: string
  at: Situation
  cards: ShowdownCard[]
  hint: string
  /** `picks`: 대타 and 투수 교체 also say who. */
  options: { tactic: Tactic; mark: Mark; picks?: PickCard[] }[]
}

/** One line of the 5-step broadcast. `at` = what the scoreboard shows once this line is read. */
export interface Step { label: '상황' | '선택' | '변수' | '결과' | '여운'; text: string; at?: Situation }

/** Five lines, in order; a line that changes the scoreboard comes with the new situation. */
type Line = string | [text: string, at: Situation]
export const steps = (...lines: [Line, Line, Line, Line, Line]): Step[] =>
  (['상황', '선택', '변수', '결과', '여운'] as const).map((label, i) => {
    const x = lines[i]
    return typeof x === 'string' ? { label, text: x } : { label, text: x[0], at: x[1] }
  })

// ── The real ones ───────────────────────────────────────────

/** What the manager does: a tactic (대타 and 투수 교체 name the player), or 맡기기. */
export interface Choice { tactic: Tactic | 'auto'; playerId?: string }

/** 승률 엿보기: our chance to win this game by option (`pinch:<id>` for each card), and one weakness. */
export interface Peek { win: Record<string, number>; weakness: string }
export const peekKey = (c: Choice) => (c.playerId ? `${c.tactic}:${c.playerId}` : c.tactic)

export interface Ask { view: ShowdownView; peek: () => Peek }

/** Kept in the month report: one decision and how it went. */
export interface ShowdownNote {
  /** "9회말 2사 2루" */
  text: string
  tactic: Tactic
  auto: boolean
  mark: Mark
  edge: number
  /** Our man in it. */
  playerId: string
  good: boolean
}
/** The 5-step broadcast of a decision. */
export interface Relay { view: ShowdownView; lines: Step[]; note: ShowdownNote }

/** Who decides our showdowns (null = let this game run as it is), and what came of each, in order. */
export interface Dugout { decide: (ask: Ask) => Choice | null; relays: Relay[] }

/** What a showdown needs to know besides the two lineups. */
export interface ShowdownGame {
  us: Side
  title: string
  opponent: string
  record?: string
  month: Month
  /** Semifinal or final: one at bat and one in the field. */
  big: boolean
  /** Ours who are not in the lineup. */
  bench: readonly Player[]
  /** Names this game; everything rolled here comes from it, never from the main RNG. */
  seed: string
}

type ShowdownSide = ShowdownView['side']
type Option = ShowdownView['options'][number] & { why?: string }

const roll = (what: string) => createRng(hashString(what)).next()
const other = (s: Side): Side => (s === 'home' ? 'away' : 'home')
const letter = (v: number) => currentGrade(v)

/**
 * Play one of our games with its showdowns. The game is simulated as always (the main RNG moves exactly
 * as it would have); a decision replays it from the same start, so only what follows it can change.
 */
export function playShowdowns(rng: Rng, home: Lineup, away: Lineup, g: ShowdownGame, dugout: Dugout): { result: GameResult; notes: ShowdownNote[] } {
  const start = rng.state()
  const play = (o: Partial<GameOptions>) => simulateGame(createRng(start), home, away, { official: true, ...o })
  let seen: Moment[] = []
  const watch = (m: Moment) => { seen.push(m) }
  let result = simulateGame(rng, home, away, { official: true, watch })
  const rulings: Ruling[] = []
  const notes: ShowdownNote[] = []
  for (let m = findMoment(seen, g, null), sides: ShowdownSide[] = []; m;) {
    const now = m
    const options = readCards(now, g)
    const view = viewOf(now, g, options)
    const peek = (): Peek => ({
      weakness: weaknessOf(now, g),
      win: Object.fromEntries(options.flatMap((o) => (o.picks?.map((x) => x.id) ?? [undefined]).map((playerId) => {
        const r = ruleOn(now, g, options, { tactic: o.tactic, playerId }).ruling
        let won = 0
        for (let i = 0; i < SHOWDOWN.peekGames; i++) {
          const luck = hashString(`peek:${g.seed}:${now.index}:${i}`)
          if (play({ rulings: [...rulings, { ...r, seed: luck }], branch: { at: now.index, seed: luck + 1 } }).winner === g.us) won++
        }
        return [peekKey({ tactic: o.tactic, playerId }), won / SHOWDOWN.peekGames]
      }))),
    })
    const choice = dugout.decide({ view, peek })
    if (!choice) break
    const { ruling, note } = ruleOn(now, g, options, choice)
    rulings.push(ruling)
    sides = [...sides, view.side]
    seen = []
    result = play({ rulings, watch })
    m = sides.length < (g.big ? SHOWDOWN.perBigGame : SHOWDOWN.perGame) ? findMoment(seen, g, { after: now.index, not: sides }) : null
    const p = result.plays![rulings.length - 1]
    note.good = wentWell(p, view.side)
    notes.push(note)
    dugout.relays.push({ view, note, lines: tell(now, g, ruling, p, result, !!m) })
  }
  return { result, notes }
}

// ── The moment ──────────────────────────────────────────────

const sideOf = (m: Moment, g: ShowdownGame): ShowdownSide => (m.half === g.us ? 'attack' : 'defense')

function qualifies(m: Moment, g: ShowdownGame): boolean {
  return m.inning >= SHOWDOWN.fromInning && Math.abs(m.score.home - m.score.away) <= SHOWDOWN.maxRunDiff
    && (m.outs === 2 || !!m.bases[1] || !!m.bases[2]) && !m.busy
    && roll(`showdown:${g.seed}:${m.index}`) < SHOWDOWN.chance
    && readCards(m, g).length > 1
}

/** Close, with someone to drive in, late, and above all when one swing can end it or the last out can. */
function tension(m: Moment): number {
  const T = SHOWDOWN.tension
  const lead = m.score[m.half] - m.score[other(m.half)]
  const swing = lead + 1 + m.bases.filter(Boolean).length
  const ending = m.inning >= 9 && ((m.half === 'home' && swing > 0) || (m.outs === 2 && lead < 0 && swing >= 0))
  return Math.min(m.inning, 9) * T.inning - Math.abs(lead) + (m.bases[1] || m.bases[2] ? T.scoring : 0) + (ending ? T.ending : 0)
}

/** The tensest moment left. A big game asks once at bat and once in the field, in the order they come. */
function findMoment(seen: readonly Moment[], g: ShowdownGame, past: { after: number; not: readonly ShowdownSide[] } | null): Moment | null {
  const open = seen.filter((m) => m.index > (past?.after ?? -1) && !past?.not.includes(sideOf(m, g)) && qualifies(m, g))
  const tensest = (xs: readonly Moment[]) => xs.reduce<Moment | null>((a, b) => (a && tension(a) > tension(b) ? a : b), null)
  if (!g.big || past) return tensest(open)
  const each = (['attack', 'defense'] as const).map((s) => tensest(open.filter((m) => sideOf(m, g) === s))).filter((m) => m !== null)
  return each.sort((a, b) => a.index - b.index)[0] ?? null
}

// ── Reading the cards ───────────────────────────────────────

const S = SHOWDOWN.signal
const fits = (tactic: Tactic, why: string): Option => ({ tactic, mark: 'good', why })
const plain = (tactic: Tactic, against = false): Option => ({ tactic, mark: against ? 'bad' : 'even' })
const MARKS = ['good', 'even', 'bad'] as const
/** Best mark first. */
const byMark = (a: { mark: Mark }, b: { mark: Mark }) => MARKS.indexOf(a.mark) - MARKS.indexOf(b.mark)

/** Who can take a base: the lead runner, if the next one is free. */
function runnerToGo(m: Moment): Player | null {
  if (m.bases[1] && !m.bases[2]) return m.bases[1]
  return m.bases[0] && !m.bases[1] ? m.bases[0] : null
}

/** A hungry student of the game on the bench has gone through this pitcher's games. */
const hasStudied = (p: Player, g: ShowdownGame) => roll(`study:${g.seed}:${p.id}`) < (p.effort - SHOWDOWN.study.from) * SHOWDOWN.study.per
const waitsForOneChance = (p: Player) => p.id === leadPlayerId('nam')

const readCards = (m: Moment, g: ShowdownGame) => (sideOf(m, g) === 'attack' ? readAttack(m, g) : readDefense(m))

function readAttack(m: Moment, g: ShowdownGame): Option[] {
  const { batter: b, pitcher: p } = m
  const power = b.bat.power.cur
  const out = [m.tired ? fits('swing', '투수가 지쳤다 (체력 ↓)')
    : power >= S.strong ? fits('swing', `${b.name}, 힘이 있다 (파워 ${letter(power)})`)
      : plain('swing', power < S.slow && p.pitch.velo.cur >= S.strong)]
  if (m.bases.some(Boolean)) {
    const corner = m.fielders.filter((x) => x.position === '1B' || x.position === '3B').sort((x, y) => x.bat.speed.cur - y.bat.speed.cur)[0]
    const hands = corner?.bat.defense.cur ?? S.weak
    out.push(corner && hands < S.weak && corner.bat.speed.cur < S.slow
      ? fits('bunt', `${POSITION_LABEL[corner.position]} 발이 느리다 (수비 ${letter(hands)})`)
      : plain('bunt', hands >= S.strong || b.bat.speed.cur < S.slow))
  }
  const runner = runnerToGo(m)
  if (runner) {
    const speed = runner.bat.speed.cur
    const arm = m.catcher?.bat.arm.cur ?? S.weak
    out.push(speed >= S.weak && speed - arm >= 2 * S.gap
      ? fits('steal', arm < S.weak ? `포수 송구가 약하다 (어깨 ${letter(arm)})` : `주자 발이 빠르다 (주루 ${letter(speed)})`)
      : plain('steal', speed < S.slow || arm > speed + S.gap))
  }
  const worth = (x: Player) => battingValue(x) + (hasStudied(x, g) || waitsForOneChance(x) ? 2 * S.gap : 0)
  const bench = g.bench.filter((x) => x.position !== 'P').sort((x, y) => worth(y) - worth(x)).slice(0, SHOWDOWN.picks)
  if (bench.length) {
    const picks = bench.map((x): PickCard => ({
      id: x.id, name: x.name,
      tags: [shownCard(x, { month: g.month, cleanup: false }).label, traitOf(x), `컨택 ${letter(x.bat.contact.cur)}`, `파워 ${letter(x.bat.power.cur)}`, hasStudied(x, g) ? '상대 투수 분석' : null].filter(Boolean).join(' · '),
      mark: hasStudied(x, g) ? 'good' : waitsForOneChance(x) || battingValue(x) >= battingValue(b) - S.gap ? 'even' : 'bad',
    }))
    out.push(withPicks('pinch', picks, (x) => `${x.name}, 이 투수를 분석해 뒀다`))
  }
  return out
}

function readDefense(m: Moment): Option[] {
  const { batter: b, next, pitcher: p } = m
  const power = b.bat.power.cur
  const velo = p.pitch.velo.cur
  const speed = b.bat.speed.cur
  const contact = b.bat.contact.cur
  const out = [power < S.slow ? fits('pitch', `${m.slot + 1}번은 힘이 약하다 (파워 ${letter(power)})`)
    : contact < S.slow ? fits('pitch', `${m.slot + 1}번은 맞히는 데 약하다 (컨택 ${letter(contact)})`)
      : velo >= S.strong && power < S.strong && !m.tired ? fits('pitch', `구위로 누를 만하다 (구위 ${letter(velo)})`)
        : plain('pitch', power >= S.strong && (m.tired || velo < S.weak))]
  if (m.outs < 2 && (m.bases[2] || (m.bases[0] && m.bases[1]))) {
    out.push(speed < S.slow ? fits('infieldIn', `${m.slot + 1}번은 느리다 (주루 ${letter(speed)})`) : plain('infieldIn', speed >= S.strong || power >= S.strong))
  }
  if (!m.bases[0] && (m.bases[1] || m.bases[2])) {
    const gap = battingValue(b) - battingValue(next)
    out.push(gap >= S.gap && next.bat.power.cur < S.weak ? fits('walk', `다음 타자는 힘이 약하다 (파워 ${letter(next.bat.power.cur)})`) : plain('walk', gap < 0))
  }
  const fresh = m.fresh.slice(0, SHOWDOWN.picks)
  if (fresh.length) {
    const picks = fresh.map((x): PickCard => {
      const gap = pitcherOverall(x) - pitcherOverall(p)
      return {
        id: x.id, name: x.name, tags: `구위 ${letter(x.pitch.velo.cur)} · 제구 ${letter(x.pitch.control.cur)} · 체력 ${letter(x.pitch.stamina.cur)}`,
        mark: gap >= (m.tired ? -S.gap : S.gap) ? 'good' : gap >= -S.gap ? 'even' : 'bad',
      }
    })
    out.push(withPicks('change', picks, () => (m.tired ? '투수가 지쳤다 (체력 ↓)' : '불펜에 더 좋은 공이 있다')))
  }
  return out
}

/** A tactic with cards to choose from is worth its best card. */
function withPicks(tactic: Tactic, picks: PickCard[], why: (x: PickCard) => string): Option {
  const sorted = [...picks].sort(byMark)
  return { tactic, mark: sorted[0].mark, picks: sorted, ...(sorted[0].mark === 'good' ? { why: why(sorted[0]) } : {}) }
}

/** The one line the bench points out; which one, when several things stand out, is the game's own roll. */
function hinted(m: Moment, g: ShowdownGame, options: readonly Option[]): Option | null {
  const good = options.filter((o) => o.mark === 'good')
  return good[Math.floor(roll(`hint:${g.seed}:${m.index}`) * good.length)] ?? null
}

const pitcherTags = (p: Player, tired: boolean) =>
  `구위 ${letter(p.pitch.velo.cur)} · 제구 ${letter(p.pitch.control.cur)} · 변화구 ${letter(p.pitch.breaking.cur)} · 체력 ${tired ? '↓' : letter(p.pitch.stamina.cur)}`
const batterTags = (p: Player) => `컨택 ${letter(p.bat.contact.cur)} · 파워 ${letter(p.bat.power.cur)} · 주루 ${letter(p.bat.speed.cur)}`

function viewOf(m: Moment, g: ShowdownGame, options: readonly Option[]): ShowdownView {
  const side = sideOf(m, g)
  const runner = runnerToGo(m) ?? m.bases[2]
  const cards: ShowdownCard[] = side === 'attack'
    ? [
        { role: '상대 투수', tags: pitcherTags(m.pitcher, m.tired) },
        { role: '타자', name: m.batter.name, tags: `${shownCard(m.batter, { month: g.month, cleanup: m.slot === CARD.cleanupSlot }).label} · ${batterTags(m.batter)}` },
        ...(runner ? [{ role: `주자 ${m.bases.indexOf(runner) + 1}루`, name: runner.name, tags: `주루 ${letter(runner.bat.speed.cur)}` }] : []),
      ]
    : [
        { role: `상대 ${m.slot + 1}번`, tags: batterTags(m.batter) },
        { role: `다음 ${((m.slot + 1) % 9) + 1}번`, tags: batterTags(m.next) },
        { role: '우리 투수', name: m.pitcher.name, tags: pitcherTags(m.pitcher, m.tired) },
      ]
  return {
    side, title: g.title, opponent: g.opponent, ...(g.record ? { record: g.record } : {}), at: situationAt(m, g), cards,
    hint: hinted(m, g, options)?.why ?? '뚜렷한 약점이 안 보인다',
    options: options.map(({ tactic, mark, picks }) => ({ tactic, mark, ...(picks ? { picks } : {}) })),
  }
}

/** 승률 엿보기's one line: the softest spot across from us. */
function weaknessOf(m: Moment, g: ShowdownGame): string {
  const attack = sideOf(m, g) === 'attack'
  const spots: [string, number][] = attack
    ? [['상대 투수, 제구가 흔들린다 (제구', m.pitcher.pitch.control.cur], ['상대 투수, 변화구가 밋밋하다 (변화구', m.pitcher.pitch.breaking.cur], ['상대 포수, 어깨가 약하다 (어깨', m.catcher?.bat.arm.cur ?? 100]]
    : [['상대 타자, 맞히는 데 약하다 (컨택', m.batter.bat.contact.cur], ['상대 타자, 힘이 약하다 (파워', m.batter.bat.power.cur], ['상대 타자, 발이 느리다 (주루', m.batter.bat.speed.cur]]
  const [text, v] = spots.sort((a, b) => a[1] - b[1])[0]
  return `${text} ${letter(v)})`
}

// ── The decision ────────────────────────────────────────────

/**
 * 맡기기 follows the hint for half its worth, or lets the game run; choosing adds what the cards do not say.
 * An answer that is not offered here (the game was updated in the middle of the month) is 맡기기 too.
 */
function ruleOn(m: Moment, g: ShowdownGame, options: readonly Option[], choice: Choice): { ruling: Ruling; note: ShowdownNote } {
  const chosen = options.find((x) => x.tactic === choice.tactic)
  const auto = !chosen
  const o = chosen ?? hinted(m, g, options) ?? options[0]
  const pick = o.picks && (o.picks.find((x) => x.id === choice.playerId) ?? o.picks[0])
  const player = pick && [...g.bench, ...m.fresh].find((x) => x.id === pick.id)
  const mark = pick?.mark ?? o.mark
  const attack = sideOf(m, g) === 'attack'
  const man = player ?? (o.tactic === 'steal' ? runnerToGo(m)! : attack ? m.batter : m.pitcher)
  const E = SHOWDOWN
  const edge = auto ? (mark === 'good' ? E.edge.auto : 0)
    : E.edge[mark] + ((man.desire ?? 0) >= E.desireFrom ? E.desire : 0)
      + (o.tactic === 'pinch' ? (hasStudied(man, g) ? E.scouted : 0) + (waitsForOneChance(man) ? E.oneChance : 0) : 0)
      + (!attack && m.inning >= E.lastStandFrom && man.id === leadPlayerId('baek') ? E.lastStand : 0)
  return {
    ruling: { at: m.index, tactic: o.tactic, ...(player ? { player } : {}), edge, seed: hashString(`ruling:${g.seed}:${m.index}`) },
    note: { text: `${inningText(m)} ${basesText(situationAt(m, g))}`, tactic: o.tactic, auto, mark, edge, playerId: man.id, good: false },
  }
}

const ON_BASE = ['BB', 'E', '1B', 'XBH', 'HR']
/** At bat: a base taken, a runner moved, a run in. In the field: an out and no run. */
const wentWell = (p: Play, side: ShowdownSide): boolean =>
  side === 'attack'
    ? p.runs > 0 || (p.stole ?? (!!p.sacrificed || ON_BASE.includes(p.result ?? '')))
    : p.runs === 0 && (p.result === 'K' || p.result === 'OUT')

// ── Five lines ──────────────────────────────────────────────

const flags = (bases: readonly unknown[]) => [!!bases[0], !!bases[1], !!bases[2]] as const

const situationAt = (m: Pick<Moment, 'inning' | 'half' | 'outs' | 'bases' | 'score'>, g: ShowdownGame): Situation =>
  ({ inning: m.inning, half: m.half, outs: m.outs, bases: flags(m.bases), us: m.score[g.us], them: m.score[other(g.us)] })

/** What the ball does, before the result. Two ways to say the common ones. */
const BALL: Record<string, readonly [string, string]> = {
  BB: ['낮은 공을 끝까지 참아 낸다', '풀카운트, 공이 살짝 빠졌다'],
  K: ['낮게 떨어지는 공에 방망이가 돈다', '바깥쪽 꽉 찬 공, 꼼짝 못 한다'],
  OUT: ['잘 맞은 타구가 유격수 쪽으로', '높이 뜬 공, 외야수가 자리를 잡는다'],
  E: ['평범한 땅볼이 글러브에서 튄다', '잡았다가 놓친다'],
  '1B': ['타구가 유격수 옆을 빠져나간다', '투수 발밑을 뚫는 타구'],
  XBH: ['우중간을 가르는 타구', '왼쪽 선상을 타고 구른다'],
  HR: ['큰 타구, 외야수가 멈춰 섰다', '높이 떴다. 담장 쪽으로'],
}
const RESULT: Record<string, string> = { BB: '볼넷', K: '삼진', OUT: '아웃', E: '실책', '1B': '안타', XBH: '2루타', HR: '홈런' }

/** The five steps of a decision that has been played. `more` = this game still has another one coming. */
function tell(m: Moment, g: ShowdownGame, r: Ruling, p: Play, game: GameResult, more: boolean): Step[] {
  const attack = sideOf(m, g) === 'attack'
  const before = situationAt(m, g)
  const after: Situation = { ...before, outs: p.outs, bases: p.bases, us: p.score[g.us], them: p.score[other(g.us)], over: p.over && !more }
  const score = `${after.us} : ${after.them}`
  const hungry = (r.player ?? m.pitcher).desire ?? 0

  const choice: Record<Tactic, string> = {
    swing: `강공. ${m.batter.name}에게 맡긴다`,
    bunt: `${m.outs === 2 ? '기습 번트' : '번트'}! 공이 투수 앞으로 흐른다`,
    steal: `${runnerToGo(m)?.name ?? '주자'}, 스타트!`,
    pinch: `대타 ${r.player?.name}. ${r.player && hasStudied(r.player, g) ? '이 투수만 보고 있었다' : hungry >= SHOWDOWN.desireFrom ? '이 한 타석을 기다렸다' : '방망이를 고쳐 잡는다'}`,
    pitch: `${m.pitcher.name}, ${hungry >= SHOWDOWN.desireFrom ? '마운드를 내려올 생각이 없다' : '정면 승부'}`,
    infieldIn: '내야가 한 발 앞으로 나왔다',
    walk: `${m.slot + 1}번은 거른다. 다음 타자와 승부`,
    change: `투수 교체. ${r.player?.name}, 마운드로`,
  }

  const two = r.seed % 2
  const ball = p.tactic === 'bunt'
    ? p.result === 'OUT' ? (p.sacrificed ? '1루에서 아웃, 주자는 갔다' : '너무 강했다. 바로 잡힌다') : p.wild ? '잡아서 1루로 — 송구가 높다!' : '잡아서 1루로 — 발이 먼저다!'
    : p.tactic === 'steal' ? (p.stole ? '포수 송구 — 세이프!' : '포수 송구 — 태그, 아웃')
      : p.tactic === 'infieldIn' && p.result === 'OUT' ? (p.doublePlay ? '땅볼, 앞에서 잡아 홈으로!' : '땅볼, 앞에서 잡는다')
        : BALL[p.result!][two]

  const runs = p.runs === 0 ? '' : attack ? (p.runs === 1 ? '주자 홈인!' : `${p.runs}명이 들어온다!`) : `${p.runs}점을 내줬다.`
  const then = p.runs > 0 ? `${runs} ${score}` : basesText({ ...after, over: false })
  const word = p.result === null ? '' : p.doublePlay ? '주자까지 잡았다' : p.tactic === 'bunt' && p.result === '1B' ? '내야안타' : p.sacrificed ? '희생 번트'
    : attack && p.result === 'OUT' && p.tactic !== 'bunt' ? (two ? '아깝다, 외야 뜬공' : '아깝다, 유격수 정면') : RESULT[p.result]
  const who = p.tactic === 'steal' && p.result ? `${m.batter.name} ` : ''
  const result = p.result === 'HR' && p.runs === 1 ? `${who}솔로 홈런! ${score}` : word ? `${who}${word}${p.runs > 0 && attack ? ', ' : '. '}${then}` : then

  const end: Situation = {
    inning: game.innings, half: game.events.at(-1)?.half ?? 'home', outs: 0, bases: [false, false, false],
    us: game.score[g.us], them: game.score[other(g.us)], over: true, lit: p.over && attack && game.winner === g.us,
  }
  const stealAt = p.afterSteal && { ...before, ...p.afterSteal }
  return steps(
    situationText(before), choice[p.tactic], stealAt ? [ball, stealAt] : ball, [result, after],
    more ? '아직 끝나지 않았다' : [lastLine(after, end, p.over), end],
  )
}

/** How the game ended, seen from this at-bat. */
function lastLine(after: Situation, end: Situation, here: boolean): string {
  const won = end.us > end.them
  const score = `${end.us} : ${end.them} ${won ? '승' : '패'}`
  const lead = after.us - after.them
  if (here) return won ? (after.outs < 3 ? '덕아웃이 쏟아져 나왔다. 끝내기!' : `마지막 아웃. ${score}`) : after.outs < 3 ? `끝내기를 내줬다. ${score}` : `거기까지였다. ${score}`
  if (won) return `${lead > 0 ? '끝까지 지켰다' : lead === 0 ? '승부를 끝냈다' : '끝내 뒤집었다'}. ${score}`
  return `${lead > 0 ? '뒤에서 무너졌다' : lead === 0 ? '마지막에 내줬다' : '따라잡지 못했다'}. ${score}`
}
