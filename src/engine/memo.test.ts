import { describe, expect, it } from 'vitest'
import type { Opening } from './card.ts'
import { MEMO, TUTORIAL } from './constants.ts'
import { HUNGER_SCENES, monthlySigns, SPOT_SCENES } from './clues.ts'
import { makePlayer } from './fixtures.ts'
import { hitRate, judgeGames, judgeOpening, memoTags, slotOf, type MemoTag, type OurGame } from './memo.ts'
import { pickByPotential } from './school.ts'
import {
  advanceMonth, afterTutorial, cardOf, chooseFreshmen, convertPlayer, lineupFor, memoChoices, memoSlot, newGame, pinMemo, spotKnown, testPosition,
  testSlot, userSchool, type GameState,
} from './season.ts'
import { emptyLine, type StatLine } from './stats.ts'
import type { Player } from './types.ts'

const fresh = (seed = 8): GameState => {
  const s = newGame(20270101, seed)
  chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
  return s
}
const ours = (s: GameState, name: string) => userSchool(s).players.find((p) => p.name === name)!
const card = (s: GameState) => (p: Player) => cardOf(s, p)
/** Pinned at the start of this month, `ago` months back. */
const pinned = (s: GameState, p: Player, tag: MemoTag, ago = 0) =>
  s.memos.push({ playerId: p.id, tag, monthIndex: s.monthIndex - ago, at: cardOf(s, p).label, state: 'open' })
const nothing: Opening = { awakenings: [], slump: null, recovered: [] }

describe('감독 메모: 칸', () => {
  it('one free a month, one more with an ad, and none while his is still open', () => {
    expect([0, 1, 2].map((n) => slotOf(n, MEMO.free, MEMO.ad))).toEqual(['free', 'ad', null])
    const s = fresh()
    const [a, b, c] = userSchool(s).players
    pinMemo(s, a.id, 'awaken')
    expect(memoSlot(s)).toBe('ad')
    expect(memoChoices(s, a)).toEqual([])
    expect(() => pinMemo(s, a.id, 'talent')).toThrow()
    pinMemo(s, b.id, 'talent')
    expect(memoSlot(s)).toBeNull()
    expect(() => pinMemo(s, c.id, 'awaken')).toThrow()
    advanceMonth(s)
    expect(memoSlot(s)).toBe('free')
  })

  it('offers only what can still be settled', () => {
    const p = makePlayer()
    const c = { monthIndex: 1, games: true, starts: true, low: false, tested: 0 }
    expect(memoTags(p, c)).toEqual(['awaken', 'slump', 'talent', 'killer', 'pivot'])
    expect(memoTags(p, { ...c, starts: false })).toEqual(['awaken', 'slump', 'talent'])
    expect(memoTags(p, { ...c, games: false, low: true })).toEqual(['awaken', 'talent'])
    expect(memoTags({ ...p, slump: 1 }, { ...c, games: false, low: true })).toContain('recover')
    // A 3rd-year leaves after September, and February of year 3 is the end.
    expect(memoTags({ ...p, schoolYear: 3 }, { ...c, monthIndex: 6, games: false })).toEqual([])
    expect(memoTags(p, { ...c, monthIndex: 35, games: false })).toEqual([])
  })
})

describe('감독 메모: 판정', () => {
  const game = (p: Player, l: Partial<StatLine>, o: Partial<OurGame> = {}): OurGame => ({ lines: { [p.id]: { ...emptyLine(), ...l } }, won: false, showdowns: 0, ...o })

  it('[각성 임박]: 백도현 after the tutorial always turns by May, with honor and an eye', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = newGame(20270101 + seed, seed * 13)
      afterTutorial(s)
      chooseFreshmen(s, pickByPotential(s.freshmanCandidates!))
      expect(s.memos).toMatchObject([{ playerId: ours(s, '백도현').id, tag: 'awaken', state: 'open' }])
      const verdicts = [advanceMonth(s), advanceMonth(s)].flatMap((r) => r.memos ?? [])
      expect(verdicts).toMatchObject([{ tag: 'awaken', hit: true }])
      expect(verdicts[0].text).toBe(`투수 ${verdicts[0].to}로 각성`)
      const goals = s.reports.flatMap((r) => r.goalsMet ?? []).reduce((a, x) => a + (x.honor ?? 0), 0)
      expect(s.honor - goals).toBe(TUTORIAL.honor + MEMO.honor.awaken)
      expect(s.eye).toBe(TUTORIAL.eye + MEMO.eye)
      expect(hitRate(s.memos)).toEqual({ hit: 1, of: 1 })
    }
  }, 60_000)

  it('[각성 임박] runs out after two months, for free, and says what was short', () => {
    const s = fresh()
    const p = ours(s, '송태오')
    p.desire = 30
    pinned(s, p, 'awaken', 1)
    expect(judgeOpening(s, [p], nothing, 1, card(s))).toEqual([])
    s.monthIndex++
    const honor = s.honor
    expect(judgeOpening(s, [p], nothing, 1, card(s))).toMatchObject([{ hit: false, text: '아직 그만큼 간절하지 않았다' }])
    expect([s.honor, s.eye, s.memos[0].state]).toEqual([honor, 0, 'miss'])
  })

  it('[상성 킬러]: two hits or 6 innings with 2 runs, in his first two games', () => {
    const verdict = (position: 'SS' | 'P', ...lines: Partial<StatLine>[]) => {
      const s = fresh()
      const p = { ...makePlayer({ position }), id: 'k' }
      pinned(s, p, 'killer')
      return judgeGames(s, [p], lines.map((l) => game(p, l)), card(s))[0]
    }
    expect(verdict('SS', { pa: 4, h: 1 }, { pa: 4, h: 2 })).toMatchObject({ hit: true, text: '한 경기 2안타' })
    expect(verdict('SS', { pa: 4, h: 1 }, { pa: 4, h: 1 }, { pa: 4, h: 3 })).toMatchObject({ hit: false })
    expect(verdict('P', { outs: 18, r: 2 })).toMatchObject({ hit: true, text: '6이닝 2실점' })
    expect(verdict('P', { outs: 16, r: 1 }, { outs: 15, r: 2 })).toMatchObject({ hit: false, text: '체력이 먼저 바닥났다' })
    expect(verdict('P', { outs: 18, r: 3 })).toMatchObject({ hit: false, text: '점수를 너무 내줬다' })
    expect(verdict('SS')).toMatchObject({ hit: false, text: '경기에 나서지 못했다' })
  })

  it('[구심점]: two showdowns won in games he played', () => {
    const s = fresh()
    const p = { ...makePlayer(), id: 'c' }
    pinned(s, p, 'pivot')
    const other = { ...makePlayer(), id: 'd' }
    pinned(s, other, 'pivot')
    const games = [game(p, {}, { won: true, showdowns: 1 }), game(p, {}, { won: false, showdowns: 1 }), game(p, {}, { won: true, showdowns: 1 })]
    expect(judgeGames(s, [p, other], games, card(s)).map((v) => v.hit)).toEqual([true, false])
  })

  it('[슬럼프 조짐]: his card stands low three times by the month after next', () => {
    const s = fresh()
    const p = { ...makePlayer({ all: 55 }), id: 'd', slump: 0 }
    pinned(s, p, 'slump', 1)
    expect(judgeOpening(s, [p], nothing, 1, card(s))).toEqual([]) // once, as the month opens
    expect(judgeGames(s, [p], [game(p, {})], card(s))).toEqual([]) // twice
    s.monthIndex++
    expect(judgeOpening(s, [p], nothing, 1, card(s))).toMatchObject([{ tag: 'slump', hit: true, from: cardOf(s, p).label }])
  })

  it('[회복]: back to his grade next month, and he wants it a little more', () => {
    const s = fresh()
    const p = { ...makePlayer(), id: 'r', desire: 40 }
    pinned(s, p, 'recover')
    expect(judgeOpening(s, [p], { ...nothing, recovered: ['r'] }, 1, card(s))).toMatchObject([{ hit: true }])
    expect(p.desire).toBe(40 + MEMO.desire)
    pinned(s, p, 'recover')
    expect(judgeOpening(s, [p], nothing, 1, card(s))).toMatchObject([{ hit: false }])
  })
})

describe('포지션 테스트와 [숨은 재능]', () => {
  it('one free a month and one with an ad; a pair is never tested twice', () => {
    const s = fresh()
    const song = ours(s, '송태오')
    expect(testPosition(s, song.id, 'SS').result).not.toBe('rise')
    expect(() => testPosition(s, song.id, 'SS')).toThrow()
    expect(testSlot(s)).toBe('ad')
    expect(testPosition(s, song.id, 'C')).toEqual({ result: 'rise', verdict: null })
    expect(testSlot(s)).toBeNull()
    // Converting him afterwards keeps the old place known.
    convertPlayer(s, song.id, 'C')
    expect((['RF', 'C', 'SS', 'P'] as const).map((pos) => spotKnown(s, song, pos))).toEqual([true, true, true, false])
  })

  it('a right guess settles on the spot and gives the test back', () => {
    const s = fresh()
    const song = ours(s, '송태오')
    pinMemo(s, song.id, 'talent')
    const { verdict } = testPosition(s, song.id, 'C')
    expect(verdict).toMatchObject({ tag: 'talent', hit: true })
    expect(verdict!.text).toBe(`포수 ${verdict!.to}`)
    expect(testSlot(s)).toBe('free')
    expect(s.honor).toBe(MEMO.honor.talent)
  })

  it('after the tutorial 송태오 at catcher is known already', () => {
    const s = newGame(20270101, 5)
    afterTutorial(s)
    expect(spotKnown(s, ours(s, '송태오'), 'C')).toBe(true)
  })
})

describe('단서', () => {
  it('signs are seeded by the month, mostly true, and never on the main RNG', () => {
    const s = fresh()
    const team = userSchool(s).players
    const at = (monthIndex: number) => monthlySigns(team, { runSeed: s.runSeed, monthIndex, runYear: 1, month: 5 }, () => false)
    expect(at(4)).toEqual(at(4))
    const all = Array.from({ length: 60 }, (_, i) => at(i)).flat()
    const spots = all.filter((c) => c.sign === 'spot')
    expect(spots.length).toBeGreaterThan(15)
    expect(spots.filter((c) => team.find((p) => p.id === c.playerId)!.name === '송태오').length).toBeGreaterThan(0)
    for (const c of all) expect([...Object.values(SPOT_SCENES).flat(), ...HUNGER_SCENES].some((t) => c.text.endsWith(t))).toBe(true)
  })

  it('guesses, tests and signs leave the games alone: same seeds, same results', () => {
    const play = (busy: boolean) => {
      const s = fresh(21)
      const scores: string[] = []
      for (let m = 0; m < 4; m++) {
        if (busy) {
          const l = lineupFor(s, userSchool(s))
          pinMemo(s, l.batters[m].id, 'talent')
          const pos = (['1B', 'LF', 'C', 'SS'] as const)[m]
          if (!spotKnown(s, l.batters[1], pos)) testPosition(s, l.batters[1].id, pos)
        }
        scores.push(...advanceMonth(s).games.map((g) => g.score))
      }
      return scores
    }
    expect(play(true)).toEqual(play(false))
  }, 30_000)
})
