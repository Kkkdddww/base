// Talent balance simulation (고도화 P0). Not part of the normal test run: set RUN = true and
// `npx vitest run src/engine/balance.sim.test.ts`. Results are written in CLAUDE.md §15.
import { it } from 'vitest'

const RUN = false
import { TALENT } from './constants.ts'
import { talentView } from './discovery.ts'
import { changePosition, recommendedFocus } from './growth.ts'
import { trainingBlock } from './mastery.ts'
import { bestOtherPotential, currentPotential } from './player.ts'
import { buildFacility, canTalk, convertPlayer, talkTo } from './season.ts'
import { nextCost } from './facility.ts'
import { moraleOf } from './personality.ts'
import { acceptTransfer, advanceMonth, chooseFreshmen, currentMonth, lineupFor, newGame, observePlayer, transferOffers, userSchool, bestResultText } from './season.ts'
import { pickByCurrent, pickByPotential } from './school.ts'
import { teamStrength } from './strength.ts'

const TOT: Record<string, number[]> = {}
function run(seed: number, smart: boolean, drill = true, manage = false) {
  const s = newGame(20261217, seed)
  let holders = 0, str3 = 0
  while (!s.finished) {
    const { runYear, month } = currentMonth(s)
    if (s.freshmanCandidates) chooseFreshmen(s, (smart ? pickByPotential : pickByCurrent)(s.freshmanCandidates))
    const own = userSchool(s).players
    if (runYear === 2 && month === 3) holders = own.filter((p) => (p.talents ?? []).length > 0).length
    const offers = transferOffers(s)
    if (offers.length) {
      const best = [...offers].sort((a, b) => smart ? currentPotential(b.player) - currentPotential(a.player) : 0)[0]
      acceptTransfer(s, best.player.id)
    }
    if (smart) {
      for (const p of own) {
        p.focus = recommendedFocus(p)
        // Drill a discovered talent when one can be drilled.
        p.talentFocus = drill ? (p.talents ?? []).map((t) => t.id).find((id) => trainingBlock(s.discovery, p, id) === null) ?? null : null
        if ((month === 3 || month === 12) && p.position !== 'P') {
          const b = bestOtherPotential(p)
          if (b.pos !== 'P' && b.value >= currentPotential(p) + 6) { if (manage) convertPlayer(s, p.id, b.pos); else changePosition(p, b.pos, month) }
        }
      }
      if (manage) {
        // Build in this order whenever the budget allows; talk to the unhappy. (Saving the ace measured worse.)
        for (const id of ['analysis', 'weight', 'indoor', 'field', 'rehab'] as const) {
          const c = nextCost(s.facilities, id)
          if (c !== null && s.budget >= c) buildFacility(s, id)
        }
        for (const p of own) if (moraleOf(p) <= -2 && canTalk(s, p.id)) talkTo(s, p.id)
      }
      const open = (id: string) => (s.discovery[id]?.leads ?? []).some((l) => !l.closed && l.stage >= 1 && l.stage < 3)
      const order = [...userSchool(s).players].sort((a, b) => Number(open(b.id)) - Number(open(a.id)) || (s.observation.looks[a.id] ?? 0) - (s.observation.looks[b.id] ?? 0))
      for (const p of order) {
        if (s.observation.points >= 2 && open(p.id) && !s.observation.done.includes(`${p.id}:analysis`)) observePlayer(s, p.id, 'analysis')
        else if (s.observation.points >= 1 && !s.observation.done.includes(`${p.id}:training`)) observePlayer(s, p.id, 'training')
        // Follow hints that point at a position test.
        const hint = (s.discovery[p.id]?.leads ?? []).find((l) => l.hint && l.stage < 3)?.hint
        if (hint && s.observation.points >= 1 && !s.observation.done.includes(`${p.id}:positionTest`)) {
          const pos = hint.includes('마운드') ? 'P' : 'C'
          if (pos !== p.position) observePlayer(s, p.id, 'positionTest', pos)
        }
      }
    }
    if (runYear === 3 && month === 8) str3 = teamStrength(lineupFor(s, userSchool(s))).total
    advanceMonth(s)
  }
  let found = 0
  for (const p of [...userSchool(s).players, ...s.alumni]) {
    found += talentView(s.discovery, p).leads.filter((l) => l.stage >= 3).length
    for (const t of p.talents ?? []) {
      const lead = s.discovery[p.id]?.leads.find((l) => p.talents![l.talent]?.id === t.id)
      const k = t.id + (smart ? '' : '_n')
      TOT[k] = (TOT[k] ?? [0, 0, 0]); TOT[k][0]++; if (lead && lead.stage >= 3) TOT[k][1]++; if (lead && lead.stage >= 1) TOT[k][2]++
    }
  }
  const best3 = bestResultText(s, 3) ?? ''
  const drafted = s.draftHistory.filter((d) => d.pick !== null).length
  return { drafted, holders, found, str3, nat: best3.includes('본선') || best3.includes('우승') ? 1 : 0, champ: best3 === '전국대회 우승' ? 1 : 0 }
}

it.skipIf(!RUN)('talent balance simulation', () => {
  const out: string[] = []
  const T = TALENT as unknown as { oneChance: number; twoChance: number }
  for (const [one, two] of [[0.2, 0.03]]) {
    T.oneChance = one; T.twoChance = two
    for (const [smart, drill, manage, n] of [[true, true, true, 60], [true, true, false, 60], [false, false, false, 120]] as const) {
      const rs = Array.from({ length: n }, (_, i) => run(1000 + i, smart, drill, manage))
      const avg = (k: keyof typeof rs[0]) => rs.reduce((a, r) => a + r[k], 0) / rs.length
      out.push(`${one + two} ${smart ? (drill ? 'smart+drill' : 'smart') : 'naive'}${manage ? '+manage' : ''} drafted ${avg('drafted').toFixed(1)} holders ${avg('holders').toFixed(1)} found/run ${avg('found').toFixed(1)} str3 ${avg('str3').toFixed(1)} nat ${(avg('nat') * 100).toFixed(0)}% champ ${(avg('champ') * 100).toFixed(0)}%`)
    }
  }
  throw new Error('\n' + out.join('\n'))
}, 600000)
