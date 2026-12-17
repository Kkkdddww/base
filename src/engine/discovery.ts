// What the manager knows about hidden talents (고도화 1단계). Kept apart from the truth
// (`Player.talents`): evidence moves a lead through the five stages, and `talentView` is the only
// way the UI learns anything. A lead below stage 1 is invisible; a talent's name appears at stage 2
// (as one of two candidates) and is confirmed at stage 3.
//
// Stages: 0 미발견 → 1 이상 징후 → 2 재능 추정 → 3 재능 발견 → 4 실전 검증.
// Players without talents can still throw up a false lead (§9 "단서 하나는 우연일 수 있다"); it
// closes as "우연이었다" once enough evidence fails to back it.

import { DISCOVERY } from './constants.ts'
import { createRng, hashString, pick } from './rng.ts'
import { TALENT_IDS, TALENTS, type TalentArea, type TalentId } from './talent.ts'
import type { Player } from './types.ts'

export type DiscoveryStage = 0 | 1 | 2 | 3 | 4
export const STAGE_LABEL: Record<DiscoveryStage, string> = {
  0: '미발견', 1: '이상 징후', 2: '재능 추정', 3: '재능 발견', 4: '실전 검증',
}

export interface Lead {
  /** Index into `player.talents`, or -1 for a false lead. */
  talent: number
  /** Where the oddity shows (stage-1 hint). A false lead gets a random area. */
  area: TalentArea
  progress: number
  stage: DiscoveryStage
  /** The other name shown beside the true one at stage 2. Fixed when stage 2 is reached. */
  decoy?: TalentId
  /** Month index when stage 3 (confirmed) was reached. */
  foundAt?: number
  /** Month index when stage 4 was reached. */
  provenAt?: number
  /** False lead that turned out to be nothing. */
  closed?: boolean
  /** Stage-1 text that points at a position test (role-locked talents seen from outside). */
  hint?: string
  /** What the manager saw, oldest first ("1년차 5월 · 접전 타석에서 …"). Kept short. */
  notes: string[]
}

export interface PlayerDiscovery {
  leads: Lead[]
  /** Observation effort spent on this player (units of evidence looked for). */
  observed: number
  /** School year whose false-lead roll was already made. */
  falseLeadYear?: number
}

export type DiscoveryBook = Record<string, PlayerDiscovery>

export const entryOf = (book: DiscoveryBook, playerId: string): PlayerDiscovery =>
  (book[playerId] ??= { leads: [], observed: 0 })

/** Evidence needed to confirm a talent (stage 3). */
export const needed = (difficulty: number) => DISCOVERY.needPerDifficulty * difficulty

function stageFor(progress: number, need: number): DiscoveryStage {
  if (progress >= need) return 3
  if (progress >= need * DISCOVERY.suspectAt) return 2
  if (progress >= need * DISCOVERY.anomalyAt) return 1
  return 0
}

export interface StageChange {
  playerId: string
  stage: DiscoveryStage
  /** Short report line, e.g. "김민준: 재능 발견 — 강속구". Never names a talent below stage 2. */
  text: string
}

/** A note line with its date. */
export const dated = (runYear: number, month: number, text: string) => `${runYear}년차 ${month}월 · ${text}`

function pushNote(lead: Lead, note: string | undefined) {
  if (!note) return
  lead.notes.push(note)
  if (lead.notes.length > DISCOVERY.maxNotes) lead.notes.shift()
}

/**
 * Add evidence for one of the player's talents. `amount` is in evidence units (an observation
 * that fits this talent ≈ 1). Returns the stage change, if any.
 */
export function addEvidence(
  book: DiscoveryBook, p: Player, talentIndex: number, amount: number, note?: string, hint?: string, monthIndex?: number,
): StageChange | null {
  const t = p.talents?.[talentIndex]
  if (!t || amount <= 0) return null
  const e = entryOf(book, p.id)
  let lead = e.leads.find((l) => l.talent === talentIndex)
  if (!lead) {
    lead = { talent: talentIndex, area: TALENTS[t.id].area, progress: 0, stage: 0, notes: [] }
    e.leads.push(lead)
  }
  const before = lead.stage
  if (hint) {
    // Seen from outside its role: grows to an anomaly that says where to look, never further.
    const cap = needed(t.difficulty) * DISCOVERY.anomalyAt
    if (lead.progress >= cap) return null
    lead.progress = Math.min(cap, lead.progress + amount)
    lead.hint = hint
  } else {
    lead.progress += amount
  }
  if (before < 3) lead.stage = stageFor(lead.progress, needed(t.difficulty))
  if (lead.stage >= 1) pushNote(lead, note)
  if (lead.stage === before) return null
  if (lead.stage >= 3 && lead.foundAt === undefined && monthIndex !== undefined) lead.foundAt = monthIndex
  if (lead.stage >= 2 && !lead.decoy) lead.decoy = decoyFor(p.id, t.id)
  return { playerId: p.id, stage: lead.stage, text: changeText(p, lead) }
}

/** Mark a confirmed talent as proven in an official game. */
export function proveTalent(book: DiscoveryBook, p: Player, talentIndex: number, monthIndex: number, note: string): StageChange | null {
  const lead = book[p.id]?.leads.find((l) => l.talent === talentIndex)
  if (!lead || lead.stage !== 3) return null
  lead.stage = 4
  lead.provenAt = monthIndex
  pushNote(lead, note)
  return { playerId: p.id, stage: 4, text: changeText(p, lead) }
}

/**
 * False leads are rare and fixed: a player with no undiscovered talent gets at most one per school
 * year, decided by a seeded roll (not on every look), so clues stay trustworthy. Once open, more
 * looks settle it as a coincidence. Returns the stage change, if any.
 */
export function noteLooked(
  book: DiscoveryBook, p: Player, amount: number, runYear: number, area: TalentArea, note: string,
): StageChange | null {
  const e = entryOf(book, p.id)
  e.observed += amount
  const open = e.leads.find((l) => l.talent === -1 && !l.closed)
  if (open) {
    open.progress += amount
    if (open.progress >= DISCOVERY.falseLeadCloses) {
      open.closed = true
      pushNote(open, note.replace(/ · .*$/, ' · 다시 보니 별일 아니었다'))
      return { playerId: p.id, stage: 0, text: `${p.name}: 지난번 그 장면은 우연이었던 것 같다` }
    }
    return null
  }
  const hidden = (p.talents ?? []).some((_, i) => !e.leads.some((l) => l.talent === i && l.stage >= 1))
  if (hidden || e.falseLeadYear === runYear) return null
  e.falseLeadYear = runYear
  if (createRng(hashString(`false:${p.id}:${runYear}`)).next() >= DISCOVERY.falseLeadChance) return null
  const lead: Lead = { talent: -1, area, progress: 0, stage: 1, notes: [] }
  pushNote(lead, note)
  e.leads.push(lead)
  return { playerId: p.id, stage: 1, text: `${p.name}: ${ANOMALY[area]}` }
}

function decoyFor(playerId: string, truth: TalentId): TalentId {
  const area = TALENTS[truth].area
  const same = TALENT_IDS.filter((id) => id !== truth && TALENTS[id].area === area)
  const pool = same.length > 0 ? same : TALENT_IDS.filter((id) => id !== truth)
  return pick(createRng(hashString(`decoy:${playerId}:${truth}`)), pool)
}

/** Stage-1 hints. They point at an area, never at a talent. */
export const ANOMALY: Record<TalentArea, string> = {
  pitch: '공이 손을 떠나는 모습이 다른 투수들과 어딘가 다르다',
  bat: '타석에서 공을 대하는 태도가 남다르다',
  field: '수비 위치에서 움직임이 눈에 띈다',
  mind: '긴장되는 순간에 표정이 다른 아이들과 다르다',
}

function changeText(p: Player, lead: Lead): string {
  const t = lead.talent >= 0 ? p.talents?.[lead.talent] : undefined
  if (lead.stage === 1 || !t) return `${p.name}: ${lead.hint ?? ANOMALY[lead.area]}`
  if (lead.stage === 2) return `${p.name}: ${candidates(t.id, lead.decoy).join(' 또는 ')}일지도 모른다`
  if (lead.stage === 3) return `${p.name}: 재능 발견 — ${TALENTS[t.id].name}`
  return `${p.name}: ${TALENTS[t.id].name}, 실전에서 증명했다`
}

const candidates = (truth: TalentId, decoy: TalentId | undefined): string[] =>
  [truth, decoy ?? truth].map((id) => TALENTS[id].name).sort((a, b) => a.localeCompare(b, 'ko'))

// ── The UI's only window ────────────────────────────────────

export interface TalentLeadView {
  stage: DiscoveryStage
  stageLabel: string
  /** Stage 1: the area hint. Stage 2: "A 또는 B". Stage 3+: the talent's name. */
  title: string
  /** Stage 3+: what it does. */
  effect: string | null
  /** Talent id once discovered (stage 3+), for training (3단계) and lineup hints. */
  talentId: TalentId | null
  notes: string[]
  /** Evidence toward the next stage, 0–1 (rough, for a progress dot). Null when settled. */
  toNext: number | null
  closed: boolean
}

export interface TalentView {
  leads: TalentLeadView[]
  /** Looked at enough with nothing open: "특별한 점은 아직 보이지 않는다". */
  nothingSeen: boolean
  observed: number
}

/** What the manager knows about a player's talents. The only function the UI calls for talents. */
export function talentView(book: DiscoveryBook, p: Player): TalentView {
  const e = book[p.id]
  if (!e) return { leads: [], nothingSeen: false, observed: 0 }
  const leads: TalentLeadView[] = []
  for (const l of e.leads) {
    if (l.stage === 0) continue
    const t = l.talent >= 0 ? p.talents?.[l.talent] : undefined
    const need = t ? needed(t.difficulty) : DISCOVERY.falseLeadCloses
    const nextAt = l.stage === 1 ? need * DISCOVERY.suspectAt : l.stage === 2 ? need : null
    const prevAt = l.stage === 1 ? need * DISCOVERY.anomalyAt : need * DISCOVERY.suspectAt
    leads.push({
      stage: l.closed ? 0 : l.stage,
      stageLabel: l.closed ? '우연' : STAGE_LABEL[l.stage],
      title: l.stage >= 3 && t ? TALENTS[t.id].name : l.stage === 2 && t ? candidates(t.id, l.decoy).join(' 또는 ') : l.hint ?? ANOMALY[l.area],
      effect: l.stage >= 3 && t ? TALENTS[t.id].effect : null,
      talentId: l.stage >= 3 && t ? t.id : null,
      notes: [...l.notes],
      toNext: l.closed || nextAt === null || !t ? null : Math.min(1, Math.max(0, (l.progress - prevAt) / (nextAt - prevAt))),
      closed: !!l.closed,
    })
  }
  const open = leads.some((l) => !l.closed)
  return { leads, nothingSeen: !open && e.observed >= DISCOVERY.nothingSeenAfter, observed: e.observed }
}

/** Talents the manager has confirmed (stage 3+). */
export const knownTalents = (book: DiscoveryBook, p: Player): TalentId[] =>
  (book[p.id]?.leads ?? []).filter((l) => l.stage >= 3 && l.talent >= 0).map((l) => p.talents![l.talent].id)
