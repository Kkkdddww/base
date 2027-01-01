import { describe, expect, it } from 'vitest'
import { LEADS, TUTORIAL } from './constants.ts'
import { leadPlayerId } from './leads.ts'
import { openMemo } from './memo.ts'
import { currentGrade, currentOverall } from './player.ts'
import { afterTutorial, lineupFor, newGame, userSchool } from './season.ts'
import { basesText, situationText, steps, type Situation } from './showdown.ts'

const at = (o: Partial<Situation> = {}): Situation =>
  ({ inning: 9, half: 'home', outs: 2, bases: [false, true, false], us: 0, them: 1, ...o })

describe('what the showdown screen reads (v2.3 §3.4)', () => {
  it('says the situation the way the design doc does', () => {
    expect(situationText(at())).toBe('9회말 · 2사 2루 · 0 : 1')
    expect(situationText(at({ inning: 7, half: 'away', outs: 0, bases: [true, false, true] }))).toBe('7회초 · 무사 1·3루 · 0 : 1')
    expect(basesText(at({ bases: [true, true, true] }))).toBe('2사 만루')
    expect(basesText(at({ bases: [false, false, false], outs: 1 }))).toBe('1사 주자 없음')
    expect(basesText(at({ outs: 3 }))).toBe('이닝 종료')
    expect(basesText(at({ over: true }))).toBe('경기 종료')
  })

  it('builds five steps, each with the scoreboard it leaves behind', () => {
    const after = at({ us: 1 })
    const s = steps('a', 'b', 'c', ['d', after], 'e')
    expect(s.map((x) => x.label)).toEqual(['상황', '선택', '변수', '결과', '여운'])
    expect(s.map((x) => x.at)).toEqual([undefined, undefined, undefined, after, undefined])
  })
})

describe('the first run carries on from the tutorial (v2.3 P0-1)', () => {
  const s = newGame(20270101, 7)
  afterTutorial(s)
  const lead = (id: keyof typeof LEADS) => userSchool(s).players.find((p) => p.id === leadPlayerId(id))!

  it('송태오 is the A catcher the manager found, and plays there at once', () => {
    const song = lead('song')
    expect(song.position).toBe('C')
    expect(song.adaptation).toBeNull()
    expect(currentGrade(currentOverall(song))).toBe('A')
    expect(song.conversions).toEqual([{ from: 'RF', to: 'C' }])
    expect(lineupFor(s, userSchool(s)).batters.find((p) => p.position === 'C')?.id).toBe(song.id)
  })

  it('백도현 wears [각성 임박], and the first rewards are in', () => {
    expect(openMemo(s.memos, lead('baek').id)).toMatchObject({ tag: 'awaken', monthIndex: 0 })
    expect(openMemo(s.memos, lead('song').id)).toBeNull()
    expect([s.honor, s.eye]).toEqual([TUTORIAL.honor, TUTORIAL.eye])
  })
})
