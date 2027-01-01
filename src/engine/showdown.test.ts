import { beforeAll, describe, expect, it } from 'vitest'
import { LEADS, SHOWDOWN, TUTORIAL } from './constants.ts'
import { makeLineup, makePlayer } from './fixtures.ts'
import { simulateGame, type Moment, type Ruling } from './game.ts'
import { leadPlayerId } from './leads.ts'
import { openMemo } from './memo.ts'
import { currentGrade, currentOverall } from './player.ts'
import { createRng } from './rng.ts'
import { pickByPotential } from './school.ts'
import { advanceMonth, afterTutorial, chooseFreshmen, lineupFor, MONTH_INFO, newGame, userSchool, type GameState } from './season.ts'
import {
  basesText, peekKey, playShowdowns, situationText, steps, type Ask, type Choice, type Dugout, type Relay, type ShowdownGame, type Situation,
} from './showdown.ts'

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

// ── The real ones ───────────────────────────────────────────

const AUTO: Choice = { tactic: 'auto' }
const dugout = (decide: Dugout['decide']): Dugout => ({ decide, relays: [] })

/** Play the run month by month up to (not including) `months`. */
function run(seed: number, months: number, d?: Dugout): GameState {
  const s = newGame(20270101, seed)
  for (let m = 0; m < months; m++) {
    if (s.freshmanCandidates) chooseFreshmen(s, pickByPotential(s.freshmanCandidates))
    advanceMonth(s, m, d)
  }
  return s
}

describe('승부처 in a season (v2.3 §3.4)', () => {
  // Two runs; every option gets picked now and then, by a fixed rule.
  const asks: Ask[] = []
  const relays: Relay[] = []
  let notes = 0
  beforeAll(() => {
    for (const seed of [71, 72]) {
      const d = dugout((ask) => {
        asks.push(ask)
        const { options } = ask.view
        const i = asks.length % (options.length + 1)
        if (i === options.length) return AUTO
        const { tactic, picks } = options[i]
        return { tactic, playerId: picks?.at(-1)?.id }
      })
      const s = run(seed, 36, d)
      relays.push(...d.relays)
      notes += s.reports.flatMap((r) => r.games).flatMap((g) => g.showdowns ?? []).length
    }
  }, 30_000)

  it('asks only in close, late at-bats that are going somewhere, with something to choose', () => {
    expect(asks.length).toBeGreaterThan(30)
    for (const { view } of asks) {
      const { inning, outs, bases, us, them } = view.at
      expect(inning).toBeGreaterThanOrEqual(6)
      expect(Math.abs(us - them)).toBeLessThanOrEqual(2)
      expect(outs === 2 || bases[1] || bases[2]).toBe(true)
      expect(view.options.length).toBeGreaterThan(1)
      expect(view.options[0].tactic).toBe(view.side === 'attack' ? 'swing' : 'pitch')
    }
  })

  it('the hint names one option that fits; without one it says so', () => {
    for (const { view } of asks) {
      const good = view.options.filter((o) => o.mark === 'good')
      expect(view.hint === '뚜렷한 약점이 안 보인다', view.hint).toBe(good.length === 0)
      // A tactic with cards to choose from is worth its best card, and lists it first.
      for (const o of view.options) if (o.picks) expect(o.picks[0].mark).toBe(o.mark)
    }
  })

  it('the month report keeps every decision', () => {
    expect(relays.length).toBe(asks.length)
    expect(notes).toBe(asks.length)
  })

  it('tells each one in five lines that end on the real score', () => {
    for (const { view, lines, note } of relays) {
      expect(lines.map((l) => l.label)).toEqual(['상황', '선택', '변수', '결과', '여운'])
      expect(lines[0].text).toBe(situationText(view.at))
      const result = lines[3].at!
      const end = lines[4].at
      // Nobody loses runs on the way, and the score in the text is the one on the board.
      expect(result.us).toBeGreaterThanOrEqual(view.at.us)
      expect(result.them).toBeGreaterThanOrEqual(view.at.them)
      if (result.us + result.them > view.at.us + view.at.them) expect(lines[3].text).toContain(`${result.us} : ${result.them}`)
      expect(result.us + result.them > view.at.us + view.at.them || result.outs > view.at.outs || result.bases.some(Boolean), lines[3].text).toBe(true)
      if (end) {
        expect(end.over).toBe(true)
        expect(end.us).toBeGreaterThanOrEqual(result.us)
        expect(end.them).toBeGreaterThanOrEqual(result.them)
        expect(end.us).not.toBe(end.them)
        expect(!!end.lit, lines[4].text).toBe(lines[4].text.includes('끝내기!'))
      }
      expect(lines.every((l) => l.text && !/undefined|null|NaN/.test(l.text)), lines.map((l) => l.text).join(' / ')).toBe(true)
      if (view.side === 'attack' && result.us > view.at.us) expect(note.good).toBe(true)
      if (view.side === 'defense' && result.them > view.at.them) expect(note.good).toBe(false)
    }
  })
})

describe('deciding never touches anything else', () => {
  it('a dugout that lets every game run gives exactly the plain season', () => {
    expect(run(5, 12, dugout(() => null))).toEqual(run(5, 12))
  })

  it('the same answers give the same month, so a reload can play it again', () => {
    const first = (ask: Ask): Choice => ({ tactic: ask.view.options.at(-1)!.tactic })
    expect(run(6, 5, dugout(first))).toEqual(run(6, 5, dugout(first)))
  })

  it('an answer that is not offered here is 맡기기', () => {
    const d = (c: Choice) => dugout((ask) => (ask.view.options.some((o) => o.tactic === c.tactic) ? AUTO : c))
    expect(run(6, 5, d({ tactic: 'infieldIn' }))).toEqual(run(6, 5, d(AUTO)))
  })

  it('other schools play the same games whatever we decide', () => {
    const plain = run(7, 3)
    const d = dugout((ask) => ({ tactic: ask.view.options.at(-1)!.tactic }))
    const ours = run(7, 3, d)
    expect(d.relays.length).toBeGreaterThan(1)
    const id = userSchool(plain).id
    const others = (s: GameState) => s.league!.filter((g) => !g.schoolIds.includes(id))
    expect(others(ours)).toEqual(others(plain))
    expect(ours.rngState).toBe(plain.rngState)
  })
})

describe('one decision', () => {
  const home = makeLineup({}, 'h')
  const away = makeLineup({}, 'v')
  const game = (o: Partial<ShowdownGame> = {}): ShowdownGame =>
    ({ us: 'home', title: '결승', opponent: '상대', month: 7, big: false, bench: [], seed: 'x', ...o })

  it('once in a game; in a semifinal or a final once at bat and once in the field', () => {
    let most = 0
    for (let i = 0; i < 300; i++) {
      for (const big of [false, true]) {
        const d = dugout(() => AUTO)
        playShowdowns(createRng(i), home, away, game({ big, seed: `g${i}` }), d)
        const sides = d.relays.map((r) => r.view.side)
        expect(sides.length).toBeLessThanOrEqual(big ? 2 : 1)
        expect(new Set(sides).size).toBe(sides.length)
        // In the order they came.
        const when = d.relays.map(({ view: { at } }) => at.inning * 2 + (at.half === 'home' ? 1 : 0))
        expect([...when].sort((a, b) => a - b)).toEqual(when)
        most = Math.max(most, sides.length)
      }
    }
    expect(most).toBe(2)
  })

  /** The same at-bat (two on, one out if it comes up) played out with one ruling. */
  const spots: { seed: number; m: Moment }[] = []
  beforeAll(() => {
    for (let seed = 0; spots.length < 1500; seed++) {
      let found: Moment | null = null
      simulateGame(createRng(seed), home, away, { official: true, watch: (m) => { if (!found && m.half === 'home' && m.inning >= 6 && m.outs < 2 && m.bases[1] && !m.bases[2]) found = m } })
      if (found) spots.push({ seed, m: found })
    }
  })
  const play = (x: { seed: number; m: Moment }, r: Omit<Ruling, 'at' | 'seed'>) =>
    simulateGame(createRng(x.seed), home, away, { official: true, rulings: [{ at: x.m.index, seed: x.seed, ...r }] })
  const rate = (r: Omit<Ruling, 'at' | 'seed'>, ok: (res: string | null, stole?: boolean) => boolean) =>
    spots.filter((x) => { const p = play(x, r).plays![0]; return ok(p.result, p.stole) }).length / spots.length
  const reached = (res: string | null) => res !== null && res !== 'K' && res !== 'OUT'

  it('the edge moves the chance by what it says, and 0 is the plain game', () => {
    const plain = rate({ tactic: 'swing', edge: 0 }, reached)
    for (const edge of [0.22, 0.12, 0.06, -0.1]) {
      expect(Math.abs(rate({ tactic: 'swing', edge }, reached) - plain - edge), `swing ${edge}`).toBeLessThan(0.03)
      // In the field the same edge works against the batter.
      expect(Math.abs(rate({ tactic: 'pitch', edge }, reached) - plain + edge), `pitch ${edge}`).toBeLessThan(0.03)
    }
    const steal = rate({ tactic: 'steal', edge: 0 }, (_, stole) => stole!)
    expect(rate({ tactic: 'steal', edge: 0.12 }, (_, stole) => stole!) - steal).toBeGreaterThan(0.08)
    for (const x of spots.slice(0, 100)) {
      const { plays, ...rest } = play(x, { tactic: 'swing', edge: 0 })
      expect(plays).toHaveLength(1)
      expect(rest).toEqual(simulateGame(createRng(x.seed), home, away, { official: true }))
    }
  })

  it('번트 moves the runner up most of the time it is not beaten out', () => {
    const p = spots.map((x) => play(x, { tactic: 'bunt', edge: 0 }).plays![0])
    const outs = p.filter((x) => x.result === 'OUT')
    expect(Math.abs(outs.filter((x) => x.sacrificed).length / outs.length - SHOWDOWN.sacrifice)).toBeLessThan(0.05)
    expect(p.every((x) => x.result === 'OUT' || x.result === '1B')).toBe(true)
  })

  it('대타 takes the slot for the rest of the game, in our box score only', () => {
    const player = { ...makePlayer({ bat: { power: 70 } }), id: 'bench' }
    const x = spots[0]
    const g = play(x, { tactic: 'pinch', player, edge: 0.12 })
    expect(g.plays![0].batter).toBe('bench')
    expect(g.batting.bench.pa).toBeGreaterThan(0)
    const mine = g.events.filter((e) => e.kind === 'pa')
    const from = mine.findIndex((e) => e.kind === 'pa' && e.batter === 'bench')
    expect(mine.slice(from).some((e) => e.kind === 'pa' && e.batter === x.m.batter.id)).toBe(false)
    expect(home.batters.some((p) => p.id === 'bench')).toBe(false)
  })

  it('투수 교체 brings him in at once, and nobody who left comes back', () => {
    // Only offered while somebody is left to come in.
    for (const x of spots.filter((s) => s.m.fresh.length > 0).slice(0, 200)) {
      const player = x.m.fresh[0]
      const g = play(x, { tactic: 'change', player, edge: 0 })
      expect(g.plays![0].pitcher).toBe(player.id)
      expect(new Set(g.pitchersUsed.away).size).toBe(g.pitchersUsed.away.length)
      expect(Object.values(g.pitching).reduce((a, p) => a + p.outs, 0)).toBeGreaterThanOrEqual(51)
    }
  })

  it('고의 4구 puts him on the open base and settles on the next batter', () => {
    for (const x of spots.filter((s) => !s.m.bases[0]).slice(0, 200)) {
      const g = play(x, { tactic: 'walk', edge: 0.12 })
      const p = g.plays![0]
      expect(p.batter).toBe(x.m.next.id)
      const walk = g.events.findIndex((e) => e.kind === 'pa' && e.batter === x.m.batter.id && e.inning === x.m.inning && e.half === 'home')
      expect(g.events[walk]).toMatchObject({ result: 'BB', runs: 0 })
    }
  })

  it('승률 엿보기 gives a chance for every option and card, and changes nothing', () => {
    const decide = (ask: Ask) => {
      const { win, weakness } = ask.peek()
      const keys = ask.view.options.flatMap((o) => (o.picks ?? [undefined]).map((p) => peekKey({ tactic: o.tactic, playerId: p?.id })))
      expect(Object.keys(win).sort()).toEqual(keys.sort())
      expect(Object.values(win).every((v) => v >= 0 && v <= 1)).toBe(true)
      expect(weakness).toMatch(/\(.+ [A-FS][+−]?\)$/)
      return AUTO
    }
    const bench = [{ ...makePlayer({}), id: 'b1' }, { ...makePlayer({ all: 40 }), id: 'b2' }]
    let seen = 0
    for (let i = 0; i < 6; i++) {
      const peeked = dugout(decide)
      const a = playShowdowns(createRng(i), home, away, game({ bench, seed: `p${i}` }), peeked)
      expect(a).toEqual(playShowdowns(createRng(i), home, away, game({ bench, seed: `p${i}` }), dugout(() => AUTO)))
      seen += peeked.relays.length
    }
    expect(seen).toBeGreaterThan(0)
  })
})

it('every tournament month can hold a showdown, and only those', () => {
  const months = new Set<number>()
  const d = dugout(() => AUTO)
  const s = newGame(20270101, 72)
  for (let m = 0; m < 36; m++) {
    if (s.freshmanCandidates) chooseFreshmen(s, pickByPotential(s.freshmanCandidates))
    const before = d.relays.length
    const r = advanceMonth(s, m, d)
    if (d.relays.length > before) months.add(r.month)
  }
  for (const m of months) expect(MONTH_INFO[m as 4].tournament).toBeTruthy()
  expect(months.has(4) && months.has(5)).toBe(true)
})
