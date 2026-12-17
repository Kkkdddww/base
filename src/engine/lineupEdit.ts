// Lineup edits from the roster screen (drag and drop): who plays where, the DH, the batting order,
// and the pitching staff roles. Pure state changes; the screen asks for confirmation when `confirm`.

import { POSITION_LABEL, ROLES } from './constants.ts'
import { adaptationMonths } from './growth.ts'
import { pitcherOverall } from './player.ts'
import { convertPlayer, currentMonth, isEligible, lineupFor, userSchool, type GameState } from './season.ts'
import type { FieldPos, Player } from './types.ts'

export type FieldTarget = FieldPos | 'DH'

export interface Placement {
  ok: boolean
  /** One line for the confirmation sheet or the refusal. */
  text: string
  /** A position change (adaptation months, maybe morale): ask before applying. */
  confirm: boolean
  apply: (s: GameState) => void
}

const refuse = (text: string): Placement => ({ ok: false, text, confirm: false, apply: () => {} })
const find = (s: GameState, id: string) => userSchool(s).players.find((p) => p.id === id)

/** Keep the user's batting order when players change: newcomers take the leavers' slots. */
function keepOrder(s: GameState, before: string[]): void {
  if (!s.battingOrder) return
  const now = lineupFor(s, userSchool(s)).batters.map((p) => p.id)
  const nowSet = new Set(now)
  const newcomers = now.filter((id) => !before.includes(id))
  const order = before.map((id) => (nowSet.has(id) ? id : newcomers.shift())).filter((id): id is string => !!id)
  s.battingOrder = [...order, ...newcomers]
}

const pin = (s: GameState, id: string) => { if (!s.pinnedStarters.includes(id)) s.pinnedStarters.push(id) }
const unpin = (s: GameState, id: string | undefined) => { s.pinnedStarters = s.pinnedStarters.filter((x) => x !== id) }

/** What dropping a hitter on a field position (or the DH spot) would do. */
export function planPlacement(state: GameState, playerId: string, target: FieldTarget): Placement {
  const p = find(state, playerId)
  if (!p) return refuse('우리 선수가 아니다')
  if (!isEligible(state, p)) return refuse(`${p.name}는 아직 출전 정지 기간이다`)
  if (p.position === 'P') return refuse('투수는 마운드 칸에서 역할을 바꾼다. 타자로 쓰려면 선수 카드에서 전향한다')
  const l = lineupFor(state, userSchool(state))
  const before = l.batters.map((x) => x.id)
  const at = (pos: FieldTarget) => l.batters.find((x) => x.position === pos)
  const mine = l.batters.find((x) => x.id === p.id)
  const myPos = mine?.position // 'DH', a field position, or undefined (bench)
  const month = currentMonth(state).month

  if (target === 'DH') {
    if (myPos === 'DH') return refuse(`${p.name}는 이미 지명타자다`)
    const others = userSchool(state).players.filter((x) => x !== p && x.position === p.position && isEligible(state, x))
    if (myPos && others.length === 0) return refuse(`${p.name} 대신 ${POSITION_LABEL[p.position]}를 맡을 선수가 없다`)
    return {
      ok: true, confirm: false,
      text: myPos ? `${p.name}가 지명타자로, ${POSITION_LABEL[p.position]}는 다른 선수가 맡는다` : `${p.name}를 지명타자로 세운다`,
      apply: (s) => { s.dhId = p.id; unpin(s, p.id); keepOrder(s, before) },
    }
  }

  const occupant = at(target)
  if (occupant?.id === p.id) return refuse(`${p.name}는 이미 ${POSITION_LABEL[target]}다`)
  const clearDh = (s: GameState) => { if (s.dhId === p.id) s.dhId = null }

  if (p.position === target) {
    return {
      ok: true, confirm: false,
      text: `${p.name}를 ${POSITION_LABEL[target]} 주전으로${occupant ? `, ${occupant.name}는 벤치로` : ''}`,
      apply: (s) => { clearDh(s); unpin(s, occupant?.id); pin(s, p.id); keepOrder(s, before) },
    }
  }

  const months = adaptationMonths(p.position, target, month)
  const adapt = (name: string, m: number) => (m > 0 ? `${name} 적응 ${m}개월` : `${name} 적응 없음`)
  if (myPos && myPos !== 'DH' && occupant) {
    // Two starters trade places: both change position.
    const back = adaptationMonths(occupant.position, myPos, month)
    return {
      ok: true, confirm: true,
      text: `${p.name}(${POSITION_LABEL[myPos]})와 ${occupant.name}(${POSITION_LABEL[target]})의 자리를 맞바꾼다. ${adapt(p.name, months)}, ${adapt(occupant.name, back)}. 적응 중에는 수비가 잠시 약해진다`,
      apply: (s) => {
        convertPlayer(s, p.id, target)
        convertPlayer(s, occupant.id, myPos as FieldPos)
        pin(s, p.id)
        pin(s, occupant.id)
        keepOrder(s, before)
      },
    }
  }
  return {
    ok: true, confirm: true,
    text: `${p.name}를 ${POSITION_LABEL[p.position]}에서 ${POSITION_LABEL[target]}로 전향한다. ${adapt(p.name, months)}${occupant ? `, ${occupant.name}는 벤치로` : ''}. 적응 중에는 수비가 잠시 약해진다`,
    apply: (s) => {
      clearDh(s)
      convertPlayer(s, p.id, target)
      unpin(s, occupant?.id)
      pin(s, p.id)
      keepOrder(s, before)
    },
  }
}

/** Move a batter to another slot of the batting order (insert, the rest shift). */
export function moveInOrder(state: GameState, playerId: string, toIndex: number): void {
  const ids = lineupFor(state, userSchool(state)).batters.map((p) => p.id)
  const from = ids.indexOf(playerId)
  if (from < 0) return
  ids.splice(from, 1)
  ids.splice(Math.max(0, Math.min(ids.length, toIndex)), 0, playerId)
  state.battingOrder = ids
}

export type PitcherRole = 'ace' | 'setup' | 'closer' | 'pen'

/** The roles as the staff stands now (what the 마운드 card shows). */
export function staffRoles(state: GameState): { ace: Player; setup: Player[]; closer: Player | null; pen: Player[] } {
  const l = lineupFor(state, userSchool(state))
  const setup = l.setup ?? []
  return {
    ace: l.ace,
    setup,
    closer: l.closer ?? null,
    pen: userSchool(state).players.filter((p) => p.position === 'P' && p !== l.ace && p !== l.closer && !setup.includes(p)),
  }
}

/**
 * Give a pitcher a role. `slot` picks the 필승조 slot (0 = 7회, 1 = 8회). Moving the ace away names the
 * best other pitcher as ace. 'pen' clears his role ('' closer = no closer, not the talent suggestion).
 */
export function setPitcherRole(state: GameState, playerId: string, role: PitcherRole, slot = 0): string | null {
  const p = find(state, playerId)
  if (!p || p.position !== 'P') return '투수만 마운드 역할을 맡는다'
  if (!isEligible(state, p)) return `${p.name}는 아직 출전 정지 기간이다`
  const now = staffRoles(state)
  const wasAce = now.ace.id === p.id
  const pitchers = userSchool(state).players.filter((x) => x.position === 'P' && isEligible(state, x))
  if (wasAce && role !== 'ace') {
    const next = pitchers.filter((x) => x !== p).sort((a, b) => pitcherOverall(b) - pitcherOverall(a))[0]
    if (!next) return '선발로 세울 다른 투수가 없다'
    state.aceId = next.id
  }
  state.setupIds = now.setup.map((x) => x.id).filter((id) => id !== p.id)
  if (now.closer?.id === p.id && role !== 'closer') state.closerId = ''
  if (role === 'ace') {
    state.aceId = p.id
  } else if (role === 'closer') {
    state.closerId = p.id
  } else if (role === 'setup') {
    const ids = state.setupIds
    const at = Math.max(0, Math.min(slot, ids.length))
    if (ids.length >= ROLES.setupSize) ids.splice(at, 1, p.id)
    else ids.splice(at, 0, p.id)
    state.setupIds = ids.slice(0, ROLES.setupSize)
  }
  // A closer who became ace or 필승조 stops closing.
  if (role !== 'closer' && state.closerId === p.id) state.closerId = ''
  if (role !== 'ace' && state.aceId === p.id) state.aceId = null
  return null
}
