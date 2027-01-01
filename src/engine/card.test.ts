import { describe, expect, it } from 'vitest'
import {
  gradeLabel, hiddenSpot, openMonth, pressureOf, readyToAwaken, rollCondition, rollDesire, shownCard, TEST_POSITIONS, testResult, updateDesire, wentCold,
} from './card.ts'
import { AWAKEN, CARD, DESIRE, LEADS, TEST } from './constants.ts'
import { makePlayer } from './fixtures.ts'
import { LEAD_IDS, leadOf, makeLeads } from './leads.ts'
import { currentGrade, currentOverall, currentPotential, gradeIndex, overallAt, potentialGrade } from './player.ts'
import { pickByPotential } from './school.ts'
import { advanceMonth, cardOf, chooseFreshmen, cleanupId, lineupFor, newGame, userSchool } from './season.ts'
import { emptyLine } from './stats.ts'
import type { Player } from './types.ts'

const MARCH = { month: 3, cleanup: false } as const
const lead = (team: readonly Player[], name: string) => team.find((p) => p.name === name)!

describe('주연 5명 (v2.3)', () => {
  const five = makeLeads()

  it('cards read as designed at condition 1.00', () => {
    const card = (name: string) => shownCard(lead(five, name), MARCH).label
    expect(card('백도현')).toBe('C+')
    expect(card('유건')).toBe('B')
    expect(card('남기훈')).toBe('E+')
    expect(card('송태오')).toBe('C')
    expect(card('임서율')).toBe('A−')
  })

  it('유건 has an S ceiling; 송태오 is an A catcher in the wrong place', () => {
    expect(potentialGrade(currentPotential(lead(five, '유건')))).toBe('S')
    const song = lead(five, '송태오')
    expect(song.position).toBe('RF')
    expect(shownCard(song, MARCH, overallAt(song, 'C')).grade).toBe('A')
  })

  it('every run has the same five; fresh copies each time', () => {
    const again = makeLeads()
    expect(again).toEqual(five)
    again[0].mental = 0
    expect(makeLeads()[0].mental).toBe(LEADS.baek.mental)
    expect(five.map((p) => leadOf(p)?.name)).toEqual(LEAD_IDS.map((id) => LEADS[id].name))
    expect(leadOf(makePlayer())).toBeNull()
  })

  it('남기훈 starts on the bench in most runs, 임서율 always bats 4th, and we open 64th', () => {
    let bench = 0
    const runs = 30
    for (let i = 1; i <= runs; i++) {
      const s = newGame(20270101 + i, i * 31)
      chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
      const l = lineupFor(s, userSchool(s))
      if (!l.batters.some((p) => p.name === '남기훈')) bench++
      expect(l.batters[CARD.cleanupSlot].name).toBe('임서율')
      expect(s.rank.user).toBe(64)
    }
    expect(bench / runs).toBeGreaterThanOrEqual(0.8)
  })
})

describe('표시 등급 (컨디션 × 멘탈 × 부담)', () => {
  it('thirds of a grade', () => {
    expect([50, 53.4, 56.7, 59.99].map(gradeLabel)).toEqual(['C−', 'C', 'C+', 'C+'])
    expect([80, 95, 29].map(gradeLabel)).toEqual(['S', 'S', 'F'])
  })

  it('never more than one grade from the real one', () => {
    for (let v = 1; v <= 100; v += 3) for (const condition of [0.9, 1, 1.1]) for (const mental of [0, 50, 100]) {
      const p = makePlayer({ all: v })
      p.condition = condition
      p.mental = mental
      for (const cleanup of [false, true]) {
        const shown = shownCard(p, { month: 7, cleanup })
        expect(Math.abs(gradeIndex(shown.grade) - gradeIndex(currentGrade(currentOverall(p))))).toBeLessThanOrEqual(1)
      }
    }
  })

  it('an average player in normal condition shows his real grade', () => {
    const p = makePlayer({ all: 55 })
    expect(shownCard(p, MARCH)).toMatchObject({ grade: 'C', reason: null })
  })

  it('[부담]: 임서율 drops to B while he bats 4th in game months, and recovers when he is moved', () => {
    const im = lead(makeLeads(), '임서율')
    expect(shownCard(im, { month: 4, cleanup: true })).toMatchObject({ grade: 'B', reason: '부담' })
    expect(shownCard(im, { month: 4, cleanup: false }).label).toBe('A−')
    expect(pressureOf(im, MARCH)).toBe(0)
  })

  it('knockout months press on everyone by nerve, within ±8%', () => {
    const p = makePlayer()
    p.mental = 100
    expect(pressureOf(p, { month: 7, cleanup: false })).toBe(CARD.pressure)
    p.mental = 0
    expect(pressureOf(p, { month: 7, cleanup: false })).toBe(-CARD.pressure)
    expect(pressureOf(p, { month: 5, cleanup: false })).toBe(0)
  })

  it('moving him down the order in the lineup lifts the pressure right away', () => {
    const s = newGame(20270101, 5)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    advanceMonth(s) // now April
    const im = lead(userSchool(s).players, '임서율')
    expect(cleanupId(s)).toBe(im.id)
    expect(cardOf(s, im).reason).toBe('부담')
    const order = lineupFor(s, userSchool(s)).batters.map((p) => p.id)
    ;[order[2], order[3]] = [order[3], order[2]]
    s.battingOrder = order
    expect(cardOf(s, im).reason).not.toBe('부담')
  })
})

describe('컨디션과 간절함', () => {
  it('condition is 0.90–1.10, fixed by run, month and player; 유건 swings to the ends', () => {
    const p = makePlayer()
    const yu = lead(makeLeads(), '유건')
    for (let m = 0; m < 200; m++) {
      const c = rollCondition(9, m, p)
      expect(c).toBeGreaterThanOrEqual(CARD.condMin)
      expect(c).toBeLessThanOrEqual(CARD.condMax)
      expect(rollCondition(9, m, p)).toBe(c)
      expect(Math.abs(rollCondition(9, m, yu) - 1)).toBeGreaterThanOrEqual(0.049)
    }
  })

  it('간절함 starts at 30–60, +20 on the bench, +10 for a 3rd-year', () => {
    const p = makePlayer()
    const base = rollDesire(1, p, false)
    expect(base).toBeGreaterThanOrEqual(DESIRE.start[0])
    expect(base).toBeLessThanOrEqual(DESIRE.start[1])
    expect(rollDesire(1, p, true)).toBeCloseTo(base + 20)
    p.schoolYear = 3
    expect(rollDesire(1, p, false)).toBeCloseTo(base + 10)
  })

  it('grows on the bench and in hard months, not in a quiet or winning one', () => {
    const up = (games: number, won: number, played: boolean) => {
      const p = makePlayer()
      p.desire = 50
      updateDesire(p, { games, won, appeared: new Set(played ? [p.id] : []) })
      return p.desire - 50
    }
    expect(up(0, 0, false)).toBe(0)
    expect(up(4, 1, false)).toBe(DESIRE.bench)
    expect(up(4, 2, true)).toBe(DESIRE.crisis)
    expect(up(4, 3, true)).toBe(0)
  })
})

describe('각성', () => {
  /** Someone who meets every condition: 간절함 90, 멘탈 70, 4 games, two good months. */
  const ready = (id = 'x') => {
    const p = makePlayer({ all: 45 })
    p.id = id
    for (const s of [...Object.values(p.bat), ...Object.values(p.pitch)]) s.cap = 90
    p.mental = 70
    p.desire = 90
    p.stats = { 1: { ...emptyLine(), g: 4 } }
    p.career.monthlyGain = [3, 3]
    return p
  }
  const month = { runSeed: 3, monthIndex: 2, month: 5, playedYear: 1, played: { games: 0, won: 0, appeared: new Set<string>() } } as const

  it('needs every condition', () => {
    expect(readyToAwaken(ready(), 1)).toBe(true)
    const without = (f: (p: Player) => void) => {
      const p = ready()
      f(p)
      return readyToAwaken(p, 1)
    }
    expect(without((p) => { p.desire = AWAKEN.desire - 1 })).toBe(false)
    expect(without((p) => { p.mental = AWAKEN.mental - 1 })).toBe(false)
    expect(without((p) => { p.stats![1].g = AWAKEN.games - 1 })).toBe(false)
    expect(without((p) => { p.career.monthlyGain = [3, 1.9] })).toBe(false)
    expect(without((p) => { p.career.monthlyGain = [3] })).toBe(false)
    expect(readyToAwaken(ready(), 2)).toBe(false) // last year's games don't count
  })

  it('lifts every stat +6…+10, turns the grade, costs 30 간절함, and is never in bad condition', () => {
    const p = ready()
    const [a] = openMonth([p], month).awakenings
    expect(a.playerId).toBe(p.id)
    for (const s of Object.values(p.bat)) {
      expect(s.cur - 45).toBeGreaterThanOrEqual(AWAKEN.gain[0])
      expect(s.cur - 45).toBeLessThanOrEqual(AWAKEN.gain[1])
    }
    expect(a.from[0]).not.toBe(a.to[0])
    expect(p.desire).toBe(60)
    expect(p.condition).toBeGreaterThanOrEqual(1)
    expect(p.awakened).toMatchObject({ monthIndex: 2, from: a.from, to: a.to })
  })

  it('stops at the ceiling; with no room to rise nothing happens and 간절함 stays', () => {
    const near = ready()
    for (const s of Object.values(near.bat)) s.cap = 49
    openMonth([near], month)
    expect(Object.values(near.bat).every((s) => s.cur === 49)).toBe(true)
    const full = ready()
    for (const s of Object.values(full.bat)) s.cap = 46
    expect(openMonth([full], month).awakenings).toEqual([])
    expect(full.bat.contact.cur).toBe(45)
    expect(full.desire).toBe(90)
  })

  it('one a month, the hungriest first; those the manager expects never wait for him', () => {
    const team = () => {
      const a = ready('a')
      const b = ready('b')
      b.desire = 95
      return [a, b]
    }
    const who = (expected: string[]) => openMonth(team(), { ...month, expected: new Set(expected) }).awakenings.map((x) => x.playerId)
    expect(who([])).toEqual(['b'])
    expect(who(['a'])).toEqual(['a'])
    expect(who(['a', 'b'])).toEqual(['b', 'a'])
  })

  it('an awakened stat holds above its usual growth target', () => {
    const s = newGame(20270101, 8)
    chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
    const p = userSchool(s).players.find((x) => x.position === 'P')!
    for (const v of Object.values(p.pitch)) v.cur = v.cap
    p.awakened = { monthIndex: 0, from: 'C', to: 'B' }
    advanceMonth(s)
    expect(Object.values(p.pitch).every((v) => v.cur === v.cap)).toBe(true)
  })
})

describe('슬럼프', () => {
  const line = (o: Partial<ReturnType<typeof emptyLine>>) => ({ ...emptyLine(), ...o })
  const cold = (...ids: string[]) => ({ games: 2, won: 1, appeared: new Set(ids), cold: new Set(ids) })
  const at = { runSeed: 3, monthIndex: 2, month: 5, playedYear: 1 } as const

  it('comes from two hitless games in a row, or two beatings on the mound', () => {
    const out = line({ pa: 4 })
    const hit = line({ pa: 4, h: 1 })
    expect(wentCold([out, out])).toBe(true)
    expect(wentCold([out, hit, out])).toBe(false)
    expect(wentCold([hit, out, out])).toBe(true)
    expect(wentCold([out, line({ pa: 1 }), out])).toBe(true) // one at-bat off the bench says nothing
    expect(wentCold([line({ outs: 15, r: 5 }), line({ outs: 18, r: 1 }), line({ outs: 12, r: 6 })])).toBe(true)
    expect(wentCold([line({ outs: 15, r: 5 }), line({ outs: 18, r: 4 })])).toBe(false)
  })

  it('takes one player a month, never one with strong nerves, and the card stands one grade lower', () => {
    const team = ['a', 'b', 'c'].map((id, i) => ({ ...makePlayer({ all: 55, mental: [80, 50, 45][i] }), id }))
    expect(openMonth(team, { ...at, played: cold('a', 'b', 'c') }).slump).toBe('c')
    expect(team.map((p) => p.slump)).toEqual([undefined, undefined, 2])
    for (const condition of [0.9, 1, 1.1]) {
      expect(shownCard({ ...team[2], condition }, MARCH)).toMatchObject({ grade: 'D', reason: '슬럼프' })
    }
    expect(openMonth([team[0]], { ...at, played: cold('a') }).slump).toBeNull()
  })

  it('is over within two months; 임서율 stays in it while he bats 4th and comes out when he is moved', () => {
    for (let run = 0; run < 20; run++) {
      const p = { ...makePlayer({ all: 55, mental: 30 }), slump: 2 }
      openMonth([p], { ...at, runSeed: run, monthIndex: 4, played: cold() })
      expect(p.slump).toBeUndefined()
      const im = { ...makeLeads().find((x) => x.name === '임서율')!, slump: 2 }
      expect(openMonth([im], { ...at, runSeed: run, monthIndex: 3, played: cold(), cleanupId: im.id }).recovered).toEqual([])
      expect(openMonth([im], { ...at, runSeed: run, monthIndex: 3, played: cold() }).recovered).toEqual([im.id])
    }
  })
})

describe('포지션 테스트', () => {
  it('상승 is a better letter and a real gap; 하락 a worse letter', () => {
    const p = makePlayer({ all: 50, aptitude: { SS: 0.8, C: 1.15, '2B': 1, LF: 1, '1B': 0.5 } })
    const gap = (pos: 'C' | '2B' | 'LF') => overallAt(p, pos) - currentOverall(p)
    expect(gap('C')).toBeGreaterThan(TEST.rise)
    expect(testResult(p, 'C')).toBe('rise')
    const near = makePlayer({ all: 50, aptitude: { SS: 0.99, C: 1.01 } })
    expect(overallAt(near, 'C')).toBeGreaterThan(50)
    expect(testResult(near, 'C')).toBe('same') // D → C, but by a hair
    expect(testResult(makePlayer({ all: 50, aptitude: { C: 0.6 } }), 'C')).toBe('fall')
  })

  it('2~3 of our 20 hide a better position, 송태오 among them', () => {
    let hidden = 0
    const runs = 30
    for (let i = 1; i <= runs; i++) {
      const s = newGame(20270101 + i, i * 31)
      chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
      const spots = userSchool(s).players.filter((p) => hiddenSpot(p))
      expect(spots.some((p) => p.name === '송태오' && hiddenSpot(p) === 'C')).toBe(true)
      for (const p of spots) expect(TEST_POSITIONS).toContain(hiddenSpot(p))
      hidden += spots.length
    }
    expect(hidden / runs).toBeGreaterThan(2)
    expect(hidden / runs).toBeLessThan(3.5)
  })
})
