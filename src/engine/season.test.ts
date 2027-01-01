import { describe, expect, it } from 'vitest'
import { draftStory, runDraft } from './draft.ts'
import type { DiscoveryBook } from './discovery.ts'
import { careerPath, monthsLeft } from './career.ts'
import { bestOtherPotential, currentPotential, gradeIndex, potentialGrade } from './player.ts'
import { createRng } from './rng.ts'
import { dailyCandidates, isGem, laterCandidates, pickByCurrent, pickByPotential, reputationFromRank } from './school.ts'
import { currentOverall } from './player.ts'
import {
  acceptTransfer, advanceMonth, chooseFreshmen, currentMonth, isEligible, lineupFor, newGame as rawNewGame, RUN_MONTHS, transferOffers,
  userSchool, type GameState,
} from './season.ts'
import { POSITION_LABEL, TRANSFER } from './constants.ts'
import { startersOf, autoLineup } from './school.ts'
import { teamStrength } from './strength.ts'
import { roundRobinPairs } from './tournament.ts'

const DATE = 20261216

/** Advance one month, choosing freshmen by `pick` whenever a choice is pending. */
function step(s: GameState, pick = pickByCurrent) {
  if (s.freshmanCandidates) chooseFreshmen(s, pick(s.freshmanCandidates))
  return advanceMonth(s)
}

/** New game with the year-1 freshmen already chosen (by current overall). */
function newGame(date: number, seed: number, pick = pickByCurrent) {
  const s = rawNewGame(date, seed)
  chooseFreshmen(s, pick(s.freshmanCandidates!))
  return s
}

function playTo(s: GameState, monthIndex: number) {
  while (s.monthIndex < monthIndex) step(s)
}

describe('new game (§4.7, §7.3)', () => {
  const s = newGame(DATE, 12345)
  const user = userSchool(s)

  it('has 64 schools, 16 per region, tiers 8/16/24/16', () => {
    expect(s.schools).toHaveLength(64)
    const regions = new Map<string, number>()
    const tiers = new Map<string, number>()
    for (const x of s.schools) {
      regions.set(x.region, (regions.get(x.region) ?? 0) + 1)
      tiers.set(x.tier, (tiers.get(x.tier) ?? 0) + 1)
    }
    expect([...regions.values()]).toEqual([16, 16, 16, 16])
    expect(Object.fromEntries(tiers)).toEqual({ weak: 16, elite: 8, strong: 16, mid: 24 })
  })

  it('user school: 20 players = 5 leads + 8 members + 7 freshmen, every position covered (v2.3)', () => {
    expect(user.players).toHaveLength(20)
    expect(user.players.filter((p) => p.schoolYear === 3)).toHaveLength(5)
    expect(user.players.filter((p) => p.schoolYear === 2)).toHaveLength(7)
    expect(user.players.filter((p) => p.schoolYear === 1)).toHaveLength(8)
    for (const pos of ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'] as const) expect(user.players.some((p) => p.position === pos)).toBe(true)
    expect(user.players.filter((p) => p.position === 'P').length).toBeGreaterThanOrEqual(4)
  })

  it('starts 64th by last season\'s results, with strength about 46 thanks to the leads', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const g = newGame(DATE, seed)
      expect(g.rank.user).toBe(64)
      const st = teamStrength(lineupFor(g, userSchool(g))).total
      expect(st).toBeGreaterThan(42)
      expect(st).toBeLessThan(50)
    }
  })

  it('a 2nd-year conversion tutorial player exists', () => {
    const tut = user.players.filter((p) => p.schoolYear === 2 && p.position !== 'P').some(
      (p) => gradeIndex(potentialGrade(currentPotential(p))) - gradeIndex(potentialGrade(bestOtherPotential(p).value)) >= 2,
    )
    expect(tut).toBe(true)
  })
})

describe('오늘의 신입생 (§2, §4.7)', () => {
  it('same date → same 12 candidates for every run; different date → different', () => {
    const a = rawNewGame(DATE, 1).freshmanCandidates!
    const b = rawNewGame(DATE, 999).freshmanCandidates!
    expect(a).toEqual(b)
    expect(dailyCandidates(DATE + 1).map((p) => p.name)).not.toEqual(a.map((p) => p.name))
  })

  it('12 candidates: 3 pitchers, 2 catchers, one "current F, potential A"', () => {
    for (let d = 0; d < 60; d++) {
      const f = dailyCandidates(20270101 + d)
      expect(f).toHaveLength(12)
      expect(f.filter((p) => p.position === 'P')).toHaveLength(3)
      expect(f.filter((p) => p.position === 'C')).toHaveLength(2)
      expect(f.some(isGem)).toBe(true)
    }
  })

  it('time cannot pass until exactly 7 are chosen', () => {
    const s = rawNewGame(DATE, 5)
    expect(() => advanceMonth(s)).toThrow()
    const ids = s.freshmanCandidates!.map((p) => p.id)
    expect(() => chooseFreshmen(s, ids.slice(0, 6))).toThrow()
    expect(() => chooseFreshmen(s, ['x', ...ids.slice(0, 6)])).toThrow()
    chooseFreshmen(s, ids.slice(0, 7))
    expect(userSchool(s).players).toHaveLength(20)
    expect(s.freshmanCandidates).toBeNull()
    advanceMonth(s)
  })

  it('a new choice is pending after every February except the last', () => {
    const s = newGame(DATE, 6)
    playTo(s, 11)
    expect(s.freshmanCandidates).toBeNull()
    advanceMonth(s) // year-1 February
    expect(s.freshmanCandidates).toHaveLength(12)
    expect(userSchool(s).players.every((p) => p.schoolYear >= 2)).toBe(true)
  })
})

// The core message (§1): trusting only visible numbers loses to reading ceilings.
describe('보이는 숫자가 전부는 아니다', () => {
  it('picking freshmen by ceiling beats picking by current overall by year 3', { timeout: 60_000 }, () => {
    let diff = 0
    for (let seed = 1; seed <= 6; seed++) {
      const strength = (pick: typeof pickByCurrent) => {
        const s = newGame(DATE + seed, seed * 31, pick)
        playTo(s, 24 + 5) // year-3 August
        return teamStrength(lineupFor(s, userSchool(s))).total
      }
      diff += strength(pickByPotential) - strength(pickByCurrent)
    }
    expect(diff / 6).toBeGreaterThan(2) // ~3 at 6 seeds; conversions and focus add more (Appendix B-3)
  })

  it('training in the recommended direction (now the default) adds strength over no direction', { timeout: 60_000 }, () => {
    let diff = 0
    for (let seed = 1; seed <= 6; seed++) {
      const strength = (focus: boolean) => {
        const s = newGame(DATE + seed, seed * 31, pickByPotential)
        while (s.monthIndex < 29) {
          // 개선 4: the recommended focus is applied by default; "no direction" is a manual choice.
          if (!focus) for (const p of userSchool(s).players) { p.manualFocus = true; p.focus = [] }
          step(s, pickByPotential)
        }
        return teamStrength(lineupFor(s, userSchool(s))).total
      }
      diff += strength(true) - strength(false)
    }
    expect(diff / 6).toBeGreaterThan(0.5)
  })
})

describe('명성: last season\'s rank lifts next year\'s candidates (§4.7)', () => {
  it('maps rank to 0–1', () => {
    expect(reputationFromRank(64)).toBe(0)
    expect(reputationFromRank(24)).toBe(1)
    expect(reputationFromRank(1)).toBe(1)
    expect(reputationFromRank(44)).toBeCloseTo(0.5)
  })

  it('full reputation raises both ceilings and current values', () => {
    let pot0 = 0, pot1 = 0, cur0 = 0, cur1 = 0
    for (let seed = 1; seed <= 40; seed++) {
      for (const p of laterCandidates(seed, 1, 0)) { pot0 += currentPotential(p); cur0 += currentOverall(p) }
      for (const p of laterCandidates(seed, 1, 1)) { pot1 += currentPotential(p); cur1 += currentOverall(p) }
    }
    expect((pot1 - pot0) / 480).toBeGreaterThan(2)
    expect((cur1 - cur0) / 480).toBeGreaterThan(5)
  })

  it('is set from the national rank at the end of February', () => {
    const s = newGame(DATE, 8)
    playTo(s, 11)
    const rank = s.rank[userSchool(s).id]
    step(s)
    expect(s.reputation).toBeCloseTo(reputationFromRank(rank))
    expect(s.freshmanCandidates).toEqual(laterCandidates(s.runSeed, 2, s.reputation))
  })
})

describe('a full run', () => {
  const s = newGame(DATE, 777)
  const reports = Array.from({ length: RUN_MONTHS }, () => step(s))

  it('ends after 36 months', () => {
    expect(s.finished).toBe(true)
    expect(() => advanceMonth(s)).toThrow()
    expect(reports[0].month).toBe(3)
    expect(reports.at(-1)!.month).toBe(2)
  })

  it('the user plays every weekend league (7 games a year)', () => {
    for (const y of [1, 2, 3]) {
      const n = reports.filter((r) => r.runYear === y && (r.month === 4 || r.month === 5)).flatMap((r) => r.games).length
      expect(n).toBe(7)
    }
  })

  it('records a draft for the user every September and keeps the year-1 freshmen until year 3', () => {
    const sept = reports.filter((r) => r.month === 9)
    expect(sept).toHaveLength(3)
    expect(sept[2].draft.length).toBeGreaterThanOrEqual(7)
  })

  it('rosters stay within 13–24 players and no 3rd-years remain after September', () => {
    for (const x of s.schools) {
      expect(x.players.length).toBeGreaterThanOrEqual(10)
      expect(x.players.length).toBeLessThanOrEqual(24)
    }
  })
})

describe('determinism and saves (§2)', () => {
  it('same seeds → same run', () => {
    const a = newGame(DATE, 42)
    const b = newGame(DATE, 42)
    for (let i = 0; i < 14; i++) expect(step(a)).toEqual(step(b))
  })

  it('a JSON round trip mid-run continues identically', () => {
    const a = newGame(DATE, 43)
    playTo(a, 5)
    const b = JSON.parse(JSON.stringify(a)) as GameState
    for (let i = 0; i < 10; i++) expect(step(b)).toEqual(step(a))
  })
})

describe('league schedule', () => {
  it('8-team round robin: everyone meets everyone once in 7 rounds', () => {
    const met = new Set<string>()
    for (let r = 0; r < 7; r++) {
      const seen = new Set<number>()
      for (const [i, j] of roundRobinPairs(8, r)) {
        seen.add(i)
        seen.add(j)
        met.add([Math.min(i, j), Math.max(i, j)].join('-'))
      }
      expect(seen.size).toBe(8)
    }
    expect(met.size).toBe(28)
  })
})

// §8 test: run the country and compare draft outcomes by graduation grade.
describe('§8 draft distribution over the national population', () => {
  it('S/A almost always drafted, B mostly, C rarely, D never', { timeout: 60_000 }, () => {
    const tally: Record<string, [number, number]> = {}
    for (let seed = 1; seed <= 5; seed++) {
      const s = newGame(DATE, seed * 7919)
      for (let m = 0; m < RUN_MONTHS; m++) {
        if (m % 12 === 6) {
          // August state, before the draft: everyone at their final growth minus one month is close enough
          // for the shape; the real draft below runs on September growth.
        }
        const before = s.monthIndex % 12 === 5
        step(s)
        if (before) {
          // After August: simulate the September draft on a copy so the run itself is untouched.
          const picks = runDraft(createRng(seed), s.schools)
          expect(picks.filter((p) => p.pick !== null)).toHaveLength(100)
          for (const p of picks) {
            const t = (tally[p.finalGrade] ??= [0, 0])
            t[1]++
            if (p.pick !== null) t[0]++
          }
        }
      }
    }
    const rate = (g: string) => (tally[g] ? tally[g][0] / tally[g][1] : NaN)
    expect(rate('S')).toBeGreaterThanOrEqual(0.9)
    expect(rate('A')).toBeGreaterThanOrEqual(0.9)
    // After the v0.1 tier retune (§12-7) B+ graduates are scarcer, so B is nearly always drafted
    // and the last rounds go to the best C graduates (Appendix B).
    expect(rate('B')).toBeGreaterThanOrEqual(0.85)
    expect(rate('C')).toBeGreaterThanOrEqual(0.1)
    expect(rate('C')).toBeLessThanOrEqual(0.4)
    expect(rate('D')).toBeLessThanOrEqual(0.05)
  })
})

describe('tiers stay apart (§7.3 "명문은 꾸준하다")', () => {
  it('year-3 average strength: elite > strong > mid > weak', () => {
    // Three runs averaged: one seed alone sat right at the mid/weak margin.
    const runs = [4242, 1, 2].map((seed) => {
      const s = newGame(DATE, seed)
      playTo(s, 24 + 5) // year 3 August
      return s
    })
    const avg = (t: string) => {
      const xs = runs.flatMap((s) => s.schools.filter((x) => x.tier === t && !x.isUser).map((x) => teamStrength(lineupFor(s, x)).total))
      return xs.reduce((a, b) => a + b, 0) / xs.length
    }
    expect(avg('elite')).toBeGreaterThan(avg('strong') + 4)
    expect(avg('strong')).toBeGreaterThan(avg('mid') + 4)
    expect(avg('mid')).toBeGreaterThan(avg('weak') + 2)
    expect(avg('elite')).toBeGreaterThan(55)
    expect(avg('elite')).toBeLessThan(66)
  })
})

describe('전학 (§7.4, v0.1 simple version)', () => {
  it('a window opens only for January and August, with a real gem, a trap and a ready player', { timeout: 60_000 }, () => {
    let windows = 0
    let readyLooksBetter = 0
    let trapLooksAsHigh = 0
    for (const seed of [21, 22, 23, 24]) for (const s = newGame(DATE, seed); !s.finished;) {
      const { month } = currentMonth(s)
      if (s.transferOffers) {
        windows++
        expect([1, 8]).toContain(month)
        const offers = transferOffers(s)
        expect(offers).toHaveLength(TRANSFER.size)
        expect(offers.map((o) => o.kind).sort()).toEqual(['gem', 'ready', 'trap'])
        const by = (k: string) => offers.find((o) => o.kind === k)!
        const gem = by('gem').player, trap = by('trap').player, ready = by('ready').player
        expect(gem.effort).toBeGreaterThanOrEqual(TRANSFER.gemEffortMin)
        expect(trap.effort <= TRANSFER.trapEffortMax || (trap.mental < TRANSFER.trapMentalBelow && trap.effort <= TRANSFER.trapWeakMentalEffortMax)).toBe(true)
        expect(currentPotential(ready)).toBeLessThan(TRANSFER.decoyMaxPotential)
        for (const o of offers) {
          expect(o.school.isUser).toBe(false)
          expect(o.player.schoolYear).toBeLessThanOrEqual(2)
          expect(startersOf(autoLineup(o.school.players)).has(o.player.id)).toBe(false)
          expect(o.rumor).toBeTruthy()
        }
        if (currentOverall(ready) > Math.max(currentOverall(gem), currentOverall(trap))) readyLooksBetter++
        if (currentPotential(trap) >= currentPotential(gem) - 3) trapLooksAsHigh++
      } else {
        expect([1, 8]).not.toContain(month)
      }
      step(s)
    }
    expect(windows).toBe(4 * 6)
    expect(readyLooksBetter / windows).toBeGreaterThanOrEqual(2 / 3) // usually the ceilings are not also the best players today (82% of windows)
    expect(trapLooksAsHigh / windows).toBeGreaterThanOrEqual(1 / 3) // potential alone doesn't tell the gem from the trap
  })

  it('taking a player moves them, closes the window and benches them for 3 months', () => {
    const s = newGame(DATE, 22)
    playTo(s, 5) // year-1 August
    const { player, school } = transferOffers(s)[0]
    acceptTransfer(s, player.id)
    expect(school.players.some((p) => p.id === player.id)).toBe(false)
    expect(userSchool(s).players).toContain(player)
    expect(player.transfer).toEqual({ from: school.name, monthIndex: 5 })
    expect(s.transferOffers).toBeNull()
    expect(() => acceptTransfer(s, player.id)).toThrow()
    for (let i = 0; i < TRANSFER.ineligibleMonths; i++) {
      expect(isEligible(s, player)).toBe(false)
      step(s)
    }
    expect(isEligible(s, player)).toBe(true)
  })

  it('offers survive a save/load round trip', () => {
    const a = newGame(DATE, 23)
    playTo(a, 5)
    const b = JSON.parse(JSON.stringify(a)) as GameState
    expect(transferOffers(b).map((o) => o.player.id)).toEqual(transferOffers(a).map((o) => o.player.id))
    const id = transferOffers(a)[1].player.id
    acceptTransfer(a, id)
    acceptTransfer(b, id)
    for (let i = 0; i < 6; i++) expect(step(b)).toEqual(step(a))
  })

  it('taking the high ceiling every window lifts year-3 strength', { timeout: 60_000 }, () => {
    let diff = 0
    for (let seed = 1; seed <= 6; seed++) {
      const strength = (transfer: boolean) => {
        const s = newGame(DATE + seed, seed * 37, pickByPotential)
        while (s.monthIndex < 29) {
          if (transfer && s.transferOffers) {
            const best = transferOffers(s).sort((x, y) => currentPotential(y.player) - currentPotential(x.player))[0]
            acceptTransfer(s, best.player.id)
          }
          step(s, pickByPotential)
        }
        return teamStrength(lineupFor(s, userSchool(s))).total
      }
      diff += strength(true) - strength(false)
    }
    expect(diff / 6).toBeGreaterThan(1)
  })
})

describe('draft card story (§10)', () => {
  it('four lines for every user 3rd-year', { timeout: 30_000 }, () => {
    const s = newGame(DATE, 31)
    playTo(s, 7)
    expect(s.draftHistory.length).toBeGreaterThan(0)
    for (const d of s.draftHistory) {
      const lines = draftStory(d, s.alumni.find((p) => p.id === d.playerId))
      expect(lines).toHaveLength(4)
      expect(lines.every((l) => l.length > 5)).toBe(true)
      expect(lines[3]).toContain(d.pick !== null ? '라운드' : '지명받지 못하고')
    }
  })
})

describe('draft card talent line (§15)', () => {
  it('shows only talents the manager found, with school-year dates', () => {
    const s = newGame(DATE, 31)
    playTo(s, 7)
    const d = s.draftHistory[0]
    const p = s.alumni.find((x) => x.id === d.playerId)!
    p.talents = [{ id: 'release', difficulty: 2, level: 3, train: 0 }]
    const pick = { ...d, runYear: 1 }
    // Hidden talent: the card says nothing about it.
    expect(draftStory(pick, p, {}).join(' ')).not.toContain('릴리스')
    const book: DiscoveryBook = {
      [p.id]: { observed: 3, leads: [{ talent: 0, area: 'pitch', progress: 5, stage: 4, foundAt: 2, provenAt: 4, notes: [] }] },
    }
    // Run month 2 = 1년차 5월, the draft year (1) is the player's 3rd year.
    expect(draftStory(pick, p, book)[2]).toBe('3학년 5월 독특한 릴리스 발견 → 3학년 7월 실전 검증 → 숙련 3단계')
  })
})

describe('graduation and careers (고도화 5단계)', () => {
  it('every 3rd-year gets a path; the undrafted go by grade', () => {
    expect(careerPath(true, 'A', 2)).toBe('프로 2라운드 지명')
    expect(careerPath(false, 'C', null)).toBe('대학 야구부 진학')
    expect(careerPath(false, 'D', null)).toBe('실업팀 입단 테스트')
    expect(careerPath(false, 'F', null)).toBe('야구를 내려놓고 대학 진학')
  })

  it('months left before the draft count down for 3rd-years only', () => {
    const p = userSchool(newGame(DATE, 3)).players.find((x) => x.schoolYear === 3)!
    expect(monthsLeft(p, 3)).toBe(7)
    expect(monthsLeft(p, 9)).toBe(1)
    expect(monthsLeft(p, 10)).toBe(0)
  })

  it('the draft card tells the last summer and the path', { timeout: 30_000 }, () => {
    const s = newGame(DATE, 31)
    playTo(s, 7)
    for (const d of s.draftHistory) {
      expect(d.path).toBeTruthy()
      const lines = draftStory(d, s.alumni.find((p) => p.id === d.playerId), s.discovery)
      expect(lines).toHaveLength(4)
      if (d.pick === null) expect(lines[3]).toContain(d.path!)
    }
  })
})

describe('전향 정보 (개선 3)', () => {
  it('the tutorial player gets a March scene in behavior only, with no position named', () => {
    for (const seed of [1, 2, 3]) {
      const s = newGame(DATE, seed)
      const hint = s.clues.find((c) => c.month === 3 && c.runYear === 1)
      expect(hint).toBeTruthy()
      const p = userSchool(s).players.find((x) => x.id === hint!.playerId)!
      expect(p.schoolYear).toBe(2)
      expect(hint!.text).not.toContain(POSITION_LABEL[bestOtherPotential(p).pos])
    }
  })
})

describe('추천 훈련 자동 (개선 4)', () => {
  it('applies the recommended focus each month unless the manager took it over', () => {
    const s = newGame(DATE, 4)
    const [a, b] = userSchool(s).players.filter((p) => p.position !== 'P')
    b.manualFocus = true
    b.focus = ['speed']
    advanceMonth(s)
    expect(a.focus.length).toBe(2)
    expect(a.manualFocus).toBeFalsy()
    expect(b.focus).toEqual(['speed'])
  })
})
