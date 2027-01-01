// What is on screen and the "이번 달 할 일" card (첫 시즌 개선 3번).
// v2.3 took the old management cards off: SYSTEMS (constants.ts) keeps each one dark. A system that is
// switched back on opens step by step as before. Derived from the run's state, so nothing is saved.

import { monthOfSchoolYear } from '../engine/calendar.ts'
import type { Clue } from '../engine/clues.ts'
import { FACILITY, SYSTEMS } from '../engine/constants.ts'
import { FACILITY_IDS } from '../engine/facility.ts'
import { wantsTalk } from '../engine/morale.ts'
import { currentMonth, memoChoices, memoSlot, testSlot, userSchool, type GameState } from '../engine/season.ts'
import type { Player } from '../engine/types.ts'
import type { Page, Tab } from './nav.tsx'
import { seesAll, subjParticle } from './format.ts'
import { readHall, type Save } from './storage.ts'

export interface Features {
  /** 작전 card: from the first official games (April). */
  tactics: boolean
  /** 필승조 · 마무리 · 대타 · 에이스 아끼기: from the first tournament (June). */
  staff: boolean
  /** 학교 시설: once the budget first covers a building. */
  facility: boolean
  /** 라이벌 card: after the first game against them, or from November (정기전). */
  rival: boolean
  /** 면담: once someone first asks for one, or from the second year. */
  talk: boolean
}

/** A device that has finished a run already knows the game. */
export const isVeteran = () => readHall().length > 0

export function features(s: GameState, veteran = isVeteran()): Features {
  const m = s.monthIndex
  const user = userSchool(s)
  return {
    tactics: SYSTEMS.tactics && (veteran || m >= 1),
    staff: SYSTEMS.tactics && (veteran || m >= 3),
    facility: SYSTEMS.facility && (veteran || s.budget >= FACILITY.cost[0] || FACILITY_IDS.some((id) => s.facilities[id] > 0) || m >= 12),
    rival: SYSTEMS.rival && (veteran || s.rivalRecord.w + s.rivalRecord.l > 0 || m >= 8),
    talk: SYSTEMS.morale && (veteran || m >= 12 || user.players.some(wantsTalk)),
  }
}

export interface Task {
  id: string
  text: string
  action: string
  go: { tab: Tab } | { page: Page } | { open: 'facility' }
}

/** At most two things worth doing this month, with a button straight there. Never blocks. */
export function monthTasks(s: GameState, save: Save): Task[] {
  if (s.finished || s.freshmanCandidates) return []
  const { runYear, month } = currentMonth(s)
  const user = userSchool(s)
  const out: Task[] = []

  // 1년차 3~5월: the conversion tutorial player, as a scene, until the manager has looked.
  const tut = SYSTEMS.observation && s.tutorialId ? user.players.find((p) => p.id === s.tutorialId) : undefined
  if (tut && runYear === 1 && month <= 5 && !tut.adaptation && !seesAll(s, save, tut.id)) {
    const scene = s.clues.find((c) => c.playerId === tut.id && c.runYear === 1 && c.month === 3)
    out.push({
      id: 'tutorial',
      text: `${scene?.text ?? `${tut.name}의 움직임이 예사롭지 않다`}. 지금 포지션이 맞는 걸까?`,
      action: '선수 카드에서 관찰하기',
      go: { page: { kind: 'player', id: tut.id } },
    })
  }
  if (s.transferOffers && s.transferOffers.length > 0) {
    out.push({ id: 'transfer', text: `다른 학교 선수 ${s.transferOffers.length}명이 전학을 원한다. 이번 달이 지나면 닫힌다.`, action: '전학 창구 보기', go: { tab: 'scout' } })
  }
  const unhappy = SYSTEMS.morale ? user.players.find(wantsTalk) : undefined
  if (unhappy) {
    out.push({ id: 'talk', text: `${unhappy.name}${subjParticle(unhappy.name)} 감독과 이야기하고 싶어 한다.`, action: '면담하러 가기', go: { page: { kind: 'player', id: unhappy.id } } })
  }
  if (runYear === 1 && month === 4) {
    out.push({ id: 'league', text: '첫 공식전, 주말리그가 시작된다. 누가 어디에 서는지 한 번 보자.', action: '라인업 보기', go: { tab: 'roster' } })
  }
  // v2.3: last month's signs, as they were seen, while nothing has come of them yet. What they mean is the manager's guess.
  const sign = (kind: Clue['sign'], open: (p: Player) => boolean) => s.clues.findLast((c) => {
    const p = user.players.find((x) => x.id === c.playerId)
    return c.sign === kind && p !== undefined && s.monthIndex - ((c.runYear - 1) * 12 + monthOfSchoolYear(c.month)) <= 1 && open(p)
  })
  const spot = testSlot(s) === 'free'
    ? sign('spot', (p) => !p.adaptation && !s.tests.some((t) => t.playerId === p.id && t.result === 'rise')) : undefined
  if (spot) out.push({ id: 'spot', text: `${spot.text}. 다른 자리에 세워 볼까?`, action: '포지션 테스트', go: { page: { kind: 'player', id: spot.playerId } } })
  const hunger = memoSlot(s) === 'free'
    ? sign('hunger', (p) => p.awakened?.monthIndex !== s.monthIndex && memoChoices(s, p).includes('awaken')) : undefined
  if (hunger) out.push({ id: 'hunger', text: `${hunger.text}. 무슨 뜻일까?`, action: '감독 메모', go: { page: { kind: 'player', id: hunger.playerId } } })
  if (SYSTEMS.tactics && month === 6 && s.closerId === null && s.setupIds.length === 0) {
    out.push({ id: 'staff', text: '토너먼트가 시작된다. 에이스와 필승조·마무리를 정할 수 있다.', action: '마운드 보기', go: { tab: 'roster' } })
  }
  if (SYSTEMS.facility && s.budget >= FACILITY.cost[0] && FACILITY_IDS.every((id) => s.facilities[id] === 0)) {
    out.push({ id: 'facility', text: `지원금 ${s.budget}이 모였다. 시설 하나를 지을 수 있다.`, action: '시설 보기', go: { open: 'facility' } })
  }
  return out.slice(0, 2)
}
