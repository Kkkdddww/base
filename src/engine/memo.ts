// 감독 메모 (v2.3 §3.5): the manager pins a guess on a player. What he believed is kept here; the
// numbers behind it (간절함, 멘탈) never are.

export type MemoTag = 'awaken'
export const MEMO_LABEL: Record<MemoTag, string> = { awaken: '각성 임박' }

export interface Memo {
  playerId: string
  tag: MemoTag
  /** Month it was pinned. */
  monthIndex: number
  state: 'open' | 'hit' | 'miss'
}

export const openMemo = (memos: readonly Memo[] | undefined, playerId: string): Memo | null =>
  memos?.find((m) => m.playerId === playerId && m.state === 'open') ?? null
