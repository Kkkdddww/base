// 승부처 (v2.3 §3.4): one at-bat the manager decides. This file holds what the screens show; the
// tutorial's scripted at-bat and the real ones use the same shapes.

import type { Side } from './game.ts'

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

export interface ShowdownView {
  side: 'attack' | 'defense'
  /** "주말리그 3차전", and who we play. */
  title: string
  opponent: string
  at: Situation
  cards: ShowdownCard[]
  hint: string
  options: { tactic: Tactic; mark: Mark }[]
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
