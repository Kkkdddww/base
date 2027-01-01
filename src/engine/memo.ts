// 감독 메모 (v2.3 §3.5): the manager pins a guess on a player, and it is judged the moment the thing
// happens. What he believed is kept here. The numbers behind it (간절함, 멘탈) never are; a guess that
// missed only says in words which of them was short.

import { monthAt } from './calendar.ts'
import { TEST_POSITIONS, type Opening, type ShownCard, type TestPos } from './card.ts'
import { AWAKEN, MEMO, POSITION_LABEL } from './constants.ts'
import { currentGrade, currentOverall, gradeIndex } from './player.ts'
import type { GameState } from './season.ts'
import type { StatLine } from './stats.ts'
import type { Month, Player } from './types.ts'

export type MemoTag = 'awaken' | 'slump' | 'talent' | 'killer' | 'pivot' | 'recover'
export const MEMO_LABEL: Record<MemoTag, string> = {
  awaken: '각성 임박', slump: '슬럼프 조짐', talent: '숨은 재능', killer: '상성 킬러', pivot: '구심점', recover: '회복',
}

export interface Memo {
  playerId: string
  tag: MemoTag
  /** Month it was pinned, and how his card read then. */
  monthIndex: number
  at: string
  state: 'open' | 'hit' | 'miss'
  /** Seen so far: his card standing low (슬럼프 조짐), showdowns won (구심점). */
  n?: number
  /** Month it was judged in. */
  judged?: number
}

/** How a guess came out: for the card that turns over and the month report. */
export interface Verdict {
  playerId: string
  tag: MemoTag
  hit: boolean
  /** What happened, or why it did not: "투수 B−로 각성", "체력이 먼저 바닥났다". */
  text: string
  /** His card when the guess was pinned, and now. */
  from: string
  to: string
}

/** How a player's card reads at the moment of judging. */
type Card = (p: Player) => ShownCard
/** It stands below his real grade. */
export const standsLow = (p: Player, c: ShownCard) => gradeIndex(c.grade) > gradeIndex(currentGrade(currentOverall(p)))

/** One of our official games, as the memos read it. */
export interface OurGame { lines: Record<string, StatLine>; won: boolean; showdowns: number }

export const openMemo = (memos: readonly Memo[] | undefined, playerId: string): Memo | null =>
  memos?.find((m) => m.playerId === playerId && m.state === 'open') ?? null

/** Judged guesses, all of them or one month's: 적중 2/3. */
export function hitRate(memos: readonly Memo[], monthIndex?: number): { hit: number; of: number } {
  const done = memos.filter((m) => m.state !== 'open' && (monthIndex === undefined || m.judged === monthIndex))
  return { hit: done.filter((m) => m.state === 'hit').length, of: done.length }
}

// ── Pinning ─────────────────────────────────────────────────

/** What the month allows next: a free one, one for an ad, or nothing until next month. */
export type Slot = 'free' | 'ad' | null
export const slotOf = (used: number, free: number, ad: number): Slot => (used < free ? 'free' : used < free + ad ? 'ad' : null)

/** The month after this one has official games, so a card can stand low three times by then. */
const BEFORE_GAMES: readonly Month[] = [3, 4, 5, 6, 9]
const LEAVING: Month = 9

/** The guesses that can still be settled for him, in the order the sheet lists them. */
export function memoTags(p: Player, c: {
  monthIndex: number
  /** He can play this month, and he bats or starts. */
  games: boolean
  starts: boolean
  /** His card stands low already. */
  low: boolean
  /** Positions of his tested so far. */
  tested: number
}): MemoTag[] {
  const { runYear, month } = monthAt(c.monthIndex)
  const ends = (runYear === 3 && month === 2) || (p.schoolYear === 3 && month === LEAVING)
  const can: Record<MemoTag, boolean> = {
    awaken: !ends,
    slump: !ends && !c.low && BEFORE_GAMES.includes(month),
    talent: !ends && c.tested < TEST_POSITIONS.length - 1,
    killer: c.games && c.starts,
    pivot: c.games && (c.starts || p.position === 'P'),
    recover: !ends && p.slump !== undefined,
  }
  return (Object.keys(can) as MemoTag[]).filter((t) => can[t])
}

// ── Judging ─────────────────────────────────────────────────

function settle(s: GameState, m: Memo, p: Player, to: string, hit: boolean, text: string): Verdict {
  m.state = hit ? 'hit' : 'miss'
  m.judged = s.monthIndex
  if (hit) {
    s.honor += MEMO.honor[m.tag]
    s.eye += MEMO.eye
    if (m.tag === 'recover') p.desire = Math.min(100, (p.desire ?? 0) + MEMO.desire)
  }
  return { playerId: p.id, tag: m.tag, hit, text, from: m.at, to }
}

/** Every open guess on one of ours, with him. */
const open = (s: GameState, team: readonly Player[], ...tags: MemoTag[]) => s.memos.flatMap((m) => {
  const p = m.state === 'open' && tags.includes(m.tag) ? team.find((x) => x.id === m.playerId) : undefined
  return p ? [{ m, p }] : []
})

/** After the month's games, before the month is over. `card` = how he played them. */
export function judgeGames(s: GameState, team: readonly Player[], games: readonly OurGame[], card: Card): Verdict[] {
  const out: Verdict[] = []
  for (const { m, p } of open(s, team, 'killer', 'pivot', 'slump')) {
    const now = card(p)
    const his = games.filter((g) => g.lines[p.id])
    if (m.tag === 'killer') {
      const lines = his.slice(0, MEMO.games).map((g) => g.lines[p.id])
      const bat = lines.find((l) => l.h >= MEMO.hits)
      const mound = lines.find((l) => l.outs >= MEMO.outs && l.r <= MEMO.runs)
      out.push(settle(s, m, p, now.label, !!(bat ?? mound), bat ? `한 경기 ${bat.h}안타` : mound ? `${Math.floor(mound.outs / 3)}이닝 ${mound.r}실점`
        : lines.length === 0 ? '경기에 나서지 못했다'
          : p.position !== 'P' ? '한 경기에 두 번은 못 쳤다'
            : lines.some((l) => l.r > MEMO.runs) ? '점수를 너무 내줬다' : '체력이 먼저 바닥났다'))
    } else if (m.tag === 'pivot') {
      const won = his.reduce((a, g) => a + (g.won ? g.showdowns : 0), 0)
      out.push(settle(s, m, p, now.label, won >= MEMO.wins, won >= MEMO.wins ? '승부처를 두 번 이겼다'
        : his.length === 0 ? '경기에 나서지 못했다' : his.some((g) => g.showdowns > 0) ? '이긴 승부처가 모자랐다' : '승부처가 오지 않았다'))
    } else if (m.monthIndex < s.monthIndex && standsLow(p, now)) {
      m.n = (m.n ?? 0) + his.length
      if (m.n >= MEMO.downs) out.push(settle(s, m, p, now.label, true, LOW_TEXT))
    }
  }
  return out
}

const LOW_TEXT = `카드가 ${MEMO.downs}번 내려앉았다`

/** As a month opens: 각성 and 회복 show themselves, a card stands low once more, and old guesses run out. */
export function judgeOpening(s: GameState, team: readonly Player[], o: Opening, playedYear: number, card: Card): Verdict[] {
  const out: Verdict[] = []
  for (const { m, p } of open(s, team, 'awaken', 'slump', 'talent', 'recover')) {
    const now = card(p)
    const over = s.monthIndex >= m.monthIndex + MEMO.months
    if (m.tag === 'awaken') {
      const a = o.awakenings.find((x) => x.playerId === p.id)
      if (a) out.push(settle(s, m, p, a.to, true, `${POSITION_LABEL[p.position]} ${a.to}로 각성`))
      else if (over) out.push(settle(s, m, p, now.label, false, whyAsleep(p, playedYear)))
    } else if (m.tag === 'recover') {
      const back = o.recovered.includes(p.id) || o.awakenings.some((x) => x.playerId === p.id)
      out.push(settle(s, m, p, now.label, back, back ? '제 등급으로 돌아왔다' : '아직 제 모습이 아니다'))
    } else if (m.tag === 'slump') {
      if (standsLow(p, now)) m.n = (m.n ?? 0) + 1
      if ((m.n ?? 0) >= MEMO.downs) out.push(settle(s, m, p, now.label, true, LOW_TEXT))
      else if (over) out.push(settle(s, m, p, now.label, false, m.n ? '잠깐 흔들렸을 뿐이다' : '그는 흔들리지 않았다'))
    } else if (over) {
      const tried = s.tests.some((t) => t.playerId === p.id && t.monthIndex >= m.monthIndex)
      out.push(settle(s, m, p, now.label, false, tried ? '테스트한 자리는 아니었다' : '다른 자리에 세워 보지 않았다'))
    }
  }
  return out
}

/** Which hidden condition was short, in words: the next guess is a little better for it. */
function whyAsleep(p: Player, playedYear: number): string {
  const line = p.stats?.[playedYear]
  if ((p.desire ?? 0) < AWAKEN.desire) return '아직 그만큼 간절하지 않았다'
  if (p.mental < AWAKEN.mental) return '마음이 아직 준비되지 않았다'
  if ((line ? line.g + line.app : 0) < AWAKEN.games) return '경기에 나설 기회가 모자랐다'
  return '성장이 잠시 멈춰 있었다'
}

/** A 상승 in a position test settles [숨은 재능] on the spot. `there` = how his card reads in that place. */
export function judgeTest(s: GameState, p: Player, pos: TestPos, there: string): Verdict | null {
  const memo = open(s, [p], 'talent')[0]
  return memo ? settle(s, memo.m, p, there, true, `${POSITION_LABEL[pos]} ${there}`) : null
}

/** Guesses on players who have left are taken down, unjudged. */
export const dropLeavers = (memos: readonly Memo[], team: readonly Player[]): Memo[] =>
  memos.filter((m) => m.state !== 'open' || team.some((p) => p.id === m.playerId))
