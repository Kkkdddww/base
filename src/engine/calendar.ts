// School calendar: the year starts in March (CLAUDE.md §7.1).

import type { Month } from './types.ts'

/** Month after `m` (12 → 1). */
export const nextMonth = (m: Month): Month => ((m % 12) + 1) as Month

/** 0 for March, 11 for February. */
export const monthOfSchoolYear = (m: Month) => (m + 9) % 12

/** Calendar month for the n-th month of a run (0 = year-1 March). */
export function monthAt(n: number): { runYear: number; month: Month } {
  return { runYear: Math.floor(n / 12) + 1, month: (((n + 2) % 12) + 1) as Month }
}
