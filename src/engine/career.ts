// Graduation and careers (고도화 5단계): where a 3rd-year goes after the draft, and the "last summer"
// that makes playing time for 3rd-years a real decision. Pure functions; the season loop calls them.

import { CAREER } from './constants.ts'
import { gradeIndex } from './player.ts'
import type { Grade, Month, Player } from './types.ts'

/** Path after the draft: pro for the drafted; college, a works-team tryout or leaving baseball by grade. */
export function careerPath(drafted: boolean, finalGrade: Grade, round: number | null): string {
  if (drafted) return `프로 ${round}라운드 지명`
  const g = gradeIndex(finalGrade)
  if (g <= CAREER.collegeGradeMax) return '대학 야구부 진학'
  if (g <= CAREER.worksGradeMax) return '실업팀 입단 테스트'
  return '야구를 내려놓고 대학 진학'
}

export const isLastSummer = (month: Month) => (CAREER.lastSummer as readonly number[]).includes(month)

/** Months a 3rd-year has left before the draft takes him away (September). 0 outside Mar–Sep or for others. */
export function monthsLeft(p: Player, month: Month): number {
  if (p.schoolYear !== 3 || month < 3 || month > 9) return 0
  return 9 - month + 1
}
