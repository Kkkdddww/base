// Event names and props (CLAUDE.md §14). The only list of what we record.
// No personal data: ids are random UUIDs, props are game facts.

export type DecisionType =
  | 'position_change' | 'ace' | 'cleanup' | 'training' | 'starter' | 'transfer' | 'freshmen' | 'batting_order'
  | 'observe' | 'talent_training' | 'closer' | 'pinch_hitter' | 'talk' | 'tactics' | 'facility' | 'setup' | 'task_click'
  | 'eye'

/** Ad button placements (§11, plus the locked-position button on the player card §10). */
export type AdPlacement =
  | 'potential_preview' | 'freshmen_reroll' | 'transfer_other_positions' | 'opponent_analysis' | 'season_banner' | 'locked_position'
  | 'showdown_peek' | 'position_test' | 'memo_slot'

export interface EventProps {
  app_open: { is_returning: boolean; referrer: string }
  /** The first-visit tutorial, before a run exists (no run_id). */
  tutorial_start: Record<string, never>
  tutorial_discover: { player: string; from: string; to: string }
  tutorial_choice: { choice: string }
  tutorial_win: { choice: string; seconds: number }
  tutorial_complete: { seconds: number }
  highlight_skip: { step: number }
  showdown_shown: { inning: number; scoreDiff: number }
  /** `action`: the tactic, or 'auto' / 'rest' for 맡기기. `delta`: what it added to the chance. */
  showdown_choice: { action: string; hintMatch: boolean; delta: number }
  run_start: { seed_date: number }
  month_advance: { year: number; month: number; skipped: boolean }
  decision: { type: DecisionType }
  tournament_end: { year: number; tournament: string; result: string }
  /** `wins`: official games. `awakenings`: cards turned gold. `goals`: of the year's goals, how many were met. */
  season_complete: { year: number; national_rank: number; wins: number; awakenings: number; goals: number }
  draft_result: { year: number; drafted: number; best_round: number | null }
  run_complete: { final_rank: number; champion: boolean }
  /** 포지션 테스트 and 감독 메모. `playerId` is the game's own id, `pos` and `tag` its codes. */
  position_test: { playerId: string; pos: string; result: string }
  memo_set: { playerId: string; tag: string }
  memo_hit: { playerId: string; tag: string; hit: boolean }
  share_click: { type: 'draft_card' | 'memo_hit' | 'talent_find' }
  ad_button_click: { placement: AdPlacement }
}

export type EventName = keyof EventProps
export type TrackEvent = { [K in EventName]: { name: K; props: EventProps[K] } }[EventName]
